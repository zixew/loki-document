import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_YOUTUBE_BULK_ITEMS,
  YouTubeUrlParser,
} from '@/application/services/YouTubeUrlParser';
import { FetchYouTubeMetadataUseCase } from '@/application/use-cases/FetchYouTubeMetadataUseCase';
import { FetchYouTubePlaylistUseCase } from '@/application/use-cases/FetchYouTubePlaylistUseCase';
import { RequestYouTubeDownloadUseCase } from '@/application/use-cases/RequestYouTubeDownloadUseCase';
import type {
  YouTubeDownloadRequest,
  YouTubeDownloadResult,
  YouTubeMetadata,
  YouTubePlaylistResult,
} from '@/domain/entities/YouTubeMedia';
import { DomainError, InvalidFileError } from '@/domain/errors/DomainError';
import type { IYouTubeGateway } from '@/domain/ports/YouTubePort';
import { HttpYouTubeGateway } from '@/infrastructure/youtube/HttpYouTubeGateway';

function createMockGateway(): IYouTubeGateway {
  return {
    fetchMetadata: vi.fn(async (url: string): Promise<YouTubeMetadata> => {
      const videoId = YouTubeUrlParser.extractVideoId(url);
      return {
        videoId,
        url,
        title: `Contoh Video Musik ${videoId}`,
        authorName: 'Kanal Resmi',
        thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      };
    }),
    fetchPlaylist: vi.fn(
      async (playlistId: string): Promise<YouTubePlaylistResult> => ({
        playlistId,
        playlistTitle: 'Daftar Putar Pilihan',
        items: [
          {
            videoId: 'dQw4w9WgXcQ',
            url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            title: 'Lagu Pertama',
            authorName: 'Kanal A',
            thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
          },
          {
            videoId: '9bZkp7q19f0',
            url: 'https://www.youtube.com/watch?v=9bZkp7q19f0',
            title: 'Lagu Kedua',
            authorName: 'Kanal B',
            thumbnailUrl: 'https://i.ytimg.com/vi/9bZkp7q19f0/hqdefault.jpg',
          },
        ],
      })
    ),
    requestDownload: vi.fn(
      async (req: YouTubeDownloadRequest): Promise<YouTubeDownloadResult> => ({
        downloadUrl: 'https://cdn.example.com/stream/audio.mp3',
        filename:
          req.mode === 'mp3'
            ? `audio.${req.audioFormat ?? 'mp3'}`
            : 'video.mp4',
        mode: req.mode,
        qualityLabel:
          req.mode === 'mp3'
            ? `${(req.audioFormat ?? 'mp3').toUpperCase()} ${req.audioBitrate ?? '192'} kbps`
            : `${req.videoResolution ?? '1080'}p MP4`,
      })
    ),
  };
}

