import JSZip from 'jszip';
import { describe, expect, it, vi } from 'vitest';
import { analyzePageLayout } from '@/application/services/LayoutAnalyzer';
import { ConvertDocumentUseCase } from '@/application/use-cases/ConvertDocumentUseCase';
import { ExcelToolsUseCase } from '@/application/use-cases/ExcelToolsUseCase';
import type {
  DocumentInput,
  PageLayoutData,
  PositionedTextItem,
  StructuredPage,
} from '@/domain/entities/Document';
import type { IOcrEngine, IPdfEngine } from '@/domain/ports/Engines';
import { JsZipAdapter } from '@/infrastructure/archive/JsZipAdapter';
import { DocxEngineAdapter } from '@/infrastructure/docx/DocxEngineAdapter';
import { PdfEngineAdapter } from '@/infrastructure/pdf/PdfEngineAdapter';
import { XlsxEngineAdapter } from '@/infrastructure/xlsx/XlsxEngineAdapter';

const VALID_PNG_BYTES = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde, 0x00, 0x00, 0x00,
  0x0c, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
  0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d, 0xb0, 0x00, 0x00, 0x00,
  0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

function item(
  text: string,
  x: number,
  y: number,
  width: number,
  opts?: { fontSize?: number; isBold?: boolean; isItalic?: boolean }
): PositionedTextItem {
  const fontSize = opts?.fontSize ?? 10;
  return {
    text,
    x,
    y,
    width,
    height: fontSize + 2,
    fontSize,
    isBold: opts?.isBold ?? false,
    isItalic: opts?.isItalic ?? false,
  };
}

function buildAstroSplitBillPage(): PageLayoutData {
  const items: PositionedTextItem[] = [
    // Title
    item('Split Bill Astro', 40, 42, 160, { fontSize: 18, isBold: true }),

    // 4-column metadata grid
    item('Merchant', 40, 76, 55, { isBold: true }),
    item('Astro Mart', 130, 76, 70),
    item('Tanggal', 330, 76, 50, { isBold: true }),
    item('18 Des 2026', 440, 76, 75),

    item('No. Pesanan', 40, 94, 70, { isBold: true }),
    item('AST-9042', 130, 94, 60),
    item('Metode', 330, 94, 48, { isBold: true }),
    item('QRIS', 440, 94, 40),

    // Section 1 heading
    item('1. Ringkasan Tagihan per Orang', 40, 132, 210, { fontSize: 12, isBold: true }),

    // 6-column summary table header
    item('Nama', 40, 158, 40, { isBold: true }),
    item('Subtotal', 165, 158, 55, { isBold: true }),
    item('Porsi', 250, 158, 40, { isBold: true }),
    item('Biaya', 320, 158, 45, { isBold: true }),
    item('Diskon', 400, 158, 50, { isBold: true }),
    item('Total Bayar', 490, 158, 65, { isBold: true }),

    // Row 1 (right-aligned numeric columns matching right edges)
    item('Rizco', 40, 178, 38),
    item('Rp56.000', 168, 178, 52),
    item('36,36%', 252, 178, 38),
    item('Rp4.000', 322, 178, 43),
    item('-Rp5.000', 402, 178, 48),
    item('Rp55.000', 503, 178, 52),

    // Row 2
    item('Dina', 40, 198, 30),
    item('Rp98.000', 168, 198, 52),
    item('63,64%', 252, 198, 38),
    item('Rp7.000', 322, 198, 43),
    item('-Rp8.000', 402, 198, 48),
    item('Rp97.000', 503, 198, 52),

    // Total row
    item('Total Keseluruhan', 40, 220, 102, { isBold: true }),
    item('Rp154.000', 162, 220, 58, { isBold: true }),
    item('100%', 258, 220, 32, { isBold: true }),
    item('Rp11.000', 318, 220, 47, { isBold: true }),
    item('-Rp13.000', 396, 220, 54, { isBold: true }),
    item('Rp152.000', 497, 220, 58, { isBold: true }),

    // Section 2 heading
    item('2. Rincian Pesanan', 40, 264, 150, { fontSize: 12, isBold: true }),

    // 4-column detail table
    item('Item', 40, 290, 40, { isBold: true }),
    item('Qty', 300, 290, 25, { isBold: true }),
    item('Harga', 380, 290, 50, { isBold: true }),
    item('Subtotal', 495, 290, 60, { isBold: true }),

    item('Kopi Susu Gula Aren', 40, 310, 130),
    item('2', 315, 310, 10),
    item('Rp28.000', 378, 310, 52),
    item('Rp56.000', 503, 310, 52),

    // Sparse 2-column subtotal row inside 4-column table
    item('Subtotal Barang Rizco', 40, 332, 130, { isBold: true }),
    item('Rp56.000', 503, 332, 52, { isBold: true }),
  ];

  return {
    pageWidth: 595,
    pageHeight: 842,
    items,
  };
}

