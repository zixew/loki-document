import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TabStopType,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import mammoth from 'mammoth';
import type { StructuredBlock, StructuredPage, TableRowData } from '@/domain/entities/Document';
import type { IDocxEngine } from '@/domain/ports/Engines';

const ALIGN_MAP = {
  left: AlignmentType.LEFT,
  center: AlignmentType.CENTER,
  right: AlignmentType.RIGHT,
} as const;

const HEADING_MAP = {
  1: HeadingLevel.HEADING_1,
  2: HeadingLevel.HEADING_2,
  3: HeadingLevel.HEADING_3,
  4: HeadingLevel.HEADING_4,
  5: HeadingLevel.HEADING_5,
  6: HeadingLevel.HEADING_6,
} as const;

const DEFAULT_TABLE_BORDER = {
  style: BorderStyle.SINGLE,
  size: 4,
  color: 'D0D7DE',
} as const;

const EXPLICIT_TABLE_BORDER = {
  style: BorderStyle.SINGLE,
  size: 4,
  color: '666666',
} as const;

const NONE_TABLE_BORDER = {
  style: BorderStyle.NONE,
  size: 0,
  color: 'auto',
} as const;

const NONE_CELL_BORDERS = {
  top: NONE_TABLE_BORDER,
  bottom: NONE_TABLE_BORDER,
  left: NONE_TABLE_BORDER,
  right: NONE_TABLE_BORDER,
} as const;

const DEFAULT_DOC_FONT = 'Calibri';

function buildTable(
  block: Extract<StructuredBlock, { kind: 'table' }>
): Table {
  const colCount = Math.max(
    1,
    block.columnWidthsPct.length,
    ...block.rows.map((r) => r.cells.length)
  );
  const runSize = Math.round((block.fontSizePt ?? 9.5) * 2);
  const isBorderless = Boolean(block.borderless && !block.hasExplicitBorders);
  const borderSpec = isBorderless
    ? NONE_TABLE_BORDER
    : block.hasExplicitBorders
    ? EXPLICIT_TABLE_BORDER
    : DEFAULT_TABLE_BORDER;

  const isDenseTable = block.rows.length >= 10;
  const paraSpace = isDenseTable ? 4 : 10;
  const cellMarginV = isBorderless ? 20 : isDenseTable ? 24 : 40;
  const cellMarginH = isBorderless ? 40 : isDenseTable ? 60 : 75;

  const tableRows = block.rows.map((row) => {
    const defaultRowShading = isBorderless
      ? undefined
      : row.isHeader
      ? { type: ShadingType.CLEAR, color: 'auto', fill: 'F3F5F4' }
      : row.isTotal
      ? { type: ShadingType.CLEAR, color: 'auto', fill: 'EBF4EE' }
      : undefined;

    const cells: TableCell[] = [];
    for (let c = 0; c < colCount; c += 1) {
      const cellText = row.cells[c] ?? '';
      const cellStyle = row.cellStyles?.[c];
      const widthPct = block.columnWidthsPct[c] ?? Math.floor(100 / colCount);
      const colAlign = cellStyle?.align ?? block.columnAligns[c] ?? 'left';
      const shading = cellStyle?.bgHex
        ? { type: ShadingType.CLEAR, color: 'auto', fill: cellStyle.bgHex }
        : defaultRowShading;
      const isBold = cellStyle?.bold ?? (row.isHeader || row.isTotal);
      const textColor = cellStyle?.textHex;

      const lines = cellText.length > 0 ? cellText.split('\n') : [''];
      const cellParagraphs = lines.map(
        (line) =>
          new Paragraph({
            alignment: ALIGN_MAP[colAlign],
            spacing: { before: paraSpace, after: paraSpace },
            children: [
              new TextRun({
                text: line,
                bold: isBold,
                size: runSize,
                ...(textColor ? { color: textColor } : {}),
              }),
            ],
          })
      );

      cells.push(
        new TableCell({
          width: { size: widthPct, type: WidthType.PERCENTAGE },
          shading,
          ...(isBorderless ? { borders: NONE_CELL_BORDERS } : {}),
          margins: {
            top: cellMarginV,
            bottom: cellMarginV,
            left: cellMarginH,
            right: cellMarginH,
          },
          children: cellParagraphs,
        })
      );
    }

    return new TableRow({
      tableHeader: !isBorderless && row.isHeader,
      children: cells,
    });
  });

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: borderSpec,
      bottom: borderSpec,
      left: borderSpec,
      right: borderSpec,
      insideHorizontal: borderSpec,
      insideVertical: borderSpec,
    },
    rows: tableRows,
  });
}

