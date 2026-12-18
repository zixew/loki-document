export { computeTargetBitrates } from '@/domain/entities/Media';

import {
  MAX_EXTRACTED_FRAMES,
  type AudioCompressOptions,
  type AudioConvertFormat,
  type AudioConvertOptions,
  type AudioExportFormat,
  type MediaProbeResult,
  type VideoCompressOptions,
  type VideoContainer,
  type VideoFrameFormat,
  type VideoResolution,
  type VideoToAudioOptions,
  type VideoToFramesOptions,
  type VideoToGifOptions,
  type VideoTransformOptions,
  type VideoTrimOptions,
} from '@/domain/entities/Media';

export interface MediaFormatInfo {
  extension: string;
  mimeType: string;
}

const VIDEO_MIME: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/x-m4v',
  mov: 'video/quicktime',
  mkv: 'video/x-matroska',
  webm: 'video/webm',
  avi: 'video/x-msvideo',
};

const AUDIO_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
};

const FRAME_IMAGE_MIME: Record<VideoFrameFormat, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
};

export function videoMimeFor(extension: string): string {
  return VIDEO_MIME[extension] ?? 'application/octet-stream';
}

export function audioMimeFor(extension: string): string {
  return AUDIO_MIME[extension] ?? 'application/octet-stream';
}

export function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(dot + 1).toLowerCase() : '';
}

/** Sanitised file name inside the ffmpeg virtual filesystem. */
export function virtualName(prefix: string, originalName: string): string {
  const ext = extensionOf(originalName) || 'bin';
  return `${prefix}.${ext}`;
}

export function scaleFilter(resolution: VideoResolution): string | null {
  return resolution === 'original' ? null : `scale=-2:${resolution}`;
}

function joinFilters(filters: Array<string | null>): string[] {
  const chain = filters.filter((f): f is string => Boolean(f)).join(',');
  return chain ? ['-vf', chain] : [];
}

export function containerOutput(target: VideoContainer): MediaFormatInfo {
  return { extension: target, mimeType: videoMimeFor(target) };
}

/** Video and audio codec arguments appropriate for a container. */
export function codecArgsForContainer(container: string): string[] {
  switch (container) {
    case 'webm':
      return ['-c:v', 'libvpx-vp9', '-crf', '32', '-b:v', '0', '-c:a', 'libopus'];
    case 'avi':
      return ['-c:v', 'mpeg4', '-q:v', '5', '-c:a', 'libmp3lame', '-b:a', '160k'];
    case 'mp4':
    case 'm4v':
      return [
        '-c:v', 'libx264', '-crf', '23', '-preset', 'medium',
        '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k',
        '-movflags', '+faststart',
      ];
    default:
      return [
        '-c:v', 'libx264', '-crf', '23', '-preset', 'medium',
        '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k',
      ];
  }
}

export function buildVideoCompressArgs(
  input: string,
  output: string,
  options: VideoCompressOptions
): { args: string[]; format: MediaFormatInfo } {
  const isVp9 = options.codec === 'vp9';
  const args: string[] = ['-i', input];

  args.push(
    ...joinFilters([
      scaleFilter(options.resolution),
      options.fps === 'original' ? null : `fps=${options.fps}`,
    ])
  );

  const targetVideoKbps =
    options.targetVideoBitrateKbps && options.targetVideoBitrateKbps > 0
      ? Math.round(options.targetVideoBitrateKbps)
      : null;

  if (isVp9) {
    if (targetVideoKbps) {
      args.push(
        '-c:v', 'libvpx-vp9',
        '-b:v', `${targetVideoKbps}k`,
        '-maxrate', `${Math.round(targetVideoKbps * 1.2)}k`,
        '-bufsize', `${targetVideoKbps * 2}k`
      );
    } else {
      args.push('-c:v', 'libvpx-vp9', '-crf', String(Math.round(options.crf)), '-b:v', '0');
    }
    args.push('-deadline', 'good', '-cpu-used', options.preset === 'slow' ? '1' : options.preset === 'fast' ? '5' : '3');
    args.push('-row-mt', '1');
  } else {
    args.push('-c:v', 'libx264');
    if (targetVideoKbps) {
      args.push(
        '-b:v', `${targetVideoKbps}k`,
        '-maxrate', `${Math.round(targetVideoKbps * 1.2)}k`,
        '-bufsize', `${targetVideoKbps * 2}k`
      );
    } else {
      args.push('-crf', String(Math.round(options.crf)));
    }
    args.push(
      '-preset', options.preset,
      '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart'
    );
  }

  if (options.removeAudio) {
    args.push('-an');
  } else if (options.targetAudioBitrateKbps && options.targetAudioBitrateKbps > 0) {
    const rate = String(Math.round(options.targetAudioBitrateKbps));
    args.push('-c:a', isVp9 ? 'libopus' : 'aac', '-b:a', `${rate}k`);
  } else if (options.audioBitrate === 'original' && !isVp9) {
    args.push('-c:a', 'copy');
  } else {
    const rate = options.audioBitrate === 'original' ? '128' : options.audioBitrate;
    args.push('-c:a', isVp9 ? 'libopus' : 'aac', '-b:a', `${rate}k`);
  }

  args.push(output);
  return { args, format: containerOutput(isVp9 ? 'webm' : 'mp4') };
}

