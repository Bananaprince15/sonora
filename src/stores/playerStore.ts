import { create } from 'zustand';
import {
  androidBridge,
  type AndroidFullPlaybackSnapshot,
  type AndroidSerializedQueueTrack,
} from '@/services/androidBridge';
import { tauriClient } from '@/services/tauriClient';
import { useUiStore } from '@/stores/uiStore';
import { parseYouTubeVideoId, youtubePlayer } from '@/services/youtubePlayer';
import { playbackTimeStore, setPlaybackPosition } from '@/stores/playbackTimeStore';
import type { PlaybackStatus, RepeatMode, Track } from '@/types/domain';
import type { DspSettingsIpc } from '@/types/ipc';

export interface AudioDeviceInfo {
  id: string;
  name: string;
  isDefault: boolean;
}

export interface ContextMenuEntry {
  id: string;
  label: string;
  shortcut?: string;
  danger?: boolean;
  onSelect: () => void;
}

export interface TrackSourceDescriptor {
  label: string;
  tone: 'accent' | 'warning' | 'neutral' | 'success';
  isPreview: boolean;
  isYouTube: boolean;
  supportsBackground: boolean;
}

export function extractTrackYouTubeId(track?: Track | null): string | null {
  if (!track || track.isPreview) return null;
  if (track.youtubeVideoId && track.youtubeVideoId.length === 11) {
    return track.youtubeVideoId;
  }
  if (track.sourceUri?.startsWith('youtube://')) {
    const id = track.sourceUri.slice('youtube://'.length).trim();
    return id.length === 11 ? id : null;
  }
  return null;
}

export function isYouTubeTrack(track?: Track | null): boolean {
  return extractTrackYouTubeId(track) !== null;
}

export function describeTrackSource(track?: Track | null): TrackSourceDescriptor {
  if (!track) {
    return {
      label: 'Idle',
      tone: 'neutral',
      isPreview: false,
      isYouTube: false,
      supportsBackground: true,
    };
  }
  if (track.isPreview) {
    return {
      label: '30s Preview Only',
      tone: 'warning',
      isPreview: true,
      isYouTube: false,
      supportsBackground: true,
    };
  }
  if (isYouTubeTrack(track)) {
    return {
      label: 'YouTube Full',
      tone: 'accent',
      isPreview: false,
      isYouTube: true,
      supportsBackground: false,
    };
  }
  if (track.providerId === 'audius') {
    return {
      label: 'Audius Full',
      tone: 'success',
      isPreview: false,
      isYouTube: false,
      supportsBackground: true,
    };
  }
  if (track.providerId === 'jamendo') {
    return {
      label: 'Jamendo Full',
      tone: 'success',
      isPreview: false,
      isYouTube: false,
      supportsBackground: true,
    };
  }
  if (track.providerId === 'internet_radio' || track.id.startsWith('radio:')) {
    return {
      label: 'Live Radio',
      tone: 'accent',
      isPreview: false,
      isYouTube: false,
      supportsBackground: true,
    };
  }
  if (track.providerId === 'local') {
    return {
      label: `${(track.codec || 'Local').toUpperCase()} Full`,
      tone: 'neutral',
      isPreview: false,
      isYouTube: false,
      supportsBackground: true,
    };
  }
  return {
    label: 'Full Stream',
    tone: 'success',
    isPreview: false,
    isYouTube: false,
    supportsBackground: true,
  };
}

