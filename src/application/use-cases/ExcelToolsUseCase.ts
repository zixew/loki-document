import type { DocumentInput, OutputArtifact } from '@/domain/entities/Document';
import type {
  CsvDelimiter,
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
import type { IPdfEngine, IXlsxEngine } from '@/domain/ports/Engines';
import {
  parseCsv,
  parseJsonToTable,
  serializeCsv,
  serializeTableToJson,
} from '../services/CsvJsonParser';

const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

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

export class ExcelToolsUseCase {
  private readonly xlsxEngine: IXlsxEngine;
  private readonly pdfEngine: IPdfEngine;

  constructor(xlsxEngine: IXlsxEngine, pdfEngine: IPdfEngine) {
    this.xlsxEngine = xlsxEngine;
    this.pdfEngine = pdfEngine;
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
            outputSheets.push({
              name: uniqueName,
              rows: sheet.rows,
            });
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
