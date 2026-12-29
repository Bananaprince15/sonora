import { create } from 'zustand';
import { tauriClient } from '@/services/tauriClient';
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
  refreshTracks: (sortBy?: string) => Promise<void>;
  refreshPlaylists: () => Promise<void>;
  refreshRecommendations: () => Promise<void>;
  refreshDownloads: () => Promise<void>;
  refreshPodcasts: () => Promise<void>;
  addLocalFolder: (path: string) => Promise<{ ok: boolean; message: string }>;
  removeLocalFolder: (folderId: string) => Promise<void>;
  rescanAllFolders: () => Promise<string>;
  toggleLikeTrack: (trackId: string) => Promise<boolean>;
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
  searchHistory: [],
  currentUser: DEFAULT_GUEST,
  sessionToken: null,

  hydrateAll: async () => {
    if (!tauriClient.isDesktop()) return;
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
    if (!tauriClient.isDesktop()) return;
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

  toggleLikeTrack: async (trackId) => {
    if (tauriClient.isDesktop()) {
      const res = await tauriClient.libraryToggleLikeTrack(trackId);
      if (!res.ok) return false;
      const liked = res.data;
      set((s) => ({
        tracks: s.tracks.map((t) => (t.id === trackId ? { ...t, liked } : t)),
        recentlyPlayed: s.recentlyPlayed.map((t) => (t.id === trackId ? { ...t, liked } : t)),
      }));
      return liked;
    }
    let next = false;
    set((s) => ({
      tracks: s.tracks.map((t) => {
        if (t.id !== trackId) return t;
        next = !t.liked;
        return { ...t, liked: next };
      }),
    }));
    return next;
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
      searchHistory: [clean, ...s.searchHistory.filter((q) => q !== clean)].slice(0, 10),
    });
  },

  clearSearchHistory: async () => {
    if (tauriClient.isDesktop()) {
      await tauriClient.searchHistoryClear();
    }
    set({ searchHistory: [] });
  },

  removeSearchHistoryItem: (term) =>
    set((s) => ({
      searchHistory: s.searchHistory.filter((item) => item !== term),
    })),

  setCurrentUser: (user, sessionToken = null) => set({ currentUser: user, sessionToken }),
}));
