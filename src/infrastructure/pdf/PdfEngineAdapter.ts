import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import type {
  CompressedImageOutput,
  ImageCompressionOptions,
  PdfCompressionOptions,
} from '@/domain/entities/Compression';
import type {
  AnnotationColor,
  HighlightColor,
  ImageExportFormat,
  ImageInputItem,
  ImageToPdfOptions,
  PageLayoutData,
  PageMarginOption,
  PdfAnnotation,
  PdfPageItem,
  PositionedTextItem,
  SplitRange,
  TextToPdfOptions,
} from '@/domain/entities/Document';
import type { ExcelSheetData, ExcelToPdfOptions } from '@/domain/entities/OfficeTools';
import {
  CancelledError,
  ConversionFailedError,
  InvalidFileError,
} from '@/domain/errors/DomainError';
import type { IImageCompressor, IPdfEngine } from '@/domain/ports/Engines';
import { ensurePdfJsWorker } from './PdfJsSetup';
import {
  extractPageVectorsAndImages,
  type PdfJsPageLike,
} from './PdfVectorExtractor';

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const LETTER_WIDTH = 612;
const LETTER_HEIGHT = 792;

const IMAGE_MARGIN_PT: Record<PageMarginOption, number> = {
  none: 0,
  small: 24,
  large: 56,
};

const TEXT_MARGIN_PT: Record<PageMarginOption, number> = {
  none: 28,
  small: 44,
  large: 72,
};

const ANNOTATION_RGB: Record<AnnotationColor, ReturnType<typeof rgb>> = {
  ink: rgb(0.1, 0.09, 0.08),
  vermilion: rgb(0.72, 0.23, 0.14),
  navy: rgb(0.11, 0.19, 0.31),
  forest: rgb(0.18, 0.36, 0.27),
};

const HIGHLIGHT_RGB: Record<HighlightColor, ReturnType<typeof rgb>> = {
  amber: rgb(0.93, 0.78, 0.25),
  mint: rgb(0.45, 0.82, 0.62),
  sky: rgb(0.48, 0.74, 0.94),
  rose: rgb(0.93, 0.56, 0.62),
};

const MIME_BY_IMAGE_FORMAT: Record<ImageExportFormat, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
};

function sanitizeWinAnsi(input: string): string {
  const normalized = input
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '*')
    .replace(/\u00A0/g, ' ')
    .replace(/\t/g, '  ');

  let safe = '';
  for (let i = 0; i < normalized.length; i += 1) {
    const code = normalized.charCodeAt(i);
    if ((code >= 32 && code <= 126) || (code >= 160 && code <= 255)) {
      safe += normalized[i];
    } else if (code === 10 || code === 13) {
      safe += ' ';
    }
  }
  return safe;
}

function wrapTextToLines(
  text: string,
  maxWidth: number,
  measureWidth: (str: string) => number
): string[] {
  const clean = sanitizeWinAnsi(text).trim();
  if (!clean) {
    return [];
  }

  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (measureWidth(candidate) <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        current = '';
      }
      if (measureWidth(word) <= maxWidth) {
        current = word;
      } else {
        // Accurately break an overly long word using actual font metrics
        let piece = '';
        for (let idx = 0; idx < word.length; idx += 1) {
          const ch = word[idx];
          const nextPiece = piece + ch;
          if (piece && measureWidth(nextPiece) > maxWidth) {
            lines.push(piece);
            piece = ch;
          } else {
            piece = nextPiece;
          }
        }
        current = piece;
      }
    }
  }

  if (current) {
    lines.push(current);
  }
  return lines;
}

async function convertImageBytesToPng(
  bytes: Uint8Array,
  mimeType: string
): Promise<Uint8Array> {
  const copy = new Uint8Array(bytes);
  const blob = new Blob([copy], { type: mimeType || 'image/webp' });
  const objectUrl = URL.createObjectURL(blob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(new InvalidFileError('Gagal memuat gambar untuk disematkan ke PDF.'));
      el.src = objectUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new ConversionFailedError('Konteks kanvas 2D tidak tersedia.');
    }
    ctx.drawImage(img, 0, 0);

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((result) => resolve(result), 'image/png')
    );
    if (!pngBlob) {
      throw new ConversionFailedError('Gagal mengonversi gambar ke format PNG.');
    }
    return new Uint8Array(await pngBlob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function isPngBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  );
}

function isJpgBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function isWebpBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  );
}

