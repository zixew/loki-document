import type { FFmpeg } from '@ffmpeg/ffmpeg';
import type { DocumentInput } from '@/domain/entities/Document';
import type {
  AudioCompressOptions,
  AudioConvertOptions,
  MediaEngineOutput,
  MediaProbeResult,
  NoMediaOptions,
  VideoCompressOptions,
  VideoConvertOptions,
  VideoToAudioOptions,
  VideoToFramesOptions,
  VideoToGifOptions,
  VideoTransformOptions,
  VideoTrimOptions,
} from '@/domain/entities/Media';
import {
  CancelledError,
  ConversionFailedError,
} from '@/domain/errors/DomainError';
import type { IMediaEngine, MediaProgressCallback } from '@/domain/ports/Engines';
import {
  buildAudioCompressArgs,
  buildAudioConvertArgs,
  buildConcatListContent,
  buildMergeConcatArgs,
  buildMergeNormalizeArgs,
  buildMuteArgs,
  buildVideoCompressArgs,
  buildVideoConvertArgs,
  buildVideoToAudioArgs,
  buildVideoToFramesArgs,
  buildVideoToGifArgs,
  buildVideoTransformArgs,
  buildVideoTrimArgs,
  extensionOf,
  parseProbeLog,
  videoMimeFor,
  virtualName,
  type MediaFormatInfo,
  type MergeProfile,
} from './ffmpegArgs';

interface JobContext {
  ffmpeg: FFmpeg;
  tempFiles: string[];
}

export class FfmpegMediaAdapter implements IMediaEngine {
  private instance: FFmpeg | null = null;
  private loading: Promise<FFmpeg> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private jobCounter = 0;

  public compressVideo(
    input: DocumentInput,
    options: VideoCompressOptions,
    onProgress?: MediaProgressCallback,
    signal?: AbortSignal
  ): Promise<MediaEngineOutput> {
    return this.runSingle(input, 'compress', onProgress, signal, (inName, outName) =>
      buildVideoCompressArgs(inName, outName, options)
    );
  }

  public convertVideo(
    input: DocumentInput,
    options: VideoConvertOptions,
    onProgress?: MediaProgressCallback,
    signal?: AbortSignal
  ): Promise<MediaEngineOutput> {
    return this.runSingle(
      input,
      'convert',
      onProgress,
      signal,
      (inName, outName) => buildVideoConvertArgs(inName, outName, options.target),
      options.target
    );
  }

  public trimVideo(
    input: DocumentInput,
    options: VideoTrimOptions,
    onProgress?: MediaProgressCallback,
    signal?: AbortSignal
  ): Promise<MediaEngineOutput> {
    const container = extensionOf(input.name);
    return this.runSingle(
      input,
      'trim',
      onProgress,
      signal,
      (inName, outName) => buildVideoTrimArgs(inName, outName, options, container),
      buildVideoTrimArgs('x', 'x', options, container).format.extension
    );
  }

  public videoToAudio(
    input: DocumentInput,
    options: VideoToAudioOptions,
    onProgress?: MediaProgressCallback,
    signal?: AbortSignal
  ): Promise<MediaEngineOutput> {
    return this.runSingle(
      input,
      'audio',
      onProgress,
      signal,
      (inName, outName) => buildVideoToAudioArgs(inName, outName, options),
      options.format
    );
  }

  public videoToGif(
    input: DocumentInput,
    options: VideoToGifOptions,
    onProgress?: MediaProgressCallback,
    signal?: AbortSignal
  ): Promise<MediaEngineOutput> {
    return this.runSingle(
      input,
      'gif',
      onProgress,
      signal,
      (inName, outName) => buildVideoToGifArgs(inName, outName, options),
      'gif'
    );
  }

