import type { YouTubeMetadata } from '@/domain/entities/YouTubeMedia';
import type { IYouTubeGateway } from '@/domain/ports/YouTubePort';
import { YouTubeUrlParser } from '../services/YouTubeUrlParser';

export class FetchYouTubeMetadataUseCase {
  private readonly gateway: IYouTubeGateway;

  constructor(gateway: IYouTubeGateway) {
    this.gateway = gateway;
  }

  public async execute(
    rawUrl: string,
    signal?: AbortSignal
  ): Promise<YouTubeMetadata> {
    const normalizedUrl = YouTubeUrlParser.normalizeWatchUrl(rawUrl);
    return this.gateway.fetchMetadata(normalizedUrl, signal);
  }
}
