import { describe, expect, it, vi } from 'vitest';
import {
  MAX_MEDIA_BYTES,
  assertGifRange,
  assertTrimRange,
} from '@/application/services/MediaValidation';
import { MediaToolsUseCase } from '@/application/use-cases/MediaToolsUseCase';
import type { DocumentInput } from '@/domain/entities/Document';
import type {
  MediaEngineOutput,
  MediaProgress,
  VideoCompressOptions,
} from '@/domain/entities/Media';
import { CancelledError, InvalidFileError } from '@/domain/errors/DomainError';
import type { IMediaEngine } from '@/domain/ports/Engines';
import {
  buildAudioCompressArgs,
  buildConcatListContent,
  buildGifFilter,
  buildMergeConcatArgs,
  buildMergeNormalizeArgs,
  buildMuteArgs,
  buildVideoCompressArgs,
  buildVideoConvertArgs,
  buildVideoToAudioArgs,
  buildVideoToGifArgs,
  buildVideoTransformArgs,
  buildVideoTrimArgs,
  computeTargetBitrates,
  parseProbeLog,
} from '@/infrastructure/media/ffmpegArgs';

function makeDoc(name: string, mimeType = '', size = 1024): DocumentInput {
  const bytes = new Uint8Array(Math.min(size, 1024)).fill(1);
  return { id: name, name, mimeType, bytes, sizeBytes: size };
}

const baseCompress: VideoCompressOptions = {
  crf: 28,
  resolution: '720',
  fps: '30',
  codec: 'h264',
  audioBitrate: '128',
  removeAudio: false,
  preset: 'medium',
};

function fakeEngine(overrides: Partial<IMediaEngine> = {}): IMediaEngine {
  const out: MediaEngineOutput = {
    bytes: new Uint8Array(256).fill(7),
    mimeType: 'video/mp4',
    extension: 'mp4',
  };
  return {
    compressVideo: vi.fn(async (_i, _o, onProgress) => {
      onProgress?.({ ratio: 0.5, stage: 'compress' });
      return out;
    }),
    convertVideo: vi.fn(async () => out),
    trimVideo: vi.fn(async () => out),
    videoToAudio: vi.fn(async () => ({ ...out, mimeType: 'audio/mpeg', extension: 'mp3' })),
    videoToGif: vi.fn(async () => ({ ...out, mimeType: 'image/gif', extension: 'gif' })),
    muteVideo: vi.fn(async () => out),
    transformVideo: vi.fn(async () => out),
    mergeVideos: vi.fn(async () => out),
    compressAudio: vi.fn(async () => ({ ...out, mimeType: 'audio/mpeg', extension: 'mp3' })),
    convertAudio: vi.fn(async (_i, opts) => ({
      ...out,
      mimeType: opts.format === 'flac' ? 'audio/flac' : 'audio/mpeg',
      extension: opts.format,
    })),
    videoToFrames: vi.fn(async (_i, opts) => [
      { ...out, mimeType: `image/${opts.format === 'jpg' ? 'jpeg' : opts.format}`, extension: opts.format },
    ]),
    probe: vi.fn(async () => ({ durationSec: 60, width: 1920, height: 1080 })),
    ...overrides,
  };
}

