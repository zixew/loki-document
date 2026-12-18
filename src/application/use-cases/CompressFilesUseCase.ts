import {
  calculateCompressionStats,
  type CompressedImageItemResult,
  type CompressedImageOutput,
  type ImageBatchCompressionResult,
  type ImageCompressionOptions,
  type OfficeCompressionEngineOutput,
  type OfficeCompressionOptions,
  type OfficeCompressionResult,
  type OfficeDocumentKind,
  type OfficeMaxImageWidth,
  type PdfCompressionDpi,
  type PdfCompressionEngineMode,
  type PdfCompressionOptions,
  type PdfCompressionResult,
} from '@/domain/entities/Compression';
import type {
  ArchiveEntry,
  DocumentInput,
  OutputArtifact,
  ProgressEvent,
} from '@/domain/entities/Document';
import {
  CancelledError,
  ConversionFailedError,
  DomainError,
  InvalidFileError,
} from '@/domain/errors/DomainError';
import type {
  IArchiveEngine,
  IImageCompressor,
  IOfficeCompressor,
  IPdfEngine,
} from '@/domain/ports/Engines';

const SUPPORTED_IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp']);
const SUPPORTED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

const PDF_TARGET_STEPS: ReadonlyArray<{
  dpi: PdfCompressionDpi;
  jpegQuality: number;
}> = [
  { dpi: 150, jpegQuality: 0.75 },
  { dpi: 120, jpegQuality: 0.58 },
  { dpi: 96, jpegQuality: 0.42 },
  { dpi: 72, jpegQuality: 0.3 },
];

const OFFICE_TARGET_STEPS: ReadonlyArray<{
  imageQuality: number;
  maxImageWidth: OfficeMaxImageWidth;
}> = [
  { imageQuality: 78, maxImageWidth: '1600' },
  { imageQuality: 55, maxImageWidth: '1080' },
  { imageQuality: 35, maxImageWidth: '720' },
];

const IMAGE_TARGET_RESIZE_STEPS: ReadonlyArray<'1280' | '800'> = ['1280', '800'];

function assertValidTargetSizeKb(targetSizeKb: number | undefined): void {
  if (targetSizeKb !== undefined && (!Number.isFinite(targetSizeKb) || targetSizeKb <= 0)) {
    throw new InvalidFileError('Target ukuran berkas harus lebih besar dari 0 KB.');
  }
}

function getExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(dot + 1).toLowerCase() : '';
}

function getBaseName(fileName: string): string {
  const trimmed = fileName.trim();
  const dot = trimmed.lastIndexOf('.');
  const raw = dot > 0 ? trimmed.slice(0, dot) : trimmed;
  return raw.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'berkas';
}

function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new CancelledError();
  }
}

function isPdfInput(input: DocumentInput): boolean {
  return (
    getExtension(input.name) === 'pdf' ||
    input.mimeType.toLowerCase() === 'application/pdf'
  );
}

function isImageInput(input: DocumentInput): boolean {
  const ext = getExtension(input.name);
  const mime = input.mimeType.toLowerCase();
  return SUPPORTED_IMAGE_EXTS.has(ext) || SUPPORTED_IMAGE_MIMES.has(mime);
}

export class CompressFilesUseCase {
  constructor(
    private readonly pdfEngine: IPdfEngine,
    private readonly imageCompressor: IImageCompressor,
    private readonly archiveEngine: IArchiveEngine,
    private readonly officeCompressor?: IOfficeCompressor
  ) {}

