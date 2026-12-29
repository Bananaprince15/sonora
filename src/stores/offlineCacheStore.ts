import { create } from 'zustand';
import { androidBridge, type AndroidDownloadProgressEvent } from '@/services/androidBridge';
import { tauriClient } from '@/services/tauriClient';
import type { Track } from '@/types/domain';

export interface OfflineCachedTrack {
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
}

const WEB_OFFLINE_KEY = 'sonora.offline_cache_meta.v1';

function loadWebCache(): OfflineCachedTrack[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(WEB_OFFLINE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveWebCache(items: OfflineCachedTrack[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(WEB_OFFLINE_KEY, JSON.stringify(items));
  } catch {
    // ignore
  }
}

interface OfflineCacheState {
  items: OfflineCachedTrack[];
  totalBytes: number;
  progressById: Record<string, { pct: number; status: AndroidDownloadProgressEvent['status']; error?: string | null }>;
  hydrate: () => void;
  downloadTrack: (track: Track) => Promise<{ ok: boolean; message: string }>;
  downloadPlaylist: (tracks: Track[]) => Promise<{ ok: boolean; count: number }>;
  removeDownload: (trackId: string) => void;
  handleAndroidProgress: (evt: AndroidDownloadProgressEvent) => void;
  getOfflineUri: (trackId: string) => string | null;
  isDownloaded: (trackId: string) => boolean;
}

export const useOfflineCacheStore = create<OfflineCacheState>((set, get) => ({
  items: [],
  totalBytes: 0,
  progressById: {},

  hydrate: () => {
    if (androidBridge.isAndroid()) {
      const data = androidBridge.listOfflineDownloads();
      set({ items: data.items, totalBytes: data.totalBytes });
      return;
    }
    const items = loadWebCache();
    set({ items, totalBytes: items.reduce((acc, x) => acc + (x.fileSizeBytes || 0), 0) });
  },

  isDownloaded: (trackId) => get().items.some((x) => x.trackId === trackId),

  getOfflineUri: (trackId) => {
    if (androidBridge.isAndroid()) {
      const nativePath = androidBridge.getOfflineAudioPath(trackId);
      if (nativePath) return nativePath;
    }
    const hit = get().items.find((x) => x.trackId === trackId);
    return hit ? hit.localAudioPath : null;
  },

  downloadTrack: async (track) => {
    if (androidBridge.isAndroid()) {
      set((s) => ({
        progressById: {
          ...s.progressById,
          [track.id]: { pct: 0, status: 'resolving', error: null },
        },
      }));
      androidBridge.downloadTrackOffline(track);
      return { ok: true, message: `Caching "${track.title}" for offline playback…` };
    }

    if (tauriClient.isDesktop() && /^https?:\/\//i.test(track.sourceUri)) {
      const res = await tauriClient.downloadStart({
        entityType: 'track',
        entityId: track.id,
        sourceUrl: track.sourceUri,
      });
      if (res.ok) {
        return { ok: true, message: `Queued "${track.title}" in Downloads.` };
      }
      return { ok: false, message: res.error.message };
    }

    const entry: OfflineCachedTrack = {
      trackId: track.id,
      title: track.title,
      artistName: track.artistName,
      albumTitle: track.albumTitle,
      durationMs: track.durationMs,
      localAudioPath: track.sourceUri,
      remoteArtworkUrl: track.artworkPath ?? null,
      mimeType: track.codec ?? null,
      bitrateKbps: track.bitrateKbps ?? null,
      fileSizeBytes: 0,
      downloadedAtMs: Date.now(),
    };
    const next = [entry, ...get().items.filter((x) => x.trackId !== track.id)];
    saveWebCache(next);
    set({ items: next, totalBytes: next.reduce((acc, x) => acc + x.fileSizeBytes, 0) });
    return { ok: true, message: `Bookmarked "${track.title}" in Offline Downloads.` };
  },

  downloadPlaylist: async (tracks) => {
    let count = 0;
    for (const t of tracks) {
      const res = await get().downloadTrack(t);
      if (res.ok) count += 1;
    }
    return { ok: count > 0, count };
  },

  removeDownload: (trackId) => {
    if (androidBridge.isAndroid()) {
      androidBridge.removeOfflineDownload(trackId);
      const next = get().items.filter((x) => x.trackId !== trackId);
      set({
        items: next,
        totalBytes: next.reduce((acc, x) => acc + (x.fileSizeBytes || 0), 0),
      });
      return;
    }
    const next = get().items.filter((x) => x.trackId !== trackId);
    saveWebCache(next);
    set({ items: next, totalBytes: next.reduce((acc, x) => acc + x.fileSizeBytes, 0) });
  },

  handleAndroidProgress: (evt) => {
    if (!evt.trackId) return;
    set((s) => ({
      progressById: {
        ...s.progressById,
        [evt.trackId]: { pct: evt.pct, status: evt.status, error: evt.error ?? null },
      },
    }));
    if (evt.status === 'completed') {
      get().hydrate();
    }
  },
}));
