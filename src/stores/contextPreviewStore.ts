import { create } from 'zustand';
import type { ChartAlbum } from '@/services/homeCharts';
import type { Track } from '@/types/domain';

export interface ContextPreviewAnchorRect {
  top: number;
  left: number;
  width: number;
  height: number;
  bottom: number;
  right: number;
}

export interface ContextPreviewTarget {
  kind: 'song' | 'album' | 'pin';
  id: string;
  title: string;
  subtitle: string;
  artworkUrl?: string | null;
  track?: Track | null;
  album?: ChartAlbum | null;
  pinMeta?: {
    id: string;
    kind: 'album' | 'playlist' | 'artist';
    collectionId?: string | null;
  } | null;
  anchorRect?: ContextPreviewAnchorRect | null;
  onOpenAlbum?: (album: ChartAlbum) => void;
}

interface ContextPreviewState {
  target: ContextPreviewTarget | null;
  openPreview: (target: ContextPreviewTarget) => void;
  closePreview: () => void;
}

export const useContextPreviewStore = create<ContextPreviewState>((set) => ({
  target: null,
  openPreview: (target) => set({ target }),
  closePreview: () => set({ target: null }),
}));