export interface PlayerState {
  currentTrack: Track | null;
  status: PlaybackStatus;
  positionMs: number;
  positionSyncPerfMs: number;
  bufferedPositionMs: number;
  durationMs: number;
  audioQualityLabel: string | null;
  isLossless: boolean;
  isHiRes: boolean;
  limiterActive: boolean;
  skipSilenceEnabled: boolean;
  usbBitPerfectActive: boolean;
  activeSourceTag: string | null;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  playbackSpeed: number;
  eqEnabled: boolean;
  eqPresetName: string;
  eqBandsDb: number[];
  eqPreampDb: number;
  bassBoostDb: number;
  trebleBoostDb: number;
  crossfadeMs: number;
  gaplessEnabled: boolean;
  normalizationEnabled: boolean;
  monoAudio: boolean;
  balance: number;
  outputDevices: AudioDeviceInfo[];
  selectedDeviceId: string | null;
  queue: Track[];
  queueIndex: number;
  autoplayTrackIds: string[];
  autoplayLoading: boolean;
  history: Track[];
  sleepTimerEndAt: number | null;
  sleepTimerMode: 'off' | 'duration' | 'end_of_track';
  nativePalette: { dominantHex: string; darkMutedHex: string; vibrantHex: string } | null;
  youtubeTheaterOpen: boolean;
  playbackError: string | null;
  activeTrackInstanceId: number;
  bassEnergy: number | null;
  // Actions
  setTrack: (track: Track, autoPlay?: boolean) => void;
  setQueue: (tracks: Track[], startIndex?: number, autoPlay?: boolean) => void;
  showFailedTrack: (track: Track, errorMessage: string) => void;
  setPlaybackError: (error: string | null) => void;
  retryCurrentTrack: () => Promise<void>;
  addToQueue: (track: Track) => void;
  playNextInQueue: (track: Track) => void;
  removeFromQueue: (index: number) => void;
  reorderQueue: (fromIndex: number, toIndex: number) => void;
  promoteToPlayNext: (fromIndex: number) => void;
  clearUpcomingQueue: () => Track[];
  restoreUpcomingQueue: (tracks: Track[]) => void;
  appendAutoplayTracks: (tracks: Track[]) => void;
  setAutoplayLoading: (loading: boolean) => void;
  clearQueue: () => void;
  togglePlayPause: () => void;
  setStatus: (status: PlaybackStatus) => void;
  stop: () => void;
  nextTrack: () => void;
  previousTrack: () => void;
  seek: (positionMs: number) => void;
  setVolume: (volume: number) => void;
  adjustVolume: (delta: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  setPlaybackSpeed: (speed: number) => void;
  setEqState: (
    patch: Partial<
      Pick<
        PlayerState,
        'eqEnabled' | 'eqPresetName' | 'eqBandsDb' | 'eqPreampDb' | 'bassBoostDb' | 'trebleBoostDb'
      >
    >
  ) => void;
  setCrossfadeMs: (ms: number) => void;
  setGaplessEnabled: (enabled: boolean) => void;
  setNormalizationEnabled: (enabled: boolean) => void;
  setSkipSilenceEnabled: (enabled: boolean) => void;
  setMonoAudio: (enabled: boolean) => void;
  setBalance: (balance: number) => void;
  setOutputDevices: (devices: AudioDeviceInfo[]) => void;
  setSelectedDeviceId: (deviceId: string | null) => void;
  toggleCurrentTrackLike: () => void;
  setSleepTimerMinutes: (minutes: number | null) => void;
  setSleepTimerEndOfTrack: (enabled: boolean) => void;
  setYoutubeTheaterOpen: (open: boolean) => void;
  bindCustomYouTubeVideo: (trackId: string, urlOrVideoId: string) => boolean;
  fallbackCurrentTrackToPreview: () => boolean;
  syncFromBackend: (
    patch: Partial<
      Pick<
        PlayerState,
        | 'status'
        | 'positionMs'
        | 'bufferedPositionMs'
        | 'durationMs'
        | 'audioQualityLabel'
        | 'isLossless'
        | 'isHiRes'
        | 'limiterActive'
        | 'skipSilenceEnabled'
        | 'usbBitPerfectActive'
        | 'activeSourceTag'
        | 'nativePalette'
        | 'bassEnergy'
        | 'volume'
        | 'muted'
        | 'playbackSpeed'
        | 'shuffle'
        | 'repeatMode'
      >
    > & {
      trackId?: string | null;
      queueIndex?: number;
      sleepTimerEndOfTrack?: boolean;
      sleepTimerEndAtMs?: number | null;
    }
  ) => void;
  hydrateFromNativeSnapshot: (snap: import('@/services/androidBridge').AndroidFullPlaybackSnapshot) => void;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function nowPerfMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function isNetworkStreamUri(uri?: string | null): boolean {
  if (!uri) return false;
  return uri.startsWith('http://') || uri.startsWith('https://');
}

function buildDspPayload(s: PlayerState): DspSettingsIpc {
  return {
    eqEnabled: s.eqEnabled,
    presetName: s.eqPresetName,
    bandsDb: s.eqBandsDb,
    preampDb: s.eqPreampDb,
    bassBoostDb: s.bassBoostDb,
    trebleBoostDb: s.trebleBoostDb,
    balance: s.balance,
    monoDownmix: s.monoAudio,
    normalizationEnabled: s.normalizationEnabled,
    replaygainDb: 0,
    crossfadeMs: s.crossfadeMs,
    gaplessEnabled: s.gaplessEnabled,
  };
}

const EQ_DSP_STORAGE_KEY = 'sonora.eq_dsp.v1';

function loadSavedEqDsp(): {
  eqEnabled?: boolean;
  eqPresetName?: string;
  eqBandsDb?: number[];
  eqPreampDb?: number;
  bassBoostDb?: number;
  trebleBoostDb?: number;
  normalizationEnabled?: boolean;
  skipSilenceEnabled?: boolean;
  crossfadeMs?: number;
  gaplessEnabled?: boolean;
} {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(EQ_DSP_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      eqEnabled: typeof parsed.eqEnabled === 'boolean' ? parsed.eqEnabled : undefined,
      eqPresetName: typeof parsed.eqPresetName === 'string' ? parsed.eqPresetName : undefined,
      eqBandsDb:
        Array.isArray(parsed.eqBandsDb) && parsed.eqBandsDb.length === 10
          ? parsed.eqBandsDb.map((v) => Number(v) || 0)
          : undefined,
      eqPreampDb: typeof parsed.eqPreampDb === 'number' ? parsed.eqPreampDb : undefined,
      bassBoostDb: typeof parsed.bassBoostDb === 'number' ? parsed.bassBoostDb : undefined,
      trebleBoostDb: typeof parsed.trebleBoostDb === 'number' ? parsed.trebleBoostDb : undefined,
      normalizationEnabled:
        typeof parsed.normalizationEnabled === 'boolean' ? parsed.normalizationEnabled : undefined,
      skipSilenceEnabled:
        typeof parsed.skipSilenceEnabled === 'boolean' ? parsed.skipSilenceEnabled : undefined,
      crossfadeMs: typeof parsed.crossfadeMs === 'number' ? parsed.crossfadeMs : undefined,
      gaplessEnabled:
        typeof parsed.gaplessEnabled === 'boolean' ? parsed.gaplessEnabled : undefined,
    };
  } catch {
    return {};
  }
}

const initialEqDsp = loadSavedEqDsp();

function pushDspToBackend(get: () => PlayerState): void {
  const s = get();
  const payload = buildDspPayload(s);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        EQ_DSP_STORAGE_KEY,
        JSON.stringify({
          eqEnabled: s.eqEnabled,
          eqPresetName: s.eqPresetName,
          eqBandsDb: s.eqBandsDb,
          eqPreampDb: s.eqPreampDb,
          bassBoostDb: s.bassBoostDb,
          trebleBoostDb: s.trebleBoostDb,
          normalizationEnabled: s.normalizationEnabled,
          skipSilenceEnabled: s.skipSilenceEnabled,
          crossfadeMs: s.crossfadeMs,
          gaplessEnabled: s.gaplessEnabled,
        })
      );
    } catch {
      // ignore quota errors
    }
  }
  if (androidBridge.isAndroid()) {
    androidBridge.setDsp(payload);
    return;
  }
  if (tauriClient.isDesktop()) {
    void tauriClient.audioSetDsp(payload);
  }
}

/**
 * Coordinates exclusive playback across:
 * 1) Official visible YouTube IFrame Player (`youtube://` / `track.youtubeVideoId`)
 * 2) Android Media3 Foreground Service (`SonoraPlaybackService`)
 * 3) Desktop Native Symphonia/CPAL (local files) & CORS Web Audio stream (`https://`)
 */
function dispatchTrackExclusive(
  track: Track,
  queue: Track[],
  idx: number,
  autoPlay: boolean,
  get: () => PlayerState,
  _set: (partial: Partial<PlayerState> | ((state: PlayerState) => Partial<PlayerState>)) => void
): void {
  const s = get();
  const ytId = extractTrackYouTubeId(track);

  // Case 1: Official YouTube IFrame full-song playback (mutually exclusive with native audio)
  if (ytId) {
    if (androidBridge.isAndroid()) {
      androidBridge.stop();
    } else {
      androidBridge.stopDesktopStream();
      if (tauriClient.isDesktop()) {
        void tauriClient.audioStop();
      }
    }
    youtubePlayer.loadTrackVideo(ytId, track.youtubeCandidates, autoPlay, s.volume, s.muted, s.playbackSpeed);
    return;
  }

  // Always stop any legacy YouTube instance before starting native/audio playback
  youtubePlayer.stop();

  // Case 2: Android Media3 Foreground Service (Local SAF files + Audius/Jamendo/Podcasts)
  if (androidBridge.isAndroid()) {
    const safeQueue = queue.map((t) =>
      isYouTubeTrack(t) && t.previewFallbackUri ? { ...t, sourceUri: t.previewFallbackUri } : t
    );
    androidBridge.loadQueue(safeQueue, idx, autoPlay);
    pushDspToBackend(get);
    return;
  }

  // Case 4: Desktop / Web direct HTTPS stream (Audius, Jamendo, Radio, Podcasts, OpenSubsonic, or 30s Preview)
  if (isNetworkStreamUri(track.sourceUri)) {
    if (tauriClient.isDesktop()) {
      void tauriClient.audioStop();
    }
    androidBridge.playDesktopStreamUrl(track.sourceUri, s.volume, s.muted, s.playbackSpeed, autoPlay);
    return;
  }

  // Case 5: Desktop Native Symphonia/CPAL Local File
  androidBridge.stopDesktopStream();
  if (!tauriClient.isDesktop()) return;
  if (track.sourceUri) {
    void tauriClient.audioPlayFile(track.sourceUri).then((res) => {
      if (res.ok && !autoPlay) {
        void tauriClient.audioPause();
      }
    });
  }
}

