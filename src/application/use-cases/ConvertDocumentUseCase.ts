import type {
  ConversionRequest,
  ConversionResult,
  ImageExportFormat,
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
  IDocxEngine,
  IOcrEngine,
  IPdfEngine,
} from '@/domain/ports/Engines';
import { getExtension, stripExtension } from '../services/FileNameHelper';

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

export class ConvertDocumentUseCase {
  private readonly pdfEngine: IPdfEngine;
  private readonly ocrEngine: IOcrEngine;
  private readonly docxEngine: IDocxEngine;
  private readonly archiveEngine: IArchiveEngine;

  constructor(
    pdfEngine: IPdfEngine,
    ocrEngine: IOcrEngine,
    docxEngine: IDocxEngine,
    archiveEngine: IArchiveEngine
  ) {
    this.pdfEngine = pdfEngine;
    this.ocrEngine = ocrEngine;
    this.docxEngine = docxEngine;
    this.archiveEngine = archiveEngine;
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

    onProgress?.({
      stage: 'reading',
      percent: 10,
      message: `Membaca struktur halaman ${file.name}...`,
    });

    const extractedPages = await this.pdfEngine.extractTextPerPage(file.bytes);
    assertNotAborted(signal);

    const totalPages = extractedPages.length;
    if (totalPages === 0) {
      throw new InvalidFileError('Berkas PDF tidak memiliki halaman yang dapat dibaca.');
    }

    const finalPagesText: string[] = [];
    const usedOcrPages: number[] = [];

    for (let i = 0; i < totalPages; i += 1) {
      assertNotAborted(signal);
      const rawText = (extractedPages[i] ?? '').trim();
      const shouldRunOcr =
        request.ocrMode === 'force' ||
        (request.ocrMode === 'auto' && rawText.length < 20);

      if (shouldRunOcr) {
        usedOcrPages.push(i + 1);
        const pageBasePercent = 20 + Math.round((i / totalPages) * 55);
        onProgress?.({
          stage: 'ocr',
          percent: pageBasePercent,
          message: `Memindai OCR halaman ${i + 1} dari ${totalPages} (${request.ocrLanguage})...`,
        });

        const pageImage = await this.pdfEngine.renderPageToImage(
          file.bytes,
          i,
          'png',
          request.dpi
        );
        assertNotAborted(signal);

        const ocrText = await this.ocrEngine.recognize(
          pageImage,
          request.ocrLanguage,
          (ocrRatio) => {
            const innerPercent =
              20 + Math.round(((i + ocrRatio) / totalPages) * 55);
            onProgress?.({
              stage: 'ocr',
              percent: Math.min(75, innerPercent),
              message: `OCR halaman ${i + 1}/${totalPages}: ${Math.round(ocrRatio * 100)}%`,
            });
          },
          signal
        );
        assertNotAborted(signal);
        finalPagesText.push(ocrText.trim() || rawText);
      } else {
        const transformPercent = 20 + Math.round(((i + 1) / totalPages) * 55);
        onProgress?.({
          stage: 'transforming',
          percent: transformPercent,
          message: `Mengekstrak teks halaman ${i + 1} dari ${totalPages}...`,
        });
        finalPagesText.push(rawText);
      }
    }

    onProgress?.({
      stage: 'transforming',
      percent: 82,
      message: 'Menyusun paragraf dan halaman dokumen Word (.docx)...',
    });

    const baseName = stripExtension(file.name);
    const docxBytes = await this.docxEngine.generateDocx(baseName, finalPagesText);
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
      pageCount: totalPages,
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
    const ext = getExtension(file.name);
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
