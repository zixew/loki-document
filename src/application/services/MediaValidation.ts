import type { DocumentInput } from '@/domain/entities/Document';
import {
  MAX_GIF_DURATION_SEC,
  type VideoCompressOptions,
} from '@/domain/entities/Media';
import { CancelledError, InvalidFileError } from '@/domain/errors/DomainError';
import { getExtension } from './FileNameHelper';

export const MAX_MEDIA_BYTES = 500 * 1024 * 1024;

export const VIDEO_EXTENSIONS: ReadonlySet<string> = new Set([
  'mp4',
  'mov',
  'mkv',
  'webm',
  'avi',
  'm4v',
]);

export const AUDIO_EXTENSIONS: ReadonlySet<string> = new Set([
  'mp3',
  'wav',
  'm4a',
  'ogg',
  'aac',
  'flac',
]);

const VIDEO_MIMES: ReadonlySet<string> = new Set([
  'video/mp4',
  'video/quicktime',
  'video/x-matroska',
  'video/webm',
  'video/x-msvideo',
  'video/avi',
  'video/msvideo',
  'video/x-m4v',
]);

const AUDIO_MIMES: ReadonlySet<string> = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/ogg',
  'audio/aac',
  'audio/x-aac',
  'audio/flac',
  'audio/x-flac',
]);

const GENERIC_MIMES: ReadonlySet<string> = new Set(['', 'application/octet-stream']);

export function checkMediaAbort(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new CancelledError();
  }
}

function assertMedia(
  input: DocumentInput,
  kind: 'video' | 'audio',
  extensions: ReadonlySet<string>,
  mimes: ReadonlySet<string>
): void {
  const label = kind === 'video' ? 'video' : 'audio';
  if (!input || !input.bytes || input.bytes.byteLength === 0) {
    throw new InvalidFileError(`Berkas ${label} kosong atau tidak dapat dibaca.`);
  }

  const ext = getExtension(input.name);
  if (!extensions.has(ext)) {
    throw new InvalidFileError(
      `Format "${input.name}" tidak didukung. Gunakan ${[...extensions]
        .map((e) => `.${e}`)
        .join(', ')}.`
    );
  }

  const mime = (input.mimeType ?? '').toLowerCase();
  if (!GENERIC_MIMES.has(mime) && !mimes.has(mime)) {
    throw new InvalidFileError(
      `Tipe berkas "${input.mimeType}" untuk "${input.name}" bukan ${label} yang didukung.`
    );
  }

  const size = input.sizeBytes || input.bytes.byteLength;
  if (size > MAX_MEDIA_BYTES) {
    const mb = (size / (1024 * 1024)).toFixed(1);
    throw new InvalidFileError(
      `Berkas "${input.name}" berukuran ${mb} MB. Batas pemrosesan di peramban adalah 500 MB.`
    );
  }
}

export function assertValidVideo(input: DocumentInput): void {
  assertMedia(input, 'video', VIDEO_EXTENSIONS, VIDEO_MIMES);
}

export function assertValidAudio(input: DocumentInput): void {
  assertMedia(input, 'audio', AUDIO_EXTENSIONS, AUDIO_MIMES);
}

export function assertMergeInputs(inputs: DocumentInput[]): void {
  if (!inputs || inputs.length < 2) {
    throw new InvalidFileError('Penggabungan video membutuhkan minimal 2 berkas.');
  }
  let total = 0;
  for (const input of inputs) {
    assertValidVideo(input);
    total += input.sizeBytes || input.bytes.byteLength;
  }
  if (total > MAX_MEDIA_BYTES) {
    throw new InvalidFileError(
      'Total ukuran berkas yang digabung melebihi batas 500 MB.'
    );
  }
}

export function assertTrimRange(
  startSec: number,
  endSec: number,
  durationSec: number
): void {
  if (!Number.isFinite(startSec) || !Number.isFinite(endSec)) {
    throw new InvalidFileError('Waktu mulai dan akhir harus berupa angka.');
  }
  if (startSec < 0) {
    throw new InvalidFileError('Waktu mulai tidak boleh negatif.');
  }
  if (endSec <= startSec) {
    throw new InvalidFileError('Waktu akhir harus lebih besar dari waktu mulai.');
  }
  if (durationSec > 0 && endSec > durationSec + 0.05) {
    throw new InvalidFileError(
      `Waktu akhir (${endSec}s) melebihi durasi video (${durationSec.toFixed(1)}s).`
    );
  }
}

export function assertGifRange(
  startSec: number,
  durationSec: number,
  videoDurationSec: number
): void {
  if (!Number.isFinite(startSec) || !Number.isFinite(durationSec)) {
    throw new InvalidFileError('Waktu mulai dan durasi GIF harus berupa angka.');
  }
  if (startSec < 0) {
    throw new InvalidFileError('Waktu mulai tidak boleh negatif.');
  }
  if (durationSec <= 0) {
    throw new InvalidFileError('Durasi GIF harus lebih dari 0 detik.');
  }
  if (durationSec > MAX_GIF_DURATION_SEC) {
    throw new InvalidFileError(
      `Durasi GIF maksimal ${MAX_GIF_DURATION_SEC} detik agar ukuran berkas tetap wajar.`
    );
  }
  if (videoDurationSec > 0 && startSec + durationSec > videoDurationSec + 0.05) {
    throw new InvalidFileError(
      `Rentang GIF melewati durasi video (${videoDurationSec.toFixed(1)}s).`
    );
  }
}

export function assertCompressOptions(options: VideoCompressOptions): void {
  if (
    !Number.isFinite(options.crf) ||
    options.crf < 18 ||
    options.crf > 35
  ) {
    throw new InvalidFileError('Nilai CRF harus berada di antara 18 dan 35.');
  }
}
