import type {
  ConversionRequest,
  ConversionResult,
  DocumentInput,
  ImageExportFormat,
  OutputArtifact,
  PageLayoutData,
  PositionedTextItem,
  ProgressEvent,
  StructuredPage,
} from '@/domain/entities/Document';
import {
  CancelledError,
  ConversionFailedError,
  DomainError,
  InvalidFileError,
} from '@/domain/errors/DomainError';
import type {
  IArchiveEngine,
  IDocxEngine,
  IOcrEngine,
  IPdfEngine,
  IXlsxEngine,
} from '@/domain/ports/Engines';
import { getExtension, stripExtension } from '../services/FileNameHelper';
import { analyzePageLayout } from '../services/LayoutAnalyzer';

const IMAGE_MIME_MAP: Record<ImageExportFormat, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
};

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new CancelledError();
  }
}

const RTF_SKIP_DESTINATIONS = new Set([
  'fonttbl',
  'colortbl',
  'stylesheet',
  'info',
  'pict',
  'object',
  'header',
  'footer',
  'listtable',
  'listoverridetable',
  'revtbl',
]);

function removeRtfHeaderGroups(rtf: string): string {
  let out = '';
  let i = 0;
  const len = rtf.length;

  while (i < len) {
    if (rtf[i] === '{' && (i === 0 || rtf[i - 1] !== '\\')) {
      const rest = rtf.slice(i + 1);
      const isIgnorable = rest.startsWith('\\*');
      const destMatch = rest.match(/^\\([a-zA-Z]+)/);
      if (isIgnorable || (destMatch && RTF_SKIP_DESTINATIONS.has(destMatch[1]))) {
        let depth = 1;
        i += 1;
        while (i < len && depth > 0) {
          if (rtf[i] === '\\' && i + 1 < len) {
            i += 2;
            continue;
          }
          if (rtf[i] === '{') {
            depth += 1;
          } else if (rtf[i] === '}') {
            depth -= 1;
          }
          i += 1;
        }
        continue;
      }
    }
    out += rtf[i];
    i += 1;
  }

  return out;
}

export function stripRtfControlWords(rtf: string): string {
  const withoutHeaders = removeRtfHeaderGroups(rtf);
  const PLACEHOLDER_BS = '\u0000BS\u0000';
  const PLACEHOLDER_LB = '\u0000LB\u0000';
  const PLACEHOLDER_RB = '\u0000RB\u0000';

  return withoutHeaders
    .replace(/\\\\/g, PLACEHOLDER_BS)
    .replace(/\\\{/g, PLACEHOLDER_LB)
    .replace(/\\\}/g, PLACEHOLDER_RB)
    .replace(/\\~/g, ' ')
    .replace(/\\_/g, '-')
    .replace(/\\-/g, '')
    .replace(/\\par(?![a-zA-Z]) ?/g, '\n')
    .replace(/\\line(?![a-zA-Z]) ?/g, '\n')
    .replace(/\\tab(?![a-zA-Z]) ?/g, '  ')
    .replace(/\\u(-?\d+)[?]?/g, (_, codeStr: string) => {
      const rawCode = Number.parseInt(codeStr, 10);
      const charCode = rawCode < 0 ? rawCode + 65536 : rawCode;
      return String.fromCharCode(charCode);
    })
    .replace(/\\'([0-9a-fA-F]{2})/g, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16))
    )
    .replace(/\\[a-zA-Z]+-?\d* ?/g, '')
    .replace(/[{}]/g, '')
    .replace(new RegExp(PLACEHOLDER_BS, 'g'), '\\')
    .replace(new RegExp(PLACEHOLDER_LB, 'g'), '{')
    .replace(new RegExp(PLACEHOLDER_RB, 'g'), '}')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function readPngDimensions(
  bytes: Uint8Array
): { width: number; height: number } | null {
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = view.getUint32(16, false);
    const height = view.getUint32(20, false);
    if (width > 0 && height > 0) {
      return { width, height };
    }
  }
  return null;
}

