import type { YouTubeBulkParseResult } from '@/domain/entities/YouTubeMedia';
import { InvalidFileError } from '@/domain/errors/DomainError';

const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID_PATTERN = /^[A-Za-z0-9_-]{10,64}$/;
export const MAX_YOUTUBE_BULK_ITEMS = 25;
const ALLOWED_WATCH_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
]);
const ALLOWED_SHORT_HOSTS = new Set(['youtu.be', 'www.youtu.be']);

export class YouTubeUrlParser {
  public static extractVideoId(rawUrl: string): string {
    const trimmed = rawUrl.trim();
    if (!trimmed) {
      throw new InvalidFileError(
        'Masukkan tautan YouTube terlebih dahulu sebelum melanjutkan.'
      );
    }

    const withProtocol = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;

    let parsed: URL;
    try {
      parsed = new URL(withProtocol);
    } catch {
      throw new InvalidFileError(
        'Format tautan YouTube tidak valid. Contoh: https://www.youtube.com/watch?v=dQw4w9WgXcQ'
      );
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new InvalidFileError(
        'Tautan YouTube harus menggunakan protokol http atau https.'
      );
    }

    const host = parsed.hostname.toLowerCase();
    const segments = parsed.pathname.split('/').filter(Boolean);
    let candidate = '';

    if (ALLOWED_SHORT_HOSTS.has(host)) {
      candidate = segments[0] ?? '';
    } else if (ALLOWED_WATCH_HOSTS.has(host)) {
      if (segments[0] === 'watch') {
        candidate = parsed.searchParams.get('v') ?? '';
      } else if (segments[0] === 'shorts' && host !== 'music.youtube.com') {
        candidate = segments[1] ?? '';
      }
    } else {
      throw new InvalidFileError(
        'Tautan harus berasal dari domain YouTube (youtube.com, youtu.be, atau music.youtube.com).'
      );
    }

    if (!VIDEO_ID_PATTERN.test(candidate)) {
      throw new InvalidFileError(
        'ID video YouTube tidak ditemukan atau tidak valid (harus 11 karakter).'
      );
    }

    return candidate;
  }

  public static normalizeWatchUrl(rawUrl: string): string {
    const videoId = YouTubeUrlParser.extractVideoId(rawUrl);
    return `https://www.youtube.com/watch?v=${videoId}`;
  }

  public static extractPlaylistId(raw: string): string | null {
    const trimmed = raw.trim();
    if (!trimmed) {
      return null;
    }

    const withProtocol = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;

    let parsed: URL;
    try {
      parsed = new URL(withProtocol);
    } catch {
      return null;
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }

    const host = parsed.hostname.toLowerCase();
    if (!ALLOWED_WATCH_HOSTS.has(host) && !ALLOWED_SHORT_HOSTS.has(host)) {
      return null;
    }

    const candidate = parsed.searchParams.get('list') ?? '';
    return PLAYLIST_ID_PATTERN.test(candidate) ? candidate : null;
  }

  public static parseBulkInput(rawText: string): YouTubeBulkParseResult {
    const tokens = rawText
      .split(/[\r\n,\s]+/)
      .map((item) => item.trim())
      .filter(Boolean);

    if (tokens.length === 0) {
      throw new InvalidFileError(
        'Masukkan minimal satu tautan video atau tautan playlist YouTube.'
      );
    }

    if (tokens.length === 1) {
      const playlistId = YouTubeUrlParser.extractPlaylistId(tokens[0]);
      if (playlistId) {
        return { kind: 'playlist', playlistId };
      }
    }

    const seenIds = new Set<string>();
    const urls: string[] = [];
    const invalidLines: string[] = [];

    for (const token of tokens) {
      try {
        const videoId = YouTubeUrlParser.extractVideoId(token);
        if (!seenIds.has(videoId) && urls.length < MAX_YOUTUBE_BULK_ITEMS) {
          seenIds.add(videoId);
          urls.push(`https://www.youtube.com/watch?v=${videoId}`);
        }
      } catch {
        invalidLines.push(token);
      }
    }

    return { kind: 'videos', urls, invalidLines };
  }

  public static parseTimestampToSeconds(
    rawTimestamp: string,
    fieldLabel: string
  ): number {
    const trimmed = rawTimestamp.trim();
    const parts = trimmed.split(':');

    if (parts.length !== 2 && parts.length !== 3) {
      throw new InvalidFileError(
        `Format waktu ${fieldLabel} tidak valid. Gunakan MM:SS atau HH:MM:SS (contoh 01:30).`
      );
    }

    if (parts.some((part) => !/^\d{1,2}$/.test(part))) {
      throw new InvalidFileError(
        `Format waktu ${fieldLabel} harus berupa angka MM:SS atau HH:MM:SS.`
      );
    }

    const nums = parts.map((part) => Number(part));
    if (parts.length === 2) {
      const [minutes, seconds] = nums;
      if (seconds >= 60) {
        throw new InvalidFileError(
          `Detik pada waktu ${fieldLabel} harus di bawah 60.`
        );
      }
      return minutes * 60 + seconds;
    }

    const [hours, minutes, seconds] = nums;
    if (minutes >= 60 || seconds >= 60) {
      throw new InvalidFileError(
        `Menit dan detik pada waktu ${fieldLabel} harus di bawah 60.`
      );
    }
    return hours * 3600 + minutes * 60 + seconds;
  }
}