function buildInlineImageParagraph(
  block: Extract<StructuredBlock, { kind: 'inline-image' }>
): Paragraph {
  const rawW = Math.max(1, block.widthPt * 1.333);
  const rawH = Math.max(1, block.heightPt * 1.333);
  const targetW = Math.min(620, Math.round(rawW));
  const scale = targetW / rawW;
  const targetH = Math.max(1, Math.round(rawH * scale));

  return new Paragraph({
    alignment: ALIGN_MAP[block.align ?? 'left'],
    spacing: { before: 40, after: 80 },
    children: [
      new ImageRun({
        type: 'png',
        data: block.imageBytes,
        transformation: {
          width: targetW,
          height: targetH,
        },
      }),
    ],
  });
}

function buildImageRowTable(
  block: Extract<StructuredBlock, { kind: 'image-row' }>
): Table {
  const count = Math.max(1, block.images.length);
  const maxTotalWidthPx = 600;
  const rawWidths = block.images.map((img) => Math.max(1, img.widthPt * 1.333));
  const rawTotalWidth = rawWidths.reduce((sum, w) => sum + w, 0);
  const rowScale = rawTotalWidth > maxTotalWidthPx ? maxTotalWidthPx / rawTotalWidth : 1;
  const equalWidthPct = Math.floor(100 / count);

  const cells = block.images.map((img, idx) => {
    const targetW = Math.max(1, Math.round(rawWidths[idx] * rowScale));
    const targetH = Math.max(1, Math.round(Math.max(1, img.heightPt * 1.333) * rowScale));
    const widthPct =
      img.widthPct ?? (idx === count - 1 ? 100 - equalWidthPct * (count - 1) : equalWidthPct);

    return new TableCell({
      width: { size: widthPct, type: WidthType.PERCENTAGE },
      borders: NONE_CELL_BORDERS,
      verticalAlign: VerticalAlign.CENTER,
      margins: { top: 20, bottom: 20, left: 40, right: 40 },
      children: [
        new Paragraph({
          alignment: ALIGN_MAP[img.align],
          spacing: { before: 20, after: 20 },
          children: [
            new ImageRun({
              type: 'png',
              data: img.imageBytes,
              transformation: {
                width: targetW,
                height: targetH,
              },
            }),
          ],
        }),
      ],
    });
  });

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: NONE_TABLE_BORDER,
      bottom: NONE_TABLE_BORDER,
      left: NONE_TABLE_BORDER,
      right: NONE_TABLE_BORDER,
      insideHorizontal: NONE_TABLE_BORDER,
      insideVertical: NONE_TABLE_BORDER,
    },
    rows: [new TableRow({ children: cells })],
  });
}

