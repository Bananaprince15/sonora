import { useShallow } from 'zustand/react/shallow';
import React, { useMemo, useState } from 'react';
import {
  ChevronRight,
  Clock,
  Cloud,
  Disc3,
  Download,
  Flame,
  Folder,
  FolderPlus,
  Grid,
  Heart,
  History,
  List,
  ListMusic,
  ListPlus,
  Mic2,
  Music2,
  Pin,
  Plus,
  Search,
  Shuffle,
  Smartphone,
  Trash2,
  Upload,
  User,
  WifiOff,
} from 'lucide-react';
import { AlbumDetailSheet } from '@/components/home/AlbumDetailSheet';
import { SpotifyImportModal } from '@/components/library/SpotifyImportModal';
import { EditorialDetailHeader } from '@/components/media/EditorialDetailHeader';
import {
  Artwork,
  MediaCard,
} from '@/components/media/MediaPrimitives';
import { PlaylistMosaicArtwork } from '@/components/media/PlaylistMosaicArtwork';
import { TrackList } from '@/components/media/TrackList';
import { Button, EmptyState, Input, Modal, Tabs } from '@/components/ui';
import { ContextMenu } from '@/components/ui/ContextMenu';
import { RollingNumber } from '@/components/ui/RollingNumber';
import { androidBridge } from '@/services/androidBridge';
import type { ChartAlbum } from '@/services/homeCharts';
import { tauriClient } from '@/services/tauriClient';
import { useContextPreviewStore } from '@/stores/contextPreviewStore';
import { useLayoutStore } from '@/stores/layoutStore';
import {
  buildPinId,
  MAX_PINNED_FAVORITES,
  useLibraryOrgStore,
  type PinnedFavoriteItem,
} from '@/stores/libraryOrgStore';
import { toDomainTrack, useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { useOfflineCacheStore } from '@/stores/offlineCacheStore';
import { usePlayerStore, type ContextMenuEntry } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import type { TrackRecordIpc } from '@/types/ipc';
import { BACK_PRIORITY, useBackHandler } from '@/utils/backHandler';
import { formatDuration } from '@/utils/format';

type LibraryTab = 'tracks' | 'albums' | 'artists' | 'playlists';
type SortKey = 'title' | 'artist' | 'album' | 'date_added' | 'duration';

export const LibraryPage: React.FC = React.memo(() => {
  const [tab, setTab] = useState<LibraryTab>('tracks');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('grid');
  const [sortBy, setSortBy] = useState<SortKey>('title');
  const [filterQuery, setFilterQuery] = useState('');
  const [newFolderName, setNewFolderName] = useState('');
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [pinMenu, setPinMenu] = useState<{ x: number; y: number; item: PinnedFavoriteItem; idx: number } | null>(null);
  const [selectedChartAlbum, setSelectedChartAlbum] = useState<ChartAlbum | null>(null);
  const [cloudAlbums, setCloudAlbums] = useState<Array<{ id: string; title: string; artist: string; artworkUrl?: string | null; trackCount?: number }>>([]);
  const [cloudPlaylists, setCloudPlaylists] = useState<Array<{ id: string; name: string; trackCount?: number }>>([]);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [cloudOpen, setCloudOpen] = useState(false);
  const [spotifyImportOpen, setSpotifyImportOpen] = useState(false);

  const cloudEnabled = Boolean(
    androidBridge.isAndroid() && androidBridge.getOpenSubsonicConfig()?.enabled
  );

  const loadCloudLibrary = () => {
    if (!cloudEnabled) return;
    setCloudLoading(true);
    setCloudError(null);
    const reqId = `oslib-${Date.now()}`;
    const cleanup = () => {
      window.removeEventListener('sonora:android-opensubsonic-library', onEvt);
      window.clearTimeout(timer);
    };
    const onEvt = (evt: Event) => {
      const d = (evt as CustomEvent<{
        requestId?: string;
        ok?: boolean;
        albums?: Array<{ id: string; title: string; artist: string; artworkUrl?: string | null; trackCount?: number }>;
        playlists?: Array<{ id: string; name: string; trackCount?: number }>;
        error?: string;
      }>).detail;
      if (!d || d.requestId !== reqId) return;
      cleanup();
      setCloudLoading(false);
      if (d.ok) {
        setCloudAlbums(Array.isArray(d.albums) ? d.albums : []);
        setCloudPlaylists(Array.isArray(d.playlists) ? d.playlists : []);
      } else {
        setCloudError(d.error ?? 'Could not load Hi-Fi Cloud library.');
      }
    };
    const timer = window.setTimeout(() => {
      cleanup();
      setCloudLoading(false);
      setCloudError('Timed out loading Hi-Fi Cloud library.');
    }, 15_000);
    window.addEventListener('sonora:android-opensubsonic-library', onEvt);
    if (!androidBridge.fetchOpenSubsonicLibrary(reqId)) {
      cleanup();
      setCloudLoading(false);
      setCloudError('OpenSubsonic bridge unavailable.');
    }
  };

  const playCloudCollection = (kind: 'album' | 'playlist', id: string, title: string) => {
    const reqId = `ostracks-${Date.now()}`;
    const cleanup = () => {
      window.removeEventListener('sonora:android-opensubsonic-tracks', onEvt);
      window.clearTimeout(timer);
    };
    const onEvt = (evt: Event) => {
      const d = (evt as CustomEvent<{
        requestId?: string;
        ok?: boolean;
        tracks?: Array<{
          id: string;
          title: string;
          artistName: string;
          albumTitle: string;
          durationMs: number;
          sourceUri: string;
          artworkUrl?: string | null;
          codec?: string | null;
          bitrateKbps?: number | null;
        }>;
        error?: string;
      }>).detail;
      if (!d || d.requestId !== reqId) return;
      cleanup();
      if (d.ok && Array.isArray(d.tracks) && d.tracks.length > 0) {
        setQueue(
          d.tracks.map((t) => ({
            id: t.id,
            providerId: 'opensubsonic',
            title: t.title,
            artistName: t.artistName,
            albumTitle: t.albumTitle || title,
            discNumber: 1,
            durationMs: t.durationMs || 0,
            codec: t.codec ?? undefined,
            bitrateKbps: t.bitrateKbps ?? undefined,
            artworkPath: t.artworkUrl ?? null,
            sourceUri: t.sourceUri,
            liked: false,
            playCount: 0,
            dateAdded: new Date().toISOString(),
          })),
          0,
          true
        );
        pushToast({ tone: 'success', title: `Playing ${title}` });
      } else {
        pushToast({ tone: 'warning', title: d.error ?? `No playable tracks in "${title}"` });
      }
    };
    const timer = window.setTimeout(() => {
      cleanup();
      pushToast({ tone: 'warning', title: 'Timed out loading cloud tracks' });
    }, 15_000);
    window.addEventListener('sonora:android-opensubsonic-tracks', onEvt);
    if (!androidBridge.fetchOpenSubsonicCollectionTracks(reqId, kind, id)) {
      cleanup();
    }
  };

  const { tracks, likedSongs, recentlyPlayed, albums, artists, playlists, refreshTracks } = useLibraryStore();
  const { pinned, folders, togglePin, movePin, createFolder, deleteFolder } = useLibraryOrgStore();
  const offlineItems = useOfflineCacheStore((s) => s.items);
  const navigate = useNavigationStore((s) => s.navigate);
  const setQueue = usePlayerStore((s) => s.setQueue);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const setCreatePlaylistModalOpen = useLayoutStore((s) => s.setCreatePlaylistModalOpen);
  const { offlineMode, updateUiPrefs, pushToast } = useUiStore();
  const longPressTimerRef = React.useRef<number | null>(null);
  const [activeSmartId, setActiveSmartId] = useState<'most_played' | 'recently_added' | 'offline_ready' | null>(null);

  useBackHandler(BACK_PRIORITY.MODAL, activeSmartId !== null, () => setActiveSmartId(null));

  const likedCount = likedSongs.length;

  const smartPlaylists = useMemo(() => {
    const byId = new Map<string, TrackRecordIpc>();
    for (const t of [...likedSongs, ...tracks, ...recentlyPlayed]) {
      if (!byId.has(t.id)) byId.set(t.id, t);
    }
    const allUnique = Array.from(byId.values());

    const mostPlayed = [...allUnique]
      .filter((t) => (t.playCount ?? 0) > 0 || recentlyPlayed.some((r) => r.id === t.id))
      .sort((a, b) => (b.playCount ?? 0) - (a.playCount ?? 0))
      .slice(0, 40);

    const recentlyAdded = [...allUnique]
      .sort((a, b) => String(b.dateAdded || '').localeCompare(String(a.dateAdded || '')))
      .slice(0, 40);

    const offlineMap = new Map<string, TrackRecordIpc>();
    for (const item of offlineItems) {
      offlineMap.set(item.trackId, {
        id: item.trackId,
        providerId: 'local',
        title: item.title,
        artistName: item.artistName,
        albumTitle: item.albumTitle || 'Offline',
        discNumber: 1,
        durationMs: item.durationMs || 0,
        artworkPath: item.localArtworkPath || item.remoteArtworkUrl || null,
        sourceUri: item.localAudioPath || item.trackId,
        liked: likedSongs.some((l) => l.id === item.trackId),
        playCount: 0,
        skipCount: 0,
        rating: 0,
        dateAdded: new Date(item.downloadedAtMs || Date.now()).toISOString(),
        isMissing: false,
        isDuplicate: false,
      });
    }
    for (const t of allUnique) {
      if (
        !offlineMap.has(t.id) &&
        (t.providerId === 'local' ||
          t.sourceUri.startsWith('file://') ||
          t.sourceUri.startsWith('content://'))
      ) {
        offlineMap.set(t.id, t);
      }
    }
    const offlineReady = Array.from(offlineMap.values());

    return [
      {
        id: 'most_played' as const,
        title: 'Most Played',
        subtitle: `${mostPlayed.length} songs`,
        tracks: mostPlayed,
        icon: <Flame size={16} style={{ color: '#FF9F0A' }} />,
      },
      {
        id: 'recently_added' as const,
        title: 'Recently Added',
        subtitle: `${recentlyAdded.length} songs`,
        tracks: recentlyAdded,
        icon: <Clock size={16} style={{ color: '#0A84FF' }} />,
      },
      {
        id: 'offline_ready' as const,
        title: 'Offline Ready',
        subtitle: `${offlineReady.length} songs`,
        tracks: offlineReady,
        icon: <Download size={16} style={{ color: '#30D158' }} />,
      },
    ];
  }, [likedSongs, tracks, recentlyPlayed, offlineItems]);

  const activeSmartPlaylist = smartPlaylists.find((s) => s.id === activeSmartId) ?? null;

  const filteredTracks = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    const base = offlineMode
      ? tracks.filter(
          (t) =>
            t.providerId === 'local' ||
            t.sourceUri.startsWith('file://') ||
            t.sourceUri.startsWith('content://') ||
            offlineItems.some((o) => o.trackId === t.id),
        )
      : tracks;
    if (!q) return base;
    return base.filter((t) =>
      `${t.title} ${t.artistName} ${t.albumTitle} ${t.genre ?? ''}`.toLowerCase().includes(q)
    );
  }, [tracks, filterQuery, offlineMode, offlineItems]);

  const handleSort = (next: SortKey) => {
    setSortBy(next);
    void refreshTracks(next);
  };

  const openPinnedItem = (item: PinnedFavoriteItem) => {
    androidBridge.haptic();
    if (item.kind === 'liked_songs') {
      navigate('liked-songs');
      return;
    }
    if (item.kind === 'album' && item.collectionId) {
      setSelectedChartAlbum({
        id: item.id,
        collectionId: item.collectionId,
        title: item.title,
        artist: item.subtitle,
        artworkUrl: item.artworkPath ?? null,
        genre: null,
        releaseDate: '',
        trackCount: null,
      });
      return;
    }
    const route =
      item.kind === 'playlist'
        ? 'playlist-detail'
        : item.kind === 'album'
          ? 'album-detail'
          : 'artist-detail';
    navigate(route, { entityId: item.id });
  };

  const playPinnedItem = (item: PinnedFavoriteItem, shuffle = false) => {
    if (shuffle) toggleShuffle();
    if (item.kind === 'liked_songs' && likedSongs.length > 0) {
      const idx = shuffle ? Math.floor(Math.random() * likedSongs.length) : 0;
      setQueue(likedSongs.map(toDomainTrack), idx, true);
      pushToast({ tone: 'success', iconKind: 'like', title: `Playing Liked Songs`, artworkUrl: item.artworkPath });
      return;
    }
    if (item.kind === 'album' && !item.collectionId) {
      const albumTracks = tracks.filter((t) => t.albumId === item.id || t.albumTitle === item.title);
      if (albumTracks.length > 0) {
        const idx = shuffle ? Math.floor(Math.random() * albumTracks.length) : 0;
        setQueue(albumTracks.map(toDomainTrack), idx, true);
        return;
      }
    }
    openPinnedItem(item);
  };

  const libraryRows: {
    label: string;
    icon: React.ReactNode;
    onClick: () => void;
  }[] = [
    { label: 'Playlists', icon: <ListMusic size={21} />, onClick: () => navigate('playlists') },
    { label: 'Artists', icon: <Mic2 size={21} />, onClick: () => navigate('artists') },
    { label: 'Albums', icon: <Disc3 size={21} />, onClick: () => navigate('albums') },
    { label: 'Liked songs', icon: <Music2 size={21} />, onClick: () => navigate('liked-songs') },
    { label: 'Downloads', icon: <Download size={21} />, onClick: () => navigate('downloads') },
    { label: 'On this phone', icon: <Smartphone size={21} />, onClick: () => navigate('local-files') },
    { label: 'History', icon: <History size={21} />, onClick: () => navigate('recently-played') },
    ...(cloudEnabled
      ? [
          {
            label: 'Hi-Fi Cloud',
            icon: <Cloud size={21} />,
            onClick: () => {
              const next = !cloudOpen;
              setCloudOpen(next);
              if (next && cloudAlbums.length === 0 && cloudPlaylists.length === 0) {
                loadCloudLibrary();
              }
            },
          },
        ]
      : []),
    {
      label: 'Wrapped',
      icon: <Clock size={21} />,
      onClick: () => navigate('ranks'),
    },
    {
      label: 'Import from Spotify',
      icon: <ListPlus size={21} />,
      onClick: () => setSpotifyImportOpen(true),
    },
  ];

  return (
    <div className="sn-oled-page">
      {/* Large Library Header + Profile Avatar */}
      <div className="sn-oled-hero-header">
        <h1 className="sn-oled-display-title">Library</h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            className="sn-oled-avatar-btn"
            aria-label="Import from Spotify"
            title="Import from Spotify"
            onClick={() => {
              androidBridge.triggerHaptic('tick');
              setSpotifyImportOpen(true);
            }}
          >
            <Plus size={19} />
          </button>
          <button
            type="button"
            className="sn-oled-avatar-btn"
            aria-label="Open Settings"
            onClick={() => {
              androidBridge.haptic();
              navigate('settings-general');
            }}
          >
            <User size={19} />
          </button>
        </div>
      </div>

      {/* Quick Offline Mode Toggle */}
      <div className="sn-library-offline-row" data-library-offline-toggle="true">
        <button
          type="button"
          className={`sn-chip ${offlineMode ? 'sn-chip--active' : ''}`.trim()}
          aria-pressed={offlineMode}
          onClick={() => {
            androidBridge.haptic();
            const next = !offlineMode;
            updateUiPrefs({ offlineMode: next });
            pushToast({
              tone: 'info',
              title: next ? 'Offline Mode enabled' : 'Offline Mode disabled',
              description: next
                ? 'Showing downloaded & local tracks'
                : 'Streaming restored',
            });
          }}
        >
          <WifiOff size={14} />
          <span>{offlineMode ? 'Offline Mode · On' : 'Offline Mode'}</span>
        </button>
      </div>

      {/* Pinned Favorites Liquid Glass Grid (up to 6 items) */}
      {pinned.length > 0 && (
        <section className="sn-oled-section" aria-label="Pinned Favorites">
          <div className="sn-oled-section__row">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Pin size={14} style={{ color: '#0A84FF' }} />
              <h2 className="sn-oled-section__title">
                Pinned · <RollingNumber value={pinned.length} />/{MAX_PINNED_FAVORITES}
              </h2>
            </div>
          </div>
          <div className="sn-pinned-grid" data-pinned-grid="true">
            {pinned.map((item, idx) => {
              const pinKey = item.pinId || buildPinId(item.kind, item.id);
              const openMenuAt = (x: number, y: number) => {
                androidBridge.haptic();
                setPinMenu({ x, y, item, idx });
              };
              return (
                <div
                  key={pinKey}
                  className="sn-pinned-card"
                  onContextMenu={(e) => {
                    e.preventDefault();
                    openMenuAt(e.clientX, e.clientY);
                  }}
                  onTouchStart={(e) => {
                    const touch = e.touches[0];
                    if (!touch) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    longPressTimerRef.current = window.setTimeout(() => {
                      useContextPreviewStore.getState().openPreview({
                        kind: 'pin',
                        id: item.id,
                        title: item.title,
                        subtitle: item.subtitle,
                        artworkUrl: item.artworkPath,
                        pinMeta: {
                          id: item.id,
                          kind: item.kind === 'liked_songs' ? 'playlist' : item.kind,
                          collectionId: item.collectionId ?? null,
                        },
                        anchorRect: rect,
                      });
                    }, 420);
                  }}
                  onTouchEnd={() => {
                    if (longPressTimerRef.current !== null) {
                      window.clearTimeout(longPressTimerRef.current);
                      longPressTimerRef.current = null;
                    }
                  }}
                  onTouchMove={() => {
                    if (longPressTimerRef.current !== null) {
                      window.clearTimeout(longPressTimerRef.current);
                      longPressTimerRef.current = null;
                    }
                  }}
                >
                  <button
                    type="button"
                    className="sn-pinned-card__main"
                    onClick={() => openPinnedItem(item)}
                  >
                    {item.kind === 'liked_songs' ? (
                      <span className="sn-pinned-card__liked-tile" aria-hidden="true">
                        <Heart size={20} fill="#FFFFFF" strokeWidth={0} />
                      </span>
                    ) : (
                      <Artwork
                        src={item.artworkPath}
                        alt={item.title}
                        size={44}
                        circle={item.kind === 'artist'}
                        fallbackKind={item.kind}
                      />
                    )}
                    <div className="sn-pinned-card__meta">
                      <span className="sn-pinned-card__title">{item.title}</span>
                      <span className="sn-pinned-card__sub">{item.subtitle}</span>
                    </div>
                  </button>
                  <button
                    type="button"
                    className="sn-pinned-card__badge"
                    aria-label={`Pinned options for ${item.title}`}
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      openMenuAt(rect.left, rect.bottom + 6);
                    }}
                  >
                    <Pin size={12} fill="currentColor" />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {pinMenu && (
        <ContextMenu
          x={pinMenu.x}
          y={pinMenu.y}
          onClose={() => setPinMenu(null)}
          items={[
            {
              id: 'play',
              label: 'Play',
              onSelect: () => playPinnedItem(pinMenu.item, false),
            },
            {
              id: 'shuffle',
              label: 'Shuffle',
              onSelect: () => playPinnedItem(pinMenu.item, true),
            },
            ...(pinMenu.idx > 0
              ? [
                  {
                    id: 'move-left',
                    label: 'Move Left',
                    onSelect: () => {
                      movePin(pinMenu.item.pinId || buildPinId(pinMenu.item.kind, pinMenu.item.id), -1);
                    },
                  },
                ]
              : []),
            ...(pinMenu.idx < pinned.length - 1
              ? [
                  {
                    id: 'move-right',
                    label: 'Move Right',
                    onSelect: () => {
                      movePin(pinMenu.item.pinId || buildPinId(pinMenu.item.kind, pinMenu.item.id), 1);
                    },
                  },
                ]
              : []),
            {
              id: 'unpin',
              label: 'Unpin',
              danger: true,
              onSelect: () => {
                togglePin(pinMenu.item);
                pushToast({
                  tone: 'info',
                  iconKind: 'pin',
                  title: `Unpinned "${pinMenu.item.title}"`,
                });
              },
            },
          ]}
        />
      )}

      <AlbumDetailSheet
        album={selectedChartAlbum}
        onClose={() => setSelectedChartAlbum(null)}
      />

      {/* Playlist Folders Strip */}
      <section className="sn-oled-section" aria-label="Playlist Folders">
        <div className="sn-oled-section__row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Folder size={15} style={{ color: 'var(--accent-primary)' }} />
            <h2 className="sn-oled-section__title">Folders</h2>
          </div>
          <button
            type="button"
            className="sn-oled-clear-link"
            onClick={() => setFolderModalOpen(true)}
          >
            <FolderPlus size={14} style={{ marginRight: 4, verticalAlign: 'middle' }} />
            New Folder
          </button>
        </div>
        {folders.length === 0 ? (
          <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            Organize custom playlists into folders like Gym, Road Trip, or Chill.
          </p>
        ) : (
          <div className="sn-chip-rail">
            {folders.map((f) => (
              <div
                key={f.id}
                className="sn-chip"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <Folder size={13} />
                <span>{f.name} ({f.playlistIds.length})</span>
                <button
                  type="button"
                  aria-label={`Delete folder ${f.name}`}
                  style={{ border: 'none', background: 'transparent', color: 'var(--text-secondary)', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
                  onClick={() => deleteFolder(f.id)}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <Modal
        open={folderModalOpen}
        title="New Playlist Folder"
        onClose={() => setFolderModalOpen(false)}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setFolderModalOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                const created = createFolder(newFolderName);
                if (created) {
                  setNewFolderName('');
                  setFolderModalOpen(false);
                  pushToast({ tone: 'success', title: `Folder "${created.name}" created` });
                }
              }}
            >
              Create
            </Button>
          </>
        }
      >
        <Input
          label="Folder Name"
          placeholder="Road Trip, Gym, Study…"
          value={newFolderName}
          onChange={(e) => setNewFolderName(e.target.value)}
          autoFocus
        />
      </Modal>

      {/* Library Menu Rows */}
      <nav className="sn-oled-lib-menu" aria-label="Library sections">
        {libraryRows.map((row) => (
          <button
            key={row.label}
            type="button"
            className="sn-oled-lib-item"
            onClick={() => {
              androidBridge.haptic();
              row.onClick();
            }}
          >
            <span className="sn-oled-lib-item__icon">{row.icon}</span>
            <span className="sn-oled-lib-item__label">{row.label}</span>
            <ChevronRight size={18} className="sn-oled-lib-item__chevron" />
          </button>
        ))}
      </nav>

      {cloudEnabled && cloudOpen && (
        <section className="sn-oled-section" aria-label="Hi-Fi Cloud Library">
          <div className="sn-oled-section__row">
            <h2 className="sn-oled-section__title">Hi-Fi Cloud</h2>
            <button
              type="button"
              className="sn-oled-clear-link"
              onClick={loadCloudLibrary}
            >
              {cloudLoading ? 'Loading…' : 'Refresh'}
            </button>
          </div>
          {cloudError && (
            <p style={{ fontSize: 13, color: '#FF6961' }}>{cloudError}</p>
          )}
          {!cloudLoading && !cloudError && cloudAlbums.length === 0 && cloudPlaylists.length === 0 && (
            <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              No cloud albums or playlists returned yet.
            </p>
          )}
          {cloudAlbums.length > 0 && (
            <div className="sn-oled-rail">
              {cloudAlbums.map((al) => (
                <button
                  key={`os-al-${al.id}`}
                  type="button"
                  className="sn-oled-square-card"
                  onClick={() => playCloudCollection('album', al.id, al.title)}
                >
                  <div className="sn-oled-square-card__art">
                    <Artwork src={al.artworkUrl ?? null} alt={al.title} size={140} fallbackKind="album" />
                  </div>
                  <span className="sn-oled-square-caption">{al.title}</span>
                  <span className="sn-oled-square-sub">{al.artist}</span>
                </button>
              ))}
            </div>
          )}
          {cloudPlaylists.length > 0 && (
            <div className="sn-chip-rail" style={{ marginTop: 6 }}>
              {cloudPlaylists.map((pl) => (
                <button
                  key={`os-pl-${pl.id}`}
                  type="button"
                  className="sn-chip"
                  onClick={() => playCloudCollection('playlist', pl.id, pl.name)}
                >
                  {pl.name} {pl.trackCount ? `(${pl.trackCount})` : ''}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Smart Playlists (Auto-updating local collections) */}
      <section className="sn-oled-section" aria-label="Smart playlists" data-smart-playlists="true">
        <div className="sn-oled-section__row">
          <h2 className="sn-oled-section__title">Smart playlists</h2>
        </div>
        <div className="sn-oled-rail">
          {smartPlaylists.map((sp) => (
            <button
              key={sp.id}
              type="button"
              className="sn-oled-square-card"
              onClick={() => {
                androidBridge.haptic();
                setActiveSmartId(sp.id);
              }}
            >
              <div className="sn-oled-square-card__art">
                <PlaylistMosaicArtwork
                  artworks={sp.tracks.map((t) => t.artworkPath)}
                  alt={sp.title}
                  size={156}
                  className="sn-playlist-mosaic--fill"
                />
              </div>
              <span className="sn-oled-square-caption">{sp.title}</span>
              <span className="sn-oled-square-sub sn-tabular">{sp.subtitle}</span>
            </button>
          ))}
        </div>
      </section>

      <Modal
        open={activeSmartPlaylist !== null}
        title={activeSmartPlaylist?.title ?? 'Smart Playlist'}
        onClose={() => setActiveSmartId(null)}
        footer={
          activeSmartPlaylist && activeSmartPlaylist.tracks.length > 0 ? (
            <>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Shuffle size={14} />}
                onClick={() => {
                  toggleShuffle();
                  setQueue(activeSmartPlaylist.tracks.map(toDomainTrack), 0, true);
                  setActiveSmartId(null);
                }}
              >
                Shuffle
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setQueue(activeSmartPlaylist.tracks.map(toDomainTrack), 0, true);
                  setActiveSmartId(null);
                }}
              >
                Play All
              </Button>
            </>
          ) : undefined
        }
      >
        {activeSmartPlaylist && (
          <TrackList
            tracks={activeSmartPlaylist.tracks}
            showHeader={false}
            emptyFallback={
              <EmptyState
                icon={activeSmartPlaylist.icon}
                title={`No tracks in ${activeSmartPlaylist.title} yet`}
                description="Listen, like, or download songs and this Smart Playlist updates automatically."
              />
            }
          />
        )}
      </Modal>

      {/* Your playlists > Section with Coral Liked Songs Tile + User Playlists (Screenshot 3 Bottom) */}
      <section className="sn-oled-section">
        <div className="sn-oled-section__row">
          <button
            type="button"
            className="sn-oled-section__heading-btn"
            onClick={() => navigate('playlists')}
          >
            <span>Your playlists</span>
            <ChevronRight size={20} style={{ color: 'var(--text-secondary)' }} />
          </button>
          <button
            type="button"
            className="sn-oled-clear-link"
            onClick={() => setCreatePlaylistModalOpen(true)}
          >
            + New
          </button>
        </div>

        <div className="sn-oled-rail">
          <button
            type="button"
            className="sn-oled-square-card"
            onClick={() => navigate('liked-songs')}
          >
            <div className="sn-liked-square-tile">
              <Heart size={42} fill="#FFFFFF" strokeWidth={0} />
            </div>
            <span className="sn-oled-square-caption">Liked songs</span>
            <span className="sn-oled-square-sub">{likedCount} songs</span>
          </button>

          {playlists.map((pl) => {
            const plArtworks = pl.artworkPath
              ? [pl.artworkPath]
              : tracks
                  .filter((t) => t.albumTitle === pl.name || t.liked)
                  .map((t) => t.artworkPath);
            return (
              <button
                key={pl.id}
                type="button"
                className="sn-oled-square-card"
                onClick={() => navigate('playlist-detail', { entityId: pl.id })}
              >
                <div className="sn-oled-square-card__art">
                  {pl.artworkPath ? (
                    <Artwork src={pl.artworkPath} alt={pl.name} size={168} fallbackKind="playlist" />
                  ) : (
                    <PlaylistMosaicArtwork artworks={plArtworks} alt={pl.name} size={156} />
                  )}
                </div>
                <span className="sn-oled-square-caption">{pl.name}</span>
                <span className="sn-oled-square-sub">{pl.trackCount} songs</span>
              </button>
            );
          })}

          <button
            type="button"
            className="sn-oled-square-card"
            onClick={() => setCreatePlaylistModalOpen(true)}
          >
            <div className="sn-new-playlist-tile">
              <Plus size={36} />
            </div>
            <span className="sn-oled-square-caption">Create playlist</span>
            <span className="sn-oled-square-sub">Custom or Smart</span>
          </button>
        </div>
      </section>

      {/* Desktop / Expanded Collection Browser */}
      {tracks.length > 0 && (
        <section className="sn-oled-section">
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <Tabs<LibraryTab>
              layoutId="library-tabs"
              value={tab}
              onChange={setTab}
              options={[
                { id: 'tracks', label: `Songs (${filteredTracks.length})` },
                { id: 'playlists', label: `Playlists (${playlists.length})` },
                { id: 'albums', label: `Albums (${albums.length})` },
                { id: 'artists', label: `Artists (${artists.length})` },
              ]}
            />
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <Input
                aria-label="Filter library"
                leadingIcon={<Search size={14} />}
                placeholder="Filter library…"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                style={{ width: 170 }}
              />
              {tab === 'tracks' && (
                <select
                  aria-label="Sort tracks"
                  className="sn-select"
                  value={sortBy}
                  onChange={(e) => handleSort(e.target.value as SortKey)}
                >
                  <option value="title">Title</option>
                  <option value="artist">Artist</option>
                  <option value="album">Album</option>
                  <option value="date_added">Date added</option>
                  <option value="duration">Duration</option>
                </select>
              )}
              <Button
                variant="ghost"
                size="icon"
                aria-label="List view"
                onClick={() => setViewMode('list')}
              >
                <List size={17} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Grid view"
                onClick={() => setViewMode('grid')}
              >
                <Grid size={17} />
              </Button>
            </div>
          </div>

          {tab === 'tracks' && <TrackList tracks={filteredTracks} />}
          {tab === 'albums' && <AlbumsGrid viewMode={viewMode} filterQuery={filterQuery} />}
          {tab === 'artists' && <ArtistsGrid viewMode={viewMode} filterQuery={filterQuery} />}
          {tab === 'playlists' && <PlaylistsSection viewMode={viewMode} filterQuery={filterQuery} showCreateButton={false} />}
        </section>
      )}

      <SpotifyImportModal
        open={spotifyImportOpen}
        onClose={() => setSpotifyImportOpen(false)}
      />
    </div>
  );
});
LibraryPage.displayName = 'LibraryPage';

const AlbumsGrid: React.FC<{ viewMode?: 'list' | 'grid'; filterQuery?: string }> = ({
  viewMode = 'grid',
  filterQuery = '',
}) => {
  const { albums, tracks, toggleSaveAlbum } = useLibraryStore();
  const navigate = useNavigationStore((s) => s.navigate);
  const setQueue = usePlayerStore((s) => s.setQueue);

  const visibleAlbums = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return albums;
    return albums.filter((a) => `${a.title} ${a.artistName}`.toLowerCase().includes(q));
  }, [albums, filterQuery]);

  if (visibleAlbums.length === 0) {
    return (
      <EmptyState
        icon={<Disc3 size={30} />}
        title="No albums found"
        description="Albums are grouped automatically from scanned local music folders."
        action={
          <Button variant="primary" size="sm" onClick={() => navigate('local-files')}>
            Scan music folders
          </Button>
        }
      />
    );
  }

  if (viewMode === 'list') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {visibleAlbums.map((al) => (
          <div
            key={al.id}
            className="sn-lib-row"
            style={{ padding: '8px 12px' }}
          >
            <button
              type="button"
              style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 0, border: 'none', background: 'transparent', textAlign: 'left', padding: 0 }}
              onClick={() => navigate('album-detail', { entityId: al.id })}
            >
              <Artwork src={al.artworkPath} alt={al.title} size={46} sharp fallbackKind="album" />
              <div className="sn-lib-row__meta">
                <span className="sn-lib-row__title">{al.title}</span>
                <span className="sn-lib-row__sub">
                  {al.artistName} {al.releaseYear ? `· ${al.releaseYear}` : ''} · {al.totalTracks} songs
                </span>
              </div>
            </button>
            <Button
              variant={al.saved ? 'ghost' : 'secondary'}
              size="sm"
              onClick={() => void toggleSaveAlbum(al.id)}
            >
              {al.saved ? 'Saved' : 'Save'}
            </Button>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="sn-shelf__grid">
      {visibleAlbums.map((al) => {
        const albumTracks = tracks.filter((t) => t.albumId === al.id || t.albumTitle === al.title);
        return (
          <MediaCard
            key={al.id}
            title={al.title}
            subtitle={`${al.releaseYear ? `${al.releaseYear} · ` : ''}${al.artistName}`}
            artworkSrc={al.artworkPath}
            fallbackKind="album"
            onClick={() => navigate('album-detail', { entityId: al.id })}
            onPlay={
              albumTracks.length > 0
                ? () => setQueue(albumTracks.map(toDomainTrack), 0, true)
                : undefined
            }
          />
        );
      })}
    </div>
  );
};

const ArtistsGrid: React.FC<{ viewMode?: 'list' | 'grid'; filterQuery?: string }> = ({
  viewMode = 'grid',
  filterQuery = '',
}) => {
  const { artists, tracks, toggleFollowArtist } = useLibraryStore();
  const navigate = useNavigationStore((s) => s.navigate);
  const setQueue = usePlayerStore((s) => s.setQueue);

  const visibleArtists = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return artists;
    return artists.filter((a) => a.name.toLowerCase().includes(q));
  }, [artists, filterQuery]);

  if (visibleArtists.length === 0) {
    return (
      <EmptyState
        icon={<User size={30} />}
        title="No artists found"
        description="Artists appear automatically from scanned local tracks."
        action={
          <Button variant="primary" size="sm" onClick={() => navigate('local-files')}>
            Scan music folders
          </Button>
        }
      />
    );
  }

  if (viewMode === 'list') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {visibleArtists.map((ar) => (
          <div key={ar.id} className="sn-lib-row" style={{ padding: '8px 12px' }}>
            <button
              type="button"
              style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 0, border: 'none', background: 'transparent', textAlign: 'left', padding: 0 }}
              onClick={() => navigate('artist-detail', { entityId: ar.id })}
            >
              <Artwork src={ar.artworkPath} alt={ar.name} size={46} circle fallbackKind="artist" />
              <div className="sn-lib-row__meta">
                <span className="sn-lib-row__title">{ar.name}</span>
                <span className="sn-lib-row__sub">
                  {ar.albumCount} albums · {ar.trackCount} songs
                </span>
              </div>
            </button>
            <Button
              variant={ar.followed ? 'ghost' : 'secondary'}
              size="sm"
              onClick={() => void toggleFollowArtist(ar.id)}
            >
              {ar.followed ? 'Following' : 'Follow'}
            </Button>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="sn-shelf__grid">
      {visibleArtists.map((ar) => {
        const artistTracks = tracks.filter((t) => t.artistId === ar.id || t.artistName === ar.name);
        return (
          <MediaCard
            key={ar.id}
            title={ar.name}
            subtitle="Artist"
            artworkSrc={ar.artworkPath}
            circle
            fallbackKind="artist"
            onClick={() => navigate('artist-detail', { entityId: ar.id })}
            onPlay={
              artistTracks.length > 0
                ? () => setQueue(artistTracks.map(toDomainTrack), 0, true)
                : undefined
            }
          />
        );
      })}
    </div>
  );
};

const PlaylistsSection: React.FC<{
  viewMode?: 'list' | 'grid';
  filterQuery?: string;
  showCreateButton?: boolean;
}> = ({ viewMode = 'grid', filterQuery = '', showCreateButton = true }) => {
  const { playlists, deletePlaylist, duplicatePlaylist, refreshPlaylists } = useLibraryStore();
  const navigate = useNavigationStore((s) => s.navigate);
  const setCreatePlaylistModalOpen = useLayoutStore((s) => s.setCreatePlaylistModalOpen);
  const pushToast = useUiStore((s) => s.pushToast);

  const [importOpen, setImportOpen] = useState(false);
  const [importName, setImportName] = useState('Imported M3U Playlist');
  const [m3uText, setM3uText] = useState('');
  const [menu, setMenu] = useState<{ x: number; y: number; items: ContextMenuEntry[] } | null>(null);

  const visiblePlaylists = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return playlists;
    return playlists.filter((p) => `${p.name} ${p.description}`.toLowerCase().includes(q));
  }, [playlists, filterQuery]);

  const openPlaylistMenu = (e: React.MouseEvent, id: string, name: string) => {
    e.preventDefault();
    const org = useLibraryOrgStore.getState();
    const alreadyPinned = org.isPinned(id, 'playlist');
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        { id: 'open', label: 'Open playlist', onSelect: () => navigate('playlist-detail', { entityId: id }) },
        {
          id: 'pin',
          label: alreadyPinned ? 'Unpin from Library' : 'Pin to Library',
          onSelect: () => {
            const pl = playlists.find((p) => p.id === id);
            const res = org.togglePin({
              id,
              kind: 'playlist',
              title: name,
              subtitle: `${pl?.trackCount ?? 0} songs`,
              artworkPath: pl?.artworkPath,
            });
            androidBridge.triggerHaptic(res.ok ? 'confirm' : 'reject');
            pushToast({
              tone: res.ok ? 'success' : 'warning',
              title: res.ok ? (res.pinned ? `Pinned "${name}"` : `Unpinned "${name}"`) : (res.message ?? 'Cannot pin'),
            });
          },
        },
        {
          id: 'dup',
          label: 'Duplicate',
          onSelect: () => {
            void duplicatePlaylist(id);
            pushToast({ tone: 'info', title: `Duplicated "${name}"` });
          },
        },
        {
          id: 'del',
          label: 'Delete',
          danger: true,
          onSelect: () => {
            void deletePlaylist(id);
            pushToast({ tone: 'warning', title: `Deleted "${name}"` });
          },
        },
      ],
    });
  };

  const handleImportM3u = async () => {
    const res = await tauriClient.playlistImportM3u(importName, m3uText);
    if (res.ok) {
      await refreshPlaylists();
      pushToast({
        tone: 'success',
        title: `Imported "${res.data[0].name}"`,
        description: `${res.data[1]} local tracks matched.`,
      });
      setImportOpen(false);
      setM3uText('');
    } else {
      pushToast({ tone: 'error', title: 'M3U Import Failed', description: res.error.message });
    }
  };

  return (
    <>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <Button variant="secondary" size="sm" leftIcon={<Upload size={14} />} onClick={() => setImportOpen(true)}>
          Import M3U
        </Button>
        {showCreateButton && (
          <Button variant="primary" size="sm" leftIcon={<Plus size={14} />} onClick={() => setCreatePlaylistModalOpen(true)}>
            Create Playlist
          </Button>
        )}
      </div>

      {visiblePlaylists.length === 0 ? (
        <EmptyState
          icon={<ListMusic size={30} />}
          title="Create your first playlist"
          description="Organize songs manually, build rule-based Smart Playlists, or import M3U files."
          action={
            <Button variant="primary" size="sm" onClick={() => setCreatePlaylistModalOpen(true)}>
              Create playlist
            </Button>
          }
        />
      ) : viewMode === 'list' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {visiblePlaylists.map((pl) => (
            <button
              key={pl.id}
              type="button"
              className="sn-lib-row"
              style={{ padding: '8px 12px' }}
              onClick={() => navigate('playlist-detail', { entityId: pl.id })}
              onContextMenu={(e) => openPlaylistMenu(e, pl.id, pl.name)}
            >
              <Artwork src={pl.artworkPath} alt={pl.name} size={46} sharp fallbackKind="playlist" />
              <div className="sn-lib-row__meta">
                <span className="sn-lib-row__title">{pl.name}</span>
                <span className="sn-lib-row__sub">
                  {pl.isSmart ? 'Smart Playlist' : 'Playlist'} · {pl.trackCount} songs · {formatDuration(pl.totalDurationMs)}
                </span>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div className="sn-shelf__grid">
          {visiblePlaylists.map((pl) => (
            <MediaCard
              key={pl.id}
              title={pl.name}
              subtitle={pl.description || `${pl.isSmart ? 'Smart Playlist · ' : ''}${pl.trackCount} songs`}
              artworkSrc={pl.artworkPath}
              fallbackKind="playlist"
              onClick={() => navigate('playlist-detail', { entityId: pl.id })}
              onContextMenu={(e) => openPlaylistMenu(e, pl.id, pl.name)}
            />
          ))}
        </div>
      )}

      {menu && (
        <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />
      )}

      <Modal
        open={importOpen}
        title="Import M3U Playlist"
        onClose={() => setImportOpen(false)}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setImportOpen(false)}>Cancel</Button>
            <Button variant="primary" size="sm" onClick={() => void handleImportM3u()}>Import</Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Input label="Playlist Name" value={importName} onChange={(e) => setImportName(e.target.value)} />
          <div className="sn-field">
            <label className="sn-field__label" htmlFor="m3u-paste">Paste M3U Contents</label>
            <textarea
              id="m3u-paste"
              rows={6}
              className="sn-textarea font-mono"
              value={m3uText}
              onChange={(e) => setM3uText(e.target.value)}
              placeholder="#EXTM3U&#10;/home/user/Music/track1.flac"
            />
          </div>
        </div>
      </Modal>
    </>
  );
};

export const LikedSongsPage: React.FC = () => {
  const likedSongs = useLibraryStore((s) => s.likedSongs);
  const currentUser = useLibraryStore((s) => s.currentUser);
  const navigate = useNavigationStore((s) => s.navigate);
  const { setQueue, toggleShuffle, showFailedTrack } = usePlayerStore(
    useShallow((s) => ({ setQueue: s.setQueue, toggleShuffle: s.toggleShuffle, showFailedTrack: s.showFailedTrack }))
  );
  const { isPinned, togglePin } = useLibraryOrgStore();
  const offlineItems = useOfflineCacheStore((s) => s.items);
  const { pushToast, offlineMode } = useUiStore();
  const [filterText, setFilterText] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'title' | 'artist' | 'duration'>('recent');

  const liked = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    let list = [...likedSongs];
    if (offlineMode) {
      const dlIds = new Set(offlineItems.map((i) => i.trackId));
      list = list.filter(
        (t) =>
          dlIds.has(t.id) ||
          t.providerId === 'local' ||
          t.sourceUri.startsWith('file://') ||
          t.sourceUri.startsWith('content://'),
      );
    }
    if (q) {
      list = list.filter((t) =>
        `${t.title} ${t.artistName} ${t.albumTitle}`.toLowerCase().includes(q),
      );
    }
    if (sortBy === 'title') {
      list.sort((a, b) => a.title.localeCompare(b.title));
    } else if (sortBy === 'artist') {
      list.sort((a, b) => a.artistName.localeCompare(b.artistName));
    } else if (sortBy === 'duration') {
      list.sort((a, b) => b.durationMs - a.durationMs);
    }
    return list;
  }, [likedSongs, filterText, sortBy, offlineMode, offlineItems]);

  const likedPinned = isPinned('liked_songs', 'liked_songs');
  const totalMs = useMemo(() => liked.reduce((acc, t) => acc + t.durationMs, 0), [liked]);

  const playLikedTrack = async (track: (typeof liked)[number], index: number) => {
    const isLocalOrCached =
      track.sourceUri.startsWith('file://') ||
      track.sourceUri.startsWith('content://') ||
      track.providerId === 'local';

    if (isLocalOrCached || (!track.id.startsWith('itunes:') && track.providerId !== 'remote_api')) {
      setQueue(liked.map(toDomainTrack), index, true);
      return;
    }

    const { matchAndResolveOfficialTrack, officialTrackToDomain } = await import('@/services/remoteApi');
    const official = {
      id: track.id,
      title: track.title,
      artist: track.artistName,
      album: track.albumTitle,
      durationMs: track.durationMs,
      artworkUrl: track.artworkPath ?? null,
      releaseYear: track.releaseYear ?? null,
      genre: track.genre ?? null,
      previewUrl: null,
    };
    const res = await matchAndResolveOfficialTrack(official);
    if (res.ok && res.stream?.url) {
      const domain = officialTrackToDomain(official, res.stream, res.matchedTrackId, res.fallbackStreams);
      domain.liked = true;
      setQueue([domain], 0, true);
    } else {
      const msg = res.error ?? 'Stream unavailable';
      const failed = officialTrackToDomain(official, { url: '', mimeType: null, bitrateKbps: null, codec: null });
      failed.liked = true;
      showFailedTrack(failed, msg);
      pushToast({ tone: 'error', title: 'Stream unavailable', description: msg });
    }
  };

  return (
    <div className="sn-page-container">
      <EditorialDetailHeader
        variant="liked"
        title="Liked Songs"
        subtitle={currentUser.displayName}
        meta={`${liked.length} songs${totalMs > 0 ? ` · ${formatDuration(totalMs)}` : ''}`}
        heroArtworkNode={
          <div
            style={{
              width: '100%',
              height: '100%',
              backgroundColor: 'var(--accent-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#FFFFFF',
            }}
          >
            <Heart size={72} fill="currentColor" strokeWidth={0} />
          </div>
        }
        playDisabled={liked.length === 0}
        onBack={() => navigate('library')}
        onPlay={() => {
          const first = liked[0];
          if (first) void playLikedTrack(first, 0);
        }}
        onShuffle={() => {
          toggleShuffle();
          const first = liked[0];
          if (first) void playLikedTrack(first, 0);
        }}
      />

      <div className="sn-action-bar">
        <Button
          variant={likedPinned ? 'primary' : 'secondary'}
          size="sm"
          leftIcon={<Pin size={14} fill={likedPinned ? 'currentColor' : 'none'} />}
          onClick={() => {
            const res = togglePin({
              id: 'liked_songs',
              kind: 'liked_songs',
              title: 'Liked Songs',
              subtitle: `${liked.length} songs`,
              artworkPath: null,
            });
            androidBridge.triggerHaptic(res.ok ? 'confirm' : 'reject');
            pushToast({
              tone: res.ok ? 'success' : 'warning',
              iconKind: 'pin',
              title: res.ok
                ? res.pinned
                  ? 'Pinned "Liked Songs"'
                  : 'Unpinned "Liked Songs"'
                : (res.message ?? 'Cannot pin'),
            });
          }}
        >
          {likedPinned ? 'Pinned' : 'Pin to Library'}
        </Button>
        {liked.length > 0 && (
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<Download size={14} />}
            onClick={() => {
              void (async () => {
                const offline = useOfflineCacheStore.getState();
                const uncached = liked.filter((t) => !offline.isDownloaded(t.id));
                if (uncached.length === 0) {
                  pushToast({ tone: 'info', title: 'All liked songs already saved offline' });
                  return;
                }
                let queued = 0;
                for (const t of uncached) {
                  const res = await offline.downloadTrack(toDomainTrack(t));
                  if (res.ok) queued++;
                }
                pushToast({
                  tone: queued > 0 ? 'success' : 'warning',
                  title: queued > 0 ? `Downloading ${queued} liked track${queued === 1 ? '' : 's'}` : 'Could not queue downloads',
                });
              })();
            }}
          >
            Download All
          </Button>
        )}
      </div>

      {likedSongs.length > 0 && (
        <div className="sn-inline-filter-bar" data-liked-filter-bar="true">
          <div className="sn-inline-filter-bar__input-wrap">
            <Search size={15} className="sn-inline-filter-bar__icon" />
            <input
              type="search"
              className="sn-inline-filter-bar__input"
              aria-label="Filter liked songs"
              placeholder="Filter liked songs…"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
            />
          </div>
          <select
            aria-label="Sort liked songs"
            className="sn-inline-filter-bar__select"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'recent' | 'title' | 'artist' | 'duration')}
          >
            <option value="recent">Recently Added</option>
            <option value="title">Title</option>
            <option value="artist">Artist</option>
            <option value="duration">Duration</option>
          </select>
        </div>
      )}

      <TrackList
        tracks={liked}
        onPlayTrack={(track, idx) => void playLikedTrack(track, idx)}
        emptyFallback={
          <EmptyState
            icon={<Heart size={30} />}
            title="Songs you like will appear here"
            description="Tap the heart icon on any song or during playback to save it here."
            action={
              <Button variant="secondary" size="sm" onClick={() => navigate('search')}>
                Find music
              </Button>
            }
          />
        }
      />
    </div>
  );
};

export const RecentlyPlayedPage: React.FC = () => {
  const recentlyPlayed = useLibraryStore((s) => s.recentlyPlayed);
  return (
    <div className="sn-page-container">
      <h1 style={{ fontSize: 28, fontWeight: 700 }}>Recently played</h1>
      <TrackList
        tracks={recentlyPlayed}
        emptyFallback={
          <EmptyState
            icon={<Clock size={30} />}
            title="Nothing played recently"
            description="Tracks you play are recorded chronologically in your local database."
          />
        }
      />
    </div>
  );
};

export const AlbumsPage: React.FC = () => (
  <div className="sn-page-container">
    <h1 style={{ fontSize: 28, fontWeight: 700 }}>Albums</h1>
    <AlbumsGrid />
  </div>
);

export const ArtistsPage: React.FC = () => (
  <div className="sn-page-container">
    <h1 style={{ fontSize: 28, fontWeight: 700 }}>Artists</h1>
    <ArtistsGrid />
  </div>
);

export const PlaylistsPage: React.FC = () => (
  <div className="sn-page-container">
    <h1 style={{ fontSize: 28, fontWeight: 700 }}>Playlists</h1>
    <PlaylistsSection />
  </div>
);
