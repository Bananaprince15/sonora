import type { PlaybackStatus } from '@/types/domain';

export type SubsystemStage = 'active' | 'scheduled' | 'requires_configuration';
export type ProviderAvailability = 'ready' | 'unconfigured' | 'offline' | 'scheduled';

export interface SubsystemStatus {
  id: string;
  name: string;
  stage: SubsystemStage;
  phase: number;
  detail: string;
}

export interface AppInfo {
  name: string;
  version: string;
  platform: string;
  arch: string;
  dataDir: string;
  schemaVersion: string;
  currentPhase: number;
  startedAt: string;
}

export interface SystemHealth {
  status: string;
  uptimeSeconds: number;
  subsystems: SubsystemStatus[];
}

export interface ProviderDescriptor {
  id: string;
  name: string;
  category: string;
  requiresAuth: boolean;
  supportsOfflineDownload: boolean;
  availability: ProviderAvailability;
  description: string;
}

export interface PathValidationReport {
  normalizedPath: string;
  isSupportedAudio: boolean;
  existsOnDisk: boolean;
}

export interface DspSettingsIpc {
  eqEnabled: boolean;
  presetName: string;
  bandsDb: number[];
  preampDb: number;
  bassBoostDb: number;
  trebleBoostDb: number;
  balance: number;
  monoDownmix: boolean;
  normalizationEnabled: boolean;
  replaygainDb: number;
  crossfadeMs: number;
  gaplessEnabled: boolean;
}

export interface EqualizerPresetIpc {
  id: string;
  name: string;
  isBuiltin: boolean;
  bandsDb: number[];
  preampDb: number;
  bassBoostDb: number;
  trebleBoostDb: number;
}

export interface AudioDeviceIpc {
  id: string;
  name: string;
  isDefault: boolean;
}

export interface AudioProbeInfo {
  durationMs: number;
  sampleRate: number;
  channels: number;
  bitDepth?: number | null;
  codec: string;
  bitrateKbps?: number | null;
}

export interface PlaybackSnapshot {
  status: PlaybackStatus;
  currentPath?: string | null;
  positionMs: number;
  durationMs: number;
  volume: number;
  muted: boolean;
  playbackSpeed: number;
  selectedDeviceId: string;
  sampleRate?: number | null;
  channels?: number | null;
  codec?: string | null;
  outputActive: boolean;
  outputNote: string;
  dsp: DspSettingsIpc;
  trackEndedSeq: number;
}

export interface TrackRecordIpc {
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
  mood?: string | null;
  sampleRate?: number | null;
  bitDepth?: number | null;
  bitrateKbps?: number | null;
  codec?: string | null;
  replaygainTrackDb?: number | null;
  playCount: number;
  skipCount: number;
  rating: number;
  artworkPath?: string | null;
  sourceUri: string;
  dateAdded: string;
  liked: boolean;
  isMissing: boolean;
  isDuplicate: boolean;
}

export interface AlbumRecordIpc {
  id: string;
  providerId: string;
  artistId?: string | null;
  artistName: string;
  title: string;
  albumType: string;
  releaseDate?: string | null;
  releaseYear?: number | null;
  genre?: string | null;
  artworkPath?: string | null;
  totalTracks: number;
  totalDurationMs: number;
  saved: boolean;
}

export interface ArtistRecordIpc {
  id: string;
  providerId: string;
  name: string;
  biography: string;
  artworkPath?: string | null;
  monthlyListeners?: number | null;
  trackCount: number;
  albumCount: number;
  followed: boolean;
}

export interface LocalFolderRecordIpc {
  id: string;
  path: string;
  autoScan: boolean;
  lastScannedAt?: string | null;
  trackCount: number;
}

export interface ScanReportIpc {
  folderId?: string | null;
  folderPath: string;
  scannedFiles: number;
  indexedTracks: number;
  skippedFiles: number;
  missingFiles: number;
}

export interface PlaylistRecordIpc {
  id: string;
  folderId?: string | null;
  name: string;
  description: string;
  artworkPath?: string | null;
  isPublic: boolean;
  isCollaborative: boolean;
  isSmart: boolean;
  smartMatchAll: boolean;
  trackCount: number;
  totalDurationMs: number;
  createdAt: string;
  updatedAt: string;
}

export interface SmartRuleIpc {
  id: string;
  field: string;
  operator: string;
  value: string;
}

export interface SearchResultsIpc {
  query: string;
  tracks: TrackRecordIpc[];
  albums: AlbumRecordIpc[];
  artists: ArtistRecordIpc[];
  playlists: PlaylistRecordIpc[];
}

