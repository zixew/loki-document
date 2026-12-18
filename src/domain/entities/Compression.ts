import type { OutputArtifact } from './Document';

export type CompressionToolMode = 'pdf' | 'image';

export type PdfCompressionPreset = 'low' | 'recommended' | 'extreme' | 'custom';

export type PdfCompressionEngineMode = 'structure' | 'raster';

export type PdfCompressionDpi = 72 | 96 | 120 | 150 | 200 | 300;

export interface PdfCompressionOptions {
  preset: PdfCompressionPreset;
  engineMode: PdfCompressionEngineMode;
  dpi: PdfCompressionDpi;
  jpegQuality: number;
  grayscale: boolean;
  stripMetadata: boolean;
}

export const PDF_COMPRESSION_PRESETS: Record<
  Exclude<PdfCompressionPreset, 'custom'>,
  Omit<PdfCompressionOptions, 'preset'>
> = {
  low: {
    engineMode: 'structure',
    dpi: 200,
    jpegQuality: 0.88,
    grayscale: false,
    stripMetadata: false,
  },
  recommended: {
    engineMode: 'raster',
    dpi: 150,
    jpegQuality: 0.78,
    grayscale: false,
    stripMetadata: true,
  },
  extreme: {
    engineMode: 'raster',
    dpi: 96,
    jpegQuality: 0.52,
    grayscale: false,
    stripMetadata: true,
  },
};

export type ImageCompressionFormat = 'original' | 'webp' | 'jpg' | 'png';

export type ImageResizePreset = 'original' | '1920' | '1280' | '800' | 'custom';

export interface ImageCompressionOptions {
  outputFormat: ImageCompressionFormat;
  quality: number;
  resizePreset: ImageResizePreset;
  customWidth?: number;
  customHeight?: number;
  lockAspectRatio: boolean;
  grayscale: boolean;
}

export interface CompressionStats {
  originalBytes: number;
  compressedBytes: number;
  savedBytes: number;
  savedPercent: number;
  alreadyOptimal: boolean;
}

export interface CompressedImageOutput {
  bytes: Uint8Array;
  mimeType: string;
  extension: 'png' | 'jpg' | 'webp';
  width: number;
  height: number;
}

export interface CompressedImageItemResult {
  originalName: string;
  artifact: OutputArtifact;
  stats: CompressionStats;
  width: number;
  height: number;
}

export interface PdfCompressionResult {
  artifact: OutputArtifact;
  stats: CompressionStats;
  usedEngineMode: PdfCompressionEngineMode;
  keptOriginalBytes: boolean;
}

export interface ImageBatchCompressionResult {
  primaryArtifact: OutputArtifact;
  individualArtifacts: OutputArtifact[];
  items: CompressedImageItemResult[];
  totalStats: CompressionStats;
}

export function calculateCompressionStats(
  originalBytes: number,
  compressedBytes: number
): CompressionStats {
  const safeOriginal = Math.max(0, Math.round(originalBytes));
  const safeCompressed = Math.max(0, Math.round(compressedBytes));

  if (safeOriginal === 0) {
    return {
      originalBytes: 0,
      compressedBytes: safeCompressed,
      savedBytes: 0,
      savedPercent: 0,
      alreadyOptimal: true,
    };
  }

  const diff = safeOriginal - safeCompressed;
  if (diff <= 0) {
    return {
      originalBytes: safeOriginal,
      compressedBytes: safeCompressed,
      savedBytes: 0,
      savedPercent: 0,
      alreadyOptimal: true,
    };
  }

  const savedPercent = Math.round((diff / safeOriginal) * 1000) / 10;
  return {
    originalBytes: safeOriginal,
    compressedBytes: safeCompressed,
    savedBytes: diff,
    savedPercent,
    alreadyOptimal: false,
  };
}
