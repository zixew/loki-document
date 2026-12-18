import type {
  DocumentInput,
  ImageInputItem,
  OutputArtifact,
  ProgressEvent,
  StructuredPage,
} from '@/domain/entities/Document';
import type {
  ImageConvertOptions,
  ImageConvertResult,
} from '@/domain/entities/ImageTools';
import {
  CancelledError,
  ConversionFailedError,
  DomainError,
  InvalidFileError,
} from '@/domain/errors/DomainError';
import type {
  IArchiveEngine,
  IDocxEngine,
  IImageConverter,
  IOcrEngine,
  IPdfEngine,
} from '@/domain/ports/Engines';
import { getExtension, stripExtension } from '../services/FileNameHelper';

const SUPPORTED_IMAGE_EXTS = new Set([
  'png',
  'jpg',
  'jpeg',
  'webp',
  'bmp',
  'gif',
  'svg',
  'ico',
]);

const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new CancelledError();
  }
}

function isSupportedImage(input: DocumentInput): boolean {
  const ext = getExtension(input.name);
  return SUPPORTED_IMAGE_EXTS.has(ext) || input.mimeType.toLowerCase().startsWith('image/');
}

function isPdfNativeImage(input: DocumentInput): boolean {
  const ext = getExtension(input.name);
  const mime = input.mimeType.toLowerCase();
  return (
    ext === 'png' ||
    ext === 'jpg' ||
    ext === 'jpeg' ||
    mime === 'image/png' ||
    mime === 'image/jpeg'
  );
}

export class ImageToolsUseCase {
  private readonly imageConverter: IImageConverter;
  private readonly pdfEngine: IPdfEngine;
  private readonly docxEngine: IDocxEngine;
  private readonly ocrEngine: IOcrEngine;
  private readonly archiveEngine: IArchiveEngine;

  constructor(
    imageConverter: IImageConverter,
    pdfEngine: IPdfEngine,
    docxEngine: IDocxEngine,
    ocrEngine: IOcrEngine,
    archiveEngine: IArchiveEngine
  ) {
    this.imageConverter = imageConverter;
    this.pdfEngine = pdfEngine;
    this.docxEngine = docxEngine;
    this.ocrEngine = ocrEngine;
    this.archiveEngine = archiveEngine;
  }

  public async convertImages(
    inputs: DocumentInput[],
    options: ImageConvertOptions,
    onProgress?: (event: ProgressEvent) => void,
    signal?: AbortSignal
  ): Promise<ImageConvertResult> {
    assertNotAborted(signal);

    if (!inputs || inputs.length === 0) {
      throw new InvalidFileError('Pilih minimal satu berkas gambar terlebih dahulu.');
    }

    for (const file of inputs) {
      if (!file.bytes || file.bytes.byteLength === 0) {
        throw new InvalidFileError(
          `Berkas gambar "${file.name}" kosong dan tidak dapat diproses.`
        );
      }
      if (!isSupportedImage(file)) {
        throw new InvalidFileError(
          `Format "${file.name}" tidak didukung. Gunakan PNG, JPG, WebP, BMP, GIF, SVG, atau ICO.`
        );
      }
    }

    try {
      switch (options.target) {
        case 'pdf':
          return await this.convertToPdf(inputs, onProgress, signal);
        case 'docx':
          return await this.convertToDocx(inputs, onProgress, signal);
        case 'txt':
          return await this.convertToOcrText(inputs, options, onProgress, signal);
        default:
          return await this.convertToRaster(inputs, options, onProgress, signal);
      }
    } catch (error) {
      if (error instanceof DomainError) {
        throw error;
      }
      const message =
        error instanceof Error ? error.message : 'Gagal mengonversi berkas gambar.';
      throw new ConversionFailedError(message);
    }
  }