  public async compressPdf(
    input: DocumentInput,
    options: PdfCompressionOptions,
    onProgress?: (event: ProgressEvent) => void,
    signal?: AbortSignal
  ): Promise<PdfCompressionResult> {
    checkAbort(signal);

    if (!input || !input.bytes || input.bytes.byteLength === 0) {
      throw new InvalidFileError('Berkas PDF kosong atau tidak dapat dibaca.');
    }

    if (!isPdfInput(input)) {
      throw new InvalidFileError(
        `Format berkas "${input.name}" bukan PDF. Unggah berkas berformat .pdf.`
      );
    }

    assertValidTargetSizeKb(options.targetSizeKb);

    const normalizedOptions: PdfCompressionOptions = {
      ...options,
      jpegQuality: Math.max(0.3, Math.min(0.95, options.jpegQuality)),
    };
    const hasTarget =
      normalizedOptions.targetSizeKb !== undefined && normalizedOptions.targetSizeKb > 0;
    const targetBytes = hasTarget ? Math.round(normalizedOptions.targetSizeKb! * 1024) : undefined;

    onProgress?.({
      stage: 'reading',
      percent: 8,
      message: 'Membaca berkas PDF sumber...',
    });

    try {
      let compressedRaw: Uint8Array;
      let usedEngineMode: PdfCompressionEngineMode = normalizedOptions.engineMode;

      if (hasTarget && targetBytes !== undefined) {
        let bestBytes: Uint8Array | null = null;

        if (normalizedOptions.engineMode === 'structure') {
          const structureOut = await this.pdfEngine.compressPdf(
            input.bytes,
            {
              ...normalizedOptions,
              engineMode: 'structure',
              stripMetadata: true,
            },
            (ratio, message) => {
              const pct = Math.min(28, Math.max(12, Math.round(12 + ratio * 16)));
              onProgress?.({ stage: 'transforming', percent: pct, message });
            },
            signal
          );
          checkAbort(signal);
          bestBytes = structureOut;
          usedEngineMode = 'structure';
        }

        if (!bestBytes || bestBytes.byteLength > targetBytes) {
          for (let stepIdx = 0; stepIdx < PDF_TARGET_STEPS.length; stepIdx += 1) {
            checkAbort(signal);
            const step = PDF_TARGET_STEPS[stepIdx];
            const bandStart = 28 + Math.round((stepIdx / PDF_TARGET_STEPS.length) * 64);
            const bandSpan = Math.round(64 / PDF_TARGET_STEPS.length);

            const candidate = await this.pdfEngine.compressPdf(
              input.bytes,
              {
                ...normalizedOptions,
                engineMode: 'raster',
                dpi: step.dpi,
                jpegQuality: step.jpegQuality,
                stripMetadata: true,
              },
              (ratio, message) => {
                const pct = Math.min(92, Math.max(bandStart, Math.round(bandStart + ratio * bandSpan)));
                onProgress?.({ stage: 'transforming', percent: pct, message });
              },
              signal
            );
            checkAbort(signal);

            if (!bestBytes || candidate.byteLength < bestBytes.byteLength) {
              bestBytes = candidate;
              usedEngineMode = 'raster';
            }
            if (bestBytes.byteLength <= targetBytes) {
              break;
            }
          }
        }

        compressedRaw = bestBytes!;
      } else {
        compressedRaw = await this.pdfEngine.compressPdf(
          input.bytes,
          normalizedOptions,
          (ratio, message) => {
            const pct = Math.min(92, Math.max(12, Math.round(12 + ratio * 80)));
            onProgress?.({
              stage: 'transforming',
              percent: pct,
              message,
            });
          },
          signal
        );
      }

      checkAbort(signal);

      onProgress?.({
        stage: 'exporting',
        percent: 95,
        message: 'Memverifikasi ukuran dan halaman hasil kompresi...',
      });

      const originalBytes = input.sizeBytes || input.bytes.byteLength;
      const shouldKeepOriginal =
        !hasTarget &&
        usedEngineMode === 'structure' &&
        !normalizedOptions.stripMetadata &&
        compressedRaw.byteLength >= originalBytes;

      const finalBytes = shouldKeepOriginal ? input.bytes.slice() : compressedRaw;
      const pageCount = await this.pdfEngine.getPageCount(finalBytes);
      const stats = calculateCompressionStats(originalBytes, finalBytes.byteLength, targetBytes);

      const fileName = `${getBaseName(input.name)}-terkompresi.pdf`;
      const artifact: OutputArtifact = {
        fileName,
        mimeType: 'application/pdf',
        bytes: finalBytes,
        sizeBytes: finalBytes.byteLength,
        pageCount,
      };

      onProgress?.({
        stage: 'exporting',
        percent: 100,
        message: 'Kompresi PDF selesai.',
      });

      return {
        artifact,
        stats,
        usedEngineMode,
        keptOriginalBytes: shouldKeepOriginal,
      };
    } catch (err) {
      if (err instanceof DomainError) {
        throw err;
      }
      throw new ConversionFailedError(
        err instanceof Error
          ? `Gagal mengompresi PDF: ${err.message}`
          : 'Gagal mengompresi berkas PDF.'
      );
    }
  }

