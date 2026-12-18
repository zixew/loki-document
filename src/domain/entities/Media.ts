import type { OutputArtifact } from './Document';

export type VideoResolution = 'original' | '1080' | '720' | '480' | '360';
export type VideoFps = 'original' | '30' | '24' | '15';
export type VideoCodec = 'h264' | 'vp9';
export type VideoAudioBitrate = '64' | '96' | '128' | '192' | 'original';
export type VideoPreset = 'fast' | 'medium' | 'slow';

export interface VideoCompressOptions {
  /** Constant rate factor, 18 (best quality) to 35 (smallest). */
  crf: number;
  resolution: VideoResolution;
  fps: VideoFps;
  codec: VideoCodec;
  audioBitrate: VideoAudioBitrate;
  removeAudio: boolean;
  preset: VideoPreset;
  targetSizeKb?: number;
  targetVideoBitrateKbps?: number;
  targetAudioBitrateKbps?: number;
}

export type VideoContainer = 'mp4' | 'webm' | 'mov' | 'mkv' | 'avi';

export interface VideoConvertOptions {
  target: VideoContainer;
}

export interface VideoTrimOptions {
  startSec: number;
  endSec: number;
  /** Precise re-encodes for frame accuracy; otherwise stream copy on keyframes. */
  precise: boolean;
}

export type AudioExportFormat = 'mp3' | 'wav' | 'm4a' | 'ogg';
export type AudioExportBitrate = '64' | '128' | '192' | '256' | '320';

export interface VideoToAudioOptions {
  format: AudioExportFormat;
  bitrate: AudioExportBitrate;
}

export const MAX_GIF_DURATION_SEC = 30;

export interface VideoToGifOptions {
  startSec: number;
  durationSec: number;
  fps: 8 | 10 | 12 | 15;
  widthPx: 320 | 480 | 640 | 800;
}

export type VideoRotation = 0 | 90 | 180 | 270;

export interface VideoTransformOptions {
  resolution: VideoResolution;
  rotate: VideoRotation;
  flipH: boolean;
  flipV: boolean;
}

export type AudioCompressFormat = 'mp3' | 'm4a' | 'ogg';

export interface AudioCompressOptions {
  format: AudioCompressFormat;
  bitrate: '48' | '64' | '96' | '128' | '192';
  mono: boolean;
  sampleRate: 'original' | '22050' | '44100';
  targetSizeKb?: number;
  targetAudioBitrateKbps?: number;
}

export type AudioConvertFormat = 'mp3' | 'wav' | 'm4a' | 'ogg' | 'flac';
export type AudioConvertBitrate = '64' | '128' | '192' | '256' | '320';

export interface AudioConvertOptions {
  format: AudioConvertFormat;
  bitrate: AudioConvertBitrate;
  sampleRate: 'original' | '22050' | '44100' | '48000';
  mono: boolean;
}

export type VideoFrameFormat = 'png' | 'jpg' | 'webp';

export const MAX_EXTRACTED_FRAMES = 20;

export interface VideoToFramesOptions {
  mode: 'single' | 'interval';
  format: VideoFrameFormat;
  timestampSec?: number;
  intervalSec?: number;
  maxFrames?: number;
}

export interface VideoFramesResult {
  primaryArtifact: OutputArtifact;
  individualArtifacts: OutputArtifact[];
  frameCount: number;
}

/** Options for operations that take no tunables (mute, merge). */
export type NoMediaOptions = Record<string, never>;

export interface MediaProgress {
  /** 0 to 1. */
  ratio: number;
  stage: string;
}

export interface MediaProbeResult {
  durationSec: number;
  width?: number;
  height?: number;
}

/** Raw engine output before the use case names and measures it. */
export interface MediaEngineOutput {
  bytes: Uint8Array;
  mimeType: string;
  extension: string;
}

export interface MediaStats {
  originalBytes: number;
  outputBytes: number;
  savedBytes: number;
  savedPercent: number;
  targetSizeBytes?: number;
  targetSizeMet?: boolean;
}

export interface MediaResult {
  artifact: OutputArtifact;
  stats: MediaStats;
}

export function calculateMediaStats(
  originalBytes: number,
  outputBytes: number,
  targetSizeBytes?: number
): MediaStats {
  const original = Math.max(0, Math.round(originalBytes));
  const output = Math.max(0, Math.round(outputBytes));
  const targetMeta =
    targetSizeBytes !== undefined && Number.isFinite(targetSizeBytes) && targetSizeBytes > 0
      ? {
          targetSizeBytes: Math.round(targetSizeBytes),
          targetSizeMet: output <= Math.round(targetSizeBytes),
        }
      : {};
  const diff = original - output;
  if (original === 0 || diff <= 0) {
    return {
      originalBytes: original,
      outputBytes: output,
      savedBytes: 0,
      savedPercent: 0,
      ...targetMeta,
    };
  }
  return {
    originalBytes: original,
    outputBytes: output,
    savedBytes: diff,
    savedPercent: Math.round((diff / original) * 1000) / 10,
    ...targetMeta,
  };
}

const CONTAINER_OVERHEAD_FACTOR = 0.94;
const MIN_VIDEO_BITRATE_KBPS = 64;
const MIN_AUDIO_BITRATE_KBPS = 32;

export function computeTargetBitrates(
  targetSizeKb: number,
  durationSec: number,
  removeAudio: boolean,
  requestedAudioKbps: number
): { videoBitrateKbps: number; audioBitrateKbps: number } {
  const safeDuration =
    Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 30;
  const safeTargetKb = Math.max(1, targetSizeKb);
  const totalKbps = (safeTargetKb * 1024 * 8 * CONTAINER_OVERHEAD_FACTOR) / 1000 / safeDuration;

  if (removeAudio) {
    return {
      videoBitrateKbps: Math.max(MIN_VIDEO_BITRATE_KBPS, Math.floor(totalKbps)),
      audioBitrateKbps: 0,
    };
  }

  const reqAudio =
    Number.isFinite(requestedAudioKbps) && requestedAudioKbps > 0
      ? requestedAudioKbps
      : 128;
  const audioBitrateKbps = Math.max(
    MIN_AUDIO_BITRATE_KBPS,
    Math.min(Math.round(reqAudio), Math.floor(totalKbps * 0.25))
  );
  const videoBitrateKbps = Math.max(
    MIN_VIDEO_BITRATE_KBPS,
    Math.floor(totalKbps - audioBitrateKbps)
  );

  return { videoBitrateKbps, audioBitrateKbps };
}
