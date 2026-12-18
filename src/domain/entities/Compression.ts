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
  targetSizeKb?: number;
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
  targetSizeKb?: number;
}

export interface CompressionStats {
  originalBytes: number;
  compressedBytes: number;
  savedBytes: number;
  savedPercent: number;
  alreadyOptimal: boolean;
  targetSizeBytes?: number;
  targetSizeMet?: boolean;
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
  compressedBytes: number,
  targetSizeBytes?: number
): CompressionStats {
  const safeOriginal = Math.max(0, Math.round(originalBytes));
  const safeCompressed = Math.max(0, Math.round(compressedBytes));
  const targetMeta =
    targetSizeBytes !== undefined && Number.isFinite(targetSizeBytes) && targetSizeBytes > 0
      ? {
          targetSizeBytes: Math.round(targetSizeBytes),
          targetSizeMet: safeCompressed <= Math.round(targetSizeBytes),
        }
      : {};

  if (safeOriginal === 0) {
    return {
      originalBytes: 0,
      compressedBytes: safeCompressed,
      savedBytes: 0,
      savedPercent: 0,
      alreadyOptimal: true,
      ...targetMeta,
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
      ...targetMeta,
    };
  }

  const savedPercent = Math.round((diff / safeOriginal) * 1000) / 10;
  return {
    originalBytes: safeOriginal,
    compressedBytes: safeCompressed,
    savedBytes: diff,
    savedPercent,
    alreadyOptimal: false,
    ...targetMeta,
  };
}

export type OfficeMaxImageWidth = 'original' | '2000' | '1600' | '1200' | '1080' | '800' | '720';

export type OfficeDocumentKind = 'docx' | 'xlsx';

export interface OfficeCompressionOptions {
  /** JPEG/WebP quality in percent, 30 to 95. */
  imageQuality: number;
  maxImageWidth: OfficeMaxImageWidth;
  stripMetadata: boolean;
  removeThumbnail: boolean;
  targetSizeKb?: number;
}

export interface OfficeCompressionEngineOutput {
  bytes: Uint8Array;
  imagesTotal: number;
  imagesRecompressed: number;
}

export interface OfficeCompressionResult {
  artifact: OutputArtifact;
  stats: CompressionStats;
  keptOriginalBytes: boolean;
  imagesTotal: number;
  imagesRecompressed: number;
}