export function buildVideoConvertArgs(
  input: string,
  output: string,
  target: VideoContainer
): { args: string[]; format: MediaFormatInfo } {
  return {
    args: ['-i', input, ...codecArgsForContainer(target), output],
    format: containerOutput(target),
  };
}

export function buildVideoTrimArgs(
  input: string,
  output: string,
  options: VideoTrimOptions,
  container: string
): { args: string[]; format: MediaFormatInfo } {
  const duration = Math.max(0.01, options.endSec - options.startSec);
  const start = formatSeconds(options.startSec);
  const length = formatSeconds(duration);
  const ext = VIDEO_MIME[container] ? container : 'mp4';
  const format = { extension: ext, mimeType: videoMimeFor(ext) };

  if (options.precise) {
    return {
      args: ['-i', input, '-ss', start, '-t', length, ...codecArgsForContainer(ext), output],
      format,
    };
  }
  return {
    args: [
      '-ss', start, '-i', input, '-t', length,
      '-c', 'copy', '-avoid_negative_ts', 'make_zero', output,
    ],
    format,
  };
}

export function formatSeconds(value: number): string {
  return (Math.round(Math.max(0, value) * 1000) / 1000).toString();
}

export function audioCodecArgs(
  format: AudioExportFormat | AudioCompressOptions['format'] | AudioConvertFormat,
  bitrate?: string
): string[] {
  const rate = bitrate ? ['-b:a', `${bitrate}k`] : [];
  switch (format) {
    case 'mp3':
      return ['-c:a', 'libmp3lame', ...rate];
    case 'm4a':
      return ['-c:a', 'aac', ...rate];
    case 'ogg':
      return ['-c:a', 'libvorbis', ...rate];
    case 'wav':
      return ['-c:a', 'pcm_s16le'];
    case 'flac':
      return ['-c:a', 'flac'];
  }
}

export function buildVideoToAudioArgs(
  input: string,
  output: string,
  options: VideoToAudioOptions
): { args: string[]; format: MediaFormatInfo } {
  return {
    args: [
      '-i', input, '-vn',
      ...audioCodecArgs(options.format, options.format === 'wav' ? undefined : options.bitrate),
      output,
    ],
    format: { extension: options.format, mimeType: audioMimeFor(options.format) },
  };
}

export function buildGifFilter(options: Pick<VideoToGifOptions, 'fps' | 'widthPx'>): string {
  return (
    `fps=${options.fps},scale=${options.widthPx}:-1:flags=lanczos,` +
    'split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=5'
  );
}

export function buildVideoToGifArgs(
  input: string,
  output: string,
  options: VideoToGifOptions
): { args: string[]; format: MediaFormatInfo } {
  return {
    args: [
      '-ss', formatSeconds(options.startSec),
      '-t', formatSeconds(options.durationSec),
      '-i', input,
      '-vf', buildGifFilter(options),
      '-loop', '0',
      output,
    ],
    format: { extension: 'gif', mimeType: 'image/gif' },
  };
}

export function buildMuteArgs(
  input: string,
  output: string,
  container: string
): { args: string[]; format: MediaFormatInfo } {
  const ext = VIDEO_MIME[container] ? container : 'mp4';
  return {
    args: ['-i', input, '-an', '-c:v', 'copy', output],
    format: { extension: ext, mimeType: videoMimeFor(ext) },
  };
}

export function rotationFilters(rotate: VideoTransformOptions['rotate']): string[] {
  switch (rotate) {
    case 90:
      return ['transpose=1'];
    case 180:
      return ['transpose=1', 'transpose=1'];
    case 270:
      return ['transpose=2'];
    default:
      return [];
  }
}

export function buildVideoTransformArgs(
  input: string,
  output: string,
  options: VideoTransformOptions
): { args: string[]; format: MediaFormatInfo } {
  const filters = [
    ...rotationFilters(options.rotate),
    options.flipH ? 'hflip' : null,
    options.flipV ? 'vflip' : null,
    scaleFilter(options.resolution),
  ];
  return {
    args: [
      '-i', input,
      ...joinFilters(filters),
      '-c:v', 'libx264', '-crf', '23', '-preset', 'medium',
      '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k',
      '-movflags', '+faststart',
      output,
    ],
    format: containerOutput('mp4'),
  };
}

export interface MergeProfile {
  width: number;
  height: number;
  hasAudio: boolean;
}

export const MERGE_FPS = 30;
export const MERGE_AUDIO_RATE = 44100;

