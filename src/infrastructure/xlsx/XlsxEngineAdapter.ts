import JSZip from 'jszip';
import type { StructuredPage } from '@/domain/entities/Document';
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
}