function detectImageExtension(
  bytes: Uint8Array,
  mimeType: string,
  fileName: string
): 'png' | 'jpg' | 'webp' {
  if (isPngBytes(bytes)) {
    return 'png';
  }
  if (isJpgBytes(bytes)) {
    return 'jpg';
  }
  if (isWebpBytes(bytes)) {
    return 'webp';
  }
  const lowerMime = mimeType.toLowerCase();
  if (lowerMime === 'image/jpeg' || lowerMime === 'image/jpg') {
    return 'jpg';
  }
  if (lowerMime === 'image/webp') {
    return 'webp';
  }
  const dot = fileName.lastIndexOf('.');
  const ext = dot > 0 ? fileName.slice(dot + 1).toLowerCase() : '';
  if (ext === 'jpg' || ext === 'jpeg') {
    return 'jpg';
  }
  if (ext === 'webp') {
    return 'webp';
  }
  return 'png';
}

function applyGrayscaleToContext(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): void {
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  for (let i = 0; i < data.length; i += 4) {
    const lum = Math.round(
      0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
    );
    data[i] = lum;
    data[i + 1] = lum;
    data[i + 2] = lum;
  }
  ctx.putImageData(imageData, 0, 0);
}

function computeTargetDimensions(
  origW: number,
  origH: number,
  options: ImageCompressionOptions
): { width: number; height: number } {
  const safeW = Math.max(1, Math.round(origW));
  const safeH = Math.max(1, Math.round(origH));

  if (options.resizePreset === 'original') {
    return { width: safeW, height: safeH };
  }

  if (
    options.resizePreset === '1920' ||
    options.resizePreset === '1280' ||
    options.resizePreset === '800'
  ) {
    const maxEdge = Number(options.resizePreset);
    const longest = Math.max(safeW, safeH);
    if (longest <= maxEdge) {
      return { width: safeW, height: safeH };
    }
    const scale = maxEdge / longest;
    return {
      width: Math.max(1, Math.round(safeW * scale)),
      height: Math.max(1, Math.round(safeH * scale)),
    };
  }

  const reqW =
    options.customWidth && options.customWidth > 0
      ? Math.min(12000, Math.round(options.customWidth))
      : undefined;
  const reqH =
    options.customHeight && options.customHeight > 0
      ? Math.min(12000, Math.round(options.customHeight))
      : undefined;

  if (!reqW && !reqH) {
    return { width: safeW, height: safeH };
  }

  if (options.lockAspectRatio) {
    if (reqW && reqH) {
      const scale = Math.min(reqW / safeW, reqH / safeH);
      return {
        width: Math.max(1, Math.round(safeW * scale)),
        height: Math.max(1, Math.round(safeH * scale)),
      };
    }
    if (reqW) {
      const scale = reqW / safeW;
      return {
        width: reqW,
        height: Math.max(1, Math.round(safeH * scale)),
      };
    }
    const scale = (reqH as number) / safeH;
    return {
      width: Math.max(1, Math.round(safeW * scale)),
      height: reqH as number,
    };
  }

  return {
    width: reqW ?? safeW,
    height: reqH ?? safeH,
  };
}

export class PdfEngineAdapter implements IPdfEngine, IImageCompressor {
  public async getPageCount(bytes: Uint8Array): Promise<number> {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    return doc.getPageCount();
  }

