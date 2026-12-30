import React, { useEffect, useMemo, useState } from 'react';
import {
  Copy,
  Disc3,
  Download,
  Edit3,
  Heart,
  ListMusic,
  Music2,
  Pin,
  Plus,
  Save,
  Search,
  Share2,
  Shuffle,
  Trash2,
  User,
} from 'lucide-react';
import {
  EntityHeader,
  MediaCard,
  PlayFab,
  ShelfSection,
} from '@/components/media/MediaPrimitives';
import { TrackList } from '@/components/media/TrackList';
import { Button, EmptyState, Input, MarqueeText, Modal, Switch } from '@/components/ui';
import { tauriClient } from '@/services/tauriClient';
import { useLibraryOrgStore } from '@/stores/libraryOrgStore';
import { toDomainTrack, useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { useOfflineCacheStore } from '@/stores/offlineCacheStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import type { SmartRuleIpc, TrackRecordIpc } from '@/types/ipc';
import { resolveArtworkSrc } from '@/utils/artwork';
import {
  type AmbientPalette,
  DEFAULT_SONORA_PALETTE,
  extractArtworkPalette,
} from '@/utils/colorExtract';
import { formatDuration } from '@/utils/format';
import { useMotionSafe } from '@/utils/motion';

const ParallaxDetailHero: React.FC<{
  typeLabel: string;
  title: string;
  artworkSrc?: string | null;
  fallbackIcon: React.ReactNode;
  meta: React.ReactNode;
}> = ({ typeLabel, title, artworkSrc, fallbackIcon, meta }) => {
  const motionSafe = useMotionSafe();
  const [palette, setPalette] = useState<AmbientPalette>(DEFAULT_SONORA_PALETTE);
  const [scrollY, setScrollY] = useState(0);
  const resolved = resolveArtworkSrc(artworkSrc, 'full');

  useEffect(() => {
    let active = true;
    void extractArtworkPalette(artworkSrc, title).then((p) => {
      if (active) setPalette(p);
    });
    return () => {
      active = false;
    };
  }, [artworkSrc, title]);

  useEffect(() => {
    const scroller = document.querySelector('.sn-mobile-scroll');
    if (!scroller) return;
    const onScroll = () => setScrollY(scroller.scrollTop);
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, []);

  const stickyOpacity = Math.max(0, Math.min(1, (scrollY - 120) / 80));
  const parallaxY = motionSafe ? Math.max(-24, -scrollY * 0.2) : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {stickyOpacity > 0.08 && (
        <div
          className="sn-parallax-sticky-bar"
          style={{ opacity: stickyOpacity, borderRadius: 12 }}
        >
          <MarqueeText
            text={title}
            style={{ fontSize: 15, fontWeight: 700, color: '#FFFFFF', letterSpacing: '-0.02em' }}
          />
          <span style={{ fontSize: 12, color: palette.vibrantHex, fontWeight: 600 }}>
            {typeLabel}
          </span>
        </div>
      )}
      <div
        className="sn-parallax-hero"
        style={{
          backgroundColor: '#09090B',
          backgroundImage: `linear-gradient(180deg, ${palette.darkVibrantHex} 0%, #09090B 95%)`,
          border: '1px solid rgba(255,255,255,0.1)',
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.14)',
        }}
      >
        <div
          className="sn-parallax-hero__art"
          style={{ transform: `translate3d(0, ${parallaxY}px, 0)` }}
        >
          {resolved ? (
            <img src={resolved} alt={title} />
          ) : (
            <div
              style={{
                width: '100%',
                height: '100%',
                backgroundColor: '#141418',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'rgba(255,255,255,0.34)',
              }}
            >
              {fallbackIcon}
            </div>
          )}
        </div>
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            backgroundImage:
              'linear-gradient(180deg, rgba(9,9,11,0.08) 0%, rgba(9,9,11,0.36) 56%, #09090B 98%)',
            pointerEvents: 'none',
          }}
        />
        <div
          className="sn-parallax-hero__content"
          style={{ position: 'absolute', left: 0, right: 0, bottom: 0, display: 'flex', flexDirection: 'column', gap: 4 }}
        >
          <span
            style={{
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              color: palette.vibrantHex,
            }}
          >
            {typeLabel}
          </span>
          <MarqueeText
            as="h1"
            text={title}
            style={{ fontSize: 28, fontWeight: 800, letterSpacing: '-0.03em', color: '#FFFFFF', lineHeight: 1.1 }}
          />
          <div
            className="sn-tabular"
            style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, fontSize: 13, color: 'rgba(255,255,255,0.68)' }}
          >
            {meta}
          </div>
        </div>
      </div>
    </div>
  );
};

