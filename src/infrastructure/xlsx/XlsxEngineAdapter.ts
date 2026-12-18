import JSZip from 'jszip';
import type { StructuredPage, TableCellStyle } from '@/domain/entities/Document';
import type { ExcelSheetData, ExcelWorkbookData } from '@/domain/entities/OfficeTools';
import { InvalidFileError } from '@/domain/errors/DomainError';
import type { IXlsxEngine } from '@/domain/ports/Engines';

function escapeXml(value: string): string {
  // Strip XML 1.0 illegal control characters before escaping
  let cleaned = '';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0d ||
      (code >= 0x20 && code <= 0xd7ff) ||
      (code >= 0xe000 && code <= 0xfffd)
    ) {
      cleaned += value[i];
    }
  }
  return cleaned
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colIndexToLetter(index: number): string {
  let n = index + 1;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function colLetterToIndex(letters: string): number {
  let result = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i += 1) {
    const code = upper.charCodeAt(i);
    if (code >= 65 && code <= 90) {
      result = result * 26 + (code - 64);
    }
  }
  return Math.max(0, result - 1);
}

function unescapeXml(value: string): string {
  return value
    .replace(/&#x([0-9a-fA-F]+);/g, (full, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
    })
    .replace(/&#(\d+);/g, (full, dec: string) => {
      const cp = Number.parseInt(dec, 10);
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function normalizeZipPath(baseDir: string, target: string): string {
  const raw = target.startsWith('/')
    ? target.slice(1)
    : target.startsWith('xl/')
    ? target
    : `${baseDir}${target}`;
  const stack: string[] = [];
  for (const part of raw.split('/')) {
    if (!part || part === '.') {
      continue;
    }
    if (part === '..') {
      stack.pop();
    } else {
      stack.push(part);
    }
  }
  return stack.join('/');
}

function getXmlAttr(tagAttrs: string, attrName: string): string | undefined {
  const escaped = attrName.replace(/[:]/g, '\\:');
  const re = new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const m = re.exec(tagAttrs);
  if (!m) {
    return undefined;
  }
  return unescapeXml(m[1] ?? m[2] ?? '');
}

function parseSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  const siRegex = /<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/gi;
  let siMatch: RegExpExecArray | null = siRegex.exec(xml);

  while (siMatch !== null) {
    const inner = siMatch[1].replace(/<rPh\b[^>]*>[\s\S]*?<\/rPh>/gi, '');
    const tRegex = /<t\b(?:[^>"'/]|\/(?!>)|"[^"]*"|'[^']*')*(?:\/>|>([\s\S]*?)<\/t>)/gi;
    let tMatch: RegExpExecArray | null = tRegex.exec(inner);
    let combined = '';
    while (tMatch !== null) {
      if (tMatch[1] !== undefined) {
        combined += unescapeXml(tMatch[1]);
      }
      tMatch = tRegex.exec(inner);
    }
    strings.push(combined);
    siMatch = siRegex.exec(xml);
  }

  return strings;
}

function normalizeHex6(raw?: string): string | undefined {
  if (!raw) {
    return undefined;
  }
  const clean = raw.trim().replace(/^#/, '').toUpperCase();
  if (/^[0-9A-F]{8}$/.test(clean)) {
    if (clean.startsWith('00')) {
      return undefined;
    }
    return clean.slice(2);
  }
  if (/^[0-9A-F]{6}$/.test(clean)) {
    return clean;
  }
  return undefined;
}

function hasCellStyleValue(style: TableCellStyle | undefined): boolean {
  if (!style) {
    return false;
  }
  return Boolean(
    style.bgHex ||
      style.textHex ||
      style.bold ||
      (style.align && style.align !== 'left')
  );
}

function parseStylesXml(xml: string): TableCellStyle[] {
  const ATTR_PATTERN = `(?:[^>"'/]|\\/(?!>)|"[^"]*"|'[^']*')*`;

  const fonts: Array<{ bold?: boolean; textHex?: string }> = [];
  const fontsSection = /<fonts\b[^>]*>([\s\S]*?)<\/fonts>/i.exec(xml)?.[1] ?? '';
  const fontRegex = new RegExp(
    `<font\\b${ATTR_PATTERN}(?:\\/>|>([\\s\\S]*?)<\\/font>)`,
    'gi'
  );
  let fontMatch: RegExpExecArray | null = fontRegex.exec(fontsSection);
  while (fontMatch !== null) {
    const body = fontMatch[1] ?? '';
    const bMatch = /<b(?:\s+([^>]*))?\/?>/i.exec(body);
    let bold = false;
    if (bMatch) {
      const bVal = getXmlAttr(bMatch[1] ?? '', 'val');
      bold = bVal !== '0' && bVal?.toLowerCase() !== 'false';
    }
    const colorMatch = /<color\b([^>]*)\/?>/i.exec(body);
    const rawRgb = colorMatch ? getXmlAttr(colorMatch[1] ?? '', 'rgb') : undefined;
    const hex = normalizeHex6(rawRgb);
    const textHex =
      hex && hex !== '000000' && hex !== '1A1816' ? hex : undefined;
    fonts.push({ bold: bold || undefined, textHex });
    fontMatch = fontRegex.exec(fontsSection);
  }

  const fills: Array<string | undefined> = [];
  const fillsSection = /<fills\b[^>]*>([\s\S]*?)<\/fills>/i.exec(xml)?.[1] ?? '';
  const fillRegex = new RegExp(
    `<fill\\b${ATTR_PATTERN}(?:\\/>|>([\\s\\S]*?)<\\/fill>)`,
    'gi'
  );
  const patternRegex = new RegExp(
    `<patternFill\\b(${ATTR_PATTERN})(?:\\/>|>([\\s\\S]*?)<\\/patternFill>)`,
    'i'
  );
  let fillMatch: RegExpExecArray | null = fillRegex.exec(fillsSection);
  while (fillMatch !== null) {
    const body = fillMatch[1] ?? '';
    const patternMatch = patternRegex.exec(body);
    let bgHex: string | undefined;
    if (patternMatch) {
      const patternType = getXmlAttr(patternMatch[1] ?? '', 'patternType')?.toLowerCase();
      if (patternType === 'solid') {
        const fgMatch = /<fgColor\b([^>]*)\/?>/i.exec(patternMatch[2] ?? '');
        const rawRgb = fgMatch ? getXmlAttr(fgMatch[1] ?? '', 'rgb') : undefined;
        const hex = normalizeHex6(rawRgb);
        if (hex && hex !== 'FFFFFF') {
          bgHex = hex;
        }
      }
    }
    fills.push(bgHex);
    fillMatch = fillRegex.exec(fillsSection);
  }

  const cellXfsSection = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/i.exec(xml)?.[1] ?? '';
  const styles: TableCellStyle[] = [];
  const xfRegex = new RegExp(
    `<xf\\b(${ATTR_PATTERN})(?:\\/>|>([\\s\\S]*?)<\\/xf>)`,
    'gi'
  );
  let xfMatch: RegExpExecArray | null = xfRegex.exec(cellXfsSection);
  while (xfMatch !== null) {
    const attrs = xfMatch[1] ?? '';
    const body = xfMatch[2] ?? '';
    const fontIdRaw = getXmlAttr(attrs, 'fontId');
    const fillIdRaw = getXmlAttr(attrs, 'fillId');
    const applyFont = getXmlAttr(attrs, 'applyFont');
    const applyFill = getXmlAttr(attrs, 'applyFill');

    const fontId = fontIdRaw !== undefined ? Number.parseInt(fontIdRaw, 10) : -1;
    const fillId = fillIdRaw !== undefined ? Number.parseInt(fillIdRaw, 10) : -1;

    const style: TableCellStyle = {};
    if (applyFill !== '0' && Number.isFinite(fillId) && fillId >= 0 && fillId < fills.length) {
      if (fills[fillId]) {
        style.bgHex = fills[fillId];
      }
    }
    if (applyFont !== '0' && Number.isFinite(fontId) && fontId >= 0 && fontId < fonts.length) {
      if (fonts[fontId].bold) {
        style.bold = true;
      }
      if (fonts[fontId].textHex) {
        style.textHex = fonts[fontId].textHex;
      }
    }

    const alignMatch = /<alignment\b([^>]*)\/?>/i.exec(body);
    if (alignMatch) {
      const horiz = getXmlAttr(alignMatch[1] ?? '', 'horizontal')?.toLowerCase();
      if (horiz === 'left' || horiz === 'center' || horiz === 'right') {
        style.align = horiz;
      }
    }

    styles.push(style);
    xfMatch = xfRegex.exec(cellXfsSection);
  }

  return styles;
}

function parseWorksheetXml(
  xml: string,
  sharedStrings: string[],
  styleTable: TableCellStyle[] = []
): { rows: string[][]; cellStyles?: TableCellStyle[][] } {
  const rows: string[][] = [];
  const cellStyles: TableCellStyle[][] = [];
  let hasAnyStyle = false;
  const rowRegex = /<row\b(?:[^>"'/]|\/(?!>)|"[^"]*"|'[^']*')*(?:\/>|>([\s\S]*?)<\/row>)/gi;
  let rowMatch: RegExpExecArray | null = rowRegex.exec(xml);

  while (rowMatch !== null) {
    const rowBody = rowMatch[1] ?? '';
    const rowCells: string[] = [];
    const rowStyleCells: TableCellStyle[] = [];
    let fallbackCol = 0;

    const cellRegex = /<c(\s(?:[^>"'/]|\/(?!>)|"[^"]*"|'[^']*')*)?(?:\/>|>([\s\S]*?)<\/c>)/gi;
    let cellMatch: RegExpExecArray | null = cellRegex.exec(rowBody);

    while (cellMatch !== null) {
      const attrs = cellMatch[1] ?? '';
      const body = cellMatch[2] ?? '';
      const ref = getXmlAttr(attrs, 'r');
      const cellType = getXmlAttr(attrs, 't') ?? '';
      const styleAttr = getXmlAttr(attrs, 's');

      let colIdx = fallbackCol;
      if (ref) {
        const colLetters = /^([A-Za-z]+)/.exec(ref)?.[1];
        if (colLetters) {
          colIdx = colLetterToIndex(colLetters);
        }
      }
      fallbackCol = colIdx + 1;

      let value = '';
      if (cellType === 'inlineStr') {
        const tRegex = /<t\b(?:[^>"'/]|\/(?!>)|"[^"]*"|'[^']*')*(?:\/>|>([\s\S]*?)<\/t>)/gi;
        let tMatch: RegExpExecArray | null = tRegex.exec(body);
        while (tMatch !== null) {
          if (tMatch[1] !== undefined) {
            value += unescapeXml(tMatch[1]);
          }
          tMatch = tRegex.exec(body);
        }
      } else {
        const vMatch = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/i.exec(body);
        const rawVal = vMatch ? unescapeXml(vMatch[1]) : '';
        if (cellType === 's') {
          const idx = Number.parseInt(rawVal, 10);
          value = Number.isFinite(idx) && idx >= 0 && idx < sharedStrings.length
            ? sharedStrings[idx]
            : '';
        } else if (cellType === 'b') {
          value = rawVal === '1' ? 'TRUE' : 'FALSE';
        } else {
          value = rawVal;
        }
      }

      while (rowCells.length <= colIdx) {
        rowCells.push('');
        rowStyleCells.push({});
      }
      rowCells[colIdx] = value;

      if (styleAttr !== undefined && styleTable.length > 0) {
        const sIdx = Number.parseInt(styleAttr, 10);
        if (Number.isFinite(sIdx) && sIdx >= 0 && sIdx < styleTable.length) {
          const resolved = styleTable[sIdx];
          if (hasCellStyleValue(resolved)) {
            rowStyleCells[colIdx] = { ...resolved };
            hasAnyStyle = true;
          }
        }
      }

      cellMatch = cellRegex.exec(rowBody);
    }

    rows.push(rowCells);
    cellStyles.push(rowStyleCells);
    rowMatch = rowRegex.exec(xml);
  }

  // Trim trailing completely empty rows
  while (
    rows.length > 0 &&
    rows[rows.length - 1].every((cell) => cell.trim() === '')
  ) {
    rows.pop();
    cellStyles.pop();
  }

  return {
    rows,
    cellStyles: hasAnyStyle ? cellStyles : undefined,
  };
}

function isNumericCell(value: string): boolean {
  const clean = value.replace(/^(rp|usd|\$|€)\s*/i, '').trim();
  if (!clean) {
    return false;
  }
  return /^-?[\d.,]+%?$/.test(clean);
}

function sanitizeWorkbookSheetName(raw: string, usedNames: Set<string>): string {
  const cleaned = raw
    .replace(/[\\/*?:[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const base = (cleaned || 'Sheet').slice(0, 31);

  if (!usedNames.has(base.toLowerCase())) {
    usedNames.add(base.toLowerCase());
    return base;
  }

  let counter = 2;
  while (counter < 1000) {
    const suffix = ` (${counter})`;
    const candidate = `${base.slice(0, 31 - suffix.length)}${suffix}`;
    if (!usedNames.has(candidate.toLowerCase())) {
      usedNames.add(candidate.toLowerCase());
      return candidate;
    }
    counter += 1;
  }

  const fallback = `Sheet_${usedNames.size + 1}`.slice(0, 31);
  usedNames.add(fallback.toLowerCase());
  return fallback;
}

interface CellStyleRegistration {
  bgHex?: string;
  textHex?: string;
  bold?: boolean;
  align?: 'left' | 'center' | 'right';
  wrapText?: boolean;
  border?: boolean;
  fontSize?: number;
}

class StyleRegistry {
  private readonly fonts: string[] = [];
  private readonly fontMap = new Map<string, number>();

  private readonly fills: string[] = [];
  private readonly fillMap = new Map<string, number>();

  private readonly xfs: string[] = [];
  private readonly xfMap = new Map<string, number>();

  constructor() {
    // Base fonts: 0 = normal 11pt, 1 = bold 11pt, 2 = heading bold 14pt
    this.registerFont(false, 11, '1A1816');
    this.registerFont(true, 11, '1A1816');
    this.registerFont(true, 14, '1A1816');

    // Excel requires fill 0 = none and fill 1 = gray125
    this.fills.push('<fill><patternFill patternType="none"/></fill>');
    this.fills.push('<fill><patternFill patternType="gray125"/></fill>');
    this.registerFill('F3F5F4');
    this.registerFill('EBF4EE');

    // Base cellXfs: 0 = normal, 1 = heading, 2 = bold paragraph
    this.xfs.push('<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>');
    this.xfMap.set('base:0', 0);
    this.xfs.push('<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>');
    this.xfMap.set('base:1', 1);
    this.xfs.push('<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>');
    this.xfMap.set('base:2', 2);
  }

  private registerFont(bold: boolean, fontSize: number, textHex: string): number {
    const color = normalizeHex6(textHex) ?? '1A1816';
    const key = `${bold ? '1' : '0'}|${fontSize}|${color}`;
    const existing = this.fontMap.get(key);
    if (existing !== undefined) {
      return existing;
    }
    const idx = this.fonts.length;
    const boldTag = bold ? '<b/>' : '';
    this.fonts.push(
      `<font>${boldTag}<sz val="${fontSize}"/><color rgb="FF${color}"/><name val="Calibri"/></font>`
    );
    this.fontMap.set(key, idx);
    return idx;
  }

  private registerFill(bgHex?: string): number {
    const hex = normalizeHex6(bgHex);
    if (!hex || hex === 'FFFFFF') {
      return 0;
    }
    const existing = this.fillMap.get(hex);
    if (existing !== undefined) {
      return existing;
    }
    const idx = this.fills.length;
    this.fills.push(
      `<fill><patternFill patternType="solid"><fgColor rgb="FF${hex}"/><bgColor indexed="64"/></patternFill></fill>`
    );
    this.fillMap.set(hex, idx);
    return idx;
  }

  public registerCellStyle(opts: CellStyleRegistration): number {
    const bold = Boolean(opts.bold);
    const fontSize = opts.fontSize ?? 11;
    const textHex = normalizeHex6(opts.textHex) ?? '1A1816';
    const fontId = this.registerFont(bold, fontSize, textHex);
    const fillId = this.registerFill(opts.bgHex);
    const borderId = opts.border === false ? 0 : 1;
    const align = opts.align ?? 'left';
    const wrapText = opts.wrapText !== false;

    const key = `${fontId}|${fillId}|${borderId}|${align}|${wrapText ? '1' : '0'}`;
    const existing = this.xfMap.get(key);
    if (existing !== undefined) {
      return existing;
    }

    const idx = this.xfs.length;
    const applyFont = fontId !== 0 ? ' applyFont="1"' : '';
    const applyFill = fillId !== 0 ? ' applyFill="1"' : '';
    const applyBorder = borderId !== 0 ? ' applyBorder="1"' : '';
    const wrapAttr = wrapText ? ' wrapText="1"' : '';

    this.xfs.push(
      `<xf numFmtId="0" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"${applyFont}${applyFill}${applyBorder} applyAlignment="1"><alignment horizontal="${align}" vertical="center"${wrapAttr}/></xf>`
    );
    this.xfMap.set(key, idx);
    return idx;
  }

  public buildXml(): string {
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="${this.fonts.length}">
    ${this.fonts.join('\n    ')}
  </fonts>
  <fills count="${this.fills.length}">
    ${this.fills.join('\n    ')}
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFD0D7DE"/></left>
      <right style="thin"><color rgb="FFD0D7DE"/></right>
      <top style="thin"><color rgb="FFD0D7DE"/></top>
      <bottom style="thin"><color rgb="FFD0D7DE"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="${this.xfs.length}">
    ${this.xfs.join('\n    ')}
  </cellXfs>
</styleSheet>`;
  }
}

function longestLineLength(text: string): number {
  if (!text) {
    return 0;
  }
  const lines = text.split(/\r?\n/);
  let maxLen = 0;
  for (const line of lines) {
    if (line.length > maxLen) {
      maxLen = line.length;
    }
  }
  return maxLen;
}

function countLines(text: string): number {
  if (!text) {
    return 1;
  }
  return text.split(/\r?\n/).length;
}

function buildWorksheetXmlFromSheet(
  sheet: ExcelSheetData,
  styles: StyleRegistry
): string {
  const effectiveRows = sheet.rows.length > 0 ? sheet.rows : [['']];
  const colCount = Math.max(1, ...effectiveRows.map((r) => r.length));
  const colMaxChars = new Map<number, number>();

  const colIsNumeric: boolean[] = [];
  for (let c = 0; c < colCount; c += 1) {
    let numCount = 0;
    let nonEmpty = 0;
    for (let r = 1; r < effectiveRows.length; r += 1) {
      const val = (effectiveRows[r][c] ?? '').trim();
      if (val) {
        nonEmpty += 1;
        if (isNumericCell(val)) {
          numCount += 1;
        }
      }
    }
    colIsNumeric.push(nonEmpty > 0 && numCount >= Math.ceil(nonEmpty * 0.6));
  }

  const rowsXml = effectiveRows
    .map((row, rowIdx) => {
      const rowNum = rowIdx + 1;
      const isHeader = rowIdx === 0;
      const firstCell = (row[0] ?? '').trim().toLowerCase();
      const isTotal =
        !isHeader && /^(total|jumlah|grand total|subtotal)\b/i.test(firstCell);

      let maxLines = 1;
      const cellsXml: string[] = [];
      for (let c = 0; c < colCount; c += 1) {
        const text = row[c] ?? '';
        const lines = countLines(text);
        if (lines > maxLines) {
          maxLines = lines;
        }

        const prevWidth = colMaxChars.get(c) ?? 10;
        colMaxChars.set(
          c,
          Math.min(54, Math.max(prevWidth, longestLineLength(text) + 4))
        );

        const cellStyle = sheet.cellStyles?.[rowIdx]?.[c];
        const defaultBg = isHeader ? 'F3F5F4' : isTotal ? 'EBF4EE' : undefined;
        const styleId = styles.registerCellStyle({
          bgHex: cellStyle?.bgHex ?? defaultBg,
          textHex: cellStyle?.textHex,
          bold: cellStyle?.bold ?? (isHeader || isTotal),
          align: cellStyle?.align ?? (colIsNumeric[c] ? 'right' : 'left'),
          wrapText: true,
          border: true,
        });

        const ref = `${colIndexToLetter(c)}${rowNum}`;
        cellsXml.push(
          `<c r="${ref}" t="inlineStr" s="${styleId}"><is><t xml:space="preserve">${escapeXml(
            text
          )}</t></is></c>`
        );
      }

      const rowHeightAttr =
        maxLines > 1 ? ` ht="${15 * maxLines + 6}" customHeight="1"` : '';
      return `<row r="${rowNum}"${rowHeightAttr}>${cellsXml.join('')}</row>`;
    })
    .join('');

  const colsXmlParts: string[] = [];
  for (let c = 0; c < colCount; c += 1) {
    const width = colMaxChars.get(c) ?? 14;
    colsXmlParts.push(
      `<col min="${c + 1}" max="${c + 1}" width="${width}" customWidth="1"/>`
    );
  }

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cols>${colsXmlParts.join('')}</cols>
  <sheetData>${rowsXml}</sheetData>
</worksheet>`;
}

interface SheetCellSpec {
  colIdx: number;
  text: string;
  styleId: number;
}

function buildWorksheetXml(page: StructuredPage, styles: StyleRegistry): string {
  const sheetRows: Array<{
    rowNum: number;
    cells: SheetCellSpec[];
    maxLines: number;
  }> = [];
  const colMaxChars = new Map<number, number>();
  const colProportionalWidth = new Map<number, number>();
  let currentRow = 1;

  const trackWidth = (colIdx: number, text: string) => {
    const prev = colMaxChars.get(colIdx) ?? 10;
    const next = Math.min(54, Math.max(prev, longestLineLength(text) + 4));
    colMaxChars.set(colIdx, next);
  };

  for (const block of page.blocks) {
    if (block.kind === 'heading') {
      sheetRows.push({
        rowNum: currentRow,
        cells: [{ colIdx: 0, text: block.text, styleId: 1 }],
        maxLines: countLines(block.text),
      });
      trackWidth(0, block.text);
      currentRow += 1;
    } else if (block.kind === 'paragraph') {
      sheetRows.push({
        rowNum: currentRow,
        cells: [
          {
            colIdx: 0,
            text: block.text,
            styleId: block.isBold ? 2 : 0,
          },
        ],
        maxLines: countLines(block.text),
      });
      trackWidth(0, block.text);
      currentRow += 1;
    } else if (block.kind === 'table') {
      block.columnWidthsPct.forEach((pct, colIdx) => {
        if (pct > 0) {
          const propWidth = Math.max(8, Math.min(60, Math.round((pct / 100) * 110)));
          const prev = colProportionalWidth.get(colIdx) ?? 0;
          colProportionalWidth.set(colIdx, Math.max(prev, propWidth));
        }
      });

      for (const row of block.rows) {
        const rowCells: SheetCellSpec[] = [];
        let maxLines = 1;

        row.cells.forEach((cellVal, colIdx) => {
          const lines = countLines(cellVal);
          if (lines > maxLines) {
            maxLines = lines;
          }

          const cellStyle = row.cellStyles?.[colIdx];
          const defaultBg = row.isHeader
            ? 'F3F5F4'
            : row.isTotal
            ? 'EBF4EE'
            : undefined;
          const styleId = styles.registerCellStyle({
            bgHex: cellStyle?.bgHex ?? defaultBg,
            textHex: cellStyle?.textHex,
            bold: cellStyle?.bold ?? (row.isHeader || row.isTotal),
            align: cellStyle?.align ?? block.columnAligns[colIdx] ?? 'left',
            wrapText: true,
            border: true,
          });

          rowCells.push({
            colIdx,
            text: cellVal,
            styleId,
          });
          trackWidth(colIdx, cellVal);
        });

        sheetRows.push({
          rowNum: currentRow,
          cells: rowCells,
          maxLines,
        });
        currentRow += 1;
      }
      // Blank separator row after each table
      currentRow += 1;
    } else if (block.kind === 'page-image') {
      const note =
        'Halaman gambar tanpa teks tertanam. Aktifkan mode OCR Otomatis atau Paksa OCR untuk mengekstrak tabel ke Excel.';
      sheetRows.push({
        rowNum: currentRow,
        cells: [{ colIdx: 0, text: note, styleId: 0 }],
        maxLines: 1,
      });
      trackWidth(0, note);
      currentRow += 1;
    }
  }

  if (sheetRows.length === 0) {
    sheetRows.push({
      rowNum: 1,
      cells: [{ colIdx: 0, text: '', styleId: 0 }],
      maxLines: 1,
    });
    colMaxChars.set(0, 14);
  }

  const maxColIdx = Math.max(
    0,
    ...Array.from(colMaxChars.keys()),
    ...Array.from(colProportionalWidth.keys())
  );
  const colsXmlParts: string[] = [];
  for (let c = 0; c <= maxColIdx; c += 1) {
    const propWidth = colProportionalWidth.get(c);
    const charWidth = colMaxChars.get(c) ?? 14;
    const width = propWidth !== undefined ? Math.max(propWidth, Math.min(54, charWidth)) : charWidth;
    colsXmlParts.push(
      `<col min="${c + 1}" max="${c + 1}" width="${width}" customWidth="1"/>`
    );
  }

  const rowsXml = sheetRows
    .map((row) => {
      const cellsXml = row.cells
        .map((cell) => {
          const ref = `${colIndexToLetter(cell.colIdx)}${row.rowNum}`;
          return `<c r="${ref}" t="inlineStr" s="${cell.styleId}"><is><t xml:space="preserve">${escapeXml(
            cell.text
          )}</t></is></c>`;
        })
        .join('');
      const rowHeightAttr =
        row.maxLines > 1
          ? ` ht="${15 * row.maxLines + 6}" customHeight="1"`
          : '';
      return `<row r="${row.rowNum}"${rowHeightAttr}>${cellsXml}</row>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cols>${colsXmlParts.join('')}</cols>
  <sheetData>${rowsXml}</sheetData>
</worksheet>`;
}

export class XlsxEngineAdapter implements IXlsxEngine {
  public async generateXlsx(
    _title: string,
    pages: StructuredPage[]
  ): Promise<Uint8Array> {
    const effectivePages: StructuredPage[] =
      pages.length > 0 ? pages : [{ pageNumber: 1, blocks: [] }];

    const zip = new JSZip();
    const styles = new StyleRegistry();

    const sheetOverrides = effectivePages
      .map(
        (_, idx) =>
          `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
      )
      .join('');

    const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheetOverrides}
</Types>`;

    const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

    const sheetsXml = effectivePages
      .map(
        (page, idx) =>
          `<sheet name="Halaman ${page.pageNumber || idx + 1}" sheetId="${
            idx + 1
          }" r:id="rId${idx + 1}"/>`
      )
      .join('');

    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${sheetsXml}</sheets>
</workbook>`;

    const workbookRelsEntries = effectivePages
      .map(
        (_, idx) =>
          `<Relationship Id="rId${
            idx + 1
          }" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${
            idx + 1
          }.xml"/>`
      )
      .join('');

    const stylesRelId = effectivePages.length + 1;
    const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${workbookRelsEntries}
  <Relationship Id="rId${stylesRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

    const worksheetXmls = effectivePages.map((page) =>
      buildWorksheetXml(page, styles)
    );

    zip.file('[Content_Types].xml', contentTypesXml);
    zip.file('_rels/.rels', rootRelsXml);
    zip.file('xl/workbook.xml', workbookXml);
    zip.file('xl/_rels/workbook.xml.rels', workbookRelsXml);
    zip.file('xl/styles.xml', styles.buildXml());

    worksheetXmls.forEach((wsXml, idx) => {
      zip.file(`xl/worksheets/sheet${idx + 1}.xml`, wsXml);
    });

    return zip.generateAsync({
      type: 'uint8array',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    });
  }

  public async readXlsx(bytes: Uint8Array): Promise<ExcelWorkbookData> {
    let zip: JSZip;
    try {
      zip = await JSZip.loadAsync(bytes);
    } catch {
      throw new InvalidFileError('Berkas bukan arsip Excel (.xlsx) yang valid.');
    }

    const sharedStringsFile = zip.file('xl/sharedStrings.xml');
    const sharedStrings = sharedStringsFile
      ? parseSharedStrings(await sharedStringsFile.async('string'))
      : [];

    const stylesFile = zip.file('xl/styles.xml');
    const styleTable = stylesFile
      ? parseStylesXml(await stylesFile.async('string'))
      : [];

    const relsMap = new Map<string, string>();
    const workbookRelsFile = zip.file('xl/_rels/workbook.xml.rels');
    if (workbookRelsFile) {
      const relsXml = await workbookRelsFile.async('string');
      const relRegex = /<Relationship\s+([^>]*?)\/?>/gi;
      let relMatch: RegExpExecArray | null = relRegex.exec(relsXml);
      while (relMatch !== null) {
        const id = getXmlAttr(relMatch[1], 'Id');
        const target = getXmlAttr(relMatch[1], 'Target');
        if (id && target) {
          relsMap.set(id, normalizeZipPath('xl/', target));
        }
        relMatch = relRegex.exec(relsXml);
      }
    }

    const sheets: ExcelSheetData[] = [];
    const workbookFile = zip.file('xl/workbook.xml');

    if (workbookFile) {
      const wbXml = await workbookFile.async('string');
      const sheetRegex = /<sheet\s+([^>]*?)\/?>/gi;
      let sheetMatch: RegExpExecArray | null = sheetRegex.exec(wbXml);
      let sheetCounter = 1;

      while (sheetMatch !== null) {
        const attrs = sheetMatch[1];
        const name = getXmlAttr(attrs, 'name') || `Sheet ${sheetCounter}`;
        const relId = getXmlAttr(attrs, 'r:id') ?? getXmlAttr(attrs, 'id');
        const targetPath =
          (relId ? relsMap.get(relId) : undefined) ??
          `xl/worksheets/sheet${sheetCounter}.xml`;

        const wsFile = zip.file(targetPath);
        if (wsFile) {
          const wsXml = await wsFile.async('string');
          const parsed = parseWorksheetXml(wsXml, sharedStrings, styleTable);
          sheets.push(
            parsed.cellStyles
              ? { name, rows: parsed.rows, cellStyles: parsed.cellStyles }
              : { name, rows: parsed.rows }
          );
        }
        sheetCounter += 1;
        sheetMatch = sheetRegex.exec(wbXml);
      }
    }

    if (sheets.length === 0) {
      const extractSheetNum = (p: string): number => {
        const m = /sheet(\d+)\.xml$/i.exec(p);
        return m ? Number.parseInt(m[1], 10) : 0;
      };
      const wsPaths = Object.keys(zip.files)
        .filter((p) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(p))
        .sort((a, b) => extractSheetNum(a) - extractSheetNum(b));
      for (let i = 0; i < wsPaths.length; i += 1) {
        const wsFile = zip.file(wsPaths[i]);
        if (wsFile) {
          const wsXml = await wsFile.async('string');
          const parsed = parseWorksheetXml(wsXml, sharedStrings, styleTable);
          sheets.push(
            parsed.cellStyles
              ? { name: `Sheet ${i + 1}`, rows: parsed.rows, cellStyles: parsed.cellStyles }
              : { name: `Sheet ${i + 1}`, rows: parsed.rows }
          );
        }
      }
    }

    if (sheets.length === 0) {
      throw new InvalidFileError('Tidak ditemukan worksheet di dalam berkas Excel (.xlsx).');
    }

    return { sheets };
  }

  public async generateXlsxFromSheets(
    sheets: ExcelSheetData[]
  ): Promise<Uint8Array> {
    const effectiveSheets: ExcelSheetData[] =
      sheets.length > 0 ? sheets : [{ name: 'Sheet 1', rows: [['']] }];

    const usedNames = new Set<string>();
    const sanitizedSheets: ExcelSheetData[] = effectiveSheets.map((sheet) => ({
      name: sanitizeWorkbookSheetName(sheet.name, usedNames),
      rows: sheet.rows,
      cellStyles: sheet.cellStyles,
    }));

    const zip = new JSZip();
    const styles = new StyleRegistry();

    const sheetOverrides = sanitizedSheets
      .map(
        (_, idx) =>
          `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
      )
      .join('');

    const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheetOverrides}
</Types>`;

    const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

    const sheetsXml = sanitizedSheets
      .map(
        (sheet, idx) =>
          `<sheet name="${escapeXml(sheet.name)}" sheetId="${
            idx + 1
          }" r:id="rId${idx + 1}"/>`
      )
      .join('');

    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${sheetsXml}</sheets>
</workbook>`;

    const workbookRelsEntries = sanitizedSheets
      .map(
        (_, idx) =>
          `<Relationship Id="rId${
            idx + 1
          }" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${
            idx + 1
          }.xml"/>`
      )
      .join('');

    const stylesRelId = sanitizedSheets.length + 1;
    const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${workbookRelsEntries}
  <Relationship Id="rId${stylesRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

    const worksheetXmls = sanitizedSheets.map((sheet) =>
      buildWorksheetXmlFromSheet(sheet, styles)
    );

    zip.file('[Content_Types].xml', contentTypesXml);
    zip.file('_rels/.rels', rootRelsXml);
    zip.file('xl/workbook.xml', workbookXml);
    zip.file('xl/_rels/workbook.xml.rels', workbookRelsXml);
    zip.file('xl/styles.xml', styles.buildXml());

    worksheetXmls.forEach((wsXml, idx) => {
      zip.file(`xl/worksheets/sheet${idx + 1}.xml`, wsXml);
    });

    return zip.generateAsync({
      type: 'uint8array',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    });
  }
}
