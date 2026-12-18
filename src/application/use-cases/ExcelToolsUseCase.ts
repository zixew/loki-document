import type {
  DocumentInput,
  OutputArtifact,
  StructuredPage,
  TableCellStyle,
  TableRowData,
} from '@/domain/entities/Document';
import type {
  CsvDelimiter,
  ExcelDocumentTarget,
  ExcelExportTarget,
  ExcelMergeMode,
  ExcelSheetData,
  ExcelToPdfOptions,
  ExcelWorkbookData,
} from '@/domain/entities/OfficeTools';
import {
  CancelledError,
  ConversionFailedError,
  DomainError,
  InvalidFileError,
} from '@/domain/errors/DomainError';
import type { IDocxEngine, IPdfEngine, IXlsxEngine } from '@/domain/ports/Engines';
import {
  parseCsv,
  parseJsonToTable,
  serializeCsv,
  serializeTableToJson,
} from '../services/CsvJsonParser';

const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function stripExtension(name: string): string {
  return name.replace(/\.[^/.]+$/, '').trim() || 'Spreadsheet-LokiDocument';
}

function sanitizeSheetName(raw: string, usedNames: Set<string>): string {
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

function rowsMatchHeader(a: string[], b: string[]): boolean {
  if (a.length === 0 || a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if ((a[i] ?? '').trim().toLowerCase() !== (b[i] ?? '').trim().toLowerCase()) {
      return false;
    }
  }
  return true;
}

function serializeTsv(rows: string[][]): string {
  const lines = rows.map((row) =>
    row
      .map((cell) => {
        const value = cell ?? '';
        const needsQuote =
          value.includes('\t') ||
          value.includes('"') ||
          value.includes('\n') ||
          value.includes('\r');
        if (!needsQuote) {
          return value;
        }
        return `"${value.replace(/"/g, '""')}"`;
      })
      .join('\t')
  );
  return `\uFEFF${lines.join('\r\n')}`;
}

function parseTsv(text: string): string[][] {
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  if (!clean.trim()) {
    return [];
  }
  return clean
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line) => line.split('\t'));
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isNumericCell(value: string): boolean {
  const clean = value.replace(/^(rp|usd|\$|€)\s*/i, '').trim();
  return clean.length > 0 && /^-?[\d.,]+%?$/.test(clean);
}

function buildHtmlCellStyleAttr(
  style: TableCellStyle | undefined,
  fallbackRight: boolean
): string {
  const parts: string[] = [];
  if (style?.bgHex) {
    parts.push(`background-color:#${style.bgHex};`);
  }
  if (style?.textHex) {
    parts.push(`color:#${style.textHex};`);
  }
  if (style?.bold) {
    parts.push('font-weight:700;');
  }
  const align = style?.align ?? (fallbackRight ? 'right' : undefined);
  if (align && (style?.align || align !== 'left')) {
    parts.push(`text-align:${align};`);
  }
  return parts.length > 0 ? ` style="${parts.join('')}"` : '';
}

function formatHtmlCellText(text: string): string {
  return escapeHtml(text).replace(/\r?\n/g, '<br/>');
}