export interface PersistedPlaybackStateIpc {
  currentTrackId?: string | null;
  positionMs: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeatMode: string;
  playbackSpeed: number;
}

export interface LyricsRecordIpc {
  trackId: string;
  source: string;
  isSynced: boolean;
  isInstrumental: boolean;
  plainLyrics?: string | null;
  syncedLrc?: string | null;
  language?: string | null;
}

export interface LyricWordCue {
  text: string;
  startMs: number;
  endMs: number;
}

export interface LyricLineIpc {
  timeMs: number;
  text: string;
  words?: LyricWordCue[];
}

export interface PodcastSubscriptionIpc {
  id: string;
  feedUrl: string;
  title: string;
  author: string;
  description: string;
  artworkUrl?: string | null;
  episodeCount: number;
}

export interface PodcastEpisodeIpc {
  id: string;
  podcastId: string;
  title: string;
  description: string;
  audioUrl: string;
  durationMs: number;
  publishedAt?: string | null;
  positionMs: number;
  completed: boolean;
  localPath?: string | null;
}

export interface AudiobookRecordIpc {
  id: string;
  providerId: string;
  title: string;
  author: string;
  narrator: string;
  description: string;
  artworkPath?: string | null;
  totalDurationMs: number;
  currentChapterIndex: number;
  positionMs: number;
  completed: boolean;
}

export interface BookmarkRecordIpc {
  id: string;
  entityType: string;
  entityId: string;
  positionMs: number;
  note: string;
  createdAt: string;
}

export interface DownloadRecordIpc {
  id: string;
  entityType: string;
  entityId: string;
  sourceUrl: string;
  localPath: string;
  quality: string;
  status: string;
  bytesDownloaded: number;
  totalBytes: number;
  errorMessage?: string | null;
  createdAt: string;
}

export interface StorageUsageReportIpc {
  downloadDir: string;
  completedCount: number;
  totalBytes: number;
}

export interface RecommendationMixIpc {
  id: string;
  title: string;
  subtitle: string;
  bucket: string;
  tracks: TrackRecordIpc[];
}

export interface HomeRecommendationsIpc {
  dailyMixes: RecommendationMixIpc[];
  discoverTracks: TrackRecordIpc[];
  frequentlyPlayed: TrackRecordIpc[];
  recentlyAdded: TrackRecordIpc[];
  moodMixes: RecommendationMixIpc[];
}

export interface UserProfileIpc {
  id: string;
  username: string;
  email?: string | null;
  emailVerified: boolean;
  displayName: string;
  avatarPath?: string | null;
  bio: string;
  isGuest: boolean;
  privateListening: boolean;
  syncServerUrl?: string | null;
  followersCount: number;
  followingCount: number;
  createdAt: string;
}

export interface AuthSessionIpc {
  user: UserProfileIpc;
  sessionToken: string;
  expiresAt: string;
}

export interface UpdaterCheckReport {
  status: string;
  currentVersion: string;
  availableVersion?: string | null;
  message: string;
}

export interface RadioStationIpc {
  id: string;
  name: string;
  streamUrl: string;
  homepage: string;
  favicon?: string | null;
  country: string;
  tags: string;
  codec: string;
  bitrate: number;
  votes: number;
}

export interface SubsonicTrackIpc {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  streamUrl: string;
  coverArtUrl?: string | null;
  suffix?: string | null;
  bitRate?: number | null;
}

export interface ExternalTrackInputIpc {
  filePath: string;
  fileSizeBytes: number;
  fileHash?: string;
  title: string;
  artistName: string;
  albumTitle: string;
  trackNumber?: number | null;
  discNumber?: number;
  durationMs: number;
  releaseYear?: number | null;
  genre?: string | null;
  bitrateKbps?: number | null;
  codec?: string | null;
  artworkPath?: string | null;
}

export interface OnlineTrackIpc {
  id: string;
  providerId: string;
  providerName: string;
  title: string;
  artistName: string;
  albumTitle: string;
  durationMs: number;
  fullDurationMs?: number;
  artworkUrl?: string | null;
  streamUrl: string;
  previewUrl?: string | null;
  youtubeVideoId?: string | null;
  youtubeCandidates?: string[];
  genre?: string | null;
  isPreview: boolean;
  downloadable: boolean;
}

export interface YouTubeVideoMatchIpc {
  videoId: string;
  candidates: string[];
  title: string;
  channelTitle: string;
  thumbnailUrl: string;
}

export interface SonoraIpcError {
  code: string;
  message: string;
}

export type SonoraResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: SonoraIpcError };
