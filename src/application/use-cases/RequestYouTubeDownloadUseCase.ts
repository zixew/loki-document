import type {
  YouTubeDownloadRequest,
  YouTubeDownloadResult,
} from '@/domain/entities/YouTubeMedia';
import { InvalidFileError } from '@/domain/errors/DomainError';
import type { IYouTubeGateway } from '@/domain/ports/YouTubePort';
import { YouTubeUrlParser } from '../services/YouTubeUrlParser';

export class RequestYouTubeDownloadUseCase {
  private readonly gateway: IYouTubeGateway;

  constructor(gateway: IYouTubeGateway) {
    this.gateway = gateway;
  }

  public async execute(
    request: YouTubeDownloadRequest,
    signal?: AbortSignal
  ): Promise<YouTubeDownloadResult> {
    const normalizedUrl = YouTubeUrlParser.normalizeWatchUrl(request.url);
    const trimStart = request.trimStart?.trim() || undefined;
    const trimEnd = request.trimEnd?.trim() || undefined;

    let startSeconds: number | undefined;
    let endSeconds: number | undefined;

    if (trimStart) {
      startSeconds = YouTubeUrlParser.parseTimestampToSeconds(
        trimStart,
        'mulai'
      );
    }

    if (trimEnd) {
      endSeconds = YouTubeUrlParser.parseTimestampToSeconds(
        trimEnd,
        'selesai'
      );
    }

    if (
      startSeconds !== undefined &&
      endSeconds !== undefined &&
      endSeconds <= startSeconds
    ) {
      throw new InvalidFileError(
        'Waktu selesai potong durasi harus lebih besar daripada waktu mulai.'
      );
    }

    return this.gateway.requestDownload(
      {
        ...request,
        url: normalizedUrl,
        trimStart,
        trimEnd,
      },
      signal
    );
  }
}
