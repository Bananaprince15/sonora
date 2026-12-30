import { create } from 'zustand';
import { androidBridge } from '@/services/androidBridge';
import { resolveLyricsForTrack, saveUserLyricsForTrack } from '@/services/lyricsService';
import type { Track } from '@/types/domain';
import type { LyricLineIpc, LyricsRecordIpc } from '@/types/ipc';

const MIN_OFFSET_MS = -5000;
const MAX_OFFSET_MS = 5000;

function clampOffsetMs(ms: number): number {
  return Math.max(MIN_OFFSET_MS, Math.min(MAX_OFFSET_MS, Math.round(ms)));
}

interface LyricsState {
  trackId: string | null;
  status: 'idle' | 'loading' | 'loaded' | 'not_found';
  record: LyricsRecordIpc | null;
  syncedLines: LyricLineIpc[];
  syncOffsetMs: number;
  loadForTrack: (track: Track | null, forceRefresh?: boolean) => Promise<void>;
  saveCustomLyrics: (trackId: string, text: string, source?: 'pasted' | 'lrc_import') => Promise<boolean>;
  loadOffsetForTrack: (trackId: string) => void;
  adjustSyncOffsetMs: (deltaMs: number) => void;
  resetSyncOffsetMs: () => void;
  clear: () => void;
}

let activeRequestSeq = 0;

export const useLyricsStore = create<LyricsState>((set, get) => ({
  trackId: null,
  status: 'idle',
  record: null,
  syncedLines: [],
  syncOffsetMs: 0,

  loadOffsetForTrack: (trackId) => {
    const offset = androidBridge.getLyricsOffsetMs(trackId);
    set({ syncOffsetMs: clampOffsetMs(offset) });
  },

  adjustSyncOffsetMs: (deltaMs) => {
    const { trackId, syncOffsetMs } = get();
    const next = clampOffsetMs(syncOffsetMs + deltaMs);
    set({ syncOffsetMs: next });
    if (trackId) {
      androidBridge.setLyricsOffsetMs(trackId, next);
    }
  },

  resetSyncOffsetMs: () => {
    const { trackId } = get();
    set({ syncOffsetMs: 0 });
    if (trackId) {
      androidBridge.setLyricsOffsetMs(trackId, 0);
    }
  },

  loadForTrack: async (track, forceRefresh = false) => {
    if (!track) {
      set({ trackId: null, status: 'idle', record: null, syncedLines: [], syncOffsetMs: 0 });
      return;
    }
    if (!forceRefresh && get().trackId === track.id && (get().status === 'loading' || get().status === 'loaded')) {
      return;
    }

    const reqSeq = ++activeRequestSeq;
    const savedOffsetMs = clampOffsetMs(androidBridge.getLyricsOffsetMs(track.id));
    set({
      trackId: track.id,
      status: 'loading',
      record: forceRefresh ? get().record : null,
      syncedLines: forceRefresh ? get().syncedLines : [],
      syncOffsetMs: savedOffsetMs,
    });

    try {
      const { record, syncedLines } = await resolveLyricsForTrack(track, forceRefresh);
      if (reqSeq !== activeRequestSeq) return;
      if (record) {
        set({ trackId: track.id, status: 'loaded', record, syncedLines });
      } else {
        set({ trackId: track.id, status: 'not_found', record: null, syncedLines: [] });
      }
    } catch {
      if (reqSeq !== activeRequestSeq) return;
      set({ trackId: track.id, status: 'not_found', record: null, syncedLines: [] });
    }
  },

  saveCustomLyrics: async (trackId, text, source = 'pasted') => {
    if (!text.trim()) return false;
    const { record, syncedLines } = await saveUserLyricsForTrack(trackId, text, source);
    set({
      trackId,
      status: 'loaded',
      record,
      syncedLines,
    });
    return true;
  },

  clear: () => {
    activeRequestSeq += 1;
    set({ trackId: null, status: 'idle', record: null, syncedLines: [], syncOffsetMs: 0 });
  },
}));