/** Re-encodes one clip into the shared profile so the concat demuxer can join it. */
export function buildMergeNormalizeArgs(
  input: string,
  output: string,
  profile: MergeProfile
): string[] {
  const w = makeEven(profile.width);
  const h = makeEven(profile.height);
  const filter =
    `scale=${w}:${h}:force_original_aspect_ratio=decrease,` +
    `pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${MERGE_FPS}`;

  const head = profile.hasAudio
    ? ['-i', input]
    : ['-i', input, '-f', 'lavfi', '-i', `anullsrc=r=${MERGE_AUDIO_RATE}:cl=stereo`];
  const maps = profile.hasAudio
    ? ['-map', '0:v:0', '-map', '0:a:0']
    : ['-map', '0:v:0', '-map', '1:a:0', '-shortest'];

  return [
    ...head,
    ...maps,
    '-vf', filter,
    '-c:v', 'libx264', '-crf', '23', '-preset', 'fast', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '160k', '-ar', String(MERGE_AUDIO_RATE), '-ac', '2',
    output,
  ];
}

export function buildConcatListContent(fileNames: string[]): string {
  return fileNames.map((name) => `file '${name.replace(/'/g, "'\\''")}'`).join('\n') + '\n';
}

export function buildMergeConcatArgs(listFile: string, output: string): string[] {
  return [
    '-f', 'concat', '-safe', '0', '-i', listFile,
    '-c', 'copy', '-movflags', '+faststart', output,
  ];
}

export function buildAudioCompressArgs(
  input: string,
  output: string,
  options: AudioCompressOptions
): { args: string[]; format: MediaFormatInfo } {
  const effectiveBitrate =
    options.targetAudioBitrateKbps && options.targetAudioBitrateKbps > 0
      ? String(Math.round(options.targetAudioBitrateKbps))
      : options.bitrate;
  const args = ['-i', input, '-vn', ...audioCodecArgs(options.format, effectiveBitrate)];
  if (options.mono) {
    args.push('-ac', '1');
  }
  if (options.sampleRate !== 'original') {
    args.push('-ar', options.sampleRate);
  }
  args.push(output);
  return {
    args,
    format: { extension: options.format, mimeType: audioMimeFor(options.format) },
  };
}

export function buildAudioConvertArgs(
  input: string,
  output: string,
  options: AudioConvertOptions
): { args: string[]; format: MediaFormatInfo } {
  const isLossless = options.format === 'wav' || options.format === 'flac';
  const args = [
    '-i',
    input,
    '-vn',
    ...audioCodecArgs(options.format, isLossless ? undefined : options.bitrate),
  ];
  if (options.mono) {
    args.push('-ac', '1');
  }
  if (options.sampleRate !== 'original') {
    args.push('-ar', options.sampleRate);
  }
  args.push(output);
  return {
    args,
    format: { extension: options.format, mimeType: audioMimeFor(options.format) },
  };
}

export function buildVideoToFramesArgs(
  input: string,
  outputPattern: string,
  options: VideoToFramesOptions
): { args: string[]; format: MediaFormatInfo; maxFrames: number } {
  const format: MediaFormatInfo = {
    extension: options.format,
    mimeType: FRAME_IMAGE_MIME[options.format],
  };

  const qualityArgs: string[] =
    options.format === 'jpg'
      ? ['-q:v', '2']
      : options.format === 'webp'
      ? ['-quality', '85']
      : [];

  if (options.mode === 'single') {
    const ts = formatSeconds(options.timestampSec ?? 0);
    return {
      args: ['-ss', ts, '-i', input, '-frames:v', '1', ...qualityArgs, outputPattern],
      format,
      maxFrames: 1,
    };
  }

  const interval = Math.max(0.1, options.intervalSec ?? 1);
  const maxFrames = Math.max(
    1,
    Math.min(MAX_EXTRACTED_FRAMES, Math.floor(options.maxFrames ?? MAX_EXTRACTED_FRAMES))
  );
  return {
    args: [
      '-i',
      input,
      '-vf',
      `fps=1/${formatSeconds(interval)}`,
      '-frames:v',
      String(maxFrames),
      ...qualityArgs,
      outputPattern,
    ],
    format,
    maxFrames,
  };
}

export function makeEven(value: number): number {
  const v = Math.max(2, Math.round(value));
  return v % 2 === 0 ? v : v - 1;
}

export interface ParsedProbe extends MediaProbeResult {
  hasAudio: boolean;
  hasVideo: boolean;
}

/** Parses the stderr banner printed by `ffmpeg -i file`. */
export function parseProbeLog(log: string): ParsedProbe {
  const durationMatch = /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(log);
  const durationSec = durationMatch
    ? Number(durationMatch[1]) * 3600 + Number(durationMatch[2]) * 60 + Number(durationMatch[3])
    : 0;

  const videoLine = /Stream #\d+:\d+[^\n]*?Video:[^\n]*/.exec(log)?.[0];
  let width: number | undefined;
  let height: number | undefined;
  if (videoLine) {
    const dims = /(?:^|[\s,])(\d{2,5})x(\d{2,5})(?=[\s,\[]|$)/.exec(
      videoLine.slice(videoLine.indexOf('Video:'))
    );
    if (dims) {
      width = Number(dims[1]);
      height = Number(dims[2]);
    }
  }

  return {
    durationSec,
    width,
    height,
    hasVideo: Boolean(videoLine),
    hasAudio: /Stream #\d+:\d+[^\n]*?Audio:/.test(log),
  };
}
