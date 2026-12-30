import { create } from 'zustand';
import type { Track } from '@/types/domain';

export interface ArmedMidnightDrop {
  track: Track;
  dropPointMs: number;
  targetEpochMs: number;
  armedAtMs: number;
}

const NY_DISMISSED_KEY = 'sonora.ny2027.dismissed.v1';
const NY_CELEBRATED_KEY = 'sonora.ny2027.celebrated.v1';
const NY_ARMED_DROP_KEY = 'sonora.ny2027.armed_drop.v1';

export const NEW_YEAR_2027_MS = new Date(2027, 0, 1, 0, 0, 0, 0).getTime();

export function isWithinNewYearWindow(now: Date = new Date()): boolean {
  const start = new Date(2026, 11, 30, 0, 0, 0, 0).getTime();
  const end = new Date(2027, 0, 3, 23, 59, 59, 999).getTime();
  const ms = now.getTime();
  return ms >= start && ms <= end;
}

export function isNewYearThemeActive(override: boolean | null, now: Date = new Date()): boolean {
  return override !== null ? override : isWithinNewYearWindow(now);
}

export function hasReached2027(now: Date = new Date()): boolean {
  return now.getTime() >= NEW_YEAR_2027_MS;
}

export function getNextMidnightTargetMs(now: Date = new Date()): number {
  if (now.getTime() < NEW_YEAR_2027_MS) return NEW_YEAR_2027_MS;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0).getTime();
}

function readBool(key: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeBool(key: string, val: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (val) window.localStorage.setItem(key, '1');
    else window.localStorage.removeItem(key);
  } catch {
    // ignore storage quota errors
  }
}

function readArmedDrop(): ArmedMidnightDrop | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(NY_ARMED_DROP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ArmedMidnightDrop;
    if (parsed && parsed.track && typeof parsed.dropPointMs === 'number' && typeof parsed.targetEpochMs === 'number') {
      return parsed;
    }
  } catch {
    // ignore corrupt payload
  }
  return null;
}

function writeArmedDrop(drop: ArmedMidnightDrop | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (drop) window.localStorage.setItem(NY_ARMED_DROP_KEY, JSON.stringify(drop));
    else window.localStorage.removeItem(NY_ARMED_DROP_KEY);
  } catch {
    // ignore
  }
}

interface NewYearState {
  dismissedCard2027: boolean;
  celebrated2027: boolean;
  armedDrop: ArmedMidnightDrop | null;
  dropSheetOpen: boolean;
  dropPreselectedTrack: Track | null;
  replayDeckOpen: boolean;
  celebrationOpen: boolean;
  celebrationTrackTitle: string | null;
  testCountdownSec: number | null;
  openDropSheet: (track?: Track | null) => void;
  closeDropSheet: () => void;
  openReplayDeck: () => void;
  closeReplayDeck: () => void;
  armMidnightDrop: (track: Track, dropPointMs: number, targetEpochMs?: number) => ArmedMidnightDrop;
  disarmMidnightDrop: () => void;
  triggerCelebration: (trackTitle?: string | null, markYearCelebrated?: boolean) => void;
  closeCelebration: () => void;
  startTest10sCountdown: (track?: Track | null, dropPointMs?: number) => void;
  setTestCountdownSec: (sec: number | null) => void;
  cancelTestCountdown: () => void;
  dismissCard: () => void;
  restoreCard: () => void;
}

export const useNewYearStore = create<NewYearState>((set) => ({
  dismissedCard2027: readBool(NY_DISMISSED_KEY),
  celebrated2027: readBool(NY_CELEBRATED_KEY),
  armedDrop: readArmedDrop(),
  dropSheetOpen: false,
  dropPreselectedTrack: null,
  replayDeckOpen: false,
  celebrationOpen: false,
  celebrationTrackTitle: null,
  testCountdownSec: null,

  openDropSheet: (track = null) =>
    set({ dropSheetOpen: true, dropPreselectedTrack: track }),

  closeDropSheet: () =>
    set({ dropSheetOpen: false }),

  openReplayDeck: () =>
    set({ replayDeckOpen: true }),

  closeReplayDeck: () =>
    set({ replayDeckOpen: false }),

  armMidnightDrop: (track, dropPointMs, targetEpochMs = getNextMidnightTargetMs()) => {
    const safeDropMs = Math.max(0, Math.round(dropPointMs));
    const armed: ArmedMidnightDrop = {
      track,
      dropPointMs: safeDropMs,
      targetEpochMs,
      armedAtMs: Date.now(),
    };
    writeArmedDrop(armed);
    set({ armedDrop: armed, dropSheetOpen: false });
    return armed;
  },

  disarmMidnightDrop: () => {
    writeArmedDrop(null);
    set({ armedDrop: null });
  },

  triggerCelebration: (trackTitle = null, markYearCelebrated = false) => {
    if (markYearCelebrated) writeBool(NY_CELEBRATED_KEY, true);
    set((s) => ({
      celebrationOpen: true,
      celebrationTrackTitle: trackTitle ?? s.celebrationTrackTitle,
      celebrated2027: markYearCelebrated ? true : s.celebrated2027,
      testCountdownSec: null,
    }));
  },

  closeCelebration: () => set({ celebrationOpen: false }),

  startTest10sCountdown: (track = null, dropPointMs) =>
    set((s) => ({
      dropSheetOpen: false,
      testCountdownSec: 10,
      celebrationTrackTitle: track?.title ?? s.celebrationTrackTitle,
      dropPreselectedTrack: track ?? s.dropPreselectedTrack,
      armedDrop:
        track && typeof dropPointMs === 'number'
          ? s.armedDrop
          : s.armedDrop,
    })),

  setTestCountdownSec: (sec) => set({ testCountdownSec: sec }),

  cancelTestCountdown: () => set({ testCountdownSec: null }),

  dismissCard: () => {
    writeBool(NY_DISMISSED_KEY, true);
    set({ dismissedCard2027: true });
  },

  restoreCard: () => {
    writeBool(NY_DISMISSED_KEY, false);
    set({ dismissedCard2027: false });
  },
}));
