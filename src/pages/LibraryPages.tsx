import React, { useMemo, useState } from 'react';
import {
  Clock,
  Copy,
  Disc3,
  FolderOpen,
  Grid,
  Heart,
  Library,
  List,
  ListMusic,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  User,
} from 'lucide-react';
import { TrackList } from '@/components/media/TrackList';
import { Badge, Button, Card, EmptyState, Input, Modal, Tabs } from '@/components/ui';
import { tauriClient } from '@/services/tauriClient';
import { useLayoutStore } from '@/stores/layoutStore';
import { useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { useUiStore } from '@/stores/uiStore';
import { formatDuration } from '@/utils/format';

type LibraryTab = 'tracks' | 'albums' | 'artists' | 'playlists';
type SortKey = 'title' | 'artist' | 'album' | 'date_added' | 'duration';

export const LibraryPage: React.FC = () => {
  const [tab, setTab] = useState<LibraryTab>('tracks');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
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
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800 }}>Your Library</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: 13.5 }}>
            {tracks.length} songs · {albums.length} albums · {artists.length} artists · {playlists.length} playlists
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <Input
            aria-label="Filter library"
            placeholder="Filter in library..."
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            style={{ height: 34, width: 190 }}
          />
          <Button variant={viewMode === 'list' ? 'secondary' : 'ghost'} size="icon" aria-label="List view" onClick={() => setViewMode('list')}>
            <List size={16} />
          </Button>
          <Button variant={viewMode === 'grid' ? 'secondary' : 'ghost'} size="icon" aria-label="Grid view" onClick={() => setViewMode('grid')}>
            <Grid size={16} />
          </Button>
          <Button variant="primary" size="sm" leftIcon={<Plus size={14} />} onClick={() => setCreatePlaylistModalOpen(true)}>
            New Playlist
          </Button>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <Tabs<LibraryTab>
          layoutId="library-tabs"
          value={tab}
          onChange={setTab}
          options={[
            { id: 'tracks', label: `Songs (${filteredTracks.length})` },
            { id: 'albums', label: `Albums (${albums.length})` },
            { id: 'artists', label: `Artists (${artists.length})` },
            { id: 'playlists', label: `Playlists (${playlists.length})` },
          ]}
        />

        {tab === 'tracks' && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {(['title', 'artist', 'album', 'date_added', 'duration'] as SortKey[]).map((key) => (
              <Button key={key} variant={sortBy === key ? 'secondary' : 'ghost'} size="sm" onClick={() => handleSort(key)}>
                {key.replace('_', ' ')}
              </Button>
            ))}
          </div>
        )}
      </div>

      {tab === 'tracks' && (
        <TrackList
          tracks={filteredTracks}
          emptyFallback={
            <EmptyState
              icon={<Library size={22} />}
              title="No Songs in Your Library"
              description="Add a local music directory to index FLAC, MP3, WAV, OGG, and M4A tracks with embedded cover art."
              action={
                <Button variant="primary" size="sm" leftIcon={<FolderOpen size={14} />} onClick={() => navigate('local-files')}>
                  Configure Local Folders
                </Button>
              }
            />
          }
        />
      )}

      {tab === 'albums' && <AlbumsGrid viewMode={viewMode} />}
      {tab === 'artists' && <ArtistsGrid viewMode={viewMode} />}
      {tab === 'playlists' && <PlaylistsSection />}
    </div>
  );
};

