import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import type { StructuredPage, TableCellStyle } from '@/domain/entities/Document';
import type { ExcelSheetData } from '@/domain/entities/OfficeTools';
import { parseHtmlToStructuredPage } from '@/application/services/HtmlToStructuredParser';
import { buildStandaloneHtml } from '@/application/use-cases/WordToolsUseCase';
import { PdfEngineAdapter } from '@/infrastructure/pdf/PdfEngineAdapter';

// Valid 1x1 red PNG (base64)
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('CrossExtensionFidelity', () => {
  describe('parseHtmlToStructuredPage', () => {
    it('parses headings, lists, bold/italic paragraphs, entities, inline PNG, and multi-row HTML tables', () => {
      const html = `
        <h1>Laporan Kuartal I &amp; Evaluasi &#65;</h1>
        <h2>Ringkasan &amp;lt;Internal&amp;gt;</h2>
        <p><strong>Catatan Penting:</strong> Semua angka dalam Rupiah.</p>
        <p><img src="data:image/png;base64,${TINY_PNG_BASE64}" width="120" height="80" /></p>
        <ul>
          <li>Pertumbuhan cetak naik 18%</li>
          <li><strong>Efisiensi biaya</strong> tercapai</li>
        </ul>
        <ol>
          <li>Tahap verifikasi</li>
          <li>Tahap distribusi</li>
        </ol>
        <table>
          <tr>
            <th>Divisi</th>
            <th>Catatan Operasional</th>
            <th>Anggaran</th>
            <th>Realisasi</th>
          </tr>
          <tr>
            <td>Redaksi</td>
            <td>Layout majalah<br/>Revisi edisi khusus</td>
            <td>Rp 45.000.000</td>
            <td>Rp 42.500.000</td>
          </tr>
          <tr>
            <td>Produksi</td>
            <td><p>Cetak offset</p><p>Jilid hardcover</p></td>
            <td>Rp 78.000.000</td>
            <td>Rp 76.200.000</td>
          </tr>
          <tr>
            <td>Total</td>
            <td>Rekapitulasi akhir</td>
            <td>Rp 123.000.000</td>
            <td>Rp 118.700.000</td>
          </tr>
        </table>
      `;

      const page = parseHtmlToStructuredPage(html);
      expect(page.pageNumber).toBe(1);

      const headings = page.blocks.filter((b) => b.kind === 'heading');
      expect(headings).toHaveLength(2);
      expect(headings[0]).toEqual({
        kind: 'heading',
        level: 1,
        text: 'Laporan Kuartal I & Evaluasi A',
      });
      // &amp;lt; must decode &amp; last -> &lt;
      expect(headings[1]).toEqual({
        kind: 'heading',
        level: 2,
        text: 'Ringkasan &lt;Internal&gt;',
      });

      const images = page.blocks.filter((b) => b.kind === 'inline-image');
      expect(images).toHaveLength(1);
      if (images[0].kind === 'inline-image') {
        expect(images[0].imageBytes[0]).toBe(0x89);
        expect(images[0].imageBytes[1]).toBe(0x50);
        expect(images[0].widthPt).toBe(90);
        expect(images[0].heightPt).toBe(60);
      }

      const paragraphs = page.blocks.filter((b) => b.kind === 'paragraph');
      expect(paragraphs.length).toBeGreaterThanOrEqual(5);
      expect(paragraphs.some((p) => p.kind === 'paragraph' && p.text.includes('Pertumbuhan cetak naik 18%'))).toBe(true);
      expect(paragraphs.some((p) => p.kind === 'paragraph' && p.text.startsWith('1. Tahap verifikasi'))).toBe(true);
      expect(paragraphs.some((p) => p.kind === 'paragraph' && p.text.startsWith('2. Tahap distribusi'))).toBe(true);

      const tables = page.blocks.filter((b) => b.kind === 'table');
      expect(tables).toHaveLength(1);
      const table = tables[0];
      expect(table.kind).toBe('table');
      if (table.kind === 'table') {
        expect(table.hasExplicitBorders).toBe(true);
        expect(table.rows).toHaveLength(4);
        expect(table.rows[0].isHeader).toBe(true);
        expect(table.rows[3].isTotal).toBe(true);

        // Multi-line cells from <br/> and <p>
        expect(table.rows[1].cells[1]).toBe('Layout majalah\nRevisi edisi khusus');
        expect(table.rows[2].cells[1]).toBe('Cetak offset\nJilid hardcover');

        // Numeric/currency columns right-aligned
        expect(table.columnAligns).toEqual(['left', 'left', 'right', 'right']);

        // Proportional column widths summing to 100
        const widthSum = table.columnWidthsPct.reduce((s, w) => s + w, 0);
        expect(widthSum).toBe(100);
        expect(table.columnWidthsPct).toHaveLength(4);
      }
    });
  });

  describe('PdfEngineAdapter.structuredToPdf', () => {
    it('renders headings, paragraphs, and a colored 4-column table into a valid vector PDF', async () => {
      const adapter = new PdfEngineAdapter();
      const page: StructuredPage = {
        pageNumber: 1,
        blocks: [
          { kind: 'heading', level: 1, text: 'Laporan Keuangan Studio' },
          {
            kind: 'paragraph',
            text: 'Dokumen ini dirender secara vektor murni tanpa rasterisasi.',
          },
          {
            kind: 'table',
            columnWidthsPct: [25, 35, 20, 20],
            columnAligns: ['left', 'left', 'right', 'right'],
            hasExplicitBorders: true,
            rows: [
              {
                cells: ['Divisi', 'Keterangan', 'Anggaran', 'Realisasi'],
                isHeader: true,
                isTotal: false,
                cellStyles: [
                  { bgHex: '333333', textHex: 'FFFFFF', bold: true },
                  { bgHex: '333333', textHex: 'FFFFFF', bold: true },
                  { bgHex: '333333', textHex: 'FFFFFF', bold: true, align: 'right' },
                  { bgHex: '333333', textHex: 'FFFFFF', bold: true, align: 'right' },
                ],
              },
              {
                cells: ['Redaksi', 'Cetak berkala\nEdisi khusus', '45.000.000', '42.500.000'],
                isHeader: false,
                isTotal: false,
              },
              {
                cells: ['Produksi', 'Kertas arsip & tinta', '78.000.000', '76.200.000'],
                isHeader: false,
                isTotal: false,
                cellStyles: [
                  undefined,
                  undefined,
                  undefined,
                  { bgHex: 'FFE8E5', textHex: 'B83A24', bold: true, align: 'right' },
                ] as unknown as TableCellStyle[],
              },
              {
                cells: ['Total', 'Keseluruhan kuartal', '123.000.000', '118.700.000'],
                isHeader: false,
                isTotal: true,
              },
            ],
          },
        ],
      };

      const pdfBytes = await adapter.structuredToPdf('Laporan Keuangan Studio', [page]);
      expect(pdfBytes.byteLength).toBeGreaterThan(1000);

      // Verify readable by pdf-lib with exact page count
      const parsed = await PDFDocument.load(pdfBytes);
      expect(parsed.getPageCount()).toBe(1);
    });

    it('paginates long tables across multiple pages automatically', async () => {
      const adapter = new PdfEngineAdapter();
      const rows = [
        {
          cells: ['No', 'Uraian Item', 'Nominal'],
          isHeader: true,
          isTotal: false,
        },
        ...Array.from({ length: 48 }, (_, idx) => ({
          cells: [String(idx + 1), `Item operasional nomor ${idx + 1}`, `${(idx + 1) * 10000}`],
          isHeader: false,
          isTotal: false,
        })),
      ];

      const pdfBytes = await adapter.structuredToPdf('Tabel Panjang', [
        {
          pageNumber: 1,
          blocks: [
            {
              kind: 'table',
              rows,
              columnWidthsPct: [15, 60, 25],
              columnAligns: ['center', 'left', 'right'],
              hasExplicitBorders: true,
            },
          ],
        },
      ]);

      const parsed = await PDFDocument.load(pdfBytes);
      expect(parsed.getPageCount()).toBeGreaterThan(1);
    });
  });

  describe('PdfEngineAdapter.tablesToPdf with cellStyles', () => {
    it('draws colored cell backgrounds and text styles from ExcelSheetData.cellStyles', async () => {
      const adapter = new PdfEngineAdapter();
      type StyledSheet = ExcelSheetData & {
        cellStyles?: Array<Array<TableCellStyle | undefined> | undefined>;
      };

      const sheet: StyledSheet = {
        name: 'Anggaran',
        rows: [
          ['Kategori', 'Status', 'Nilai'],
          ['Operasional', 'Normal', '45.000.000'],
          ['Darurat', 'Kritis', '12.500.000'],
          ['Total', 'Selesai', '57.500.000'],
        ],
        cellStyles: [
          [
            { bgHex: '333333', textHex: 'FFFFFF', bold: true },
            { bgHex: '333333', textHex: 'FFFFFF', bold: true, align: 'center' },
            { bgHex: '333333', textHex: 'FFFFFF', bold: true, align: 'right' },
          ],
          [undefined, undefined, { align: 'right' }],
          [
            undefined,
            { bgHex: 'FF0000', textHex: 'FFFFFF', bold: true, align: 'center' },
            { align: 'right' },
          ],
          [
            { bold: true },
            { bold: true, align: 'center' },
            { bold: true, align: 'right' },
          ],
        ],
      };

      const pdfBytes = await adapter.tablesToPdf('Rekapitulasi', [sheet]);
      expect(pdfBytes.byteLength).toBeGreaterThan(1000);

      const parsed = await PDFDocument.load(pdfBytes);
      expect(parsed.getPageCount()).toBe(1);
    });
  });

  describe('buildStandaloneHtml', () => {
    it('includes crisp table borders, header shading, and responsive image styles', () => {
      const html = buildStandaloneHtml('Judul Dokumen', '<table><tr><th>A</th></tr><tr><td>1</td></tr></table>');
      expect(html).toContain('1px solid #d0d7de');
      expect(html).toContain('#f3f5f4');
      expect(html).toContain('max-width: 100%');
    });
  });
});