describe('MediaValidation', () => {
  it('accepts whitelisted video and audio, rejects others', async () => {
    const uc = new MediaToolsUseCase(fakeEngine());
    await expect(uc.compressVideo(makeDoc('a.mp4', 'video/mp4'), baseCompress)).resolves.toBeTruthy();
    await expect(uc.compressVideo(makeDoc('a.mp4'), baseCompress)).resolves.toBeTruthy();
    await expect(uc.compressVideo(makeDoc('a.exe', ''), baseCompress)).rejects.toBeInstanceOf(InvalidFileError);
    await expect(uc.compressVideo(makeDoc('a.mp3', 'audio/mpeg'), baseCompress)).rejects.toBeInstanceOf(InvalidFileError);
    await expect(uc.compressVideo(makeDoc('a.mp4', 'text/html'), baseCompress)).rejects.toBeInstanceOf(InvalidFileError);
    await expect(
      uc.compressAudio(makeDoc('a.flac', 'audio/flac'), { format: 'mp3', bitrate: '96', mono: false, sampleRate: 'original' })
    ).resolves.toBeTruthy();
    await expect(
      uc.compressAudio(makeDoc('a.mp4', 'video/mp4'), { format: 'mp3', bitrate: '96', mono: false, sampleRate: 'original' })
    ).rejects.toBeInstanceOf(InvalidFileError);
  });

  it('rejects empty files and files over 500 MB with an honest message', async () => {
    const uc = new MediaToolsUseCase(fakeEngine());
    const empty = { ...makeDoc('a.mp4'), bytes: new Uint8Array(0), sizeBytes: 0 };
    await expect(uc.compressVideo(empty, baseCompress)).rejects.toBeInstanceOf(InvalidFileError);

    const big = makeDoc('big.mkv', 'video/x-matroska', MAX_MEDIA_BYTES + 1);
    await expect(uc.compressVideo(big, baseCompress)).rejects.toThrow(/500 MB/);
    await expect(
      uc.compressVideo(makeDoc('ok.mkv', '', MAX_MEDIA_BYTES), baseCompress)
    ).resolves.toBeTruthy();
  });

  it('enforces CRF range 18-35', async () => {
    const uc = new MediaToolsUseCase(fakeEngine());
    await expect(uc.compressVideo(makeDoc('a.mp4'), { ...baseCompress, crf: 17 })).rejects.toBeInstanceOf(InvalidFileError);
    await expect(uc.compressVideo(makeDoc('a.mp4'), { ...baseCompress, crf: 36 })).rejects.toBeInstanceOf(InvalidFileError);
    await expect(uc.compressVideo(makeDoc('a.mp4'), { ...baseCompress, crf: 18 })).resolves.toBeTruthy();
    await expect(uc.compressVideo(makeDoc('a.mp4'), { ...baseCompress, crf: 35 })).resolves.toBeTruthy();
  });

  it('validates trim range against probed duration', async () => {
    expect(() => assertTrimRange(5, 5, 60)).toThrow(InvalidFileError);
    expect(() => assertTrimRange(-1, 5, 60)).toThrow(InvalidFileError);
    expect(() => assertTrimRange(0, 61, 60)).toThrow(/durasi/);
    expect(() => assertTrimRange(10, 60, 60)).not.toThrow();

    const engine = fakeEngine();
    const uc = new MediaToolsUseCase(engine);
    await expect(
      uc.trimVideo(makeDoc('a.mp4'), { startSec: 10, endSec: 90, precise: false })
    ).rejects.toBeInstanceOf(InvalidFileError);
    expect(engine.trimVideo).not.toHaveBeenCalled();
    await expect(
      uc.trimVideo(makeDoc('a.mp4'), { startSec: 10, endSec: 20, precise: true })
    ).resolves.toBeTruthy();
  });

  it('limits GIF duration to 30 seconds and the video length', async () => {
    expect(() => assertGifRange(0, 31, 120)).toThrow(/30 detik/);
    expect(() => assertGifRange(0, 0, 120)).toThrow(InvalidFileError);
    expect(() => assertGifRange(50, 20, 60)).toThrow(InvalidFileError);
    expect(() => assertGifRange(0, 30, 60)).not.toThrow();

    const uc = new MediaToolsUseCase(fakeEngine());
    await expect(
      uc.videoToGif(makeDoc('a.mp4'), { startSec: 0, durationSec: 45, fps: 10, widthPx: 480 })
    ).rejects.toBeInstanceOf(InvalidFileError);
  });

  it('requires at least two files to merge', async () => {
    const uc = new MediaToolsUseCase(fakeEngine());
    await expect(uc.mergeVideos([makeDoc('a.mp4')])).rejects.toBeInstanceOf(InvalidFileError);
    await expect(uc.mergeVideos([makeDoc('a.mp4'), makeDoc('b.exe')])).rejects.toBeInstanceOf(InvalidFileError);
    await expect(uc.mergeVideos([makeDoc('a.mp4'), makeDoc('b.webm')])).resolves.toBeTruthy();
  });
});

