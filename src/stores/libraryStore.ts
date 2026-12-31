import { create } from 'zustand';
import { androidBridge } from '@/services/androidBridge';
import { WEB_PLAYLISTS_KEY } from '@/services/spotifyImport';
import { tauriClient } from '@/services/tauriClient';
import { useOfflineCacheStore } from '@/stores/offlineCacheStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import type { Track } from '@/types/domain';
import type {
  AlbumRecordIpc,
  ArtistRecordIpc,
  AudiobookRecordIpc,
  DownloadRecordIpc,
  EqualizerPresetIpc,
  HomeRecommendationsIpc,
  LocalFolderRecordIpc,
  PlaylistRecordIpc,
  PodcastSubscriptionIpc,
  SearchResultsIpc,
  StorageUsageReportIpc,
  TrackRecordIpc,
  UserProfileIpc,
} from '@/types/ipc';

const LIKED_SONGS_STORAGE_KEY = 'sonora.liked_songs.v1';
const SEARCH_HISTORY_STORAGE_KEY = 'sonora.recent_searches.v1';

function readWebSearchHistory(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 12);
  } catch {
    return [];
  }
}

function writeWebSearchHistory(items: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SEARCH_HISTORY_STORAGE_KEY, JSON.stringify(items.slice(0, 12)));
  } catch {
    // ignore storage quota errors
  }
}

function likedPayloadToRecord(item: {
  canonicalId: string;
  title: string;
  artist: string;
  album: string;
  artworkUrl?: string | null;
  durationMs: number;
  collectionId?: string | null;
  sourceType: string;
  streamRef?: string | null;
  likedAt: number;
}): TrackRecordIpc {
  return {
    id: String(item.canonicalId),
    providerId: item.sourceType || 'remote_api',
    externalId: item.streamRef ?? null,
    albumId: item.collectionId ?? null,
    artistId: null,
    title: item.title,
    artistName: item.artist,
    albumTitle: item.album || 'Single',
    trackNumber: null,
    discNumber: 1,
    durationMs: item.durationMs || 0,
    releaseYear: null,
    genre: null,
    sampleRate: null,
    bitDepth: null,
    bitrateKbps: null,
    codec: null,
    artworkPath: item.artworkUrl ?? null,
    sourceUri: item.streamRef ?? '',
    liked: true,
    playCount: 0,
    skipCount: 0,
    rating: 0,
    isMissing: false,
    isDuplicate: false,
    dateAdded: new Date(item.likedAt || Date.now()).toISOString(),
  };
}

function trackToRecordIpc(t: Track | TrackRecordIpc): TrackRecordIpc {
  return {
    id: String(t.id),
    providerId: t.providerId || 'remote_api',
    externalId: t.externalId ?? null,
    albumId: t.albumId ?? null,
    artistId: t.artistId ?? null,
    title: t.title,
    artistName: t.artistName,
    albumTitle: t.albumTitle || 'Single',
    trackNumber: t.trackNumber ?? null,
    discNumber: t.discNumber ?? 1,
    durationMs: t.durationMs || 0,
    releaseYear: t.releaseYear ?? null,
    genre: t.genre ?? null,
    sampleRate: t.sampleRate ?? null,
    bitDepth: t.bitDepth ?? null,
    bitrateKbps: t.bitrateKbps ?? null,
    codec: t.codec ?? null,
    artworkPath: t.artworkPath ?? null,
    sourceUri: t.sourceUri || '',
    liked: true,
    playCount: t.playCount ?? 0,
    skipCount: 'skipCount' in t ? t.skipCount : 0,
    rating: 'rating' in t ? t.rating : 0,
    isMissing: 'isMissing' in t ? t.isMissing : false,
    isDuplicate: 'isDuplicate' in t ? t.isDuplicate : false,
    dateAdded: new Date().toISOString(),
  };
}

function readWebLikedSongs(): TrackRecordIpc[] {
  if (typeof window === 'undefined') return [];
  for (const key of [LIKED_SONGS_STORAGE_KEY, 'liked_songs', 'favorites']) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed
          .filter((x): x is TrackRecordIpc => Boolean(x && typeof x === 'object' && 'id' in x))
          .map((x) => ({ ...x, id: String(x.id), liked: true }));
      }
    } catch {
      // ignore malformed legacy entries
    }
  }
  return [];
}

