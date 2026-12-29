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
  topTracks: StatTrackRow[];
  topArtists: StatArtistRow[];
  recentEvents: StatRecentEvent[];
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

export function aggregateListeningEvents(events: StatRecentEvent[]): ListeningStatsSnapshot {
  const trackMap = new Map<string, StatTrackRow>();
  const artistMap = new Map<string, StatArtistRow>();
  let totalListenedMs = 0;

  for (const e of events) {
    totalListenedMs += Math.max(0, e.durationListenedMs || 0);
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
    totalPlays: events.length,
    totalListenedMs,
    topTracks: Array.from(trackMap.values())
      .sort((a, b) => b.playCount - a.playCount || b.totalListenedMs - a.totalListenedMs)
      .slice(0, 15),
    topArtists: Array.from(artistMap.values())
      .sort((a, b) => b.totalListenedMs - a.totalListenedMs || b.playCount - a.playCount)
      .slice(0, 15),
    recentEvents: events.slice(0, 30),
  };
}

interface ListeningStatsState extends ListeningStatsSnapshot {
  hydrate: () => void;
  recordEvent: (event: Omit<StatRecentEvent, 'playedAtMs'>) => void;
}

export const useListeningStatsStore = create<ListeningStatsState>((set, get) => ({
  totalPlays: 0,
  totalListenedMs: 0,
  topTracks: [],
  topArtists: [],
  recentEvents: [],

  hydrate: () => {
    if (androidBridge.isAndroid()) {
      const native = androidBridge.getListeningStats();
      if (native) {
        set(native);
        return;
      }
    }
    set(aggregateListeningEvents(loadLocalEvents()));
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
    set(aggregateListeningEvents(nextEvents));
  },
}));
