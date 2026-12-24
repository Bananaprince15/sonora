export type ThemeMode = 'dark' | 'light';

export type AudioQuality = 'auto' | 'low' | 'normal' | 'high' | 'lossless';

export interface GeneralSettings {
  language: string;
  theme: ThemeMode;
  minimizeToTray: boolean;
  closeToTray: boolean;
  startWithOs: boolean;
  animationsEnabled: boolean;
  uiScale: number;
}

export interface PlaybackSettings {
  streamingQuality: AudioQuality;
  localQuality: AudioQuality;
  crossfadeMs: number;
  gaplessPlayback: boolean;
  normalization: boolean;
  autoplay: boolean;
  monoAudio: boolean;
  playbackSpeed: number;
  balance: number;
  outputDeviceId: string | null;
}

export interface PrivacySettings {
  saveListeningHistory: boolean;
  privateListening: boolean;
  allowExternalMetadata: boolean;
  allowLrclibLyrics: boolean;
}
