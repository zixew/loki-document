import type {
  OutputArtifact,
  PageLayoutData,
  PdfAnnotation,
  PdfEditableImageItem,
  PdfEditablePageElements,
  PdfEditableTextItem,
  PdfFontFamily,
  PdfPageItem,
} from '@/domain/entities/Document';
import {
  ConversionFailedError,
  DomainError,
  InvalidFileError,
} from '@/domain/errors/DomainError';
import type { IPdfEngine } from '@/domain/ports/Engines';
import { stripExtension } from '../services/FileNameHelper';

export interface LoadedPdfEditorDocument {
  fileName: string;
  sourceBytes: Uint8Array;
  pages: PdfPageItem[];
}

export class EditPdfUseCase {
  private readonly pdfEngine: IPdfEngine;
  private readonly layoutCache = new WeakMap<Uint8Array, PageLayoutData[]>();

  constructor(pdfEngine: IPdfEngine) {
    this.pdfEngine = pdfEngine;
  }

  public async loadDocument(
    fileName: string,
    bytes: Uint8Array
  ): Promise<LoadedPdfEditorDocument> {
    if (bytes.byteLength === 0) {
      throw new InvalidFileError('Berkas PDF kosong dan tidak dapat dibuka.');
    }

    try {
      const pageCount = await this.pdfEngine.getPageCount(bytes);
      if (pageCount === 0) {
        throw new InvalidFileError('Berkas PDF tidak memiliki halaman.');
      }

      const pages: PdfPageItem[] = [];
      for (let i = 0; i < pageCount; i += 1) {
        const thumbnailDataUrl = await this.pdfEngine.renderPageThumbnail(
          bytes,
          i,
          160
        );
        pages.push({
          id: `page-src-${i}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          sourcePageIndex: i,
          rotation: 0,
          thumbnailDataUrl,
          label: `Halaman ${i + 1}`,
        });
      }

      return {
        fileName,
        sourceBytes: bytes,
        pages,
      };
    } catch (error) {
      if (error instanceof DomainError) {
        throw error;
      }
      throw new InvalidFileError(
        'Gagal membaca berkas PDF. Pastikan berkas tidak rusak atau terkunci kata sandi.'
      );
    }
  }

  public async renderPagePreview(
    sourceBytes: Uint8Array,
    sourcePageIndex: number,
    maxWidth = 960
  ): Promise<string> {
    return this.pdfEngine.renderPageThumbnail(sourceBytes, sourcePageIndex, maxWidth);
  }

  public async extractPageEditableElements(
    sourceBytes: Uint8Array,
    sourcePageIndex: number
  ): Promise<PdfEditablePageElements> {
    const textItems = await this.extractPageEditableText(sourceBytes, sourcePageIndex);
    const layouts = this.layoutCache.get(sourceBytes);
    const page = layouts?.[sourcePageIndex];
    if (!page || !page.embeddedImages || page.embeddedImages.length === 0) {
      return { textItems, imageItems: [] };
    }

    const pageW = Math.max(1, page.pageWidth || 595);
    const pageH = Math.max(1, page.pageHeight || 842);

    const bytesToPngDataUrl = (bytes: Uint8Array): string => {
      let binary = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      return `data:image/png;base64,${btoa(binary)}`;
    };

    const imageItems: PdfEditableImageItem[] = page.embeddedImages
      .filter((img) => img.pngBytes && img.pngBytes.byteLength > 0)
      .map((img, idx) => ({
        id: `eimg-${sourcePageIndex}-${idx}`,
        x: Math.max(0, Math.min(0.98, img.x / pageW)),
        y: Math.max(0, Math.min(0.98, img.y / pageH)),
        width: Math.max(0.02, Math.min(1 - img.x / pageW, img.width / pageW)),
        height: Math.max(0.02, Math.min(1 - img.y / pageH, img.height / pageH)),
        imageDataUrl: bytesToPngDataUrl(img.pngBytes),
      }));

    return { textItems, imageItems };
  }

  public async extractPageEditableText(
    sourceBytes: Uint8Array,
    sourcePageIndex: number
  ): Promise<PdfEditableTextItem[]> {
    let layouts = this.layoutCache.get(sourceBytes);
    if (!layouts) {
      try {
        layouts = await this.pdfEngine.extractPositionedTextPerPage(sourceBytes);
        this.layoutCache.set(sourceBytes, layouts);
      } catch {
        return [];
      }
    }

    const page = layouts[sourcePageIndex];
    if (!page || page.items.length === 0) {
      return [];
    }

    const pageW = Math.max(1, page.pageWidth || 595);
    const pageH = Math.max(1, page.pageHeight || 842);

    const sorted = [...page.items]
      .filter((it) => it.text.trim().length > 0)
      .sort((a, b) => a.y - b.y || a.x - b.x);

    // Group adjacent spans on the same visual line into Adobe-style editable text frames
    interface SpanGroup {
      x: number;
      right: number;
      y: number;
      bottom: number;
      texts: string[];
      fontSize: number;
      fontFamily: PdfFontFamily;
      isBold: boolean;
      isItalic: boolean;
    }

    const groups: SpanGroup[] = [];
    for (const item of sorted) {
      const itemH = Math.max(6, item.height || item.fontSize || 11);
      const itemW = Math.max(4, item.width || item.text.length * (item.fontSize || 11) * 0.5);
      const itemRight = item.x + itemW;
      const itemBottom = item.y + itemH;
      const itemCy = item.y + itemH / 2;

      const last = groups[groups.length - 1];
      const sameLine =
        last &&
        Math.abs(itemCy - (last.y + (last.bottom - last.y) / 2)) <=
          Math.max(last.fontSize, itemH) * 0.55;
      const closeX =
        last &&
        item.x >= last.right - 4 &&
        item.x - last.right <= Math.max(18, last.fontSize * 1.9);

      if (last && sameLine && closeX) {
        const gap = item.x - last.right;
        const needsSpace =
          gap > Math.max(1.2, last.fontSize * 0.16) &&
          !last.texts[last.texts.length - 1].endsWith(' ') &&
          !item.text.startsWith(' ');
        last.texts.push(needsSpace ? ` ${item.text}` : item.text);
        last.right = Math.max(last.right, itemRight);
        last.y = Math.min(last.y, item.y);
        last.bottom = Math.max(last.bottom, itemBottom);
        last.fontSize = Math.max(last.fontSize, item.fontSize || itemH);
      } else {
        groups.push({
          x: item.x,
          right: itemRight,
          y: item.y,
          bottom: itemBottom,
          texts: [item.text],
          fontSize: item.fontSize || itemH,
          fontFamily: 'helvetica',
          isBold: Boolean(item.isBold),
          isItalic: Boolean(item.isItalic),
        });
      }
    }

    return groups.map((g, idx) => {
      // pdf.js transform[5] is the text baseline (bottom of glyphs), so subtract ascender height (~0.92 * fontSize)
      const topY = Math.max(0, g.y - g.fontSize * 0.92);
      const boxH = Math.max(g.bottom - g.y, g.fontSize * 1.24);
      return {
        id: `etxt-${sourcePageIndex}-${idx}`,
        x: Math.max(0, Math.min(0.98, g.x / pageW)),
        y: Math.max(0, Math.min(0.98, topY / pageH)),
        width: Math.max(0.02, Math.min(1 - g.x / pageW, (g.right - g.x) / pageW)),
        height: Math.max(0.014, Math.min(0.25, boxH / pageH)),
        text: g.texts.join('').trim(),
        fontSize: Math.max(7, Math.min(48, Math.round(g.fontSize))),
        fontFamily: g.fontFamily,
        isBold: g.isBold,
        isItalic: g.isItalic,
      };
    });
  }

  public async exportEditedPdf(
    fileName: string,
    sourceBytes: Uint8Array,
    pages: PdfPageItem[],
    annotations: PdfAnnotation[]
  ): Promise<OutputArtifact> {
    if (pages.length === 0) {
      throw new InvalidFileError('Dokumen harus memiliki minimal 1 halaman untuk diekspor.');
    }

    try {
      const editedBytes = await this.pdfEngine.applyEditsAndExport(
        sourceBytes,
        pages,
        annotations
      );
      const baseName = stripExtension(fileName);

      return {
        fileName: `${baseName}-suntingan.pdf`,
        mimeType: 'application/pdf',
        bytes: editedBytes,
        sizeBytes: editedBytes.byteLength,
        pageCount: pages.length,
      };
    } catch (error) {
      if (error instanceof DomainError) {
        throw error;
      }
      const message =
        error instanceof Error ? error.message : 'Gagal mengekspor suntingan PDF.';
      throw new ConversionFailedError(message);
    }
  }
}
