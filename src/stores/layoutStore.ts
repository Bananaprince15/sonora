import { create } from 'zustand';

export type RightSidebarTab = 'now-playing' | 'lyrics' | 'queue';
export type PlayerViewMode = 'normal' | 'mini' | 'fullscreen';

const STORAGE_KEY = 'sonora.layout.v1';

interface PersistedLayout {
  leftSidebarWidth: number;
  leftSidebarCollapsed: boolean;
  rightSidebarWidth: number;
  rightSidebarOpen: boolean;
  rightSidebarTab: RightSidebarTab;
  libraryExpanded: boolean;
}

const DEFAULT_LAYOUT: PersistedLayout = {
  leftSidebarWidth: 248,
  leftSidebarCollapsed: false,
  rightSidebarWidth: 332,
  rightSidebarOpen: true,
  rightSidebarTab: 'now-playing',
  libraryExpanded: true,
};

function loadLayout(): PersistedLayout {
  if (typeof window === 'undefined') return DEFAULT_LAYOUT;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_LAYOUT;
    const parsed = JSON.parse(raw) as Partial<PersistedLayout>;
    return {
      leftSidebarWidth: clamp(parsed.leftSidebarWidth ?? DEFAULT_LAYOUT.leftSidebarWidth, 200, 340),
      leftSidebarCollapsed: Boolean(parsed.leftSidebarCollapsed),
      rightSidebarWidth: clamp(parsed.rightSidebarWidth ?? DEFAULT_LAYOUT.rightSidebarWidth, 280, 440),
      rightSidebarOpen: parsed.rightSidebarOpen ?? DEFAULT_LAYOUT.rightSidebarOpen,
      rightSidebarTab: parsed.rightSidebarTab ?? DEFAULT_LAYOUT.rightSidebarTab,
      libraryExpanded: parsed.libraryExpanded ?? DEFAULT_LAYOUT.libraryExpanded,
    };
  } catch {
    return DEFAULT_LAYOUT;
  }
}

function saveLayout(state: PersistedLayout): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota errors in restricted sandboxes
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

interface LayoutState extends PersistedLayout {
  playerViewMode: PlayerViewMode;
  createPlaylistModalOpen: boolean;
  setLeftSidebarWidth: (width: number) => void;
  toggleLeftSidebarCollapsed: () => void;
  setRightSidebarWidth: (width: number) => void;
  setRightSidebarOpen: (open: boolean) => void;
  toggleRightSidebar: (tab?: RightSidebarTab) => void;
  setRightSidebarTab: (tab: RightSidebarTab) => void;
  toggleLibraryExpanded: () => void;
  setPlayerViewMode: (mode: PlayerViewMode) => void;
  setCreatePlaylistModalOpen: (open: boolean) => void;
}

const initial = loadLayout();

function persistSnapshot(get: () => LayoutState): void {
  const s = get();
  saveLayout({
    leftSidebarWidth: s.leftSidebarWidth,
    leftSidebarCollapsed: s.leftSidebarCollapsed,
    rightSidebarWidth: s.rightSidebarWidth,
    rightSidebarOpen: s.rightSidebarOpen,
    rightSidebarTab: s.rightSidebarTab,
    libraryExpanded: s.libraryExpanded,
  });
}

export const useLayoutStore = create<LayoutState>((set, get) => ({
  ...initial,
  playerViewMode: 'normal',
  createPlaylistModalOpen: false,
  setLeftSidebarWidth: (width) => {
    set({ leftSidebarWidth: clamp(Math.round(width), 200, 340) });
    persistSnapshot(get);
  },
  toggleLeftSidebarCollapsed: () => {
    set((s) => ({ leftSidebarCollapsed: !s.leftSidebarCollapsed }));
    persistSnapshot(get);
  },
  setRightSidebarWidth: (width) => {
    set({ rightSidebarWidth: clamp(Math.round(width), 280, 440) });
    persistSnapshot(get);
  },
  setRightSidebarOpen: (open) => {
    set({ rightSidebarOpen: open });
    persistSnapshot(get);
  },
  toggleRightSidebar: (tab) => {
    const s = get();
    if (tab && (!s.rightSidebarOpen || s.rightSidebarTab !== tab)) {
      set({ rightSidebarOpen: true, rightSidebarTab: tab });
    } else {
      set({ rightSidebarOpen: !s.rightSidebarOpen });
    }
    persistSnapshot(get);
  },
  setRightSidebarTab: (tab) => {
    set({ rightSidebarTab: tab, rightSidebarOpen: true });
    persistSnapshot(get);
  },
  toggleLibraryExpanded: () => {
    set((s) => ({ libraryExpanded: !s.libraryExpanded }));
    persistSnapshot(get);
  },
  setPlayerViewMode: (mode) => set({ playerViewMode: mode }),
  setCreatePlaylistModalOpen: (open) => set({ createPlaylistModalOpen: open }),
}));
