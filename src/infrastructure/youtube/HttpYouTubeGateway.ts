import type {
  YouTubeDownloadRequest,
  YouTubeDownloadResult,
  YouTubeMetadata,
  YouTubePlaylistResult,
} from '@/domain/entities/YouTubeMedia';
import { CancelledError, DomainError } from '@/domain/errors/DomainError';
import type { IYouTubeGateway } from '@/domain/ports/YouTubePort';

const DEFAULT_YOUTUBE_ENDPOINT =
  (typeof import.meta !== 'undefined' &&
    import.meta.env &&
    import.meta.env.VITE_YOUTUBE_API_URL) ||
  '/api/youtube';

function isSafeHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function buildFallbackQualityLabel(request: YouTubeDownloadRequest): string {
  if (request.mode === 'mp3') {
    const format = (request.audioFormat ?? 'mp3').toUpperCase();
    const bitrate = request.audioBitrate ?? '192';
    return `${format} ${bitrate} kbps`;
  }
  const resolution = request.videoResolution ?? '1080';
  const codec = (request.videoCodec ?? 'h264').toUpperCase();
  return `${resolution}p MP4 (${codec})${request.muteAudio ? ' Tanpa Suara' : ''}`;
}

export class HttpYouTubeGateway implements IYouTubeGateway {
  private readonly endpoint: string;

  constructor(endpoint = DEFAULT_YOUTUBE_ENDPOINT) {
    this.endpoint = endpoint;
  }

  public async fetchMetadata(
    url: string,
    signal?: AbortSignal
  ): Promise<YouTubeMetadata> {
    let response: Response;
    try {
      const target = `${this.endpoint}?url=${encodeURIComponent(url)}`;
      response = await fetch(target, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new CancelledError();
      }
      throw new DomainError(
        'NETWORK_ERROR',
        'Tidak dapat terhubung ke server metadata YouTube. Periksa koneksi internet Anda.'
      );
    }

    const parsed = await this.parseJsonSafe(response);

    if (!response.ok || !parsed.ok) {
      this.throwServerError(
        response.status,
        parsed,
        `Gagal mengambil informasi video YouTube (HTTP ${response.status}).`
      );
    }

    const videoId = String(parsed.videoId ?? '');
    const rawThumbnail = String(parsed.thumbnailUrl ?? '').trim();
    const thumbnailUrl = isSafeHttpUrl(rawThumbnail)
      ? rawThumbnail
      : videoId
      ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
      : '';

    return {
      videoId,
      url: String(parsed.url ?? url),
      title: String(parsed.title ?? ''),
      authorName: String(parsed.authorName ?? ''),
      thumbnailUrl,
    };
  }

  public async fetchPlaylist(
    playlistUrlOrId: string,
    signal?: AbortSignal
  ): Promise<YouTubePlaylistResult> {
    let response: Response;
    try {
      const target = `${this.endpoint}?playlist=${encodeURIComponent(playlistUrlOrId)}`;
      response = await fetch(target, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new CancelledError();
      }
      throw new DomainError(
        'NETWORK_ERROR',
        'Tidak dapat terhubung ke server playlist YouTube. Periksa koneksi internet Anda.'
      );
    }

    const parsed = await this.parseJsonSafe(response);

    if (!response.ok || !parsed.ok) {
      this.throwServerError(
        response.status,
        parsed,
        `Gagal mengambil daftar playlist YouTube (HTTP ${response.status}).`
      );
    }

    const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
    const items: YouTubeMetadata[] = [];

    for (const rawItem of rawItems) {
      if (!rawItem || typeof rawItem !== 'object') {
        continue;
      }
      const entry = rawItem as Record<string, unknown>;
      const videoId = String(entry.videoId ?? '').trim();
      if (!videoId) {
        continue;
      }
      const rawThumbnail = String(entry.thumbnailUrl ?? '').trim();
      const thumbnailUrl = isSafeHttpUrl(rawThumbnail)
        ? rawThumbnail
        : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

      items.push({
        videoId,
        url: String(entry.url ?? `https://www.youtube.com/watch?v=${videoId}`),
        title: String(entry.title ?? 'Video YouTube'),
        authorName: String(entry.authorName ?? 'Kanal YouTube'),
        thumbnailUrl,
      });
    }

    return {
      playlistId: String(parsed.playlistId ?? playlistUrlOrId),
      playlistTitle: String(parsed.playlistTitle ?? 'Playlist YouTube'),
      items,
    };
  }

  public async requestDownload(
    request: YouTubeDownloadRequest,
    signal?: AbortSignal
  ): Promise<YouTubeDownloadResult> {
    let response: Response;
    try {
      response = await fetch(this.endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(request),
        signal,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new CancelledError();
      }
      throw new DomainError(
        'NETWORK_ERROR',
        'Tidak dapat terhubung ke server unduh YouTube. Periksa koneksi internet Anda.'
      );
    }

    const parsed = await this.parseJsonSafe(response);

    if (!response.ok || !parsed.ok) {
      this.throwServerError(
        response.status,
        parsed,
        `Gagal memproses permintaan unduh YouTube (HTTP ${response.status}).`
      );
    }

    const downloadUrl = String(parsed.downloadUrl ?? '').trim();
    if (!downloadUrl) {
      throw new DomainError(
        'EMPTY_DOWNLOAD_URL',
        'Server tidak mengembalikan tautan unduhan yang valid.'
      );
    }

    if (!isSafeHttpUrl(downloadUrl)) {
      throw new DomainError(
        'INVALID_DOWNLOAD_URL',
        'Server mengembalikan tautan unduhan dengan protokol yang tidak aman.'
      );
    }

    const defaultExt =
      request.mode === 'mp3' ? request.audioFormat ?? 'mp3' : 'mp4';

    return {
      downloadUrl,
      filename: String(parsed.filename ?? `youtube-media.${defaultExt}`),
      mode: request.mode,
      qualityLabel:
        typeof parsed.qualityLabel === 'string' && parsed.qualityLabel.trim()
          ? parsed.qualityLabel
          : buildFallbackQualityLabel(request),
    };
  }

  private async parseJsonSafe(
    response: Response
  ): Promise<Record<string, unknown>> {
    try {
      return (await response.json()) as Record<string, unknown>;
    } catch {
      return {};
    }
  }

  private throwServerError(
    status: number,
    parsed: Record<string, unknown>,
    fallbackMessage: string
  ): never {
    const code =
      typeof parsed.code === 'string' ? parsed.code : `HTTP_${status || 500}`;
    const message =
      typeof parsed.error === 'string' && parsed.error.trim()
        ? parsed.error
        : fallbackMessage;
    throw new DomainError(code, message);
  }
}
