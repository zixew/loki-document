import type { DocumentInput, OutputArtifact } from '@/domain/entities/Document';
import {
  MAX_EXTRACTED_FRAMES,
  calculateMediaStats,
  computeTargetBitrates,
  type AudioCompressOptions,
  type AudioConvertOptions,
  type MediaEngineOutput,
  type MediaProbeResult,
  type MediaProgress,
  type MediaResult,
  type NoMediaOptions,
  type VideoCompressOptions,
  type VideoConvertOptions,
  type VideoFramesResult,
  type VideoToAudioOptions,
  type VideoToFramesOptions,
  type VideoToGifOptions,
  type VideoTransformOptions,
  type VideoTrimOptions,
} from '@/domain/entities/Media';
import {
  CancelledError,
  ConversionFailedError,
  DomainError,
  InvalidFileError,
} from '@/domain/errors/DomainError';
import type { IArchiveEngine, IMediaEngine } from '@/domain/ports/Engines';
import { getExtension, stripExtension } from '@/application/services/FileNameHelper';
import {
  MAX_MEDIA_BYTES,
  assertCompressOptions,
  assertGifRange,
  assertMergeInputs,
  assertTrimRange,
  assertValidAudio,
  assertValidVideo,
  checkMediaAbort,
} from '@/application/services/MediaValidation';

export type MediaProgressListener = (progress: MediaProgress) => void;

type EngineRun = (
  onProgress: MediaProgressListener,
  signal?: AbortSignal
) => Promise<MediaEngineOutput>;

function safeBaseName(fileName: string): string {
  const raw = stripExtension(fileName.trim());
  return raw.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'berkas';
}

export class MediaToolsUseCase {
  constructor(
    private readonly engine: IMediaEngine,
    private readonly archiveEngine?: IArchiveEngine
  ) {}

  public async probe(input: DocumentInput): Promise<MediaProbeResult> {
    assertValidVideoOrAudio(input);
    return this.engine.probe(input.bytes, input.name);
  }

  public async compressVideo(
    input: DocumentInput,
    options: VideoCompressOptions,
    onProgress?: MediaProgressListener,
    signal?: AbortSignal
  ): Promise<MediaResult> {
    assertValidVideo(input);
    assertCompressOptions(options);
    assertValidTargetSizeKb(options.targetSizeKb);

    let effectiveOptions = options;
    let targetBytes: number | undefined;
    if (options.targetSizeKb && options.targetSizeKb > 0) {
      checkMediaAbort(signal);
      const probed = await this.engine.probe(input.bytes, input.name);
      const durationSec =
        Number.isFinite(probed.durationSec) && probed.durationSec > 0 ? probed.durationSec : 30;
      const requestedAudioKbps =
        options.audioBitrate === 'original' ? 128 : Number(options.audioBitrate);
      const { videoBitrateKbps, audioBitrateKbps } = computeTargetBitrates(
        options.targetSizeKb,
        durationSec,
        options.removeAudio,
        requestedAudioKbps
      );
      targetBytes = Math.round(options.targetSizeKb * 1024);
      effectiveOptions = {
        ...options,
        targetVideoBitrateKbps: videoBitrateKbps,
        targetAudioBitrateKbps: options.removeAudio ? undefined : audioBitrateKbps,
      };
    }

    return this.run(
      input,
      'terkompresi',
      onProgress,
      signal,
      (p, s) => this.engine.compressVideo(input, effectiveOptions, p, s),
      undefined,
      targetBytes
    );
  }

  public async convertVideo(
    input: DocumentInput,
    options: VideoConvertOptions,
    onProgress?: MediaProgressListener,
    signal?: AbortSignal
  ): Promise<MediaResult> {
    assertValidVideo(input);
    return this.run(input, 'konversi', onProgress, signal, (p, s) =>
      this.engine.convertVideo(input, options, p, s)
    );
  }

  public async trimVideo(
    input: DocumentInput,
    options: VideoTrimOptions,
    onProgress?: MediaProgressListener,
    signal?: AbortSignal
  ): Promise<MediaResult> {
    assertValidVideo(input);
    checkMediaAbort(signal);
    const probed = await this.engine.probe(input.bytes, input.name);
    assertTrimRange(options.startSec, options.endSec, probed.durationSec);
    return this.run(input, 'potongan', onProgress, signal, (p, s) =>
      this.engine.trimVideo(input, options, p, s)
    );
  }

  public async videoToAudio(
    input: DocumentInput,
    options: VideoToAudioOptions,
    onProgress?: MediaProgressListener,
    signal?: AbortSignal
  ): Promise<MediaResult> {
    assertValidVideo(input);
    return this.run(input, 'audio', onProgress, signal, (p, s) =>
      this.engine.videoToAudio(input, options, p, s)
    );
  }

  public async videoToGif(
    input: DocumentInput,
    options: VideoToGifOptions,
    onProgress?: MediaProgressListener,
    signal?: AbortSignal
  ): Promise<MediaResult> {
    assertValidVideo(input);
    checkMediaAbort(signal);
    const probed = await this.engine.probe(input.bytes, input.name);
    assertGifRange(options.startSec, options.durationSec, probed.durationSec);
    return this.run(input, 'gif', onProgress, signal, (p, s) =>
      this.engine.videoToGif(input, options, p, s)
    );
  }