function plainTextToPageLayout(text: string): PageLayoutData {
  const lines = text
    .replace(/\r\n/g, '\n')
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const items: PositionedTextItem[] = lines.map((line, idx) => ({
    text: line,
    x: 40,
    y: 48 + idx * 18,
    width: Math.min(515, Math.max(40, line.length * 6)),
    height: 12,
    fontSize: 11,
    isBold: false,
    isItalic: false,
  }));

  return {
    pageWidth: 595,
    pageHeight: 842,
    items,
  };
}

export class ConvertDocumentUseCase {
  private readonly pdfEngine: IPdfEngine;
  private readonly ocrEngine: IOcrEngine;
  private readonly docxEngine: IDocxEngine;
  private readonly archiveEngine: IArchiveEngine;
  private readonly xlsxEngine?: IXlsxEngine;

  constructor(
    pdfEngine: IPdfEngine,
    ocrEngine: IOcrEngine,
    docxEngine: IDocxEngine,
    archiveEngine: IArchiveEngine,
    xlsxEngine?: IXlsxEngine
  ) {
    this.pdfEngine = pdfEngine;
    this.ocrEngine = ocrEngine;
    this.docxEngine = docxEngine;
    this.archiveEngine = archiveEngine;
    this.xlsxEngine = xlsxEngine;
  }

  public async execute(
    request: ConversionRequest,
    onProgress?: (event: ProgressEvent) => void,
    signal?: AbortSignal
  ): Promise<ConversionResult> {
    if (!request.inputs || request.inputs.length === 0) {
      throw new InvalidFileError('Pilih minimal satu berkas dokumen terlebih dahulu.');
    }

    assertNotAborted(signal);

    try {
      switch (request.format) {
        case 'pdf-to-docx':
          return await this.convertPdfToDocx(request, onProgress, signal);
        case 'pdf-to-xlsx':
          return await this.convertPdfToXlsx(request, onProgress, signal);
        case 'pdf-to-png':
          return await this.convertPdfToImages(request, 'png', onProgress, signal);
        case 'pdf-to-jpg':
          return await this.convertPdfToImages(request, 'jpg', onProgress, signal);
        case 'pdf-to-webp':
          return await this.convertPdfToImages(request, 'webp', onProgress, signal);
        case 'images-to-pdf':
          return await this.convertImagesToPdf(request, onProgress, signal);
        case 'text-to-pdf':
          return await this.convertTextToPdf(request, onProgress, signal);
      }
    } catch (error) {
      if (error instanceof DomainError) {
        throw error;
      }
      const message =
        error instanceof Error
          ? error.message
          : 'Terjadi kesalahan saat memproses dokumen.';
      throw new ConversionFailedError(message);
    }
  }