  private async convertToPdf(
    inputs: DocumentInput[],
    onProgress?: (event: ProgressEvent) => void,
    signal?: AbortSignal
  ): Promise<ImageConvertResult> {
    onProgress?.({
      stage: 'reading',
      percent: 15,
      message: `Menyiapkan ${inputs.length} gambar untuk disusun ke PDF...`,
    });

    const items: ImageInputItem[] = [];
    for (let i = 0; i < inputs.length; i += 1) {
      assertNotAborted(signal);
      const file = inputs[i];
      if (isPdfNativeImage(file)) {
        items.push({
          name: file.name,
          mimeType: file.mimeType,
          bytes: file.bytes,
        });
      } else {
        const png = await this.imageConverter.toPngForEmbedding({
          name: file.name,
          mimeType: file.mimeType,
          bytes: file.bytes,
        });
        items.push({
          name: `${stripExtension(file.name)}.png`,
          mimeType: 'image/png',
          bytes: png.bytes,
        });
      }
      onProgress?.({
        stage: 'transforming',
        percent: 20 + Math.round(((i + 1) / inputs.length) * 50),
        message: `Menyiapkan gambar ${i + 1} dari ${inputs.length}...`,
      });
    }

    assertNotAborted(signal);
    const pdfBytes = await this.pdfEngine.imagesToPdf(items);
    assertNotAborted(signal);

    const baseName =
      inputs.length === 1
        ? stripExtension(inputs[0].name)
        : `${stripExtension(inputs[0].name)}-gabungan`;

    const artifact: OutputArtifact = {
      fileName: `${baseName}.pdf`,
      mimeType: 'application/pdf',
      bytes: pdfBytes,
      sizeBytes: pdfBytes.byteLength,
      pageCount: inputs.length,
    };

    onProgress?.({
      stage: 'exporting',
      percent: 100,
      message: 'Dokumen PDF dari gambar siap diunduh.',
    });

    return {
      primaryArtifact: artifact,
      individualArtifacts: [artifact],
    };
  }

  private async convertToDocx(
    inputs: DocumentInput[],
    onProgress?: (event: ProgressEvent) => void,
    signal?: AbortSignal
  ): Promise<ImageConvertResult> {
    onProgress?.({
      stage: 'reading',
      percent: 15,
      message: `Menyiapkan ${inputs.length} gambar untuk dokumen Word (.docx)...`,
    });

    const pages: StructuredPage[] = [];
    for (let i = 0; i < inputs.length; i += 1) {
      assertNotAborted(signal);
      const file = inputs[i];
      const embedded = await this.imageConverter.toPngForEmbedding({
        name: file.name,
        mimeType: file.mimeType,
        bytes: file.bytes,
      });
      assertNotAborted(signal);

      pages.push({
        pageNumber: i + 1,
        blocks: [
          {
            kind: 'page-image',
            imageBytes: embedded.bytes,
            widthPx: embedded.width,
            heightPx: embedded.height,
          },
        ],
      });

      onProgress?.({
        stage: 'transforming',
        percent: 20 + Math.round(((i + 1) / inputs.length) * 55),
        message: `Menyisipkan gambar ${i + 1} dari ${inputs.length}...`,
      });
    }

    const baseName =
      inputs.length === 1
        ? stripExtension(inputs[0].name)
        : `${stripExtension(inputs[0].name)}-gambar`;

    const docxBytes = await this.docxEngine.generateStructuredDocx(baseName, pages);
    assertNotAborted(signal);

    const artifact: OutputArtifact = {
      fileName: `${baseName}.docx`,
      mimeType: DOCX_MIME,
      bytes: docxBytes,
      sizeBytes: docxBytes.byteLength,
      pageCount: pages.length,
    };

    onProgress?.({
      stage: 'exporting',
      percent: 100,
      message: 'Dokumen Word (.docx) siap diunduh.',
    });

    return {
      primaryArtifact: artifact,
      individualArtifacts: [artifact],
    };
  }

