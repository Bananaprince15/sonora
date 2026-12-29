import type { DspSettingsIpc } from '@/types/ipc';
import type { PlaybackStatus, RepeatMode, Track } from '@/types/domain';

export interface AndroidPlaybackSnapshot {
  status: PlaybackStatus;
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
  sleepTimerEndOfTrack?: boolean;
  palette?: {
    dominantHex: string;
    darkMutedHex: string;
    vibrantHex: string;
  } | null;
  error: string | null;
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
  playPause: () => void;
  setPlaying: (playing: boolean) => void;
  stop: () => void;
  seekTo: (positionMs: number) => void;
  next: () => void;
  previous: () => void;
  setVolume: (volume: number, muted: boolean) => void;
  setSpeed: (speed: number) => void;
  setShuffleRepeat: (shuffle: boolean, repeatMode: string) => void;
  setSleepTimerEndOfTrack?: (enabled: boolean) => void;
  setDsp: (dspJson: string) => void;
  getSnapshotJson: () => string;
  scanDeviceMusic: () => void;
  pickSafMusicFolder: () => void;
  pickSafAudioFiles: () => void;
  performHaptic: () => void;
  setSystemBarColors: (statusHex: string, navHex: string) => void;
  getRemoteServerUrl?: () => string;
  setRemoteServerUrl?: (url: string) => void;
  getBackupServerUrlsJson?: () => string;
  setBackupServerUrlsJson?: (json: string) => void;
  testRemoteServerConnection?: (requestId: string) => void;
  searchItunesCatalog?: (requestId: string, query: string) => void;
  matchAndResolveOfficialTrack?: (requestId: string, trackJson: string) => void;
  searchRemoteApi?: (requestId: string, query: string) => void;
  resolveRemoteStream?: (requestId: string, trackId: string) => void;
  loadNativeLyrics?: (requestId: string, title: string, artist: string, durationMs: number, forceRefresh: boolean) => void;
  downloadTrackOffline?: (trackJson: string) => void;
  listOfflineDownloadsJson?: () => string;
  removeOfflineDownload?: (trackId: string) => void;
  getOfflineAudioPath?: (trackId: string) => string;
  getListeningStatsJson?: () => string;
  recordListeningEvent?: (eventJson: string) => void;
}

declare global {
  interface Window {
    __SONORA_ANDROID__?: NativeAndroidInterface;
  }
}