  public muteVideo(
    input: DocumentInput,
    _options: NoMediaOptions,
    onProgress?: MediaProgressCallback,
    signal?: AbortSignal
  ): Promise<MediaEngineOutput> {
    const container = extensionOf(input.name);
    return this.runSingle(
      input,
      'mute',
      onProgress,
      signal,
      (inName, outName) => buildMuteArgs(inName, outName, container),
      buildMuteArgs('x', 'x', container).format.extension
    );
  }

  public transformVideo(
    input: DocumentInput,
    options: VideoTransformOptions,
    onProgress?: MediaProgressCallback,
    signal?: AbortSignal
  ): Promise<MediaEngineOutput> {
    return this.runSingle(
      input,
      'transform',
      onProgress,
      signal,
      (inName, outName) => buildVideoTransformArgs(inName, outName, options),
      'mp4'
    );
  }

  public compressAudio(
    input: DocumentInput,
    options: AudioCompressOptions,
    onProgress?: MediaProgressCallback,
    signal?: AbortSignal
  ): Promise<MediaEngineOutput> {
    return this.runSingle(
      input,
      'audiocompress',
      onProgress,
      signal,
      (inName, outName) => buildAudioCompressArgs(inName, outName, options),
      options.format
    );
  }

  public convertAudio(
    input: DocumentInput,
    options: AudioConvertOptions,
    onProgress?: MediaProgressCallback,
    signal?: AbortSignal
  ): Promise<MediaEngineOutput> {
    return this.runSingle(
      input,
      'audioconvert',
      onProgress,
      signal,
      (inName, outName) => buildAudioConvertArgs(inName, outName, options),
      options.format
    );
  }

  public videoToFrames(
    input: DocumentInput,
    options: VideoToFramesOptions,
    onProgress?: MediaProgressCallback,
    signal?: AbortSignal
  ): Promise<MediaEngineOutput[]> {
    return this.enqueue(async () => {
      const job = await this.beginJob(signal);
      const prefix = this.nextPrefix('frames');
      const inName = virtualName(`${prefix}-in`, input.name);
      const detach = this.attachProgress(job.ffmpeg, onProgress, 'frames');

      try {
        await this.writeTemp(job, inName, input.bytes);

        if (options.mode === 'single') {
          const outName = `${prefix}-frame-001.${options.format}`;
          const { args, format } = buildVideoToFramesArgs(inName, outName, options);
          job.tempFiles.push(outName);
          await this.exec(job, args, signal);
          const single = await this.readOutput(job.ffmpeg, outName, format);
          return [single];
        }

        const pattern = `${prefix}-frame-%03d.${options.format}`;
        const { args, format, maxFrames } = buildVideoToFramesArgs(inName, pattern, options);
        await this.exec(job, args, signal);

        const outputs: MediaEngineOutput[] = [];
        for (let idx = 1; idx <= maxFrames; idx += 1) {
          const frameName = `${prefix}-frame-${String(idx).padStart(3, '0')}.${options.format}`;
          try {
            const frame = await this.readOutput(job.ffmpeg, frameName, format);
            job.tempFiles.push(frameName);
            if (frame.bytes.byteLength > 0) {
              outputs.push(frame);
            }
          } catch {
            break;
          }
        }

        if (outputs.length === 0) {
          throw new ConversionFailedError('Tidak ada frame gambar yang berhasil diekstrak dari video.');
        }

        return outputs;
      } catch (err) {
        throw this.translateError(err, signal);
      } finally {
        detach();
        await this.cleanup(job);
      }
    });
  }