function sheetToStructuredPage(sheet: ExcelSheetData, pageNumber: number): StructuredPage {
  const indexedRows = sheet.rows
    .map((cells, origIdx) => ({ cells, origIdx }))
    .filter(({ cells }) => cells.some((c) => (c ?? '').trim().length > 0));

  if (indexedRows.length === 0) {
    return {
      pageNumber,
      blocks: [
        { kind: 'heading', level: 2, text: sheet.name },
        { kind: 'paragraph', text: '(Lembar kerja kosong)' },
      ],
    };
  }

  const colCount = Math.max(1, ...indexedRows.map(({ cells }) => cells.length));
  const equalWidth = Math.floor(100 / colCount);
  const columnWidthsPct = Array.from({ length: colCount }, (_, idx) =>
    idx === colCount - 1 ? 100 - equalWidth * (colCount - 1) : equalWidth
  );

  const columnAligns: Array<'left' | 'center' | 'right'> = [];
  for (let c = 0; c < colCount; c += 1) {
    let numericCount = 0;
    let filledCount = 0;
    for (let r = 1; r < indexedRows.length; r += 1) {
      const val = (indexedRows[r].cells[c] ?? '').trim();
      if (val) {
        filledCount += 1;
        if (isNumericCell(val)) {
          numericCount += 1;
        }
      }
    }
    columnAligns.push(
      filledCount > 0 && numericCount >= Math.ceil(filledCount * 0.6) ? 'right' : 'left'
    );
  }

  const rows: TableRowData[] = indexedRows.map(({ cells, origIdx }, rowIdx) => {
    const padded = Array.from({ length: colCount }, (_, c) => cells[c] ?? '');
    const first = (padded[0] ?? '').trim().toLowerCase();
    const isHeader = rowIdx === 0;
    const isTotal = !isHeader && /^(total|jumlah|grand total|subtotal)\b/i.test(first);
    const rawRowStyles = sheet.cellStyles?.[origIdx];
    const rowStyles = rawRowStyles
      ? Array.from({ length: colCount }, (_, c) => rawRowStyles[c] ?? {})
      : undefined;
    return rowStyles
      ? { cells: padded, isHeader, isTotal, cellStyles: rowStyles }
      : { cells: padded, isHeader, isTotal };
  });

  return {
    pageNumber,
    blocks: [
      { kind: 'heading', level: 2, text: sheet.name },
      {
        kind: 'table',
        rows,
        columnWidthsPct,
        columnAligns,
        hasExplicitBorders: true,
      },
    ],
  };
}

