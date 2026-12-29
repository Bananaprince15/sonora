import { create } from 'zustand';

export type PinnedItemKind = 'playlist' | 'album' | 'artist';

export interface PinnedFavoriteItem {
  id: string;
  kind: PinnedItemKind;
  title: string;
  subtitle: string;
  artworkPath?: string | null;
}

export interface PlaylistFolder {
  id: string;
  name: string;
  playlistIds: string[];
  createdAt: string;
}

const PINNED_KEY = 'sonora.pinned_favorites.v1';
const FOLDERS_KEY = 'sonora.playlist_folders.v1';
export const MAX_PINNED_FAVORITES = 6;

function loadPinned(): PinnedFavoriteItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(PINNED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_PINNED_FAVORITES) : [];
  } catch {
    return [];
  }
}

function savePinned(items: PinnedFavoriteItem[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PINNED_KEY, JSON.stringify(items.slice(0, MAX_PINNED_FAVORITES)));
  } catch {
    // ignore
  }
}

function loadFolders(): PlaylistFolder[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(FOLDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveFolders(folders: PlaylistFolder[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FOLDERS_KEY, JSON.stringify(folders));
  } catch {
    // ignore
  }
}

interface LibraryOrgState {
  pinned: PinnedFavoriteItem[];
  folders: PlaylistFolder[];
  togglePin: (item: PinnedFavoriteItem) => { ok: boolean; pinned: boolean; message?: string };
  isPinned: (id: string, kind: PinnedItemKind) => boolean;
  createFolder: (name: string) => PlaylistFolder | null;
  renameFolder: (folderId: string, name: string) => void;
  deleteFolder: (folderId: string) => void;
  movePlaylistToFolder: (playlistId: string, folderId: string | null) => void;
}

export const useLibraryOrgStore = create<LibraryOrgState>((set, get) => ({
  pinned: loadPinned(),
  folders: loadFolders(),

  isPinned: (id, kind) => get().pinned.some((p) => p.id === id && p.kind === kind),

  togglePin: (item) => {
    const current = get().pinned;
    const exists = current.some((p) => p.id === item.id && p.kind === item.kind);
    if (exists) {
      const next = current.filter((p) => !(p.id === item.id && p.kind === item.kind));
      savePinned(next);
      set({ pinned: next });
      return { ok: true, pinned: false };
    }
    if (current.length >= MAX_PINNED_FAVORITES) {
      return {
        ok: false,
        pinned: false,
        message: `You can pin up to ${MAX_PINNED_FAVORITES} favorites. Unpin one first.`,
      };
    }
    const next = [...current, item];
    savePinned(next);
    set({ pinned: next });
    return { ok: true, pinned: true };
  },

  createFolder: (rawName) => {
    const name = rawName.trim();
    if (!name) return null;
    const folder: PlaylistFolder = {
      id: `folder-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      playlistIds: [],
      createdAt: new Date().toISOString(),
    };
    const next = [...get().folders, folder];
    saveFolders(next);
    set({ folders: next });
    return folder;
  },

  renameFolder: (folderId, rawName) => {
    const name = rawName.trim();
    if (!name) return;
    const next = get().folders.map((f) => (f.id === folderId ? { ...f, name } : f));
    saveFolders(next);
    set({ folders: next });
  },

  deleteFolder: (folderId) => {
    const next = get().folders.filter((f) => f.id !== folderId);
    saveFolders(next);
    set({ folders: next });
  },

  movePlaylistToFolder: (playlistId, folderId) => {
    const next = get().folders.map((f) => {
      const cleaned = f.playlistIds.filter((pid) => pid !== playlistId);
      if (folderId && f.id === folderId) {
        return { ...f, playlistIds: [...cleaned, playlistId] };
      }
      return { ...f, playlistIds: cleaned };
    });
    saveFolders(next);
    set({ folders: next });
  },
}));