  private async extractStructuredPagesFromPdf(
    file: DocumentInput,
    request: ConversionRequest,
    onProgress?: (event: ProgressEvent) => void,
    signal?: AbortSignal
  ): Promise<{ structuredPages: StructuredPage[]; usedOcrPages: number[] }> {
    onProgress?.({
      stage: 'reading',
      percent: 10,
      message: `Membaca tata letak dan teks halaman ${file.name}...`,
    });

    const positionedPages = await this.pdfEngine.extractPositionedTextPerPage(file.bytes);
    assertNotAborted(signal);

    const totalPages = positionedPages.length;
    if (totalPages === 0) {
      throw new InvalidFileError('Berkas PDF tidak memiliki halaman yang dapat dibaca.');
    }

    const structuredPages: StructuredPage[] = [];
    const usedOcrPages: number[] = [];

    for (let i = 0; i < totalPages; i += 1) {
      assertNotAborted(signal);
      const pageData = positionedPages[i] ?? {
        pageWidth: 595,
        pageHeight: 842,
        items: [],
      };
      const rawTextLength = pageData.items
        .map((it) => it.text.trim())
        .join(' ')
        .trim().length;

      const shouldRunOcr =
        request.ocrMode === 'force' ||
        (request.ocrMode === 'auto' && rawTextLength < 20);

      let resolvedPageData: PageLayoutData = pageData;

      if (shouldRunOcr) {
        usedOcrPages.push(i + 1);
        const pageBasePercent = 20 + Math.round((i / totalPages) * 55);
        onProgress?.({
          stage: 'ocr',
          percent: pageBasePercent,
          message: `Memindai OCR halaman ${i + 1} dari ${totalPages} (${request.ocrLanguage})...`,
        });

        const ocrDpi = Math.max(220, request.dpi);
        const pageImage = await this.pdfEngine.renderPageToImage(
          file.bytes,
          i,
          'png',
          ocrDpi
        );
        assertNotAborted(signal);

        const ocrProgressCb = (ocrRatio: number) => {
          const innerPercent =
            20 + Math.round(((i + ocrRatio) / totalPages) * 55);
          onProgress?.({
            stage: 'ocr',
            percent: Math.min(75, innerPercent),
            message: `OCR halaman ${i + 1}/${totalPages}: ${Math.round(ocrRatio * 100)}%`,
          });
        };

        let ocrLayout: PageLayoutData;
        if (this.ocrEngine.recognizeWithLayout) {
          ocrLayout = await this.ocrEngine.recognizeWithLayout(
            pageImage,
            request.ocrLanguage,
            ocrProgressCb,
            signal
          );
        } else {
          const ocrText = await this.ocrEngine.recognize(
            pageImage,
            request.ocrLanguage,
            ocrProgressCb,
            signal
          );
          ocrLayout = plainTextToPageLayout(ocrText);
        }
        assertNotAborted(signal);

        if (ocrLayout.items.length > 0) {
          resolvedPageData = ocrLayout;
        } else if (pageData.items.length > 0) {
          resolvedPageData = pageData;
        } else {
          const dims = readPngDimensions(pageImage);
          resolvedPageData = {
            ...pageData,
            items: [],
            fallbackImageBytes: pageImage,
            fallbackImageWidth: dims?.width ?? Math.round((pageData.pageWidth || 595) * (ocrDpi / 72)),
            fallbackImageHeight: dims?.height ?? Math.round((pageData.pageHeight || 842) * (ocrDpi / 72)),
          };
        }
      } else {
        const transformPercent = 20 + Math.round(((i + 1) / totalPages) * 55);
        onProgress?.({
          stage: 'transforming',
          percent: transformPercent,
          message: `Menganalisis struktur dan tabel halaman ${i + 1} dari ${totalPages}...`,
        });

        if (request.ocrMode === 'off' && rawTextLength < 5) {
          const fallbackDpi = Math.max(200, request.dpi);
          const pageImage = await this.pdfEngine.renderPageToImage(
            file.bytes,
            i,
            'png',
            fallbackDpi
          );
          assertNotAborted(signal);
          const dims = readPngDimensions(pageImage);
          resolvedPageData = {
            ...pageData,
            items: [],
            fallbackImageBytes: pageImage,
            fallbackImageWidth: dims?.width ?? Math.round((pageData.pageWidth || 595) * (fallbackDpi / 72)),
            fallbackImageHeight: dims?.height ?? Math.round((pageData.pageHeight || 842) * (fallbackDpi / 72)),
          };
        }
      }

      structuredPages.push(analyzePageLayout(resolvedPageData, i + 1));
    }

    return { structuredPages, usedOcrPages };
  }

