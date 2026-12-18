import type {
  CompressedImageOutput,
  ImageCompressionOptions,
  PdfCompressionOptions,
} from '../entities/Compression';
import type {
  OfficeCompressionEngineOutput,
  OfficeCompressionOptions,
  OfficeDocumentKind,
} from '../entities/Compression';
import type {
  ArchiveEntry,
  ImageExportFormat,
  ImageInputItem,
  ImageToPdfOptions,
  OcrLanguage,
  PageLayoutData,
  PdfAnnotation,
  PdfEmbeddedImage,
  PdfFilledRect,
  PdfPageItem,
  PdfVectorLine,
  SplitRange,
  StructuredPage,
  TextToPdfOptions,
} from '../entities/Document';
import type { DocumentInput } from '../entities/Document';
import type {
  ConvertedImageOutput,
  RasterConvertOptions,
} from '../entities/ImageTools';
import type {
  AudioCompressOptions,
  AudioConvertOptions,
  MediaEngineOutput,
  MediaProbeResult,
  MediaProgress,
  NoMediaOptions,
  VideoCompressOptions,
  VideoConvertOptions,
  VideoToAudioOptions,
  VideoToFramesOptions,
  VideoToGifOptions,
  VideoTransformOptions,
  VideoTrimOptions,
} from '../entities/Media';
import type {
  ExcelSheetData,
  ExcelToPdfOptions,
  ExcelWorkbookData,
} from '../entities/OfficeTools';

export interface RasterPageAnalysis {
  width: number;
  height: number;
  vectorLines: PdfVectorLine[];
  filledRects: PdfFilledRect[];
  embeddedImages: PdfEmbeddedImage[];
  ocrReadyPngBytes?: Uint8Array;
}

