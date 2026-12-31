import type { DspSettingsIpc } from '@/types/ipc';
import type { PlaybackStatus, RepeatMode, Track } from '@/types/domain';

export interface AndroidPlaybackSnapshot {
  status: PlaybackStatus;
  isPlaying?: boolean;
  syncEpochMs?: number;
  trackId: string | null;
  queueIndex: number;
  positionMs: number;
  bufferedPositionMs?: number;
  durationMs: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  playbackSpeed: number;
  audioQualityLabel?: string | null;
  bitrateKbps?: number | null;
  sampleRateHz?: number | null;
  bitDepth?: number | null;
  isLossless?: boolean;
  isHiRes?: boolean;
  limiterActive?: boolean;
  skipSilenceEnabled?: boolean;
  usbBitPerfectActive?: boolean;
  activeSourceTag?: string | null;
  sleepTimerEndOfTrack?: boolean;
  sleepTimerEndAtMs?: number | null;
  bassEnergy?: number | null;
  palette?: {
    dominantHex: string;
    darkMutedHex: string;
    vibrantHex: string;
  } | null;
  error: string | null;
}

export interface AndroidSerializedQueueTrack {
  id: string;
  title: string;
  artistName: string;
  albumTitle: string;
  sourceUri: string;
  artworkPath?: string | null;
  durationMs: number;
  codec?: string | null;
  bitrateKbps?: number | null;
  sampleRateHz?: number | null;
  matchedRemoteId?: string | null;
  providerId?: string | null;
  sourceTag?: string | null;
  bitDepth?: number | null;
  liked?: boolean;
}

export interface AndroidFullPlaybackSnapshot extends AndroidPlaybackSnapshot {
  currentTrack: AndroidSerializedQueueTrack | null;
  queue: AndroidSerializedQueueTrack[];
  currentIndex: number;
  isBuffering?: boolean;
  isLiked?: boolean;
  shuffleMode?: boolean;
  autoplayEnabled?: boolean;
  audioFormatSpec?: string | null;
  sleepTimerRemainingMs?: number;
  activeEqPreset?: string | null;
}

export interface AndroidPinnedItemPayload {
  pinId: string;
  itemType: 'LIKED_SONGS' | 'PLAYLIST' | 'ALBUM' | 'ARTIST';
  itemId: string;
  title: string;
  subtitle: string;
  artworkUrl?: string | null;
  collectionId?: string | null;
  position: number;
  pinnedAt: number;
}

export interface AndroidLyricsTranslationEvent {
  ok: boolean;
  canonicalId: string;
  targetLang: string;
  fromCache?: boolean;
  translations: string[];
  pronunciations: string[];
  error?: string | null;
}

export interface AndroidDownloadProgressEvent {
  trackId: string;
  pct: number;
  bytesDownloaded?: number;
  totalBytes?: number;
  status: 'resolving' | 'downloading' | 'completed' | 'failed';
  error?: string | null;
}