const AlbumsGrid: React.FC<{ viewMode?: 'list' | 'grid' }> = ({ viewMode = 'grid' }) => {
  const { albums, toggleSaveAlbum } = useLibraryStore();
  const navigate = useNavigationStore((s) => s.navigate);

  if (albums.length === 0) {
    return (
      <EmptyState
        icon={<Disc3 size={22} />}
        title="No Albums Indexed"
        description="Albums are grouped automatically from scanned local audio tags and saved releases."
        action={
          <Button variant="primary" size="sm" onClick={() => navigate('local-files')}>
            Scan Music Folders
          </Button>
        }
      />
    );
  }

  return (
    <div className={viewMode === 'grid' ? 'sn-card-grid' : undefined} style={viewMode === 'list' ? { display: 'flex', flexDirection: 'column', gap: 8 } : undefined}>
      {albums.map((al) => (
        <Card
          key={al.id}
          interactive
          style={{ cursor: 'pointer', display: 'flex', flexDirection: viewMode === 'grid' ? 'column' : 'row', justifyContent: 'space-between', gap: 10, padding: 14 }}
          onClick={() => navigate('album-detail', { entityId: al.id })}
        >
          <div>
            <div style={{ fontWeight: 700, fontSize: 14.5 }}>{al.title}</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
              {al.artistName} {al.releaseYear ? `· ${al.releaseYear}` : ''}
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)', marginTop: 4 }}>
              {al.totalTracks} tracks · {formatDuration(al.totalDurationMs)}
            </div>
          </div>
          <Button
            variant={al.saved ? 'primary' : 'secondary'}
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              void toggleSaveAlbum(al.id);
            }}
          >
            {al.saved ? 'Saved' : 'Save'}
          </Button>
        </Card>
      ))}
    </div>
  );
};

const ArtistsGrid: React.FC<{ viewMode?: 'list' | 'grid' }> = ({ viewMode = 'grid' }) => {
  const { artists, toggleFollowArtist } = useLibraryStore();
  const navigate = useNavigationStore((s) => s.navigate);

  if (artists.length === 0) {
    return (
      <EmptyState
        icon={<User size={22} />}
        title="No Artists Indexed"
        description="Artist discographies populate automatically from scanned local music and connected providers."
        action={
          <Button variant="primary" size="sm" onClick={() => navigate('local-files')}>
            Scan Music Folders
          </Button>
        }
      />
    );
  }

  return (
    <div className={viewMode === 'grid' ? 'sn-card-grid' : undefined} style={viewMode === 'list' ? { display: 'flex', flexDirection: 'column', gap: 8 } : undefined}>
      {artists.map((ar) => (
        <Card
          key={ar.id}
          interactive
          style={{ cursor: 'pointer', display: 'flex', flexDirection: viewMode === 'grid' ? 'column' : 'row', justifyContent: 'space-between', gap: 10, padding: 14 }}
          onClick={() => navigate('artist-detail', { entityId: ar.id })}
        >
          <div>
            <div style={{ fontWeight: 700, fontSize: 14.5 }}>{ar.name}</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              {ar.albumCount} albums · {ar.trackCount} tracks
            </div>
          </div>
          <Button
            variant={ar.followed ? 'primary' : 'secondary'}
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              void toggleFollowArtist(ar.id);
            }}
          >
            {ar.followed ? 'Following' : 'Follow'}
          </Button>
        </Card>
      ))}
    </div>
  );
};

