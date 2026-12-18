import type { OcrLanguage, OutputArtifact } from './Document';

export type ImageConvertTarget =
  | 'png'
  | 'jpg'
  | 'webp'
  | 'bmp'
  | 'ico'
  | 'pdf'
  | 'docx'
  | 'txt';

export type RasterImageTarget = 'png' | 'jpg' | 'webp' | 'bmp' | 'ico';

export type IcoSizeOption = 16 | 32 | 48 | 64 | 128 | 256;

export interface ImageConvertOptions {
  target: ImageConvertTarget;
  /** Quality 0.1 to 1.0 for lossy raster outputs (JPG, WebP). */
  quality?: number;
  /** Optional max width in pixels for resizing raster outputs. */
  maxWidth?: number;
  /** Background color hex used when flattening transparency (JPG, BMP). */
  backgroundColor?: string;
  /** Square icon dimension in pixels when target is 'ico'. */
  icoSize?: IcoSizeOption;
  /** OCR language when target is 'txt'. */
  ocrLanguage?: OcrLanguage;
}

export interface RasterConvertOptions {
  target: RasterImageTarget;
  quality?: number;
  maxWidth?: number;
  backgroundColor?: string;
  icoSize?: IcoSizeOption;
}

export interface ConvertedImageOutput {
  bytes: Uint8Array;
  mimeType: string;
  extension: string;
  width: number;
  height: number;
}

export interface ImageConvertResult {
  primaryArtifact: OutputArtifact;
  individualArtifacts: OutputArtifact[];
  previewText?: string;
}
