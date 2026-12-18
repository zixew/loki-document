export type YouTubeMode = 'mp3' | 'mp4';

export type YouTubeAudioFormat = 'mp3' | 'm4a' | 'wav' | 'ogg';

export type YouTubeAudioBitrate = '64' | '128' | '192' | '256' | '320';

export type YouTubeVideoResolution =
  | '360'
  | '480'
  | '720'
  | '1080'
  | '1440'
  | '2160';

export type YouTubeVideoCodec = 'h264' | 'vp9' | 'av1';

export type YouTubeVideoContainer = 'mp4' | 'webm';

export interface YouTubeMetadata {
  videoId: string;
  url: string;
  title: string;
  authorName: string;
  thumbnailUrl: string;
}

export interface YouTubeDownloadRequest {
  url: string;
  mode: YouTubeMode;
  audioFormat?: YouTubeAudioFormat;
  audioBitrate?: YouTubeAudioBitrate;
  includeMetadata?: boolean;
  trimStart?: string;
  trimEnd?: string;
  videoResolution?: YouTubeVideoResolution;
  videoCodec?: YouTubeVideoCodec;
  videoContainer?: YouTubeVideoContainer;
  muteAudio?: boolean;
}

export interface YouTubeDownloadResult {
  downloadUrl: string;
  filename: string;
  mode: YouTubeMode;
  qualityLabel: string;
}