export const PlaylistDetailPage: React.FC = () => {
  const entityId = useNavigationStore((s) => s.current.entityId);
  const navigate = useNavigationStore((s) => s.navigate);
  const { playlists, currentUser, refreshPlaylists, duplicatePlaylist, deletePlaylist } = useLibraryStore();
  const { isPinned, togglePin, folders, movePlaylistToFolder } = useLibraryOrgStore();
  const { downloadPlaylist } = useOfflineCacheStore();
  const { setQueue, toggleShuffle } = usePlayerStore();
  const pushToast = useUiStore((s) => s.pushToast);

  const playlist = playlists.find((p) => p.id === entityId) ?? null;
  const [tracks, setTracks] = useState<TrackRecordIpc[]>([]);
  const [rules, setRules] = useState<SmartRuleIpc[]>([]);
  const [filterText, setFilterText] = useState('');
  const [sortBy, setSortBy] = useState<'order' | 'recent' | 'title' | 'artist' | 'duration'>('order');
  const [editOpen, setEditOpen] = useState(false);

  const visibleTracks = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    let list = [...tracks];
    if (q) {
      list = list.filter((t) =>
        `${t.title} ${t.artistName} ${t.albumTitle}`.toLowerCase().includes(q),
      );
    }
    if (sortBy === 'recent') {
      list.sort((a, b) => String(b.dateAdded || '').localeCompare(String(a.dateAdded || '')));
    } else if (sortBy === 'title') {
      list.sort((a, b) => a.title.localeCompare(b.title));
    } else if (sortBy === 'artist') {
      list.sort((a, b) => a.artistName.localeCompare(b.artistName));
    } else if (sortBy === 'duration') {
      list.sort((a, b) => b.durationMs - a.durationMs);
    }
    return list;
  }, [tracks, filterText, sortBy]);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editPublic, setEditPublic] = useState(false);

  useEffect(() => {
    if (!playlist) return;
    setEditName(playlist.name);
    setEditDesc(playlist.description);
    setEditPublic(playlist.isPublic);
    if (tauriClient.isDesktop()) {
      void tauriClient.playlistGetTracks(playlist.id).then((r) => {
        if (r.ok) setTracks(r.data);
      });
      if (playlist.isSmart) {
        void tauriClient.playlistGetSmartRules(playlist.id).then((r) => {
          if (r.ok) setRules(r.data);
        });
      }
    }
  }, [playlist]);

  if (!playlist) {
    return (
      <div className="sn-page-container">
        <EmptyState
          icon={<ListMusic size={30} />}
          title="Playlist not found"
          description="Select an existing playlist or create a new one."
          action={<Button variant="secondary" size="sm" onClick={() => navigate('playlists')}>Back to Playlists</Button>}
        />
      </div>
    );
  }

  const totalDuration = tracks.reduce((a, t) => a + t.durationMs, 0);
  const pinnedHere = isPinned(playlist.id, 'playlist');
  const assignedFolder = folders.find((f) => f.playlistIds.includes(playlist.id))?.id ?? '';

  const handleSaveMeta = async () => {
    const res = await tauriClient.playlistUpdate({
      playlistId: playlist.id,
      name: editName,
      description: editDesc,
      isPublic: editPublic,
      isCollaborative: playlist.isCollaborative,
    });
    if (res.ok) {
      await refreshPlaylists();
      setEditOpen(false);
      pushToast({ tone: 'success', title: 'Playlist updated' });
    }
  };

  const handleExportM3u = async () => {
    const res = await tauriClient.playlistExportM3u(playlist.id);
    if (res.ok) {
      await navigator.clipboard?.writeText(res.data);
      pushToast({ tone: 'success', title: 'Exported M3U copied to clipboard', description: `${tracks.length} tracks` });
    }
  };

  const handleSaveSmartRules = async (nextRules: SmartRuleIpc[]) => {
    setRules(nextRules);
    const res = await tauriClient.playlistSetSmartRules(playlist.id, true, nextRules);
    if (res.ok) {
      const tRes = await tauriClient.playlistGetTracks(playlist.id);
      if (tRes.ok) setTracks(tRes.data);
      pushToast({ tone: 'success', title: 'Smart playlist rules updated' });
    }
  };

  return (
    <div className="sn-page-container">
      <EntityHeader
        typeLabel={playlist.isSmart ? 'Smart Playlist' : playlist.isPublic ? 'Public Playlist' : 'Playlist'}
        title={playlist.name}
        description={playlist.description || undefined}
        artworkSrc={playlist.artworkPath ?? tracks[0]?.artworkPath}
        fallbackKind="playlist"
        meta={
          <>
            <strong>{currentUser.displayName}</strong>
            <span>·</span>
            <span>{tracks.length} songs</span>
            {totalDuration > 0 && (
              <>
                <span>·</span>
                <span>{formatDuration(totalDuration)}</span>
              </>
            )}
          </>
        }
      />

      <div className="sn-action-bar" style={{ flexWrap: 'wrap' }}>
        <PlayFab
          size="lg"
          aria-label={`Play ${playlist.name}`}
          disabled={tracks.length === 0}
          onClick={() => setQueue(tracks.map(toDomainTrack), 0, true)}
        />
        <Button
          variant="ghost"
          size="icon"
          aria-label="Shuffle playlist"
          disabled={tracks.length === 0}
          style={{ width: 40, height: 40 }}
          onClick={() => {
            toggleShuffle();
            setQueue(tracks.map(toDomainTrack), 0, true);
          }}
        >
          <Shuffle size={20} />
        </Button>
        <Button
          variant={pinnedHere ? 'primary' : 'secondary'}
          size="sm"
          leftIcon={<Pin size={14} />}
          onClick={() => {
            const res = togglePin({
              id: playlist.id,
              kind: 'playlist',
              title: playlist.name,
              subtitle: `${tracks.length} songs`,
              artworkPath: playlist.artworkPath ?? tracks[0]?.artworkPath,
            });
            pushToast({
              tone: res.ok ? 'success' : 'warning',
              title: res.ok ? (res.pinned ? 'Pinned to Library' : 'Unpinned') : (res.message ?? 'Cannot pin'),
            });
          }}
        >
          {pinnedHere ? 'Pinned' : 'Pin'}
        </Button>
        {tracks.length > 0 && (
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<Download size={14} />}
            onClick={() => {
              void downloadPlaylist(tracks.map(toDomainTrack)).then((res) => {
                pushToast({ tone: 'info', title: `Queued ${res.count} tracks for offline cache` });
              });
            }}
          >
            Download Playlist
          </Button>
        )}
        {folders.length > 0 && (
          <select
            aria-label="Move playlist to folder"
            className="sn-select"
            value={assignedFolder}
            onChange={(e) => {
              movePlaylistToFolder(playlist.id, e.target.value || null);
              pushToast({ tone: 'success', title: 'Updated folder assignment' });
            }}
          >
            <option value="">No folder</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>{f.name}</option>
            ))}
          </select>
        )}
        <Button variant="secondary" size="sm" leftIcon={<Edit3 size={14} />} onClick={() => setEditOpen(true)}>
          Edit details
        </Button>
        <Button variant="ghost" size="sm" leftIcon={<Download size={14} />} onClick={() => void handleExportM3u()}>
          Export M3U
        </Button>
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<Copy size={14} />}
          onClick={() => {
            void duplicatePlaylist(playlist.id);
            pushToast({ tone: 'info', title: `Duplicated "${playlist.name}"` });
          }}
        >
          Duplicate
        </Button>
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<Trash2 size={14} />}
          onClick={() => {
            void deletePlaylist(playlist.id);
            navigate('playlists');
            pushToast({ tone: 'warning', title: `Deleted "${playlist.name}"` });
          }}
        >
          Delete
        </Button>
      </div>

      {playlist.isSmart && (
        <section className="sn-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 style={{ fontSize: 15, fontWeight: 700 }}>Smart Playlist Rules</h2>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Plus size={13} />}
              onClick={() =>
                void handleSaveSmartRules([
                  ...rules,
                  { id: `r-${Date.now()}`, field: 'genre', operator: 'contains', value: '' },
                ])
              }
            >
              Add rule
            </Button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {rules.map((rule, idx) => (
              <div key={rule.id} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1.5fr 36px', gap: 8 }}>
                <select
                  className="sn-select"
                  value={rule.field}
                  onChange={(e) => {
                    const next = rules.map((r, i) => (i === idx ? { ...r, field: e.target.value } : r));
                    void handleSaveSmartRules(next);
                  }}
                >
                  <option value="genre">Genre</option>
                  <option value="artist">Artist</option>
                  <option value="album">Album</option>
                  <option value="release_year">Release Year</option>
                  <option value="play_count">Play Count</option>
                  <option value="rating">Rating</option>
                  <option value="duration_ms">Duration (ms)</option>
                  <option value="liked">Liked</option>
                </select>
                <select
                  className="sn-select"
                  value={rule.operator}
                  onChange={(e) => {
                    const next = rules.map((r, i) => (i === idx ? { ...r, operator: e.target.value } : r));
                    void handleSaveSmartRules(next);
                  }}
                >
                  <option value="contains">contains</option>
                  <option value="eq">equals</option>
                  <option value="neq">not equals</option>
                  <option value="gte">&gt;=</option>
                  <option value="lte">&lt;=</option>
                </select>
                <Input
                  value={rule.value}
                  placeholder="Value (e.g. Jazz, true, 5)"
                  onChange={(e) => {
                    const next = rules.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r));
                    setRules(next);
                  }}
                  onBlur={() => void handleSaveSmartRules(rules)}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Remove rule"
                  onClick={() => void handleSaveSmartRules(rules.filter((_, i) => i !== idx))}
                >
                  <Trash2 size={14} />
                </Button>
              </div>
            ))}
          </div>
        </section>
      )}

      {tracks.length > 0 && (
        <div className="sn-inline-filter-bar" data-playlist-filter-bar="true">
          <div className="sn-inline-filter-bar__input-wrap">
            <Search size={15} className="sn-inline-filter-bar__icon" />
            <input
              type="search"
              className="sn-inline-filter-bar__input"
              aria-label="Filter playlist tracks"
              placeholder="Filter playlist…"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
            />
          </div>
          <select
            aria-label="Sort playlist tracks"
            className="sn-inline-filter-bar__select"
            value={sortBy}
            onChange={(e) =>
              setSortBy(e.target.value as 'order' | 'recent' | 'title' | 'artist' | 'duration')
            }
          >
            <option value="order">Playlist Order</option>
            <option value="recent">Recently Added</option>
            <option value="title">Title</option>
            <option value="artist">Artist</option>
            <option value="duration">Duration</option>
          </select>
        </div>
      )}

      <TrackList
        tracks={visibleTracks}
        draggable={!playlist.isSmart && sortBy === 'order' && !filterText.trim()}
        onReorder={(from, to) => {
          const next = [...tracks];
          const [moved] = next.splice(from, 1);
          if (!moved) return;
          next.splice(to, 0, moved);
          setTracks(next);
          void tauriClient.playlistReorderTrack(playlist.id, from, to);
        }}
        onRemoveAt={
          playlist.isSmart
            ? undefined
            : (idx) => {
                setTracks((prev) => prev.filter((_, i) => i !== idx));
                void tauriClient.playlistRemoveTrack(playlist.id, idx).then(() => refreshPlaylists());
              }
        }
        emptyFallback={
          <EmptyState
            icon={<ListMusic size={28} />}
            title="This playlist is empty"
            description="Right-click any song in your library or search results to add it here."
          />
        }
      />

      <Modal
        open={editOpen}
        title="Edit details"
        onClose={() => setEditOpen(false)}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button variant="primary" size="sm" leftIcon={<Save size={14} />} onClick={() => void handleSaveMeta()}>
              Save
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Input label="Name" value={editName} onChange={(e) => setEditName(e.target.value)} />
          <Input label="Description" value={editDesc} onChange={(e) => setEditDesc(e.target.value)} />
          <Switch label="Public Playlist" checked={editPublic} onChange={setEditPublic} />
        </div>
      </Modal>
    </div>
  );
};

