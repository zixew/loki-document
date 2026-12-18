import { describe, expect, it, vi } from 'vitest';
import { YouTubeUrlParser } from '@/application/services/YouTubeUrlParser';
import { FetchYouTubeMetadataUseCase } from '@/application/use-cases/FetchYouTubeMetadataUseCase';
import { RequestYouTubeDownloadUseCase } from '@/application/use-cases/RequestYouTubeDownloadUseCase';
import type {
  YouTubeDownloadRequest,
  YouTubeDownloadResult,
  YouTubeMetadata,
} from '@/domain/entities/YouTubeMedia';
import { InvalidFileError } from '@/domain/errors/DomainError';
import type { IYouTubeGateway } from '@/domain/ports/YouTubePort';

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
            : `video.${req.videoContainer ?? 'mp4'}`,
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
  it('validates trim timestamps and forwards normalized request on happy path', async () => {
    const gateway = createMockGateway();
    const useCase = new RequestYouTubeDownloadUseCase(gateway);

    const result = await useCase.execute({
      url: 'https://www.youtube.com/shorts/dQw4w9WgXcQ',
      mode: 'mp3',
      audioFormat: 'mp3',
      audioBitrate: '320',
      includeMetadata: true,
      trimStart: '00:15',
      trimEnd: '01:45',
    });

    expect(gateway.requestDownload).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        mode: 'mp3',
        audioFormat: 'mp3',
        audioBitrate: '320',
        trimStart: '00:15',
        trimEnd: '01:45',
      }),
      undefined
    );
    expect(result.downloadUrl).toBe('https://cdn.example.com/stream/audio.mp3');
  });

  it('rejects malformed trim formats or trimEnd <= trimStart', async () => {
    const gateway = createMockGateway();
    const useCase = new RequestYouTubeDownloadUseCase(gateway);

    await expect(
      useCase.execute({
        url: 'https://youtu.be/dQw4w9WgXcQ',
        mode: 'mp3',
        trimStart: 'abc',
      })
    ).rejects.toThrow(InvalidFileError);

    await expect(
      useCase.execute({
        url: 'https://youtu.be/dQw4w9WgXcQ',
        mode: 'mp3',
        trimStart: '02:00',
        trimEnd: '01:30',
      })
    ).rejects.toThrow(InvalidFileError);

    await expect(
      useCase.execute({
        url: 'https://youtu.be/dQw4w9WgXcQ',
        mode: 'mp3',
        trimStart: '01:00',
        trimEnd: '01:00',
      })
    ).rejects.toThrow(InvalidFileError);

    expect(gateway.requestDownload).not.toHaveBeenCalled();
  });
});