function makeDocInput(name: string, bytes: Uint8Array): DocumentInput {
  return {
    id: `test-${name}`,
    name,
    mimeType: 'application/pdf',
    bytes,
    sizeBytes: bytes.byteLength,
  };
}

describe('LayoutAnalyzer, Structured DOCX & Excel (.xlsx)', () => {
  const docxEngine = new DocxEngineAdapter();
  const xlsxEngine = new XlsxEngineAdapter();
  const archiveEngine = new JsZipAdapter();

  it('reconstructs Astro Split Bill invoice tables, sparse subtotal row, headers, totals, and numeric right-alignment', () => {
    const structured = analyzePageLayout(buildAstroSplitBillPage(), 1);

    expect(structured.pageNumber).toBe(1);
    const headings = structured.blocks.filter((b) => b.kind === 'heading');
    const tables = structured.blocks.filter((b) => b.kind === 'table');

    expect(headings).toHaveLength(3);
    expect(headings[0]).toEqual({ kind: 'heading', level: 1, text: 'Split Bill Astro' });
    expect(headings[1]).toEqual({
      kind: 'heading',
      level: 2,
      text: '1. Ringkasan Tagihan per Orang',
    });
    expect(headings[2]).toEqual({
      kind: 'heading',
      level: 2,
      text: '2. Rincian Pesanan',
    });

    expect(tables).toHaveLength(3);

    // Table 0: 4-column metadata grid
    const metaTable = tables[0];
    expect(metaTable.rows).toHaveLength(2);
    expect(metaTable.rows[0].cells).toEqual(['Merchant', 'Astro Mart', 'Tanggal', '18 Des 2026']);

    // Table 1: 6-column Ringkasan Tagihan per Orang
    const summaryTable = tables[1];
    expect(summaryTable.rows).toHaveLength(4);
    expect(summaryTable.rows[0].isHeader).toBe(true);
    expect(summaryTable.rows[0].cells).toEqual([
      'Nama',
      'Subtotal',
      'Porsi',
      'Biaya',
      'Diskon',
      'Total Bayar',
    ]);
    expect(summaryTable.rows[1].cells).toEqual([
      'Rizco',
      'Rp56.000',
      '36,36%',
      'Rp4.000',
      '-Rp5.000',
      'Rp55.000',
    ]);
    expect(summaryTable.rows[3].isTotal).toBe(true);
    expect(summaryTable.rows[3].cells[0]).toBe('Total Keseluruhan');
    expect(summaryTable.rows[3].cells[5]).toBe('Rp152.000');
    expect(summaryTable.columnAligns).toEqual([
      'left',
      'right',
      'right',
      'right',
      'right',
      'right',
    ]);
    expect(summaryTable.columnWidthsPct.reduce((a, b) => a + b, 0)).toBe(100);

    // Table 2: 4-column Rincian Pesanan with sparse 2-column subtotal row
    const detailTable = tables[2];
    expect(detailTable.rows).toHaveLength(3);
    expect(detailTable.rows[0].isHeader).toBe(true);
    expect(detailTable.rows[1].cells).toEqual([
      'Kopi Susu Gula Aren',
      '2',
      'Rp28.000',
      'Rp56.000',
    ]);
    expect(detailTable.rows[2].isTotal).toBe(true);
    expect(detailTable.rows[2].cells).toEqual([
      'Subtotal Barang Rizco',
      '',
      '',
      'Rp56.000',
    ]);
    expect(detailTable.columnAligns).toEqual(['left', 'right', 'right', 'right']);
  });

  it('emits page-image block when LayoutAnalyzer receives empty text with fallbackImageBytes', () => {
    const page = analyzePageLayout(
      {
        pageWidth: 595,
        pageHeight: 842,
        items: [],
        fallbackImageBytes: VALID_PNG_BYTES,
        fallbackImageWidth: 1200,
        fallbackImageHeight: 1700,
      },
      1
    );

    expect(page.blocks).toHaveLength(1);
    expect(page.blocks[0]).toEqual({
      kind: 'page-image',
      imageBytes: VALID_PNG_BYTES,
      widthPx: 1200,
      heightPx: 1700,
    });
  });

  it('DocxEngineAdapter.generateStructuredDocx writes real <w:tbl> Word tables and Visual Replica <w:drawing> PNGs', async () => {
    const structuredPage = analyzePageLayout(buildAstroSplitBillPage(), 1);
    const docxBytes = await docxEngine.generateStructuredDocx('Split Bill Astro', [
      structuredPage,
    ]);

    const zip = await JSZip.loadAsync(docxBytes);
    const docXml = await zip.file('word/document.xml')?.async('string');
    expect(docXml).toBeDefined();
    expect(docXml).toContain('<w:tbl>');
    expect(docXml).toContain('F3F5F4');
    expect(docXml).toContain('EBF4EE');
    expect(docXml).toContain('Rp56.000');
    expect(docXml).toContain('Total Keseluruhan');
    expect(docXml).toContain('Subtotal Barang Rizco');

    // Visual Replica mode
    const replicaPage: StructuredPage = {
      pageNumber: 1,
      blocks: [
        {
          kind: 'page-image',
          imageBytes: VALID_PNG_BYTES,
          widthPx: 1200,
          heightPx: 1700,
        },
      ],
    };
    const replicaBytes = await docxEngine.generateStructuredDocx('Visual Replica', [
      replicaPage,
    ]);
    const replicaZip = await JSZip.loadAsync(replicaBytes);
    const replicaXml = await replicaZip.file('word/document.xml')?.async('string');
    expect(replicaXml).toContain('<w:drawing>');
    const mediaFiles = Object.keys(replicaZip.files).filter((k) =>
      k.startsWith('word/media/')
    );
    expect(mediaFiles.length).toBeGreaterThanOrEqual(1);
  });

  it('XlsxEngineAdapter.generateXlsx creates a valid OpenXML .xlsx workbook with styled tables and <cols>', async () => {
    const structuredPage = analyzePageLayout(buildAstroSplitBillPage(), 1);
    const xlsxBytes = await xlsxEngine.generateXlsx('Split Bill Astro', [structuredPage]);

    // PK ZIP signature
    expect(xlsxBytes[0]).toBe(0x50);
    expect(xlsxBytes[1]).toBe(0x4b);

    const zip = await JSZip.loadAsync(xlsxBytes);
    expect(zip.file('[Content_Types].xml')).not.toBeNull();
    expect(zip.file('_rels/.rels')).not.toBeNull();
    expect(zip.file('xl/workbook.xml')).not.toBeNull();
    expect(zip.file('xl/_rels/workbook.xml.rels')).not.toBeNull();
    expect(zip.file('xl/styles.xml')).not.toBeNull();

    const sheetXml = await zip.file('xl/worksheets/sheet1.xml')?.async('string');
    expect(sheetXml).toBeDefined();
    expect(sheetXml).toContain('<cols>');
    expect(sheetXml).toContain('Split Bill Astro');
    expect(sheetXml).toContain('Rp56.000');
    expect(sheetXml).toContain('36,36%');
    expect(sheetXml).toContain('Total Keseluruhan');
    expect(sheetXml).toContain('Subtotal Barang Rizco');
  });

  it('ConvertDocumentUseCase supports pdf-to-xlsx, pdf-to-docx structured (with OCR layout), and pdf-to-docx exact-visual', async () => {
    const realPdf = new PdfEngineAdapter();
    const samplePdf = await realPdf.textToPdf('Invoice', ['Placeholder']);
    const astroPage = buildAstroSplitBillPage();

    const stubPdfEngine: IPdfEngine = {
      getPageCount: vi.fn(async () => 1),
      extractTextPerPage: vi.fn(async () => ['']),
      extractPositionedTextPerPage: vi.fn(async () => [astroPage]),
      renderPageToImage: vi.fn(async () => VALID_PNG_BYTES),
      renderPageThumbnail: vi.fn(async () => ''),
      imagesToPdf: (imgs) => realPdf.imagesToPdf(imgs),
      textToPdf: (t, p) => realPdf.textToPdf(t, p),
      tablesToPdf: (t, s, o) => realPdf.tablesToPdf(t, s, o),
      applyEditsAndExport: (s, p, a) => realPdf.applyEditsAndExport(s, p, a),
      mergePdfs: (f) => realPdf.mergePdfs(f),
      splitPdf: (b, r) => realPdf.splitPdf(b, r),
      compressPdf: (b, o, p, s) => realPdf.compressPdf(b, o, p, s),
    };

    const ocrEngine: IOcrEngine = {
      recognize: vi.fn(async () => ''),
      recognizeWithLayout: vi.fn(async () => astroPage),
    };

    const useCase = new ConvertDocumentUseCase(
      stubPdfEngine,
      ocrEngine,
      docxEngine,
      archiveEngine,
      xlsxEngine
    );

    // 1. pdf-to-xlsx
    const xlsxResult = await useCase.execute({
      inputs: [makeDocInput('astro-bill.pdf', samplePdf)],
      format: 'pdf-to-xlsx',
      dpi: 150,
      ocrMode: 'off',
      ocrLanguage: 'ind+eng',
    });

    expect(xlsxResult.primaryArtifact.fileName).toBe('astro-bill.xlsx');
    expect(xlsxResult.primaryArtifact.mimeType).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    const xlsxZip = await JSZip.loadAsync(xlsxResult.primaryArtifact.bytes);
    const sheet1 = await xlsxZip.file('xl/worksheets/sheet1.xml')?.async('string');
    expect(sheet1).toContain('Total Keseluruhan');
    expect(sheet1).toContain('Rp152.000');

    // 2. pdf-to-docx structured with force OCR using recognizeWithLayout
    const structuredDocxResult = await useCase.execute({
      inputs: [makeDocInput('astro-bill.pdf', samplePdf)],
      format: 'pdf-to-docx',
      docxLayoutMode: 'structured',
      dpi: 150,
      ocrMode: 'force',
      ocrLanguage: 'ind+eng',
    });

    expect(ocrEngine.recognizeWithLayout).toHaveBeenCalledTimes(1);
    expect(structuredDocxResult.usedOcrPages).toEqual([1]);
    const structuredZip = await JSZip.loadAsync(
      structuredDocxResult.primaryArtifact.bytes
    );
    const structuredXml = await structuredZip
      .file('word/document.xml')
      ?.async('string');
    expect(structuredXml).toContain('<w:tbl>');
    expect(structuredXml).toContain('Rp56.000');

    // 3. pdf-to-docx exact-visual (Visual Replica)
    const visualDocxResult = await useCase.execute({
      inputs: [makeDocInput('astro-bill.pdf', samplePdf)],
      format: 'pdf-to-docx',
      docxLayoutMode: 'exact-visual',
      dpi: 150,
      ocrMode: 'auto',
      ocrLanguage: 'ind+eng',
    });

    expect(visualDocxResult.usedOcrPages).toEqual([]);
    expect(stubPdfEngine.renderPageToImage).toHaveBeenCalledWith(
      samplePdf,
      0,
      'png',
      200
    );
    const visualZip = await JSZip.loadAsync(visualDocxResult.primaryArtifact.bytes);
    const visualXml = await visualZip.file('word/document.xml')?.async('string');
    expect(visualXml).toContain('<w:drawing>');
  });

  it('reconstructs Indocyber 7-column bordered timesheet with multi-line Task List, shading (#333333/#FF0000), and embedded logo into faithful DOCX', async () => {
    // 7 columns -> 8 vertical gridlines; 4 rows -> 5 horizontal gridlines
    const colXs = [30, 58, 122, 162, 202, 312, 510, 565];
    const rowYs = [80, 102, 124, 214, 236];

    const vectorLines = [
      ...rowYs.map((y) => ({ x1: colXs[0], y1: y, x2: colXs[colXs.length - 1], y2: y })),
      ...colXs.map((x) => ({ x1: x, y1: rowYs[0], x2: x, y2: rowYs[rowYs.length - 1] })),
    ];

    const filledRects = [
      // Dark header row (#333333)
      {
        x: colXs[0],
        y: rowYs[0],
        width: colXs[colXs.length - 1] - colXs[0],
        height: rowYs[1] - rowYs[0],
        colorHex: '333333',
      },
      // Red weekend row (#FF0000)
      {
        x: colXs[0],
        y: rowYs[3],
        width: colXs[colXs.length - 1] - colXs[0],
        height: rowYs[4] - rowYs[3],
        colorHex: 'FF0000',
      },
    ];

    const items: PositionedTextItem[] = [
      // Row 0: Header
      item('No', 38, 86, 12, { fontSize: 9, isBold: true }),
      item('Date', 78, 86, 24, { fontSize: 9, isBold: true }),
      item('In', 136, 86, 12, { fontSize: 9, isBold: true }),
      item('Out', 174, 86, 16, { fontSize: 9, isBold: true }),
      item('Location', 238, 86, 40, { fontSize: 9, isBold: true }),
      item('Task List', 388, 86, 44, { fontSize: 9, isBold: true }),
      item('Status', 522, 86, 30, { fontSize: 9, isBold: true }),

      // Row 1: Standard single-line day
      item('1', 41, 108, 6, { fontSize: 9 }),
      item('10-02-2026', 64, 108, 50, { fontSize: 9 }),
      item('8:00', 132, 108, 22, { fontSize: 9 }),
      item('17:00', 170, 108, 24, { fontSize: 9 }),
      item('Menara BRIliant Lt. 37', 206, 108, 98, { fontSize: 9 }),
      item('Standup & sprint planning', 318, 108, 120, { fontSize: 9 }),
      item('WFO', 528, 108, 20, { fontSize: 9 }),

      // Row 2: Tall row (y: 124..214) with vertically-centered '2',
      // bottom-aligned date/in/out/location, and 5-line Task List
      item('2', 41, 164, 6, { fontSize: 9 }),
      item('11-02-2026', 64, 198, 50, { fontSize: 9 }),
      item('7:30', 132, 198, 22, { fontSize: 9 }),
      item('16:30', 170, 198, 24, { fontSize: 9 }),
      item('Menara BRIliant Lt. 37', 206, 198, 98, { fontSize: 9 }),
      item('1. Sync API gateway schema', 318, 130, 140, { fontSize: 9 }),
      item('2. Fix OAuth token refresh', 318, 146, 135, { fontSize: 9 }),
      item('3. Review PR #412 security', 318, 162, 140, { fontSize: 9 }),
      item('4. Deploy staging build v2.4', 318, 178, 145, { fontSize: 9 }),
      item('5. Update QA regression sheet', 318, 194, 150, { fontSize: 9 }),
      item('WFO', 528, 198, 20, { fontSize: 9 }),

      // Row 3: Weekend row (#FF0000)
      item('3', 41, 220, 6, { fontSize: 9 }),
      item('14-02-2026', 64, 220, 50, { fontSize: 9 }),
      item('Weekend', 318, 220, 42, { fontSize: 9 }),
      item('OFF', 528, 220, 20, { fontSize: 9 }),
    ];

    const timesheetPage: PageLayoutData = {
      pageWidth: 595,
      pageHeight: 842,
      items,
      vectorLines,
      filledRects,
      embeddedImages: [
        {
          x: 30,
          y: 22,
          width: 110,
          height: 36,
          pngBytes: VALID_PNG_BYTES,
          widthPx: 220,
          heightPx: 72,
        },
      ],
    };

    const structured = analyzePageLayout(timesheetPage, 1);

    const inlineImages = structured.blocks.filter((b) => b.kind === 'inline-image');
    const tables = structured.blocks.filter((b) => b.kind === 'table');

    expect(inlineImages).toHaveLength(1);
    expect(tables).toHaveLength(1);
    expect(structured.blocks[0].kind).toBe('inline-image');
    expect(structured.blocks[1].kind).toBe('table');

    const table = tables[0];
    expect(table.hasExplicitBorders).toBe(true);
    expect(table.rows).toHaveLength(4);
    expect(table.columnWidthsPct).toHaveLength(7);
    expect(table.columnWidthsPct.reduce((a, b) => a + b, 0)).toBe(100);

    // Header row shading & contrast text color
    expect(table.rows[0].isHeader).toBe(true);
    expect(table.rows[0].cellStyles?.[0]?.bgHex).toBe('333333');
    expect(table.rows[0].cellStyles?.[0]?.textHex).toBe('FFFFFF');

    // Row 2: all 7 columns unified in ONE row with 5-line Task List
    expect(table.rows[2].cells[0]).toBe('2');
    expect(table.rows[2].cells[1]).toBe('11-02-2026');
    expect(table.rows[2].cells[2]).toBe('7:30');
    expect(table.rows[2].cells[3]).toBe('16:30');
    expect(table.rows[2].cells[4]).toBe('Menara BRIliant Lt. 37');
    expect(table.rows[2].cells[5].split('\n')).toEqual([
      '1. Sync API gateway schema',
      '2. Fix OAuth token refresh',
      '3. Review PR #412 security',
      '4. Deploy staging build v2.4',
      '5. Update QA regression sheet',
    ]);
    expect(table.rows[2].cells[6]).toBe('WFO');

    // Row 3: weekend row shading
    expect(table.rows[3].cellStyles?.[0]?.bgHex).toBe('FF0000');

    // Verify generated DOCX XML & embedded media
    const docxBytes = await docxEngine.generateStructuredDocx('Indocyber Timesheet', [
      structured,
    ]);
    const zip = await JSZip.loadAsync(docxBytes);
    const docXml = await zip.file('word/document.xml')?.async('string');
    expect(docXml).toBeDefined();
    expect(docXml).toContain('w:fill="333333"');
    expect(docXml).toContain('w:fill="FF0000"');
    expect(docXml).toContain('<w:color w:val="FFFFFF"/>');
    expect(docXml).toContain('1. Sync API gateway schema');
    expect(docXml).toContain('5. Update QA regression sheet');
    expect(docXml).toContain('<w:drawing>');

    // Multi-line Task List cell should emit 5 separate <w:p> paragraphs inside that <w:tc>
    const taskCell = docXml
      ?.split('<w:tc>')
      .find((chunk) => chunk.includes('1. Sync API gateway schema'))
      ?.split('</w:tc>')[0];
    expect(taskCell).toBeDefined();
    expect(taskCell).toContain('5. Update QA regression sheet');
    const paragraphCount = (taskCell?.match(/<w:p[ >]/g) ?? []).length;
    expect(paragraphCount).toBe(5);

    const mediaFiles = Object.keys(zip.files).filter((k) =>
      k.startsWith('word/media/')
    );
    expect(mediaFiles.length).toBeGreaterThanOrEqual(1);
  });

  it('XlsxEngineAdapter writes dynamic #333333/#FF0000 fills, wrapText, customHeight, and round-trips cellStyles via readXlsx & ExcelToolsUseCase', async () => {
    const colXs = [30, 58, 122, 162, 202, 312, 510, 565];
    const rowYs = [80, 102, 124, 214, 236];
    const timesheetPage: PageLayoutData = {
      pageWidth: 595,
      pageHeight: 842,
      vectorLines: [
        ...rowYs.map((y) => ({ x1: colXs[0], y1: y, x2: colXs[colXs.length - 1], y2: y })),
        ...colXs.map((x) => ({ x1: x, y1: rowYs[0], x2: x, y2: rowYs[rowYs.length - 1] })),
      ],
      filledRects: [
        {
          x: colXs[0],
          y: rowYs[0],
          width: colXs[colXs.length - 1] - colXs[0],
          height: rowYs[1] - rowYs[0],
          colorHex: '333333',
        },
        {
          x: colXs[0],
          y: rowYs[3],
          width: colXs[colXs.length - 1] - colXs[0],
          height: rowYs[4] - rowYs[3],
          colorHex: 'FF0000',
        },
      ],
      items: [
        item('No', 38, 86, 12, { fontSize: 9, isBold: true }),
        item('Date', 78, 86, 24, { fontSize: 9, isBold: true }),
        item('In', 136, 86, 12, { fontSize: 9, isBold: true }),
        item('Out', 174, 86, 16, { fontSize: 9, isBold: true }),
        item('Location', 238, 86, 40, { fontSize: 9, isBold: true }),
        item('Task List', 388, 86, 44, { fontSize: 9, isBold: true }),
        item('Status', 522, 86, 30, { fontSize: 9, isBold: true }),

        item('1', 41, 108, 6, { fontSize: 9 }),
        item('10-02-2026', 64, 108, 50, { fontSize: 9 }),
        item('8:00', 132, 108, 22, { fontSize: 9 }),
        item('17:00', 170, 108, 24, { fontSize: 9 }),
        item('Menara BRIliant Lt. 37', 206, 108, 98, { fontSize: 9 }),
        item('Standup & sprint planning', 318, 108, 120, { fontSize: 9 }),
        item('WFO', 528, 108, 20, { fontSize: 9 }),

        item('2', 41, 164, 6, { fontSize: 9 }),
        item('11-02-2026', 64, 198, 50, { fontSize: 9 }),
        item('7:30', 132, 198, 22, { fontSize: 9 }),
        item('16:30', 170, 198, 24, { fontSize: 9 }),
        item('Menara BRIliant Lt. 37', 206, 198, 98, { fontSize: 9 }),
        item('1. Sync API gateway schema', 318, 130, 140, { fontSize: 9 }),
        item('2. Fix OAuth token refresh', 318, 146, 135, { fontSize: 9 }),
        item('3. Review PR #412 security', 318, 162, 140, { fontSize: 9 }),
        item('WFO', 528, 198, 20, { fontSize: 9 }),

        item('3', 41, 220, 6, { fontSize: 9 }),
        item('14-02-2026', 64, 220, 50, { fontSize: 9 }),
        item('Weekend', 318, 220, 42, { fontSize: 9 }),
        item('OFF', 528, 220, 20, { fontSize: 9 }),
      ],
    };

    const structured = analyzePageLayout(timesheetPage, 1);
    const xlsxBytes = await xlsxEngine.generateXlsx('Timesheet', [structured]);
    const zip = await JSZip.loadAsync(xlsxBytes);

    const stylesXml = await zip.file('xl/styles.xml')?.async('string');
    const sheetXml = await zip.file('xl/worksheets/sheet1.xml')?.async('string');

    expect(stylesXml).toBeDefined();
    expect(stylesXml).toContain('FF333333');
    expect(stylesXml).toContain('FFFF0000');
    expect(stylesXml).toContain('FFFFFFFF');
    expect(stylesXml).toContain('wrapText="1"');

    expect(sheetXml).toBeDefined();
    expect(sheetXml).toContain('customHeight="1"');
    expect(sheetXml).toContain('ht="51"');

    // Round-trip readXlsx preserves exact cellStyles
    const parsedWb = await xlsxEngine.readXlsx(xlsxBytes);
    expect(parsedWb.sheets).toHaveLength(1);
    const parsedSheet = parsedWb.sheets[0];
    expect(parsedSheet.cellStyles).toBeDefined();
    expect(parsedSheet.cellStyles?.[0]?.[0]?.bgHex).toBe('333333');
    expect(parsedSheet.cellStyles?.[0]?.[0]?.bold).toBe(true);
    expect(parsedSheet.cellStyles?.[0]?.[0]?.textHex).toBe('FFFFFF');
    expect(parsedSheet.cellStyles?.[3]?.[0]?.bgHex).toBe('FF0000');

    // Excel -> Word & Excel -> HTML preserve cell colors & multi-line breaks
    const realPdf = new PdfEngineAdapter();
    const excelUseCase = new ExcelToolsUseCase(xlsxEngine, realPdf, docxEngine);
    const xlsxInput: DocumentInput = {
      id: 'test-styled-xlsx',
      name: 'timesheet.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      bytes: xlsxBytes,
      sizeBytes: xlsxBytes.byteLength,
    };

    const docxOut = await excelUseCase.excelToWordOrHtml(xlsxInput, 'docx');
    const docxZip = await JSZip.loadAsync(docxOut.artifact.bytes);
    const docXml = await docxZip.file('word/document.xml')?.async('string');
    expect(docXml).toContain('w:fill="333333"');
    expect(docXml).toContain('w:fill="FF0000"');
    expect(docXml).toContain('<w:color w:val="FFFFFF"/>');

    const htmlOut = await excelUseCase.excelToWordOrHtml(xlsxInput, 'html');
    expect(htmlOut.previewText).toContain('background-color:#333333');
    expect(htmlOut.previewText).toContain('background-color:#FF0000');
    expect(htmlOut.previewText).toContain('font-weight:700');
    expect(htmlOut.previewText).toContain('<br/>');
  });

  it('ConvertDocumentUseCase pdf-to-html renders #333333/#FF0000 cell styles, <colgroup>, <br/> multi-line cells, and inline-image base64', async () => {
    const colXs = [30, 58, 122, 312, 565];
    const rowYs = [80, 102, 160, 182];
    const styledPage: PageLayoutData = {
      pageWidth: 595,
      pageHeight: 842,
      vectorLines: [
        ...rowYs.map((y) => ({ x1: colXs[0], y1: y, x2: colXs[colXs.length - 1], y2: y })),
        ...colXs.map((x) => ({ x1: x, y1: rowYs[0], x2: x, y2: rowYs[rowYs.length - 1] })),
      ],
      filledRects: [
        {
          x: colXs[0],
          y: rowYs[0],
          width: colXs[colXs.length - 1] - colXs[0],
          height: rowYs[1] - rowYs[0],
          colorHex: '333333',
        },
        {
          x: colXs[0],
          y: rowYs[2],
          width: colXs[colXs.length - 1] - colXs[0],
          height: rowYs[3] - rowYs[2],
          colorHex: 'FF0000',
        },
      ],
      embeddedImages: [
        {
          x: 30,
          y: 22,
          width: 110,
          height: 36,
          pngBytes: VALID_PNG_BYTES,
          widthPx: 220,
          heightPx: 72,
        },
      ],
      items: [
        item('No', 38, 86, 12, { fontSize: 9, isBold: true }),
        item('Date', 78, 86, 24, { fontSize: 9, isBold: true }),
        item('Location', 180, 86, 40, { fontSize: 9, isBold: true }),
        item('Task List', 388, 86, 44, { fontSize: 9, isBold: true }),

        item('1', 41, 118, 6, { fontSize: 9 }),
        item('11-02-2026', 64, 118, 50, { fontSize: 9 }),
        item('Menara BRIliant', 130, 118, 80, { fontSize: 9 }),
        item('1. Sync API schema', 318, 112, 120, { fontSize: 9 }),
        item('2. Deploy staging', 318, 130, 120, { fontSize: 9 }),

        item('2', 41, 166, 6, { fontSize: 9 }),
        item('14-02-2026', 64, 166, 50, { fontSize: 9 }),
        item('Weekend', 130, 166, 42, { fontSize: 9 }),
        item('OFF', 318, 166, 20, { fontSize: 9 }),
      ],
    };

    const fakePdfEngine = {
      extractPositionedTextPerPage: vi.fn(async () => [styledPage]),
      renderPageToImage: vi.fn(async () => VALID_PNG_BYTES),
    } as unknown as IPdfEngine;
    const ocrEngine: IOcrEngine = { recognize: vi.fn(async () => '') };
    const useCase = new ConvertDocumentUseCase(
      fakePdfEngine,
      ocrEngine,
      docxEngine,
      archiveEngine,
      xlsxEngine
    );

    const htmlResult = await useCase.execute({
      inputs: [makeDocInput('timesheet.pdf', new Uint8Array([1, 2, 3, 4]))],
      format: 'pdf-to-html',
      dpi: 150,
      ocrMode: 'off',
      ocrLanguage: 'ind+eng',
    });

    const html = new TextDecoder().decode(htmlResult.primaryArtifact.bytes);
    expect(html).toContain('<colgroup>');
    expect(html).toContain('background-color:#333333');
    expect(html).toContain('background-color:#FF0000');
    expect(html).toContain('color:#FFFFFF');
    expect(html).toContain('1. Sync API schema<br/>2. Deploy staging');
    expect(html).toContain('src="data:image/png;base64,');
  });

  it('dynamically marks non-numeric layout grids as borderless and groups horizontally aligned images into image-row', async () => {
    const layoutPage: PositionedPage = {
      pageWidth: 595,
      pageHeight: 842,
      embeddedImages: [
        { x: 36, y: 24, width: 110, height: 34, imageBytes: VALID_PNG_BYTES },
        { x: 460, y: 26, width: 95, height: 32, imageBytes: VALID_PNG_BYTES },
      ],
      items: [
        // Borderless metadata key-value grid (no numeric columns, no header/total)
        item('Nama', 36, 90, 40, { fontSize: 10 }),
        item(': Budi Santoso', 130, 90, 90, { fontSize: 10 }),
        item('Divisi', 36, 108, 40, { fontSize: 10 }),
        item(': Engineering', 130, 108, 90, { fontSize: 10 }),
        item('Periode', 36, 126, 40, { fontSize: 10 }),
        item(': November 2026', 130, 126, 95, { fontSize: 10 }),
      ],
    };

    const structured = analyzePageLayout(layoutPage, 1);
    const imageRows = structured.blocks.filter(
      (b): b is Extract<StructuredBlock, { kind: 'image-row' }> => b.kind === 'image-row'
    );
    expect(imageRows).toHaveLength(1);
    expect(imageRows[0].images).toHaveLength(2);
    expect(imageRows[0].images[0].align).toBe('left');
    expect(imageRows[0].images[1].align).toBe('right');

    const tables = structured.blocks.filter(
      (b): b is Extract<StructuredBlock, { kind: 'table' }> => b.kind === 'table'
    );
    expect(tables).toHaveLength(1);
    expect(tables[0].borderless).toBe(true);

    const docxBytes = await docxEngine.generateStructuredDocx('Dynamic Layout', [structured]);
    const zip = await JSZip.loadAsync(docxBytes);
    const docXml = await zip.file('word/document.xml')?.async('string');
    expect(docXml).toBeDefined();
    expect(docXml).toContain('w:val="none"');
    const drawings = docXml?.match(/<w:drawing>/g) ?? [];
    expect(drawings.length).toBe(2);
  });

  it('composes same-band letterhead into composite-row and converts non-table metadata/signatures into tabbed paragraphs when explicit tables exist', async () => {
    const pageWithExplicitTable: PositionedPage = {
      pageWidth: 595,
      pageHeight: 842,
      embeddedImages: [
        // Letterhead left logo + right graphic at y=24..64
        { x: 36, y: 24, width: 90, height: 38, imageBytes: VALID_PNG_BYTES },
        { x: 510, y: 20, width: 55, height: 48, imageBytes: VALID_PNG_BYTES },
      ],
      vectorLines: [
        // Explicit 2x2 data table at y=160..220
        { x1: 36, y1: 160, x2: 550, y2: 160 },
        { x1: 36, y1: 190, x2: 550, y2: 190 },
        { x1: 36, y1: 220, x2: 550, y2: 220 },
        { x1: 36, y1: 160, x2: 36, y2: 220 },
        { x1: 200, y1: 160, x2: 200, y2: 220 },
        { x1: 550, y1: 160, x2: 550, y2: 220 },
      ],
      items: [
        // Same-band letterhead text between logo and right graphic
        item('PT. Contoh Nusantara', 160, 26, 160, { fontSize: 12, isBold: true }),
        item('Jl. Sudirman Kav. 10, Jakarta', 160, 44, 150, { fontSize: 9 }),
        // Stray 1-char OCR noise inside the right graphic box
        item('6', 530, 36, 8, { fontSize: 9 }),

        // Non-table metadata block above explicit table
        item('Nama', 36, 100, 40, { fontSize: 10 }),
        item(': Budi Santoso', 130, 100, 90, { fontSize: 10 }),
        item('Periode', 36, 118, 45, { fontSize: 10 }),
        item(': November 2026', 130, 118, 95, { fontSize: 10 }),

        // Inside explicit table
        item('No.', 44, 170, 20, { fontSize: 10, isBold: true }),
        item('Kegiatan', 210, 170, 60, { fontSize: 10, isBold: true }),
        item('1', 44, 200, 10, { fontSize: 10 }),
        item('Deploy produksi', 210, 200, 90, { fontSize: 10 }),

        // Single-row signature header below explicit table
        item('Pemohon,', 80, 280, 55, { fontSize: 10 }),
        item('Mengetahui,', 320, 280, 65, { fontSize: 10 }),
      ],
    };

    const structured = analyzePageLayout(pageWithExplicitTable, 1);

    // 1. Letterhead composed into a single composite-row (logo + text + right graphic), stray '6' filtered
    const composites = structured.blocks.filter(
      (b): b is Extract<StructuredBlock, { kind: 'composite-row' }> =>
        b.kind === 'composite-row'
    );
    expect(composites).toHaveLength(1);
    expect(composites[0].columns).toHaveLength(3);
    expect(composites[0].columns[0].kind).toBe('image');
    expect(composites[0].columns[1].kind).toBe('text');
    expect(composites[0].columns[2].kind).toBe('image');

    // 2. ONLY the explicit drawn table is a `table` block — metadata and signatures are tabbed paragraphs!
    const tables = structured.blocks.filter((b) => b.kind === 'table');
    expect(tables).toHaveLength(1);

    const tabbedParas = structured.blocks.filter(
      (b): b is Extract<StructuredBlock, { kind: 'paragraph' }> =>
        b.kind === 'paragraph' && Array.isArray(b.tabSegments) && b.tabSegments.length >= 2
    );
    expect(tabbedParas.length).toBeGreaterThanOrEqual(3);

    // 3. DOCX emits <w:tabs> for tabbed paragraphs and does NOT contain the stray '6'
    const docxBytes = await docxEngine.generateStructuredDocx('Letterhead & Tabs', [structured]);
    const zip = await JSZip.loadAsync(docxBytes);
    const docXml = await zip.file('word/document.xml')?.async('string');
    expect(docXml).toBeDefined();
    expect(docXml).toContain('<w:tabs>');
    expect(docXml).toContain('PT. Contoh Nusantara');
    expect(docXml).toContain('Budi Santoso');
    expect(docXml).toContain('Mengetahui,');
    expect(docXml).not.toContain('>6<');
  });
});