function preloadUpcoming(queue: Track[], currentIdx: number): void {
  if (androidBridge.isAndroid() || !tauriClient.isDesktop()) return;
  const next = queue[currentIdx + 1];
  if (
    next?.sourceUri &&
    !isYouTubeTrack(next) &&
    !isNetworkStreamUri(next.sourceUri) &&
    !next.sourceUri.startsWith('content://')
  ) {
    void tauriClient.audioPreloadNext(next.sourceUri);
  }
}

export const usePlayerStore = create<PlayerState>((set, get) => ({
  currentTrack: null,
  status: 'stopped',
  positionMs: 0,
  positionSyncPerfMs: 0,
  bufferedPositionMs: 0,
  durationMs: 0,
  audioQualityLabel: null,
  isLossless: false,
  isHiRes: false,
  limiterActive: false,
  skipSilenceEnabled: initialEqDsp.skipSilenceEnabled ?? false,
  usbBitPerfectActive: false,
  activeSourceTag: null,
  volume: 0.85,
  muted: false,
  shuffle: false,
  repeatMode: 'off',
  playbackSpeed: 1.0,
  eqEnabled: initialEqDsp.eqEnabled ?? false,
  eqPresetName: initialEqDsp.eqPresetName ?? 'Flat',
  eqBandsDb: initialEqDsp.eqBandsDb ?? [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  eqPreampDb: initialEqDsp.eqPreampDb ?? 0,
  bassBoostDb: initialEqDsp.bassBoostDb ?? 0,
  trebleBoostDb: initialEqDsp.trebleBoostDb ?? 0,
  crossfadeMs: initialEqDsp.crossfadeMs ?? 9000,
  gaplessEnabled: initialEqDsp.gaplessEnabled ?? true,
  normalizationEnabled: initialEqDsp.normalizationEnabled ?? false,
  monoAudio: false,
  balance: 0,
  outputDevices: [{ id: 'default', name: 'System Default Output', isDefault: true }],
  selectedDeviceId: 'default',
  queue: [],
  queueIndex: -1,
  autoplayTrackIds: [],
  autoplayLoading: false,
  history: [],
  sleepTimerEndAt: null,
  sleepTimerMode: 'off',
  nativePalette: null,
  youtubeTheaterOpen: false,
  playbackError: null,
  activeTrackInstanceId: 0,
  bassEnergy: null,

  setPlaybackError: (error) => set({ playbackError: error }),

  showFailedTrack: (track, errorMessage) =>
    set((s) => ({
      queue: [track],
      queueIndex: 0,
      currentTrack: track,
      durationMs: track.durationMs,
      positionMs: 0,
      status: 'stopped',
      playbackError: errorMessage,
      history: s.history,
    })),

  retryCurrentTrack: async () => {
    const cur = get().currentTrack;
    if (!cur) return;
    set({ playbackError: null, status: 'buffering' });
    if (cur.id.startsWith('itunes:') || cur.providerId === 'remote_api') {
      const { matchAndResolveOfficialTrack, officialTrackToDomain } = await import('@/services/remoteApi');
      const res = await matchAndResolveOfficialTrack({
        id: cur.id,
        title: cur.title,
        artist: cur.artistName,
        album: cur.albumTitle,
        durationMs: cur.durationMs,
        artworkUrl: cur.artworkPath ?? null,
        releaseYear: cur.releaseYear ?? null,
        genre: cur.genre ?? null,
        previewUrl: cur.previewFallbackUri ?? null,
      });
      if (res.ok && res.stream?.url) {
        const domain = officialTrackToDomain(
          {
            id: cur.id,
            title: cur.title,
            artist: cur.artistName,
            album: cur.albumTitle,
            durationMs: cur.durationMs,
            artworkUrl: cur.artworkPath ?? null,
            releaseYear: cur.releaseYear ?? null,
            genre: cur.genre ?? null,
            previewUrl: cur.previewFallbackUri ?? null,
          },
          res.stream,
          res.matchedTrackId,
          res.fallbackStreams
        );
        domain.liked = cur.liked;
        get().setQueue([domain], 0, true);
      } else {
        set({
          status: 'stopped',
          playbackError: res.error ?? 'Stream unavailable',
        });
      }
      return;
    }
    set((s) => ({ activeTrackInstanceId: s.activeTrackInstanceId + 1 }));
    dispatchTrackExclusive(cur, get().queue.length > 0 ? get().queue : [cur], Math.max(0, get().queueIndex), true, get, set);
  },

  setTrack: (track, autoPlay = true) => {
    const prev = get().currentTrack;
    const nextQueue = [track];
    set((s) => ({
      queue: nextQueue,
      queueIndex: 0,
      autoplayTrackIds: [],
      currentTrack: track,
      durationMs: track.durationMs,
      positionMs: 0,
      positionSyncPerfMs: nowPerfMs(),
      playbackError: null,
      activeTrackInstanceId: s.activeTrackInstanceId + 1,
      status: autoPlay ? 'playing' : 'paused',
      history: prev ? [prev, ...s.history.filter((t) => t.id !== prev.id)].slice(0, 100) : s.history,
    }));
    dispatchTrackExclusive(track, nextQueue, 0, autoPlay, get, set);
  },

  setQueue: (tracks, startIndex = 0, autoPlay = true) => {
    if (tracks.length === 0) {
      set({ queue: [], queueIndex: -1, autoplayTrackIds: [], currentTrack: null, status: 'stopped', positionMs: 0, positionSyncPerfMs: nowPerfMs(), playbackError: null });
      youtubePlayer.stop();
      if (androidBridge.isAndroid()) androidBridge.stop();
      else androidBridge.stopDesktopStream();
      return;
    }
    const idx = clamp(startIndex, 0, tracks.length - 1);
    const chosen = tracks[idx] ?? null;
    const copy = [...tracks];
    set((s) => ({
      queue: copy,
      queueIndex: idx,
      autoplayTrackIds: [],
      currentTrack: chosen,
      durationMs: chosen?.durationMs ?? 0,
      positionMs: 0,
      positionSyncPerfMs: nowPerfMs(),
      playbackError: null,
      activeTrackInstanceId: chosen ? s.activeTrackInstanceId + 1 : s.activeTrackInstanceId,
      status: chosen ? (autoPlay ? 'playing' : 'paused') : 'stopped',
    }));
    if (chosen) {
      dispatchTrackExclusive(chosen, copy, idx, autoPlay, get, set);
      preloadUpcoming(copy, idx);
    }
  },

  addToQueue: (track) => {
    set((s) => {
      const nextQueue = [...s.queue, track];
      const nextIdx = s.queueIndex === -1 ? 0 : s.queueIndex;
      preloadUpcoming(nextQueue, nextIdx);
      return { queue: nextQueue, queueIndex: nextIdx };
    });
    if (androidBridge.isAndroid() && !isYouTubeTrack(get().currentTrack)) {
      const safeTrack = isYouTubeTrack(track) && track.previewFallbackUri
        ? { ...track, sourceUri: track.previewFallbackUri }
        : track;
      androidBridge.addToQueue(safeTrack);
    }
  },

  playNextInQueue: (track) => {
    set((s) => {
      const insertAt = s.queueIndex >= 0 ? s.queueIndex + 1 : 0;
      const next = [...s.queue];
      next.splice(insertAt, 0, track);
      preloadUpcoming(next, s.queueIndex);
      return { queue: next };
    });
    if (androidBridge.isAndroid() && !isYouTubeTrack(get().currentTrack)) {
      const safeTrack = isYouTubeTrack(track) && track.previewFallbackUri
        ? { ...track, sourceUri: track.previewFallbackUri }
        : track;
      androidBridge.playNextInQueue(safeTrack);
    }
  },

  removeFromQueue: (index) => {
    const prevLen = get().queue.length;
    if (index < 0 || index >= prevLen) return;
    set((s) => {
      if (index < 0 || index >= s.queue.length) return s;
      const next = s.queue.filter((_, i) => i !== index);
      let nextIdx = s.queueIndex;
      if (index < s.queueIndex) nextIdx -= 1;
      else if (index === s.queueIndex) nextIdx = Math.min(nextIdx, next.length - 1);
      const remainingIds = new Set(next.map((t) => t.id));
      return {
        queue: next,
        queueIndex: next.length === 0 ? -1 : nextIdx,
        autoplayTrackIds: s.autoplayTrackIds.filter((id) => remainingIds.has(id)),
      };
    });
    if (androidBridge.isAndroid() && !isYouTubeTrack(get().currentTrack)) {
      const s = get();
      if (s.queue.length === 0) androidBridge.stop();
      else androidBridge.removeQueueItem(index);
    }
  },

  reorderQueue: (fromIndex, toIndex) => {
    const curLen = get().queue.length;
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= curLen ||
      toIndex >= curLen
    ) {
      return;
    }
    set((s) => {
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= s.queue.length ||
        toIndex >= s.queue.length
      ) {
        return s;
      }
      const next = [...s.queue];
      const [moved] = next.splice(fromIndex, 1);
      if (!moved) return s;
      next.splice(toIndex, 0, moved);

      let nextIdx = s.queueIndex;
      if (s.queueIndex === fromIndex) nextIdx = toIndex;
      else if (fromIndex < s.queueIndex && toIndex >= s.queueIndex) nextIdx -= 1;
      else if (fromIndex > s.queueIndex && toIndex <= s.queueIndex) nextIdx += 1;

      preloadUpcoming(next, nextIdx);
      return { queue: next, queueIndex: nextIdx };
    });
    if (androidBridge.isAndroid() && !isYouTubeTrack(get().currentTrack)) {
      androidBridge.moveQueueItem(fromIndex, toIndex);
    }
  },

  promoteToPlayNext: (fromIndex) => {
    const s = get();
    const targetIdx = s.queueIndex + 1;
    if (s.queueIndex >= 0 && fromIndex > targetIdx && fromIndex < s.queue.length) {
      get().reorderQueue(fromIndex, targetIdx);
    }
  },

  clearUpcomingQueue: () => {
    const s = get();
    if (s.queueIndex < 0 || s.queueIndex >= s.queue.length - 1) return [];
    const prevLen = s.queue.length;
    const activeIdx = s.queueIndex;
    const removed = s.queue.slice(activeIdx + 1);
    const kept = s.queue.slice(0, activeIdx + 1);
    const keptIds = new Set(kept.map((t) => t.id));
    set((st) => ({
      queue: kept,
      autoplayTrackIds: st.autoplayTrackIds.filter((id) => keptIds.has(id)),
    }));
    if (androidBridge.isAndroid() && !isYouTubeTrack(s.currentTrack)) {
      for (let i = prevLen - 1; i > activeIdx; i--) {
        androidBridge.removeQueueItem(i);
      }
    }
    return removed;
  },

  restoreUpcomingQueue: (tracks) => {
    for (const t of tracks) {
      get().addToQueue(t);
    }
  },

  appendAutoplayTracks: (tracks) => {
    if (tracks.length === 0) return;
    const existingIds = new Set(get().queue.map((t) => t.id));
    const fresh = tracks.filter((t) => t.id && !existingIds.has(t.id));
    if (fresh.length === 0) return;
    for (const t of fresh) {
      get().addToQueue(t);
    }
    set((s) => ({
      autoplayTrackIds: Array.from(new Set([...s.autoplayTrackIds, ...fresh.map((t) => t.id)])),
    }));
  },

  setAutoplayLoading: (loading) => set({ autoplayLoading: loading }),

  clearQueue: () => {
    set({ queue: [], queueIndex: -1, autoplayTrackIds: [], currentTrack: null, status: 'stopped', positionMs: 0, positionSyncPerfMs: nowPerfMs() });
    youtubePlayer.stop();
    if (androidBridge.isAndroid()) androidBridge.stop();
    else androidBridge.stopDesktopStream();
  },

  togglePlayPause: () => {
    const s = get();
    if (!s.currentTrack) return;
    const ytActive = isYouTubeTrack(s.currentTrack);

    if (s.status === 'playing') {
      set({ status: 'paused', positionSyncPerfMs: nowPerfMs() });
      if (ytActive) {
        youtubePlayer.pause();
      } else if (androidBridge.isAndroid()) {
        androidBridge.setPlaying(false);
      } else if (isNetworkStreamUri(s.currentTrack.sourceUri)) {
        androidBridge.pauseDesktopStream();
      } else if (tauriClient.isDesktop()) {
        void tauriClient.audioPause();
      }
    } else {
      set({ status: 'playing', positionSyncPerfMs: nowPerfMs() });
      if (ytActive) {
        youtubePlayer.play();
      } else if (androidBridge.isAndroid()) {
        androidBridge.setPlaying(true);
      } else if (isNetworkStreamUri(s.currentTrack.sourceUri)) {
        if (!androidBridge.resumeDesktopStream()) {
          androidBridge.playDesktopStreamUrl(s.currentTrack.sourceUri, s.volume, s.muted, s.playbackSpeed, true);
        }
      } else if (tauriClient.isDesktop()) {
        void tauriClient.audioResume();
      }
    }
  },

  setStatus: (status) => set({ status, positionSyncPerfMs: nowPerfMs() }),

  stop: () => {
    set({ status: 'stopped', positionMs: 0, positionSyncPerfMs: nowPerfMs() });
    youtubePlayer.stop();
    if (androidBridge.isAndroid()) {
      androidBridge.stop();
    } else {
      androidBridge.stopDesktopStream();
      if (tauriClient.isDesktop()) void tauriClient.audioStop();
    }
  },

  nextTrack: () => {
    const s = get();
    if (s.queue.length === 0) return;

    const hasAnyYouTube = s.queue.some((t) => isYouTubeTrack(t));
    if (androidBridge.isAndroid() && !hasAnyYouTube) {
      androidBridge.next();
      return;
    }

    if (s.repeatMode === 'one' && s.currentTrack) {
      set((st) => ({
        positionMs: 0,
        status: 'playing',
        activeTrackInstanceId: st.activeTrackInstanceId + 1,
      }));
      dispatchTrackExclusive(s.currentTrack, s.queue, s.queueIndex, true, get, set);
      return;
    }

    let nextIndex: number;
    if (s.shuffle && s.queue.length > 1) {
      do {
        nextIndex = Math.floor(Math.random() * s.queue.length);
      } while (nextIndex === s.queueIndex);
    } else if (s.queueIndex + 1 < s.queue.length) {
      nextIndex = s.queueIndex + 1;
    } else if (s.repeatMode === 'all') {
      nextIndex = 0;
    } else {
      set({ status: 'stopped', positionMs: 0 });
      youtubePlayer.stop();
      if (androidBridge.isAndroid()) androidBridge.stop();
      else {
        androidBridge.stopDesktopStream();
        if (tauriClient.isDesktop()) void tauriClient.audioStop();
      }
      return;
    }

    const next = s.queue[nextIndex];
    if (!next) return;
    set((st) => ({
      queueIndex: nextIndex,
      currentTrack: next,
      durationMs: next.durationMs,
      positionMs: 0,
      playbackError: null,
      activeTrackInstanceId: st.activeTrackInstanceId + 1,
      status: next.providerId === 'remote_api' && !isNetworkStreamUri(next.sourceUri) ? 'buffering' : 'playing',
      history: s.currentTrack
        ? [s.currentTrack, ...s.history.filter((t) => t.id !== s.currentTrack?.id)].slice(0, 100)
        : s.history,
    }));
    if (next.providerId === 'remote_api' && !isNetworkStreamUri(next.sourceUri)) {
      const targetInstanceId = get().activeTrackInstanceId;
      void import('@/services/remoteApi').then(async ({ matchAndResolveOfficialTrack, officialTrackToDomain }) => {
        const res = await matchAndResolveOfficialTrack({
          id: next.id,
          title: next.title,
          artist: next.artistName,
          album: next.albumTitle,
          durationMs: next.durationMs,
          artworkUrl: next.artworkPath ?? null,
          releaseYear: next.releaseYear ?? null,
          genre: next.genre ?? null,
          previewUrl: next.previewFallbackUri ?? null,
        });
        if (get().activeTrackInstanceId !== targetInstanceId) return;
        if (res.ok && res.stream?.url) {
          const resolved = officialTrackToDomain(
            {
              id: next.id,
              title: next.title,
              artist: next.artistName,
              album: next.albumTitle,
              durationMs: next.durationMs,
              artworkUrl: next.artworkPath ?? null,
              releaseYear: next.releaseYear ?? null,
              genre: next.genre ?? null,
              previewUrl: next.previewFallbackUri ?? null,
            },
            res.stream,
            res.matchedTrackId,
            res.fallbackStreams
          );
          resolved.liked = next.liked;
          set((st) => ({
            queue: st.queue.map((item, i) => (i === nextIndex ? resolved : item)),
            currentTrack: resolved,
            status: 'playing',
          }));
          dispatchTrackExclusive(resolved, get().queue, nextIndex, true, get, set);
        } else {
          set({ status: 'stopped', playbackError: res.error ?? 'Stream unavailable' });
        }
      });
      return;
    }
    dispatchTrackExclusive(next, s.queue, nextIndex, true, get, set);
    preloadUpcoming(s.queue, nextIndex);
  },

  previousTrack: () => {
    const s = get();
    const hasAnyYouTube = s.queue.some((t) => isYouTubeTrack(t));
    if (androidBridge.isAndroid() && !hasAnyYouTube) {
      androidBridge.previous();
      return;
    }

    if (s.positionMs > 3000) {
      get().seek(0);
      return;
    }
    if (s.queue.length === 0) return;
    const prevIndex =
      s.queueIndex > 0 ? s.queueIndex - 1 : s.repeatMode === 'all' ? s.queue.length - 1 : 0;
    const prev = s.queue[prevIndex];
    if (!prev) return;
    set((st) => ({
      queueIndex: prevIndex,
      currentTrack: prev,
      durationMs: prev.durationMs,
      positionMs: 0,
      playbackError: null,
      activeTrackInstanceId: st.activeTrackInstanceId + 1,
      status: prev.providerId === 'remote_api' && !isNetworkStreamUri(prev.sourceUri) ? 'buffering' : 'playing',
    }));
    if (prev.providerId === 'remote_api' && !isNetworkStreamUri(prev.sourceUri)) {
      const targetInstanceId = get().activeTrackInstanceId;
      void import('@/services/remoteApi').then(async ({ matchAndResolveOfficialTrack, officialTrackToDomain }) => {
        const res = await matchAndResolveOfficialTrack({
          id: prev.id,
          title: prev.title,
          artist: prev.artistName,
          album: prev.albumTitle,
          durationMs: prev.durationMs,
          artworkUrl: prev.artworkPath ?? null,
          releaseYear: prev.releaseYear ?? null,
          genre: prev.genre ?? null,
          previewUrl: prev.previewFallbackUri ?? null,
        });
        if (get().activeTrackInstanceId !== targetInstanceId) return;
        if (res.ok && res.stream?.url) {
          const resolved = officialTrackToDomain(
            {
              id: prev.id,
              title: prev.title,
              artist: prev.artistName,
              album: prev.albumTitle,
              durationMs: prev.durationMs,
              artworkUrl: prev.artworkPath ?? null,
              releaseYear: prev.releaseYear ?? null,
              genre: prev.genre ?? null,
              previewUrl: prev.previewFallbackUri ?? null,
            },
            res.stream,
            res.matchedTrackId,
            res.fallbackStreams
          );
          resolved.liked = prev.liked;
          set((st) => ({
            queue: st.queue.map((item, i) => (i === prevIndex ? resolved : item)),
            currentTrack: resolved,
            status: 'playing',
          }));
          dispatchTrackExclusive(resolved, get().queue, prevIndex, true, get, set);
        } else {
          set({ status: 'stopped', playbackError: res.error ?? 'Stream unavailable' });
        }
      });
      return;
    }
    dispatchTrackExclusive(prev, s.queue, prevIndex, true, get, set);
  },

  seek: (positionMs) => {
    const s = get();
    const maxDur = s.durationMs > 0 ? s.durationMs : Math.max(0, positionMs);
    const clamped = clamp(Math.round(positionMs), 0, maxDur);
    set({ positionMs: clamped, positionSyncPerfMs: nowPerfMs() });
    if (isYouTubeTrack(s.currentTrack)) {
      youtubePlayer.seekTo(clamped);
    } else if (androidBridge.isAndroid()) {
      androidBridge.seekTo(clamped);
    } else if (isNetworkStreamUri(s.currentTrack?.sourceUri)) {
      androidBridge.seekDesktopStream(clamped);
    } else if (tauriClient.isDesktop()) {
      void tauriClient.audioSeek(clamped);
    }
  },

  setVolume: (volume) => {
    const clamped = clamp(volume, 0, 1);
    const muted = clamped <= 0;
    set({ volume: clamped, muted });
    youtubePlayer.updateParams(clamped, muted, get().playbackSpeed);
    if (androidBridge.isAndroid()) {
      androidBridge.setVolume(clamped, muted);
    } else {
      androidBridge.updateDesktopStreamParams(clamped, muted, get().playbackSpeed);
      if (tauriClient.isDesktop()) {
        void tauriClient.audioSetVolume(clamped);
        void tauriClient.audioSetMuted(muted);
      }
    }
  },

  adjustVolume: (delta) => {
    const next = clamp(Number((get().volume + delta).toFixed(2)), 0, 1);
    get().setVolume(next);
  },

  toggleMute: () => {
    const nextMuted = !get().muted;
    set({ muted: nextMuted });
    youtubePlayer.updateParams(get().volume, nextMuted, get().playbackSpeed);
    if (androidBridge.isAndroid()) {
      androidBridge.setVolume(get().volume, nextMuted);
    } else {
      androidBridge.updateDesktopStreamParams(get().volume, nextMuted, get().playbackSpeed);
      if (tauriClient.isDesktop()) void tauriClient.audioSetMuted(nextMuted);
    }
  },

  toggleShuffle: () => {
    set((s) => ({ shuffle: !s.shuffle }));
    if (androidBridge.isAndroid()) {
      const s = get();
      androidBridge.setShuffleRepeat(s.shuffle, s.repeatMode);
    }
  },

  cycleRepeat: () => {
    set((s) => {
      const order: RepeatMode[] = ['off', 'all', 'one'];
      const next = order[(order.indexOf(s.repeatMode) + 1) % order.length] ?? 'off';
      return { repeatMode: next };
    });
    if (androidBridge.isAndroid()) {
      const s = get();
      androidBridge.setShuffleRepeat(s.shuffle, s.repeatMode);
    }
  },

  setPlaybackSpeed: (speed) => {
    const clamped = clamp(Number(speed.toFixed(2)), 0.5, 2.0);
    set({ playbackSpeed: clamped, positionSyncPerfMs: nowPerfMs() });
    youtubePlayer.updateParams(get().volume, get().muted, clamped);
    if (androidBridge.isAndroid()) {
      androidBridge.setSpeed(clamped);
    } else {
      androidBridge.updateDesktopStreamParams(get().volume, get().muted, clamped);
      if (tauriClient.isDesktop()) void tauriClient.audioSetSpeed(clamped);
    }
  },

  setEqState: (patch) => {
    set((s) => ({ ...s, ...patch }));
    pushDspToBackend(get);
  },

  setCrossfadeMs: (ms) => {
    set({ crossfadeMs: clamp(Math.round(ms), 0, 12000) });
    pushDspToBackend(get);
  },

  setGaplessEnabled: (enabled) => {
    set({ gaplessEnabled: enabled });
    pushDspToBackend(get);
  },

  setNormalizationEnabled: (enabled) => {
    set({ normalizationEnabled: enabled });
    pushDspToBackend(get);
  },

  setSkipSilenceEnabled: (enabled) => {
    set({ skipSilenceEnabled: enabled });
    if (androidBridge.isAndroid()) {
      androidBridge.setSkipSilenceEnabled(enabled);
    }
    pushDspToBackend(get);
  },

  setMonoAudio: (enabled) => {
    set({ monoAudio: enabled });
    pushDspToBackend(get);
  },

  setBalance: (balance) => {
    set({ balance: clamp(Number(balance.toFixed(2)), -1, 1) });
    pushDspToBackend(get);
  },

  setOutputDevices: (devices) => set({ outputDevices: devices }),

  setSelectedDeviceId: (deviceId) => {
    set({ selectedDeviceId: deviceId });
    if (deviceId && !androidBridge.isAndroid() && tauriClient.isDesktop()) {
      void tauriClient.audioSetDevice(deviceId);
    }
  },

  toggleCurrentTrackLike: () => {
    const cur = get().currentTrack;
    if (!cur) return;
    const nextLiked = !cur.liked;
    const updated = { ...cur, liked: nextLiked };
    set((s) => ({
      currentTrack: updated,
      queue: s.queue.map((t) => (String(t.id) === String(updated.id) ? updated : t)),
    }));
    androidBridge.haptic();
    void import('@/stores/libraryStore').then(({ useLibraryStore }) => {
      void useLibraryStore.getState().toggleLikeTrackRecord(cur);
    });
  },

  setSleepTimerMinutes: (minutes) => {
    const enabled = Boolean(minutes && minutes > 0);
    const durMs = enabled ? (minutes as number) * 60_000 : 0;
    if (androidBridge.isAndroid()) {
      androidBridge.setSleepTimerEndOfTrack(false);
      androidBridge.setSleepTimerDurationMs(durMs);
    }
    set({
      sleepTimerEndAt: enabled ? Date.now() + durMs : null,
      sleepTimerMode: enabled ? 'duration' : 'off',
    });
  },

  setSleepTimerEndOfTrack: (enabled) => {
    if (androidBridge.isAndroid()) {
      androidBridge.setSleepTimerEndOfTrack(enabled);
      if (enabled) androidBridge.setSleepTimerDurationMs(0);
    }
    set({
      sleepTimerEndAt: null,
      sleepTimerMode: enabled ? 'end_of_track' : 'off',
    });
  },

  setYoutubeTheaterOpen: (open) => set({ youtubeTheaterOpen: open }),

  bindCustomYouTubeVideo: (trackId, urlOrVideoId) => {
    const parsedId = parseYouTubeVideoId(urlOrVideoId);
    if (!parsedId) return false;
    const s = get();
    const target = s.queue.find((t) => t.id === trackId) ?? (s.currentTrack?.id === trackId ? s.currentTrack : null);
    if (!target) return false;

    const upgraded: Track = {
      ...target,
      providerId: 'youtube',
      durationMs: target.fullDurationMs && target.fullDurationMs > 30_000 ? target.fullDurationMs : target.durationMs,
      sourceUri: `youtube://${parsedId}`,
      youtubeVideoId: parsedId,
      youtubeCandidates: [parsedId],
      previewFallbackUri: target.previewFallbackUri ?? (target.sourceUri.startsWith('https://') ? target.sourceUri : null),
      isPreview: false,
      youtubeTried: true,
    };

    set((state) => ({
      queue: state.queue.map((t) => (t.id === trackId ? upgraded : t)),
      currentTrack: state.currentTrack?.id === trackId ? upgraded : state.currentTrack,
      durationMs: state.currentTrack?.id === trackId ? upgraded.durationMs : state.durationMs,
      positionMs: state.currentTrack?.id === trackId ? 0 : state.positionMs,
      activeTrackInstanceId: state.currentTrack?.id === trackId ? state.activeTrackInstanceId + 1 : state.activeTrackInstanceId,
      status: state.currentTrack?.id === trackId ? 'playing' : state.status,
    }));

    if (s.currentTrack?.id === trackId) {
      dispatchTrackExclusive(upgraded, get().queue, get().queueIndex, true, get, set);
    }
    return true;
  },

  fallbackCurrentTrackToPreview: () => {
    const s = get();
    const cur = s.currentTrack;
    if (!cur) return false;
    const fallbackUri = cur.previewFallbackUri;
    if (!fallbackUri || !fallbackUri.startsWith('https://')) {
      set({ status: 'stopped', positionMs: 0 });
      return false;
    }
    const downgraded: Track = {
      ...cur,
      providerId: 'itunes_preview',
      sourceUri: fallbackUri,
      durationMs: 30_000,
      youtubeVideoId: null,
      youtubeCandidates: [],
      isPreview: true,
      youtubeTried: true,
    };
    set((state) => ({
      currentTrack: downgraded,
      durationMs: 30_000,
      positionMs: 0,
      activeTrackInstanceId: state.activeTrackInstanceId + 1,
      status: 'playing',
      queue: state.queue.map((t) => (t.id === cur.id ? downgraded : t)),
    }));
    dispatchTrackExclusive(downgraded, get().queue, get().queueIndex, true, get, set);
    return true;
  },

  syncFromBackend: (patch) => {
    set((s) => {
      let nextCurrent = s.currentTrack;
      let nextQueueIdx = s.queueIndex;
      if (typeof patch.queueIndex === 'number' && patch.queueIndex >= 0 && patch.queueIndex < s.queue.length) {
        nextQueueIdx = patch.queueIndex;
        const matched = s.queue[patch.queueIndex];
        if (matched) nextCurrent = matched;
      } else if (patch.trackId) {
        const idx = s.queue.findIndex((t) => t.id === patch.trackId);
        if (idx >= 0) {
          nextQueueIdx = idx;
          nextCurrent = s.queue[idx] ?? nextCurrent;
        }
      }
      const nextSleepEndAt =
        patch.sleepTimerEndAtMs !== undefined
          ? patch.sleepTimerEndAtMs && patch.sleepTimerEndAtMs > 0
            ? patch.sleepTimerEndAtMs
            : null
          : s.sleepTimerEndAt;
      const nextSleepMode =
        typeof patch.sleepTimerEndOfTrack === 'boolean' && patch.sleepTimerEndOfTrack
          ? 'end_of_track'
          : nextSleepEndAt
            ? 'duration'
            : typeof patch.sleepTimerEndOfTrack === 'boolean' && s.sleepTimerMode === 'end_of_track'
              ? 'off'
              : patch.sleepTimerEndAtMs === null && s.sleepTimerMode === 'duration'
                ? 'off'
                : s.sleepTimerMode;
      const {
        trackId: _tid,
        queueIndex: _qIdx,
        sleepTimerEndOfTrack: _steot,
        sleepTimerEndAtMs: _stea,
        ...rest
      } = patch;
      const clockChanged =
        patch.positionMs !== undefined ||
        patch.status !== undefined ||
        patch.playbackSpeed !== undefined ||
        patch.durationMs !== undefined;
      return {
        ...s,
        ...rest,
        positionSyncPerfMs: clockChanged ? nowPerfMs() : s.positionSyncPerfMs,
        queueIndex: nextQueueIdx,
        currentTrack: nextCurrent,
        sleepTimerEndAt: nextSleepEndAt,
        sleepTimerMode: nextSleepMode,
      };
    });
    if (typeof patch.positionMs === 'number') {
      setPlaybackPosition(patch.positionMs, patch.bufferedPositionMs);
    }
  },

  hydrateFromNativeSnapshot: (snap: AndroidFullPlaybackSnapshot) => {
    const hydrateSerializedTrack = (
      raw: AndroidSerializedQueueTrack,
      existing?: Track,
      likedOverride?: boolean
    ): Track => ({
      ...(existing ?? {}),
      id: raw.id,
      providerId: raw.providerId ?? existing?.providerId ?? 'remote_api',
      externalId: existing?.externalId ?? raw.matchedRemoteId ?? null,
      albumId: existing?.albumId ?? null,
      artistId: existing?.artistId ?? null,
      title: raw.title || existing?.title || 'Untitled',
      artistName: raw.artistName || existing?.artistName || 'Unknown Artist',
      albumTitle: raw.albumTitle || existing?.albumTitle || 'Single',
      trackNumber: existing?.trackNumber ?? null,
      discNumber: existing?.discNumber ?? 1,
      durationMs: raw.durationMs > 0 ? raw.durationMs : (existing?.durationMs ?? 0),
      releaseYear: existing?.releaseYear ?? null,
      genre: existing?.genre ?? null,
      sampleRate: raw.sampleRateHz ?? existing?.sampleRate ?? null,
      bitDepth: raw.bitDepth ?? existing?.bitDepth ?? null,
      bitrateKbps: raw.bitrateKbps ?? existing?.bitrateKbps ?? null,
      codec: raw.codec ?? existing?.codec ?? null,
      artworkPath: raw.artworkPath ?? existing?.artworkPath ?? null,
      sourceUri: raw.sourceUri || existing?.sourceUri || '',
      fullDurationMs: existing?.fullDurationMs,
      isPreview: existing?.isPreview,
      youtubeVideoId: existing?.youtubeVideoId ?? null,
      youtubeCandidates: existing?.youtubeCandidates,
      previewFallbackUri: existing?.previewFallbackUri ?? null,
      youtubeTried: existing?.youtubeTried,
      matchedRemoteId: raw.matchedRemoteId ?? existing?.matchedRemoteId ?? null,
      fallbackStreams: existing?.fallbackStreams,
      liked: typeof likedOverride === 'boolean' ? likedOverride : Boolean(raw.liked ?? existing?.liked),
      playCount: existing?.playCount ?? 0,
      dateAdded: existing?.dateAdded ?? new Date().toISOString(),
    });

    set((s) => {
      const existingById = new Map<string, Track>();
      for (const item of s.queue) {
        existingById.set(item.id, item);
      }
      if (s.currentTrack) {
        existingById.set(s.currentTrack.id, s.currentTrack);
      }

      let nextQueue = s.queue;
      let nextIndex = s.queueIndex;
      let nextCurrent = s.currentTrack;

      if (Array.isArray(snap.queue) && snap.queue.length > 0) {
        nextQueue = snap.queue.map((raw, idx) => {
          const isCur = idx === snap.currentIndex || (snap.currentTrack?.id != null && raw.id === snap.currentTrack.id);
          return hydrateSerializedTrack(
            raw,
            existingById.get(raw.id),
            isCur && typeof snap.isLiked === 'boolean' ? snap.isLiked : undefined
          );
        });
        if (snap.currentIndex >= 0 && snap.currentIndex < nextQueue.length) {
          nextIndex = snap.currentIndex;
        } else if (snap.currentTrack) {
          const foundIdx = nextQueue.findIndex((t) => t.id === snap.currentTrack?.id);
          nextIndex = foundIdx >= 0 ? foundIdx : 0;
        } else {
          nextIndex = 0;
        }
        nextCurrent = nextQueue[nextIndex] ?? null;
      } else if (snap.currentTrack) {
        const hydratedCurrent = hydrateSerializedTrack(
          snap.currentTrack,
          existingById.get(snap.currentTrack.id),
          typeof snap.isLiked === 'boolean' ? snap.isLiked : undefined
        );
        nextQueue = [hydratedCurrent];
        nextIndex = 0;
        nextCurrent = hydratedCurrent;
      } else if (s.status !== 'buffering') {
        nextQueue = s.queue;
        nextIndex = s.queueIndex;
        nextCurrent = s.currentTrack;
      }

      const nextStatus: PlaybackStatus = snap.isBuffering
        ? 'buffering'
        : snap.status ?? (typeof snap.isPlaying === 'boolean' ? (snap.isPlaying ? 'playing' : 'paused') : s.status);

      const nowMs = Date.now();
      let nextSleepEndAt: number | null = s.sleepTimerEndAt;
      let nextSleepMode: PlayerState['sleepTimerMode'] = s.sleepTimerMode;
      if (snap.sleepTimerEndOfTrack) {
        nextSleepEndAt = null;
        nextSleepMode = 'end_of_track';
      } else if (typeof snap.sleepTimerRemainingMs === 'number' && snap.sleepTimerRemainingMs > 0) {
        nextSleepEndAt = nowMs + snap.sleepTimerRemainingMs;
        nextSleepMode = 'duration';
      } else if (typeof snap.sleepTimerEndAtMs === 'number' && snap.sleepTimerEndAtMs > nowMs) {
        nextSleepEndAt = snap.sleepTimerEndAtMs;
        nextSleepMode = 'duration';
      } else {
        nextSleepEndAt = null;
        nextSleepMode = 'off';
      }

      return {
        queue: nextQueue,
        queueIndex: nextIndex,
        currentTrack: nextCurrent,
        status: nextStatus,
        positionMs: typeof snap.positionMs === 'number' ? Math.max(0, snap.positionMs) : s.positionMs,
        positionSyncPerfMs: nowPerfMs(),
        bufferedPositionMs:
          typeof snap.bufferedPositionMs === 'number' ? Math.max(0, snap.bufferedPositionMs) : s.bufferedPositionMs,
        durationMs:
          typeof snap.durationMs === 'number' && snap.durationMs > 0
            ? snap.durationMs
            : (nextCurrent?.durationMs ?? s.durationMs),
        volume: typeof snap.volume === 'number' ? snap.volume : s.volume,
        muted: typeof snap.muted === 'boolean' ? snap.muted : s.muted,
        playbackSpeed:
          typeof snap.playbackSpeed === 'number' && snap.playbackSpeed > 0 ? snap.playbackSpeed : s.playbackSpeed,
        shuffle:
          typeof snap.shuffleMode === 'boolean'
            ? snap.shuffleMode
            : typeof snap.shuffle === 'boolean'
              ? snap.shuffle
              : s.shuffle,
        repeatMode: snap.repeatMode ?? s.repeatMode,
        audioQualityLabel:
          snap.audioFormatSpec !== undefined
            ? (snap.audioFormatSpec ?? null)
            : snap.audioQualityLabel !== undefined
              ? (snap.audioQualityLabel ?? null)
              : s.audioQualityLabel,
        isLossless: typeof snap.isLossless === 'boolean' ? snap.isLossless : s.isLossless,
        isHiRes: typeof snap.isHiRes === 'boolean' ? snap.isHiRes : s.isHiRes,
        limiterActive: typeof snap.limiterActive === 'boolean' ? snap.limiterActive : s.limiterActive,
        skipSilenceEnabled:
          typeof snap.skipSilenceEnabled === 'boolean' ? snap.skipSilenceEnabled : s.skipSilenceEnabled,
        usbBitPerfectActive:
          typeof snap.usbBitPerfectActive === 'boolean' ? snap.usbBitPerfectActive : s.usbBitPerfectActive,
        activeSourceTag: snap.activeSourceTag !== undefined ? (snap.activeSourceTag ?? null) : s.activeSourceTag,
        nativePalette: snap.palette !== undefined ? (snap.palette ?? null) : s.nativePalette,
        playbackError: snap.error !== undefined ? (snap.error ?? null) : s.playbackError,
        eqPresetName:
          typeof snap.activeEqPreset === 'string' && snap.activeEqPreset.trim().length > 0
            ? snap.activeEqPreset
            : s.eqPresetName,
        sleepTimerEndAt: nextSleepEndAt,
        sleepTimerMode: nextSleepMode,
      };
    });

    // Update autoplaySimilar directly without echoing back to native prefs
    if (
      typeof snap.autoplayEnabled === 'boolean' &&
      useUiStore.getState().autoplaySimilar !== snap.autoplayEnabled
    ) {
      useUiStore.setState({ autoplaySimilar: snap.autoplayEnabled });
    }
  },
}));

// Mirror coarse position writes (seek, reset, hydrate, track change) into the isolated time store.
// Native 1s ticks write ONLY to `playbackTimeStore`, so a playing song never re-renders React pages.
usePlayerStore.subscribe((s, prev) => {
  if (s.positionSyncPerfMs === prev.positionSyncPerfMs && s.positionMs === prev.positionMs) return;
  const trackChanged = (s.currentTrack?.id ?? null) !== (prev.currentTrack?.id ?? null);
  if (trackChanged || s.positionMs !== prev.positionMs || s.status === 'stopped') {
    setPlaybackPosition(s.positionMs, s.bufferedPositionMs);
  } else {
    playbackTimeStore.setState({ syncPerfMs: s.positionSyncPerfMs || nowPerfMs() });
  }
});
