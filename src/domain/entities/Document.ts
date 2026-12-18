export type ConversionFormat =
  | 'pdf-to-docx'
  | 'pdf-to-xlsx'
  | 'pdf-to-png'
  | 'pdf-to-jpg'
  | 'pdf-to-webp'
  | 'images-to-pdf'
  | 'text-to-pdf';

export type PdfTextExportFormat = 'txt' | 'md' | 'html';

export type ExtendedConversionFormat =
  | ConversionFormat
  | 'pdf-to-txt'
  | 'pdf-to-md'
  | 'pdf-to-html';

export type DocxLayoutMode = 'structured' | 'exact-visual';

export interface PositionedTextItem {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  isBold: boolean;
  isItalic: boolean;
}

export interface PdfVectorLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface PdfFilledRect {
  x: number;
  y: number;
  width: number;
  height: number;
  /** 6-char uppercase hex without '#', e.g. 'FF0000' */
  colorHex: string;
}

export interface PdfEmbeddedImage {
  x: number;
  y: number;
  width: number;
  height: number;
  pngBytes: Uint8Array;
  widthPx: number;
  heightPx: number;
}

export interface TableCellStyle {
  bgHex?: string;
  textHex?: string;
  bold?: boolean;
  align?: 'left' | 'center' | 'right';
}

export interface PageLayoutData {
  pageWidth: number;
  pageHeight: number;
  items: PositionedTextItem[];
  vectorLines?: PdfVectorLine[];
  filledRects?: PdfFilledRect[];
  embeddedImages?: PdfEmbeddedImage[];
  fallbackImageBytes?: Uint8Array;
  fallbackImageWidth?: number;
  fallbackImageHeight?: number;
}

export interface TableRowData {
  cells: string[];
  isHeader: boolean;
  isTotal: boolean;
  cellStyles?: TableCellStyle[];
}

export interface TabbedTextSegment {
  text: string;
  xPt: number;
  isBold?: boolean;
  isItalic?: boolean;
}

export type CompositeRowColumn =
  | {
      kind: 'image';
      imageBytes: Uint8Array;
      widthPt: number;
      heightPt: number;
      widthPct: number;
      align: 'left' | 'center' | 'right';
    }
  | {
      kind: 'text';
      widthPct: number;
      align: 'left' | 'center' | 'right';
      lines: Array<{
        text: string;
        isBold?: boolean;
        isItalic?: boolean;
        fontSizePt?: number;
        colorHex?: string;
      }>;
    };

export type StructuredBlock =
  | {
      kind: 'heading';
      level: 1 | 2 | 3;
      text: string;
      fontSizePt?: number;
      colorHex?: string;
      align?: 'left' | 'center' | 'right';
    }
  | {
      kind: 'paragraph';
      text: string;
      isBold?: boolean;
      isItalic?: boolean;
      align?: 'left' | 'center' | 'right';
      fontSizePt?: number;
      colorHex?: string;
      indentLeftPt?: number;
      tabSegments?: TabbedTextSegment[];
    }
  | {
      kind: 'table';
      rows: TableRowData[];
      columnWidthsPct: number[];
      columnAligns: ('left' | 'center' | 'right')[];
      fontSizePt?: number;
      hasExplicitBorders?: boolean;
      borderless?: boolean;
    }
  | {
      kind: 'inline-image';
      imageBytes: Uint8Array;
      widthPt: number;
      heightPt: number;
      align?: 'left' | 'center' | 'right';
    }
  | {
      kind: 'image-row';
      images: Array<{
        imageBytes: Uint8Array;
        widthPt: number;
        heightPt: number;
        align: 'left' | 'center' | 'right';
        widthPct?: number;
      }>;
    }
  | {
      kind: 'composite-row';
      columns: CompositeRowColumn[];
    }
  | {
      kind: 'page-image';
      imageBytes: Uint8Array;
      widthPx: number;
      heightPx: number;
    };

export interface StructuredPage {
  pageNumber: number;
  blocks: StructuredBlock[];
}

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
  format: ExtendedConversionFormat;
  dpi: DpiOption;
  ocrMode: OcrMode;
  ocrLanguage: OcrLanguage;
  docxLayoutMode?: DocxLayoutMode;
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

export type PdfFontFamily = 'helvetica' | 'times' | 'courier';

export type PdfAnnotationType =
  | 'text'
  | 'text-edit'
  | 'highlight'
  | 'underline'
  | 'strikethrough'
  | 'draw'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'arrow'
  | 'whiteout'
  | 'note'
  | 'image'
  | 'signature';

export interface PdfEditableTextItem {
  id: string;
  /** Normalized 0..1 bounding box from top-left */
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  fontSize: number;
  fontFamily: PdfFontFamily;
  isBold: boolean;
  isItalic: boolean;
}

export interface PdfEditableImageItem {
  id: string;
  /** Normalized 0..1 bounding box from top-left */
  x: number;
  y: number;
  width: number;
  height: number;
  imageDataUrl: string;
}

export interface PdfEditablePageElements {
  textItems: PdfEditableTextItem[];
  imageItems: PdfEditableImageItem[];
}

export interface PdfAnnotation {
  id: string;
  pageId: string;
  type: PdfAnnotationType;
  /** Normalized 0..1 coordinates from top-left of the page */
  x: number;
  y: number;
  width?: number;
  height?: number;
  /** Normalized 0..1 end coordinates for line/arrow */
  x2?: number;
  y2?: number;
  /** Normalized 0..1 points for freehand draw */
  points?: Array<{ x: number; y: number }>;
  text?: string;
  /** Normalized 0..1 bounding box of original PDF text to cover on export */
  originalRect?: { x: number; y: number; width: number; height: number };
  /** Hex fill used to cover original text or whiteout/redact (e.g. '#FFFFFF' or '#111111') */
  coverColorHex?: string;
  fontSize?: number;
  fontFamily?: PdfFontFamily;
  isBold?: boolean;
  isItalic?: boolean;
  color?: AnnotationColor;
  /** Optional custom hex color (e.g. '#111111', '#D92D20') */
  colorHex?: string;
  highlightColor?: HighlightColor;
  strokeWidth?: number;
  fillColorHex?: string;
  opacity?: number;
  /** Data URL (image/png or image/jpeg) for image stamps or hand-drawn signatures */
  imageDataUrl?: string;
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
