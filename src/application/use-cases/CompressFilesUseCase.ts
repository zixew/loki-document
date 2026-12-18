import {
  calculateCompressionStats,
  type CompressedImageItemResult,
  type ImageBatchCompressionResult,
  type ImageCompressionOptions,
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
  IPdfEngine,
} from '@/domain/ports/Engines';

const SUPPORTED_IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp']);
const SUPPORTED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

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
    private readonly archiveEngine: IArchiveEngine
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

    const normalizedOptions: PdfCompressionOptions = {
      ...options,
      jpegQuality: Math.max(0.3, Math.min(0.95, options.jpegQuality)),
    };

    onProgress?.({
      stage: 'reading',
      percent: 8,
      message: 'Membaca berkas PDF sumber...',
    });

    try {
      const compressedRaw = await this.pdfEngine.compressPdf(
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

      checkAbort(signal);

      onProgress?.({
        stage: 'exporting',
        percent: 95,
        message: 'Memverifikasi ukuran dan halaman hasil kompresi...',
      });

      const originalBytes = input.sizeBytes || input.bytes.byteLength;
      const shouldKeepOriginal =
        normalizedOptions.engineMode === 'structure' &&
        !normalizedOptions.stripMetadata &&
        compressedRaw.byteLength >= originalBytes;

      const finalBytes = shouldKeepOriginal ? input.bytes.slice() : compressedRaw;
      const pageCount = await this.pdfEngine.getPageCount(finalBytes);
      const stats = calculateCompressionStats(originalBytes, finalBytes.byteLength);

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
        usedEngineMode: normalizedOptions.engineMode,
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

    const normalizedOptions: ImageCompressionOptions = {
      ...options,
      quality: Math.max(0.1, Math.min(1, options.quality)),
    };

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

        const out = await this.imageCompressor.compressImage(
          {
            name: doc.name,
            mimeType: doc.mimeType,
            bytes: doc.bytes,
          },
          normalizedOptions
        );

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
          stats: calculateCompressionStats(origSize, compSize),
          width: out.width,
          height: out.height,
        });
      }

      const totalStats = calculateCompressionStats(totalOriginal, totalCompressed);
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