function writeWebLikedSongs(items: TrackRecordIpc[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LIKED_SONGS_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

function syncPlayerLikedState(likedIds: Set<string>): void {
  const player = usePlayerStore.getState();
  const cur = player.currentTrack;
  const nextCurrent = cur ? { ...cur, liked: likedIds.has(String(cur.id)) } : null;
  const nextQueue = player.queue.map((t) => ({ ...t, liked: likedIds.has(String(t.id)) }));
  usePlayerStore.setState({ currentTrack: nextCurrent, queue: nextQueue });
}

export function toDomainTrack(t: TrackRecordIpc): Track {
  return {
    id: t.id,
    providerId: t.providerId,
    externalId: t.externalId,
    albumId: t.albumId,
    artistId: t.artistId,
    title: t.title,
    artistName: t.artistName,
    albumTitle: t.albumTitle,
    trackNumber: t.trackNumber,
    discNumber: t.discNumber,
    durationMs: t.durationMs,
    releaseYear: t.releaseYear,
    genre: t.genre,
    sampleRate: t.sampleRate,
    bitDepth: t.bitDepth,
    bitrateKbps: t.bitrateKbps,
    codec: t.codec,
    artworkPath: t.artworkPath,
    sourceUri: t.sourceUri,
    liked: t.liked,
    playCount: t.playCount,
    dateAdded: t.dateAdded,
  };
}

interface LibraryState {
  loading: boolean;
  tracks: TrackRecordIpc[];
  likedSongs: TrackRecordIpc[];
  albums: AlbumRecordIpc[];
  artists: ArtistRecordIpc[];
  playlists: PlaylistRecordIpc[];
  folders: LocalFolderRecordIpc[];
  recentlyPlayed: TrackRecordIpc[];
  recommendations: HomeRecommendationsIpc | null;
  podcasts: PodcastSubscriptionIpc[];
  audiobooks: AudiobookRecordIpc[];
  downloads: DownloadRecordIpc[];
  storageUsage: StorageUsageReportIpc | null;
  eqPresets: EqualizerPresetIpc[];
  searchResults: SearchResultsIpc | null;
  searchHistory: string[];
  currentUser: UserProfileIpc;
  sessionToken: string | null;

  hydrateAll: () => Promise<void>;
  hydrateLikedSongs: () => void;
  applyNativePlaylists: (
    items: {
      id: string;
      name: string;
      description?: string;
      artworkPath?: string | null;
      trackCount?: number;
      totalDurationMs?: number;
      createdAt?: number | string;
      updatedAt?: number | string;
    }[]
  ) => void;
  applyNativeLikedSongs: (
    items: {
      canonicalId: string;
      title: string;
      artist: string;
      album: string;
      artworkUrl?: string | null;
      durationMs: number;
      collectionId?: string | null;
      sourceType: string;
      streamRef?: string | null;
      likedAt: number;
    }[]
  ) => void;
  isTrackLiked: (trackId: string) => boolean;
  refreshTracks: (sortBy?: string) => Promise<void>;
  refreshPlaylists: () => Promise<void>;
  refreshRecommendations: () => Promise<void>;
  refreshDownloads: () => Promise<void>;
  refreshPodcasts: () => Promise<void>;
  addLocalFolder: (path: string) => Promise<{ ok: boolean; message: string }>;
  removeLocalFolder: (folderId: string) => Promise<void>;
  rescanAllFolders: () => Promise<string>;
  toggleLikeTrack: (trackId: string) => Promise<boolean>;
  toggleLikeTrackRecord: (track: Track | TrackRecordIpc) => Promise<boolean>;
  toggleSaveAlbum: (albumId: string) => Promise<boolean>;
  toggleFollowArtist: (artistId: string) => Promise<boolean>;
  createPlaylist: (args: {
    name: string;
    description?: string;
    isPublic?: boolean;
    isSmart?: boolean;
  }) => Promise<PlaylistRecordIpc | null>;
  deletePlaylist: (playlistId: string) => Promise<void>;
  duplicatePlaylist: (playlistId: string) => Promise<void>;
  addTrackToPlaylist: (playlistId: string, trackId: string) => Promise<void>;
  runSearch: (query: string) => Promise<void>;
  clearSearchHistory: () => Promise<void>;
  removeSearchHistoryItem: (term: string) => void;
  setCurrentUser: (user: UserProfileIpc, sessionToken?: string | null) => void;
}

const DEFAULT_GUEST: UserProfileIpc = {
  id: 'guest',
  username: 'guest',
  email: null,
  emailVerified: false,
  displayName: 'Guest Listener',
  avatarPath: null,
  bio: 'Local offline audiophile profile',
  isGuest: true,
  privateListening: false,
  syncServerUrl: null,
  followersCount: 0,
  followingCount: 0,
  createdAt: new Date().toISOString(),
};

export const useLibraryStore = create<LibraryState>((set, get) => ({
  loading: false,
  tracks: [],
  likedSongs: readWebLikedSongs(),
  albums: [],
  artists: [],
  playlists: [],
  folders: [],
  recentlyPlayed: [],
  recommendations: null,
  podcasts: [],
  audiobooks: [],
  downloads: [],
  storageUsage: null,
  eqPresets: [],
  searchResults: null,
  searchHistory: readWebSearchHistory(),
  currentUser: DEFAULT_GUEST,
  sessionToken: null,

  isTrackLiked: (trackId) => {
    const target = String(trackId);
    return (
      get().likedSongs.some((t) => String(t.id) === target) ||
      get().tracks.some((t) => String(t.id) === target && t.liked)
    );
  },

  hydrateLikedSongs: () => {
    if (androidBridge.isAndroid()) {
      const nativeItems = androidBridge.getLikedSongs().map(likedPayloadToRecord);
      const likedIds = new Set(nativeItems.map((t) => String(t.id)));
      set((s) => ({
        likedSongs: nativeItems,
        tracks: s.tracks.map((t) => ({ ...t, liked: likedIds.has(String(t.id)) })),
        recentlyPlayed: s.recentlyPlayed.map((t) => ({ ...t, liked: likedIds.has(String(t.id)) })),
      }));
      syncPlayerLikedState(likedIds);
      return;
    }
    const webItems = readWebLikedSongs();
    const desktopLiked = get().tracks.filter((t) => t.liked);
    const mergedMap = new Map<string, TrackRecordIpc>();
    for (const item of [...webItems, ...desktopLiked]) {
      const id = String(item.id);
      if (!mergedMap.has(id)) mergedMap.set(id, { ...item, id, liked: true });
    }
    const merged = Array.from(mergedMap.values());
    const likedIds = new Set(merged.map((t) => String(t.id)));
    set({ likedSongs: merged });
    syncPlayerLikedState(likedIds);
  },

  applyNativePlaylists: (items) => {
    const mapped: PlaylistRecordIpc[] = items.map((pl) => ({
      id: String(pl.id),
      name: String(pl.name || 'Playlist'),
      description: String(pl.description ?? ''),
      artworkPath: typeof pl.artworkPath === 'string' ? pl.artworkPath : null,
      isPublic: false,
      isCollaborative: false,
      isSmart: false,
      smartMatchAll: true,
      trackCount: Number(pl.trackCount ?? 0),
      totalDurationMs: Number(pl.totalDurationMs ?? 0),
      createdAt: typeof pl.createdAt === 'number' ? new Date(pl.createdAt).toISOString() : String(pl.createdAt ?? new Date().toISOString()),
      updatedAt: typeof pl.updatedAt === 'number' ? new Date(pl.updatedAt).toISOString() : String(pl.updatedAt ?? new Date().toISOString()),
    }));
    set({ playlists: mapped });
  },

  applyNativeLikedSongs: (items) => {
    const records = items.map(likedPayloadToRecord);
    const likedIds = new Set(records.map((t) => String(t.id)));
    set((s) => ({
      likedSongs: records,
      tracks: s.tracks.map((t) => ({ ...t, liked: likedIds.has(String(t.id)) })),
      recentlyPlayed: s.recentlyPlayed.map((t) => ({ ...t, liked: likedIds.has(String(t.id)) })),
    }));
    syncPlayerLikedState(likedIds);
  },

  hydrateAll: async () => {
    if (!tauriClient.isDesktop()) {
      get().hydrateLikedSongs();
      void get().refreshPlaylists();
      return;
    }
    set({ loading: true });
    const [
      tracksRes,
      albumsRes,
      artistsRes,
      playlistsRes,
      foldersRes,
      recentRes,
      recsRes,
      podsRes,
      booksRes,
      dlRes,
      usageRes,
      eqRes,
      histRes,
      userRes,
    ] = await Promise.all([
      tauriClient.libraryListTracks({ sortBy: 'title', limit: 1000 }),
      tauriClient.libraryListAlbums(),
      tauriClient.libraryListArtists(),
      tauriClient.playlistList(),
      tauriClient.libraryListFolders(),
      tauriClient.playbackRecentlyPlayed(40),
      tauriClient.recommendationsHome(),
      tauriClient.podcastList(),
      tauriClient.audiobooksList(),
      tauriClient.downloadList(),
      tauriClient.downloadStorageUsage(),
      tauriClient.eqListPresets(),
      tauriClient.searchHistoryList(),
      tauriClient.authCurrentUser(),
    ]);

    set({
      loading: false,
      tracks: tracksRes.ok ? tracksRes.data : [],
      albums: albumsRes.ok ? albumsRes.data : [],
      artists: artistsRes.ok ? artistsRes.data : [],
      playlists: playlistsRes.ok ? playlistsRes.data : [],
      folders: foldersRes.ok ? foldersRes.data : [],
      recentlyPlayed: recentRes.ok ? recentRes.data : [],
      recommendations: recsRes.ok ? recsRes.data : null,
      podcasts: podsRes.ok ? podsRes.data : [],
      audiobooks: booksRes.ok ? booksRes.data : [],
      downloads: dlRes.ok ? dlRes.data : [],
      storageUsage: usageRes.ok ? usageRes.data : null,
      eqPresets: eqRes.ok ? eqRes.data : [],
      searchHistory: histRes.ok ? histRes.data : [],
      currentUser: userRes.ok ? userRes.data : DEFAULT_GUEST,
    });
    get().hydrateLikedSongs();
  },

  refreshTracks: async (sortBy = 'title') => {
    if (!tauriClient.isDesktop()) return;
    const [tRes, aRes, arRes] = await Promise.all([
      tauriClient.libraryListTracks({ sortBy, limit: 1000 }),
      tauriClient.libraryListAlbums(),
      tauriClient.libraryListArtists(),
    ]);
    set({
      tracks: tRes.ok ? tRes.data : get().tracks,
      albums: aRes.ok ? aRes.data : get().albums,
      artists: arRes.ok ? arRes.data : get().artists,
    });
  },

  refreshPlaylists: async () => {
    if (androidBridge.isAndroid()) {
      get().applyNativePlaylists(androidBridge.getNativePlaylists());
      return;
    }
    if (!tauriClient.isDesktop()) {
      try {
        const raw = window.localStorage.getItem(WEB_PLAYLISTS_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as PlaylistRecordIpc[];
          if (Array.isArray(parsed)) set({ playlists: parsed });
        }
      } catch {
        // ignore
      }
      return;
    }
    const res = await tauriClient.playlistList();
    if (res.ok) set({ playlists: res.data });
  },

  refreshRecommendations: async () => {
    if (!tauriClient.isDesktop()) return;
    const res = await tauriClient.recommendationsHome();
    if (res.ok) set({ recommendations: res.data });
  },

  refreshDownloads: async () => {
    if (!tauriClient.isDesktop()) return;
    const [dl, usage] = await Promise.all([
      tauriClient.downloadList(),
      tauriClient.downloadStorageUsage(),
    ]);
    set({
      downloads: dl.ok ? dl.data : get().downloads,
      storageUsage: usage.ok ? usage.data : get().storageUsage,
    });
  },

  refreshPodcasts: async () => {
    if (!tauriClient.isDesktop()) return;
    const res = await tauriClient.podcastList();
    if (res.ok) set({ podcasts: res.data });
  },

  addLocalFolder: async (path) => {
    if (!tauriClient.isDesktop()) {
      return { ok: false, message: 'Folder scanning requires the SONORA Tauri desktop runtime.' };
    }
    const res = await tauriClient.libraryAddFolder(path, true);
    if (!res.ok) return { ok: false, message: res.error.message };
    const [, report] = res.data;
    await get().hydrateAll();
    return {
      ok: true,
      message: `Indexed ${report.indexedTracks} of ${report.scannedFiles} audio files from ${report.folderPath}.`,
    };
  },

  removeLocalFolder: async (folderId) => {
    if (!tauriClient.isDesktop()) return;
    await tauriClient.libraryRemoveFolder(folderId);
    const res = await tauriClient.libraryListFolders();
    if (res.ok) set({ folders: res.data });
  },

  rescanAllFolders: async () => {
    if (!tauriClient.isDesktop()) return 'Rescan requires desktop runtime.';
    const res = await tauriClient.libraryRescanAll();
    await get().hydrateAll();
    if (!res.ok) return res.error.message;
    const total = res.data.reduce((acc, r) => acc + r.indexedTracks, 0);
    return `Rescanned ${res.data.length} folder(s): ${total} tracks verified.`;
  },

  toggleLikeTrackRecord: async (track) => {
    const canonicalId = String(track.id);
    const wasLiked = get().isTrackLiked(canonicalId);
    const nextLiked = !wasLiked;
    const record = trackToRecordIpc(track);

    set((s) => {
      const nextLikedSongs = nextLiked
        ? [record, ...s.likedSongs.filter((t) => String(t.id) !== canonicalId)]
        : s.likedSongs.filter((t) => String(t.id) !== canonicalId);
      return {
        likedSongs: nextLikedSongs,
        tracks: s.tracks.map((t) => (String(t.id) === canonicalId ? { ...t, liked: nextLiked } : t)),
        recentlyPlayed: s.recentlyPlayed.map((t) =>
          String(t.id) === canonicalId ? { ...t, liked: nextLiked } : t
        ),
      };
    });

    const likedIds = new Set(get().likedSongs.map((t) => String(t.id)));
    syncPlayerLikedState(likedIds);

    if (androidBridge.isAndroid()) {
      const called = androidBridge.toggleLikedSong({
        canonicalId,
        title: record.title,
        artist: record.artistName,
        album: record.albumTitle,
        artworkUrl: record.artworkPath ?? null,
        durationMs: record.durationMs,
        collectionId: record.albumId ?? null,
        sourceType: record.providerId,
        streamRef: record.externalId || record.sourceUri || null,
      });
      if (called) {
        if (
          nextLiked &&
          useUiStore.getState().autoDownloadLikedWifi &&
          androidBridge.isOnWifi() &&
          !useOfflineCacheStore.getState().isDownloaded(canonicalId)
        ) {
          androidBridge.downloadTrackOffline(record);
        }
        return nextLiked;
      }
    }

    if (
      tauriClient.isDesktop() &&
      !canonicalId.startsWith('radio:') &&
      !canonicalId.startsWith('subsonic:') &&
      !canonicalId.startsWith('audius:') &&
      !canonicalId.startsWith('jamendo:') &&
      !canonicalId.startsWith('catalog:') &&
      !canonicalId.startsWith('itunes:') &&
      !canonicalId.startsWith('youtube:')
    ) {
      const res = await tauriClient.libraryToggleLikeTrack(canonicalId);
      if (res.ok) {
        return res.data;
      }
    }

    writeWebLikedSongs(get().likedSongs);
    return nextLiked;
  },

  toggleLikeTrack: async (trackId) => {
    const targetId = String(trackId);
    const s = get();
    const player = usePlayerStore.getState();
    const found: Track | TrackRecordIpc | undefined =
      s.likedSongs.find((t) => String(t.id) === targetId) ??
      s.tracks.find((t) => String(t.id) === targetId) ??
      s.recentlyPlayed.find((t) => String(t.id) === targetId) ??
      (player.currentTrack && String(player.currentTrack.id) === targetId ? player.currentTrack : undefined) ??
      player.queue.find((t) => String(t.id) === targetId);

    if (found) {
      return get().toggleLikeTrackRecord(found);
    }

    return get().toggleLikeTrackRecord({
      id: targetId,
      providerId: 'remote_api',
      title: 'Liked Track',
      artistName: 'Unknown Artist',
      albumTitle: 'Single',
      discNumber: 1,
      durationMs: 0,
      sourceUri: '',
      liked: false,
      playCount: 0,
      dateAdded: new Date().toISOString(),
    });
  },

  toggleSaveAlbum: async (albumId) => {
    if (tauriClient.isDesktop()) {
      const res = await tauriClient.libraryToggleSaveAlbum(albumId);
      if (!res.ok) return false;
      set((s) => ({
        albums: s.albums.map((a) => (a.id === albumId ? { ...a, saved: res.data } : a)),
      }));
      return res.data;
    }
    return false;
  },

  toggleFollowArtist: async (artistId) => {
    if (tauriClient.isDesktop()) {
      const res = await tauriClient.libraryToggleFollowArtist(artistId);
      if (!res.ok) return false;
      set((s) => ({
        artists: s.artists.map((a) => (a.id === artistId ? { ...a, followed: res.data } : a)),
      }));
      return res.data;
    }
    return false;
  },

  createPlaylist: async (args) => {
    if (androidBridge.isAndroid()) {
      const createdNative = androidBridge.createNativePlaylist(args.name, args.description ?? '');
      const nowIso = new Date().toISOString();
      const created: PlaylistRecordIpc = {
        id: String(createdNative?.id ?? `pl-${Date.now()}`),
        name: args.name,
        description: args.description ?? '',
        isPublic: false,
        isCollaborative: false,
        isSmart: false,
        smartMatchAll: true,
        trackCount: 0,
        totalDurationMs: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      set((s) => ({ playlists: [created, ...s.playlists] }));
      return created;
    }
    if (tauriClient.isDesktop()) {
      const res = await tauriClient.playlistCreate(args);
      if (!res.ok) throw new Error(res.error.message);
      await get().refreshPlaylists();
      return res.data;
    }
    const created: PlaylistRecordIpc = {
      id: `local-pl-${Date.now()}`,
      name: args.name,
      description: args.description ?? '',
      isPublic: Boolean(args.isPublic),
      isCollaborative: false,
      isSmart: Boolean(args.isSmart),
      smartMatchAll: true,
      trackCount: 0,
      totalDurationMs: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    set((s) => ({ playlists: [created, ...s.playlists] }));
    return created;
  },

  deletePlaylist: async (playlistId) => {
    if (androidBridge.isAndroid()) {
      androidBridge.deleteNativePlaylist(playlistId);
      set((s) => ({ playlists: s.playlists.filter((p) => p.id !== playlistId) }));
      return;
    }
    if (tauriClient.isDesktop()) {
      await tauriClient.playlistDelete(playlistId);
      await get().refreshPlaylists();
      return;
    }
    set((s) => ({ playlists: s.playlists.filter((p) => p.id !== playlistId) }));
  },

  duplicatePlaylist: async (playlistId) => {
    if (tauriClient.isDesktop()) {
      await tauriClient.playlistDuplicate(playlistId);
      await get().refreshPlaylists();
    }
  },

  addTrackToPlaylist: async (playlistId, trackId) => {
    if (androidBridge.isAndroid()) {
      const found =
        get().tracks.find((t) => String(t.id) === String(trackId)) ??
        get().likedSongs.find((t) => String(t.id) === String(trackId));
      if (found) {
        androidBridge.addTrackToNativePlaylist(playlistId, {
          id: found.id,
          title: found.title,
          artistName: found.artistName,
          albumTitle: found.albumTitle,
          artworkPath: found.artworkPath,
          durationMs: found.durationMs,
        });
      }
      return;
    }
    if (tauriClient.isDesktop()) {
      await tauriClient.playlistAddTrack(playlistId, trackId);
      await get().refreshPlaylists();
    }
  },

  runSearch: async (query) => {
    const clean = query.trim();
    if (!clean) {
      set({ searchResults: null });
      return;
    }
    if (tauriClient.isDesktop()) {
      const [res, hist] = await Promise.all([
        tauriClient.searchCatalog(clean, 50),
        tauriClient.searchHistoryList(),
      ]);
      if (res.ok) {
        set({
          searchResults: res.data,
          searchHistory: hist.ok ? hist.data : get().searchHistory,
        });
      }
      return;
    }
    const lower = clean.toLowerCase();
    const s = get();
    const nextHistory = [clean, ...s.searchHistory.filter((q) => q.toLowerCase() !== lower)].slice(0, 8);
    writeWebSearchHistory(nextHistory);
    set({
      searchResults: {
        query: clean,
        tracks: s.tracks.filter((t) =>
          `${t.title} ${t.artistName} ${t.albumTitle} ${t.genre ?? ''}`.toLowerCase().includes(lower)
        ),
        albums: s.albums.filter((a) => `${a.title} ${a.artistName}`.toLowerCase().includes(lower)),
        artists: s.artists.filter((a) => a.name.toLowerCase().includes(lower)),
        playlists: s.playlists.filter((p) => p.name.toLowerCase().includes(lower)),
      },
      searchHistory: nextHistory,
    });
  },

  clearSearchHistory: async () => {
    if (tauriClient.isDesktop()) {
      await tauriClient.searchHistoryClear();
    }
    writeWebSearchHistory([]);
    set({ searchHistory: [] });
  },

  removeSearchHistoryItem: (term) =>
    set((s) => {
      const next = s.searchHistory.filter((item) => item !== term);
      writeWebSearchHistory(next);
      return { searchHistory: next };
    }),

  setCurrentUser: (user, sessionToken = null) => set({ currentUser: user, sessionToken }),
}));