export const ArtistDetailPage: React.FC = () => {
  const entityId = useNavigationStore((s) => s.current.entityId);
  const navigate = useNavigationStore((s) => s.navigate);
  const { artists, albums, toggleFollowArtist } = useLibraryStore();
  const { isPinned, togglePin } = useLibraryOrgStore();
  const { setQueue } = usePlayerStore();
  const [tracks, setTracks] = useState<TrackRecordIpc[]>([]);
  const [discFilter, setDiscFilter] = useState<'all' | 'album' | 'single'>('all');

  const artist = artists.find((a) => a.id === entityId || a.name === entityId) ?? null;
  const artistAlbums = useMemo(
    () => (artist ? albums.filter((al) => al.artistId === artist.id || al.artistName === artist.name) : []),
    [artist, albums]
  );

  const filteredAlbums = useMemo(() => {
    if (discFilter === 'all') return artistAlbums;
    if (discFilter === 'album') return artistAlbums.filter((a) => a.albumType === 'album');
    return artistAlbums.filter((a) => a.albumType === 'single' || a.albumType === 'ep');
  }, [artistAlbums, discFilter]);

  useEffect(() => {
    if (artist && tauriClient.isDesktop()) {
      void tauriClient.libraryGetArtistTracks(artist.id).then((r) => {
        if (r.ok) setTracks(r.data);
      });
    }
  }, [artist]);

  if (!artist) {
    return (
      <div className="sn-page-container">
        <EmptyState
          icon={<User size={30} />}
          title={entityId ?? 'Artist not found'}
          description="Select an artist from your library to explore their tracks and discography."
          action={<Button variant="secondary" size="sm" onClick={() => navigate('artists')}>All Artists</Button>}
        />
      </div>
    );
  }

  const artistPinned = isPinned(artist.id, 'artist');

  return (
    <div className="sn-page-container">
      <ParallaxDetailHero
        typeLabel="Artist"
        title={artist.name}
        artworkSrc={artist.artworkPath}
        fallbackIcon={<User size={54} />}
        meta={
          <>
            <span>{artist.albumCount} releases</span>
            <span>·</span>
            <span>{artist.trackCount} songs in library</span>
            {artist.monthlyListeners ? (
              <>
                <span>·</span>
                <span>{artist.monthlyListeners.toLocaleString()} monthly listeners</span>
              </>
            ) : null}
          </>
        }
      />

      <div className="sn-action-bar">
        <PlayFab
          size="lg"
          aria-label={`Play ${artist.name}`}
          disabled={tracks.length === 0}
          onClick={() => setQueue(tracks.map(toDomainTrack), 0, true)}
        />
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void toggleFollowArtist(artist.id)}
        >
          {artist.followed ? 'Following' : 'Follow'}
        </Button>
        <Button
          variant={artistPinned ? 'primary' : 'ghost'}
          size="sm"
          leftIcon={<Pin size={14} />}
          onClick={() => {
            togglePin({
              id: artist.id,
              kind: 'artist',
              title: artist.name,
              subtitle: 'Artist',
              artworkPath: artist.artworkPath,
            });
          }}
        >
          {artistPinned ? 'Pinned' : 'Pin'}
        </Button>
      </div>

      {tracks.length > 0 && (
        <ShelfSection title="Popular">
          <TrackList tracks={tracks.slice(0, 10)} showHeader={false} showAlbum={false} />
        </ShelfSection>
      )}

      {artistAlbums.length > 0 && (
        <ShelfSection title="Discography">
          <div style={{ display: 'flex', gap: 8 }}>
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'album', label: 'Albums' },
                { id: 'single', label: 'Singles and EPs' },
              ] as const
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                className={`sn-chip ${discFilter === chip.id ? 'sn-chip--active' : ''}`.trim()}
                onClick={() => setDiscFilter(chip.id)}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <div className="sn-shelf__grid">
            {filteredAlbums.map((al) => (
              <MediaCard
                key={al.id}
                title={al.title}
                subtitle={`${al.releaseYear ?? ''} · ${al.albumType}`.replace(/^ · /, '')}
                artworkSrc={al.artworkPath}
                fallbackKind="album"
                onClick={() => navigate('album-detail', { entityId: al.id })}
              />
            ))}
          </div>
        </ShelfSection>
      )}

      {artist.biography && (
        <ShelfSection title="About">
          <div className="sn-card" style={{ maxWidth: 680 }}>
            <p style={{ color: 'var(--text-secondary)', fontSize: 14, lineHeight: 1.6 }}>{artist.biography}</p>
          </div>
        </ShelfSection>
      )}
    </div>
  );
};