function sheetsToStandaloneHtml(title: string, sheets: ExcelSheetData[]): string {
  const sections = sheets.map((sheet) => {
    const indexedRows = sheet.rows
      .map((cells, origIdx) => ({ cells, origIdx }))
      .filter(({ cells }) => cells.some((c) => (c ?? '').trim().length > 0));

    if (indexedRows.length === 0) {
      return `<section><h2>${escapeHtml(sheet.name)}</h2><p>(Lembar kerja kosong)</p></section>`;
    }

    const colCount = Math.max(1, ...indexedRows.map(({ cells }) => cells.length));
    const headerEntry = indexedRows[0];
    const headerStyles = sheet.cellStyles?.[headerEntry.origIdx];
    const headerCells = Array.from({ length: colCount }, (_, c) => {
      const styleAttr = buildHtmlCellStyleAttr(headerStyles?.[c], false);
      return `<th${styleAttr}>${formatHtmlCellText(headerEntry.cells[c] ?? '')}</th>`;
    }).join('');

    const bodyRows = indexedRows
      .slice(1)
      .map(({ cells: row, origIdx }) => {
        const first = (row[0] ?? '').trim().toLowerCase();
        const isTotal = /^(total|jumlah|grand total|subtotal)\b/i.test(first);
        const cls = isTotal ? ' class="total-row"' : '';
        const rowStyles = sheet.cellStyles?.[origIdx];
        const tds = Array.from({ length: colCount }, (_, c) => {
          const val = row[c] ?? '';
          const styleAttr = buildHtmlCellStyleAttr(rowStyles?.[c], isNumericCell(val));
          return `<td${styleAttr}>${formatHtmlCellText(val)}</td>`;
        }).join('');
        return `<tr${cls}>${tds}</tr>`;
      })
      .join('\n');

    return `<section>
  <h2>${escapeHtml(sheet.name)}</h2>
  <table>
    <thead><tr>${headerCells}</tr></thead>
    <tbody>
${bodyRows}
    </tbody>
  </table>
</section>`;
  });

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>
    body {
      font-family: system-ui, -apple-system, sans-serif;
      line-height: 1.55;
      color: #1a1816;
      background: #faf8f5;
      max-width: 980px;
      margin: 36px auto;
      padding: 0 24px;
    }
    h1 { font-size: 1.5rem; margin-bottom: 1rem; }
    h2 { font-size: 1.15rem; margin-top: 2rem; color: #11100e; }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 0.75rem 0 1.75rem;
      background: #ffffff;
    }
    th, td {
      border: 1px solid #d0d7de;
      padding: 8px 10px;
      text-align: left;
      font-size: 0.92rem;
    }
    th {
      background: #f3f5f4;
      font-weight: 600;
    }
    tr.total-row td {
      font-weight: 700;
      background: #ebf4ee;
    }
  </style>
</head>
<body>
  <h1>${escapeHtml(title)}</h1>
${sections.join('\n')}
</body>
</html>`;
}

export class ExcelToolsUseCase {
  private readonly xlsxEngine: IXlsxEngine;
  private readonly pdfEngine: IPdfEngine;
  private readonly docxEngine?: IDocxEngine;

  constructor(
    xlsxEngine: IXlsxEngine,
    pdfEngine: IPdfEngine,
    docxEngine?: IDocxEngine
  ) {
    this.xlsxEngine = xlsxEngine;
    this.pdfEngine = pdfEngine;
    this.docxEngine = docxEngine;
  }

  public async inspectXlsx(file: DocumentInput): Promise<ExcelWorkbookData> {
    if (!file.bytes || file.bytes.byteLength === 0) {
      throw new InvalidFileError('Berkas Excel kosong dan tidak dapat dibaca.');
    }

    try {
      const workbook = await this.xlsxEngine.readXlsx(file.bytes);
      if (workbook.sheets.length === 0) {
        throw new InvalidFileError('Berkas Excel tidak memiliki worksheet.');
      }
      return workbook;
    } catch (error) {
      if (error instanceof DomainError) {
        throw error;
      }
      throw new InvalidFileError('Berkas Excel (.xlsx) tidak valid atau rusak.');
    }
  }

  public async excelToCsvOrJson(
    file: DocumentInput,
    sheetIndex: number,
    target: ExcelExportTarget,
    delimiter: CsvDelimiter = ',',
    signal?: AbortSignal
  ): Promise<{ artifact: OutputArtifact; previewText: string; rowCount: number }> {
    if (signal?.aborted) {
      throw new CancelledError();
    }

    const workbook = await this.inspectXlsx(file);
    if (signal?.aborted) {
      throw new CancelledError();
    }

    if (sheetIndex < 0 || sheetIndex >= workbook.sheets.length) {
      throw new InvalidFileError(
        `Indeks sheet (${sheetIndex + 1}) berada di luar jumlah sheet berkas (${workbook.sheets.length}).`
      );
    }

    const sheet = workbook.sheets[sheetIndex];
    const baseName = stripExtension(file.name);
    const safeSheetSlug = sheet.name.replace(/[<>:"/\\|?*]/g, '-').trim();

    let outputText = '';
    let mimeType = 'text/csv;charset=utf-8';
    let ext: string = target;

    if (target === 'csv') {
      outputText = serializeCsv(sheet.rows, delimiter);
      mimeType = 'text/csv;charset=utf-8';
      ext = 'csv';
    } else if (target === 'tsv') {
      outputText = serializeTsv(sheet.rows);
      mimeType = 'text/tab-separated-values;charset=utf-8';
      ext = 'tsv';
    } else {
      outputText = serializeTableToJson(sheet.rows);
      mimeType = 'application/json;charset=utf-8';
      ext = 'json';
    }

    const bytes = new TextEncoder().encode(outputText);
    const artifact: OutputArtifact = {
      fileName: `${baseName}-${safeSheetSlug || 'sheet'}.${ext}`,
      mimeType,
      bytes,
      sizeBytes: bytes.byteLength,
      pageCount: 1,
    };

    return {
      artifact,
      previewText: outputText,
      rowCount: sheet.rows.length,
    };
  }

  public async csvOrJsonToExcel(
    file: DocumentInput,
    sheetName?: string,
    signal?: AbortSignal
  ): Promise<{ artifact: OutputArtifact; rowCount: number; colCount: number }> {
    if (signal?.aborted) {
      throw new CancelledError();
    }
    if (!file.bytes || file.bytes.byteLength === 0) {
      throw new InvalidFileError('Berkas CSV/JSON kosong dan tidak dapat dikonversi.');
    }

    const text = new TextDecoder('utf-8').decode(file.bytes);
    const trimmed = text.trim();
    const isJson =
      file.name.toLowerCase().endsWith('.json') ||
      file.mimeType.toLowerCase().includes('json') ||
      trimmed.startsWith('[') ||
      trimmed.startsWith('{');

    const rows = isJson ? parseJsonToTable(text) : parseCsv(text);
    if (rows.length === 0) {
      throw new InvalidFileError('Tidak ditemukan baris data yang dapat ditulis ke Excel.');
    }

    if (signal?.aborted) {
      throw new CancelledError();
    }

    const baseName = stripExtension(file.name);
    const finalSheetName = (sheetName?.trim() || baseName || 'Data').slice(0, 31);

    try {
      const xlsxBytes = await this.xlsxEngine.generateXlsxFromSheets([
        { name: finalSheetName, rows },
      ]);
      if (signal?.aborted) {
        throw new CancelledError();
      }

      const colCount = Math.max(0, ...rows.map((r) => r.length));
      const artifact: OutputArtifact = {
        fileName: `${baseName}.xlsx`,
        mimeType: XLSX_MIME,
        bytes: xlsxBytes,
        sizeBytes: xlsxBytes.byteLength,
        pageCount: 1,
      };

      return {
        artifact,
        rowCount: rows.length,
        colCount,
      };
    } catch (error) {
      if (error instanceof DomainError) {
        throw error;
      }
      const message =
        error instanceof Error ? error.message : 'Gagal membuat berkas Excel (.xlsx).';
      throw new ConversionFailedError(message);
    }
  }

  public async excelToPdf(
    file: DocumentInput,
    options: ExcelToPdfOptions,
    signal?: AbortSignal
  ): Promise<OutputArtifact> {
    if (signal?.aborted) {
      throw new CancelledError();
    }

    const workbook = await this.inspectXlsx(file);
    if (signal?.aborted) {
      throw new CancelledError();
    }

    const baseName = stripExtension(file.name);

    try {
      const pdfBytes = await this.pdfEngine.tablesToPdf(
        baseName,
        workbook.sheets,
        options
      );
      if (signal?.aborted) {
        throw new CancelledError();
      }

      const pageCount = await this.pdfEngine.getPageCount(pdfBytes);

      return {
        fileName: `${baseName}.pdf`,
        mimeType: 'application/pdf',
        bytes: pdfBytes,
        sizeBytes: pdfBytes.byteLength,
        pageCount,
      };
    } catch (error) {
      if (error instanceof DomainError) {
        throw error;
      }
      const message =
        error instanceof Error ? error.message : 'Gagal mengonversi Excel ke PDF.';
      throw new ConversionFailedError(message);
    }
  }

  public async excelToWordOrHtml(
    file: DocumentInput,
    target: ExcelDocumentTarget,
    signal?: AbortSignal
  ): Promise<{ artifact: OutputArtifact; previewText?: string; sheetCount: number }> {
    if (signal?.aborted) {
      throw new CancelledError();
    }
    if (!file.bytes || file.bytes.byteLength === 0) {
      throw new InvalidFileError('Berkas spreadsheet/data kosong dan tidak dapat diproses.');
    }

    const lowerName = file.name.toLowerCase();
    const lowerMime = (file.mimeType || '').toLowerCase();
    const baseName = stripExtension(file.name);

    let sheets: ExcelSheetData[];
    if (lowerName.endsWith('.json') || lowerMime.includes('json')) {
      const text = new TextDecoder('utf-8').decode(file.bytes);
      const rows = parseJsonToTable(text);
      sheets = [{ name: baseName.slice(0, 31) || 'Data', rows }];
    } else if (lowerName.endsWith('.tsv') || lowerMime.includes('tab-separated')) {
      const text = new TextDecoder('utf-8').decode(file.bytes);
      const rows = parseTsv(text);
      if (rows.length === 0) {
        throw new InvalidFileError('Berkas TSV tidak memiliki baris data.');
      }
      sheets = [{ name: baseName.slice(0, 31) || 'Data', rows }];
    } else if (lowerName.endsWith('.csv') || lowerMime.includes('csv')) {
      const text = new TextDecoder('utf-8').decode(file.bytes);
      const rows = parseCsv(text);
      if (rows.length === 0) {
        throw new InvalidFileError('Berkas CSV tidak memiliki baris data.');
      }
      sheets = [{ name: baseName.slice(0, 31) || 'Data', rows }];
    } else {
      const workbook = await this.inspectXlsx(file);
      sheets = workbook.sheets;
    }

    if (signal?.aborted) {
      throw new CancelledError();
    }

    try {
      if (target === 'html') {
        const htmlText = sheetsToStandaloneHtml(baseName, sheets);
        const bytes = new TextEncoder().encode(htmlText);
        return {
          artifact: {
            fileName: `${baseName}.html`,
            mimeType: 'text/html;charset=utf-8',
            bytes,
            sizeBytes: bytes.byteLength,
            pageCount: sheets.length,
          },
          previewText: htmlText,
          sheetCount: sheets.length,
        };
      }

      if (!this.docxEngine) {
        throw new ConversionFailedError('Mesin ekspor Word (.docx) tidak tersedia.');
      }

      const pages: StructuredPage[] = sheets.map((sheet, idx) =>
        sheetToStructuredPage(sheet, idx + 1)
      );
      const docxBytes = await this.docxEngine.generateStructuredDocx(baseName, pages);
      if (signal?.aborted) {
        throw new CancelledError();
      }

      return {
        artifact: {
          fileName: `${baseName}.docx`,
          mimeType: DOCX_MIME,
          bytes: docxBytes,
          sizeBytes: docxBytes.byteLength,
          pageCount: sheets.length,
        },
        sheetCount: sheets.length,
      };
    } catch (error) {
      if (error instanceof DomainError) {
        throw error;
      }
      const message =
        error instanceof Error
          ? error.message
          : `Gagal mengonversi spreadsheet ke ${target.toUpperCase()}.`;
      throw new ConversionFailedError(message);
    }
  }

  public async mergeExcel(
    files: DocumentInput[],
    mode: ExcelMergeMode,
    outputName = 'LokiDocument-Excel-Gabungan.xlsx',
    signal?: AbortSignal
  ): Promise<OutputArtifact> {
    if (signal?.aborted) {
      throw new CancelledError();
    }
    if (files.length < 2) {
      throw new InvalidFileError(
        'Tambahkan minimal 2 berkas Excel (.xlsx) untuk digabungkan.'
      );
    }
    if (files.some((f) => f.bytes.byteLength === 0)) {
      throw new InvalidFileError(
        'Salah satu berkas Excel kosong dan tidak dapat digabungkan.'
      );
    }

    try {
      const workbooks: Array<{ fileName: string; data: ExcelWorkbookData }> = [];
      for (const file of files) {
        if (signal?.aborted) {
          throw new CancelledError();
        }
        const data = await this.inspectXlsx(file);
        workbooks.push({ fileName: file.name, data });
      }

      const outputSheets: ExcelSheetData[] = [];

      if (mode === 'separate-sheets') {
        const usedNames = new Set<string>();
        for (const wb of workbooks) {
          for (const sheet of wb.data.sheets) {
            const uniqueName = sanitizeSheetName(sheet.name, usedNames);
            outputSheets.push(
              sheet.cellStyles
                ? { name: uniqueName, rows: sheet.rows, cellStyles: sheet.cellStyles }
                : { name: uniqueName, rows: sheet.rows }
            );
          }
        }
      } else {
        const combinedRows: string[][] = [];
        let masterHeader: string[] | null = null;

        for (const wb of workbooks) {
          for (const sheet of wb.data.sheets) {
            if (sheet.rows.length === 0) {
              continue;
            }
            if (masterHeader === null) {
              masterHeader = sheet.rows[0];
              combinedRows.push(...sheet.rows);
            } else {
              const startIdx = rowsMatchHeader(masterHeader, sheet.rows[0]) ? 1 : 0;
              for (let r = startIdx; r < sheet.rows.length; r += 1) {
                combinedRows.push(sheet.rows[r]);
              }
            }
          }
        }

        outputSheets.push({
          name: 'Gabungan',
          rows: combinedRows.length > 0 ? combinedRows : [['']],
        });
      }

      if (signal?.aborted) {
        throw new CancelledError();
      }

      const mergedBytes = await this.xlsxEngine.generateXlsxFromSheets(outputSheets);
      const finalName = outputName.toLowerCase().endsWith('.xlsx')
        ? outputName
        : `${outputName}.xlsx`;

      return {
        fileName: finalName,
        mimeType: XLSX_MIME,
        bytes: mergedBytes,
        sizeBytes: mergedBytes.byteLength,
        pageCount: outputSheets.length,
      };
    } catch (error) {
      if (error instanceof DomainError) {
        throw error;
      }
      const message =
        error instanceof Error ? error.message : 'Gagal menggabungkan berkas Excel.';
      throw new ConversionFailedError(message);
    }
  }

  public async createSampleXlsx(): Promise<DocumentInput> {
    const sheets: ExcelSheetData[] = [
      {
        name: 'Laporan Penjualan',
        rows: [
          ['Kode', 'Produk', 'Kategori', 'Unit Terjual', 'Harga Satuan', 'Total (Rp)'],
          ['SKU-001', 'Kertas Folio 80gsm', 'Kertas', '120', '55000', '6600000'],
          ['SKU-002', 'Tinta Pigmen Hitam', 'Tinta', '45', '185000', '8325000'],
          ['SKU-003', 'Map Arsip Linen', 'Perlengkapan', '210', '14000', '2940000'],
          ['SKU-004', 'Jilid Spiral Kawat', 'Jasa Cetak', '80', '22000', '1760000'],
          ['Total', 'Ringkasan Kuartal I', '', '455', '', '19625000'],
        ],
      },
      {
        name: 'Inventaris Gudang',
        rows: [
          ['SKU', 'Nama Barang', 'Lokasi Rak', 'Stok Awal', 'Stok Akhir', 'Status'],
          ['SKU-001', 'Kertas Folio 80gsm', 'Rak A-01', '300', '180', 'Aman'],
          ['SKU-002', 'Tinta Pigmen Hitam', 'Rak B-04', '60', '15', 'Pesan Ulang'],
          ['SKU-003', 'Map Arsip Linen', 'Rak C-02', '500', '290', 'Aman'],
          ['SKU-004', 'Jilid Spiral Kawat', 'Rak D-01', '150', '70', 'Aman'],
        ],
      },
    ];

    const bytes = await this.xlsxEngine.generateXlsxFromSheets(sheets);
    return {
      id: `sample-xlsx-${Date.now()}`,
      name: 'Contoh-Laporan-LokiDocument.xlsx',
      mimeType: XLSX_MIME,
      bytes,
      sizeBytes: bytes.byteLength,
    };
  }
}