export interface AndroidScannedTrackPayload {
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

export interface AndroidScanResultEvent {
  ok: boolean;
  source: 'mediastore' | 'saf_folder' | 'saf_files';
  folderLabel?: string;
  authoritativePrefix?: string;
  tracks?: AndroidScannedTrackPayload[];
  error?: string;
}

interface NativeAndroidInterface {
  isAndroid: () => boolean;
  getPlatformMetaJson: () => string;
  loadQueue: (tracksJson: string, startIndex: number, autoPlay: boolean) => void;
  addToQueue?: (trackJson: string) => void;
  playNextInQueue?: (trackJson: string) => void;
  removeQueueItem?: (index: number) => void;
  moveQueueItem?: (fromIndex: number, toIndex: number) => void;
  playPause: () => void;
  setPlaying: (playing: boolean) => void;
  stop: () => void;
  seekTo: (positionMs: number) => void;
  next: () => void;
  previous: () => void;
  setVolume: (volume: number, muted: boolean) => void;
  setSpeed: (speed: number) => void;
  setShuffleRepeat: (shuffle: boolean, repeatMode: string) => void;
  setAutoplayEnabled?: (enabled: boolean) => void;
  getAutoplayEnabled?: () => boolean;
  setSleepTimerEndOfTrack?: (enabled: boolean) => void;
  setDsp: (dspJson: string) => void;
  getSnapshotJson: () => string;
  getFullPlaybackSnapshot?: () => string;
  scanDeviceMusic: () => void;
  pickSafMusicFolder: () => void;
  pickSafAudioFiles: () => void;
  performHaptic: () => void;
  triggerHaptic?: (type: string) => void;
  performHapticPattern?: (patternName: string) => void;
  setGyroEnabled?: (enabled: boolean) => void;
  saveReplayCardPng?: (requestId: string, base64Png: string, filename: string) => void;
  setSystemBarColors: (statusHex: string, navHex: string) => void;
  getPlaybackMode?: () => string;
  setPlaybackMode?: (mode: string) => void;
  runPlaybackDiagnostics?: (requestId: string) => void;
  getRemoteServerUrl?: () => string;
  setRemoteServerUrl?: (url: string) => void;
  getBackupServerUrlsJson?: () => string;
  setBackupServerUrlsJson?: (json: string) => void;
  testRemoteServerConnection?: (requestId: string) => void;
  searchItunesCatalog?: (requestId: string, query: string) => void;
  playTrackOnDevice?: (trackJson: string) => void;
  matchAndResolveOfficialTrack?: (requestId: string, trackJson: string) => void;
  searchRemoteApi?: (requestId: string, query: string) => void;
  resolveRemoteStream?: (requestId: string, trackId: string) => void;
  loadNativeLyrics?: (requestId: string, title: string, artist: string, durationMs: number, forceRefresh: boolean) => void;
  loadNativeLyricsWithAlbum?: (requestId: string, title: string, artist: string, album: string, durationMs: number, forceRefresh: boolean) => void;
  getLyricsOffsetMs?: (canonicalId: string) => number;
  setLyricsOffsetMs?: (canonicalId: string, offsetMs: number) => void;
  getHighResLocalArtwork?: (requestId: string, contentUri: string) => void;
  requestLyricsTranslation?: (canonicalId: string, targetLang: string, linesJson: string) => void;
  getPinnedItems?: () => string;
  pinItem?: (itemJson: string) => string;
  unpinItem?: (pinId: string) => string;
  reorderPinnedItems?: (pinIdsJson: string) => string;
  downloadTrackOffline?: (trackJson: string) => void;
  listOfflineDownloadsJson?: () => string;
  removeOfflineDownload?: (trackId: string) => void;
  getOfflineAudioPath?: (trackId: string) => string;
  getListeningStatsJson?: () => string;
  recordListeningEvent?: (eventJson: string) => void;
  fetchAppleCharts?: (requestId: string, regionCode: string) => void;
  getRelatedTracks?: (requestId: string, videoIdOrTrackJson: string, limit: number) => void;
  searchTrendingYouTubeMusic?: (requestId: string, queriesJson: string, limit: number) => void;
  fetchGlobalDeezerCharts?: (requestId: string) => void;
  fetchItunesAlbumLookup?: (requestId: string, collectionId: string) => void;
  getCacheSummaryJson?: () => string;
  clearAppCache?: () => string;
  getLikedSongsJson?: () => string;
  toggleLikedSong?: (trackJson: string) => void;
  getAudioCodecPreference?: () => string;
  setAudioCodecPreference?: (pref: string) => void;
  getAudioAdvancedPrefsJson?: () => string;
  setSkipSilenceEnabled?: (enabled: boolean) => void;
  setUsbBitPerfectEnabled?: (enabled: boolean) => void;
  setSleepTimerDurationMs?: (durationMs: number) => void;
  getAudioCacheCapMb?: () => number;
  setAudioCacheCapMb?: (capMb: number) => void;
  clearAudioStreamCache?: () => string;
  getPlaybackLogsJson?: () => string;
  clearPlaybackLogs?: () => void;
  hasLocalAudioPermission?: () => boolean;
  getOpenSubsonicConfigJson?: () => string;
  saveOpenSubsonicConfig?: (configJson: string) => string;
  testOpenSubsonicConnection?: (requestId: string, configJson: string) => void;
  fetchOpenSubsonicLibrary?: (requestId: string) => void;
  fetchOpenSubsonicCollectionTracks?: (requestId: string, kind: string, id: string) => void;
  getListeningStatsForWindowJson?: (windowDays: number) => string;
  exportLibraryBackup?: (requestId: string, frontendStateJson: string) => void;
  importLibraryBackup?: (requestId: string) => void;
  isOnWifi?: () => boolean;
  getAudioRouteState?: () => string;
  setDeviceEqAutoSwitch?: (enabled: boolean) => string;
  saveDeviceEqProfile?: (routeKey: string, profileJson: string) => string;
  shareImageBase64?: (requestId: string, base64Png: string, title: string) => void;
  importSpotifyLink?: (requestId: string, url: string) => void;
  pickSpotifyCsvFile?: (requestId: string) => void;
  parseSpotifyCsvText?: (requestId: string, suggestedName: string, rawText: string) => void;
  saveSpotifyImport?: (requestId: string, payloadJson: string) => void;
  getNativePlaylistsJson?: () => string;
  getNativePlaylistTracksJson?: (playlistId: string) => string;
  createNativePlaylist?: (name: string, description: string) => string;
  deleteNativePlaylist?: (playlistId: string) => void;
  addTrackToNativePlaylist?: (playlistId: string, trackJson: string) => void;
}

export type AudioOutputRouteKey = 'speaker' | 'bluetooth' | 'wired' | 'usb_dac';

export interface DeviceEqProfilePayload {
  presetName?: string;
  eqEnabled: boolean;
  bandsDb: number[];
  bassBoostDb: number;
  trebleBoostDb: number;
  preampDb?: number;
  normalizationEnabled?: boolean;
  balance?: number;
  monoDownmix?: boolean;
  crossfadeMs?: number;
}

export interface AudioRouteStatePayload {
  route: AudioOutputRouteKey;
  label: string;
  autoSwitchEnabled: boolean;
  profiles: Partial<Record<AudioOutputRouteKey, DeviceEqProfilePayload>>;
  changed?: boolean;
  appliedProfile?: DeviceEqProfilePayload | null;
}

export type SonoraHapticType = 'tick' | 'confirm' | 'heavy' | 'reject';

declare global {
  interface Window {
    __SONORA_ANDROID__?: NativeAndroidInterface;
    __sonoraHandleBack?: () => boolean;
    __sonoraCanNavigateBack?: () => boolean;
  }
}

function getNativeBridge(): NativeAndroidInterface | null {
  if (typeof window === 'undefined') return null;
  return window.__SONORA_ANDROID__ ?? null;
}

type NativeBridgeMethodName = {
  [K in keyof NativeAndroidInterface]-?: NonNullable<NativeAndroidInterface[K]> extends (
    ...args: never[]
  ) => unknown
    ? K
    : never;
}[keyof NativeAndroidInterface];

function invokeNative<K extends NativeBridgeMethodName>(
  method: K,
  ...args: Parameters<NonNullable<NativeAndroidInterface[K]>>
): { called: true; value: ReturnType<NonNullable<NativeAndroidInterface[K]>> } | { called: false } {
  const bridge = getNativeBridge();
  if (!bridge || typeof bridge[method] !== 'function') {
    return { called: false };
  }
  // Direct indexed method call on the raw injected object (`bridge[method](...args)`)
  // preserves `this === window.__SONORA_ANDROID__` as required by Android WebView JavaBridge.
  const target = bridge as unknown as Record<string, (...a: unknown[]) => unknown>;
  const value = target[method]!(...args) as ReturnType<NonNullable<NativeAndroidInterface[K]>>;
  return { called: true, value };
}

/**
 * Exclusive desktop/web network stream element used for HTTP/HTTPS audio streams
 * (Audius, Jamendo, Live Radio, Podcasts, OpenSubsonic, or 30s Preview fallbacks).
 * Uses `crossOrigin = 'anonymous'` first so Web Audio API `AnalyserNode` can drive
 * the real-time audio-reactive visualizer on CORS streams (Audius, Jamendo), and
 * seamlessly falls back to a non-CORS element for legacy radio servers without CORS headers.
 */
let desktopCorsAudio: HTMLAudioElement | null = null;
let desktopPlainAudio: HTMLAudioElement | null = null;
let activeStreamMode: 'cors' | 'plain' | null = null;
let audioCtx: AudioContext | null = null;
let analyserNode: AnalyserNode | null = null;
let corsSourceConnected = false;

function getActiveDesktopAudio(): HTMLAudioElement | null {
  if (activeStreamMode === 'cors') return desktopCorsAudio;
  if (activeStreamMode === 'plain') return desktopPlainAudio;
  return null;
}

function ensureWebAudioAnalyser(audioEl: HTMLAudioElement): void {
  if (corsSourceConnected || typeof window === 'undefined') return;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return;
  try {
    if (!audioCtx) {
      audioCtx = new Ctx();
    }
    if (!analyserNode) {
      analyserNode = audioCtx.createAnalyser();
      analyserNode.fftSize = 128;
      analyserNode.smoothingTimeConstant = 0.8;
    }
    const source = audioCtx.createMediaElementSource(audioEl);
    source.connect(analyserNode);
    analyserNode.connect(audioCtx.destination);
    corsSourceConnected = true;
  } catch {
    // Ignore if environment (e.g. jsdom) lacks Web Audio MediaElementSource
  }
}

function isJsdomEnv(): boolean {
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
}

function ensureDesktopCorsAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined' || getNativeBridge() || isJsdomEnv()) {
    return null;
  }
  if (!desktopCorsAudio) {
    desktopCorsAudio = new Audio();
    desktopCorsAudio.crossOrigin = 'anonymous';
    desktopCorsAudio.preload = 'auto';
  }
  return desktopCorsAudio;
}

function ensureDesktopPlainAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined' || getNativeBridge() || isJsdomEnv()) {
    return null;
  }
  if (!desktopPlainAudio) {
    desktopPlainAudio = new Audio();
    desktopPlainAudio.preload = 'auto';
  }
  return desktopPlainAudio;
}

function resetAudioElement(el: HTMLAudioElement | null): void {
  if (!el) return;
  try {
    el.onended = null;
    el.onerror = null;
    el.pause();
    el.removeAttribute('src');
    el.load();
  } catch {
    // ignore jsdom unimplemented media methods
  }
}

function serializeQueueTrack(t: Track) {
  return {
    id: t.id,
    title: t.title,
    artistName: t.artistName,
    albumTitle: t.albumTitle,
    sourceUri: t.sourceUri,
    artworkPath: t.artworkPath ?? '',
    durationMs: Math.round(t.durationMs || 0),
    codec: t.codec ?? null,
    bitrateKbps: t.bitrateKbps ?? null,
    matchedRemoteId: t.matchedRemoteId ?? t.externalId ?? null,
    providerId: t.providerId ?? null,
    fallbackStreams: t.fallbackStreams ?? [],
  };
}

export const androidBridge = {
  isAndroid(): boolean {
    const bridge = getNativeBridge();
    if (!bridge) return false;
    try {
      const res = invokeNative('isAndroid');
      return res.called ? Boolean(res.value) : true;
    } catch {
      return true;
    }
  },

  isMobileViewport(): boolean {
    if (typeof window === 'undefined') return false;
    return androidBridge.isAndroid() || window.innerWidth <= 820;
  },

  getDeviceInfo(): {
    sdkInt: number;
    release: string;
    model: string;
    manufacturer?: string;
    versionName?: string;
    versionCode?: number;
  } | null {
    const res = invokeNative('getPlatformMetaJson');
    if (!res.called || !res.value) return null;
    try {
      const parsed = JSON.parse(res.value) as Record<string, unknown>;
      return {
        sdkInt: Number(parsed.sdkInt ?? parsed.apiLevel ?? 30),
        release: String(parsed.release ?? parsed.androidVersion ?? '11+'),
        model: String(parsed.model ?? parsed.device ?? 'Android'),
        manufacturer: typeof parsed.manufacturer === 'string' ? parsed.manufacturer : undefined,
        versionName: typeof parsed.versionName === 'string' ? parsed.versionName : undefined,
        versionCode: typeof parsed.versionCode === 'number' ? parsed.versionCode : undefined,
      };
    } catch {
      return null;
    }
  },

  haptic(): void {
    androidBridge.triggerHaptic('tick');
  },

  triggerHaptic(type: SonoraHapticType = 'tick'): void {
    const res = invokeNative('triggerHaptic', type);
    if (res.called) return;
    const legacy = invokeNative('performHaptic');
    if (legacy.called) return;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        if (type === 'tick') navigator.vibrate(8);
        else if (type === 'confirm') navigator.vibrate(12);
        else if (type === 'heavy') navigator.vibrate(18);
        else navigator.vibrate([18, 40, 18]);
      } catch {
        // ignore unsupported vibrate environments
      }
    }
  },

  hapticPattern(patternName: 'double' | 'countdown' | 'midnight_fireworks'): void {
    const res = invokeNative('performHapticPattern', patternName);
    if (!res.called && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        if (patternName === 'double') navigator.vibrate([10, 45, 10]);
        else if (patternName === 'countdown') navigator.vibrate(14);
        else navigator.vibrate([20, 40, 30, 50, 45]);
      } catch {
        // ignore unsupported vibrate environments
      }
    }
  },

  setGyroEnabled(enabled: boolean): void {
    try {
      invokeNative('setGyroEnabled', enabled);
    } catch {
      // ignore if unsupported
    }
  },

  saveReplayCardPng(requestId: string, base64Png: string, filename: string): boolean {
    try {
      return invokeNative('saveReplayCardPng', requestId, base64Png, filename).called;
    } catch {
      return false;
    }
  },

  setSystemBars(statusHex: string, navHex = '#060813'): void {
    invokeNative('setSystemBarColors', statusHex, navHex);
  },

  loadQueue(tracks: Track[], startIndex: number, autoPlay: boolean): void {
    if (!getNativeBridge()) return;
    const payload = tracks.map(serializeQueueTrack);
    invokeNative('loadQueue', JSON.stringify(payload), startIndex, autoPlay);
  },

  addToQueue(track: Track): boolean {
    if (!getNativeBridge()) return false;
    return invokeNative('addToQueue', JSON.stringify(serializeQueueTrack(track))).called;
  },

  playNextInQueue(track: Track): boolean {
    if (!getNativeBridge()) return false;
    return invokeNative('playNextInQueue', JSON.stringify(serializeQueueTrack(track))).called;
  },

  removeQueueItem(index: number): boolean {
    if (!getNativeBridge()) return false;
    return invokeNative('removeQueueItem', Math.max(0, Math.round(index))).called;
  },

  moveQueueItem(fromIndex: number, toIndex: number): boolean {
    if (!getNativeBridge()) return false;
    return invokeNative('moveQueueItem', Math.max(0, Math.round(fromIndex)), Math.max(0, Math.round(toIndex))).called;
  },

  setPlaying(playing: boolean): void {
    invokeNative('setPlaying', playing);
  },

  stop(): void {
    invokeNative('stop');
  },

  seekTo(positionMs: number): void {
    invokeNative('seekTo', Math.max(0, Math.round(positionMs)));
  },

  next(): void {
    invokeNative('next');
  },

  previous(): void {
    invokeNative('previous');
  },

  setVolume(volume: number, muted: boolean): void {
    invokeNative('setVolume', volume, muted);
  },

  setSpeed(speed: number): void {
    invokeNative('setSpeed', speed);
  },

  setShuffleRepeat(shuffle: boolean, repeatMode: RepeatMode): void {
    invokeNative('setShuffleRepeat', shuffle, repeatMode);
  },

  setAutoplayEnabled(enabled: boolean): void {
    try {
      invokeNative('setAutoplayEnabled', enabled);
    } catch {
      // ignore if older bridge
    }
  },

  getAutoplayEnabled(): boolean {
    try {
      const res = invokeNative('getAutoplayEnabled');
      if (res.called && typeof res.value === 'boolean') return res.value;
    } catch {
      // ignore
    }
    return true;
  },

  getFullPlaybackSnapshot(): AndroidFullPlaybackSnapshot | null {
    try {
      const res = invokeNative('getFullPlaybackSnapshot');
      if (!res.called || !res.value) return null;
      return JSON.parse(res.value) as AndroidFullPlaybackSnapshot;
    } catch {
      return null;
    }
  },

  setSleepTimerEndOfTrack(enabled: boolean): void {
    invokeNative('setSleepTimerEndOfTrack', enabled);
  },

  setDsp(dsp: DspSettingsIpc): void {
    invokeNative('setDsp', JSON.stringify(dsp));
  },

  scanDeviceMusic(): void {
    invokeNative('scanDeviceMusic');
  },

  pickSafMusicFolder(): void {
    invokeNative('pickSafMusicFolder');
  },

  pickSafAudioFiles(): void {
    invokeNative('pickSafAudioFiles');
  },

  getPlaybackMode(): 'on_device' | 'remote' {
    try {
      const res = invokeNative('getPlaybackMode');
      if (res.called && res.value === 'remote') return 'remote';
      return 'on_device';
    } catch {
      return 'on_device';
    }
  },

  setPlaybackMode(mode: 'on_device' | 'remote'): void {
    try {
      invokeNative('setPlaybackMode', mode);
    } catch {
      // ignore if older bridge
    }
  },

  runPlaybackDiagnostics(requestId: string): boolean {
    try {
      return invokeNative('runPlaybackDiagnostics', requestId).called;
    } catch {
      return false;
    }
  },

  getRemoteServerUrl(): string {
    try {
      const res = invokeNative('getRemoteServerUrl');
      return res.called ? (res.value ?? '') : '';
    } catch {
      return '';
    }
  },

  setRemoteServerUrl(url: string): void {
    try {
      invokeNative('setRemoteServerUrl', url);
    } catch {
      // ignore if older bridge
    }
  },

  getBackupServerUrls(): string[] {
    try {
      const res = invokeNative('getBackupServerUrlsJson');
      if (!res.called || !res.value) return [];
      const parsed = JSON.parse(res.value);
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  },

  setBackupServerUrls(urls: string[]): void {
    try {
      invokeNative('setBackupServerUrlsJson', JSON.stringify(urls));
    } catch {
      // ignore if older bridge
    }
  },

  testRemoteServerConnection(requestId: string): boolean {
    return invokeNative('testRemoteServerConnection', requestId).called;
  },

  searchItunesCatalog(requestId: string, query: string): boolean {
    return invokeNative('searchItunesCatalog', requestId, query).called;
  },

  playTrackOnDevice(
    payload: { id: string; title: string; artist: string; durationMs: number }
  ): boolean {
    return invokeNative('playTrackOnDevice', JSON.stringify(payload)).called;
  },

  matchAndResolveOfficialTrack(
    requestId: string,
    payload: { id: string; title: string; artist: string; durationMs: number }
  ): boolean {
    return invokeNative('matchAndResolveOfficialTrack', requestId, JSON.stringify(payload)).called;
  },

  searchRemoteApi(requestId: string, query: string): boolean {
    return invokeNative('searchRemoteApi', requestId, query).called;
  },

  resolveRemoteStream(requestId: string, trackId: string): boolean {
    return invokeNative('resolveRemoteStream', requestId, trackId).called;
  },

  loadNativeLyrics(
    requestId: string,
    title: string,
    artist: string,
    durationMs: number,
    forceRefresh: boolean
  ): boolean {
    return invokeNative(
      'loadNativeLyrics',
      requestId,
      title,
      artist,
      Math.round(durationMs || 0),
      forceRefresh
    ).called;
  },

  loadNativeLyricsWithAlbum(
    requestId: string,
    title: string,
    artist: string,
    album: string,
    durationMs: number,
    forceRefresh: boolean
  ): boolean {
    const res = invokeNative(
      'loadNativeLyricsWithAlbum',
      requestId,
      title,
      artist,
      album,
      Math.round(durationMs || 0),
      forceRefresh
    );
    if (res.called) return true;
    return invokeNative(
      'loadNativeLyrics',
      requestId,
      title,
      artist,
      Math.round(durationMs || 0),
      forceRefresh
    ).called;
  },

  getLyricsOffsetMs(canonicalId: string): number {
    const cleanId = canonicalId.trim();
    if (!cleanId) return 0;
    try {
      const res = invokeNative('getLyricsOffsetMs', cleanId);
      if (res.called && typeof res.value === 'number' && Number.isFinite(res.value)) {
        return Math.max(-5000, Math.min(5000, Math.round(res.value)));
      }
    } catch {
      // fall through to localStorage
    }
    if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem('sonora.lyrics_offsets.v1');
        if (raw) {
          const map = JSON.parse(raw) as Record<string, number>;
          const val = Number(map[cleanId] ?? 0);
          if (Number.isFinite(val)) return Math.max(-5000, Math.min(5000, Math.round(val)));
        }
      } catch {
        // ignore
      }
    }
    return 0;
  },

  setLyricsOffsetMs(canonicalId: string, offsetMs: number): void {
    const cleanId = canonicalId.trim();
    if (!cleanId) return;
    const clamped = Math.max(-5000, Math.min(5000, Math.round(offsetMs)));
    try {
      invokeNative('setLyricsOffsetMs', cleanId, clamped);
    } catch {
      // ignore if older bridge
    }
    if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem('sonora.lyrics_offsets.v1');
        const map = raw ? (JSON.parse(raw) as Record<string, number>) : {};
        if (clamped === 0) delete map[cleanId];
        else map[cleanId] = clamped;
        window.localStorage.setItem('sonora.lyrics_offsets.v1', JSON.stringify(map));
      } catch {
        // ignore
      }
    }
  },

  getHighResLocalArtwork(requestId: string, contentUri: string): boolean {
    try {
      return invokeNative('getHighResLocalArtwork', requestId, contentUri).called;
    } catch {
      return false;
    }
  },

  requestLyricsTranslation(canonicalId: string, targetLang: string, lines: string[]): boolean {
    try {
      return invokeNative(
        'requestLyricsTranslation',
        canonicalId,
        targetLang,
        JSON.stringify(lines)
      ).called;
    } catch {
      return false;
    }
  },

  getPinnedItems(): { ok: boolean; count: number; items: AndroidPinnedItemPayload[] } {
    try {
      const res = invokeNative('getPinnedItems');
      if (!res.called || !res.value) return { ok: false, count: 0, items: [] };
      const parsed = JSON.parse(res.value) as {
        ok?: boolean;
        count?: number;
        items?: AndroidPinnedItemPayload[];
      };
      const items = Array.isArray(parsed.items) ? parsed.items : [];
      return { ok: Boolean(parsed.ok), count: Number(parsed.count ?? items.length), items };
    } catch {
      return { ok: false, count: 0, items: [] };
    }
  },

  pinItem(item: {
    pinId?: string;
    itemType: 'LIKED_SONGS' | 'PLAYLIST' | 'ALBUM' | 'ARTIST';
    itemId: string;
    title: string;
    subtitle: string;
    artworkUrl?: string | null;
    collectionId?: string | null;
  }): {
    ok: boolean;
    errorCode?: string;
    error?: string;
    count?: number;
    items?: AndroidPinnedItemPayload[];
  } {
    try {
      const res = invokeNative('pinItem', JSON.stringify(item));
      if (!res.called || !res.value) return { ok: false, error: 'Bridge unavailable' };
      return JSON.parse(res.value) as {
        ok: boolean;
        errorCode?: string;
        error?: string;
        count?: number;
        items?: AndroidPinnedItemPayload[];
      };
    } catch {
      return { ok: false, error: 'Failed to pin item' };
    }
  },

  unpinItem(pinId: string): {
    ok: boolean;
    count?: number;
    items?: AndroidPinnedItemPayload[];
    error?: string;
  } {
    try {
      const res = invokeNative('unpinItem', pinId);
      if (!res.called || !res.value) return { ok: false };
      return JSON.parse(res.value) as {
        ok: boolean;
        count?: number;
        items?: AndroidPinnedItemPayload[];
        error?: string;
      };
    } catch {
      return { ok: false };
    }
  },

  reorderPinnedItems(pinIds: string[]): {
    ok: boolean;
    count?: number;
    items?: AndroidPinnedItemPayload[];
    error?: string;
  } {
    try {
      const res = invokeNative('reorderPinnedItems', JSON.stringify(pinIds));
      if (!res.called || !res.value) return { ok: false };
      return JSON.parse(res.value) as {
        ok: boolean;
        count?: number;
        items?: AndroidPinnedItemPayload[];
        error?: string;
      };
    } catch {
      return { ok: false };
    }
  },

  downloadTrackOffline(track: Track): boolean {
    return invokeNative(
      'downloadTrackOffline',
      JSON.stringify({
        id: track.id,
        title: track.title,
        artistName: track.artistName,
        albumTitle: track.albumTitle,
        durationMs: Math.round(track.durationMs || 0),
        sourceUri: track.sourceUri,
        artworkPath: track.artworkPath ?? '',
        codec: track.codec ?? '',
        bitrateKbps: track.bitrateKbps ?? 0,
      })
    ).called;
  },

  listOfflineDownloads(): {
    items: Array<{
      trackId: string;
      title: string;
      artistName: string;
      albumTitle: string;
      durationMs: number;
      localAudioPath: string;
      localArtworkPath?: string | null;
      remoteArtworkUrl?: string | null;
      mimeType?: string | null;
      bitrateKbps?: number | null;
      fileSizeBytes: number;
      downloadedAtMs: number;
    }>;
    totalBytes: number;
  } {
    try {
      const res = invokeNative('listOfflineDownloadsJson');
      if (!res.called || !res.value) return { items: [], totalBytes: 0 };
      const parsed = JSON.parse(res.value);
      return {
        items: Array.isArray(parsed.items) ? parsed.items : [],
        totalBytes: Number(parsed.totalBytes ?? 0),
      };
    } catch {
      return { items: [], totalBytes: 0 };
    }
  },

  removeOfflineDownload(trackId: string): void {
    try {
      invokeNative('removeOfflineDownload', trackId);
    } catch {
      // ignore
    }
  },

  getOfflineAudioPath(trackId: string): string {
    try {
      const res = invokeNative('getOfflineAudioPath', trackId);
      return res.called ? (res.value ?? '') : '';
    } catch {
      return '';
    }
  },

  getListeningStats(): {
    totalPlays: number;
    totalListenedMs: number;
    topTracks: Array<{
      trackId: string;
      title: string;
      artistName: string;
      albumTitle: string;
      artworkUrl?: string | null;
      playCount: number;
      totalListenedMs: number;
    }>;
    topArtists: Array<{
      artistName: string;
      artworkUrl?: string | null;
      playCount: number;
      totalListenedMs: number;
    }>;
    recentEvents: Array<{
      trackId: string;
      title: string;
      artistName: string;
      albumTitle: string;
      artworkUrl?: string | null;
      durationListenedMs: number;
      playedAtMs: number;
    }>;
  } | null {
    try {
      const res = invokeNative('getListeningStatsJson');
      if (!res.called || !res.value) return null;
      return JSON.parse(res.value);
    } catch {
      return null;
    }
  },

  recordListeningEvent(event: {
    trackId: string;
    title: string;
    artistName: string;
    albumTitle: string;
    artworkUrl?: string | null;
    durationListenedMs: number;
  }): void {
    try {
      invokeNative('recordListeningEvent', JSON.stringify(event));
    } catch {
      // ignore
    }
  },

  fetchAppleCharts(requestId: string, regionCode: string): boolean {
    return invokeNative('fetchAppleCharts', requestId, regionCode).called;
  },

  getRelatedTracks(requestId: string, videoIdOrTrackJson: string, limit: number): boolean {
    try {
      return invokeNative('getRelatedTracks', requestId, videoIdOrTrackJson, Math.max(1, Math.round(limit))).called;
    } catch {
      return false;
    }
  },

  searchTrendingYouTubeMusic(requestId: string, queriesJson: string, limit: number): boolean {
    try {
      return invokeNative('searchTrendingYouTubeMusic', requestId, queriesJson, Math.max(1, Math.round(limit))).called;
    } catch {
      return false;
    }
  },

  fetchGlobalDeezerCharts(requestId: string): boolean {
    try {
      return invokeNative('fetchGlobalDeezerCharts', requestId).called;
    } catch {
      return false;
    }
  },

  fetchItunesAlbumLookup(requestId: string, collectionId: string): boolean {
    return invokeNative('fetchItunesAlbumLookup', requestId, collectionId).called;
  },

  getCacheSummary(): {
    offlineBytes: number;
    offlineCount: number;
    lyricsBytes: number;
    lyricsCount: number;
    streamCacheBytes: number;
    cacheCapMb: number;
  } | null {
    try {
      const res = invokeNative('getCacheSummaryJson');
      if (!res.called || !res.value) return null;
      const parsed = JSON.parse(res.value) as Record<string, unknown>;
      return {
        offlineBytes: Number(parsed.offlineBytes ?? 0),
        offlineCount: Number(parsed.offlineCount ?? 0),
        lyricsBytes: Number(parsed.lyricsBytes ?? 0),
        lyricsCount: Number(parsed.lyricsCount ?? 0),
        streamCacheBytes: Number(parsed.streamCacheBytes ?? 0),
        cacheCapMb: Number(parsed.cacheCapMb ?? 2048),
      };
    } catch {
      return null;
    }
  },

  clearAppCache(): boolean {
    try {
      return invokeNative('clearAppCache').called;
    } catch {
      return false;
    }
  },

  getAudioCodecPreference(): 'opus' | 'aac' {
    try {
      const res = invokeNative('getAudioCodecPreference');
      if (res.called && res.value === 'aac') return 'aac';
      if (res.called && res.value === 'opus') return 'opus';
    } catch {
      // ignore
    }
    if (typeof window !== 'undefined') {
      try {
        return window.localStorage.getItem('sonora.codec_pref.v1') === 'aac' ? 'aac' : 'opus';
      } catch {
        // ignore
      }
    }
    return 'opus';
  },

  setAudioCodecPreference(pref: 'opus' | 'aac'): void {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('sonora.codec_pref.v1', pref);
      } catch {
        // ignore
      }
    }
    try {
      invokeNative('setAudioCodecPreference', pref);
    } catch {
      // ignore
    }
  },

  getAudioAdvancedPrefs(): {
    codecPref: 'opus' | 'aac';
    skipSilenceEnabled: boolean;
    usbBitPerfectEnabled: boolean;
    normalizationEnabled: boolean;
    cacheCapMb: number;
    sdkInt: number;
  } | null {
    try {
      const res = invokeNative('getAudioAdvancedPrefsJson');
      if (!res.called || !res.value) return null;
      const p = JSON.parse(res.value) as Record<string, unknown>;
      return {
        codecPref: p.codecPref === 'aac' ? 'aac' : 'opus',
        skipSilenceEnabled: Boolean(p.skipSilenceEnabled),
        usbBitPerfectEnabled: Boolean(p.usbBitPerfectEnabled),
        normalizationEnabled: p.normalizationEnabled === true,
        cacheCapMb: Number(p.cacheCapMb ?? 2048),
        sdkInt: Number(p.sdkInt ?? 0),
      };
    } catch {
      return null;
    }
  },

  setSkipSilenceEnabled(enabled: boolean): void {
    try {
      invokeNative('setSkipSilenceEnabled', enabled);
    } catch {
      // ignore
    }
  },

  setUsbBitPerfectEnabled(enabled: boolean): void {
    try {
      invokeNative('setUsbBitPerfectEnabled', enabled);
    } catch {
      // ignore
    }
  },

  setSleepTimerDurationMs(durationMs: number): void {
    try {
      invokeNative('setSleepTimerDurationMs', Math.max(0, Math.round(durationMs)));
    } catch {
      // ignore
    }
  },

  getAudioCacheCapMb(): number {
    try {
      const res = invokeNative('getAudioCacheCapMb');
      return res.called && typeof res.value === 'number' && res.value > 0 ? res.value : 2048;
    } catch {
      return 2048;
    }
  },

  setAudioCacheCapMb(capMb: number): void {
    try {
      invokeNative('setAudioCacheCapMb', capMb);
    } catch {
      // ignore
    }
  },

  clearAudioStreamCache(): { ok: boolean; freedBytes?: number; error?: string } {
    try {
      const res = invokeNative('clearAudioStreamCache');
      if (!res.called || !res.value) return { ok: false, error: 'Bridge unavailable' };
      return JSON.parse(res.value) as { ok: boolean; freedBytes?: number; error?: string };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Failed' };
    }
  },

  getPlaybackLogs(): Array<{
    timestampMs: number;
    requestId: string;
    source: string;
    videoId?: string | null;
    mime?: string | null;
    bitrateKbps?: number | null;
    sampleRateHz?: number | null;
    errorCode?: string | null;
    message: string;
  }> {
    try {
      const res = invokeNative('getPlaybackLogsJson');
      if (!res.called || !res.value) return [];
      const parsed = JSON.parse(res.value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  clearPlaybackLogs(): void {
    try {
      invokeNative('clearPlaybackLogs');
    } catch {
      // ignore
    }
  },

  hasLocalAudioPermission(): boolean {
    try {
      const res = invokeNative('hasLocalAudioPermission');
      return res.called ? Boolean(res.value) : true;
    } catch {
      return true;
    }
  },

  getOpenSubsonicConfig(): {
    serverUrl: string;
    username: string;
    password: string;
    enabled: boolean;
    preferCloudFirst: boolean;
  } | null {
    try {
      const res = invokeNative('getOpenSubsonicConfigJson');
      if (!res.called || !res.value) return null;
      return JSON.parse(res.value);
    } catch {
      return null;
    }
  },

  saveOpenSubsonicConfig(cfg: {
    serverUrl: string;
    username: string;
    password: string;
    enabled: boolean;
    preferCloudFirst: boolean;
  }): { ok: boolean; error?: string } {
    try {
      const res = invokeNative('saveOpenSubsonicConfig', JSON.stringify(cfg));
      if (!res.called || !res.value) return { ok: false };
      return JSON.parse(res.value);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Save failed' };
    }
  },

  testOpenSubsonicConnection(requestId: string, cfg: { serverUrl: string; username: string; password: string }): boolean {
    return invokeNative('testOpenSubsonicConnection', requestId, JSON.stringify(cfg)).called;
  },

  fetchOpenSubsonicLibrary(requestId: string): boolean {
    return invokeNative('fetchOpenSubsonicLibrary', requestId).called;
  },

  fetchOpenSubsonicCollectionTracks(requestId: string, kind: 'album' | 'playlist', id: string): boolean {
    return invokeNative('fetchOpenSubsonicCollectionTracks', requestId, kind, id).called;
  },

  getListeningStatsForWindow(windowDays: 0 | 7 | 30): {
    totalPlays: number;
    totalListenedMs: number;
    streakDays?: number;
    topTracks: Array<{
      trackId: string;
      title: string;
      artistName: string;
      albumTitle: string;
      artworkUrl?: string | null;
      playCount: number;
      totalListenedMs: number;
    }>;
    topArtists: Array<{
      artistName: string;
      artworkUrl?: string | null;
      playCount: number;
      totalListenedMs: number;
    }>;
    recentEvents: Array<{
      trackId: string;
      title: string;
      artistName: string;
      albumTitle: string;
      artworkUrl?: string | null;
      durationListenedMs: number;
      playedAtMs: number;
    }>;
    jumpBackIn?: Array<{
      trackId: string;
      title: string;
      artistName: string;
      albumTitle: string;
      artworkUrl?: string | null;
      durationListenedMs: number;
      playedAtMs: number;
    }>;
  } | null {
    try {
      const res = invokeNative('getListeningStatsForWindowJson', windowDays);
      if (!res.called || !res.value) return null;
      return JSON.parse(res.value);
    } catch {
      return null;
    }
  },

  exportLibraryBackup(requestId: string, frontendState: Record<string, unknown>): boolean {
    return invokeNative('exportLibraryBackup', requestId, JSON.stringify(frontendState)).called;
  },

  importLibraryBackup(requestId: string): boolean {
    return invokeNative('importLibraryBackup', requestId).called;
  },

  getLikedSongs(): {
    canonicalId: string;
    title: string;
    artist: string;
    album: string;
    artworkUrl?: string | null;
    durationMs: number;
    collectionId?: string | null;
    sourceType: string;
    streamRef?: string | null;
    likedAt: number;
  }[] {
    const res = invokeNative('getLikedSongsJson');
    if (!res.called || typeof res.value !== 'string' || !res.value) return [];
    try {
      const parsed = JSON.parse(res.value) as {
        ok?: boolean;
        items?: {
          canonicalId: string;
          title: string;
          artist: string;
          album: string;
          artworkUrl?: string | null;
          durationMs: number;
          collectionId?: string | null;
          sourceType: string;
          streamRef?: string | null;
          likedAt: number;
        }[];
      };
      return Array.isArray(parsed.items) ? parsed.items : [];
    } catch {
      return [];
    }
  },

  toggleLikedSong(payload: {
    canonicalId: string;
    title: string;
    artist: string;
    album: string;
    artworkUrl?: string | null;
    durationMs: number;
    collectionId?: string | null;
    sourceType: string;
    streamRef?: string | null;
  }): boolean {
    return invokeNative('toggleLikedSong', JSON.stringify(payload)).called;
  },

  playDesktopStreamUrl(url: string, volume: number, muted: boolean, speed: number, autoPlay: boolean): void {
    androidBridge.stopDesktopStream();
    const corsAudio = ensureDesktopCorsAudio();
    if (!corsAudio) return;

    activeStreamMode = 'cors';
    ensureWebAudioAnalyser(corsAudio);
    if (audioCtx && audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }

    const effVol = muted ? 0 : Math.max(0, Math.min(1, volume));
    corsAudio.src = url;
    corsAudio.volume = effVol;
    corsAudio.playbackRate = speed;

    corsAudio.onerror = () => {
      if (activeStreamMode !== 'cors') return;
      resetAudioElement(corsAudio);
      const plain = ensureDesktopPlainAudio();
      if (!plain) return;
      activeStreamMode = 'plain';
      plain.src = url;
      plain.volume = effVol;
      plain.playbackRate = speed;
      if (autoPlay) {
        void plain.play().catch(() => {});
      }
    };

    if (autoPlay) {
      void corsAudio.play().catch(() => {});
    }
  },

  pauseDesktopStream(): void {
    getActiveDesktopAudio()?.pause();
  },

  resumeDesktopStream(): boolean {
    const active = getActiveDesktopAudio();
    if (active && active.src) {
      if (audioCtx && audioCtx.state === 'suspended') {
        void audioCtx.resume().catch(() => {});
      }
      void active.play().catch(() => {});
      return true;
    }
    return false;
  },

  stopDesktopStream(): void {
    activeStreamMode = null;
    resetAudioElement(desktopCorsAudio);
    resetAudioElement(desktopPlainAudio);
  },

  isDesktopStreamActive(): boolean {
    const active = getActiveDesktopAudio();
    return Boolean(active && active.src);
  },

  getLiveFrequencyData(target: Uint8Array<ArrayBuffer>): boolean {
    if (activeStreamMode !== 'cors' || !analyserNode || !desktopCorsAudio || desktopCorsAudio.paused) {
      return false;
    }
    try {
      analyserNode.getByteFrequencyData(target);
      return target.some((v) => v > 0);
    } catch {
      return false;
    }
  },

  getDesktopStreamSnapshot(): { positionMs: number; durationMs: number; playing: boolean; ended: boolean } | null {
    const active = getActiveDesktopAudio();
    if (!active || !active.src) return null;
    const dur = Number.isFinite(active.duration) ? Math.round(active.duration * 1000) : 0;
    return {
      positionMs: Math.round((active.currentTime || 0) * 1000),
      durationMs: dur,
      playing: !active.paused && !active.ended,
      ended: active.ended,
    };
  },

  seekDesktopStream(positionMs: number): void {
    const active = getActiveDesktopAudio();
    if (active && active.src && Number.isFinite(active.duration)) {
      active.currentTime = Math.max(0, positionMs / 1000);
    }
  },

  updateDesktopStreamParams(volume: number, muted: boolean, speed: number): void {
    const active = getActiveDesktopAudio();
    if (active) {
      active.volume = muted ? 0 : Math.max(0, Math.min(1, volume));
      active.playbackRate = speed;
    }
  },

  isOnWifi(): boolean {
    try {
      const res = invokeNative('isOnWifi');
      if (res.called) return Boolean(res.value);
    } catch {
      // ignore
    }
    return typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
  },

  getAudioRouteState(): AudioRouteStatePayload {
    const fallback: AudioRouteStatePayload = {
      route: 'speaker',
      label: 'Phone Speaker',
      autoSwitchEnabled: true,
      profiles: {},
      changed: false,
    };
    try {
      const res = invokeNative('getAudioRouteState');
      if (!res.called || !res.value) return fallback;
      const parsed = JSON.parse(res.value) as Partial<AudioRouteStatePayload>;
      return {
        route: parsed.route ?? 'speaker',
        label: parsed.label ?? 'Phone Speaker',
        autoSwitchEnabled: parsed.autoSwitchEnabled ?? true,
        profiles: parsed.profiles ?? {},
        changed: Boolean(parsed.changed),
        appliedProfile: parsed.appliedProfile ?? null,
      };
    } catch {
      return fallback;
    }
  },

  setDeviceEqAutoSwitch(enabled: boolean): AudioRouteStatePayload {
    try {
      const res = invokeNative('setDeviceEqAutoSwitch', enabled);
      if (res.called && res.value) {
        return JSON.parse(res.value) as AudioRouteStatePayload;
      }
    } catch {
      // ignore
    }
    return { ...this.getAudioRouteState(), autoSwitchEnabled: enabled };
  },

  saveDeviceEqProfile(
    routeKey: AudioOutputRouteKey,
    profile: DeviceEqProfilePayload,
  ): AudioRouteStatePayload {
    try {
      const res = invokeNative('saveDeviceEqProfile', routeKey, JSON.stringify(profile));
      if (res.called && res.value) {
        return JSON.parse(res.value) as AudioRouteStatePayload;
      }
    } catch {
      // ignore
    }
    return this.getAudioRouteState();
  },

  shareImageBase64(requestId: string, base64Png: string, title: string): boolean {
    try {
      return invokeNative('shareImageBase64', requestId, base64Png, title).called;
    } catch {
      return false;
    }
  },

  importSpotifyLink(requestId: string, url: string): boolean {
    try {
      return invokeNative('importSpotifyLink', requestId, url).called;
    } catch {
      return false;
    }
  },

  pickSpotifyCsvFile(requestId: string): boolean {
    try {
      return invokeNative('pickSpotifyCsvFile', requestId).called;
    } catch {
      return false;
    }
  },

  parseSpotifyCsvText(requestId: string, suggestedName: string, rawText: string): boolean {
    try {
      return invokeNative('parseSpotifyCsvText', requestId, suggestedName, rawText).called;
    } catch {
      return false;
    }
  },

  saveSpotifyImport(requestId: string, payload: Record<string, unknown>): boolean {
    try {
      return invokeNative('saveSpotifyImport', requestId, JSON.stringify(payload)).called;
    } catch {
      return false;
    }
  },

  getNativePlaylists(): Array<{
    id: string;
    name: string;
    description: string;
    artworkPath?: string | null;
    trackCount: number;
    totalDurationMs: number;
    createdAt: number;
    updatedAt: number;
  }> {
    try {
      const res = invokeNative('getNativePlaylistsJson');
      if (res.called && res.value) {
        const parsed = JSON.parse(res.value) as { items?: Array<Record<string, unknown>> };
        if (Array.isArray(parsed.items)) {
          return parsed.items.map((p) => ({
            id: String(p.id ?? ''),
            name: String(p.name ?? 'Playlist'),
            description: String(p.description ?? ''),
            artworkPath: typeof p.artworkPath === 'string' ? p.artworkPath : null,
            trackCount: Number(p.trackCount ?? 0),
            totalDurationMs: Number(p.totalDurationMs ?? 0),
            createdAt: Number(p.createdAt ?? Date.now()),
            updatedAt: Number(p.updatedAt ?? Date.now()),
          }));
        }
      }
    } catch {
      // ignore
    }
    return [];
  },

  getNativePlaylistTracks(playlistId: string): Array<Record<string, unknown>> {
    try {
      const res = invokeNative('getNativePlaylistTracksJson', playlistId);
      if (res.called && res.value) {
        const parsed = JSON.parse(res.value) as { items?: Array<Record<string, unknown>> };
        return Array.isArray(parsed.items) ? parsed.items : [];
      }
    } catch {
      // ignore
    }
    return [];
  },

  createNativePlaylist(name: string, description = ''): Record<string, unknown> | null {
    try {
      const res = invokeNative('createNativePlaylist', name, description);
      if (res.called && res.value) {
        return JSON.parse(res.value) as Record<string, unknown>;
      }
    } catch {
      // ignore
    }
    return null;
  },

  deleteNativePlaylist(playlistId: string): boolean {
    try {
      return invokeNative('deleteNativePlaylist', playlistId).called;
    } catch {
      return false;
    }
  },

  addTrackToNativePlaylist(playlistId: string, track: Record<string, unknown>): boolean {
    try {
      return invokeNative('addTrackToNativePlaylist', playlistId, JSON.stringify(track)).called;
    } catch {
      return false;
    }
  },
};