  private async convertPdfToDocx(
    request: ConversionRequest,
    onProgress?: (event: ProgressEvent) => void,
    signal?: AbortSignal
  ): Promise<ConversionResult> {
    const file = request.inputs[0];
    if (getExtension(file.name) !== 'pdf' && file.mimeType !== 'application/pdf') {
      throw new InvalidFileError(
        'Format PDF ke DOCX memerlukan berkas sumber berformat PDF.'
      );
    }
    if (file.bytes.byteLength === 0) {
      throw new InvalidFileError('Berkas PDF kosong dan tidak dapat dikonversi.');
    }

    const baseName = stripExtension(file.name);
    const layoutMode = request.docxLayoutMode ?? 'structured';

    if (layoutMode === 'exact-visual') {
      onProgress?.({
        stage: 'reading',
        percent: 12,
        message: `Membaca jumlah halaman ${file.name} untuk replika visual...`,
      });

      const totalPages = await this.pdfEngine.getPageCount(file.bytes);
      assertNotAborted(signal);

      if (totalPages === 0) {
        throw new InvalidFileError('Berkas PDF tidak memiliki halaman yang dapat dibaca.');
      }

      const renderDpi = Math.max(200, request.dpi);
      const visualPages: StructuredPage[] = [];

      for (let i = 0; i < totalPages; i += 1) {
        assertNotAborted(signal);
        const pct = 18 + Math.round(((i + 0.5) / totalPages) * 62);
        onProgress?.({
          stage: 'transforming',
          percent: pct,
          message: `Merender replika halaman ${i + 1} dari ${totalPages} pada ${renderDpi} DPI...`,
        });

        const pageImage = await this.pdfEngine.renderPageToImage(
          file.bytes,
          i,
          'png',
          renderDpi
        );
        assertNotAborted(signal);

        const dims = readPngDimensions(pageImage);
        visualPages.push({
          pageNumber: i + 1,
          blocks: [
            {
              kind: 'page-image',
              imageBytes: pageImage,
              widthPx: dims?.width ?? Math.round(595 * (renderDpi / 72)),
              heightPx: dims?.height ?? Math.round(842 * (renderDpi / 72)),
            },
          ],
        });
      }

      onProgress?.({
        stage: 'transforming',
        percent: 86,
        message: 'Menyusun halaman replika visual ke dokumen Word (.docx)...',
      });

      const docxBytes = await this.docxEngine.generateStructuredDocx(baseName, visualPages);
      assertNotAborted(signal);

      onProgress?.({
        stage: 'exporting',
        percent: 100,
        message: 'Berkas DOCX replika visual siap diunduh.',
      });

      const artifact: OutputArtifact = {
        fileName: `${baseName}.docx`,
        mimeType:
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        bytes: docxBytes,
        sizeBytes: docxBytes.byteLength,
        pageCount: totalPages,
      };

      return {
        primaryArtifact: artifact,
        individualArtifacts: [artifact],
        usedOcrPages: [],
      };
    }

    const { structuredPages, usedOcrPages } =
      await this.extractStructuredPagesFromPdf(file, request, onProgress, signal);

    onProgress?.({
      stage: 'transforming',
      percent: 82,
      message: 'Menyusun tabel, judul, dan paragraf dokumen Word (.docx)...',
    });

    const docxBytes = await this.docxEngine.generateStructuredDocx(baseName, structuredPages);
    assertNotAborted(signal);

    onProgress?.({
      stage: 'exporting',
      percent: 100,
      message: 'Berkas DOCX siap diunduh.',
    });

    const artifact: OutputArtifact = {
      fileName: `${baseName}.docx`,
      mimeType:
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      bytes: docxBytes,
      sizeBytes: docxBytes.byteLength,
      pageCount: structuredPages.length,
    };

    return {
      primaryArtifact: artifact,
      individualArtifacts: [artifact],
      usedOcrPages,
    };
  }

  private async convertPdfToXlsx(
    request: ConversionRequest,
    onProgress?: (event: ProgressEvent) => void,
    signal?: AbortSignal
  ): Promise<ConversionResult> {
    if (!this.xlsxEngine) {
      throw new ConversionFailedError('Mesin ekspor Excel (.xlsx) tidak tersedia.');
    }

    const file = request.inputs[0];
    if (getExtension(file.name) !== 'pdf' && file.mimeType !== 'application/pdf') {
      throw new InvalidFileError(
        'Format PDF ke Excel (.xlsx) memerlukan berkas sumber berformat PDF.'
      );
    }
    if (file.bytes.byteLength === 0) {
      throw new InvalidFileError('Berkas PDF kosong dan tidak dapat dikonversi.');
    }

    const { structuredPages, usedOcrPages } =
      await this.extractStructuredPagesFromPdf(file, request, onProgress, signal);

    onProgress?.({
      stage: 'transforming',
      percent: 84,
      message: 'Menyusun lembar kerja dan tabel Excel (.xlsx)...',
    });

    const baseName = stripExtension(file.name);
    const xlsxBytes = await this.xlsxEngine.generateXlsx(baseName, structuredPages);
    assertNotAborted(signal);

    onProgress?.({
      stage: 'exporting',
      percent: 100,
      message: 'Berkas Excel (.xlsx) siap diunduh.',
    });

    const artifact: OutputArtifact = {
      fileName: `${baseName}.xlsx`,
      mimeType:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      bytes: xlsxBytes,
      sizeBytes: xlsxBytes.byteLength,
      pageCount: structuredPages.length,
    };

    return {
      primaryArtifact: artifact,
      individualArtifacts: [artifact],
      usedOcrPages,
    };
  }

