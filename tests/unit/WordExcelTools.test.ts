import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import {
  parseCsv,
  parseJsonToTable,
  serializeCsv,
  serializeTableToJson,
} from '@/application/services/CsvJsonParser';
import { ExcelToolsUseCase } from '@/application/use-cases/ExcelToolsUseCase';
import { WordToolsUseCase } from '@/application/use-cases/WordToolsUseCase';
import type { DocumentInput } from '@/domain/entities/Document';
import { InvalidFileError } from '@/domain/errors/DomainError';
import { DocxEngineAdapter } from '@/infrastructure/docx/DocxEngineAdapter';
import { PdfEngineAdapter } from '@/infrastructure/pdf/PdfEngineAdapter';
import { XlsxEngineAdapter } from '@/infrastructure/xlsx/XlsxEngineAdapter';

function makeDocInput(
  name: string,
  mimeType: string,
  bytes: Uint8Array
): DocumentInput {
  return {
    id: `doc-${name}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    mimeType,
    bytes,
    sizeBytes: bytes.byteLength,
  };
}

describe('CsvJsonParser', () => {
  it('parses CSV with quoted commas, escaped quotes, and CRLF', () => {
    const csv =
      'Nama,Kota,Catatan\r\n"Budi, Santoso","Jakarta Selatan","Kata ""Loki"" bagus"\r\nSiti,Bandung,Aman\r\n';
    const rows = parseCsv(csv);

    expect(rows).toEqual([
      ['Nama', 'Kota', 'Catatan'],
      ['Budi, Santoso', 'Jakarta Selatan', 'Kata "Loki" bagus'],
      ['Siti', 'Bandung', 'Aman'],
    ]);
  });

  it('auto-detects semicolon delimiter and serializes with UTF-8 BOM', () => {
    const semiCsv = '\uFEFFKode;Produk;Harga\nSKU-1;Kertas Folio;55000\nSKU-2;Tinta;185000';
    const parsed = parseCsv(semiCsv);
    expect(parsed).toEqual([
      ['Kode', 'Produk', 'Harga'],
      ['SKU-1', 'Kertas Folio', '55000'],
      ['SKU-2', 'Tinta', '185000'],
    ]);

    const serialized = serializeCsv(
      [
        ['Nama', 'Keterangan'],
        ['Kertas;Folio', 'Pakai "Kutip"'],
      ],
      ';'
    );
    expect(serialized.startsWith('\uFEFF')).toBe(true);
    expect(serialized).toContain('"Kertas;Folio";"Pakai ""Kutip"""');
  });

  it('parses JSON arrays of objects and 2D arrays, and rejects invalid JSON', () => {
    const jsonObj = JSON.stringify([
      { Produk: 'Kertas', Stok: 120 },
      { Produk: 'Tinta', Stok: 45, Lokasi: 'Rak B' },
    ]);
    expect(parseJsonToTable(jsonObj)).toEqual([
      ['Produk', 'Stok', 'Lokasi'],
      ['Kertas', '120', ''],
      ['Tinta', '45', 'Rak B'],
    ]);

    const json2d = JSON.stringify([
      ['A', 'B'],
      [1, 2],
    ]);
    expect(parseJsonToTable(json2d)).toEqual([
      ['A', 'B'],
      ['1', '2'],
    ]);

    expect(() => parseJsonToTable('{ bukan json')).toThrow(InvalidFileError);
    expect(() => parseJsonToTable('[]')).toThrow(InvalidFileError);
  });

  it('serializes table to JSON deduplicating blank and repeated headers', () => {
    const json = serializeTableToJson([
      ['Nama', '', 'Nama'],
      ['A', 'B', 'C'],
    ]);
    const parsed = JSON.parse(json) as Array<Record<string, string>>;
    expect(parsed).toEqual([{ Nama: 'A', kolom_2: 'B', Nama_2: 'C' }]);
  });

  it('preserves mid-field quotes such as 15" Monitor without entering quote mode', () => {
    const csv = 'Produk,Harga\n15" Monitor,2500000\nKeyboard,350000';
    expect(parseCsv(csv)).toEqual([
      ['Produk', 'Harga'],
      ['15" Monitor', '2500000'],
      ['Keyboard', '350000'],
    ]);
  });
});

describe('WordToolsUseCase + DocxEngineAdapter', () => {
  const docxEngine = new DocxEngineAdapter();
  const wordUseCase = new WordToolsUseCase(docxEngine);

  it('createSampleDocx generates a valid real .docx readable by mammoth', async () => {
    const sample = await wordUseCase.createSampleDocx();
    expect(sample.name).toMatch(/\.docx$/i);
    expect(sample.bytes.byteLength).toBeGreaterThan(1000);

    const extracted = await docxEngine.extractTextFromDocx(sample.bytes);
    expect(extracted).toContain('Laporan Ringkas Operasional Kuartal I');
    expect(extracted).toContain('Redaksi & Tata Letak');
  });

  it('markdownToWord creates styled .docx with real <w:tbl> table XML', async () => {
    const markdown = [
      '# Proposal Cetak Buku',
      '',
      'Paragraf pembuka dengan **teks tebal** dan *miring*.',
      '',
      '## Rincian Biaya',
      '- Kertas HVS 80gsm',
      '- Jilid Lem Panas',
      '',
      '| Item | Qty | Subtotal |',
      '| --- | --- | --- |',
      '| Kertas HVS | 500 | 1.500.000 |',
      '| Total | 500 | 1.500.000 |',
    ].join('\n');

    const artifact = await wordUseCase.markdownToWord('Proposal-Cetak', markdown);
    expect(artifact.fileName).toBe('Proposal-Cetak.docx');
    expect(artifact.bytes.byteLength).toBeGreaterThan(1000);

    const zip = await JSZip.loadAsync(artifact.bytes);
    const docXml = await zip.file('word/document.xml')?.async('string');
    expect(docXml).toBeDefined();
    expect(docXml).toContain('<w:tbl>');
    expect(docXml).toContain('Kertas HVS');
    expect(docXml).toContain('Proposal Cetak Buku');
  });

  it('wordToTextOrHtml exports txt, md, and standalone html with accurate counts', async () => {
    const sample = await wordUseCase.createSampleDocx();

    const txtRes = await wordUseCase.wordToTextOrHtml(sample, 'txt');
    expect(txtRes.artifact.fileName).toMatch(/\.txt$/);
    expect(txtRes.previewText).toContain('Laporan Ringkas Operasional Kuartal I');
    expect(txtRes.wordCount).toBeGreaterThan(20);
    expect(txtRes.charCount).toBeGreaterThan(100);

    const htmlRes = await wordUseCase.wordToTextOrHtml(sample, 'html');
    expect(htmlRes.artifact.fileName).toMatch(/\.html$/);
    expect(htmlRes.previewText).toContain('<!DOCTYPE html>');
    expect(htmlRes.previewText).toContain('<table>');

    const mdRes = await wordUseCase.wordToTextOrHtml(sample, 'md');
    expect(mdRes.artifact.fileName).toMatch(/\.md$/);
    expect(mdRes.previewText).toContain('# Laporan Ringkas Operasional Kuartal I');
    expect(mdRes.previewText).toContain('| Divisi |');
  });

  it('mergeDocx merges two .docx files into one valid .docx with optional page break', async () => {
    const doc1 = await wordUseCase.markdownToWord(
      'Bab-1',
      '# Bab Satu\n\nIsi dokumen pertama untuk penggabungan.'
    );
    const doc2 = await wordUseCase.markdownToWord(
      'Bab-2',
      '# Bab Dua\n\nIsi dokumen kedua setelah jeda halaman.'
    );

    const input1 = makeDocInput(doc1.fileName, doc1.mimeType, doc1.bytes);
    const input2 = makeDocInput(doc2.fileName, doc2.mimeType, doc2.bytes);

    await expect(wordUseCase.mergeDocx([input1], 'Gagal.docx', true)).rejects.toThrow(
      InvalidFileError
    );

    const merged = await wordUseCase.mergeDocx(
      [input1, input2],
      'Gabungan-Bab',
      true
    );
    expect(merged.fileName).toBe('Gabungan-Bab.docx');
    expect(merged.pageCount).toBe(2);

    const mergedText = await docxEngine.extractTextFromDocx(merged.bytes);
    expect(mergedText).toContain('Bab Satu');
    expect(mergedText).toContain('Isi dokumen pertama');
    expect(mergedText).toContain('Bab Dua');
    expect(mergedText).toContain('Isi dokumen kedua');

    const zip = await JSZip.loadAsync(merged.bytes);
    const xml = await zip.file('word/document.xml')?.async('string');
    expect(xml).toContain('w:br');
  });

  it('preserves literal <tag> and &lt;div&gt; entities when exporting Word to Markdown', async () => {
    const doc = await wordUseCase.markdownToWord(
      'Entity-Check',
      '# Uji Entitas\n\nContoh tag literal <div> dan entitas &lt;div&gt; tetap utuh.'
    );
    const input = makeDocInput(doc.fileName, doc.mimeType, doc.bytes);
    const mdRes = await wordUseCase.wordToTextOrHtml(input, 'md');

    expect(mdRes.previewText).toContain('<div>');
    expect(mdRes.previewText).toContain('&lt;div&gt;');
  });

  it('respects escaped \\| pipes in Markdown table rows when generating DOCX', async () => {
    const md = [
      '| Rumus | Keterangan |',
      '| --- | --- |',
      '| A \\| B | Pipa literal |',
    ].join('\n');

    const artifact = await wordUseCase.markdownToWord('Pipa-Tabel', md);
    const extracted = await docxEngine.extractTextFromDocx(artifact.bytes);
    expect(extracted).toContain('A | B');
    expect(extracted).toContain('Pipa literal');
  });
});

describe('ExcelToolsUseCase + XlsxEngineAdapter + PdfEngineAdapter', () => {
  const xlsxEngine = new XlsxEngineAdapter();
  const pdfEngine = new PdfEngineAdapter();
  const excelUseCase = new ExcelToolsUseCase(xlsxEngine, pdfEngine);

  it('createSampleXlsx and inspectXlsx round-trip multi-sheet workbooks accurately', async () => {
    const sample = await excelUseCase.createSampleXlsx();
    expect(sample.name).toMatch(/\.xlsx$/i);

    const workbook = await excelUseCase.inspectXlsx(sample);
    expect(workbook.sheets).toHaveLength(2);
    expect(workbook.sheets[0].name).toBe('Laporan Penjualan');
    expect(workbook.sheets[0].rows[0]).toEqual([
      'Kode',
      'Produk',
      'Kategori',
      'Unit Terjual',
      'Harga Satuan',
      'Total (Rp)',
    ]);
    expect(workbook.sheets[1].name).toBe('Inventaris Gudang');
    expect(workbook.sheets[1].rows.length).toBe(5);
  });

  it('readXlsx decodes sharedStrings, booleans, numbers, and multi-letter columns (AA1)', async () => {
    const zip = new JSZip();
    zip.file(
      'xl/sharedStrings.xml',
      `<?xml version="1.0" encoding="UTF-8"?>
      <sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <si><t>Header A</t></si>
        <si><t>Kolom AA</t></si>
      </sst>`
    );
    zip.file(
      'xl/workbook.xml',
      `<?xml version="1.0" encoding="UTF-8"?>
      <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <sheets><sheet name="Uji Shared" sheetId="1" r:id="rId1"/></sheets>
      </workbook>`
    );
    zip.file(
      'xl/_rels/workbook.xml.rels',
      `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
      </Relationships>`
    );
    zip.file(
      'xl/worksheets/sheet1.xml',
      `<?xml version="1.0" encoding="UTF-8"?>
      <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <sheetData>
          <row r="1">
            <c r="A1" t="s"><v>0</v></c>
            <c r="B1"><v>42</v></c>
            <c r="C1" t="b"><v>1</v></c>
            <c r="AA1" t="s"><v>1</v></c>
          </row>
        </sheetData>
      </worksheet>`
    );

    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const wb = await xlsxEngine.readXlsx(bytes);
    expect(wb.sheets).toHaveLength(1);
    expect(wb.sheets[0].name).toBe('Uji Shared');
    expect(wb.sheets[0].rows[0][0]).toBe('Header A');
    expect(wb.sheets[0].rows[0][1]).toBe('42');
    expect(wb.sheets[0].rows[0][2]).toBe('TRUE');
    expect(wb.sheets[0].rows[0][26]).toBe('Kolom AA');
  });

  it('readXlsx handles self-closing <t/> and <row/> tags without corrupting adjacent strings', async () => {
    const zip = new JSZip();
    zip.file(
      'xl/sharedStrings.xml',
      `<?xml version="1.0" encoding="UTF-8"?>
      <sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <si><t/></si>
        <si><t>Sesudah Kosong</t><rPh sb="0" eb="1"><t>FURIGANA</t></rPh></si>
      </sst>`
    );
    zip.file(
      'xl/workbook.xml',
      `<?xml version="1.0" encoding="UTF-8"?>
      <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <sheets><sheet name="SelfClose" sheetId="1" r:id="rId1"/></sheets>
      </workbook>`
    );
    zip.file(
      'xl/_rels/workbook.xml.rels',
      `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="./worksheets/sheet1.xml"/>
      </Relationships>`
    );
    zip.file(
      'xl/worksheets/sheet1.xml',
      `<?xml version="1.0" encoding="UTF-8"?>
      <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <sheetData>
          <row r="1"/>
          <row r="2">
            <c r="A2" t="s"><v>0</v></c>
            <c r="B2" t="s"><v>1</v></c>
            <c r="C2" t="inlineStr"><is><t/></is></c>
            <c r="D2" t="inlineStr"><is><t>Inline OK</t></is></c>
          </row>
        </sheetData>
      </worksheet>`
    );

    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const wb = await xlsxEngine.readXlsx(bytes);
    expect(wb.sheets).toHaveLength(1);
    expect(wb.sheets[0].rows[0]).toEqual([]);
    expect(wb.sheets[0].rows[1]).toEqual(['', 'Sesudah Kosong', '', 'Inline OK']);
  });

  it('excelToCsvOrJson exports CSV (with BOM and delimiter) and JSON', async () => {
    const sample = await excelUseCase.createSampleXlsx();

    const csvRes = await excelUseCase.excelToCsvOrJson(sample, 0, 'csv', ';');
    expect(csvRes.artifact.fileName).toMatch(/\.csv$/);
    expect(csvRes.previewText.startsWith('\uFEFF')).toBe(true);
    expect(csvRes.previewText).toContain('Kode;Produk;Kategori');
    expect(csvRes.rowCount).toBe(6);

    const jsonRes = await excelUseCase.excelToCsvOrJson(sample, 1, 'json', ',');
    expect(jsonRes.artifact.fileName).toMatch(/\.json$/);
    const parsed = JSON.parse(jsonRes.previewText) as Array<Record<string, string>>;
    expect(parsed).toHaveLength(4);
    expect(parsed[0].SKU).toBe('SKU-001');
  });

  it('csvOrJsonToExcel converts both .csv and .json into readable .xlsx', async () => {
    const csvBytes = new TextEncoder().encode('Kota,Populasi\nJakarta,10560000\nBandung,2440000');
    const csvInput = makeDocInput('kota.csv', 'text/csv', csvBytes);
    const fromCsv = await excelUseCase.csvOrJsonToExcel(csvInput, 'Daftar Kota');
    expect(fromCsv.artifact.fileName).toBe('kota.xlsx');
    expect(fromCsv.rowCount).toBe(3);
    expect(fromCsv.colCount).toBe(2);

    const readCsvWb = await xlsxEngine.readXlsx(fromCsv.artifact.bytes);
    expect(readCsvWb.sheets[0].name).toBe('Daftar Kota');
    expect(readCsvWb.sheets[0].rows[1]).toEqual(['Jakarta', '10560000']);

    const jsonBytes = new TextEncoder().encode(
      JSON.stringify([
        { Nama: 'Kertas', Harga: 55000 },
        { Nama: 'Tinta', Harga: 185000 },
      ])
    );
    const jsonInput = makeDocInput('produk.json', 'application/json', jsonBytes);
    const fromJson = await excelUseCase.csvOrJsonToExcel(jsonInput);
    expect(fromJson.artifact.fileName).toBe('produk.xlsx');
    expect(fromJson.rowCount).toBe(3);
    expect(fromJson.colCount).toBe(2);

    const readJsonWb = await xlsxEngine.readXlsx(fromJson.artifact.bytes);
    expect(readJsonWb.sheets[0].rows[2]).toEqual(['Tinta', '185000']);
  });

  it('excelToPdf renders multi-sheet workbook into valid PDF with expected page count', async () => {
    const sample = await excelUseCase.createSampleXlsx();
    const pdfArtifact = await excelUseCase.excelToPdf(sample, {
      pageSize: 'a4',
      orientation: 'landscape',
    });

    expect(pdfArtifact.fileName).toMatch(/\.pdf$/);
    expect(pdfArtifact.mimeType).toBe('application/pdf');
    expect(pdfArtifact.pageCount).toBeGreaterThanOrEqual(2);

    const loaded = await PDFDocument.load(pdfArtifact.bytes);
    expect(loaded.getPageCount()).toBe(pdfArtifact.pageCount);
  });

  it('mergeExcel supports separate-sheets (unique names <= 31 chars) and single-sheet (deduplicated header)', async () => {
    const wb1Bytes = await xlsxEngine.generateXlsxFromSheets([
      {
        name: 'Rekap Penjualan Bulan Januari 2026',
        rows: [
          ['Kode', 'Nama', 'Nilai'],
          ['A1', 'Kertas', '100'],
        ],
      },
    ]);
    const wb2Bytes = await xlsxEngine.generateXlsxFromSheets([
      {
        name: 'Rekap Penjualan Bulan Januari 2026',
        rows: [
          ['Kode', 'Nama', 'Nilai'],
          ['A2', 'Tinta', '200'],
        ],
      },
    ]);

    const file1 = makeDocInput(
      'jan.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      wb1Bytes
    );
    const file2 = makeDocInput(
      'feb.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      wb2Bytes
    );

    const sepArtifact = await excelUseCase.mergeExcel(
      [file1, file2],
      'separate-sheets',
      'Gabung-Sheet'
    );
    expect(sepArtifact.fileName).toBe('Gabung-Sheet.xlsx');
    const sepWb = await xlsxEngine.readXlsx(sepArtifact.bytes);
    expect(sepWb.sheets).toHaveLength(2);
    expect(sepWb.sheets[0].name.length).toBeLessThanOrEqual(31);
    expect(sepWb.sheets[1].name.length).toBeLessThanOrEqual(31);
    expect(sepWb.sheets[0].name).not.toBe(sepWb.sheets[1].name);

    const singleArtifact = await excelUseCase.mergeExcel(
      [file1, file2],
      'single-sheet',
      'Gabung-Satu'
    );
    const singleWb = await xlsxEngine.readXlsx(singleArtifact.bytes);
    expect(singleWb.sheets).toHaveLength(1);
    // Header + row A1 + row A2 (duplicate header skipped!)
    expect(singleWb.sheets[0].rows).toEqual([
      ['Kode', 'Nama', 'Nilai'],
      ['A1', 'Kertas', '100'],
      ['A2', 'Tinta', '200'],
    ]);
  });
});
