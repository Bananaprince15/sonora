export type RepeatMode = 'off' | 'one' | 'all';
export type PlaybackStatus = 'stopped' | 'playing' | 'paused' | 'buffering';
export type AlbumType = 'album' | 'single' | 'ep' | 'compilation' | 'live';

export interface Track {
  id: string;
  providerId: string;
  externalId?: string | null;
  albumId?: string | null;
  artistId?: string | null;
  title: string;
  artistName: string;
  albumTitle: string;
  trackNumber?: number | null;
  discNumber: number;
  durationMs: number;
  releaseYear?: number | null;
  genre?: string | null;
  sampleRate?: number | null;
  bitDepth?: number | null;
  bitrateKbps?: number | null;
  codec?: string | null;
  artworkPath?: string | null;
  sourceUri: string;
  fullDurationMs?: number;
  isPreview?: boolean;
  youtubeVideoId?: string | null;
  youtubeCandidates?: string[];
  previewFallbackUri?: string | null;
  youtubeTried?: boolean;
  matchedRemoteId?: string | null;
  fallbackStreams?: { url: string; mimeType?: string | null; bitrateKbps?: number | null }[];
  liked: boolean;
  playCount: number;
  dateAdded: string;
}

export interface Artist {
  id: string;
  providerId: string;
  name: string;
  biography: string;
  artworkPath?: string | null;
  monthlyListeners?: number | null;
  genres: string[];
  followed: boolean;
}

export interface Album {
  id: string;
  providerId: string;
  artistId?: string | null;
  artistName: string;
  title: string;
  albumType: AlbumType;
  releaseDate?: string | null;
  releaseYear?: number | null;
  genre?: string | null;
  artworkPath?: string | null;
  dominantColor?: string | null;
  totalTracks: number;
  totalDurationMs: number;
  saved: boolean;
}

export type SmartRuleField =
  | 'genre'
  | 'artist'
  | 'album'
  | 'release_year'
  | 'date_added'
  | 'play_count'
  | 'rating'
  | 'duration_ms'
  | 'liked';

export type SmartRuleOperator =
  | 'eq'
  | 'neq'
  | 'contains'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'in_last_days';

export interface SmartPlaylistRule {
  id: string;
  field: SmartRuleField;
  operator: SmartRuleOperator;
  value: string;
}

export interface Playlist {
  id: string;
  folderId?: string | null;
  name: string;
  description: string;
  artworkPath?: string | null;
  isPublic: boolean;
  isCollaborative: boolean;
  isSmart: boolean;
  trackCount: number;
  totalDurationMs: number;
  createdAt: string;
  updatedAt: string;
}

/** Canonical route identifiers for all 27 required SONORA pages (wired in Phase 2+). */
export type AppRoute =
  | 'home'
  | 'search'
  | 'library'
  | 'liked-songs'
  | 'recently-played'
  | 'albums'
  | 'artists'
  | 'playlists'
  | 'playlist-detail'
  | 'artist-detail'
  | 'album-detail'
  | 'track-detail'
  | 'queue'
  | 'lyrics'
  | 'downloads'
  | 'local-files'
  | 'podcasts'
  | 'audiobooks'
  | 'profile'
  | 'friends-activity'
  | 'equalizer'
  | 'settings-audio'
  | 'settings-general'
  | 'settings-privacy'
  | 'settings-account'
  | 'about'
  | 'update-center'
  | 'discover';
