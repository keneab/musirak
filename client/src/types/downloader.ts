export interface SongResult {
  type: 'song';
  id: string;
  title: string;
  thumbnail: string;
  duration: string | null;
  sizeBytes: number | null;
  sizeFormatted: string | null;
}

export interface PlaylistResult {
  type: 'playlist';
  id: string;
  title: string;
  thumbnails: string[];
  trackCount: number | null;
  seedVideoId?: string | null;
}

export type SearchResultItem = SongResult | PlaylistResult;

export interface SearchResponse {
  items: SearchResultItem[];
  hasMore: boolean;
}

export interface ResolvedVideo {
  id: string;
  title: string;
  thumbnail: string;
  duration: string | null;
  sizeBytes: number | null;
  sizeFormatted: string | null;
}

export interface PlaylistTrack {
  id: string;
  title: string;
  thumbnail: string;
  duration: string | null;
  sizeBytes?: number | null;
  sizeFormatted: string | null;
}

export interface PlaylistDetails {
  id: string;
  title: string;
  tracks: PlaylistTrack[];
}

export interface PlaylistSizeEvent {
  id: string;
  sizeBytes: number | null;
  sizeFormatted: string | null;
}

export interface DownloadTrackInput {
  id: string;
  title: string;
}

export type ParsedYouTubeUrl =
  | { kind: 'video'; url: string }
  | { kind: 'playlist'; playlistId: string; url: string };
