import type {
  YouTubeDownloadRequest,
  YouTubeDownloadResult,
  YouTubeMetadata,
  YouTubePlaylistResult,
} from '../entities/YouTubeMedia';

export interface IYouTubeGateway {
  fetchMetadata(url: string, signal?: AbortSignal): Promise<YouTubeMetadata>;
  fetchPlaylist(
    playlistUrlOrId: string,
    signal?: AbortSignal
  ): Promise<YouTubePlaylistResult>;
  requestDownload(
    request: YouTubeDownloadRequest,
    signal?: AbortSignal
  ): Promise<YouTubeDownloadResult>;
}