function buildCompositeRowTable(
  block: Extract<StructuredBlock, { kind: 'composite-row' }>
): Table {
  const cells = block.columns.map((col) => {
    if (col.kind === 'image') {
      const maxColW = Math.max(48, Math.round(620 * (col.widthPct / 100)));
      const rawW = Math.max(1, col.widthPt * 1.333);
      const rawH = Math.max(1, col.heightPt * 1.333);
      const scale = rawW > maxColW ? maxColW / rawW : 1;
      const targetW = Math.max(1, Math.round(rawW * scale));
      const targetH = Math.max(1, Math.round(rawH * scale));

      return new TableCell({
        width: { size: col.widthPct, type: WidthType.PERCENTAGE },
        borders: NONE_CELL_BORDERS,
        verticalAlign: VerticalAlign.CENTER,
        margins: { top: 20, bottom: 20, left: 30, right: 30 },
        children: [
          new Paragraph({
            alignment: ALIGN_MAP[col.align],
            spacing: { before: 0, after: 0 },
            children: [
              new ImageRun({
                type: 'png',
                data: col.imageBytes,
                transformation: {
                  width: targetW,
                  height: targetH,
                },
              }),
            ],
          }),
        ],
      });
    }

    const textParagraphs = col.lines.map(
      (line) =>
        new Paragraph({
          alignment: ALIGN_MAP[col.align],
          spacing: { before: 10, after: 20 },
          children: [
            new TextRun({
              text: line.text,
              bold: line.isBold,
              italics: line.isItalic,
              font: DEFAULT_DOC_FONT,
              size: Math.round((line.fontSizePt ?? 9.5) * 2),
              color: line.colorHex ?? '111111',
            }),
          ],
        })
    );

    return new TableCell({
      width: { size: col.widthPct, type: WidthType.PERCENTAGE },
      borders: NONE_CELL_BORDERS,
      verticalAlign: VerticalAlign.CENTER,
      margins: { top: 20, bottom: 20, left: 40, right: 40 },
      children:
        textParagraphs.length > 0
          ? textParagraphs
          : [new Paragraph({ children: [] })],
    });
  });

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: NONE_TABLE_BORDER,
      bottom: NONE_TABLE_BORDER,
      left: NONE_TABLE_BORDER,
      right: NONE_TABLE_BORDER,
      insideHorizontal: NONE_TABLE_BORDER,
      insideVertical: NONE_TABLE_BORDER,
    },
    rows: [new TableRow({ children: cells })],
  });
}

function buildStructuredParagraph(
  block: Extract<StructuredBlock, { kind: 'paragraph' }>
): Paragraph {
  const fontSizeHalfPt = Math.round((block.fontSizePt ?? 10) * 2);
  const leftMarginPt = 31;

  if (block.tabSegments && block.tabSegments.length >= 2) {
    const firstX = block.tabSegments[0].xPt;
    const indentLeftTwips =
      firstX > leftMarginPt + 12 ? Math.round((firstX - leftMarginPt) * 20) : 0;

    const tabStops = block.tabSegments.slice(1).map((seg) => ({
      type: TabStopType.LEFT,
      position: Math.max(400, Math.round(Math.max(0, seg.xPt - leftMarginPt) * 20)),
    }));

    const runs: TextRun[] = [];
    block.tabSegments.forEach((seg, idx) => {
      if (idx > 0) {
        runs.push(
          new TextRun({
            text: '\t',
            font: DEFAULT_DOC_FONT,
            size: fontSizeHalfPt,
          })
        );
      }
      runs.push(
        new TextRun({
          text: seg.text,
          bold: seg.isBold ?? block.isBold,
          italics: seg.isItalic ?? block.isItalic,
          font: DEFAULT_DOC_FONT,
          size: fontSizeHalfPt,
          color: block.colorHex ?? '111111',
        })
      );
    });

    return new Paragraph({
      alignment: AlignmentType.LEFT,
      spacing: { before: 10, after: 40 },
      tabStops,
      ...(indentLeftTwips > 0 ? { indent: { left: indentLeftTwips } } : {}),
      children: runs,
    });
  }

  const indentLeftTwips =
    block.indentLeftPt && block.indentLeftPt > leftMarginPt + 12
      ? Math.round((block.indentLeftPt - leftMarginPt) * 20)
      : 0;

  return new Paragraph({
    alignment: ALIGN_MAP[block.align ?? 'left'],
    spacing: { before: 10, after: 60 },
    ...(indentLeftTwips > 0 ? { indent: { left: indentLeftTwips } } : {}),
    children: [
      new TextRun({
        text: block.text,
        bold: block.isBold,
        italics: block.isItalic,
        font: DEFAULT_DOC_FONT,
        size: fontSizeHalfPt,
        color: block.colorHex ?? '111111',
      }),
    ],
  });
}

function buildPageImageParagraph(
  block: Extract<StructuredBlock, { kind: 'page-image' }>,
  isFullVisualReplica: boolean
): Paragraph {
  const srcW = Math.max(1, block.widthPx);
  const srcH = Math.max(1, block.heightPx);
  const maxW = isFullVisualReplica ? 720 : 600;
  const maxH = isFullVisualReplica ? 1020 : 860;
  const scale = Math.min(maxW / srcW, maxH / srcH);
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));

  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 0, after: 0 },
    children: [
      new ImageRun({
        type: 'png',
        data: block.imageBytes,
        transformation: {
          width: targetW,
          height: targetH,
        },
      }),
    ],
  });
}