  public compressDocx(
    input: DocumentInput,
    options: OfficeCompressionOptions,
    onProgress?: (event: ProgressEvent) => void,
    signal?: AbortSignal
  ): Promise<OfficeCompressionResult> {
    return this.compressOffice(input, 'docx', options, onProgress, signal);
  }

  public compressXlsx(
    input: DocumentInput,
    options: OfficeCompressionOptions,
    onProgress?: (event: ProgressEvent) => void,
    signal?: AbortSignal
  ): Promise<OfficeCompressionResult> {
    return this.compressOffice(input, 'xlsx', options, onProgress, signal);
  }

  private async compressOffice(
    input: DocumentInput,
    kind: OfficeDocumentKind,
    options: OfficeCompressionOptions,
    onProgress?: (event: ProgressEvent) => void,
    signal?: AbortSignal
  ): Promise<OfficeCompressionResult> {
    checkAbort(signal);

    if (!this.officeCompressor) {
      throw new ConversionFailedError('Mesin kompresi Office belum terpasang.');
    }
    if (!input || !input.bytes || input.bytes.byteLength === 0) {
      throw new InvalidFileError(`Berkas .${kind} kosong atau tidak dapat dibaca.`);
    }
    if (getExtension(input.name) !== kind) {
      throw new InvalidFileError(
        `Format berkas "${input.name}" bukan .${kind}. Unggah berkas berformat .${kind}.`
      );
    }

    assertValidTargetSizeKb(options.targetSizeKb);

    const normalized: OfficeCompressionOptions = {
      ...options,
      imageQuality: Math.max(30, Math.min(95, Math.round(options.imageQuality))),
    };
    const hasTarget = normalized.targetSizeKb !== undefined && normalized.targetSizeKb > 0;
    const targetBytes = hasTarget ? Math.round(normalized.targetSizeKb! * 1024) : undefined;

    onProgress?.({ stage: 'reading', percent: 5, message: 'Membuka arsip Office...' });

    try {
      let engineOutput: OfficeCompressionEngineOutput;

      if (hasTarget && targetBytes !== undefined) {
        let bestOutput: OfficeCompressionEngineOutput | null = null;
        for (let stepIdx = 0; stepIdx < OFFICE_TARGET_STEPS.length; stepIdx += 1) {
          checkAbort(signal);
          const step = OFFICE_TARGET_STEPS[stepIdx];
          const bandStart = 10 + Math.round((stepIdx / OFFICE_TARGET_STEPS.length) * 82);
          const bandSpan = Math.round(82 / OFFICE_TARGET_STEPS.length);

          const candidate = await this.officeCompressor.compressOoxml(
            input.bytes,
            kind,
            {
              ...normalized,
              imageQuality: step.imageQuality,
              maxImageWidth: step.maxImageWidth,
              stripMetadata: true,
              removeThumbnail: true,
            },
            (ratio, message) =>
              onProgress?.({
                stage: 'transforming',
                percent: Math.min(92, Math.max(bandStart, Math.round(bandStart + ratio * bandSpan))),
                message,
              }),
            signal
          );
          checkAbort(signal);

          if (!bestOutput || candidate.bytes.byteLength < bestOutput.bytes.byteLength) {
            bestOutput = candidate;
          }
          if (bestOutput.bytes.byteLength <= targetBytes) {
            break;
          }
        }
        engineOutput = bestOutput!;
      } else {
        engineOutput = await this.officeCompressor.compressOoxml(
          input.bytes,
          kind,
          normalized,
          (ratio, message) =>
            onProgress?.({
              stage: 'transforming',
              percent: Math.min(92, Math.max(10, Math.round(ratio * 92))),
              message,
            }),
          signal
        );
      }

      checkAbort(signal);

      const originalBytes = input.sizeBytes || input.bytes.byteLength;
      const keepOriginal = engineOutput.bytes.byteLength >= originalBytes;
      const finalBytes = keepOriginal ? input.bytes.slice() : engineOutput.bytes;
      const stats = calculateCompressionStats(originalBytes, finalBytes.byteLength, targetBytes);

      onProgress?.({ stage: 'exporting', percent: 100, message: 'Kompresi selesai.' });

      return {
        artifact: {
          fileName: `${getBaseName(input.name)}-terkompresi.${kind}`,
          mimeType:
            kind === 'docx'
              ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
              : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          bytes: finalBytes,
          sizeBytes: finalBytes.byteLength,
          pageCount: 0,
        },
        stats,
        keptOriginalBytes: keepOriginal,
        imagesTotal: engineOutput.imagesTotal,
        imagesRecompressed: engineOutput.imagesRecompressed,
      };
    } catch (err) {
      if (err instanceof DomainError) {
        throw err;
      }
      throw new ConversionFailedError(
        err instanceof Error
          ? `Gagal mengompresi berkas .${kind}: ${err.message}`
          : `Gagal mengompresi berkas .${kind}.`
      );
    }
  }