export const AlbumDetailPage: React.FC = () => {
  const entityId = useNavigationStore((s) => s.current.entityId);
  const navigate = useNavigationStore((s) => s.navigate);
  const { albums, toggleSaveAlbum } = useLibraryStore();
  const { isPinned, togglePin } = useLibraryOrgStore();
  const { setQueue, toggleShuffle } = usePlayerStore();
  const pushToast = useUiStore((s) => s.pushToast);
  const [tracks, setTracks] = useState<TrackRecordIpc[]>([]);

  const album = albums.find((a) => a.id === entityId || a.title === entityId) ?? null;

  useEffect(() => {
    if (album && tauriClient.isDesktop()) {
      void tauriClient.libraryGetAlbumTracks(album.id).then((r) => {
        if (r.ok) setTracks(r.data);
      });
    }
  }, [album]);

  if (!album) {
    return (
      <div className="sn-page-container">
        <EmptyState
          icon={<Disc3 size={30} />}
          title={entityId ?? 'Album not found'}
          description="Select an album from your library to view its tracklist and release info."
          action={<Button variant="secondary" size="sm" onClick={() => navigate('albums')}>All Albums</Button>}
        />
      </div>
    );
  }

  const albumPinned = isPinned(album.id, 'album');

  return (
    <div className="sn-page-container">
      <ParallaxDetailHero
        typeLabel={album.albumType.charAt(0).toUpperCase() + album.albumType.slice(1)}
        title={album.title}
        artworkSrc={album.artworkPath}
        fallbackIcon={<Disc3 size={54} />}
        meta={
          <>
            <button
              type="button"
              className="sn-link-btn"
              style={{ fontWeight: 700, color: '#FFFFFF' }}
              onClick={() => navigate('artist-detail', { entityId: album.artistId ?? album.artistName })}
            >
              {album.artistName}
            </button>
            {album.releaseYear && (
              <>
                <span>·</span>
                <span>{album.releaseYear}</span>
              </>
            )}
            <span>·</span>
            <span>{album.totalTracks} songs, {formatDuration(album.totalDurationMs)}</span>
          </>
        }
      />

      <div className="sn-action-bar">
        <PlayFab
          size="lg"
          aria-label={`Play ${album.title}`}
          disabled={tracks.length === 0}
          onClick={() => setQueue(tracks.map(toDomainTrack), 0, true)}
        />
        <Button
          variant="ghost"
          size="icon"
          aria-label="Shuffle album"
          disabled={tracks.length === 0}
          style={{ width: 40, height: 40 }}
          onClick={() => {
            toggleShuffle();
            setQueue(tracks.map(toDomainTrack), 0, true);
          }}
        >
          <Shuffle size={20} />
        </Button>
        <Button
          variant={albumPinned ? 'primary' : 'ghost'}
          size="sm"
          leftIcon={<Pin size={14} />}
          onClick={() => {
            const res = togglePin({
              id: album.id,
              kind: 'album',
              title: album.title,
              subtitle: album.artistName,
              artworkPath: album.artworkPath,
            });
            pushToast({
              tone: res.ok ? 'success' : 'warning',
              title: res.ok ? (res.pinned ? 'Pinned to Library' : 'Unpinned') : (res.message ?? 'Cannot pin'),
            });
          }}
        >
          {albumPinned ? 'Pinned' : 'Pin'}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={album.saved ? 'Remove from saved albums' : 'Save album'}
          style={{ width: 40, height: 40, color: album.saved ? 'var(--accent-primary)' : undefined }}
          onClick={() => void toggleSaveAlbum(album.id)}
        >
          <Heart size={22} fill={album.saved ? 'var(--accent-primary)' : 'none'} />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Share album info"
          style={{ width: 40, height: 40 }}
          onClick={() => {
            void navigator.clipboard?.writeText(`${album.artistName} — ${album.title}`);
            pushToast({ tone: 'success', title: 'Copied album info' });
          }}
        >
          <Share2 size={18} />
        </Button>
      </div>

      <TrackList tracks={tracks} showAlbum={false} showArtwork={false} />
    </div>
  );
};

