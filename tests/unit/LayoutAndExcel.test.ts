import JSZip from 'jszip';
import { describe, expect, it, vi } from 'vitest';
import { analyzePageLayout } from '@/application/services/LayoutAnalyzer';
import { ConvertDocumentUseCase } from '@/application/use-cases/ConvertDocumentUseCase';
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
});