const PlaylistsSection: React.FC = () => {
  const { playlists, deletePlaylist, duplicatePlaylist, refreshPlaylists } = useLibraryStore();
  const navigate = useNavigationStore((s) => s.navigate);
  const setCreatePlaylistModalOpen = useLayoutStore((s) => s.setCreatePlaylistModalOpen);
  const pushToast = useUiStore((s) => s.pushToast);

  const [importOpen, setImportOpen] = useState(false);
  const [importName, setImportName] = useState('Imported M3U Playlist');
  const [m3uText, setM3uText] = useState('');

  const handleImportM3u = async () => {
    const res = await tauriClient.playlistImportM3u(importName, m3uText);
    if (res.ok) {
      await refreshPlaylists();
      pushToast({ tone: 'success', title: `Imported "${res.data[0].name}"`, description: `${res.data[1]} local tracks matched.` });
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
        <Button variant="primary" size="sm" leftIcon={<Plus size={14} />} onClick={() => setCreatePlaylistModalOpen(true)}>
          Create Playlist
        </Button>
      </div>

      {playlists.length === 0 ? (
        <EmptyState
          icon={<ListMusic size={22} />}
          title="No Playlists Created Yet"
          description="Create a standard playlist, a dynamic rule-based Smart Playlist, or import an existing M3U playlist."
          action={
            <Button variant="primary" size="sm" onClick={() => setCreatePlaylistModalOpen(true)}>
              Create Your First Playlist
            </Button>
          }
        />
      ) : (
        <div className="sn-card-grid">
          {playlists.map((pl) => (
            <Card
              key={pl.id}
              interactive
              style={{ cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 10, padding: 16 }}
              onClick={() => navigate('playlist-detail', { entityId: pl.id })}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{pl.name}</div>
                {pl.isSmart && (
                  <Badge tone="accent">
                    <Sparkles size={11} /> Smart
                  </Badge>
                )}
              </div>
              {pl.description && (
                <p style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{pl.description}</p>
              )}
              <div style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>
                {pl.trackCount} tracks · {formatDuration(pl.totalDurationMs)}
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: 'auto' }}>
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<Copy size={13} />}
                  onClick={(e) => {
                    e.stopPropagation();
                    void duplicatePlaylist(pl.id);
                    pushToast({ tone: 'info', title: `Duplicated "${pl.name}"` });
                  }}
                >
                  Duplicate
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<Trash2 size={13} />}
                  onClick={(e) => {
                    e.stopPropagation();
                    void deletePlaylist(pl.id);
                    pushToast({ tone: 'warning', title: `Deleted "${pl.name}"` });
                  }}
                >
                  Delete
                </Button>
              </div>
            </Card>
          ))}
        </div>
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
              value={m3uText}
              onChange={(e) => setM3uText(e.target.value)}
              placeholder="#EXTM3U&#10;/home/user/Music/track1.flac"
              style={{
                width: '100%',
                padding: 10,
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-surface-elevated)',
                border: '1px solid var(--border-default)',
                fontFamily: 'var(--font-mono)',
                fontSize: 12,
              }}
            />
          </div>
        </div>
      </Modal>
    </>
  );
};

export const LikedSongsPage: React.FC = () => {
  const tracks = useLibraryStore((s) => s.tracks);
  const navigate = useNavigationStore((s) => s.navigate);
  const liked = useMemo(() => tracks.filter((t) => t.liked), [tracks]);

  return (
    <div className="sn-page-container">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h1 style={{ fontSize: 26, fontWeight: 800 }}>Liked Songs</h1>
        <Badge tone="accent">{liked.length} songs</Badge>
      </div>
      <TrackList
        tracks={liked}
        emptyFallback={
          <EmptyState
            icon={<Heart size={22} />}
            title="No Liked Songs Yet"
            description="Click the heart icon on any track or press Ctrl+L during playback. Likes persist in SQLite."
            action={
              <Button variant="secondary" size="sm" onClick={() => navigate('local-files')}>
                Browse Local Music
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
      <h1 style={{ fontSize: 26, fontWeight: 800 }}>Recently Played</h1>
      <TrackList
        tracks={recentlyPlayed}
        emptyFallback={
          <EmptyState
            icon={<Clock size={22} />}
            title="No Recent Playback"
            description="Tracks you play are recorded chronologically in SQLite (unless Private Listening is enabled)."
          />
        }
      />
    </div>
  );
};

export const AlbumsPage: React.FC = () => (
  <div className="sn-page-container">
    <h1 style={{ fontSize: 26, fontWeight: 800 }}>Albums</h1>
    <AlbumsGrid />
  </div>
);

export const ArtistsPage: React.FC = () => (
  <div className="sn-page-container">
    <h1 style={{ fontSize: 26, fontWeight: 800 }}>Artists</h1>
    <ArtistsGrid />
  </div>
);

export const PlaylistsPage: React.FC = () => (
  <div className="sn-page-container">
    <div>
      <h1 style={{ fontSize: 26, fontWeight: 800 }}>Playlists</h1>
      <p style={{ color: 'var(--text-secondary)', fontSize: 13.5 }}>
        Standard playlists, rule-based smart playlists, duplicate, and M3U import/export.
      </p>
    </div>
    <PlaylistsSection />
  </div>
);
