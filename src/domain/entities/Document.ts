export type ConversionFormat =
  | 'pdf-to-docx'
  | 'pdf-to-png'
  | 'pdf-to-jpg'
  | 'pdf-to-webp'
  | 'images-to-pdf'
  | 'text-to-pdf';

export type ImageExportFormat = 'png' | 'jpg' | 'webp';

export type OcrMode = 'off' | 'auto' | 'force';

export type OcrLanguage = 'ind+eng' | 'ind' | 'eng';

export type DpiOption = 72 | 150 | 300;

export type ImageQualityOption = 0.6 | 0.82 | 0.95;

export type PageSizeOption = 'a4' | 'letter' | 'fit';

export type PageOrientationOption = 'portrait' | 'landscape';

export type PageMarginOption = 'none' | 'small' | 'large';

export type TextFontSizeOption = 10 | 11 | 12 | 14;

export interface ImageToPdfOptions {
  pageSize: PageSizeOption;
  orientation: PageOrientationOption;
  margin: PageMarginOption;
}

export interface TextToPdfOptions {
  pageSize: 'a4' | 'letter';
  margin: PageMarginOption;
  fontSize: TextFontSizeOption;
}

export type AnnotationColor = 'ink' | 'vermilion' | 'navy' | 'forest';

export type HighlightColor = 'amber' | 'mint' | 'sky' | 'rose';

export type ConversionStage = 'reading' | 'ocr' | 'transforming' | 'exporting';

export interface DocumentInput {
  id: string;
  name: string;
  mimeType: string;
  bytes: Uint8Array;
  sizeBytes: number;
}

export interface ProgressEvent {
  stage: ConversionStage;
  percent: number;
  message: string;
}

export interface OutputArtifact {
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
  sizeBytes: number;
  pageCount: number;
}

export interface ConversionRequest {
  inputs: DocumentInput[];
  format: ConversionFormat;
  dpi: DpiOption;
  ocrMode: OcrMode;
  ocrLanguage: OcrLanguage;
  imageQuality?: ImageQualityOption;
  imageToPdfOptions?: ImageToPdfOptions;
  textToPdfOptions?: TextToPdfOptions;
}

export interface ConversionResult {
  primaryArtifact: OutputArtifact;
  individualArtifacts: OutputArtifact[];
  usedOcrPages: number[];
}

export interface PdfPageItem {
  id: string;
  sourcePageIndex: number | null;
  rotation: number;
  thumbnailDataUrl: string | null;
  label: string;
}

export type PdfAnnotationType = 'text' | 'highlight' | 'signature';

export interface PdfAnnotation {
  id: string;
  pageId: string;
  type: PdfAnnotationType;
  /** Normalized 0..1 coordinates from top-left of the page */
  x: number;
  y: number;
  width?: number;
  height?: number;
  text?: string;
  fontSize?: number;
  color?: AnnotationColor;
  highlightColor?: HighlightColor;
  opacity?: number;
}

export interface SplitRange {
  startPage: number;
  endPage: number;
  label: string;
}

export interface SplitResult {
  primaryArtifact: OutputArtifact;
  individualArtifacts: OutputArtifact[];
}

export interface ImageInputItem {
  name: string;
  mimeType: string;
  bytes: Uint8Array;
}

export interface ArchiveEntry {
  fileName: string;
  bytes: Uint8Array;
}
