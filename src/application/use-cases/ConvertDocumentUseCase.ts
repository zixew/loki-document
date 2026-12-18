import type {
  ConversionRequest,
  ConversionResult,
  DocumentInput,
  ImageExportFormat,
  OcrLanguage,
  OcrMode,
  OutputArtifact,
  PageLayoutData,
  PdfTextExportFormat,
  PositionedTextItem,
  ProgressEvent,
  StructuredBlock,
  StructuredPage,
  TableRowData,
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
  RasterPageAnalysis,
} from '@/domain/ports/Engines';
import { getExtension, stripExtension } from '../services/FileNameHelper';
import { parseHtmlToStructuredPage } from '../services/HtmlToStructuredParser';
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

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderTableToPlainText(
  block: Extract<StructuredBlock, { kind: 'table' }>
): string {
  return block.rows.map((row) => row.cells.map((c) => c.trim()).join('\t')).join('\n');
}

function renderTableToMarkdown(
  block: Extract<StructuredBlock, { kind: 'table' }>
): string {
  if (block.rows.length === 0) {
    return '';
  }
  const colCount = Math.max(1, ...block.rows.map((r) => r.cells.length));
  const normalize = (cells: string[]): string => {
    const padded = Array.from({ length: colCount }, (_, idx) =>
      (cells[idx] ?? '').trim().replace(/\|/g, '\\|')
    );
    return `| ${padded.join(' | ')} |`;
  };

  const aligns = Array.from({ length: colCount }, (_, idx) => {
    const align = block.columnAligns[idx] ?? 'left';
    if (align === 'right') return '---:';
    if (align === 'center') return ':---:';
    return '---';
  });

  const lines: string[] = [normalize(block.rows[0].cells), `| ${aligns.join(' | ')} |`];
  for (let i = 1; i < block.rows.length; i += 1) {
    lines.push(normalize(block.rows[i].cells));
  }
  return lines.join('\n');
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function renderTableToHtml(
  block: Extract<StructuredBlock, { kind: 'table' }>
): string {
  if (block.rows.length === 0) {
    return '';
  }
  const colCount = Math.max(1, ...block.rows.map((r) => r.cells.length));
  const headerRow = block.rows[0];
  const bodyRows = block.rows.slice(1);

  const colgroupHtml =
    block.columnWidthsPct.length > 0
      ? `<colgroup>${Array.from({ length: colCount }, (_, idx) => {
          const pct = block.columnWidthsPct[idx];
          return pct !== undefined ? `<col style="width:${pct}%"/>` : '<col/>';
        }).join('')}</colgroup>`
      : '';

  const renderCells = (row: TableRowData, tag: 'th' | 'td'): string =>
    Array.from({ length: colCount }, (_, idx) => {
      const cellStyle = row.cellStyles?.[idx];
      const decls: string[] = [];
      if (cellStyle?.bgHex) {
        decls.push(`background-color:#${cellStyle.bgHex};`);
      }
      if (cellStyle?.textHex) {
        decls.push(`color:#${cellStyle.textHex};`);
      }
      if (cellStyle?.bold) {
        decls.push('font-weight:700;');
      }
      const align = cellStyle?.align ?? block.columnAligns[idx] ?? 'left';
      if (align !== 'left' || cellStyle?.align) {
        decls.push(`text-align:${align};`);
      }
      const styleAttr = decls.length > 0 ? ` style="${decls.join('')}"` : '';
      const content = escapeHtmlText((row.cells[idx] ?? '').trim()).replace(
        /\r?\n/g,
        '<br/>'
      );
      return `<${tag}${styleAttr}>${content}</${tag}>`;
    }).join('');

  const isBorderless = Boolean(block.borderless && !block.hasExplicitBorders);
  const tableClass = isBorderless ? ' class="borderless-table"' : '';

  if (isBorderless) {
    const allBodyHtml = `<tbody>${block.rows
      .map((row) => `<tr>${renderCells(row, 'td')}</tr>`)
      .join('')}</tbody>`;
    return `<table${tableClass}>${colgroupHtml}${allBodyHtml}</table>`;
  }

  const headHtml = `<thead><tr>${renderCells(headerRow, 'th')}</tr></thead>`;
  const bodyHtml =
    bodyRows.length > 0
      ? `<tbody>${bodyRows
          .map((row) => {
            const cls = row.isTotal ? ' class="total-row"' : '';
            return `<tr${cls}>${renderCells(row, 'td')}</tr>`;
          })
          .join('')}</tbody>`
      : '';

  return `<table${tableClass}>${colgroupHtml}${headHtml}${bodyHtml}</table>`;
}

function renderStructuredPagesToText(pages: StructuredPage[]): string {
  const pageChunks: string[] = [];
  for (const page of pages) {
    const parts: string[] = [];
    for (const block of page.blocks) {
      if (block.kind === 'heading' || block.kind === 'paragraph') {
        if (block.text.trim()) {
          parts.push(block.text.trim());
        }
      } else if (block.kind === 'table') {
        const rendered = renderTableToPlainText(block);
        if (rendered) {
          parts.push(rendered);
        }
      } else if (block.kind === 'composite-row') {
        const textCols = block.columns
          .filter((c): c is Extract<typeof c, { kind: 'text' }> => c.kind === 'text')
          .flatMap((c) => c.lines.map((l) => l.text.trim()))
          .filter(Boolean);
        if (textCols.length > 0) {
          parts.push(textCols.join('\n'));
        }
      }
    }
    if (parts.length > 0) {
      pageChunks.push(parts.join('\n\n'));
    }
  }
  return pageChunks.join('\n\n---\n\n').trim();
}

function renderStructuredPagesToMarkdown(pages: StructuredPage[]): string {
  const pageChunks: string[] = [];
  for (const page of pages) {
    const parts: string[] = [];
    for (const block of page.blocks) {
      if (block.kind === 'heading') {
        const prefix = '#'.repeat(block.level);
        if (block.text.trim()) {
          parts.push(`${prefix} ${block.text.trim()}`);
        }
      } else if (block.kind === 'paragraph') {
        const trimmed = block.text.trim();
        if (!trimmed) continue;
        if (block.isBold && block.isItalic) {
          parts.push(`***${trimmed}***`);
        } else if (block.isBold) {
          parts.push(`**${trimmed}**`);
        } else if (block.isItalic) {
          parts.push(`*${trimmed}*`);
        } else {
          parts.push(trimmed);
        }
      } else if (block.kind === 'table') {
        const mdTable = renderTableToMarkdown(block);
        if (mdTable) {
          parts.push(mdTable);
        }
      } else if (block.kind === 'composite-row') {
        const textCols = block.columns
          .filter((c): c is Extract<typeof c, { kind: 'text' }> => c.kind === 'text')
          .flatMap((c) =>
            c.lines.map((l) => (l.isBold ? `**${l.text.trim()}**` : l.text.trim()))
          )
          .filter(Boolean);
        if (textCols.length > 0) {
          parts.push(textCols.join('\n'));
        }
      }
    }
    if (parts.length > 0) {
      pageChunks.push(parts.join('\n\n'));
    }
  }
  return pageChunks.join('\n\n---\n\n').trim();
}

function renderStructuredPagesToHtml(title: string, pages: StructuredPage[]): string {
  const sections: string[] = [];
  for (const page of pages) {
    const parts: string[] = [];
    for (const block of page.blocks) {
      if (block.kind === 'heading') {
        if (block.text.trim()) {
          parts.push(`<h${block.level}>${escapeHtmlText(block.text.trim())}</h${block.level}>`);
        }
      } else if (block.kind === 'paragraph') {
        const trimmed = block.text.trim();
        if (!trimmed) continue;
        let inner = escapeHtmlText(trimmed);
        if (block.isBold) inner = `<strong>${inner}</strong>`;
        if (block.isItalic) inner = `<em>${inner}</em>`;
        const alignAttr =
          block.align && block.align !== 'left' ? ` style="text-align:${block.align}"` : '';
        parts.push(`<p${alignAttr}>${inner}</p>`);
      } else if (block.kind === 'table') {
        const htmlTable = renderTableToHtml(block);
        if (htmlTable) {
          parts.push(htmlTable);
        }
      } else if (block.kind === 'inline-image') {
        const base64 = uint8ArrayToBase64(block.imageBytes);
        parts.push(
          `<img src="data:image/png;base64,${base64}" style="max-width:100%;height:auto;" alt="" />`
        );
      } else if (block.kind === 'image-row') {
        const imgsHtml = block.images
          .map((img) => {
            const base64 = uint8ArrayToBase64(img.imageBytes);
            return `<img src="data:image/png;base64,${base64}" style="max-height:140px;max-width:100%;height:auto;" alt="" />`;
          })
          .join('');
        parts.push(
          `<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin:0.75em 0;">${imgsHtml}</div>`
        );
      } else if (block.kind === 'composite-row') {
        const colsHtml = block.columns
          .map((col) => {
            if (col.kind === 'image') {
              const base64 = uint8ArrayToBase64(col.imageBytes);
              return `<div style="flex:0 0 ${col.widthPct}%;text-align:${col.align};"><img src="data:image/png;base64,${base64}" style="max-height:120px;max-width:100%;height:auto;" alt="" /></div>`;
            }
            const linesHtml = col.lines
              .map((l) => {
                const escaped = escapeHtmlText(l.text);
                return l.isBold
                  ? `<div style="font-weight:700;">${escaped}</div>`
                  : `<div>${escaped}</div>`;
              })
              .join('');
            return `<div style="flex:1 1 ${col.widthPct}%;text-align:${col.align};">${linesHtml}</div>`;
          })
          .join('');
        parts.push(
          `<div style="display:flex;align-items:center;gap:12px;margin:0.75em 0;">${colsHtml}</div>`
        );
      }
    }
    if (parts.length > 0) {
      sections.push(`<section data-page="${page.pageNumber}">\n${parts.join('\n')}\n</section>`);
    }
  }

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtmlText(title)}</title>
  <style>
    body {
      font-family: Georgia, "Times New Roman", serif;
      line-height: 1.65;
      color: #1a1816;
      background: #faf8f5;
      max-width: 820px;
      margin: 40px auto;
      padding: 0 24px;
    }
    h1, h2, h3 {
      font-family: system-ui, -apple-system, sans-serif;
      color: #11100e;
      margin-top: 1.5em;
    }
    section + section {
      margin-top: 2.25em;
      padding-top: 1.5em;
      border-top: 1px solid #e2ddd5;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 1.25em 0;
    }
    th, td {
      border: 1px solid #d0d7de;
      padding: 8px 10px;
      text-align: left;
    }
    th {
      background: #f3f5f4;
    }
    tr.total-row td {
      font-weight: 700;
      background: #ebf4ee;
    }
    table.borderless-table th,
    table.borderless-table td {
      border: none;
      background: transparent;
      padding: 4px 6px;
    }
  </style>
</head>
<body>
${sections.join('\n')}
</body>
</html>`;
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
        case 'pdf-to-txt':
          return (
            await this.convertPdfToTextInternal(request, 'txt', onProgress, signal)
          ).result;
        case 'pdf-to-md':
          return (
            await this.convertPdfToTextInternal(request, 'md', onProgress, signal)
          ).result;
        case 'pdf-to-html':
          return (
            await this.convertPdfToTextInternal(request, 'html', onProgress, signal)
          ).result;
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

        let rasterAnalysis: RasterPageAnalysis | null = null;
        if (this.pdfEngine.analyzeRasterPage) {
          try {
            rasterAnalysis = await this.pdfEngine.analyzeRasterPage(pageImage);
          } catch {
            rasterAnalysis = null;
          }
        }
        assertNotAborted(signal);

        const ocrInputImage = rasterAnalysis?.ocrReadyPngBytes ?? pageImage;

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
            ocrInputImage,
            request.ocrLanguage,
            ocrProgressCb,
            signal
          );
        } else {
          const ocrText = await this.ocrEngine.recognize(
            ocrInputImage,
            request.ocrLanguage,
            ocrProgressCb,
            signal
          );
          ocrLayout = plainTextToPageLayout(ocrText);
        }
        assertNotAborted(signal);

        if (ocrLayout.items.length > 0) {
          const hasRasterDims = Boolean(
            rasterAnalysis && rasterAnalysis.width > 0 && rasterAnalysis.height > 0
          );
          const isFallbackDims =
            ocrLayout.pageWidth <= 0 ||
            ocrLayout.pageHeight <= 0 ||
            (hasRasterDims &&
              ocrLayout.pageWidth === 595 &&
              ocrLayout.pageHeight === 842 &&
              ((rasterAnalysis as RasterPageAnalysis).width !== 595 ||
                (rasterAnalysis as RasterPageAnalysis).height !== 842));

          resolvedPageData = {
            ...ocrLayout,
            pageWidth:
              isFallbackDims && hasRasterDims
                ? (rasterAnalysis as RasterPageAnalysis).width
                : ocrLayout.pageWidth,
            pageHeight:
              isFallbackDims && hasRasterDims
                ? (rasterAnalysis as RasterPageAnalysis).height
                : ocrLayout.pageHeight,
            ...(rasterAnalysis && rasterAnalysis.vectorLines.length > 0
              ? { vectorLines: rasterAnalysis.vectorLines }
              : {}),
            ...(rasterAnalysis && rasterAnalysis.filledRects.length > 0
              ? { filledRects: rasterAnalysis.filledRects }
              : {}),
            ...(rasterAnalysis && rasterAnalysis.embeddedImages.length > 0
              ? { embeddedImages: rasterAnalysis.embeddedImages }
              : {}),
          };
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

  public async convertPdfToTextFormat(
    file: DocumentInput,
    target: PdfTextExportFormat,
    ocrMode: OcrMode = 'auto',
    ocrLanguage: OcrLanguage = 'ind+eng',
    onProgress?: (event: ProgressEvent) => void,
    signal?: AbortSignal
  ): Promise<{ result: ConversionResult; previewText: string }> {
    assertNotAborted(signal);
    const request: ConversionRequest = {
      inputs: [file],
      format:
        target === 'txt'
          ? 'pdf-to-txt'
          : target === 'md'
          ? 'pdf-to-md'
          : 'pdf-to-html',
      dpi: 150,
      ocrMode,
      ocrLanguage,
    };

    try {
      return await this.convertPdfToTextInternal(request, target, onProgress, signal);
    } catch (error) {
      if (error instanceof DomainError) {
        throw error;
      }
      const message =
        error instanceof Error
          ? error.message
          : 'Terjadi kesalahan saat mengekstrak teks dari PDF.';
      throw new ConversionFailedError(message);
    }
  }

  private async convertPdfToTextInternal(
    request: ConversionRequest,
    target: PdfTextExportFormat,
    onProgress?: (event: ProgressEvent) => void,
    signal?: AbortSignal
  ): Promise<{ result: ConversionResult; previewText: string }> {
    const file = request.inputs[0];
    if (getExtension(file.name) !== 'pdf' && file.mimeType !== 'application/pdf') {
      throw new InvalidFileError(
        `Format PDF ke ${target.toUpperCase()} memerlukan berkas sumber berformat PDF.`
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
      message: `Menyusun hasil ekstraksi ke format ${target.toUpperCase()}...`,
    });

    const baseName = stripExtension(file.name);
    let outputText = '';
    let mimeType = 'text/plain;charset=utf-8';

    if (target === 'txt') {
      outputText = renderStructuredPagesToText(structuredPages);
      mimeType = 'text/plain;charset=utf-8';
    } else if (target === 'md') {
      outputText = renderStructuredPagesToMarkdown(structuredPages);
      mimeType = 'text/markdown;charset=utf-8';
    } else {
      outputText = renderStructuredPagesToHtml(baseName, structuredPages);
      mimeType = 'text/html;charset=utf-8';
    }

    const bytes = new TextEncoder().encode(outputText);
    const artifact: OutputArtifact = {
      fileName: `${baseName}.${target}`,
      mimeType,
      bytes,
      sizeBytes: bytes.byteLength,
      pageCount: structuredPages.length,
    };

    onProgress?.({
      stage: 'exporting',
      percent: 100,
      message: `Berkas ${target.toUpperCase()} siap diunduh.`,
    });

    return {
      result: {
        primaryArtifact: artifact,
        individualArtifacts: [artifact],
        usedOcrPages,
      },
      previewText: outputText,
    };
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

    const title = stripExtension(file.name);
    let pdfBytes: Uint8Array | null = null;

    if (ext === 'docx' && this.pdfEngine.structuredToPdf) {
      const html = await this.docxEngine.extractHtmlFromDocx(file.bytes);
      assertNotAborted(signal);
      const structuredPage = parseHtmlToStructuredPage(html);
      if (structuredPage.blocks.length > 0) {
        onProgress?.({
          stage: 'transforming',
          percent: 65,
          message: 'Menyusun tabel, judul, dan paragraf ke dokumen PDF vektor...',
        });
        pdfBytes = await this.pdfEngine.structuredToPdf(
          title,
          [structuredPage],
          request.textToPdfOptions
        );
        assertNotAborted(signal);
      }
    }

    if (!pdfBytes) {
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

      pdfBytes = await this.pdfEngine.textToPdf(
        title,
        paragraphs,
        request.textToPdfOptions
      );
      assertNotAborted(signal);
    }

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
