export type WordExportTarget = 'txt' | 'md' | 'html';

export type ExcelExportTarget = 'csv' | 'json';

export type CsvDelimiter = ',' | ';';

export type ExcelMergeMode = 'separate-sheets' | 'single-sheet';

export interface ExcelSheetData {
  name: string;
  rows: string[][];
}

export interface ExcelWorkbookData {
  sheets: ExcelSheetData[];
}

export interface ExcelToPdfOptions {
  pageSize: 'a4' | 'letter';
  orientation: 'portrait' | 'landscape';
}