  public mergeVideos(
    inputs: DocumentInput[],
    _options: NoMediaOptions,
    onProgress?: MediaProgressCallback,
    signal?: AbortSignal
  ): Promise<MediaEngineOutput> {
    return this.enqueue(async () => {
      const job = await this.beginJob(signal);
      const prefix = this.nextPrefix('merge');
      const { ffmpeg } = job;
      const detach = this.attachProgress(ffmpeg, onProgress, 'merging');

      try {
        const normalized: string[] = [];
        let profile: MergeProfile | null = null;

        for (let i = 0; i < inputs.length; i += 1) {
          const source = inputs[i];
          const inName = virtualName(`${prefix}-src${i}`, source.name);
          const normName = `${prefix}-norm${i}.mp4`;

          await this.writeTemp(job, inName, source.bytes);
          const probed = await this.probeInternal(ffmpeg, inName);
          if (!profile) {
            profile = {
              width: probed.width ?? 1280,
              height: probed.height ?? 720,
              hasAudio: probed.hasAudio,
            };
          }

          job.tempFiles.push(normName);
          await this.exec(
            job,
            buildMergeNormalizeArgs(inName, normName, {
              width: profile.width,
              height: profile.height,
              hasAudio: probed.hasAudio,
            }),
            signal
          );
          normalized.push(normName);
          await this.safeDelete(ffmpeg, inName);
        }

        const listName = `${prefix}-list.txt`;
        const outName = `${prefix}-out.mp4`;
        await ffmpeg.writeFile(
          listName,
          new TextEncoder().encode(buildConcatListContent(normalized))
        );
        job.tempFiles.push(listName, outName);
        await this.exec(job, buildMergeConcatArgs(listName, outName), signal);

        return await this.readOutput(ffmpeg, outName, {
          extension: 'mp4',
          mimeType: videoMimeFor('mp4'),
        });
      } catch (err) {
        throw this.translateError(err, signal);
      } finally {
        detach();
        await this.cleanup(job);
      }
    });
  }

  public probe(bytes: Uint8Array, name: string): Promise<MediaProbeResult> {
    return this.enqueue(async () => {
      const job = await this.beginJob();
      const inName = virtualName(this.nextPrefix('probe'), name);
      try {
        await this.writeTemp(job, inName, bytes);
        const parsed = await this.probeInternal(job.ffmpeg, inName);
        return {
          durationSec: parsed.durationSec,
          width: parsed.width,
          height: parsed.height,
        };
      } finally {
        await this.cleanup(job);
      }
    });
  }