  public async muteVideo(
    input: DocumentInput,
    onProgress?: MediaProgressListener,
    signal?: AbortSignal
  ): Promise<MediaResult> {
    assertValidVideo(input);
    return this.run(input, 'tanpa-suara', onProgress, signal, (p, s) =>
      this.engine.muteVideo(input, {}, p, s)
    );
  }

  public async transformVideo(
    input: DocumentInput,
    options: VideoTransformOptions,
    onProgress?: MediaProgressListener,
    signal?: AbortSignal
  ): Promise<MediaResult> {
    assertValidVideo(input);
    return this.run(input, 'transformasi', onProgress, signal, (p, s) =>
      this.engine.transformVideo(input, options, p, s)
    );
  }

  public async mergeVideos(
    inputs: DocumentInput[],
    onProgress?: MediaProgressListener,
    signal?: AbortSignal
  ): Promise<MediaResult> {
    assertMergeInputs(inputs);
    const options: NoMediaOptions = {};
    const total = inputs.reduce((sum, i) => sum + (i.sizeBytes || i.bytes.byteLength), 0);
    return this.run(
      inputs[0],
      'gabungan',
      onProgress,
      signal,
      (p, s) => this.engine.mergeVideos(inputs, options, p, s),
      total
    );
  }

  public async compressAudio(
    input: DocumentInput,
    options: AudioCompressOptions,
    onProgress?: MediaProgressListener,
    signal?: AbortSignal
  ): Promise<MediaResult> {
    assertValidAudio(input);
    assertValidTargetSizeKb(options.targetSizeKb);

    let effectiveOptions = options;
    let targetBytes: number | undefined;
    if (options.targetSizeKb && options.targetSizeKb > 0) {
      checkMediaAbort(signal);
      const probed = await this.engine.probe(input.bytes, input.name);
      const durationSec =
        Number.isFinite(probed.durationSec) && probed.durationSec > 0 ? probed.durationSec : 30;
      const rawKbps = (options.targetSizeKb * 1024 * 8 * 0.94) / 1000 / durationSec;
      const targetAudioBitrateKbps = Math.max(24, Math.min(320, Math.floor(rawKbps)));
      targetBytes = Math.round(options.targetSizeKb * 1024);
      effectiveOptions = {
        ...options,
        targetAudioBitrateKbps,
      };
    }

    return this.run(
      input,
      'terkompresi',
      onProgress,
      signal,
      (p, s) => this.engine.compressAudio(input, effectiveOptions, p, s),
      undefined,
      targetBytes
    );
  }

  public async convertAudio(
    input: DocumentInput,
    options: AudioConvertOptions,
    onProgress?: MediaProgressListener,
    signal?: AbortSignal
  ): Promise<MediaResult> {
    assertValidConvertibleAudio(input);
    return this.run(input, 'konversi', onProgress, signal, (p, s) =>
      this.engine.convertAudio(input, options, p, s)
    );
  }

  public async videoToFrames(
    input: DocumentInput,
    options: VideoToFramesOptions,
    onProgress?: MediaProgressListener,
    signal?: AbortSignal
  ): Promise<VideoFramesResult> {
    assertValidVideo(input);
    checkMediaAbort(signal);

    if (options.mode === 'single') {
      const ts = options.timestampSec ?? 0;
      if (!Number.isFinite(ts) || ts < 0) {
        throw new InvalidFileError('Waktu cuplikan frame tidak boleh negatif.');
      }
    } else {
      const interval = options.intervalSec ?? 1;
      if (!Number.isFinite(interval) || interval <= 0) {
        throw new InvalidFileError('Interval ekstraksi frame harus lebih besar dari 0 detik.');
      }
    }

    const clampedOptions: VideoToFramesOptions =
      options.mode === 'interval'
        ? {
            ...options,
            maxFrames: Math.max(
              1,
              Math.min(
                MAX_EXTRACTED_FRAMES,
                Math.floor(options.maxFrames ?? MAX_EXTRACTED_FRAMES)
              )
            ),
          }
        : options;

    const emit = (progress: MediaProgress): void => {
      onProgress?.({
        ratio: Math.min(1, Math.max(0, progress.ratio)),
        stage: progress.stage,
      });
    };

    emit({ ratio: 0, stage: 'preparing' });

    let frames: MediaEngineOutput[];
    try {
      frames = await this.engine.videoToFrames(input, clampedOptions, emit, signal);
    } catch (err) {
      if (signal?.aborted || err instanceof CancelledError) {
        throw new CancelledError();
      }
      if (err instanceof DomainError) {
        throw err;
      }
      throw new ConversionFailedError(
        err instanceof Error
          ? `Ekstraksi frame video gagal: ${err.message}`
          : 'Ekstraksi frame video gagal.'
      );
    }

    checkMediaAbort(signal);

    if (!frames || frames.length === 0) {
      throw new ConversionFailedError('Mesin media tidak menghasilkan frame gambar.');
    }

    const base = safeBaseName(input.name);
    const individualArtifacts: OutputArtifact[] = frames.map((frame, idx) => {
      const tag = String(idx + 1).padStart(2, '0');
      return {
        fileName: `${base}-frame-${tag}.${frame.extension}`,
        mimeType: frame.mimeType,
        bytes: frame.bytes,
        sizeBytes: frame.bytes.byteLength,
        pageCount: 1,
      };
    });

    if (individualArtifacts.length === 1) {
      emit({ ratio: 1, stage: 'done' });
      return {
        primaryArtifact: individualArtifacts[0],
        individualArtifacts,
        frameCount: 1,
      };
    }

    if (!this.archiveEngine) {
      throw new ConversionFailedError('Mesin pengemasan ZIP tidak tersedia untuk frame video.');
    }

    const zipBytes = await this.archiveEngine.createZip(
      individualArtifacts.map((art) => ({
        fileName: art.fileName,
        bytes: art.bytes,
      }))
    );
    checkMediaAbort(signal);

    const primaryArtifact: OutputArtifact = {
      fileName: `${base}-frames-${options.format}.zip`,
      mimeType: 'application/zip',
      bytes: zipBytes,
      sizeBytes: zipBytes.byteLength,
      pageCount: individualArtifacts.length,
    };

    emit({ ratio: 1, stage: 'done' });

    return {
      primaryArtifact,
      individualArtifacts,
      frameCount: individualArtifacts.length,
    };
  }