describe('YouTubeUrlParser', () => {
  it('extracts 11-character video IDs from standard watch, youtu.be, shorts, and music URLs', () => {
    expect(
      YouTubeUrlParser.extractVideoId(
        'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s'
      )
    ).toBe('dQw4w9WgXcQ');

    expect(
      YouTubeUrlParser.extractVideoId('https://youtu.be/aBcDeFgHiJ1?si=xyz')
    ).toBe('aBcDeFgHiJ1');

    expect(
      YouTubeUrlParser.extractVideoId(
        'https://www.youtube.com/shorts/9bZkp7q19f0'
      )
    ).toBe('9bZkp7q19f0');

    expect(
      YouTubeUrlParser.extractVideoId(
        'https://music.youtube.com/watch?v=kJQP7kiw5Fk'
      )
    ).toBe('kJQP7kiw5Fk');
  });

  it('rejects empty, non-YouTube, or malformed video ID URLs with InvalidFileError', () => {
    expect(() => YouTubeUrlParser.extractVideoId('')).toThrow(InvalidFileError);
    expect(() =>
      YouTubeUrlParser.extractVideoId('https://vimeo.com/123456789')
    ).toThrow(InvalidFileError);
    expect(() =>
      YouTubeUrlParser.extractVideoId('https://www.youtube.com/watch?v=short')
    ).toThrow(InvalidFileError);
    expect(() =>
      YouTubeUrlParser.extractVideoId('https://www.youtube.com/channel/UC123')
    ).toThrow(InvalidFileError);
  });

  it('extracts valid playlist IDs from playlist and watch URLs', () => {
    expect(
      YouTubeUrlParser.extractPlaylistId(
        'https://www.youtube.com/playlist?list=PL1234567890abcdef'
      )
    ).toBe('PL1234567890abcdef');

    expect(
      YouTubeUrlParser.extractPlaylistId(
        'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=RDdQw4w9WgXcQ'
      )
    ).toBe('RDdQw4w9WgXcQ');

    expect(
      YouTubeUrlParser.extractPlaylistId(
        'https://music.youtube.com/playlist?list=OLAK5uy_k1234567890'
      )
    ).toBe('OLAK5uy_k1234567890');

    expect(
      YouTubeUrlParser.extractPlaylistId(
        'https://vimeo.com/playlist?list=PL1234567890abcdef'
      )
    ).toBeNull();

    expect(
      YouTubeUrlParser.extractPlaylistId(
        'https://www.youtube.com/playlist?list=short'
      )
    ).toBeNull();
  });

  it('parses bulk input for single playlist URL, deduplicated multi-link lists, invalid lines, and max 25 cap', () => {
    expect(
      YouTubeUrlParser.parseBulkInput(
        'https://www.youtube.com/playlist?list=PL1234567890abcdef'
      )
    ).toEqual({
      kind: 'playlist',
      playlistId: 'PL1234567890abcdef',
    });

    const multiResult = YouTubeUrlParser.parseBulkInput(`
      https://www.youtube.com/watch?v=dQw4w9WgXcQ
      https://youtu.be/dQw4w9WgXcQ
      https://www.youtube.com/shorts/9bZkp7q19f0, not-a-valid-link
      https://example.com/nope
    `);

    expect(multiResult).toEqual({
      kind: 'videos',
      urls: [
        'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        'https://www.youtube.com/watch?v=9bZkp7q19f0',
      ],
      invalidLines: ['not-a-valid-link', 'https://example.com/nope'],
    });

    const thirtyLinks = Array.from({ length: 30 }, (_, i) => {
      const id = `vid${String(i).padStart(8, '0')}`;
      return `https://youtu.be/${id}`;
    }).join('\n');

    const capped = YouTubeUrlParser.parseBulkInput(thirtyLinks);
    expect(capped.kind).toBe('videos');
    if (capped.kind === 'videos') {
      expect(capped.urls).toHaveLength(MAX_YOUTUBE_BULK_ITEMS);
      expect(capped.invalidLines).toHaveLength(0);
    }

    expect(() => YouTubeUrlParser.parseBulkInput('   \n  ')).toThrow(
      InvalidFileError
    );
  });
});

describe('FetchYouTubePlaylistUseCase', () => {
  it('fetches playlist items via gateway.fetchPlaylist for a playlist URL', async () => {
    const gateway = createMockGateway();
    const useCase = new FetchYouTubePlaylistUseCase(gateway);

    const result = await useCase.execute(
      'https://www.youtube.com/playlist?list=PL1234567890abcdef'
    );

    expect(gateway.fetchPlaylist).toHaveBeenCalledWith(
      'PL1234567890abcdef',
      undefined
    );
    expect(gateway.fetchMetadata).not.toHaveBeenCalled();
    expect(result.kind).toBe('playlist');
    expect(result.playlistId).toBe('PL1234567890abcdef');
    expect(result.playlistTitle).toBe('Daftar Putar Pilihan');
    expect(result.items).toHaveLength(2);
  });

  it('fetches metadata for multi-link input, deduplicates, and reports invalid lines and partial failures', async () => {
    const gateway = createMockGateway();
    vi.mocked(gateway.fetchMetadata).mockImplementation(async (url) => {
      if (url.includes('kJQP7kiw5Fk')) {
        throw new DomainError('YOUTUBE_VIDEO_UNAVAILABLE', 'Video privat.');
      }
      const videoId = YouTubeUrlParser.extractVideoId(url);
      return {
        videoId,
        url,
        title: `Judul ${videoId}`,
        authorName: 'Kanal',
        thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      };
    });

    const useCase = new FetchYouTubePlaylistUseCase(gateway);
    const result = await useCase.execute(
      [
        'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        'https://youtu.be/dQw4w9WgXcQ',
        'https://www.youtube.com/watch?v=kJQP7kiw5Fk',
        'https://www.youtube.com/shorts/9bZkp7q19f0',
        'https://invalid.example/xyz',
      ].join('\n')
    );

    expect(gateway.fetchPlaylist).not.toHaveBeenCalled();
    expect(gateway.fetchMetadata).toHaveBeenCalledTimes(3);
    expect(result.kind).toBe('videos');
    expect(result.items.map((item) => item.videoId)).toEqual([
      'dQw4w9WgXcQ',
      '9bZkp7q19f0',
    ]);
    expect(result.failedItems).toEqual([
      {
        url: 'https://www.youtube.com/watch?v=kJQP7kiw5Fk',
        reason: 'Video privat.',
      },
    ]);
    expect(result.invalidLines).toEqual(['https://invalid.example/xyz']);
  });

  it('throws InvalidFileError when multi-link input has zero valid YouTube URLs', async () => {
    const gateway = createMockGateway();
    const useCase = new FetchYouTubePlaylistUseCase(gateway);

    await expect(
      useCase.execute('https://example.com/a\nhttps://example.com/b')
    ).rejects.toThrow(InvalidFileError);
    expect(gateway.fetchMetadata).not.toHaveBeenCalled();
  });
});

