import { create } from 'zustand';
import {
  androidBridge,
  type AndroidPinnedItemPayload,
} from '@/services/androidBridge';

export type PinnedItemKind = 'liked_songs' | 'playlist' | 'album' | 'artist';

export interface PinnedFavoriteItem {
  id: string;
  kind: PinnedItemKind;
  title: string;
  subtitle: string;
  artworkPath?: string | null;
  collectionId?: string | null;
  pinId?: string;
  position?: number;
  pinnedAt?: number;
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
export const MAX_PINS_MESSAGE = 'You can pin up to 6 items. Unpin one to add another.';

function kindToNative(kind: PinnedItemKind): 'LIKED_SONGS' | 'PLAYLIST' | 'ALBUM' | 'ARTIST' {
  switch (kind) {
    case 'liked_songs':
      return 'LIKED_SONGS';
    case 'playlist':
      return 'PLAYLIST';
    case 'album':
      return 'ALBUM';
    case 'artist':
      return 'ARTIST';
  }
}

function nativeToKind(raw: string): PinnedItemKind {
  switch (raw.toUpperCase()) {
    case 'LIKED_SONGS':
      return 'liked_songs';
    case 'ALBUM':
      return 'album';
    case 'ARTIST':
      return 'artist';
    default:
      return 'playlist';
  }
}

export function buildPinId(kind: PinnedItemKind, id: string): string {
  return `${kindToNative(kind)}:${id}`;
}

function fromNativePayload(item: AndroidPinnedItemPayload): PinnedFavoriteItem {
  const kind = nativeToKind(item.itemType);
  return {
    pinId: item.pinId || buildPinId(kind, item.itemId),
    id: item.itemId,
    kind,
    title: item.title,
    subtitle: item.subtitle,
    artworkPath: item.artworkUrl ?? null,
    collectionId: item.collectionId ?? null,
    position: item.position,
    pinnedAt: item.pinnedAt,
  };
}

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
  hydratePinned: () => void;
  applyNativePinnedItems: (items: AndroidPinnedItemPayload[]) => void;
  togglePin: (item: PinnedFavoriteItem) => { ok: boolean; pinned: boolean; message?: string };
  movePin: (pinId: string, dir: -1 | 1) => void;
  isPinned: (id: string, kind: PinnedItemKind) => boolean;
  createFolder: (name: string) => PlaylistFolder | null;
  renameFolder: (folderId: string, name: string) => void;
  deleteFolder: (folderId: string) => void;
  movePlaylistToFolder: (playlistId: string, folderId: string | null) => void;
}

export const useLibraryOrgStore = create<LibraryOrgState>((set, get) => ({
  pinned: loadPinned(),
  folders: loadFolders(),

  hydratePinned: () => {
    if (androidBridge.isAndroid()) {
      const res = androidBridge.getPinnedItems();
      if (res.ok && Array.isArray(res.items)) {
        const mapped = res.items
          .map(fromNativePayload)
          .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
          .slice(0, MAX_PINNED_FAVORITES);
        savePinned(mapped);
        set({ pinned: mapped });
        return;
      }
    }
    set({ pinned: loadPinned() });
  },

  applyNativePinnedItems: (items) => {
    const mapped = items
      .map(fromNativePayload)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
      .slice(0, MAX_PINNED_FAVORITES);
    savePinned(mapped);
    set({ pinned: mapped });
  },

  isPinned: (id, kind) => get().pinned.some((p) => p.id === id && p.kind === kind),

  togglePin: (item) => {
    const current = get().pinned;
    const pinId = item.pinId || buildPinId(item.kind, item.id);
    const exists = current.some(
      (p) => (p.pinId || buildPinId(p.kind, p.id)) === pinId || (p.id === item.id && p.kind === item.kind)
    );

    if (exists) {
      if (androidBridge.isAndroid()) {
        const res = androidBridge.unpinItem(pinId);
        if (res.ok && Array.isArray(res.items)) {
          get().applyNativePinnedItems(res.items);
          return { ok: true, pinned: false };
        }
      }
      const next = current
        .filter((p) => (p.pinId || buildPinId(p.kind, p.id)) !== pinId && !(p.id === item.id && p.kind === item.kind))
        .map((p, idx) => ({ ...p, position: idx }));
      savePinned(next);
      set({ pinned: next });
      return { ok: true, pinned: false };
    }

    if (current.length >= MAX_PINNED_FAVORITES) {
      androidBridge.hapticPattern('double');
      return {
        ok: false,
        pinned: false,
        message: MAX_PINS_MESSAGE,
      };
    }

    if (androidBridge.isAndroid()) {
      const res = androidBridge.pinItem({
        pinId,
        itemType: kindToNative(item.kind),
        itemId: item.id,
        title: item.title,
        subtitle: item.subtitle,
        artworkUrl: item.artworkPath ?? null,
        collectionId: item.collectionId ?? null,
      });
      if (!res.ok) {
        if (res.errorCode === 'max_pins') {
          androidBridge.hapticPattern('double');
        }
        return {
          ok: false,
          pinned: false,
          message: res.error ?? MAX_PINS_MESSAGE,
        };
      }
      if (Array.isArray(res.items)) {
        get().applyNativePinnedItems(res.items);
        return { ok: true, pinned: true };
      }
    }

    const next: PinnedFavoriteItem[] = [
      ...current,
      {
        ...item,
        pinId,
        position: current.length,
        pinnedAt: Date.now(),
      },
    ];
    savePinned(next);
    set({ pinned: next });
    return { ok: true, pinned: true };
  },

  movePin: (pinId, dir) => {
    const current = get().pinned;
    const idx = current.findIndex((p) => (p.pinId || buildPinId(p.kind, p.id)) === pinId);
    if (idx < 0) return;
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= current.length) return;
    const next = [...current];
    const [moved] = next.splice(idx, 1);
    if (!moved) return;
    next.splice(targetIdx, 0, moved);
    const indexed = next.map((p, i) => ({ ...p, position: i }));
    savePinned(indexed);
    set({ pinned: indexed });
    if (androidBridge.isAndroid()) {
      const ids = indexed.map((p) => p.pinId || buildPinId(p.kind, p.id));
      const res = androidBridge.reorderPinnedItems(ids);
      if (res.ok && Array.isArray(res.items)) {
        get().applyNativePinnedItems(res.items);
      }
    }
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