  private async run(
    namingSource: DocumentInput,
    suffix: string,
    onProgress: MediaProgressListener | undefined,
    signal: AbortSignal | undefined,
    execute: EngineRun,
    originalBytesOverride?: number,
    targetSizeBytes?: number
  ): Promise<MediaResult> {
    checkMediaAbort(signal);
    const emit = (progress: MediaProgress): void => {
      onProgress?.({
        ratio: Math.min(1, Math.max(0, progress.ratio)),
        stage: progress.stage,
      });
    };

    emit({ ratio: 0, stage: 'preparing' });

    let output: MediaEngineOutput;
    try {
      output = await execute(emit, signal);
    } catch (err) {
      if (signal?.aborted || err instanceof CancelledError) {
        throw new CancelledError();
      }
      if (err instanceof DomainError) {
        throw err;
      }
      throw new ConversionFailedError(
        err instanceof Error
          ? `Pemrosesan media gagal: ${err.message}`
          : 'Pemrosesan media gagal.'
      );
    }

    checkMediaAbort(signal);

    if (!output.bytes || output.bytes.byteLength === 0) {
      throw new ConversionFailedError('Mesin media menghasilkan berkas kosong.');
    }

    const originalBytes =
      originalBytesOverride ?? (namingSource.sizeBytes || namingSource.bytes.byteLength);
    const fileName = `${safeBaseName(namingSource.name)}-${suffix}.${output.extension}`;

    emit({ ratio: 1, stage: 'done' });

    return {
      artifact: {
        fileName,
        mimeType: output.mimeType,
        bytes: output.bytes,
        sizeBytes: output.bytes.byteLength,
        pageCount: 0,
      },
      stats: calculateMediaStats(originalBytes, output.bytes.byteLength, targetSizeBytes),
    };
  }
}

function assertValidTargetSizeKb(targetSizeKb: number | undefined): void {
  if (targetSizeKb !== undefined && (!Number.isFinite(targetSizeKb) || targetSizeKb <= 0)) {
    throw new InvalidFileError('Target ukuran berkas harus lebih besar dari 0 KB.');
  }
}

function assertValidConvertibleAudio(input: DocumentInput): void {
  const ext = getExtension(input?.name ?? '');
  if (ext === 'webm') {
    if (!input || !input.bytes || input.bytes.byteLength === 0) {
      throw new InvalidFileError('Berkas audio kosong atau tidak dapat dibaca.');
    }
    const mime = (input.mimeType ?? '').toLowerCase();
    if (
      mime !== '' &&
      mime !== 'application/octet-stream' &&
      mime !== 'audio/webm' &&
      mime !== 'video/webm'
    ) {
      throw new InvalidFileError(
        `Tipe berkas "${input.mimeType}" untuk "${input.name}" bukan audio yang didukung.`
      );
    }
    const size = input.sizeBytes || input.bytes.byteLength;
    if (size > MAX_MEDIA_BYTES) {
      const mb = (size / (1024 * 1024)).toFixed(1);
      throw new InvalidFileError(
        `Berkas "${input.name}" berukuran ${mb} MB. Batas pemrosesan di peramban adalah 500 MB.`
      );
    }
    return;
  }
  assertValidAudio(input);
}

function assertValidVideoOrAudio(input: DocumentInput): void {
  try {
    assertValidVideo(input);
  } catch (videoError) {
    try {
      assertValidAudio(input);
    } catch {
      throw videoError instanceof InvalidFileError
        ? videoError
        : new InvalidFileError('Berkas media tidak valid.');
    }
  }
}
