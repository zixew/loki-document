import type { TableCellStyle } from './Document';

export type WordExportTarget = 'txt' | 'md' | 'html';

export type WordSourceKind = 'md' | 'txt' | 'html' | 'rtf';

export type ExcelExportTarget = 'csv' | 'tsv' | 'json';

export type ExcelDocumentTarget = 'docx' | 'html';

export type CsvDelimiter = ',' | ';';

export type ExcelMergeMode = 'separate-sheets' | 'single-sheet';

export interface ExcelSheetData {
  name: string;
  rows: string[][];
  cellStyles?: TableCellStyle[][];
}

export interface ExcelWorkbookData {
  sheets: ExcelSheetData[];
}

export interface ExcelToPdfOptions {
  pageSize: 'a4' | 'letter';
  orientation: 'portrait' | 'landscape';
}
