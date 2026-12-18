import { afterEach, describe, expect, it, vi } from 'vitest';
import { YouTubeUrlParser } from '@/application/services/YouTubeUrlParser';
import { FetchYouTubeMetadataUseCase } from '@/application/use-cases/FetchYouTubeMetadataUseCase';
import { RequestYouTubeDownloadUseCase } from '@/application/use-cases/RequestYouTubeDownloadUseCase';
import type {
  YouTubeDownloadRequest,
  YouTubeDownloadResult,
  YouTubeMetadata,
} from '@/domain/entities/YouTubeMedia';
import { DomainError, InvalidFileError } from '@/domain/errors/DomainError';
import type { IYouTubeGateway } from '@/domain/ports/YouTubePort';
import { HttpYouTubeGateway } from '@/infrastructure/youtube/HttpYouTubeGateway';

function createMockGateway(): IYouTubeGateway {
  return {
    fetchMetadata: vi.fn(async (url: string): Promise<YouTubeMetadata> => ({
      videoId: 'dQw4w9WgXcQ',
      url,
      title: 'Contoh Video Musik',
      authorName: 'Kanal Resmi',
      thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    })),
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
    expect(result.title).toBe('Contoh Video Musik');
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