export const TrackDetailPage: React.FC = () => {
  const entityId = useNavigationStore((s) => s.current.entityId);
  const navigate = useNavigationStore((s) => s.navigate);
  const { tracks, refreshTracks } = useLibraryStore();
  const { setQueue } = usePlayerStore();
  const pushToast = useUiStore((s) => s.pushToast);

  const track = tracks.find((t) => t.id === entityId) ?? null;
  const [title, setTitle] = useState(track?.title ?? '');
  const [artistName, setArtistName] = useState(track?.artistName ?? '');
  const [albumTitle, setAlbumTitle] = useState(track?.albumTitle ?? '');
  const [genre, setGenre] = useState(track?.genre ?? '');
  const [year, setYear] = useState(track?.releaseYear ? String(track.releaseYear) : '');

  useEffect(() => {
    if (!track) return;
    setTitle(track.title);
    setArtistName(track.artistName);
    setAlbumTitle(track.albumTitle);
    setGenre(track.genre ?? '');
    setYear(track.releaseYear ? String(track.releaseYear) : '');
  }, [track]);

  if (!track) {
    return (
      <div className="sn-page-container">
        <EmptyState
          icon={<Music2 size={30} />}
          title="No track selected"
          description="Select any track to inspect audio specifications and edit metadata tags."
          action={<Button variant="secondary" size="sm" onClick={() => navigate('library')}>Open Library</Button>}
        />
      </div>
    );
  }

  const handleSaveTags = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await tauriClient.libraryEditTrackTags({
      trackId: track.id,
      filePath: track.sourceUri,
      title,
      artistName,
      albumTitle,
      genre: genre.trim() || null,
      releaseYear: year.trim() ? Number(year) : null,
    });
    if (res.ok) {
      await refreshTracks();
      pushToast({ tone: 'success', title: 'Track tags saved' });
    } else {
      pushToast({ tone: 'error', title: 'Tag update failed', description: res.error.message });
    }
  };

  return (
    <div className="sn-page-container">
      <EntityHeader
        typeLabel="Song"
        title={track.title}
        artworkSrc={track.artworkPath}
        fallbackKind="track"
        meta={
          <>
            <button
              type="button"
              className="sn-link-btn"
              style={{ fontWeight: 700, color: 'var(--text-primary)' }}
              onClick={() => navigate('artist-detail', { entityId: track.artistId ?? track.artistName })}
            >
              {track.artistName}
            </button>
            <span>·</span>
            <button
              type="button"
              className="sn-link-btn"
              onClick={() => navigate('album-detail', { entityId: track.albumId ?? track.albumTitle })}
            >
              {track.albumTitle}
            </button>
            <span>·</span>
            <span>{formatDuration(track.durationMs)}</span>
          </>
        }
      />

      <div className="sn-action-bar">
        <PlayFab
          size="lg"
          aria-label={`Play ${track.title}`}
          onClick={() => setQueue([toDomainTrack(track)], 0, true)}
        />
      </div>

      <div className="sn-settings-col">
        <section className="sn-settings-section">
          <h2 className="sn-settings-section__title">Edit Metadata Tags</h2>
          <form onSubmit={(e) => void handleSaveTags(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
            <div className="sn-grid-2">
              <Input label="Artist" value={artistName} onChange={(e) => setArtistName(e.target.value)} />
              <Input label="Album" value={albumTitle} onChange={(e) => setAlbumTitle(e.target.value)} />
            </div>
            <div className="sn-grid-2">
              <Input label="Genre" value={genre} onChange={(e) => setGenre(e.target.value)} />
              <Input label="Release Year" value={year} onChange={(e) => setYear(e.target.value)} />
            </div>
            <div>
              <Button type="submit" variant="primary" size="sm" leftIcon={<Save size={14} />}>
                Save metadata
              </Button>
            </div>
          </form>
        </section>

        <section className="sn-settings-section">
          <h2 className="sn-settings-section__title">Audio Information</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13.5, color: 'var(--text-secondary)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Codec</span>
              <span className="font-mono" style={{ color: 'var(--text-primary)' }}>{track.codec ?? 'unknown'}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Sample rate</span>
              <span className="font-mono" style={{ color: 'var(--text-primary)' }}>{track.sampleRate ? `${track.sampleRate} Hz` : 'unknown'}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Bit depth</span>
              <span className="font-mono" style={{ color: 'var(--text-primary)' }}>{track.bitDepth ? `${track.bitDepth}-bit` : 'n/a'}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Bitrate</span>
              <span className="font-mono" style={{ color: 'var(--text-primary)' }}>{track.bitrateKbps ? `${track.bitrateKbps} kbps` : 'n/a'}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Plays / Skips</span>
              <span className="font-mono" style={{ color: 'var(--text-primary)' }}>{track.playCount} / {track.skipCount}</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 4 }}>
              <span>File location</span>
              <span className="font-mono" style={{ fontSize: 12, color: 'var(--text-tertiary)', wordBreak: 'break-all' }}>
                {track.sourceUri}
              </span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