describe('MediaToolsUseCase with a fake engine', () => {
  it('forwards progress, names files and computes stats', async () => {
    const engine = fakeEngine();
    const uc = new MediaToolsUseCase(engine);
    const events: MediaProgress[] = [];
    const result = await uc.compressVideo(
      makeDoc('Liburan Keluarga!.mov', 'video/quicktime', 1000),
      baseCompress,
      (p) => events.push(p)
    );

    expect(events[0].ratio).toBe(0);
    expect(events.some((e) => e.ratio === 0.5 && e.stage === 'compress')).toBe(true);
    expect(events.at(-1)).toEqual({ ratio: 1, stage: 'done' });
    expect(result.artifact.fileName).toBe('Liburan-Keluarga-terkompresi.mp4');
    expect(result.artifact.mimeType).toBe('video/mp4');
    expect(result.artifact.sizeBytes).toBe(256);
    expect(result.stats).toEqual({
      originalBytes: 1000,
      outputBytes: 256,
      savedBytes: 744,
      savedPercent: 74.4,
    });
  });

  it('reports zero savings when output is larger', async () => {
    const uc = new MediaToolsUseCase(fakeEngine());
    const result = await uc.convertVideo(makeDoc('a.avi', '', 100), { target: 'mp4' });
    expect(result.stats.savedBytes).toBe(0);
    expect(result.stats.savedPercent).toBe(0);
    expect(result.artifact.fileName).toBe('a-konversi.mp4');
  });

  it('uses the first file name and summed size for merges', async () => {
    const uc = new MediaToolsUseCase(fakeEngine());
    const result = await uc.mergeVideos([makeDoc('one.mp4', '', 400), makeDoc('two.mp4', '', 600)]);
    expect(result.artifact.fileName).toBe('one-gabungan.mp4');
    expect(result.stats.originalBytes).toBe(1000);
  });

  it('throws CancelledError for a pre-aborted signal without calling the engine', async () => {
    const engine = fakeEngine();
    const uc = new MediaToolsUseCase(engine);
    const controller = new AbortController();
    controller.abort();
    await expect(
      uc.compressVideo(makeDoc('a.mp4'), baseCompress, undefined, controller.signal)
    ).rejects.toBeInstanceOf(CancelledError);
    expect(engine.compressVideo).not.toHaveBeenCalled();
  });

  it('maps an engine failure after abort to CancelledError', async () => {
    const controller = new AbortController();
    const engine = fakeEngine({
      compressVideo: vi.fn(async () => {
        controller.abort();
        throw new Error('called FFmpeg.terminate()');
      }),
    });
    const uc = new MediaToolsUseCase(engine);
    await expect(
      uc.compressVideo(makeDoc('a.mp4'), baseCompress, undefined, controller.signal)
    ).rejects.toBeInstanceOf(CancelledError);
  });

  it('wraps unexpected engine errors', async () => {
    const engine = fakeEngine({
      compressVideo: vi.fn(async () => {
        throw new Error('boom');
      }),
    });
    const uc = new MediaToolsUseCase(engine);
    await expect(uc.compressVideo(makeDoc('a.mp4'), baseCompress)).rejects.toThrow(/boom/);
  });

  it('rejects empty engine output', async () => {
    const engine = fakeEngine({
      muteVideo: vi.fn(async () => ({ bytes: new Uint8Array(0), mimeType: 'video/mp4', extension: 'mp4' })),
    });
    await expect(new MediaToolsUseCase(engine).muteVideo(makeDoc('a.mp4'))).rejects.toThrow(/kosong/);
  });

  it('probes duration, computes target bitrates, and reports targetSizeMet for video and audio', async () => {
    const engine = fakeEngine({
      probe: vi.fn(async () => ({ durationSec: 20, width: 1280, height: 720 })),
      compressVideo: vi.fn(async () => ({
        bytes: new Uint8Array(500).fill(1),
        mimeType: 'video/mp4',
        extension: 'mp4',
      })),
      compressAudio: vi.fn(async () => ({
        bytes: new Uint8Array(1500).fill(2),
        mimeType: 'audio/mpeg',
        extension: 'mp3',
      })),
    });
    const uc = new MediaToolsUseCase(engine);

    const videoHit = await uc.compressVideo(makeDoc('clip.mp4', 'video/mp4', 4000), {
      ...baseCompress,
      targetSizeKb: 1,
    });
    expect(engine.probe).toHaveBeenCalledTimes(1);
    const passedVideoOpts = vi.mocked(engine.compressVideo).mock.calls[0][1];
    expect(passedVideoOpts.targetVideoBitrateKbps).toBeGreaterThanOrEqual(64);
    expect(passedVideoOpts.targetAudioBitrateKbps).toBeGreaterThanOrEqual(32);
    expect(videoHit.stats.targetSizeBytes).toBe(1024);
    expect(videoHit.stats.targetSizeMet).toBe(true);

    const audioMiss = await uc.compressAudio(makeDoc('voice.wav', 'audio/wav', 4000), {
      format: 'mp3',
      bitrate: '128',
      mono: false,
      sampleRate: 'original',
      targetSizeKb: 1,
    });
    const passedAudioOpts = vi.mocked(engine.compressAudio).mock.calls[0][1];
    expect(passedAudioOpts.targetAudioBitrateKbps).toBeGreaterThanOrEqual(24);
    expect(audioMiss.stats.targetSizeBytes).toBe(1024);
    expect(audioMiss.stats.targetSizeMet).toBe(false);

    await expect(
      uc.compressVideo(makeDoc('clip.mp4', 'video/mp4', 4000), {
        ...baseCompress,
        targetSizeKb: 0,
      })
    ).rejects.toBeInstanceOf(InvalidFileError);
  });
});

