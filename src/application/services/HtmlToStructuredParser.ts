import type {
  StructuredBlock,
  StructuredPage,
  TableCellStyle,
  TableRowData,
} from '@/domain/entities/Document';

const NUMERIC_CELL_PATTERN =
  /^(?:rp\.?|idr|\$|€|£|usd|eur)?\s*[+-]?(?:\d{1,3}(?:[.,]\d{3})+|\d+)(?:[.,]\d+)?\s*%?$/i;

const TOTAL_ROW_PATTERN = /^(?:total|jumlah|grand\s+total|subtotal|sub-total)\b/i;

const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function decodeHtmlEntities(text: string): string {
  return text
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
    .replace(/&#39;/g, "'")
    .replace(/&ndash;/gi, '-')
    .replace(/&mdash;/gi, '-')
    .replace(/&hellip;/gi, '...')
    .replace(/&copy;/gi, '(c)')
    .replace(/&reg;/gi, '(R)')
    .replace(/&amp;/gi, '&');
}

function decodeBase64ToBytes(base64: string): Uint8Array | null {
  const cleaned = base64.replace(/[^A-Za-z0-9+/=]/g, '');
  if (cleaned.length < 4) {
    return null;
  }

  const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0;
  const outputLen = Math.floor((cleaned.length * 3) / 4) - padding;
  if (outputLen <= 0) {
    return null;
  }

  const out = new Uint8Array(outputLen);
  let outIdx = 0;

  for (let i = 0; i < cleaned.length; i += 4) {
    const c1 = BASE64_ALPHABET.indexOf(cleaned[i]);
    const c2 = BASE64_ALPHABET.indexOf(cleaned[i + 1]);
    const c3 = cleaned[i + 2] === '=' ? 0 : BASE64_ALPHABET.indexOf(cleaned[i + 2]);
    const c4 = cleaned[i + 3] === '=' ? 0 : BASE64_ALPHABET.indexOf(cleaned[i + 3]);

    if (c1 < 0 || c2 < 0 || c3 < 0 || c4 < 0) {
      return null;
    }

    const triple = (c1 << 18) | (c2 << 12) | (c3 << 6) | c4;
    if (outIdx < outputLen) {
      out[outIdx++] = (triple >> 16) & 0xff;
    }
    if (outIdx < outputLen) {
      out[outIdx++] = (triple >> 8) & 0xff;
    }
    if (outIdx < outputLen) {
      out[outIdx++] = triple & 0xff;
    }
  }

  return out;
}

function readPngDimensions(bytes: Uint8Array): { widthPx: number; heightPx: number } | null {
  if (
    bytes.length < 24 ||
    bytes[0] !== 0x89 ||
    bytes[1] !== 0x50 ||
    bytes[2] !== 0x4e ||
    bytes[3] !== 0x47
  ) {
    return null;
  }
  const widthPx =
    ((bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]) >>> 0;
  const heightPx =
    ((bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23]) >>> 0;
  if (widthPx === 0 || heightPx === 0) {
    return null;
  }
  return { widthPx, heightPx };
}

function extractInlineAlign(attrs: string): 'left' | 'center' | 'right' | undefined {
  const styleAlign = /text-align\s*:\s*(left|center|right)/i.exec(attrs);
  if (styleAlign) {
    return styleAlign[1].toLowerCase() as 'left' | 'center' | 'right';
  }
  const attrAlign = /\balign\s*=\s*["']?(left|center|right)["']?/i.exec(attrs);
  if (attrAlign) {
    return attrAlign[1].toLowerCase() as 'left' | 'center' | 'right';
  }
  return undefined;
}

function normalizeCssColorToHex(raw: string): string | undefined {
  const trimmed = raw.trim();
  const hexMatch = /^#([0-9a-fA-F]{6})$/.exec(trimmed);
  if (hexMatch) {
    return hexMatch[1].toUpperCase();
  }
  const shortHex = /^#([0-9a-fA-F]{3})$/.exec(trimmed);
  if (shortHex) {
    const [r, g, b] = shortHex[1].toUpperCase().split('');
    return `${r}${r}${g}${g}${b}${b}`;
  }
  const rgbMatch = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i.exec(
    trimmed
  );
  if (rgbMatch) {
    const toHex = (n: string) =>
      Math.max(0, Math.min(255, Number.parseInt(n, 10)))
        .toString(16)
        .padStart(2, '0')
        .toUpperCase();
    return `${toHex(rgbMatch[1])}${toHex(rgbMatch[2])}${toHex(rgbMatch[3])}`;
  }
  return undefined;
}

function extractInlineCellStyle(attrs: string, isBold: boolean): TableCellStyle | undefined {
  const style: TableCellStyle = {};
  const align = extractInlineAlign(attrs);
  if (align) {
    style.align = align;
  }
  const bgMatch = /background(?:-color)?\s*:\s*([^;"']+)/i.exec(attrs);
  if (bgMatch) {
    const hex = normalizeCssColorToHex(bgMatch[1]);
    if (hex) {
      style.bgHex = hex;
    }
  }
  const colorMatch = /(?:^|[;\s"'])color\s*:\s*([^;"']+)/i.exec(attrs);
  if (colorMatch) {
    const hex = normalizeCssColorToHex(colorMatch[1]);
    if (hex) {
      style.textHex = hex;
    }
  }
  if (isBold) {
    style.bold = true;
  }
  return Object.keys(style).length > 0 ? style : undefined;
}

function htmlFragmentToMultilineText(fragment: string): string {
  const withBreaks = fragment
    .replace(/<img\b[^>]*\/?>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n')
    .replace(/<\/div>\s*<div[^>]*>/gi, '\n')
    .replace(/<\/li>\s*<li[^>]*>/gi, '\n');

  const withoutTags = withBreaks.replace(/<[^>]+>/g, '');
  const decoded = decodeHtmlEntities(withoutTags);

  const lines = decoded
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim());

  while (lines.length > 0 && lines[0] === '') {
    lines.shift();
  }
  while (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }

  return lines.join('\n');
}

function isPredominantlyWrappedByTag(innerHtml: string, tagPattern: RegExp): boolean {
  const strippedOuter = innerHtml.trim();
  if (!strippedOuter) {
    return false;
  }
  const fullText = htmlFragmentToMultilineText(strippedOuter).replace(/\s+/g, '');
  if (!fullText) {
    return false;
  }
  let taggedLen = 0;
  for (const match of strippedOuter.matchAll(tagPattern)) {
    const inside = htmlFragmentToMultilineText(match[1]).replace(/\s+/g, '');
    taggedLen += inside.length;
  }
  return taggedLen >= fullText.length * 0.85;
}

function parseImgTagsToBlocks(
  htmlFragment: string,
  align?: 'left' | 'center' | 'right'
): StructuredBlock[] {
  const blocks: StructuredBlock[] = [];
  const imgMatches = htmlFragment.matchAll(/<img\b([^>]*?)\/?>/gi);

  for (const match of imgMatches) {
    const attrs = match[1];
    const srcMatch = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(attrs);
    if (!srcMatch) {
      continue;
    }
    const src = srcMatch[1].trim();
    const pngMatch = /^data:image\/png;base64,([\s\S]+)$/i.exec(src);
    if (!pngMatch) {
      continue;
    }
    const imageBytes = decodeBase64ToBytes(pngMatch[1]);
    if (!imageBytes || imageBytes.byteLength === 0) {
      continue;
    }

    const dims = readPngDimensions(imageBytes);
    const widthAttr = /\bwidth\s*=\s*["']?(\d+(?:\.\d+)?)/i.exec(attrs);
    const heightAttr = /\bheight\s*=\s*["']?(\d+(?:\.\d+)?)/i.exec(attrs);

    const widthPx = widthAttr ? Number.parseFloat(widthAttr[1]) : dims?.widthPx ?? 240;
    const heightPx = heightAttr ? Number.parseFloat(heightAttr[1]) : dims?.heightPx ?? 160;
    const widthPt = Math.max(24, Math.round(widthPx * 0.75));
    const heightPt = Math.max(24, Math.round(heightPx * 0.75));

    blocks.push({
      kind: 'inline-image',
      imageBytes,
      widthPt,
      heightPt,
      ...(align ? { align } : {}),
    });
  }

  return blocks;
}

function computeColumnWidthsPct(rows: TableRowData[], colCount: number): number[] {
  if (colCount <= 0) {
    return [];
  }
  if (colCount === 1) {
    return [100];
  }

  const weights = Array.from({ length: colCount }, () => 6);
  for (const row of rows) {
    for (let c = 0; c < colCount; c += 1) {
      const cell = row.cells[c] ?? '';
      const longestLine = cell
        .split('\n')
        .reduce((max, line) => Math.max(max, line.trim().length), 0);
      weights[c] = Math.max(weights[c], Math.min(38, longestLine + 2));
    }
  }

  const totalWeight = weights.reduce((sum, w) => sum + w, 0) || colCount;
  const raw = weights.map((w) => Math.max(5, Math.round((w / totalWeight) * 100)));

  let currentSum = raw.reduce((sum, v) => sum + v, 0);
  if (currentSum !== 100) {
    let maxIdx = 0;
    for (let i = 1; i < raw.length; i += 1) {
      if (raw[i] > raw[maxIdx]) {
        maxIdx = i;
      }
    }
    raw[maxIdx] = Math.max(1, raw[maxIdx] + (100 - currentSum));
    currentSum = raw.reduce((sum, v) => sum + v, 0);
    if (currentSum !== 100) {
      raw[0] += 100 - currentSum;
    }
  }

  return raw;
}

function detectColumnAligns(
  rows: TableRowData[],
  colCount: number
): ('left' | 'center' | 'right')[] {
  const aligns: ('left' | 'center' | 'right')[] = [];
  const dataRows = rows.filter((r) => !r.isHeader);
  const sampleRows = dataRows.length > 0 ? dataRows : rows;

  for (let c = 0; c < colCount; c += 1) {
    let nonEmpty = 0;
    let numericCount = 0;
    let explicitAlign: 'left' | 'center' | 'right' | undefined;

    for (const row of sampleRows) {
      const cellAlign = row.cellStyles?.[c]?.align;
      if (cellAlign && !explicitAlign) {
        explicitAlign = cellAlign;
      }
      const value = (row.cells[c] ?? '').trim();
      if (!value) {
        continue;
      }
      nonEmpty += 1;
      const firstLine = value.split('\n')[0].trim();
      if (NUMERIC_CELL_PATTERN.test(firstLine)) {
        numericCount += 1;
      }
    }

    if (explicitAlign) {
      aligns.push(explicitAlign);
    } else if (nonEmpty > 0 && numericCount / nonEmpty >= 0.7) {
      aligns.push('right');
    } else {
      aligns.push('left');
    }
  }

  return aligns;
}

function parseTableBlock(tableHtml: string): StructuredBlock | null {
  const rowMatches = Array.from(tableHtml.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi));
  if (rowMatches.length === 0) {
    return null;
  }

  interface ParsedRowMeta {
    cells: string[];
    hasTh: boolean;
    allBold: boolean;
    cellStyles: (TableCellStyle | undefined)[];
  }

  const parsedRows: ParsedRowMeta[] = [];

  for (const rowMatch of rowMatches) {
    const cellMatches = Array.from(
      rowMatch[1].matchAll(/<(th|td)\b([^>]*)>([\s\S]*?)<\/\1>/gi)
    );
    if (cellMatches.length === 0) {
      continue;
    }

    const cells: string[] = [];
    const cellStyles: (TableCellStyle | undefined)[] = [];
    let hasTh = false;
    let nonEmptyCount = 0;
    let boldCount = 0;

    for (const cellMatch of cellMatches) {
      const tag = cellMatch[1].toLowerCase();
      const attrs = cellMatch[2];
      const inner = cellMatch[3];
      const text = htmlFragmentToMultilineText(inner);
      const isBold =
        tag === 'th' ||
        isPredominantlyWrappedByTag(inner, /<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi);

      if (tag === 'th') {
        hasTh = true;
      }
      if (text.length > 0) {
        nonEmptyCount += 1;
        if (isBold) {
          boldCount += 1;
        }
      }

      cells.push(text);
      cellStyles.push(extractInlineCellStyle(attrs, isBold));
    }

    parsedRows.push({
      cells,
      hasTh,
      allBold: nonEmptyCount > 0 && boldCount === nonEmptyCount,
      cellStyles,
    });
  }

  if (parsedRows.length === 0) {
    return null;
  }

  const colCount = Math.max(...parsedRows.map((r) => r.cells.length));
  const rows: TableRowData[] = parsedRows.map((meta, idx) => {
    const paddedCells = [...meta.cells];
    const paddedStyles = [...meta.cellStyles];
    while (paddedCells.length < colCount) {
      paddedCells.push('');
      paddedStyles.push(undefined);
    }

    const isHeader =
      meta.hasTh || (idx === 0 && parsedRows.length > 1 && meta.allBold);
    const firstCell = (paddedCells[0] ?? '').trim();
    const isTotal = !isHeader && TOTAL_ROW_PATTERN.test(firstCell);
    const hasCustomStyles = paddedStyles.some((s) => s !== undefined);

    return {
      cells: paddedCells,
      isHeader,
      isTotal,
      ...(hasCustomStyles
        ? { cellStyles: paddedStyles.map((s) => s ?? {}) }
        : {}),
    };
  });

  const columnWidthsPct = computeColumnWidthsPct(rows, colCount);
  const columnAligns = detectColumnAligns(rows, colCount);

  return {
    kind: 'table',
    rows,
    columnWidthsPct,
    columnAligns,
    hasExplicitBorders: true,
  };
}

function parseListBlocks(listTag: string, listInnerHtml: string): StructuredBlock[] {
  const blocks: StructuredBlock[] = [];
  const isOrdered = listTag.toLowerCase() === 'ol';
  const itemMatches = Array.from(listInnerHtml.matchAll(/<li\b([^>]*)>([\s\S]*?)<\/li>/gi));

  let index = 1;
  for (const itemMatch of itemMatches) {
    const attrs = itemMatch[1];
    const inner = itemMatch[2];
    const align = extractInlineAlign(attrs);

    const imgBlocks = parseImgTagsToBlocks(inner, align);
    blocks.push(...imgBlocks);

    const text = htmlFragmentToMultilineText(inner);
    if (!text) {
      continue;
    }

    const isBold = isPredominantlyWrappedByTag(
      inner,
      /<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi
    );
    const isItalic = isPredominantlyWrappedByTag(
      inner,
      /<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi
    );
    const prefix = isOrdered ? `${index}. ` : '\u2022 ';
    index += 1;

    blocks.push({
      kind: 'paragraph',
      text: `${prefix}${text}`,
      ...(isBold ? { isBold: true } : {}),
      ...(isItalic ? { isItalic: true } : {}),
      ...(align ? { align } : {}),
    });
  }

  return blocks;
}

export function parseHtmlToStructuredPage(html: string): StructuredPage {
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');

  const blocks: StructuredBlock[] = [];
  const tokenRegex =
    /<table\b[^>]*>[\s\S]*?<\/table>|<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>|<(ul|ol)\b[^>]*>([\s\S]*?)<\/\3>|<p\b([^>]*)>([\s\S]*?)<\/p>|<blockquote\b([^>]*)>([\s\S]*?)<\/blockquote>|<img\b[^>]*\/?>/gi;

  let matchedAny = false;
  for (const match of cleaned.matchAll(tokenRegex)) {
    matchedAny = true;
    const full = match[0];

    if (/^<table\b/i.test(full)) {
      const tableBlock = parseTableBlock(full);
      if (tableBlock) {
        blocks.push(tableBlock);
      }
      continue;
    }

    if (match[1] !== undefined) {
      const rawLevel = Number.parseInt(match[1], 10);
      const level: 1 | 2 | 3 = rawLevel <= 1 ? 1 : rawLevel === 2 ? 2 : 3;
      const text = htmlFragmentToMultilineText(match[2] ?? '');
      if (text) {
        blocks.push({ kind: 'heading', level, text });
      }
      continue;
    }

    if (match[3] !== undefined) {
      blocks.push(...parseListBlocks(match[3], match[4] ?? ''));
      continue;
    }

    if (/^<p\b/i.test(full)) {
      const attrs = match[5] ?? '';
      const inner = match[6] ?? '';
      const align = extractInlineAlign(attrs);

      blocks.push(...parseImgTagsToBlocks(inner, align));

      const text = htmlFragmentToMultilineText(inner);
      if (text) {
        const isBold = isPredominantlyWrappedByTag(
          inner,
          /<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi
        );
        const isItalic = isPredominantlyWrappedByTag(
          inner,
          /<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi
        );
        blocks.push({
          kind: 'paragraph',
          text,
          ...(isBold ? { isBold: true } : {}),
          ...(isItalic ? { isItalic: true } : {}),
          ...(align ? { align } : {}),
        });
      }
      continue;
    }

    if (/^<blockquote\b/i.test(full)) {
      const attrs = match[7] ?? '';
      const inner = match[8] ?? '';
      const align = extractInlineAlign(attrs);
      const text = htmlFragmentToMultilineText(inner);
      if (text) {
        blocks.push({
          kind: 'paragraph',
          text,
          isItalic: true,
          ...(align ? { align } : {}),
        });
      }
      continue;
    }

    if (/^<img\b/i.test(full)) {
      blocks.push(...parseImgTagsToBlocks(full));
    }
  }

  if (!matchedAny) {
    const plain = htmlFragmentToMultilineText(cleaned);
    if (plain) {
      for (const para of plain.split(/\n{2,}/)) {
        const trimmed = para.trim();
        if (trimmed) {
          blocks.push({ kind: 'paragraph', text: trimmed });
        }
      }
    }
  }

  return {
    pageNumber: 1,
    blocks,
  };
}
