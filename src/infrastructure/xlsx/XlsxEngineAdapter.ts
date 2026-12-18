import JSZip from 'jszip';
import type { StructuredPage } from '@/domain/entities/Document';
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

function parseWorksheetXml(xml: string, sharedStrings: string[]): string[][] {
  const rows: string[][] = [];
  const rowRegex = /<row\b(?:[^>"'/]|\/(?!>)|"[^"]*"|'[^']*')*(?:\/>|>([\s\S]*?)<\/row>)/gi;
  let rowMatch: RegExpExecArray | null = rowRegex.exec(xml);

  while (rowMatch !== null) {
    const rowBody = rowMatch[1] ?? '';
    const rowCells: string[] = [];
    let fallbackCol = 0;

    const cellRegex = /<c(\s(?:[^>"'/]|\/(?!>)|"[^"]*"|'[^']*')*)?(?:\/>|>([\s\S]*?)<\/c>)/gi;
    let cellMatch: RegExpExecArray | null = cellRegex.exec(rowBody);

    while (cellMatch !== null) {
      const attrs = cellMatch[1] ?? '';
      const body = cellMatch[2] ?? '';
      const ref = getXmlAttr(attrs, 'r');
      const cellType = getXmlAttr(attrs, 't') ?? '';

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
      }
      rowCells[colIdx] = value;

      cellMatch = cellRegex.exec(rowBody);
    }

    rows.push(rowCells);
    rowMatch = rowRegex.exec(xml);
  }

  // Trim trailing completely empty rows
  while (
    rows.length > 0 &&
    rows[rows.length - 1].every((cell) => cell.trim() === '')
  ) {
    rows.pop();
  }

  return rows;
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

function buildWorksheetXmlFromRows(rows: string[][]): string {
  const effectiveRows = rows.length > 0 ? rows : [['']];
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

      const cellsXml: string[] = [];
      for (let c = 0; c < colCount; c += 1) {
        const text = row[c] ?? '';
        const prevWidth = colMaxChars.get(c) ?? 10;
        colMaxChars.set(c, Math.min(54, Math.max(prevWidth, text.length + 4)));

        const isRight = colIsNumeric[c];
        let styleId = isRight ? 4 : 3;
        if (isHeader) {
          styleId = isRight ? 6 : 5;
        } else if (isTotal) {
          styleId = isRight ? 8 : 7;
        }

        const ref = `${colIndexToLetter(c)}${rowNum}`;
        cellsXml.push(
          `<c r="${ref}" t="inlineStr" s="${styleId}"><is><t xml:space="preserve">${escapeXml(
            text
          )}</t></is></c>`
        );
      }
      return `<row r="${rowNum}">${cellsXml.join('')}</row>`;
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

function buildStylesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="3">
    <font>
      <sz val="11"/>
      <color rgb="FF1A1816"/>
      <name val="Calibri"/>
    </font>
    <font>
      <b/>
      <sz val="11"/>
      <color rgb="FF1A1816"/>
      <name val="Calibri"/>
    </font>
    <font>
      <b/>
      <sz val="14"/>
      <color rgb="FF1A1816"/>
      <name val="Calibri"/>
    </font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill>
      <patternFill patternType="solid">
        <fgColor rgb="FFF3F5F4"/>
        <bgColor indexed="64"/>
      </patternFill>
    </fill>
    <fill>
      <patternFill patternType="solid">
        <fgColor rgb="FFEBF4EE"/>
        <bgColor indexed="64"/>
      </patternFill>
    </fill>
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
  <cellXfs count="9">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1">
      <alignment horizontal="left" vertical="center" wrapText="1"/>
    </xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1">
      <alignment horizontal="right" vertical="center" wrapText="1"/>
    </xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="left" vertical="center" wrapText="1"/>
    </xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="right" vertical="center" wrapText="1"/>
    </xf>
    <xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="left" vertical="center" wrapText="1"/>
    </xf>
    <xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="right" vertical="center" wrapText="1"/>
    </xf>
  </cellXfs>
</styleSheet>`;
}

interface SheetCellSpec {
  colIdx: number;
  text: string;
  styleId: number;
}

function buildWorksheetXml(page: StructuredPage): string {
  const sheetRows: Array<{ rowNum: number; cells: SheetCellSpec[] }> = [];
  const colMaxChars = new Map<number, number>();
  let currentRow = 1;

  const trackWidth = (colIdx: number, text: string) => {
    const prev = colMaxChars.get(colIdx) ?? 10;
    const next = Math.min(54, Math.max(prev, text.length + 4));
    colMaxChars.set(colIdx, next);
  };

  for (const block of page.blocks) {
    if (block.kind === 'heading') {
      sheetRows.push({
        rowNum: currentRow,
        cells: [{ colIdx: 0, text: block.text, styleId: 1 }],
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
      });
      trackWidth(0, block.text);
      currentRow += 1;
    } else if (block.kind === 'table') {
      for (const row of block.rows) {
        const rowCells: SheetCellSpec[] = [];
        row.cells.forEach((cellVal, colIdx) => {
          const isRight = block.columnAligns[colIdx] === 'right';
          let styleId = isRight ? 4 : 3;
          if (row.isHeader) {
            styleId = isRight ? 6 : 5;
          } else if (row.isTotal) {
            styleId = isRight ? 8 : 7;
          }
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
      });
      trackWidth(0, note);
      currentRow += 1;
    }
  }

  if (sheetRows.length === 0) {
    sheetRows.push({
      rowNum: 1,
      cells: [{ colIdx: 0, text: '', styleId: 0 }],
    });
    colMaxChars.set(0, 14);
  }

  const maxColIdx = Math.max(0, ...Array.from(colMaxChars.keys()));
  const colsXmlParts: string[] = [];
  for (let c = 0; c <= maxColIdx; c += 1) {
    const width = colMaxChars.get(c) ?? 14;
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
      return `<row r="${row.rowNum}">${cellsXml}</row>`;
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

    zip.file('[Content_Types].xml', contentTypesXml);
    zip.file('_rels/.rels', rootRelsXml);
    zip.file('xl/workbook.xml', workbookXml);
    zip.file('xl/_rels/workbook.xml.rels', workbookRelsXml);
    zip.file('xl/styles.xml', buildStylesXml());

    effectivePages.forEach((page, idx) => {
      zip.file(`xl/worksheets/sheet${idx + 1}.xml`, buildWorksheetXml(page));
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
          sheets.push({
            name,
            rows: parseWorksheetXml(wsXml, sharedStrings),
          });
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
          sheets.push({
            name: `Sheet ${i + 1}`,
            rows: parseWorksheetXml(wsXml, sharedStrings),
          });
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
    const sanitizedSheets = effectiveSheets.map((sheet) => ({
      name: sanitizeWorkbookSheetName(sheet.name, usedNames),
      rows: sheet.rows,
    }));

    const zip = new JSZip();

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

    zip.file('[Content_Types].xml', contentTypesXml);
    zip.file('_rels/.rels', rootRelsXml);
    zip.file('xl/workbook.xml', workbookXml);
    zip.file('xl/_rels/workbook.xml.rels', workbookRelsXml);
    zip.file('xl/styles.xml', buildStylesXml());

    sanitizedSheets.forEach((sheet, idx) => {
      zip.file(
        `xl/worksheets/sheet${idx + 1}.xml`,
        buildWorksheetXmlFromRows(sheet.rows)
      );
    });

    return zip.generateAsync({
      type: 'uint8array',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    });
  }
}
