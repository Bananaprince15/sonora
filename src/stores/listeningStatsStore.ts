import { create } from 'zustand';
import { androidBridge } from '@/services/androidBridge';

export interface StatTrackRow {
  trackId: string;
  title: string;
  artistName: string;
  albumTitle: string;
  artworkUrl?: string | null;
  playCount: number;
  totalListenedMs: number;
}

export interface StatArtistRow {
  artistName: string;
  artworkUrl?: string | null;
  playCount: number;
  totalListenedMs: number;
}

export interface StatRecentEvent {
  trackId: string;
  title: string;
  artistName: string;
  albumTitle: string;
  artworkUrl?: string | null;
  durationListenedMs: number;
  playedAtMs: number;
}

export interface ListeningStatsSnapshot {
  totalPlays: number;
  totalListenedMs: number;
  streakDays: number;
  topTracks: StatTrackRow[];
  topArtists: StatArtistRow[];
  recentEvents: StatRecentEvent[];
  jumpBackIn: StatRecentEvent[];
}

const LOCAL_STATS_KEY = 'sonora.listening_events.v1';

function loadLocalEvents(): StatRecentEvent[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_STATS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalEvents(events: StatRecentEvent[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_STATS_KEY, JSON.stringify(events.slice(0, 400)));
  } catch {
    // ignore
  }
}

function computeStreakDays(events: StatRecentEvent[]): number {
  if (events.length === 0) return 0;
  const days = new Set<string>();
  for (const e of events) {
    if (e.playedAtMs > 0) {
      const d = new Date(e.playedAtMs);
      days.add(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`);
    }
  }
  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);
  const todayKey = `${cursor.getFullYear()}-${cursor.getMonth()}-${cursor.getDate()}`;
  const yest = new Date(cursor.getTime() - 86_400_000);
  const yestKey = `${yest.getFullYear()}-${yest.getMonth()}-${yest.getDate()}`;
  if (!days.has(todayKey) && !days.has(yestKey)) return 0;
  let streak = 0;
  let probe = days.has(todayKey) ? cursor : yest;
  while (days.has(`${probe.getFullYear()}-${probe.getMonth()}-${probe.getDate()}`)) {
    streak += 1;
    probe = new Date(probe.getTime() - 86_400_000);
  }
  return streak;
}

export function aggregateListeningEvents(events: StatRecentEvent[], windowDays: 0 | 7 | 30 = 0): ListeningStatsSnapshot {
  const cutoff = windowDays > 0 ? Date.now() - windowDays * 86_400_000 : 0;
  const filtered = cutoff > 0 ? events.filter((e) => e.playedAtMs >= cutoff) : events;
  const trackMap = new Map<string, StatTrackRow>();
  const artistMap = new Map<string, StatArtistRow>();
  const seenJump = new Set<string>();
  const jumpBackIn: StatRecentEvent[] = [];
  let totalListenedMs = 0;

  for (const e of filtered) {
    totalListenedMs += Math.max(0, e.durationListenedMs || 0);
    if (!seenJump.has(e.trackId) && jumpBackIn.length < 12) {
      seenJump.add(e.trackId);
      jumpBackIn.push(e);
    }
    const tPrev = trackMap.get(e.trackId);
    trackMap.set(e.trackId, {
      trackId: e.trackId,
      title: e.title,
      artistName: e.artistName,
      albumTitle: e.albumTitle,
      artworkUrl: e.artworkUrl ?? tPrev?.artworkUrl ?? null,
      playCount: (tPrev?.playCount ?? 0) + 1,
      totalListenedMs: (tPrev?.totalListenedMs ?? 0) + Math.max(0, e.durationListenedMs || 0),
    });

    const aPrev = artistMap.get(e.artistName);
    artistMap.set(e.artistName, {
      artistName: e.artistName,
      artworkUrl: e.artworkUrl ?? aPrev?.artworkUrl ?? null,
      playCount: (aPrev?.playCount ?? 0) + 1,
      totalListenedMs: (aPrev?.totalListenedMs ?? 0) + Math.max(0, e.durationListenedMs || 0),
    });
  }

  return {
    totalPlays: filtered.length,
    totalListenedMs,
    streakDays: computeStreakDays(events),
    topTracks: Array.from(trackMap.values())
      .sort((a, b) => b.playCount - a.playCount || b.totalListenedMs - a.totalListenedMs)
      .slice(0, 15),
    topArtists: Array.from(artistMap.values())
      .sort((a, b) => b.totalListenedMs - a.totalListenedMs || b.playCount - a.playCount)
      .slice(0, 15),
    recentEvents: filtered.slice(0, 30),
    jumpBackIn,
  };
}

interface ListeningStatsState extends ListeningStatsSnapshot {
  windowDays: 0 | 7 | 30;
  hydrate: (windowDays?: 0 | 7 | 30) => void;
  setWindowDays: (days: 0 | 7 | 30) => void;
  recordEvent: (event: Omit<StatRecentEvent, 'playedAtMs'>) => void;
}

export const useListeningStatsStore = create<ListeningStatsState>((set, get) => ({
  windowDays: 0,
  totalPlays: 0,
  totalListenedMs: 0,
  streakDays: 0,
  topTracks: [],
  topArtists: [],
  recentEvents: [],
  jumpBackIn: [],

  hydrate: (overrideWindow) => {
    const win = overrideWindow ?? get().windowDays;
    if (androidBridge.isAndroid()) {
      const native = androidBridge.getListeningStatsForWindow(win);
      if (native) {
        set({
          windowDays: win,
          totalPlays: native.totalPlays,
          totalListenedMs: native.totalListenedMs,
          streakDays: native.streakDays ?? computeStreakDays(native.recentEvents),
          topTracks: native.topTracks,
          topArtists: native.topArtists,
          recentEvents: native.recentEvents,
          jumpBackIn: native.jumpBackIn ?? native.recentEvents.slice(0, 12),
        });
        return;
      }
      const legacy = androidBridge.getListeningStats();
      if (legacy) {
        set({
          windowDays: win,
          ...legacy,
          streakDays: computeStreakDays(legacy.recentEvents),
          jumpBackIn: legacy.recentEvents.slice(0, 12),
        });
        return;
      }
    }
    set({ windowDays: win, ...aggregateListeningEvents(loadLocalEvents(), win) });
  },

  setWindowDays: (days) => {
    set({ windowDays: days });
    get().hydrate(days);
  },

  recordEvent: (event) => {
    if (!event.trackId) return;
    if (androidBridge.isAndroid()) {
      androidBridge.recordListeningEvent(event);
      window.setTimeout(() => get().hydrate(), 250);
      return;
    }
    const nextEvents: StatRecentEvent[] = [
      { ...event, playedAtMs: Date.now() },
      ...loadLocalEvents(),
    ].slice(0, 400);
    saveLocalEvents(nextEvents);
    set(aggregateListeningEvents(nextEvents, get().windowDays));
  },
}));
