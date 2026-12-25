import { invoke } from '@tauri-apps/api/core';
import type {
  AlbumRecordIpc,
  AppInfo,
  ArtistRecordIpc,
  AudiobookRecordIpc,
  AudioDeviceIpc,
  AudioProbeInfo,
  AuthSessionIpc,
  BookmarkRecordIpc,
  DownloadRecordIpc,
  DspSettingsIpc,
  EqualizerPresetIpc,
  ExternalTrackInputIpc,
  HomeRecommendationsIpc,
  LocalFolderRecordIpc,
  LyricLineIpc,
  LyricsRecordIpc,
  OnlineTrackIpc,
  PathValidationReport,
  PersistedPlaybackStateIpc,
  PlaybackSnapshot,
  PlaylistRecordIpc,
  PodcastEpisodeIpc,
  PodcastSubscriptionIpc,
  ProviderDescriptor,
  RadioStationIpc,
  ScanReportIpc,
  SearchResultsIpc,
  SmartRuleIpc,
  SonoraIpcError,
  SonoraResult,
  StorageUsageReportIpc,
  SubsonicTrackIpc,
  SystemHealth,
  TrackRecordIpc,
  UpdaterCheckReport,
  UserProfileIpc,
  YouTubeVideoMatchIpc,
} from '@/types/ipc';

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && typeof window.__TAURI_INTERNALS__ !== 'undefined';
}

function normalizeError(err: unknown): SonoraIpcError {
  if (typeof err === 'object' && err !== null && 'code' in err && 'message' in err) {
    const typed = err as { code: unknown; message: unknown };
    return { code: String(typed.code), message: String(typed.message) };
  }
  if (err instanceof Error) {
    return { code: 'IPC_ERROR', message: err.message };
  }
  return { code: 'UNKNOWN_ERROR', message: String(err) };
}

export async function invokeSafe<T>(
  command: string,
  args?: Record<string, unknown>
): Promise<SonoraResult<T>> {
  if (!isTauriRuntime()) {
    return {
      ok: false,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message: `Command '${command}' requires the SONORA Tauri desktop runtime.`,
      },
    };
  }
  try {
    const data = await invoke<T>(command, args);
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: normalizeError(err) };
  }
}