export interface IPdfEngine {
  getPageCount(bytes: Uint8Array): Promise<number>;
  extractTextPerPage(bytes: Uint8Array): Promise<string[]>;
  extractPositionedTextPerPage(bytes: Uint8Array): Promise<PageLayoutData[]>;
  renderPageToImage(
    bytes: Uint8Array,
    pageIndex: number,
    format: ImageExportFormat,
    dpi: number,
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
  structuredToPdf?(
    title: string,
    pages: StructuredPage[],
    options?: TextToPdfOptions
  ): Promise<Uint8Array>;
  tablesToPdf(
    title: string,
    sheets: ExcelSheetData[],
    options?: ExcelToPdfOptions
  ): Promise<Uint8Array>;
  applyEditsAndExport(
    sourceBytes: Uint8Array,
    pages: PdfPageItem[],
    annotations: PdfAnnotation[]
  ): Promise<Uint8Array>;
  mergePdfs(files: Uint8Array[]): Promise<Uint8Array>;
  splitPdf(bytes: Uint8Array, ranges: SplitRange[]): Promise<Uint8Array[]>;
  compressPdf(
    bytes: Uint8Array,
    options: PdfCompressionOptions,
    onProgress?: (progress0to1: number, message: string) => void,
    signal?: AbortSignal
  ): Promise<Uint8Array>;
  analyzeRasterPage?(pngBytes: Uint8Array): Promise<RasterPageAnalysis>;
}

export interface IImageCompressor {
  compressImage(
    image: ImageInputItem,
    options: ImageCompressionOptions
  ): Promise<CompressedImageOutput>;
}

export interface IImageConverter {
  convertRaster(
    image: ImageInputItem,
    options: RasterConvertOptions
  ): Promise<ConvertedImageOutput>;
  toPngForEmbedding(image: ImageInputItem): Promise<{
    bytes: Uint8Array;
    width: number;
    height: number;
  }>;
}

export interface IOcrEngine {
  recognize(
    imageBytes: Uint8Array,
    language: OcrLanguage,
    onProgress?: (progress0to1: number) => void,
    signal?: AbortSignal
  ): Promise<string>;
  recognizeWithLayout?(
    imageBytes: Uint8Array,
    language: OcrLanguage,
    onProgress?: (progress0to1: number) => void,
    signal?: AbortSignal
  ): Promise<PageLayoutData>;
}

export interface IDocxEngine {
  generateDocx(title: string, pagesText: string[]): Promise<Uint8Array>;
  generateStructuredDocx(title: string, pages: StructuredPage[]): Promise<Uint8Array>;
  extractTextFromDocx(bytes: Uint8Array): Promise<string>;
  extractHtmlFromDocx(bytes: Uint8Array): Promise<string>;
  generateDocxFromMarkdown(title: string, markdown: string): Promise<Uint8Array>;
  mergeDocxFiles(
    files: Array<{ name: string; bytes: Uint8Array }>,
    insertPageBreaks: boolean
  ): Promise<Uint8Array>;
}

export interface IXlsxEngine {
  generateXlsx(title: string, pages: StructuredPage[]): Promise<Uint8Array>;
  readXlsx(bytes: Uint8Array): Promise<ExcelWorkbookData>;
  generateXlsxFromSheets(sheets: ExcelSheetData[]): Promise<Uint8Array>;
}

export interface IArchiveEngine {
  createZip(entries: ArchiveEntry[]): Promise<Uint8Array>;
}

export type MediaProgressCallback = (progress: MediaProgress) => void;

export interface IMediaEngine {
  compressVideo(
    input: DocumentInput,
    options: VideoCompressOptions,
    onProgress?: MediaProgressCallback,
    signal?: AbortSignal
  ): Promise<MediaEngineOutput>;
  convertVideo(
    input: DocumentInput,
    options: VideoConvertOptions,
    onProgress?: MediaProgressCallback,
    signal?: AbortSignal
  ): Promise<MediaEngineOutput>;
  trimVideo(
    input: DocumentInput,
    options: VideoTrimOptions,
    onProgress?: MediaProgressCallback,
    signal?: AbortSignal
  ): Promise<MediaEngineOutput>;
  videoToAudio(
    input: DocumentInput,
    options: VideoToAudioOptions,
    onProgress?: MediaProgressCallback,
    signal?: AbortSignal
  ): Promise<MediaEngineOutput>;
  videoToGif(
    input: DocumentInput,
    options: VideoToGifOptions,
    onProgress?: MediaProgressCallback,
    signal?: AbortSignal
  ): Promise<MediaEngineOutput>;
  muteVideo(
    input: DocumentInput,
    options: NoMediaOptions,
    onProgress?: MediaProgressCallback,
    signal?: AbortSignal
  ): Promise<MediaEngineOutput>;
  transformVideo(
    input: DocumentInput,
    options: VideoTransformOptions,
    onProgress?: MediaProgressCallback,
    signal?: AbortSignal
  ): Promise<MediaEngineOutput>;
  mergeVideos(
    inputs: DocumentInput[],
    options: NoMediaOptions,
    onProgress?: MediaProgressCallback,
    signal?: AbortSignal
  ): Promise<MediaEngineOutput>;
  compressAudio(
    input: DocumentInput,
    options: AudioCompressOptions,
    onProgress?: MediaProgressCallback,
    signal?: AbortSignal
  ): Promise<MediaEngineOutput>;
  convertAudio(
    input: DocumentInput,
    options: AudioConvertOptions,
    onProgress?: MediaProgressCallback,
    signal?: AbortSignal
  ): Promise<MediaEngineOutput>;
  videoToFrames(
    input: DocumentInput,
    options: VideoToFramesOptions,
    onProgress?: MediaProgressCallback,
    signal?: AbortSignal
  ): Promise<MediaEngineOutput[]>;
  probe(bytes: Uint8Array, name: string): Promise<MediaProbeResult>;
}

export interface IOfficeCompressor {
  compressOoxml(
    bytes: Uint8Array,
    kind: OfficeDocumentKind,
    options: OfficeCompressionOptions,
    onProgress?: (progress0to1: number, message: string) => void,
    signal?: AbortSignal
  ): Promise<OfficeCompressionEngineOutput>;
}