  private async convertPdfToImages(
    request: ConversionRequest,
    imageFormat: ImageExportFormat,
    onProgress?: (event: ProgressEvent) => void,
    signal?: AbortSignal
  ): Promise<ConversionResult> {
    const file = request.inputs[0];
    if (getExtension(file.name) !== 'pdf' && file.mimeType !== 'application/pdf') {
      throw new InvalidFileError(
        `Format PDF ke ${imageFormat.toUpperCase()} memerlukan berkas sumber berformat PDF.`
      );
    }
    if (file.bytes.byteLength === 0) {
      throw new InvalidFileError('Berkas PDF kosong dan tidak dapat dikonversi.');
    }

    onProgress?.({
      stage: 'reading',
      percent: 12,
      message: `Membaca jumlah halaman ${file.name}...`,
    });

    const totalPages = await this.pdfEngine.getPageCount(file.bytes);
    assertNotAborted(signal);

    if (totalPages === 0) {
      throw new InvalidFileError('Berkas PDF tidak memiliki halaman.');
    }

    const baseName = stripExtension(file.name);
    const individualArtifacts: OutputArtifact[] = [];

    for (let i = 0; i < totalPages; i += 1) {
      assertNotAborted(signal);
      const pct = 18 + Math.round(((i + 0.5) / totalPages) * 67);
      onProgress?.({
        stage: 'transforming',
        percent: pct,
        message: `Merender halaman ${i + 1} dari ${totalPages} pada ${request.dpi} DPI...`,
      });

      const imgBytes =
        request.imageQuality !== undefined
          ? await this.pdfEngine.renderPageToImage(
              file.bytes,
              i,
              imageFormat,
              request.dpi,
              request.imageQuality
            )
          : await this.pdfEngine.renderPageToImage(
              file.bytes,
              i,
              imageFormat,
              request.dpi
            );
      assertNotAborted(signal);

      const pageTag = String(i + 1).padStart(2, '0');
      individualArtifacts.push({
        fileName: `${baseName}-hal-${pageTag}.${imageFormat}`,
        mimeType: IMAGE_MIME_MAP[imageFormat],
        bytes: imgBytes,
        sizeBytes: imgBytes.byteLength,
        pageCount: 1,
      });
    }

    if (individualArtifacts.length === 1) {
      onProgress?.({
        stage: 'exporting',
        percent: 100,
        message: `Gambar ${imageFormat.toUpperCase()} siap diunduh.`,
      });
      return {
        primaryArtifact: individualArtifacts[0],
        individualArtifacts,
        usedOcrPages: [],
      };
    }

    onProgress?.({
      stage: 'exporting',
      percent: 90,
      message: `Mengemas ${individualArtifacts.length} gambar ke arsip ZIP...`,
    });

    const zipBytes = await this.archiveEngine.createZip(
      individualArtifacts.map((art) => ({
        fileName: art.fileName,
        bytes: art.bytes,
      }))
    );
    assertNotAborted(signal);

    const zipArtifact: OutputArtifact = {
      fileName: `${baseName}-${imageFormat}-${request.dpi}dpi.zip`,
      mimeType: 'application/zip',
      bytes: zipBytes,
      sizeBytes: zipBytes.byteLength,
      pageCount: totalPages,
    };

    onProgress?.({
      stage: 'exporting',
      percent: 100,
      message: 'Arsip gambar siap diunduh.',
    });

    return {
      primaryArtifact: zipArtifact,
      individualArtifacts,
      usedOcrPages: [],
    };
  }

