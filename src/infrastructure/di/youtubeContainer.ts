import { FetchYouTubePlaylistUseCase } from '@/application/use-cases/FetchYouTubePlaylistUseCase';
import { HttpYouTubeGateway } from '../youtube/HttpYouTubeGateway';

const youtubePlaylistGateway = new HttpYouTubeGateway();

export const fetchYouTubePlaylistUseCase = new FetchYouTubePlaylistUseCase(
  youtubePlaylistGateway
);