  public async compressImages(
    inputs: DocumentInput[],
    options: ImageCompressionOptions,
    onProgress?: (event: ProgressEvent) => void,
    signal?: AbortSignal
  ): Promise<ImageBatchCompressionResult> {
    checkAbort(signal);

    if (!inputs || inputs.length === 0) {
      throw new InvalidFileError('Pilih minimal satu berkas gambar untuk dikompresi.');
    }

    for (const item of inputs) {
      if (!item.bytes || item.bytes.byteLength === 0) {
        throw new InvalidFileError(`Berkas gambar "${item.name}" kosong dan tidak valid.`);
      }
      if (!isImageInput(item)) {
        throw new InvalidFileError(
          `Format "${item.name}" tidak didukung. Gunakan gambar PNG, JPG, atau WebP.`
        );
      }
    }

    assertValidTargetSizeKb(options.targetSizeKb);

    const normalizedOptions: ImageCompressionOptions = {
      ...options,
      quality: Math.max(0.1, Math.min(1, options.quality)),
    };
    const hasTarget =
      normalizedOptions.targetSizeKb !== undefined && normalizedOptions.targetSizeKb > 0;
    const targetBytes = hasTarget ? Math.round(normalizedOptions.targetSizeKb! * 1024) : undefined;

    onProgress?.({
      stage: 'reading',
      percent: 5,
      message: `Menyiapkan ${inputs.length} berkas gambar...`,
    });

    const items: CompressedImageItemResult[] = [];
    const usedNames = new Map<string, number>();
    let totalOriginal = 0;
    let totalCompressed = 0;

    try {
      for (let i = 0; i < inputs.length; i += 1) {
        checkAbort(signal);

        const doc = inputs[i];
        const stepStart = Math.round(10 + (i / inputs.length) * 78);
        onProgress?.({
          stage: 'transforming',
          percent: stepStart,
          message: `Mengompresi gambar ${i + 1} dari ${inputs.length}: ${doc.name}`,
        });

        const imgInput = {
          name: doc.name,
          mimeType: doc.mimeType,
          bytes: doc.bytes,
        };

        let out: CompressedImageOutput;
        if (hasTarget && targetBytes !== undefined) {
          const isSourcePng =
            getExtension(doc.name) === 'png' || doc.mimeType.toLowerCase() === 'image/png';
          const effectiveFormat =
            normalizedOptions.outputFormat === 'png' ||
            (normalizedOptions.outputFormat === 'original' && isSourcePng)
              ? 'webp'
              : normalizedOptions.outputFormat;

          const baseTargetOpts: ImageCompressionOptions = {
            ...normalizedOptions,
            outputFormat: effectiveFormat,
          };

          let low = 0.15;
          let high = 0.95;
          let bestFitting: CompressedImageOutput | null = null;
          let smallestOverall: CompressedImageOutput | null = null;

          for (let iter = 0; iter < 5; iter += 1) {
            checkAbort(signal);
            const mid = Math.round(((low + high) / 2) * 100) / 100;
            const attempt = await this.imageCompressor.compressImage(imgInput, {
              ...baseTargetOpts,
              quality: mid,
            });
            if (!smallestOverall || attempt.bytes.byteLength < smallestOverall.bytes.byteLength) {
              smallestOverall = attempt;
            }
            if (attempt.bytes.byteLength <= targetBytes) {
              bestFitting = attempt;
              low = mid;
            } else {
              high = mid;
            }
          }

          if (!bestFitting) {
            for (const preset of IMAGE_TARGET_RESIZE_STEPS) {
              checkAbort(signal);
              const attempt = await this.imageCompressor.compressImage(imgInput, {
                ...baseTargetOpts,
                quality: 0.15,
                resizePreset: preset,
              });
              if (!smallestOverall || attempt.bytes.byteLength < smallestOverall.bytes.byteLength) {
                smallestOverall = attempt;
              }
              if (attempt.bytes.byteLength <= targetBytes) {
                bestFitting = attempt;
                break;
              }
            }
          }

          out = bestFitting ?? smallestOverall!;
        } else {
          out = await this.imageCompressor.compressImage(imgInput, normalizedOptions);
        }

        checkAbort(signal);

        const base = getBaseName(doc.name);
        const key = `${base}.${out.extension}`;
        const seen = usedNames.get(key) ?? 0;
        usedNames.set(key, seen + 1);
        const fileName =
          seen === 0
            ? `${base}-kompres.${out.extension}`
            : `${base}-kompres-${seen + 1}.${out.extension}`;

        const origSize = doc.sizeBytes || doc.bytes.byteLength;
        const compSize = out.bytes.byteLength;
        totalOriginal += origSize;
        totalCompressed += compSize;

        const artifact: OutputArtifact = {
          fileName,
          mimeType: out.mimeType,
          bytes: out.bytes,
          sizeBytes: compSize,
          pageCount: 1,
        };

        items.push({
          originalName: doc.name,
          artifact,
          stats: calculateCompressionStats(origSize, compSize, targetBytes),
          width: out.width,
          height: out.height,
        });
      }

      const totalStats =
        hasTarget && targetBytes !== undefined
          ? {
              ...calculateCompressionStats(
                totalOriginal,
                totalCompressed,
                targetBytes * items.length
              ),
              targetSizeMet: items.every((entry) => entry.stats.targetSizeMet === true),
            }
          : calculateCompressionStats(totalOriginal, totalCompressed);
      const individualArtifacts = items.map((entry) => entry.artifact);

      let primaryArtifact: OutputArtifact;
      if (items.length === 1) {
        primaryArtifact = items[0].artifact;
      } else {
        onProgress?.({
          stage: 'exporting',
          percent: 93,
          message: 'Mengemas seluruh gambar terkompresi ke arsip ZIP...',
        });

        const entries: ArchiveEntry[] = items.map((entry) => ({
          fileName: entry.artifact.fileName,
          bytes: entry.artifact.bytes,
        }));
        const zipBytes = await this.archiveEngine.createZip(entries);
        primaryArtifact = {
          fileName: 'LokiDocument-Gambar-Terkompresi.zip',
          mimeType: 'application/zip',
          bytes: zipBytes,
          sizeBytes: zipBytes.byteLength,
          pageCount: items.length,
        };
      }

      onProgress?.({
        stage: 'exporting',
        percent: 100,
        message: 'Kompresi gambar selesai.',
      });

      return {
        primaryArtifact,
        individualArtifacts,
        items,
        totalStats,
      };
    } catch (err) {
      if (err instanceof DomainError) {
        throw err;
      }
      throw new ConversionFailedError(
        err instanceof Error
          ? `Gagal mengompresi gambar: ${err.message}`
          : 'Gagal mengompresi berkas gambar.'
      );
    }
  }
}
