import type { YouTubeMetadata } from '@/domain/entities/YouTubeMedia';
import {
  CancelledError,
  DomainError,
  InvalidFileError,
} from '@/domain/errors/DomainError';
import type { IYouTubeGateway } from '@/domain/ports/YouTubePort';
import { YouTubeUrlParser } from '../services/YouTubeUrlParser';

const METADATA_BATCH_SIZE = 3;

export interface FetchYouTubeBulkResult {
  kind: 'playlist' | 'videos';
  playlistId?: string;
  playlistTitle: string;
  items: YouTubeMetadata[];
  failedItems: Array<{ url: string; reason: string }>;
  invalidLines: string[];
}

export class FetchYouTubePlaylistUseCase {
  constructor(private readonly gateway: IYouTubeGateway) {}

  public async execute(
    rawInput: string,
    signal?: AbortSignal
  ): Promise<FetchYouTubeBulkResult> {
    if (signal?.aborted) {
      throw new CancelledError();
    }

    const parsed = YouTubeUrlParser.parseBulkInput(rawInput);

    if (parsed.kind === 'playlist') {
      const playlist = await this.gateway.fetchPlaylist(
        parsed.playlistId,
        signal
      );

      if (playlist.items.length === 0) {
        throw new DomainError(
          'EMPTY_PLAYLIST',
          'Playlist YouTube tidak memiliki video publik yang dapat dimuat.'
        );
      }

      return {
        kind: 'playlist',
        playlistId: playlist.playlistId,
        playlistTitle: playlist.playlistTitle,
        items: playlist.items,
        failedItems: [],
        invalidLines: [],
      };
    }

    if (parsed.urls.length === 0) {
      throw new InvalidFileError(
        'Tidak ada tautan video YouTube yang valid ditemukan. Periksa kembali daftar tautan Anda.'
      );
    }

    const items: YouTubeMetadata[] = [];
    const failedItems: Array<{ url: string; reason: string }> = [];

    for (let i = 0; i < parsed.urls.length; i += METADATA_BATCH_SIZE) {
      if (signal?.aborted) {
        throw new CancelledError();
      }

      const batch = parsed.urls.slice(i, i + METADATA_BATCH_SIZE);
      const batchOutcomes = await Promise.all(
        batch.map(async (url) => {
          try {
            const metadata = await this.gateway.fetchMetadata(url, signal);
            return { ok: true as const, metadata };
          } catch (error) {
            if (error instanceof CancelledError) {
              throw error;
            }
            const reason =
              error instanceof Error && error.message
                ? error.message
                : 'Gagal mengambil informasi video.';
            return { ok: false as const, url, reason };
          }
        })
      );

      for (const outcome of batchOutcomes) {
        if (outcome.ok) {
          items.push(outcome.metadata);
        } else {
          failedItems.push({ url: outcome.url, reason: outcome.reason });
        }
      }
    }

    if (items.length === 0 && failedItems.length > 0) {
      throw new DomainError('BULK_METADATA_FAILED', failedItems[0].reason);
    }

    return {
      kind: 'videos',
      playlistTitle: `Daftar Tautan (${items.length} video)`,
      items,
      failedItems,
      invalidLines: parsed.invalidLines,
    };
  }
}
