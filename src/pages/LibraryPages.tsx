import React, { useMemo, useState } from 'react';
import {
  Clock,
  Disc3,
  FolderOpen,
  Grid,
  Heart,
  Library,
  List,
  ListMusic,
  Plus,
  Search,
  Shuffle,
  Upload,
  User,
} from 'lucide-react';
import {
  Artwork,
  EntityHeader,
  MediaCard,
  PlayFab,
} from '@/components/media/MediaPrimitives';
import { TrackList } from '@/components/media/TrackList';
import { Button, EmptyState, Input, Modal, Tabs } from '@/components/ui';
import { ContextMenu } from '@/components/ui/ContextMenu';
import { tauriClient } from '@/services/tauriClient';
import { useLayoutStore } from '@/stores/layoutStore';
import { toDomainTrack, useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore, type ContextMenuEntry } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import { formatDuration } from '@/utils/format';

type LibraryTab = 'tracks' | 'albums' | 'artists' | 'playlists';
type SortKey = 'title' | 'artist' | 'album' | 'date_added' | 'duration';

export const LibraryPage: React.FC = () => {
  const [tab, setTab] = useState<LibraryTab>('tracks');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('grid');
  const [sortBy, setSortBy] = useState<SortKey>('title');
  const [filterQuery, setFilterQuery] = useState('');

  const { tracks, albums, artists, playlists, refreshTracks } = useLibraryStore();
  const navigate = useNavigationStore((s) => s.navigate);
  const setCreatePlaylistModalOpen = useLayoutStore((s) => s.setCreatePlaylistModalOpen);

  const filteredTracks = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return tracks;
    return tracks.filter((t) =>
      `${t.title} ${t.artistName} ${t.albumTitle} ${t.genre ?? ''}`.toLowerCase().includes(q)
    );
  }, [tracks, filterQuery]);

  const handleSort = (next: SortKey) => {
    setSortBy(next);
    void refreshTracks(next);
  };

  return (
    <div className="sn-page-container">
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <h1 style={{ fontSize: 28, fontWeight: 700 }}>Your Library</h1>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <Input
            aria-label="Filter library"
            leadingIcon={<Search size={14} />}
            placeholder="Search in library"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            style={{ width: 180 }}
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
            style={{ color: viewMode === 'list' ? 'var(--text-primary)' : undefined }}
          >
            <List size={17} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Grid view"
            onClick={() => setViewMode('grid')}
            style={{ color: viewMode === 'grid' ? 'var(--text-primary)' : undefined }}
          >
            <Grid size={17} />
          </Button>
          <Button variant="primary" size="sm" leftIcon={<Plus size={15} />} onClick={() => setCreatePlaylistModalOpen(true)}>
            New Playlist
          </Button>
        </div>
      </div>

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

      {tab === 'tracks' && (
        <TrackList
          tracks={filteredTracks}
          emptyFallback={
            <EmptyState
              icon={<Library size={30} />}
              title="No songs in your library"
              description="Add a local music folder to index FLAC, MP3, WAV, OGG, and M4A tracks."
              action={
                <Button variant="primary" size="sm" leftIcon={<FolderOpen size={14} />} onClick={() => navigate('local-files')}>
                  Add local folder
                </Button>
              }
            />
          }
        />
      )}

      {tab === 'albums' && <AlbumsGrid viewMode={viewMode} filterQuery={filterQuery} />}
      {tab === 'artists' && <ArtistsGrid viewMode={viewMode} filterQuery={filterQuery} />}
      {tab === 'playlists' && <PlaylistsSection viewMode={viewMode} filterQuery={filterQuery} showCreateButton={false} />}
    </div>
  );
};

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
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        { id: 'open', label: 'Open playlist', onSelect: () => navigate('playlist-detail', { entityId: id }) },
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
  const tracks = useLibraryStore((s) => s.tracks);
  const currentUser = useLibraryStore((s) => s.currentUser);
  const navigate = useNavigationStore((s) => s.navigate);
  const { setQueue, toggleShuffle } = usePlayerStore();
  const liked = useMemo(() => tracks.filter((t) => t.liked), [tracks]);
  const totalMs = useMemo(() => liked.reduce((acc, t) => acc + t.durationMs, 0), [liked]);

  return (
    <div className="sn-page-container">
      <EntityHeader
        typeLabel="Playlist"
        title="Liked Songs"
        artworkBg="var(--accent-coral)"
        fallbackIcon={<Heart size={64} fill="currentColor" />}
        meta={
          <>
            <strong>{currentUser.displayName}</strong>
            <span>·</span>
            <span>{liked.length} songs</span>
            {totalMs > 0 && (
              <>
                <span>·</span>
                <span>{formatDuration(totalMs)}</span>
              </>
            )}
          </>
        }
      />

      {liked.length > 0 && (
        <div className="sn-action-bar">
          <PlayFab
            size="lg"
            aria-label="Play Liked Songs"
            onClick={() => setQueue(liked.map(toDomainTrack), 0, true)}
          />
          <Button
            variant="ghost"
            size="icon"
            aria-label="Shuffle Liked Songs"
            onClick={() => {
              toggleShuffle();
              setQueue(liked.map(toDomainTrack), 0, true);
            }}
            style={{ width: 40, height: 40 }}
          >
            <Shuffle size={22} />
          </Button>
        </div>
      )}

      <TrackList
        tracks={liked}
        emptyFallback={
          <EmptyState
            icon={<Heart size={30} />}
            title="Songs you like will appear here"
            description="Save songs by clicking the heart icon or pressing Ctrl+L during playback."
            action={
              <Button variant="secondary" size="sm" onClick={() => navigate('local-files')}>
                Find local music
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