describe('FetchYouTubeMetadataUseCase', () => {
  it('normalizes short URLs and fetches metadata via gateway', async () => {
    const gateway = createMockGateway();
    const useCase = new FetchYouTubeMetadataUseCase(gateway);

    const result = await useCase.execute('https://youtu.be/dQw4w9WgXcQ');

    expect(gateway.fetchMetadata).toHaveBeenCalledWith(
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      undefined
    );
    expect(result.videoId).toBe('dQw4w9WgXcQ');
    expect(result.title).toBe('Contoh Video Musik dQw4w9WgXcQ');
  });

  it('throws InvalidFileError without calling gateway on invalid URL', async () => {
    const gateway = createMockGateway();
    const useCase = new FetchYouTubeMetadataUseCase(gateway);

    await expect(useCase.execute('https://example.com/video')).rejects.toThrow(
      InvalidFileError
    );
    expect(gateway.fetchMetadata).not.toHaveBeenCalled();
  });
});

describe('RequestYouTubeDownloadUseCase', () => {
  it('normalizes YouTube URLs and forwards supported download settings', async () => {
    const gateway = createMockGateway();
    const useCase = new RequestYouTubeDownloadUseCase(gateway);

    const result = await useCase.execute({
      url: 'https://www.youtube.com/shorts/dQw4w9WgXcQ',
      mode: 'mp3',
      audioFormat: 'mp3',
      audioBitrate: '320',
      includeMetadata: true,
    });

    expect(gateway.requestDownload).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        mode: 'mp3',
        audioFormat: 'mp3',
        audioBitrate: '320',
        includeMetadata: true,
      }),
      undefined
    );
    expect(result.downloadUrl).toBe('https://cdn.example.com/stream/audio.mp3');
  });

  it('rejects invalid YouTube URLs before calling gateway', async () => {
    const gateway = createMockGateway();
    const useCase = new RequestYouTubeDownloadUseCase(gateway);

    await expect(
      useCase.execute({
        url: 'https://example.com/not-youtube',
        mode: 'mp4',
        videoResolution: '1080',
        videoCodec: 'h264',
        muteAudio: false,
      })
    ).rejects.toThrow(InvalidFileError);

    expect(gateway.requestDownload).not.toHaveBeenCalled();
  });
});

describe('HttpYouTubeGateway security validation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects javascript: downloadUrl responses with INVALID_DOWNLOAD_URL DomainError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            ok: true,
            downloadUrl: 'javascript:alert(1)',
            filename: 'evil.mp3',
            mode: 'mp3',
            qualityLabel: 'MP3 192 kbps',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
    );

    const gateway = new HttpYouTubeGateway('/api/youtube');
    await expect(
      gateway.requestDownload({
        url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        mode: 'mp3',
      })
    ).rejects.toMatchObject({
      code: 'INVALID_DOWNLOAD_URL',
    });

    await expect(
      gateway.requestDownload({
        url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        mode: 'mp3',
      })
    ).rejects.toBeInstanceOf(DomainError);
  });
});
