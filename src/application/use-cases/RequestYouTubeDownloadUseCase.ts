import type {
  YouTubeDownloadRequest,
  YouTubeDownloadResult,
} from '@/domain/entities/YouTubeMedia';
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

    return this.gateway.requestDownload(
      {
        ...request,
        url: normalizedUrl,
      },
      signal
    );
  }
}