describe('ffmpegArgs', () => {
  it('builds libx264 compress args', () => {
    const { args, format } = buildVideoCompressArgs('in.mov', 'out.mp4', baseCompress);
    expect(args).toEqual([
      '-i', 'in.mov',
      '-vf', 'scale=-2:720,fps=30',
      '-c:v', 'libx264', '-crf', '28', '-preset', 'medium',
      '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
      '-c:a', 'aac', '-b:a', '128k',
      'out.mp4',
    ]);
    expect(format).toEqual({ extension: 'mp4', mimeType: 'video/mp4' });
  });

  it('builds vp9 compress args with b:v 0 and webm output', () => {
    const { args, format } = buildVideoCompressArgs('in.mp4', 'o.webm', {
      ...baseCompress,
      codec: 'vp9',
      resolution: 'original',
      fps: 'original',
      removeAudio: true,
    });
    expect(args).toContain('libvpx-vp9');
    expect(args.join(' ')).toContain('-crf 28 -b:v 0');
    expect(args).not.toContain('-vf');
    expect(args).toContain('-an');
    expect(format.extension).toBe('webm');
  });

  it('copies original audio for h264', () => {
    const { args } = buildVideoCompressArgs('i.mp4', 'o.mp4', { ...baseCompress, audioBitrate: 'original' });
    expect(args.join(' ')).toContain('-c:a copy');
  });

  it('builds convert args per container', () => {
    expect(buildVideoConvertArgs('i.mp4', 'o.webm', 'webm').args).toContain('libvpx-vp9');
    expect(buildVideoConvertArgs('i.mp4', 'o.avi', 'avi').args).toContain('mpeg4');
    expect(buildVideoConvertArgs('i.avi', 'o.mkv', 'mkv').args).toContain('libx264');
    expect(buildVideoConvertArgs('i.avi', 'o.mov', 'mov').format.mimeType).toBe('video/quicktime');
  });

  it('builds fast and precise trim args', () => {
    const fast = buildVideoTrimArgs('i.mp4', 'o.mp4', { startSec: 5, endSec: 12.5, precise: false }, 'mp4');
    expect(fast.args).toEqual([
      '-ss', '5', '-i', 'i.mp4', '-t', '7.5',
      '-c', 'copy', '-avoid_negative_ts', 'make_zero', 'o.mp4',
    ]);
    const precise = buildVideoTrimArgs('i.mkv', 'o.mkv', { startSec: 1, endSec: 3, precise: true }, 'mkv');
    expect(precise.args.slice(0, 5)).toEqual(['-i', 'i.mkv', '-ss', '1', '-t']);
    expect(precise.args).toContain('libx264');
    expect(precise.format.extension).toBe('mkv');
  });

  it('builds audio extraction args', () => {
    expect(buildVideoToAudioArgs('i.mp4', 'o.mp3', { format: 'mp3', bitrate: '192' }).args).toEqual([
      '-i', 'i.mp4', '-vn', '-c:a', 'libmp3lame', '-b:a', '192k', 'o.mp3',
    ]);
    expect(buildVideoToAudioArgs('i.mp4', 'o.wav', { format: 'wav', bitrate: '320' }).args).toContain('pcm_s16le');
    expect(buildVideoToAudioArgs('i.mp4', 'o.ogg', { format: 'ogg', bitrate: '128' }).args).toContain('libvorbis');
    expect(buildVideoToAudioArgs('i.mp4', 'o.m4a', { format: 'm4a', bitrate: '128' }).args).toContain('aac');
  });

  it('builds GIF args with palettegen and paletteuse', () => {
    const filter = buildGifFilter({ fps: 10, widthPx: 480 });
    expect(filter).toContain('fps=10');
    expect(filter).toContain('scale=480:-1');
    expect(filter).toContain('palettegen');
    expect(filter).toContain('paletteuse');
    const { args, format } = buildVideoToGifArgs('i.mp4', 'o.gif', { startSec: 2, durationSec: 5, fps: 10, widthPx: 480 });
    expect(args.slice(0, 5)).toEqual(['-ss', '2', '-t', '5', '-i']);
    expect(format.mimeType).toBe('image/gif');
  });

  it('builds mute args that copy video', () => {
    expect(buildMuteArgs('i.mov', 'o.mov', 'mov').args).toEqual(['-i', 'i.mov', '-an', '-c:v', 'copy', 'o.mov']);
    expect(buildMuteArgs('i.xyz', 'o.mp4', 'xyz').format.extension).toBe('mp4');
  });

  it('builds transform filter chains', () => {
    const rotated = buildVideoTransformArgs('i.mp4', 'o.mp4', { resolution: '480', rotate: 90, flipH: true, flipV: true });
    expect(rotated.args[rotated.args.indexOf('-vf') + 1]).toBe('transpose=1,hflip,vflip,scale=-2:480');
    const r180 = buildVideoTransformArgs('i.mp4', 'o.mp4', { resolution: 'original', rotate: 180, flipH: false, flipV: false });
    expect(r180.args[r180.args.indexOf('-vf') + 1]).toBe('transpose=1,transpose=1');
    const r270 = buildVideoTransformArgs('i.mp4', 'o.mp4', { resolution: 'original', rotate: 270, flipH: false, flipV: false });
    expect(r270.args[r270.args.indexOf('-vf') + 1]).toBe('transpose=2');
    const none = buildVideoTransformArgs('i.mp4', 'o.mp4', { resolution: 'original', rotate: 0, flipH: false, flipV: false });
    expect(none.args).not.toContain('-vf');
  });

  it('builds merge normalize and concat args', () => {
    const withAudio = buildMergeNormalizeArgs('a.mp4', 'n0.mp4', { width: 1281, height: 721, hasAudio: true });
    expect(withAudio).toContain('scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30');
    expect(withAudio).not.toContain('anullsrc=r=44100:cl=stereo');
    const silent = buildMergeNormalizeArgs('a.mp4', 'n0.mp4', { width: 640, height: 360, hasAudio: false });
    expect(silent).toContain('anullsrc=r=44100:cl=stereo');
    expect(silent).toContain('-shortest');

    expect(buildConcatListContent(['n0.mp4', "n'1.mp4"])).toBe("file 'n0.mp4'\nfile 'n'\\''1.mp4'\n");
    expect(buildMergeConcatArgs('list.txt', 'out.mp4')).toEqual([
      '-f', 'concat', '-safe', '0', '-i', 'list.txt',
      '-c', 'copy', '-movflags', '+faststart', 'out.mp4',
    ]);
  });

  it('builds audio compress args', () => {
    const { args } = buildAudioCompressArgs('i.wav', 'o.mp3', { format: 'mp3', bitrate: '64', mono: true, sampleRate: '22050' });
    expect(args).toEqual([
      '-i', 'i.wav', '-vn', '-c:a', 'libmp3lame', '-b:a', '64k',
      '-ac', '1', '-ar', '22050', 'o.mp3',
    ]);
    const plain = buildAudioCompressArgs('i.wav', 'o.ogg', { format: 'ogg', bitrate: '96', mono: false, sampleRate: 'original' });
    expect(plain.args).not.toContain('-ac');
    expect(plain.args).toContain('libvorbis');
  });

  it('parses duration and dimensions from the ffmpeg banner', () => {
    const log = [
      "Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'in.mp4':",
      '  Duration: 00:01:23.45, start: 0.000000, bitrate: 1205 kb/s',
      '  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(progressive), 1920x1080 [SAR 1:1 DAR 16:9], 1100 kb/s, 30 fps',
      '  Stream #0:1[0x2](und): Audio: aac (LC) (mp4a / 0x6134706D), 44100 Hz, stereo, fltp, 128 kb/s',
    ].join('\n');
    expect(parseProbeLog(log)).toEqual({
      durationSec: 83.45,
      width: 1920,
      height: 1080,
      hasVideo: true,
      hasAudio: true,
    });
    const audioOnly = parseProbeLog('  Duration: 00:00:10.00, start\n  Stream #0:0: Audio: mp3, 44100 Hz');
    expect(audioOnly.durationSec).toBe(10);
    expect(audioOnly.width).toBeUndefined();
    expect(audioOnly.hasVideo).toBe(false);
    expect(parseProbeLog('garbage').durationSec).toBe(0);
  });

  it('computes target bitrates cleanly and applies -b:v/-maxrate/-bufsize instead of -crf', () => {
    const withAudio = computeTargetBitrates(2000, 10, false, 128);
    expect(withAudio.audioBitrateKbps).toBe(128);
    expect(withAudio.videoBitrateKbps).toBeGreaterThan(1000);

    const noAudio = computeTargetBitrates(2000, 10, true, 128);
    expect(noAudio.audioBitrateKbps).toBe(0);
    expect(noAudio.videoBitrateKbps).toBeGreaterThan(withAudio.videoBitrateKbps);

    const fallbackDuration = computeTargetBitrates(1000, 0, true, 128);
    const explicit30 = computeTargetBitrates(1000, 30, true, 128);
    expect(fallbackDuration).toEqual(explicit30);

    const tinyFloor = computeTargetBitrates(1, 120, false, 128);
    expect(tinyFloor.videoBitrateKbps).toBe(64);
    expect(tinyFloor.audioBitrateKbps).toBe(32);

    const h264Target = buildVideoCompressArgs('in.mp4', 'out.mp4', {
      ...baseCompress,
      targetVideoBitrateKbps: 500,
      targetAudioBitrateKbps: 96,
    });
    expect(h264Target.args).not.toContain('-crf');
    expect(h264Target.args.join(' ')).toContain('-b:v 500k -maxrate 600k -bufsize 1000k');
    expect(h264Target.args.join(' ')).toContain('-b:a 96k');

    const vp9Target = buildVideoCompressArgs('in.mp4', 'out.webm', {
      ...baseCompress,
      codec: 'vp9',
      targetVideoBitrateKbps: 400,
    });
    expect(vp9Target.args).not.toContain('-crf');
    expect(vp9Target.args.join(' ')).toContain('-b:v 400k -maxrate 480k -bufsize 800k');

    const audioTarget = buildAudioCompressArgs('in.wav', 'out.mp3', {
      format: 'mp3',
      bitrate: '128',
      mono: false,
      sampleRate: 'original',
      targetAudioBitrateKbps: 48,
    });
    expect(audioTarget.args.join(' ')).toContain('-b:a 48k');
  });
});