export const tauriClient = {
  isDesktop: isTauriRuntime,
  // System
  getAppInfo: () => invokeSafe<AppInfo>('get_app_info'),
  getSystemHealth: () => invokeSafe<SystemHealth>('get_system_health'),
  getProviderRegistry: () => invokeSafe<ProviderDescriptor[]>('get_provider_registry'),
  validateAudioPath: (path: string) => invokeSafe<PathValidationReport>('validate_audio_path', { path }),
  pingBackend: () => invokeSafe<string>('ping_backend'),
  osMediaUpdateMetadata: (args: {
    title: string;
    artist: string;
    album: string;
    durationMs: number;
    isPlaying: boolean;
  }) => invokeSafe<void>('os_media_update_metadata', args),
  updaterCheck: () => invokeSafe<UpdaterCheckReport>('updater_check'),

  // Audio & DSP
  audioPlayFile: (path: string, replaygainDb?: number) =>
    invokeSafe<PlaybackSnapshot>('audio_play_file', { path, replaygainDb }),
  audioPreloadNext: (path: string) => invokeSafe<void>('audio_preload_next', { path }),
  audioPause: () => invokeSafe<PlaybackSnapshot>('audio_pause'),
  audioResume: () => invokeSafe<PlaybackSnapshot>('audio_resume'),
  audioStop: () => invokeSafe<PlaybackSnapshot>('audio_stop'),
  audioSeek: (positionMs: number) => invokeSafe<number>('audio_seek', { positionMs }),
  audioSetVolume: (volume: number) => invokeSafe<PlaybackSnapshot>('audio_set_volume', { volume }),
  audioSetMuted: (muted: boolean) => invokeSafe<PlaybackSnapshot>('audio_set_muted', { muted }),
  audioSetSpeed: (speed: number) => invokeSafe<PlaybackSnapshot>('audio_set_speed', { speed }),
  audioGetState: () => invokeSafe<PlaybackSnapshot>('audio_get_state'),
  audioListDevices: () => invokeSafe<AudioDeviceIpc[]>('audio_list_devices'),
  audioSetDevice: (deviceId: string) => invokeSafe<PlaybackSnapshot>('audio_set_device', { deviceId }),
  audioSetDsp: (dsp: DspSettingsIpc) => invokeSafe<PlaybackSnapshot>('audio_set_dsp', { dsp }),
  audioGetEqPresets: () => invokeSafe<EqualizerPresetIpc[]>('audio_get_eq_presets'),
  audioProbeFile: (path: string) => invokeSafe<AudioProbeInfo>('audio_probe_file', { path }),

  // Library & Scanner
  libraryAddFolder: (path: string, autoScan = true) =>
    invokeSafe<[LocalFolderRecordIpc, ScanReportIpc]>('library_add_folder', { path, autoScan }),
  libraryRemoveFolder: (folderId: string) =>
    invokeSafe<void>('library_remove_folder', { folderId }),
  libraryListFolders: () => invokeSafe<LocalFolderRecordIpc[]>('library_list_folders'),
  libraryRescanAll: () => invokeSafe<ScanReportIpc[]>('library_rescan_all'),
  libraryListTracks: (params?: {
    sortBy?: string;
    onlyLiked?: boolean;
    onlyLocal?: boolean;
    limit?: number;
    offset?: number;
  }) => invokeSafe<TrackRecordIpc[]>('library_list_tracks', params),
  libraryGetTrack: (trackId: string) =>
    invokeSafe<TrackRecordIpc | null>('library_get_track', { trackId }),
  libraryEditTrackTags: (args: {
    trackId: string;
    filePath: string;
    title: string;
    artistName: string;
    albumTitle: string;
    genre?: string | null;
    releaseYear?: number | null;
  }) => invokeSafe<void>('library_edit_track_tags', args),
  libraryToggleLikeTrack: (trackId: string) =>
    invokeSafe<boolean>('library_toggle_like_track', { trackId }),
  libraryListAlbums: () => invokeSafe<AlbumRecordIpc[]>('library_list_albums'),
  libraryGetAlbumTracks: (albumId: string) =>
    invokeSafe<TrackRecordIpc[]>('library_get_album_tracks', { albumId }),
  libraryToggleSaveAlbum: (albumId: string) =>
    invokeSafe<boolean>('library_toggle_save_album', { albumId }),
  libraryListArtists: () => invokeSafe<ArtistRecordIpc[]>('library_list_artists'),
  libraryGetArtistTracks: (artistId: string) =>
    invokeSafe<TrackRecordIpc[]>('library_get_artist_tracks', { artistId }),
  libraryToggleFollowArtist: (artistId: string) =>
    invokeSafe<boolean>('library_toggle_follow_artist', { artistId }),

  // Playlists
  playlistCreate: (args: {
    name: string;
    description?: string;
    isPublic?: boolean;
    isSmart?: boolean;
    folderId?: string | null;
  }) => invokeSafe<PlaylistRecordIpc>('playlist_create', args),
  playlistList: () => invokeSafe<PlaylistRecordIpc[]>('playlist_list'),
  playlistUpdate: (args: {
    playlistId: string;
    name: string;
    description: string;
    isPublic: boolean;
    isCollaborative: boolean;
  }) => invokeSafe<void>('playlist_update', args),
  playlistDelete: (playlistId: string) => invokeSafe<void>('playlist_delete', { playlistId }),
  playlistDuplicate: (playlistId: string) =>
    invokeSafe<PlaylistRecordIpc>('playlist_duplicate', { playlistId }),
  playlistGetTracks: (playlistId: string) =>
    invokeSafe<TrackRecordIpc[]>('playlist_get_tracks', { playlistId }),
  playlistAddTrack: (playlistId: string, trackId: string) =>
    invokeSafe<void>('playlist_add_track', { playlistId, trackId }),
  playlistRemoveTrack: (playlistId: string, position: number) =>
    invokeSafe<void>('playlist_remove_track', { playlistId, position }),
  playlistReorderTrack: (playlistId: string, fromPos: number, toPos: number) =>
    invokeSafe<void>('playlist_reorder_track', { playlistId, fromPos, toPos }),
  playlistSetSmartRules: (playlistId: string, matchAll: boolean, rules: SmartRuleIpc[]) =>
    invokeSafe<void>('playlist_set_smart_rules', { playlistId, matchAll, rules }),
  playlistGetSmartRules: (playlistId: string) =>
    invokeSafe<SmartRuleIpc[]>('playlist_get_smart_rules', { playlistId }),
  playlistExportM3u: (playlistId: string) =>
    invokeSafe<string>('playlist_export_m3u', { playlistId }),
  playlistImportM3u: (name: string, m3uContent: string) =>
    invokeSafe<[PlaylistRecordIpc, number]>('playlist_import_m3u', { name, m3uContent }),

  // Search & History & Settings
  searchCatalog: (query: string, limit = 40) =>
    invokeSafe<SearchResultsIpc>('search_catalog', { query, limit }),
  searchHistoryList: () => invokeSafe<string[]>('search_history_list'),
  searchHistoryClear: () => invokeSafe<void>('search_history_clear'),
  playbackSaveState: (persisted: PersistedPlaybackStateIpc) =>
    invokeSafe<void>('playback_save_state', { persisted }),
  playbackLoadState: () => invokeSafe<PersistedPlaybackStateIpc>('playback_load_state'),
  playbackRecordEvent: (args: {
    trackId: string;
    listenedMs: number;
    completed: boolean;
    skipped: boolean;
  }) => invokeSafe<void>('playback_record_event', args),
  playbackRecentlyPlayed: (limit = 50) =>
    invokeSafe<TrackRecordIpc[]>('playback_recently_played', { limit }),
  playbackClearHistory: () => invokeSafe<void>('playback_clear_history'),
  settingsGetAll: () => invokeSafe<Record<string, unknown>>('settings_get_all'),
  settingsSet: (key: string, value: unknown) => invokeSafe<void>('settings_set', { key, value }),
  settingsReset: () => invokeSafe<void>('settings_reset'),

  // Queue, Lyrics, EQ, Podcasts, Audiobooks, Downloads, Recommendations
  queueSave: (trackIds: string[]) => invokeSafe<void>('queue_save', { trackIds }),
  queueLoad: () => invokeSafe<TrackRecordIpc[]>('queue_load'),
  lyricsGet: (trackId: string) => invokeSafe<LyricsRecordIpc | null>('lyrics_get', { trackId }),
  lyricsFetchOnline: (args: {
    trackId: string;
    title: string;
    artist: string;
    album: string;
    durationSecs: number;
  }) => invokeSafe<LyricsRecordIpc | null>('lyrics_fetch_online', args),
  lyricsParseLrc: (lrc: string) => invokeSafe<LyricLineIpc[]>('lyrics_parse_lrc', { lrc }),
  lyricsSaveCustom: (args: { trackId: string; text: string; source?: string }) =>
    invokeSafe<LyricsRecordIpc>('lyrics_save_custom', args),
  eqListPresets: () => invokeSafe<EqualizerPresetIpc[]>('eq_list_presets'),
  eqSaveCustomPreset: (args: {
    name: string;
    bandsDb: number[];
    preampDb: number;
    bassBoostDb: number;
    trebleBoostDb: number;
  }) => invokeSafe<EqualizerPresetIpc>('eq_save_custom_preset', args),
  podcastSubscribe: (feedUrl: string) =>
    invokeSafe<PodcastSubscriptionIpc>('podcast_subscribe', { feedUrl }),
  podcastList: () => invokeSafe<PodcastSubscriptionIpc[]>('podcast_list'),
  podcastEpisodes: (podcastId: string) =>
    invokeSafe<PodcastEpisodeIpc[]>('podcast_episodes', { podcastId }),
  podcastUpdateProgress: (episodeId: string, positionMs: number, completed: boolean) =>
    invokeSafe<void>('podcast_update_progress', { episodeId, positionMs, completed }),
  audiobooksList: () => invokeSafe<AudiobookRecordIpc[]>('audiobooks_list'),
  bookmarkAdd: (args: {
    entityType: string;
    entityId: string;
    positionMs: number;
    note: string;
  }) => invokeSafe<BookmarkRecordIpc>('bookmark_add', args),
  bookmarkList: (entityType: string, entityId: string) =>
    invokeSafe<BookmarkRecordIpc[]>('bookmark_list', { entityType, entityId }),
  downloadStart: (args: {
    entityType: string;
    entityId: string;
    sourceUrl: string;
    quality?: string;
  }) => invokeSafe<DownloadRecordIpc>('download_start', args),
  downloadList: () => invokeSafe<DownloadRecordIpc[]>('download_list'),
  downloadPause: (downloadId: string) => invokeSafe<void>('download_pause', { downloadId }),
  downloadResume: (downloadId: string) => invokeSafe<void>('download_resume', { downloadId }),
  downloadRemove: (downloadId: string) => invokeSafe<void>('download_remove', { downloadId }),
  downloadStorageUsage: () => invokeSafe<StorageUsageReportIpc>('download_storage_usage'),
  recommendationsHome: () => invokeSafe<HomeRecommendationsIpc>('recommendations_home'),
  recommendationsExclude: (entityType: string, entityId: string) =>
    invokeSafe<void>('recommendations_exclude', { entityType, entityId }),
  libraryImportExternalTracks: (args: {
    folderLabel: string;
    tracks: ExternalTrackInputIpc[];
    authoritativeUriPrefix?: string | null;
  }) => invokeSafe<[LocalFolderRecordIpc, ScanReportIpc]>('library_import_external_tracks', args),
  radioSearchStations: (args: { query?: string; tag?: string; limit?: number }) =>
    invokeSafe<RadioStationIpc[]>('radio_search_stations', args),
  opensubsonicSearch: (args: {
    serverUrl: string;
    username: string;
    password: string;
    query: string;
  }) => invokeSafe<SubsonicTrackIpc[]>('opensubsonic_search', args),
  globalTrendingTracks: (args: { genre?: string; limit?: number }) =>
    invokeSafe<OnlineTrackIpc[]>('global_trending_tracks', args),
  globalSearchMusic: (args: { query: string; limit?: number }) =>
    invokeSafe<OnlineTrackIpc[]>('global_search_music', args),
  youtubeResolveTrack: (args: { title: string; artist: string; apiKey?: string | null }) =>
    invokeSafe<YouTubeVideoMatchIpc | null>('youtube_resolve_track', args),
  jamendoSearchTracks: (args: { clientId: string; query: string; limit?: number }) =>
    invokeSafe<OnlineTrackIpc[]>('jamendo_search_tracks', args),

  // Accounts & Export
  authCurrentUser: () => invokeSafe<UserProfileIpc>('auth_current_user'),
  authRegister: (args: {
    username: string;
    email?: string | null;
    password: string;
    displayName: string;
  }) => invokeSafe<AuthSessionIpc>('auth_register', args),
  authLogin: (identifier: string, password: string) =>
    invokeSafe<AuthSessionIpc>('auth_login', { identifier, password }),
  authLogout: (sessionToken?: string | null) =>
    invokeSafe<UserProfileIpc>('auth_logout', { sessionToken }),
  authUpdateProfile: (args: {
    displayName: string;
    bio: string;
    privateListening: boolean;
    syncServerUrl?: string | null;
  }) => invokeSafe<UserProfileIpc>('auth_update_profile', args),
  authDeleteAccount: () => invokeSafe<UserProfileIpc>('auth_delete_account'),
  libraryExportJson: () => invokeSafe<Record<string, unknown>>('library_export_json'),
};
