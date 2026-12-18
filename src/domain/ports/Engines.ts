import type {
  ArchiveEntry,
  DpiOption,
  ImageExportFormat,
  ImageInputItem,
  ImageToPdfOptions,
  OcrLanguage,
  PdfAnnotation,
  PdfPageItem,
  SplitRange,
  TextToPdfOptions,
} from '../entities/Document';

export interface IPdfEngine {
  getPageCount(bytes: Uint8Array): Promise<number>;
  extractTextPerPage(bytes: Uint8Array): Promise<string[]>;
  renderPageToImage(
    bytes: Uint8Array,
    pageIndex: number,
    format: ImageExportFormat,
    dpi: DpiOption,
    quality?: number
  ): Promise<Uint8Array>;
  renderPageThumbnail(
    bytes: Uint8Array,
    pageIndex: number,
    maxWidth: number
  ): Promise<string>;
  imagesToPdf(
    images: ImageInputItem[],
    options?: ImageToPdfOptions
  ): Promise<Uint8Array>;
  textToPdf(
    title: string,
    paragraphs: string[],
    options?: TextToPdfOptions
  ): Promise<Uint8Array>;
  applyEditsAndExport(
    sourceBytes: Uint8Array,
    pages: PdfPageItem[],
    annotations: PdfAnnotation[]
  ): Promise<Uint8Array>;
  mergePdfs(files: Uint8Array[]): Promise<Uint8Array>;
  splitPdf(bytes: Uint8Array, ranges: SplitRange[]): Promise<Uint8Array[]>;
}

export interface IOcrEngine {
  recognize(
    imageBytes: Uint8Array,
    language: OcrLanguage,
    onProgress?: (progress0to1: number) => void,
    signal?: AbortSignal
  ): Promise<string>;
}

export interface IDocxEngine {
  generateDocx(title: string, pagesText: string[]): Promise<Uint8Array>;
  extractTextFromDocx(bytes: Uint8Array): Promise<string>;
}

export interface IArchiveEngine {
  createZip(entries: ArchiveEntry[]): Promise<Uint8Array>;
}
