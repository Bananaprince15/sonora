import { create } from 'zustand';
import { androidBridge } from '@/services/androidBridge';

export type ToastTone = 'info' | 'success' | 'warning' | 'error';
export type ToastIconKind = 'queue' | 'next' | 'like' | 'pin' | 'midnight' | 'info' | 'success' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
  durationMs: number;
  artworkUrl?: string | null;
  iconKind?: ToastIconKind;
  actionLabel?: string;
  onAction?: () => void;
}

export type ChartRegion = 'global' | 'lk' | 'in' | 'gb' | 'us';
export type LiquidGlassStyle = 'clear' | 'balanced' | 'frosted';

export const SONORA_ACCENT_SWATCHES: { hex: string; label: string }[] = [
  { hex: '#0a84ff', label: 'Apple Blue' },
  { hex: '#30d158', label: 'Signal Green' },
  { hex: '#32ade6', label: 'Ice Cyan' },
  { hex: '#2dd4bf', label: 'Mint Teal' },
  { hex: '#ff9f0a', label: 'Warm Amber' },
  { hex: '#f59e0b', label: 'Studio Gold' },
  { hex: '#e5e7eb', label: 'Graphite Silver' },
];

const UI_PREFS_KEY = 'sonora.ui_prefs.v5';

interface PersistedUiPrefs {
  liteMode: boolean;
  christmasSnow: boolean;
  accentHex: string;
  feelTheBeat: boolean;
  coverMovesWithBass: boolean;
  coloursFromCover: boolean;
  hiResOutput: boolean;
  wifiQuality: 'Low' | 'High' | 'Lossless';
  mobileDataQuality: 'Low' | 'Normal' | 'High';
  downloadQuality: 'High' | 'Lossless';
  romaniseLyrics: boolean;
  lyricsTranslateEnabled: boolean;
  lyricsPronunciationEnabled: boolean;
  lyricsTargetLang: string;
  newYear2027Enabled: boolean | null;
  autoplaySimilar: boolean;
  skipSilence: boolean;
  autoUpdate: boolean;
  chartRegion: ChartRegion;
  hideDjRemixes: boolean;
  gyroTiltEnabled: boolean;
  offlineMode: boolean;
  autoDownloadLikedWifi: boolean;
  deviceEqAutoSwitch: boolean;
  liquidGlassStyle: LiquidGlassStyle;
}