  public async extractTextPerPage(bytes: Uint8Array): Promise<string[]> {
    const pdfjs = ensurePdfJsWorker();
    const loadingTask = pdfjs.getDocument({ data: bytes.slice() });
    const pdfDoc = await loadingTask.promise;

    try {
      const pagesText: string[] = [];
      for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum += 1) {
        const page = await pdfDoc.getPage(pageNum);
        const textContent = await page.getTextContent();
        const lineBuffer: string[] = [];
        let currentLine = '';

        for (const item of textContent.items) {
          if ('str' in item) {
            const textItem = item as { str: string; hasEOL?: boolean };
            currentLine += textItem.str;
            if (textItem.hasEOL) {
              lineBuffer.push(currentLine.trim());
              currentLine = '';
            } else if (textItem.str && !textItem.str.endsWith(' ')) {
              currentLine += ' ';
            }
          }
        }
        if (currentLine.trim()) {
          lineBuffer.push(currentLine.trim());
        }

        pagesText.push(lineBuffer.filter(Boolean).join('\n'));
      }
      return pagesText;
    } finally {
      await loadingTask.destroy();
    }
  }

  public async extractPositionedTextPerPage(
    bytes: Uint8Array
  ): Promise<PageLayoutData[]> {
    const pdfjs = ensurePdfJsWorker();
    const loadingTask = pdfjs.getDocument({ data: bytes.slice() });
    const pdfDoc = await loadingTask.promise;

    try {
      const pages: PageLayoutData[] = [];
      for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum += 1) {
        const page = await pdfDoc.getPage(pageNum);
        const viewport = page.getViewport({ scale: 1 });
        const textContent = await page.getTextContent();
        const styles = (textContent.styles ?? {}) as Record<
          string,
          { fontFamily?: string }
        >;
        const items: PositionedTextItem[] = [];

        for (const rawItem of textContent.items) {
          if (!('str' in rawItem)) {
            continue;
          }
          const item = rawItem as {
            str: string;
            transform?: number[];
            width?: number;
            height?: number;
            fontName?: string;
          };
          if (!item.str || !item.str.trim()) {
            continue;
          }
          const tr = item.transform ?? [11, 0, 0, 11, 0, viewport.height];
          const fontSize = Math.hypot(tr[0], tr[1]) || item.height || 11;
          const x = tr[4];
          const y = viewport.height - tr[5];
          const width = item.width && item.width > 0 ? item.width : fontSize * 0.5 * item.str.length;
          const height = item.height && item.height > 0 ? item.height : fontSize;
          const fontName = item.fontName ?? '';
          const fontFamily = styles[fontName]?.fontFamily ?? '';
          const styleHint = `${fontName} ${fontFamily}`.toLowerCase();

          items.push({
            text: item.str,
            x,
            y,
            width,
            height,
            fontSize,
            isBold: /bold|black|heavy|semibold|demi|700|800|900/.test(styleHint),
            isItalic: /italic|oblique|slant/.test(styleHint),
          });
        }

        let vectorLines;
        let filledRects;
        let embeddedImages;
        try {
          const extracted = await extractPageVectorsAndImages(
            page as unknown as PdfJsPageLike,
            viewport,
            pdfjs.OPS
          );
          if (extracted.vectorLines.length > 0) {
            vectorLines = extracted.vectorLines;
          }
          if (extracted.filledRects.length > 0) {
            filledRects = extracted.filledRects;
          }
          if (extracted.embeddedImages.length > 0) {
            embeddedImages = extracted.embeddedImages;
          }
        } catch {
          // Never allow vector/image extraction failures to break text extraction
        }

        pages.push({
          pageWidth: viewport.width,
          pageHeight: viewport.height,
          items,
          ...(vectorLines ? { vectorLines } : {}),
          ...(filledRects ? { filledRects } : {}),
          ...(embeddedImages ? { embeddedImages } : {}),
        });
      }
      return pages;
    } finally {
      await loadingTask.destroy();
    }
  }

  public async renderPageToImage(
    bytes: Uint8Array,
    pageIndex: number,
    format: ImageExportFormat,
    dpi: number,
    quality?: number
  ): Promise<Uint8Array> {
    const pdfjs = ensurePdfJsWorker();
    const loadingTask = pdfjs.getDocument({ data: bytes.slice() });
    const pdfDoc = await loadingTask.promise;

    try {
      const page = await pdfDoc.getPage(pageIndex + 1);
      const scale = dpi / 72;
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new ConversionFailedError('Konteks kanvas 2D tidak tersedia untuk merender PDF.');
      }

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({
        canvas,
        canvasContext: ctx,
        viewport,
      }).promise;

      const mime = MIME_BY_IMAGE_FORMAT[format];
      const exportQuality = format === 'png' ? undefined : (quality ?? 0.82);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((result) => resolve(result), mime, exportQuality)
      );

      if (!blob) {
        throw new ConversionFailedError(
          `Gagal mengekspor halaman ${pageIndex + 1} ke format ${format.toUpperCase()}.`
        );
      }

      return new Uint8Array(await blob.arrayBuffer());
    } finally {
      await loadingTask.destroy();
    }
  }

  public async renderPageThumbnail(
    bytes: Uint8Array,
    pageIndex: number,
    maxWidth: number
  ): Promise<string> {
    const pdfjs = ensurePdfJsWorker();
    const loadingTask = pdfjs.getDocument({ data: bytes.slice() });
    const pdfDoc = await loadingTask.promise;

    try {
      const page = await pdfDoc.getPage(pageIndex + 1);
      const baseViewport = page.getViewport({ scale: 1 });
      const scale = Math.max(0.25, maxWidth / Math.max(baseViewport.width, 1));
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new ConversionFailedError('Konteks kanvas tidak tersedia.');
      }

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({
        canvas,
        canvasContext: ctx,
        viewport,
      }).promise;

      return canvas.toDataURL('image/png');
    } finally {
      await loadingTask.destroy();
    }
  }

  public async imagesToPdf(
    images: ImageInputItem[],
    options?: ImageToPdfOptions
  ): Promise<Uint8Array> {
    if (images.length === 0) {
      throw new InvalidFileError('Pilih minimal satu berkas gambar untuk disusun menjadi PDF.');
    }
    const pdfDoc = await PDFDocument.create();
    const pageSize = options?.pageSize ?? 'a4';
    const orientation = options?.orientation ?? 'portrait';
    const margin = IMAGE_MARGIN_PT[options?.margin ?? 'small'];

    for (const img of images) {
      if (!img.bytes || img.bytes.byteLength === 0) {
        throw new InvalidFileError(`Berkas gambar "${img.name}" kosong dan tidak valid.`);
      }
      let embedded;
      if (isPngBytes(img.bytes)) {
        embedded = await pdfDoc.embedPng(img.bytes);
      } else if (isJpgBytes(img.bytes)) {
        embedded = await pdfDoc.embedJpg(img.bytes);
      } else {
        const pngBytes = await convertImageBytesToPng(img.bytes, img.mimeType);
        embedded = await pdfDoc.embedPng(pngBytes);
      }

      let pageW: number;
      let pageH: number;
      let drawW: number;
      let drawH: number;

      if (pageSize === 'fit') {
        drawW = embedded.width;
        drawH = embedded.height;
        pageW = drawW + margin * 2;
        pageH = drawH + margin * 2;
      } else {
        const baseW = pageSize === 'letter' ? LETTER_WIDTH : A4_WIDTH;
        const baseH = pageSize === 'letter' ? LETTER_HEIGHT : A4_HEIGHT;
        pageW = orientation === 'landscape' ? baseH : baseW;
        pageH = orientation === 'landscape' ? baseW : baseH;

        const maxW = Math.max(1, pageW - margin * 2);
        const maxH = Math.max(1, pageH - margin * 2);
        const ratio = Math.min(maxW / embedded.width, maxH / embedded.height, 1);
        drawW = embedded.width * ratio;
        drawH = embedded.height * ratio;
      }

      const page = pdfDoc.addPage([pageW, pageH]);
      page.drawImage(embedded, {
        x: (pageW - drawW) / 2,
        y: (pageH - drawH) / 2,
        width: drawW,
        height: drawH,
      });
    }

    return pdfDoc.save();
  }

  public async textToPdf(
    title: string,
    paragraphs: string[],
    options?: TextToPdfOptions
  ): Promise<Uint8Array> {
    const pdfDoc = await PDFDocument.create();
    const regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    const pageSize = options?.pageSize ?? 'a4';
    const pageW = pageSize === 'letter' ? LETTER_WIDTH : A4_WIDTH;
    const pageH = pageSize === 'letter' ? LETTER_HEIGHT : A4_HEIGHT;
    const marginX = TEXT_MARGIN_PT[options?.margin ?? 'small'];
    const marginTop = Math.max(48, marginX + 12);
    const marginBottom = Math.max(48, marginX + 8);
    const contentWidth = pageW - marginX * 2;
    const bodyFontSize = options?.fontSize ?? 11;
    const bodyLineHeight = bodyFontSize * 1.5;

    let page = pdfDoc.addPage([pageW, pageH]);
    let cursorY = pageH - marginTop;

    const safeTitle = sanitizeWinAnsi(title || 'Dokumen LokiDocument');
    const titleSize = Math.max(16, bodyFontSize + 6);
    const titleLines = wrapTextToLines(safeTitle, contentWidth, (str) =>
      boldFont.widthOfTextAtSize(str, titleSize)
    );

    for (const line of titleLines) {
      page.drawText(line, {
        x: marginX,
        y: cursorY,
        size: titleSize,
        font: boldFont,
        color: rgb(0.1, 0.09, 0.08),
      });
      cursorY -= titleSize + 6;
    }

    page.drawLine({
      start: { x: marginX, y: cursorY + 6 },
      end: { x: pageW - marginX, y: cursorY + 6 },
      thickness: 1,
      color: rgb(0.72, 0.23, 0.14),
    });
    cursorY -= 16;

    for (const para of paragraphs) {
      if (para === '\f') {
        page = pdfDoc.addPage([pageW, pageH]);
        cursorY = pageH - marginTop;
        continue;
      }
      const lines = wrapTextToLines(para, contentWidth, (str) =>
        regularFont.widthOfTextAtSize(str, bodyFontSize)
      );

      for (const line of lines) {
        if (cursorY < marginBottom) {
          page = pdfDoc.addPage([pageW, pageH]);
          cursorY = pageH - marginTop;
        }

        const isHeadingLike =
          line.length < 72 && line === line.toUpperCase() && /[A-Z]/.test(line);

        page.drawText(line, {
          x: marginX,
          y: cursorY,
          size: isHeadingLike ? bodyFontSize + 1 : bodyFontSize,
          font: isHeadingLike ? boldFont : regularFont,
          color: rgb(0.12, 0.11, 0.1),
        });
        cursorY -= bodyLineHeight;
      }

      cursorY -= Math.round(bodyFontSize * 0.72);
    }

    const totalPages = pdfDoc.getPageCount();
    const allPages = pdfDoc.getPages();
    for (let i = 0; i < totalPages; i += 1) {
      const footerText = `LokiDocument  |  Halaman ${i + 1} dari ${totalPages}`;
      allPages[i].drawText(footerText, {
        x: marginX,
        y: 28,
        size: 9,
        font: regularFont,
        color: rgb(0.35, 0.32, 0.29),
      });
    }

    return pdfDoc.save();
  }

  public async tablesToPdf(
    title: string,
    sheets: ExcelSheetData[],
    options?: ExcelToPdfOptions
  ): Promise<Uint8Array> {
    const pdfDoc = await PDFDocument.create();
    const regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    const pageSize = options?.pageSize ?? 'a4';
    const orientation = options?.orientation ?? 'landscape';
    const baseW = pageSize === 'letter' ? LETTER_WIDTH : A4_WIDTH;
    const baseH = pageSize === 'letter' ? LETTER_HEIGHT : A4_HEIGHT;
    const pageW = orientation === 'landscape' ? baseH : baseW;
    const pageH = orientation === 'landscape' ? baseW : baseH;

    const marginX = 36;
    const marginTop = 44;
    const marginBottom = 46;
    const contentWidth = pageW - marginX * 2;

    const effectiveSheets: ExcelSheetData[] =
      sheets.length > 0 ? sheets : [{ name: 'Sheet 1', rows: [['(Kosong)']] }];

    const headerBg = rgb(0.95, 0.96, 0.95);
    const totalBg = rgb(0.92, 0.96, 0.93);
    const gridColor = rgb(0.81, 0.84, 0.87);
    const inkColor = rgb(0.1, 0.09, 0.08);
    const accentColor = rgb(0.72, 0.23, 0.14);

    const fitCellLine = (
      text: string,
      maxW: number,
      font: typeof regularFont,
      size: number
    ): string => {
      const safe = sanitizeWinAnsi(text).trim();
      if (!safe || maxW <= 0) {
        return '';
      }
      if (font.widthOfTextAtSize(safe, size) <= maxW) {
        return safe;
      }
      const ellipsis = '...';
      const ellipsisW = font.widthOfTextAtSize(ellipsis, size);
      if (ellipsisW > maxW) {
        let lo = 0;
        let hi = safe.length;
        while (lo < hi) {
          const mid = Math.ceil((lo + hi) / 2);
          if (font.widthOfTextAtSize(safe.slice(0, mid), size) <= maxW) {
            lo = mid;
          } else {
            hi = mid - 1;
          }
        }
        return safe.slice(0, lo);
      }
      let lo = 0;
      let hi = safe.length;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (font.widthOfTextAtSize(`${safe.slice(0, mid)}${ellipsis}`, size) <= maxW) {
          lo = mid;
        } else {
          hi = mid - 1;
        }
      }
      return lo > 0 ? `${safe.slice(0, lo)}${ellipsis}` : '';
    };

    for (const sheet of effectiveSheets) {
      const rows = sheet.rows.length > 0 ? sheet.rows : [['(Kosong)']];
      const colCount = Math.max(1, ...rows.map((r) => r.length));

      // Compute proportional column widths from sample rows
      const colWeights: number[] = Array.from({ length: colCount }, () => 6);
      const sampleLimit = Math.min(rows.length, 60);
      for (let r = 0; r < sampleLimit; r += 1) {
        for (let c = 0; c < colCount; c += 1) {
          const len = sanitizeWinAnsi(rows[r][c] ?? '').trim().length;
          colWeights[c] = Math.max(colWeights[c], Math.min(34, len + 2));
        }
      }
      const totalWeight = colWeights.reduce((sum, w) => sum + w, 0) || colCount;
      const colWidths = colWeights.map((w) => (w / totalWeight) * contentWidth);

      const fontSize = colCount > 8 ? 7.5 : colCount > 5 ? 8.5 : 9.5;
      const rowHeight = Math.round(fontSize * 2.15);

      const startSheetPage = (continued: boolean) => {
        const page = pdfDoc.addPage([pageW, pageH]);
        let y = pageH - marginTop;

        const headingText = fitCellLine(
          `${title || 'Spreadsheet'} - ${sheet.name}${continued ? ' (Lanjutan)' : ''}`,
          contentWidth,
          boldFont,
          13
        );
        if (headingText) {
          page.drawText(headingText, {
            x: marginX,
            y,
            size: 13,
            font: boldFont,
            color: inkColor,
          });
        }
        y -= 8;
        page.drawLine({
          start: { x: marginX, y },
          end: { x: pageW - marginX, y },
          thickness: 1,
          color: accentColor,
        });
        y -= 14;
        return { page, cursorY: y };
      };

      const drawRow = (
        targetPage: ReturnType<PDFDocument['addPage']>,
        topY: number,
        cells: string[],
        isHeader: boolean,
        isTotal: boolean
      ) => {
        const bottomY = topY - rowHeight;
        if (isHeader || isTotal) {
          targetPage.drawRectangle({
            x: marginX,
            y: bottomY,
            width: contentWidth,
            height: rowHeight,
            color: isHeader ? headerBg : totalBg,
          });
        }

        const font = isHeader || isTotal ? boldFont : regularFont;
        let xCursor = marginX;

        for (let c = 0; c < colCount; c += 1) {
          const colW = colWidths[c];
          targetPage.drawRectangle({
            x: xCursor,
            y: bottomY,
            width: colW,
            height: rowHeight,
            borderColor: gridColor,
            borderWidth: 0.5,
          });

          const cellPadX = Math.min(5, Math.max(1.5, colW * 0.1));
          const availW = Math.max(0, colW - cellPadX * 2);
          const fitted = fitCellLine(
            cells[c] ?? '',
            availW,
            font,
            fontSize
          );
          if (fitted) {
            targetPage.drawText(fitted, {
              x: xCursor + cellPadX,
              y: bottomY + (rowHeight - fontSize) / 2 + 1,
              size: fontSize,
              font,
              color: inkColor,
            });
          }

          xCursor += colW;
        }
      };

      let { page, cursorY } = startSheetPage(false);
      const headerRow = rows[0];

      for (let r = 0; r < rows.length; r += 1) {
        if (cursorY - rowHeight < marginBottom) {
          const next = startSheetPage(true);
          page = next.page;
          cursorY = next.cursorY;
          if (r > 0) {
            drawRow(page, cursorY, headerRow, true, false);
            cursorY -= rowHeight;
          }
        }

        const isHeader = r === 0;
        const firstCell = (rows[r][0] ?? '').trim().toLowerCase();
        const isTotal =
          !isHeader && /^(total|jumlah|grand total|subtotal)\b/i.test(firstCell);
        drawRow(page, cursorY, rows[r], isHeader, isTotal);
        cursorY -= rowHeight;
      }
    }

    const totalPages = pdfDoc.getPageCount();
    const allPages = pdfDoc.getPages();
    for (let i = 0; i < totalPages; i += 1) {
      const footerText = `LokiDocument  |  Halaman ${i + 1} dari ${totalPages}`;
      allPages[i].drawText(footerText, {
        x: marginX,
        y: 22,
        size: 8.5,
        font: regularFont,
        color: rgb(0.35, 0.32, 0.29),
      });
    }

    return pdfDoc.save();
  }

  public async applyEditsAndExport(
    sourceBytes: Uint8Array,
    pages: PdfPageItem[],
    annotations: PdfAnnotation[]
  ): Promise<Uint8Array> {
    if (pages.length === 0) {
      throw new InvalidFileError('Dokumen harus memiliki minimal 1 halaman untuk diekspor.');
    }

    const sourceDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
    const sourcePageCount = sourceDoc.getPageCount();
    const outDoc = await PDFDocument.create();
    const helvetica = await outDoc.embedFont(StandardFonts.Helvetica);
    const timesItalic = await outDoc.embedFont(StandardFonts.TimesRomanItalic);

    for (const item of pages) {
      let targetPage;
      if (item.sourcePageIndex !== null) {
        if (item.sourcePageIndex < 0 || item.sourcePageIndex >= sourcePageCount) {
          throw new InvalidFileError(
            `Indeks halaman sumber (${item.sourcePageIndex + 1}) di luar batas dokumen.`
          );
        }
        const [copied] = await outDoc.copyPages(sourceDoc, [item.sourcePageIndex]);
        targetPage = outDoc.addPage(copied);
      } else {
        targetPage = outDoc.addPage([A4_WIDTH, A4_HEIGHT]);
      }

      const existingAngle = targetPage.getRotation().angle;
      const nextAngle = (((existingAngle + item.rotation) % 360) + 360) % 360;
      targetPage.setRotation(degrees(nextAngle));

      const { width, height } = targetPage.getSize();
      const pageAnnotations = annotations.filter((ann) => ann.pageId === item.id);

      for (const ann of pageAnnotations) {
        const clampedX = Math.max(0.02, Math.min(0.95, ann.x));
        const clampedY = Math.max(0.02, Math.min(0.95, ann.y));
        const pdfX = clampedX * width;
        const pdfY = height - clampedY * height;

        if (ann.type === 'highlight') {
          const rectW = Math.min((ann.width ?? 0.38) * width, width - pdfX - 12);
          const rectH = (ann.height ?? 0.032) * height;
          const hlColor = HIGHLIGHT_RGB[ann.highlightColor ?? 'amber'];
          const hlOpacity = Math.max(0.15, Math.min(0.75, ann.opacity ?? 0.42));
          targetPage.drawRectangle({
            x: pdfX,
            y: Math.max(12, pdfY - rectH),
            width: Math.max(24, rectW),
            height: Math.max(12, rectH),
            color: hlColor,
            opacity: hlOpacity,
          });
        } else if (ann.type === 'text') {
          const fontSize = ann.fontSize ?? 13;
          const content = sanitizeWinAnsi(ann.text ?? 'Catatan Editorial').trim();
          const textColor = ANNOTATION_RGB[ann.color ?? 'ink'];
          if (content) {
            targetPage.drawText(content, {
              x: pdfX,
              y: Math.max(16, pdfY - fontSize),
              size: fontSize,
              font: helvetica,
              color: textColor,
            });
          }
        } else if (ann.type === 'signature') {
          const sigText = sanitizeWinAnsi(ann.text ?? 'LokiDocument').trim();
          if (sigText) {
            const sigSize = 22;
            const drawY = Math.max(24, pdfY - sigSize);
            const sigColor = ANNOTATION_RGB[ann.color ?? 'navy'];
            targetPage.drawText(sigText, {
              x: pdfX,
              y: drawY,
              size: sigSize,
              font: timesItalic,
              color: sigColor,
            });
            const textWidth = timesItalic.widthOfTextAtSize(sigText, sigSize);
            targetPage.drawLine({
              start: { x: pdfX, y: drawY - 4 },
              end: { x: Math.min(width - 16, pdfX + textWidth + 8), y: drawY - 4 },
              thickness: 1,
              color: sigColor,
            });
          }
        }
      }
    }

    return outDoc.save();
  }

  public async mergePdfs(files: Uint8Array[]): Promise<Uint8Array> {
    const mergedDoc = await PDFDocument.create();

    for (const fileBytes of files) {
      const src = await PDFDocument.load(fileBytes, { ignoreEncryption: true });
      const indices = src.getPageIndices();
      const copiedPages = await mergedDoc.copyPages(src, indices);
      for (const page of copiedPages) {
        mergedDoc.addPage(page);
      }
    }

    return mergedDoc.save();
  }

  public async splitPdf(
    bytes: Uint8Array,
    ranges: SplitRange[]
  ): Promise<Uint8Array[]> {
    const sourceDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const outputs: Uint8Array[] = [];

    for (const range of ranges) {
      const partDoc = await PDFDocument.create();
      const pageIndices: number[] = [];
      for (let p = range.startPage; p <= range.endPage; p += 1) {
        pageIndices.push(p - 1);
      }
      const copied = await partDoc.copyPages(sourceDoc, pageIndices);
      for (const page of copied) {
        partDoc.addPage(page);
      }
      outputs.push(await partDoc.save());
    }

    return outputs;
  }

  public async compressPdf(
    bytes: Uint8Array,
    options: PdfCompressionOptions,
    onProgress?: (progress0to1: number, message: string) => void,
    signal?: AbortSignal
  ): Promise<Uint8Array> {
    if (signal?.aborted) {
      throw new CancelledError();
    }

    if (options.engineMode === 'structure') {
      onProgress?.(0.25, 'Membaca struktur objek dokumen PDF...');
      const doc = await PDFDocument.load(bytes, {
        ignoreEncryption: true,
        updateMetadata: false,
      });

      if (signal?.aborted) {
        throw new CancelledError();
      }

      if (options.stripMetadata) {
        doc.setTitle('');
        doc.setAuthor('');
        doc.setSubject('');
        doc.setKeywords([]);
        doc.setProducer('');
        doc.setCreator('');
      }

      onProgress?.(0.75, 'Mengoptimalkan aliran objek PDF...');
      const saved = await doc.save({
        useObjectStreams: true,
        addDefaultPage: false,
      });
      onProgress?.(1, 'Optimasi struktur PDF selesai.');
      return saved;
    }

    onProgress?.(0.05, 'Memuat dokumen PDF untuk kompresi gambar & DPI...');
    const pdfjs = ensurePdfJsWorker();
    const loadingTask = pdfjs.getDocument({ data: bytes.slice() });
    const pdfDoc = await loadingTask.promise;

    try {
      const outDoc = await PDFDocument.create();
      const clampedQuality = Math.max(0.3, Math.min(0.95, options.jpegQuality));
      const scale = Math.max(0.5, options.dpi / 72);
      const totalPages = pdfDoc.numPages;

      for (let pageNum = 1; pageNum <= totalPages; pageNum += 1) {
        if (signal?.aborted) {
          throw new CancelledError();
        }

        const page = await pdfDoc.getPage(pageNum);
        const baseViewport = page.getViewport({ scale: 1 });
        const renderViewport = page.getViewport({ scale });

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(renderViewport.width));
        canvas.height = Math.max(1, Math.floor(renderViewport.height));

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new ConversionFailedError(
            'Konteks kanvas 2D tidak tersedia untuk mengompresi halaman PDF.'
          );
        }

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({
          canvas,
          canvasContext: ctx,
          viewport: renderViewport,
        }).promise;

        if (options.grayscale) {
          applyGrayscaleToContext(ctx, canvas.width, canvas.height);
        }

        const jpgBlob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((res) => resolve(res), 'image/jpeg', clampedQuality)
        );
        if (!jpgBlob) {
          throw new ConversionFailedError(
            `Gagal menyandikan ulang halaman ${pageNum} ke JPEG.`
          );
        }

        const jpgBytes = new Uint8Array(await jpgBlob.arrayBuffer());
        const embedded = await outDoc.embedJpg(jpgBytes);
        const outPage = outDoc.addPage([baseViewport.width, baseViewport.height]);
        outPage.drawImage(embedded, {
          x: 0,
          y: 0,
          width: baseViewport.width,
          height: baseViewport.height,
        });

        onProgress?.(
          0.1 + 0.8 * (pageNum / totalPages),
          `Mengompresi halaman ${pageNum} dari ${totalPages} (${options.dpi} DPI)...`
        );
      }

      if (options.stripMetadata) {
        outDoc.setTitle('');
        outDoc.setAuthor('');
        outDoc.setSubject('');
        outDoc.setKeywords([]);
        outDoc.setProducer('');
        outDoc.setCreator('');
      }

      onProgress?.(0.95, 'Menyusun berkas PDF hasil kompresi...');
      const saved = await outDoc.save({ useObjectStreams: true });
      onProgress?.(1, 'Kompresi PDF selesai.');
      return saved;
    } finally {
      await loadingTask.destroy();
    }
  }

  public async compressImage(
    image: ImageInputItem,
    options: ImageCompressionOptions
  ): Promise<CompressedImageOutput> {
    if (!image.bytes || image.bytes.byteLength === 0) {
      throw new InvalidFileError(`Berkas gambar "${image.name}" kosong dan tidak valid.`);
    }

    const originalExt = detectImageExtension(
      image.bytes,
      image.mimeType,
      image.name
    );
    const targetExt: 'png' | 'jpg' | 'webp' =
      options.outputFormat === 'original' ? originalExt : options.outputFormat;
    const targetMime = MIME_BY_IMAGE_FORMAT[targetExt];

    const copy = new Uint8Array(image.bytes);
    const sourceBlob = new Blob([copy], {
      type: image.mimeType || MIME_BY_IMAGE_FORMAT[originalExt],
    });
    const objectUrl = URL.createObjectURL(sourceBlob);

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () =>
          reject(
            new InvalidFileError(
              `Gagal memuat berkas gambar "${image.name}" untuk dikompresi.`
            )
          );
        el.src = objectUrl;
      });

      const origW = img.naturalWidth || img.width;
      const origH = img.naturalHeight || img.height;
      const { width: targetW, height: targetH } = computeTargetDimensions(
        origW,
        origH,
        options
      );

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new ConversionFailedError(
          'Konteks kanvas 2D tidak tersedia untuk mengompresi gambar.'
        );
      }

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      if (targetExt === 'jpg') {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
      }

      ctx.drawImage(img, 0, 0, targetW, targetH);

      if (options.grayscale) {
        applyGrayscaleToContext(ctx, targetW, targetH);
      }

      const clampedQuality = Math.max(0.1, Math.min(1, options.quality));
      const exportQuality = targetExt === 'png' ? undefined : clampedQuality;

      const outBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((res) => resolve(res), targetMime, exportQuality)
      );

      if (!outBlob) {
        throw new ConversionFailedError(
          `Gagal mengompresi gambar "${image.name}" ke format ${targetExt.toUpperCase()}.`
        );
      }

      const outBytes = new Uint8Array(await outBlob.arrayBuffer());
      return {
        bytes: outBytes,
        mimeType: targetMime,
        extension: targetExt,
        width: targetW,
        height: targetH,
      };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }
}
