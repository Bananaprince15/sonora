import type { DspSettingsIpc } from '@/types/ipc';
import type { PlaybackStatus, RepeatMode, Track } from '@/types/domain';

export interface AndroidPlaybackSnapshot {
  status: PlaybackStatus;
  trackId: string | null;
  queueIndex: number;
  positionMs: number;
  durationMs: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  playbackSpeed: number;
  error: string | null;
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
  setDsp: (dspJson: string) => void;
  getSnapshotJson: () => string;
  scanDeviceMusic: () => void;
  pickSafMusicFolder: () => void;
  pickSafAudioFiles: () => void;
  performHaptic: () => void;
  setSystemBarColors: (statusHex: string, navHex: string) => void;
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
 * Exclusive desktop-only network stream element used strictly for HTTP/HTTPS live radio,
 * podcast enclosures, or OpenSubsonic URLs on Desktop (never used on Android, where Media3
 * handles both local and network streams in a single Foreground Service).
 */
let desktopNetworkAudio: HTMLAudioElement | null = null;

function ensureDesktopNetworkAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined' || getNativeBridge()) {
    return null;
  }
  if (!desktopNetworkAudio) {
    desktopNetworkAudio = new Audio();
    desktopNetworkAudio.preload = 'auto';
  }
  return desktopNetworkAudio;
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

  setSystemBars(statusHex: string, navHex = '#000000'): void {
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

  // Desktop network stream helper (stops immediately whenever local CPAL file plays)
  playDesktopStreamUrl(url: string, volume: number, muted: boolean, speed: number, autoPlay: boolean): void {
    const audio = ensureDesktopNetworkAudio();
    if (!audio) return;
    audio.src = url;
    audio.volume = muted ? 0 : Math.max(0, Math.min(1, volume));
    audio.playbackRate = speed;
    if (autoPlay) {
      void audio.play().catch(() => {});
    }
  },

  pauseDesktopStream(): void {
    desktopNetworkAudio?.pause();
  },

  resumeDesktopStream(): boolean {
    if (desktopNetworkAudio && desktopNetworkAudio.src) {
      void desktopNetworkAudio.play().catch(() => {});
      return true;
    }
    return false;
  },

  stopDesktopStream(): void {
    if (desktopNetworkAudio) {
      desktopNetworkAudio.pause();
      desktopNetworkAudio.removeAttribute('src');
      desktopNetworkAudio.load();
    }
  },

  isDesktopStreamActive(): boolean {
    return Boolean(desktopNetworkAudio && desktopNetworkAudio.src);
  },

  getDesktopStreamSnapshot(): { positionMs: number; durationMs: number; playing: boolean; ended: boolean } | null {
    if (!desktopNetworkAudio || !desktopNetworkAudio.src) return null;
    const dur = Number.isFinite(desktopNetworkAudio.duration) ? Math.round(desktopNetworkAudio.duration * 1000) : 0;
    return {
      positionMs: Math.round((desktopNetworkAudio.currentTime || 0) * 1000),
      durationMs: dur,
      playing: !desktopNetworkAudio.paused && !desktopNetworkAudio.ended,
      ended: desktopNetworkAudio.ended,
    };
  },

  seekDesktopStream(positionMs: number): void {
    if (desktopNetworkAudio && desktopNetworkAudio.src && Number.isFinite(desktopNetworkAudio.duration)) {
      desktopNetworkAudio.currentTime = Math.max(0, positionMs / 1000);
    }
  },

  updateDesktopStreamParams(volume: number, muted: boolean, speed: number): void {
    if (desktopNetworkAudio) {
      desktopNetworkAudio.volume = muted ? 0 : Math.max(0, Math.min(1, volume));
      desktopNetworkAudio.playbackRate = speed;
    }
  },
};