  private async convertToOcrText(
    inputs: DocumentInput[],
    options: ImageConvertOptions,
    onProgress?: (event: ProgressEvent) => void,
    signal?: AbortSignal
  ): Promise<ImageConvertResult> {
    const language = options.ocrLanguage ?? 'ind+eng';
    const individualArtifacts: OutputArtifact[] = [];
    const previewSections: string[] = [];

    for (let i = 0; i < inputs.length; i += 1) {
      assertNotAborted(signal);
      const file = inputs[i];
      const baseName = stripExtension(file.name);

      onProgress?.({
        stage: 'ocr',
        percent: 10 + Math.round((i / inputs.length) * 75),
        message: `Memindai teks OCR pada ${file.name} (${language})...`,
      });

      let ocrInputBytes = file.bytes;
      if (!isPdfNativeImage(file)) {
        const png = await this.imageConverter.toPngForEmbedding({
          name: file.name,
          mimeType: file.mimeType,
          bytes: file.bytes,
        });
        ocrInputBytes = png.bytes;
      }

      const recognized = (
        await this.ocrEngine.recognize(
          ocrInputBytes,
          language,
          (ratio) => {
            const pct = 10 + Math.round(((i + ratio) / inputs.length) * 75);
            onProgress?.({
              stage: 'ocr',
              percent: Math.min(88, pct),
              message: `OCR ${file.name}: ${Math.round(ratio * 100)}%`,
            });
          },
          signal
        )
      ).trim();
      assertNotAborted(signal);

      const bytes = new TextEncoder().encode(recognized);
      individualArtifacts.push({
        fileName: `${baseName}.txt`,
        mimeType: 'text/plain;charset=utf-8',
        bytes,
        sizeBytes: bytes.byteLength,
        pageCount: 1,
      });

      previewSections.push(
        inputs.length > 1 ? `=== ${file.name} ===\n${recognized}` : recognized
      );
    }

    const previewText = previewSections.join('\n\n').trim();

    if (individualArtifacts.length === 1) {
      onProgress?.({
        stage: 'exporting',
        percent: 100,
        message: 'Hasil ekstraksi teks OCR siap diunduh.',
      });
      return {
        primaryArtifact: individualArtifacts[0],
        individualArtifacts,
        previewText,
      };
    }

    onProgress?.({
      stage: 'exporting',
      percent: 92,
      message: `Mengemas ${individualArtifacts.length} berkas teks ke arsip ZIP...`,
    });

    const zipBytes = await this.archiveEngine.createZip(
      individualArtifacts.map((art) => ({
        fileName: art.fileName,
        bytes: art.bytes,
      }))
    );
    assertNotAborted(signal);

    const primaryArtifact: OutputArtifact = {
      fileName: `${stripExtension(inputs[0].name)}-ocr-teks.zip`,
      mimeType: 'application/zip',
      bytes: zipBytes,
      sizeBytes: zipBytes.byteLength,
      pageCount: individualArtifacts.length,
    };

    onProgress?.({
      stage: 'exporting',
      percent: 100,
      message: 'Arsip teks OCR siap diunduh.',
    });

    return {
      primaryArtifact,
      individualArtifacts,
      previewText,
    };
  }

  private async convertToRaster(
    inputs: DocumentInput[],
    options: ImageConvertOptions,
    onProgress?: (event: ProgressEvent) => void,
    signal?: AbortSignal
  ): Promise<ImageConvertResult> {
    if (
      options.target === 'pdf' ||
      options.target === 'docx' ||
      options.target === 'txt'
    ) {
      throw new ConversionFailedError('Target raster tidak valid.');
    }

    const target = options.target;
    const individualArtifacts: OutputArtifact[] = [];

    for (let i = 0; i < inputs.length; i += 1) {
      assertNotAborted(signal);
      const file = inputs[i];
      onProgress?.({
        stage: 'transforming',
        percent: 15 + Math.round(((i + 0.5) / inputs.length) * 70),
        message: `Mengonversi ${file.name} ke ${target.toUpperCase()}...`,
      });

      const converted = await this.imageConverter.convertRaster(
        {
          name: file.name,
          mimeType: file.mimeType,
          bytes: file.bytes,
        },
        {
          target,
          quality: options.quality,
          maxWidth: options.maxWidth,
          backgroundColor: options.backgroundColor,
          icoSize: options.icoSize,
        }
      );
      assertNotAborted(signal);

      individualArtifacts.push({
        fileName: `${stripExtension(file.name)}.${converted.extension}`,
        mimeType: converted.mimeType,
        bytes: converted.bytes,
        sizeBytes: converted.bytes.byteLength,
        pageCount: 1,
      });
    }

    if (individualArtifacts.length === 1) {
      onProgress?.({
        stage: 'exporting',
        percent: 100,
        message: `Gambar ${target.toUpperCase()} siap diunduh.`,
      });
      return {
        primaryArtifact: individualArtifacts[0],
        individualArtifacts,
      };
    }

    onProgress?.({
      stage: 'exporting',
      percent: 92,
      message: `Mengemas ${individualArtifacts.length} gambar ke arsip ZIP...`,
    });

    const zipBytes = await this.archiveEngine.createZip(
      individualArtifacts.map((art) => ({
        fileName: art.fileName,
        bytes: art.bytes,
      }))
    );
    assertNotAborted(signal);

    const primaryArtifact: OutputArtifact = {
      fileName: `${stripExtension(inputs[0].name)}-${target}.zip`,
      mimeType: 'application/zip',
      bytes: zipBytes,
      sizeBytes: zipBytes.byteLength,
      pageCount: individualArtifacts.length,
    };

    onProgress?.({
      stage: 'exporting',
      percent: 100,
      message: 'Arsip gambar siap diunduh.',
    });

    return {
      primaryArtifact,
      individualArtifacts,
    };
  }
}
