import { create } from 'zustand';
import { resolveLyricsForTrack, saveUserLyricsForTrack } from '@/services/lyricsService';
import type { Track } from '@/types/domain';
import type { LyricLineIpc, LyricsRecordIpc } from '@/types/ipc';

interface LyricsState {
  trackId: string | null;
  status: 'idle' | 'loading' | 'loaded' | 'not_found';
  record: LyricsRecordIpc | null;
  syncedLines: LyricLineIpc[];
  loadForTrack: (track: Track | null, forceRefresh?: boolean) => Promise<void>;
  saveCustomLyrics: (trackId: string, text: string, source?: 'pasted' | 'lrc_import') => Promise<boolean>;
  clear: () => void;
}

let activeRequestSeq = 0;

export const useLyricsStore = create<LyricsState>((set, get) => ({
  trackId: null,
  status: 'idle',
  record: null,
  syncedLines: [],

  loadForTrack: async (track, forceRefresh = false) => {
    if (!track) {
      set({ trackId: null, status: 'idle', record: null, syncedLines: [] });
      return;
    }
    if (!forceRefresh && get().trackId === track.id && (get().status === 'loading' || get().status === 'loaded')) {
      return;
    }

    const reqSeq = ++activeRequestSeq;
    set({
      trackId: track.id,
      status: 'loading',
      record: forceRefresh ? get().record : null,
      syncedLines: forceRefresh ? get().syncedLines : [],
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
    set({ trackId: null, status: 'idle', record: null, syncedLines: [] });
  },
}));