function parseInlineRuns(text: string, size = 21): TextRun[] {
  const runs: TextRun[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null = tokenRegex.exec(text);

  while (match !== null) {
    if (match.index > lastIdx) {
      runs.push(new TextRun({ text: text.slice(lastIdx, match.index), size }));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      runs.push(new TextRun({ text: token.slice(2, -2), bold: true, size }));
    } else if (token.startsWith('*') && token.endsWith('*')) {
      runs.push(new TextRun({ text: token.slice(1, -1), italics: true, size }));
    }
    lastIdx = match.index + token.length;
    match = tokenRegex.exec(text);
  }

  if (lastIdx < text.length) {
    runs.push(new TextRun({ text: text.slice(lastIdx), size }));
  }

  return runs.length > 0 ? runs : [new TextRun({ text, size })];
}

function splitMarkdownPipeRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) {
    trimmed = trimmed.slice(1);
  }
  if (trimmed.endsWith('|')) {
    let backslashes = 0;
    for (let k = trimmed.length - 2; k >= 0 && trimmed[k] === '\\'; k -= 1) {
      backslashes += 1;
    }
    if (backslashes % 2 === 0) {
      trimmed = trimmed.slice(0, -1);
    }
  }
  const cells: string[] = [];
  let current = '';
  for (let i = 0; i < trimmed.length; i += 1) {
    if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
      current += '|';
      i += 1;
    } else if (trimmed[i] === '|') {
      cells.push(current.trim());
      current = '';
    } else {
      current += trimmed[i];
    }
  }
  cells.push(current.trim());
  return cells;
}

function isMarkdownSeparatorRow(line: string): boolean {
  const cells = splitMarkdownPipeRow(line);
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function isNumericCellText(value: string): boolean {
  const clean = value.replace(/^(rp|usd|\$|€)\s*/i, '').trim();
  if (!clean) {
    return false;
  }
  return /^-?[\d.,]+%?$/.test(clean);
}

function buildTableBlockFromMatrix(matrix: string[][]): Extract<StructuredBlock, { kind: 'table' }> {
  const colCount = Math.max(1, ...matrix.map((r) => r.length));
  const equalWidth = Math.floor(100 / colCount);
  const columnWidthsPct = Array.from({ length: colCount }, (_, idx) =>
    idx === colCount - 1 ? 100 - equalWidth * (colCount - 1) : equalWidth
  );

  const columnAligns: Array<'left' | 'center' | 'right'> = [];
  for (let c = 0; c < colCount; c += 1) {
    let numericCount = 0;
    let nonEmptyCount = 0;
    for (let r = 1; r < matrix.length; r += 1) {
      const val = (matrix[r][c] ?? '').trim();
      if (val) {
        nonEmptyCount += 1;
        if (isNumericCellText(val)) {
          numericCount += 1;
        }
      }
    }
    columnAligns.push(
      nonEmptyCount > 0 && numericCount >= Math.ceil(nonEmptyCount * 0.6)
        ? 'right'
        : 'left'
    );
  }

  const rows: TableRowData[] = matrix.map((cells, rowIdx) => {
    const padded = Array.from({ length: colCount }, (_, c) => cells[c] ?? '');
    const firstCell = (padded[0] ?? '').trim().toLowerCase();
    const isHeader = rowIdx === 0;
    const isTotal =
      !isHeader &&
      /^(total|jumlah|grand total|subtotal)\b/i.test(firstCell);
    return {
      cells: padded,
      isHeader,
      isTotal,
    };
  });

  return {
    kind: 'table',
    rows,
    columnWidthsPct,
    columnAligns,
  };
}

function decodeHtmlText(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-fA-F]+);/gi, (full, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
    })
    .replace(/&#(\d+);/g, (full, dec: string) => {
      const cp = Number.parseInt(dec, 10);
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseHtmlToDocxChildren(html: string): Array<Paragraph | Table> {
  const children: Array<Paragraph | Table> = [];
  const blockRegex = /<(h[1-6]|p|li|table)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi;
  let match: RegExpExecArray | null = blockRegex.exec(html);

  while (match !== null) {
    const tag = match[1].toLowerCase();
    const inner = match[2];

    if (tag === 'table') {
      const rowMatches = Array.from(inner.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi));
      const matrix: string[][] = [];
      for (const rm of rowMatches) {
        const cellMatches = Array.from(
          rm[1].matchAll(/<(?:th|td)[^>]*>([\s\S]*?)<\/(?:th|td)>/gi)
        );
        const cells = cellMatches.map((cm) => decodeHtmlText(cm[1]));
        if (cells.length > 0) {
          matrix.push(cells);
        }
      }
      if (matrix.length > 0) {
        children.push(buildTable(buildTableBlockFromMatrix(matrix)));
        children.push(new Paragraph({ spacing: { after: 100 }, children: [] }));
      }
    } else if (/^h[1-6]$/.test(tag)) {
      const text = decodeHtmlText(inner);
      if (text) {
        const level = Number(tag[1]) as 1 | 2 | 3 | 4 | 5 | 6;
        children.push(
          new Paragraph({
            text,
            heading: HEADING_MAP[level],
            spacing: { before: 180, after: 100 },
          })
        );
      }
    } else if (tag === 'li') {
      const text = decodeHtmlText(inner);
      if (text) {
        children.push(
          new Paragraph({
            bullet: { level: 0 },
            spacing: { after: 60 },
            children: [new TextRun({ text, size: 21 })],
          })
        );
      }
    } else if (tag === 'p') {
      const text = decodeHtmlText(inner);
      if (text) {
        children.push(
          new Paragraph({
            spacing: { after: 100 },
            children: [new TextRun({ text, size: 21 })],
          })
        );
      }
    }

    match = blockRegex.exec(html);
  }

  return children;
}