  private runSingle(
    input: DocumentInput,
    tag: string,
    onProgress: MediaProgressCallback | undefined,
    signal: AbortSignal | undefined,
    build: (inName: string, outName: string) => { args: string[]; format: MediaFormatInfo },
    outputExtension?: string
  ): Promise<MediaEngineOutput> {
    return this.enqueue(async () => {
      const job = await this.beginJob(signal);
      const prefix = this.nextPrefix(tag);
      const inName = virtualName(`${prefix}-in`, input.name);
      const probeFormat = build(inName, 'placeholder').format;
      const outName = `${prefix}-out.${outputExtension ?? probeFormat.extension}`;
      const { args, format } = build(inName, outName);
      const detach = this.attachProgress(job.ffmpeg, onProgress, tag);

      try {
        await this.writeTemp(job, inName, input.bytes);
        job.tempFiles.push(outName);
        await this.exec(job, args, signal);
        return await this.readOutput(job.ffmpeg, outName, format);
      } catch (err) {
        throw this.translateError(err, signal);
      } finally {
        detach();
        await this.cleanup(job);
      }
    });
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private nextPrefix(tag: string): string {
    this.jobCounter += 1;
    return `${tag}${this.jobCounter}`;
  }

  private async beginJob(signal?: AbortSignal): Promise<JobContext> {
    if (signal?.aborted) {
      throw new CancelledError();
    }
    const ffmpeg = await this.getInstance();
    return { ffmpeg, tempFiles: [] };
  }

  private async getInstance(): Promise<FFmpeg> {
    if (this.instance) {
      return this.instance;
    }
    if (!this.loading) {
      this.loading = this.loadInstance().finally(() => {
        this.loading = null;
      });
    }
    return this.loading;
  }

  private async loadInstance(): Promise<FFmpeg> {
    const [{ FFmpeg }, coreModule, wasmModule] = await Promise.all([
      import('@ffmpeg/ffmpeg'),
      import('@ffmpeg/core?url'),
      import('@ffmpeg/core/wasm?url'),
    ]);

    const ffmpeg = new FFmpeg();
    try {
      await ffmpeg.load({
        coreURL: coreModule.default,
        wasmURL: wasmModule.default,
      });
    } catch (err) {
      ffmpeg.terminate();
      throw new ConversionFailedError(
        err instanceof Error
          ? `Mesin video gagal dimuat: ${err.message}`
          : 'Mesin video gagal dimuat.'
      );
    }
    this.instance = ffmpeg;
    return ffmpeg;
  }

  private discardInstance(): void {
    if (this.instance) {
      this.instance.terminate();
      this.instance = null;
    }
  }

  private async exec(
    job: JobContext,
    args: string[],
    signal?: AbortSignal
  ): Promise<void> {
    if (signal?.aborted) {
      throw new CancelledError();
    }

    const onAbort = (): void => this.discardInstance();
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const code = await job.ffmpeg.exec(['-y', '-hide_banner', ...args]);
      if (signal?.aborted) {
        throw new CancelledError();
      }
      if (code !== 0) {
        throw new ConversionFailedError(
          `ffmpeg berhenti dengan kode ${code}. Berkas mungkin rusak atau codec-nya tidak didukung.`
        );
      }
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  }

  private async writeTemp(
    job: JobContext,
    name: string,
    bytes: Uint8Array
  ): Promise<void> {
    job.tempFiles.push(name);
    await job.ffmpeg.writeFile(name, bytes);
  }

  private async readOutput(
    ffmpeg: FFmpeg,
    name: string,
    format: MediaFormatInfo
  ): Promise<MediaEngineOutput> {
    const data = await ffmpeg.readFile(name);
    if (typeof data === 'string') {
      throw new ConversionFailedError('Keluaran ffmpeg tidak berupa data biner.');
    }
    return {
      bytes: new Uint8Array(data),
      mimeType: format.mimeType,
      extension: format.extension,
    };
  }

  private attachProgress(
    ffmpeg: FFmpeg,
    onProgress: MediaProgressCallback | undefined,
    stage: string
  ): () => void {
    if (!onProgress) {
      return () => undefined;
    }
    const listener = ({ progress }: { progress: number }): void => {
      if (Number.isFinite(progress)) {
        onProgress({ ratio: Math.min(0.99, Math.max(0, progress)), stage });
      }
    };
    ffmpeg.on('progress', listener);
    return () => ffmpeg.off('progress', listener);
  }

  private async probeInternal(ffmpeg: FFmpeg, inName: string) {
    const lines: string[] = [];
    const listener = ({ message }: { message: string }): void => {
      lines.push(message);
    };
    ffmpeg.on('log', listener);
    try {
      // Exit code is non-zero because no output file is given; the banner is all we need.
      await ffmpeg.exec(['-hide_banner', '-i', inName]);
    } finally {
      ffmpeg.off('log', listener);
    }
    return parseProbeLog(lines.join('\n'));
  }

  private async safeDelete(ffmpeg: FFmpeg, name: string): Promise<void> {
    try {
      await ffmpeg.deleteFile(name);
    } catch {
      // File may not exist if the job failed before creating it.
    }
  }

  private async cleanup(job: JobContext): Promise<void> {
    if (this.instance !== job.ffmpeg) {
      job.tempFiles.length = 0;
      return;
    }
    for (const name of job.tempFiles) {
      await this.safeDelete(job.ffmpeg, name);
    }
    job.tempFiles.length = 0;
  }

  private translateError(err: unknown, signal?: AbortSignal): Error {
    if (signal?.aborted || err instanceof CancelledError) {
      return new CancelledError();
    }
    if (err instanceof Error) {
      return err;
    }
    return new ConversionFailedError('Pemrosesan media gagal.');
  }
}