function getNativeBridge(): NativeAndroidInterface | null {
  if (typeof window === 'undefined') return null;
  return window.__SONORA_ANDROID__ ?? null;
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

export const androidBridge = {
  isAndroid(): boolean {
    const bridge = getNativeBridge();
    if (bridge) {
      try {
        return Boolean(bridge.isAndroid());
      } catch {
        return true;
      }
    }
    return false;
  },

  isMobileViewport(): boolean {
    if (typeof window === 'undefined') return false;
    return this.isAndroid() || window.innerWidth <= 820;
  },

  getDeviceInfo(): { sdkInt: number; release: string; model: string; manufacturer?: string } | null {
    const raw = getNativeBridge()?.getPlatformMetaJson?.();
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      return {
        sdkInt: Number(parsed.sdkInt ?? parsed.apiLevel ?? 30),
        release: String(parsed.release ?? parsed.androidVersion ?? '11+'),
        model: String(parsed.model ?? parsed.device ?? 'Android'),
        manufacturer: typeof parsed.manufacturer === 'string' ? parsed.manufacturer : undefined,
      };
    } catch {
      return null;
    }
  },

  haptic(): void {
    getNativeBridge()?.performHaptic();
  },

  setSystemBars(statusHex: string, navHex = '#060813'): void {
    getNativeBridge()?.setSystemBarColors(statusHex, navHex);
  },

  loadQueue(tracks: Track[], startIndex: number, autoPlay: boolean): void {
    const bridge = getNativeBridge();
    if (!bridge) return;
    const payload = tracks.map((t) => ({
      id: t.id,
      title: t.title,
      artistName: t.artistName,
      albumTitle: t.albumTitle,
      sourceUri: t.sourceUri,
      artworkPath: t.artworkPath ?? '',
      durationMs: Math.round(t.durationMs || 0),
    }));
    bridge.loadQueue(JSON.stringify(payload), startIndex, autoPlay);
  },

  setPlaying(playing: boolean): void {
    getNativeBridge()?.setPlaying(playing);
  },

  stop(): void {
    getNativeBridge()?.stop();
  },

  seekTo(positionMs: number): void {
    getNativeBridge()?.seekTo(Math.max(0, Math.round(positionMs)));
  },

  next(): void {
    getNativeBridge()?.next();
  },

  previous(): void {
    getNativeBridge()?.previous();
  },

  setVolume(volume: number, muted: boolean): void {
    getNativeBridge()?.setVolume(volume, muted);
  },

  setSpeed(speed: number): void {
    getNativeBridge()?.setSpeed(speed);
  },

  setShuffleRepeat(shuffle: boolean, repeatMode: RepeatMode): void {
    getNativeBridge()?.setShuffleRepeat(shuffle, repeatMode);
  },

  setSleepTimerEndOfTrack(enabled: boolean): void {
    getNativeBridge()?.setSleepTimerEndOfTrack?.(enabled);
  },

  setDsp(dsp: DspSettingsIpc): void {
    getNativeBridge()?.setDsp(JSON.stringify(dsp));
  },

  scanDeviceMusic(): void {
    getNativeBridge()?.scanDeviceMusic();
  },

  pickSafMusicFolder(): void {
    getNativeBridge()?.pickSafMusicFolder();
  },

  pickSafAudioFiles(): void {
    getNativeBridge()?.pickSafAudioFiles();
  },

  getRemoteServerUrl(): string {
    try {
      return getNativeBridge()?.getRemoteServerUrl?.() ?? '';
    } catch {
      return '';
    }
  },

  setRemoteServerUrl(url: string): void {
    try {
      getNativeBridge()?.setRemoteServerUrl?.(url);
    } catch {
      // ignore if older bridge
    }
  },

  getBackupServerUrls(): string[] {
    try {
      const raw = getNativeBridge()?.getBackupServerUrlsJson?.();
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  },

  setBackupServerUrls(urls: string[]): void {
    try {
      getNativeBridge()?.setBackupServerUrlsJson?.(JSON.stringify(urls));
    } catch {
      // ignore if older bridge
    }
  },

  testRemoteServerConnection(requestId: string): boolean {
    const fn = getNativeBridge()?.testRemoteServerConnection;
    if (!fn) return false;
    fn(requestId);
    return true;
  },

  searchItunesCatalog(requestId: string, query: string): boolean {
    const fn = getNativeBridge()?.searchItunesCatalog;
    if (!fn) return false;
    fn(requestId, query);
    return true;
  },

  matchAndResolveOfficialTrack(
    requestId: string,
    payload: { id: string; title: string; artist: string; durationMs: number }
  ): boolean {
    const fn = getNativeBridge()?.matchAndResolveOfficialTrack;
    if (!fn) return false;
    fn(requestId, JSON.stringify(payload));
    return true;
  },

  searchRemoteApi(requestId: string, query: string): boolean {
    const fn = getNativeBridge()?.searchRemoteApi;
    if (!fn) return false;
    fn(requestId, query);
    return true;
  },

  resolveRemoteStream(requestId: string, trackId: string): boolean {
    const fn = getNativeBridge()?.resolveRemoteStream;
    if (!fn) return false;
    fn(requestId, trackId);
    return true;
  },

  loadNativeLyrics(
    requestId: string,
    title: string,
    artist: string,
    durationMs: number,
    forceRefresh: boolean
  ): boolean {
    const fn = getNativeBridge()?.loadNativeLyrics;
    if (!fn) return false;
    fn(requestId, title, artist, Math.round(durationMs || 0), forceRefresh);
    return true;
  },

  downloadTrackOffline(track: Track): boolean {
    const fn = getNativeBridge()?.downloadTrackOffline;
    if (!fn) return false;
    fn(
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
    );
    return true;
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
      const raw = getNativeBridge()?.listOfflineDownloadsJson?.();
      if (!raw) return { items: [], totalBytes: 0 };
      const parsed = JSON.parse(raw);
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
      getNativeBridge()?.removeOfflineDownload?.(trackId);
    } catch {
      // ignore
    }
  },

  getOfflineAudioPath(trackId: string): string {
    try {
      return getNativeBridge()?.getOfflineAudioPath?.(trackId) ?? '';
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
      const raw = getNativeBridge()?.getListeningStatsJson?.();
      if (!raw) return null;
      return JSON.parse(raw);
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
      getNativeBridge()?.recordListeningEvent?.(JSON.stringify(event));
    } catch {
      // ignore
    }
  },

  playDesktopStreamUrl(url: string, volume: number, muted: boolean, speed: number, autoPlay: boolean): void {
    this.stopDesktopStream();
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
};