const DEFAULT_PREFS: PersistedUiPrefs = {
  liteMode: false,
  christmasSnow: false,
  accentHex: '#0a84ff',
  feelTheBeat: false,
  coverMovesWithBass: true,
  coloursFromCover: true,
  hiResOutput: true,
  wifiQuality: 'High',
  mobileDataQuality: 'Low',
  downloadQuality: 'High',
  romaniseLyrics: false,
  lyricsTranslateEnabled: false,
  lyricsPronunciationEnabled: false,
  lyricsTargetLang: 'en',
  newYear2027Enabled: false,
  autoplaySimilar: true,
  skipSilence: false,
  autoUpdate: true,
  chartRegion: 'global',
  hideDjRemixes: true,
  gyroTiltEnabled: true,
  offlineMode: false,
  autoDownloadLikedWifi: true,
  deviceEqAutoSwitch: true,
  liquidGlassStyle: 'frosted',
};

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  if (clean.length !== 6) return `rgba(10, 132, 255, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16) || 10;
  const g = parseInt(clean.slice(2, 4), 16) || 132;
  const b = parseInt(clean.slice(4, 6), 16) || 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function applyUiPrefsToDom(
  prefs: Pick<PersistedUiPrefs, 'accentHex' | 'liteMode' | 'liquidGlassStyle'>,
): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--accent-primary', prefs.accentHex);
  root.style.setProperty('--accent-hover', prefs.accentHex);
  root.style.setProperty('--accent-coral', prefs.accentHex);
  root.style.setProperty('--accent-soft', hexToRgba(prefs.accentHex, 0.16));
  root.style.setProperty('--accent-soft-hover', hexToRgba(prefs.accentHex, 0.24));
  root.setAttribute('data-glass-style', prefs.liquidGlassStyle || 'frosted');
  if (prefs.liteMode) {
    root.setAttribute('data-lite-mode', 'true');
  } else {
    root.removeAttribute('data-lite-mode');
  }
}

function loadSavedPrefs(): PersistedUiPrefs {
  if (typeof window === 'undefined') return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(UI_PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<PersistedUiPrefs>;
    const merged = { ...DEFAULT_PREFS, ...parsed };
    if (merged.chartRegion === 'us') merged.chartRegion = 'global';
    return merged;
  } catch {
    return DEFAULT_PREFS;
  }
}

function savePrefs(prefs: PersistedUiPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(UI_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

interface UiState extends PersistedUiPrefs {
  toasts: ToastItem[];
  animationsEnabled: boolean;
  pushToast: (toast: Omit<ToastItem, 'id' | 'durationMs'> & { durationMs?: number }) => string;
  dismissToast: (id: string) => void;
  setAnimationsEnabled: (enabled: boolean) => void;
  updateUiPrefs: (patch: Partial<PersistedUiPrefs>) => void;
  hydrateAppearance: () => void;
}

let toastCounter = 0;

export const useUiStore = create<UiState>((set, get) => ({
  ...DEFAULT_PREFS,
  toasts: [],
  animationsEnabled: true,
  pushToast: ({ title, description, tone, durationMs = 2200, artworkUrl, iconKind, actionLabel, onAction }) => {
    const id = `sonora-toast-${++toastCounter}`;
    set({
      // Morph in place cleanly on rapid updates: keep the latest banner on top
      toasts: [{ id, title, description, tone, durationMs, artworkUrl, iconKind, actionLabel, onAction }],
    });

    if (durationMs > 0) {
      window.setTimeout(() => {
        get().dismissToast(id);
      }, durationMs);
    }
    return id;
  },
  dismissToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),
  setAnimationsEnabled: (enabled) => set({ animationsEnabled: enabled }),
  updateUiPrefs: (patch) =>
    set((state) => {
      const next: PersistedUiPrefs = {
        liteMode: patch.liteMode ?? state.liteMode,
        christmasSnow: patch.christmasSnow ?? state.christmasSnow,
        accentHex: patch.accentHex ?? state.accentHex,
        feelTheBeat: patch.feelTheBeat ?? state.feelTheBeat,
        coverMovesWithBass: patch.coverMovesWithBass ?? state.coverMovesWithBass,
        coloursFromCover: patch.coloursFromCover ?? state.coloursFromCover,
        hiResOutput: patch.hiResOutput ?? state.hiResOutput,
        wifiQuality: patch.wifiQuality ?? state.wifiQuality,
        mobileDataQuality: patch.mobileDataQuality ?? state.mobileDataQuality,
        downloadQuality: patch.downloadQuality ?? state.downloadQuality,
        romaniseLyrics: patch.romaniseLyrics ?? state.romaniseLyrics,
        lyricsTranslateEnabled: patch.lyricsTranslateEnabled ?? state.lyricsTranslateEnabled,
        lyricsPronunciationEnabled: patch.lyricsPronunciationEnabled ?? state.lyricsPronunciationEnabled,
        lyricsTargetLang: patch.lyricsTargetLang ?? state.lyricsTargetLang,
        newYear2027Enabled:
          patch.newYear2027Enabled !== undefined ? patch.newYear2027Enabled : state.newYear2027Enabled,
        autoplaySimilar: patch.autoplaySimilar ?? state.autoplaySimilar,
        skipSilence: patch.skipSilence ?? state.skipSilence,
        autoUpdate: patch.autoUpdate ?? state.autoUpdate,
        chartRegion: patch.chartRegion ?? state.chartRegion,
        hideDjRemixes: patch.hideDjRemixes ?? state.hideDjRemixes,
        gyroTiltEnabled: patch.gyroTiltEnabled ?? state.gyroTiltEnabled,
        offlineMode: patch.offlineMode ?? state.offlineMode,
        autoDownloadLikedWifi: patch.autoDownloadLikedWifi ?? state.autoDownloadLikedWifi,
        deviceEqAutoSwitch: patch.deviceEqAutoSwitch ?? state.deviceEqAutoSwitch,
        liquidGlassStyle: patch.liquidGlassStyle ?? state.liquidGlassStyle,
      };
      savePrefs(next);
      applyUiPrefsToDom(next);
      if (patch.autoplaySimilar !== undefined) {
        try {
          androidBridge.setAutoplayEnabled(next.autoplaySimilar);
        } catch {
          // ignore if bridge unavailable
        }
      }
      return {
        ...patch,
        animationsEnabled: next.liteMode ? false : state.animationsEnabled,
      };
    }),
  hydrateAppearance: () => {
    const loaded = loadSavedPrefs();
    applyUiPrefsToDom(loaded);
    set({
      ...loaded,
      animationsEnabled: loaded.liteMode ? false : get().animationsEnabled,
    });
  },
}));
