import type {
  YouTubeDownloadRequest,
  YouTubeDownloadResult,
  YouTubeMetadata,
} from '../entities/YouTubeMedia';

export interface IYouTubeGateway {
  fetchMetadata(url: string, signal?: AbortSignal): Promise<YouTubeMetadata>;
  requestDownload(
    request: YouTubeDownloadRequest,
    signal?: AbortSignal
  ): Promise<YouTubeDownloadResult>;
}