export class DocxEngineAdapter implements IDocxEngine {
  public async generateDocx(title: string, pagesText: string[]): Promise<Uint8Array> {
    const children: Paragraph[] = [
      new Paragraph({
        text: title || 'Dokumen LokiDocument',
        heading: HeadingLevel.HEADING_1,
      }),
    ];

    pagesText.forEach((pageText, pageIdx) => {
      if (pageIdx > 0) {
        children.push(
          new Paragraph({
            children: [new PageBreak()],
          })
        );
      }

      const lines = pageText
        .replace(/\r\n/g, '\n')
        .split(/\n+/)
        .map((l) => l.trim())
        .filter((l) => l.length > 0);

      if (lines.length === 0) {
        children.push(
          new Paragraph({
            children: [new TextRun({ text: '' })],
          })
        );
      } else {
        for (const line of lines) {
          children.push(
            new Paragraph({
              children: [new TextRun({ text: line })],
              spacing: { after: 120 },
            })
          );
        }
      }
    });

    const doc = new Document({
      sections: [
        {
          children,
        },
      ],
    });

    const arrayBuffer = await Packer.toArrayBuffer(doc);
    return new Uint8Array(arrayBuffer);
  }

  public async generateStructuredDocx(
    title: string,
    pages: StructuredPage[]
  ): Promise<Uint8Array> {
    const isFullVisualReplica =
      pages.length > 0 &&
      pages.every(
        (page) =>
          page.blocks.length > 0 &&
          page.blocks.every((block) => block.kind === 'page-image')
      );

    const children: Array<Paragraph | Table> = [];

    const hasOwnHeaderContent = pages.some((page) =>
      page.blocks.some(
        (block) =>
          block.kind === 'heading' ||
          block.kind === 'inline-image' ||
          block.kind === 'image-row' ||
          block.kind === 'composite-row' ||
          (block.kind === 'table' && block.hasExplicitBorders)
      )
    );
    if (!isFullVisualReplica && !hasOwnHeaderContent && title.trim()) {
      children.push(
        new Paragraph({
          text: title.trim(),
          heading: HeadingLevel.HEADING_1,
          spacing: { after: 160 },
        })
      );
    }

    pages.forEach((page, pageIdx) => {
      if (pageIdx > 0) {
        children.push(
          new Paragraph({
            children: [new PageBreak()],
          })
        );
      }

      if (page.blocks.length === 0) {
        children.push(
          new Paragraph({
            children: [new TextRun({ text: '' })],
          })
        );
        return;
      }

      for (const block of page.blocks) {
        if (block.kind === 'heading') {
          const defaultSizePt =
            block.level === 1 ? 14 : block.level === 2 ? 11.5 : 10.5;
          children.push(
            new Paragraph({
              alignment: ALIGN_MAP[block.align ?? 'left'],
              outlineLevel: block.level - 1,
              spacing: { before: 120, after: 60 },
              children: [
                new TextRun({
                  text: block.text,
                  bold: true,
                  font: DEFAULT_DOC_FONT,
                  size: Math.round((block.fontSizePt ?? defaultSizePt) * 2),
                  color: block.colorHex ?? '111111',
                }),
              ],
            })
          );
        } else if (block.kind === 'paragraph') {
          children.push(buildStructuredParagraph(block));
        } else if (block.kind === 'table') {
          children.push(buildTable(block));
          children.push(
            new Paragraph({
              spacing: { after: 100 },
              children: [],
            })
          );
        } else if (block.kind === 'inline-image') {
          children.push(buildInlineImageParagraph(block));
        } else if (block.kind === 'image-row') {
          children.push(buildImageRowTable(block));
        } else if (block.kind === 'composite-row') {
          children.push(buildCompositeRowTable(block));
          children.push(
            new Paragraph({
              spacing: { after: 80 },
              children: [],
            })
          );
        } else if (block.kind === 'page-image') {
          children.push(buildPageImageParagraph(block, isFullVisualReplica));
        }
      }
    });

    const doc = new Document({
      title: title || 'Dokumen LokiDocument',
      styles: {
        default: {
          document: {
            run: {
              font: DEFAULT_DOC_FONT,
              size: 20,
              color: '111111',
            },
          },
        },
      },
      sections: [
        {
          properties: isFullVisualReplica
            ? {
                page: {
                  margin: {
                    top: 240,
                    right: 240,
                    bottom: 240,
                    left: 240,
                  },
                },
              }
            : {
                page: {
                  margin: {
                    top: 560,
                    right: 620,
                    bottom: 560,
                    left: 620,
                  },
                },
              },
          children,
        },
      ],
    });

    const arrayBuffer = await Packer.toArrayBuffer(doc);
    return new Uint8Array(arrayBuffer);
  }

