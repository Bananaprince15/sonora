import { create } from 'zustand';
import { androidBridge } from '@/services/androidBridge';
import { tauriClient } from '@/services/tauriClient';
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

export interface PlayerState {
  currentTrack: Track | null;
  status: PlaybackStatus;
  positionMs: number;
  durationMs: number;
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
  history: Track[];
  sleepTimerEndAt: number | null;
  // Actions
  setTrack: (track: Track, autoPlay?: boolean) => void;
  setQueue: (tracks: Track[], startIndex?: number, autoPlay?: boolean) => void;
  addToQueue: (track: Track) => void;
  playNextInQueue: (track: Track) => void;
  removeFromQueue: (index: number) => void;
  reorderQueue: (fromIndex: number, toIndex: number) => void;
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
  setMonoAudio: (enabled: boolean) => void;
  setBalance: (balance: number) => void;
  setOutputDevices: (devices: AudioDeviceInfo[]) => void;
  setSelectedDeviceId: (deviceId: string | null) => void;
  toggleCurrentTrackLike: () => void;
  setSleepTimerMinutes: (minutes: number | null) => void;
  syncFromBackend: (
    patch: Partial<
      Pick<
        PlayerState,
        | 'status'
        | 'positionMs'
        | 'durationMs'
        | 'volume'
        | 'muted'
        | 'playbackSpeed'
        | 'shuffle'
        | 'repeatMode'
      >
    > & { trackId?: string | null; queueIndex?: number }
  ) => void;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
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

function pushDspToBackend(get: () => PlayerState): void {
  const payload = buildDspPayload(get());
  if (androidBridge.isAndroid()) {
    androidBridge.setDsp(payload);
    return;
  }
  if (tauriClient.isDesktop()) {
    void tauriClient.audioSetDsp(payload);
  }
}

function dispatchDesktopTrack(track: Track, autoPlay: boolean, get: () => PlayerState): void {
  if (androidBridge.isAndroid()) return;

  if (isNetworkStreamUri(track.sourceUri)) {
    if (tauriClient.isDesktop()) {
      void tauriClient.audioStop();
    }
    const s = get();
    androidBridge.playDesktopStreamUrl(track.sourceUri, s.volume, s.muted, s.playbackSpeed, autoPlay);
    return;
  }

  // Stop any desktop network stream immediately so only ONE engine plays at a time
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
  if (next?.sourceUri && !isNetworkStreamUri(next.sourceUri) && !next.sourceUri.startsWith('content://')) {
    void tauriClient.audioPreloadNext(next.sourceUri);
  }
}

export const usePlayerStore = create<PlayerState>((set, get) => ({
  currentTrack: null,
  status: 'stopped',
  positionMs: 0,
  durationMs: 0,
  volume: 0.85,
  muted: false,
  shuffle: false,
  repeatMode: 'off',
  playbackSpeed: 1.0,
  eqEnabled: false,
  eqPresetName: 'Flat',
  eqBandsDb: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  eqPreampDb: 0,
  bassBoostDb: 0,
  trebleBoostDb: 0,
  crossfadeMs: 0,
  gaplessEnabled: true,
  normalizationEnabled: true,
  monoAudio: false,
  balance: 0,
  outputDevices: [{ id: 'default', name: 'System Default Output', isDefault: true }],
  selectedDeviceId: 'default',
  queue: [],
  queueIndex: -1,
  history: [],
  sleepTimerEndAt: null,

  setTrack: (track, autoPlay = true) => {
    const prev = get().currentTrack;
    set((s) => ({
      queue: [track],
      queueIndex: 0,
      currentTrack: track,
      durationMs: track.durationMs,
      positionMs: 0,
      status: autoPlay ? 'playing' : 'paused',
      history: prev ? [prev, ...s.history.filter((t) => t.id !== prev.id)].slice(0, 100) : s.history,
    }));
    if (androidBridge.isAndroid()) {
      androidBridge.loadQueue([track], 0, autoPlay);
      pushDspToBackend(get);
    } else {
      dispatchDesktopTrack(track, autoPlay, get);
    }
  },

  setQueue: (tracks, startIndex = 0, autoPlay = true) => {
    if (tracks.length === 0) {
      set({ queue: [], queueIndex: -1 });
      if (androidBridge.isAndroid()) androidBridge.stop();
      return;
    }
    const idx = clamp(startIndex, 0, tracks.length - 1);
    const chosen = tracks[idx] ?? null;
    set({
      queue: [...tracks],
      queueIndex: idx,
      currentTrack: chosen,
      durationMs: chosen?.durationMs ?? 0,
      positionMs: 0,
      status: chosen ? (autoPlay ? 'playing' : 'paused') : 'stopped',
    });
    if (androidBridge.isAndroid()) {
      androidBridge.loadQueue(tracks, idx, autoPlay);
      pushDspToBackend(get);
    } else if (chosen) {
      dispatchDesktopTrack(chosen, autoPlay, get);
      preloadUpcoming(tracks, idx);
    }
  },

  addToQueue: (track) => {
    set((s) => {
      const nextQueue = [...s.queue, track];
      const nextIdx = s.queueIndex === -1 ? 0 : s.queueIndex;
      preloadUpcoming(nextQueue, nextIdx);
      return { queue: nextQueue, queueIndex: nextIdx };
    });
    if (androidBridge.isAndroid()) {
      const s = get();
      androidBridge.loadQueue(s.queue, Math.max(0, s.queueIndex), s.status === 'playing');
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
    if (androidBridge.isAndroid()) {
      const s = get();
      androidBridge.loadQueue(s.queue, Math.max(0, s.queueIndex), s.status === 'playing');
    }
  },

  removeFromQueue: (index) => {
    set((s) => {
      if (index < 0 || index >= s.queue.length) return s;
      const next = s.queue.filter((_, i) => i !== index);
      let nextIdx = s.queueIndex;
      if (index < s.queueIndex) nextIdx -= 1;
      else if (index === s.queueIndex) nextIdx = Math.min(nextIdx, next.length - 1);
      return { queue: next, queueIndex: next.length === 0 ? -1 : nextIdx };
    });
    if (androidBridge.isAndroid()) {
      const s = get();
      if (s.queue.length === 0) androidBridge.stop();
      else androidBridge.loadQueue(s.queue, Math.max(0, s.queueIndex), s.status === 'playing');
    }
  },

  reorderQueue: (fromIndex, toIndex) => {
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
    if (androidBridge.isAndroid()) {
      const s = get();
      androidBridge.loadQueue(s.queue, Math.max(0, s.queueIndex), s.status === 'playing');
    }
  },

  clearQueue: () => {
    set({ queue: [], queueIndex: -1 });
    if (androidBridge.isAndroid()) androidBridge.stop();
  },

  togglePlayPause: () => {
    const s = get();
    if (!s.currentTrack) return;
    if (s.status === 'playing') {
      set({ status: 'paused' });
      if (androidBridge.isAndroid()) {
        androidBridge.setPlaying(false);
      } else if (isNetworkStreamUri(s.currentTrack.sourceUri)) {
        androidBridge.pauseDesktopStream();
      } else if (tauriClient.isDesktop()) {
        void tauriClient.audioPause();
      }
    } else {
      set({ status: 'playing' });
      if (androidBridge.isAndroid()) {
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

  setStatus: (status) => set({ status }),

  stop: () => {
    set({ status: 'stopped', positionMs: 0 });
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

    if (androidBridge.isAndroid()) {
      androidBridge.next();
      return;
    }

    if (s.repeatMode === 'one' && s.currentTrack) {
      set({ positionMs: 0, status: 'playing' });
      dispatchDesktopTrack(s.currentTrack, true, get);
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
      androidBridge.stopDesktopStream();
      if (tauriClient.isDesktop()) void tauriClient.audioStop();
      return;
    }

    const next = s.queue[nextIndex];
    if (!next) return;
    set({
      queueIndex: nextIndex,
      currentTrack: next,
      durationMs: next.durationMs,
      positionMs: 0,
      status: 'playing',
      history: s.currentTrack
        ? [s.currentTrack, ...s.history.filter((t) => t.id !== s.currentTrack?.id)].slice(0, 100)
        : s.history,
    });
    dispatchDesktopTrack(next, true, get);
    preloadUpcoming(s.queue, nextIndex);
  },

  previousTrack: () => {
    const s = get();
    if (androidBridge.isAndroid()) {
      androidBridge.previous();
      return;
    }

    if (s.positionMs > 3000) {
      set({ positionMs: 0 });
      if (isNetworkStreamUri(s.currentTrack?.sourceUri)) {
        androidBridge.seekDesktopStream(0);
      } else if (tauriClient.isDesktop()) {
        void tauriClient.audioSeek(0);
      }
      return;
    }
    if (s.queue.length === 0) return;
    const prevIndex =
      s.queueIndex > 0 ? s.queueIndex - 1 : s.repeatMode === 'all' ? s.queue.length - 1 : 0;
    const prev = s.queue[prevIndex];
    if (!prev) return;
    set({
      queueIndex: prevIndex,
      currentTrack: prev,
      durationMs: prev.durationMs,
      positionMs: 0,
      status: 'playing',
    });
    dispatchDesktopTrack(prev, true, get);
  },

  seek: (positionMs) => {
    const clamped = clamp(Math.round(positionMs), 0, Math.max(0, get().durationMs));
    set({ positionMs: clamped });
    if (androidBridge.isAndroid()) {
      androidBridge.seekTo(clamped);
    } else if (isNetworkStreamUri(get().currentTrack?.sourceUri)) {
      androidBridge.seekDesktopStream(clamped);
    } else if (tauriClient.isDesktop()) {
      void tauriClient.audioSeek(clamped);
    }
  },

  setVolume: (volume) => {
    const clamped = clamp(volume, 0, 1);
    const muted = clamped <= 0;
    set({ volume: clamped, muted });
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
    set({ playbackSpeed: clamped });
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
      queue: s.queue.map((t) => (t.id === updated.id ? updated : t)),
    }));
    androidBridge.haptic();
    if (tauriClient.isDesktop() && !cur.id.startsWith('radio:') && !cur.id.startsWith('subsonic:')) {
      void tauriClient.libraryToggleLikeTrack(cur.id);
    }
  },

  setSleepTimerMinutes: (minutes) =>
    set({
      sleepTimerEndAt: minutes && minutes > 0 ? Date.now() + minutes * 60_000 : null,
    }),

  syncFromBackend: (patch) =>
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
      const { trackId: _tid, queueIndex: _qIdx, ...rest } = patch;
      return {
        ...s,
        ...rest,
        queueIndex: nextQueueIdx,
        currentTrack: nextCurrent,
      };
    }),
}));