  private async convertImagesToPdf(
    request: ConversionRequest,
    onProgress?: (event: ProgressEvent) => void,
    signal?: AbortSignal
  ): Promise<ConversionResult> {
    const allowedExt = new Set(['png', 'jpg', 'jpeg', 'webp']);
    const validImages = request.inputs.filter((item) => {
      const ext = getExtension(item.name);
      return allowedExt.has(ext) || item.mimeType.startsWith('image/');
    });

    if (validImages.length === 0) {
      throw new InvalidFileError(
        'Pilih minimal satu berkas gambar (PNG, JPG, atau WebP) untuk disusun menjadi PDF.'
      );
    }
    if (validImages.some((img) => img.bytes.byteLength === 0)) {
      throw new InvalidFileError('Salah satu berkas gambar kosong dan tidak dapat diproses.');
    }

    onProgress?.({
      stage: 'reading',
      percent: 20,
      message: `Memuat ${validImages.length} gambar sumber...`,
    });
    assertNotAborted(signal);

    onProgress?.({
      stage: 'transforming',
      percent: 60,
      message: `Menyusun ${validImages.length} halaman gambar ke dalam dokumen PDF...`,
    });

    const pdfBytes = await this.pdfEngine.imagesToPdf(
      validImages.map((img) => ({
        name: img.name,
        mimeType: img.mimeType,
        bytes: img.bytes,
      })),
      request.imageToPdfOptions
    );
    assertNotAborted(signal);

    const baseName =
      validImages.length === 1
        ? stripExtension(validImages[0].name)
        : `${stripExtension(validImages[0].name)}-gabungan`;

    const artifact: OutputArtifact = {
      fileName: `${baseName}.pdf`,
      mimeType: 'application/pdf',
      bytes: pdfBytes,
      sizeBytes: pdfBytes.byteLength,
      pageCount: validImages.length,
    };

    onProgress?.({
      stage: 'exporting',
      percent: 100,
      message: 'Dokumen PDF dari gambar siap diunduh.',
    });

    return {
      primaryArtifact: artifact,
      individualArtifacts: [artifact],
      usedOcrPages: [],
    };
  }

  private async convertTextToPdf(
    request: ConversionRequest,
    onProgress?: (event: ProgressEvent) => void,
    signal?: AbortSignal
  ): Promise<ConversionResult> {
    const file = request.inputs[0];
    let ext = getExtension(file.name);
    if (!ext) {
      const mime = (file.mimeType || '').toLowerCase();
      if (
        mime ===
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      ) {
        ext = 'docx';
      } else if (mime === 'text/markdown' || mime === 'text/x-markdown') {
        ext = 'md';
      } else if (mime === 'application/rtf' || mime === 'text/rtf') {
        ext = 'rtf';
      } else if (mime.startsWith('text/plain')) {
        ext = 'txt';
      }
    }
    const allowedExt = new Set(['docx', 'txt', 'md', 'rtf']);

    if (!allowedExt.has(ext)) {
      throw new InvalidFileError(
        'Format Teks/DOCX ke PDF mendukung berkas .docx, .txt, .md, atau .rtf.'
      );
    }
    if (file.bytes.byteLength === 0) {
      throw new InvalidFileError('Berkas teks atau DOCX kosong dan tidak dapat dikonversi.');
    }

    onProgress?.({
      stage: 'reading',
      percent: 20,
      message: `Membaca konten teks dari ${file.name}...`,
    });
    assertNotAborted(signal);

    let rawText = '';
    if (ext === 'docx') {
      rawText = await this.docxEngine.extractTextFromDocx(file.bytes);
    } else {
      const decoded = new TextDecoder('utf-8').decode(file.bytes);
      rawText = ext === 'rtf' ? stripRtfControlWords(decoded) : decoded;
    }

    assertNotAborted(signal);

    const paragraphs = rawText
      .replace(/\r\n/g, '\n')
      .split(/\n+/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    if (paragraphs.length === 0) {
      throw new InvalidFileError('Berkas teks atau DOCX tidak memiliki konten teks.');
    }

    onProgress?.({
      stage: 'transforming',
      percent: 65,
      message: 'Menata paragraf ke tata letak halaman A4...',
    });

    const title = stripExtension(file.name);
    const pdfBytes = await this.pdfEngine.textToPdf(
      title,
      paragraphs,
      request.textToPdfOptions
    );
    assertNotAborted(signal);

    const pageCount = await this.pdfEngine.getPageCount(pdfBytes);

    const artifact: OutputArtifact = {
      fileName: `${title}.pdf`,
      mimeType: 'application/pdf',
      bytes: pdfBytes,
      sizeBytes: pdfBytes.byteLength,
      pageCount,
    };

    onProgress?.({
      stage: 'exporting',
      percent: 100,
      message: 'Dokumen PDF siap diunduh.',
    });

    return {
      primaryArtifact: artifact,
      individualArtifacts: [artifact],
      usedOcrPages: [],
    };
  }
}