  public async extractTextFromDocx(bytes: Uint8Array): Promise<string> {
    const copy = new Uint8Array(bytes);
    const input: { arrayBuffer: ArrayBuffer; buffer?: Uint8Array } = {
      arrayBuffer: copy.buffer,
    };
    if (typeof Buffer !== 'undefined') {
      input.buffer = Buffer.from(copy);
    }
    const result = await mammoth.extractRawText(
      input as Parameters<typeof mammoth.extractRawText>[0]
    );
    return result.value ?? '';
  }

  public async extractHtmlFromDocx(bytes: Uint8Array): Promise<string> {
    const copy = new Uint8Array(bytes);
    const input: { arrayBuffer: ArrayBuffer; buffer?: Uint8Array } = {
      arrayBuffer: copy.buffer,
    };
    if (typeof Buffer !== 'undefined') {
      input.buffer = Buffer.from(copy);
    }
    const result = await mammoth.convertToHtml(
      input as Parameters<typeof mammoth.convertToHtml>[0]
    );
    return result.value ?? '';
  }

  public async generateDocxFromMarkdown(
    title: string,
    markdown: string
  ): Promise<Uint8Array> {
    const lines = markdown.replace(/\r\n/g, '\n').split('\n');
    const children: Array<Paragraph | Table> = [];

    const firstNonEmpty = lines.find((l) => l.trim().length > 0)?.trim() ?? '';
    if (!firstNonEmpty.startsWith('# ') && title.trim()) {
      children.push(
        new Paragraph({
          text: title.trim(),
          heading: HeadingLevel.HEADING_1,
          spacing: { after: 160 },
        })
      );
    }

    let i = 0;
    while (i < lines.length) {
      const rawLine = lines[i];
      const trimmed = rawLine.trim();

      if (!trimmed) {
        i += 1;
        continue;
      }

      // Detect Markdown pipe table (header row + separator row)
      if (
        trimmed.includes('|') &&
        i + 1 < lines.length &&
        isMarkdownSeparatorRow(lines[i + 1])
      ) {
        const matrix: string[][] = [splitMarkdownPipeRow(trimmed)];
        i += 2;
        while (i < lines.length) {
          const rowLine = lines[i].trim();
          if (!rowLine || !rowLine.includes('|')) {
            break;
          }
          matrix.push(splitMarkdownPipeRow(rowLine));
          i += 1;
        }
        children.push(buildTable(buildTableBlockFromMatrix(matrix)));
        children.push(new Paragraph({ spacing: { after: 120 }, children: [] }));
        continue;
      }

      const h3Match = /^###\s+(.+)$/.exec(trimmed);
      if (h3Match) {
        children.push(
          new Paragraph({
            text: h3Match[1].trim(),
            heading: HeadingLevel.HEADING_3,
            spacing: { before: 140, after: 80 },
          })
        );
        i += 1;
        continue;
      }

      const h2Match = /^##\s+(.+)$/.exec(trimmed);
      if (h2Match) {
        children.push(
          new Paragraph({
            text: h2Match[1].trim(),
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 180, after: 100 },
          })
        );
        i += 1;
        continue;
      }

      const h1Match = /^#\s+(.+)$/.exec(trimmed);
      if (h1Match) {
        children.push(
          new Paragraph({
            text: h1Match[1].trim(),
            heading: HeadingLevel.HEADING_1,
            spacing: { before: 200, after: 120 },
          })
        );
        i += 1;
        continue;
      }

      const bulletMatch = /^[-*]\s+(.+)$/.exec(trimmed);
      if (bulletMatch) {
        children.push(
          new Paragraph({
            bullet: { level: 0 },
            spacing: { after: 60 },
            children: parseInlineRuns(bulletMatch[1].trim(), 21),
          })
        );
        i += 1;
        continue;
      }

      children.push(
        new Paragraph({
          spacing: { after: 110 },
          children: parseInlineRuns(trimmed, 21),
        })
      );
      i += 1;
    }

    if (children.length === 0) {
      children.push(new Paragraph({ children: [new TextRun({ text: '' })] }));
    }

    const doc = new Document({
      title: title || 'Dokumen LokiDocument',
      sections: [
        {
          properties: {
            page: {
              margin: {
                top: 720,
                right: 720,
                bottom: 720,
                left: 720,
              },
            },
          },
          children,
        },
      ],
    });

    const arrayBuffer = await Packer.toArrayBuffer(doc);
    return new Uint8Array(arrayBuffer);
  }

  public async mergeDocxFiles(
    files: Array<{ name: string; bytes: Uint8Array }>,
    insertPageBreaks: boolean
  ): Promise<Uint8Array> {
    const children: Array<Paragraph | Table> = [];

    for (let idx = 0; idx < files.length; idx += 1) {
      if (idx > 0) {
        if (insertPageBreaks) {
          children.push(
            new Paragraph({
              children: [new PageBreak()],
            })
          );
        } else {
          children.push(
            new Paragraph({
              spacing: { before: 160, after: 160 },
              children: [],
            })
          );
        }
      }

      const html = await this.extractHtmlFromDocx(files[idx].bytes);
      const parsedChildren = parseHtmlToDocxChildren(html);

      if (parsedChildren.length > 0) {
        children.push(...parsedChildren);
      } else {
        const rawText = await this.extractTextFromDocx(files[idx].bytes);
        const lines = rawText
          .replace(/\r\n/g, '\n')
          .split(/\n+/)
          .map((l) => l.trim())
          .filter(Boolean);
        for (const line of lines) {
          children.push(
            new Paragraph({
              spacing: { after: 100 },
              children: [new TextRun({ text: line, size: 21 })],
            })
          );
        }
      }
    }

    if (children.length === 0) {
      children.push(new Paragraph({ children: [new TextRun({ text: '' })] }));
    }

    const doc = new Document({
      title: 'Dokumen Gabungan LokiDocument',
      sections: [
        {
          properties: {
            page: {
              margin: {
                top: 720,
                right: 720,
                bottom: 720,
                left: 720,
              },
            },
          },
          children,
        },
      ],
    });

    const arrayBuffer = await Packer.toArrayBuffer(doc);
    return new Uint8Array(arrayBuffer);
  }
}
