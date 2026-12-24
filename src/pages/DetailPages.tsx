import React, { useEffect, useState } from 'react';
import {
  Disc3,
  Download,
  ListMusic,
  Music2,
  Play,
  Plus,
  Save,
  Shuffle,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react';
import { TrackList } from '@/components/media/TrackList';
import { Badge, Button, Card, EmptyState, Input, Switch } from '@/components/ui';
import { tauriClient } from '@/services/tauriClient';
import { toDomainTrack, useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import type { SmartRuleIpc, TrackRecordIpc } from '@/types/ipc';
import { formatDuration } from '@/utils/format';

export const PlaylistDetailPage: React.FC = () => {
  const entityId = useNavigationStore((s) => s.current.entityId);
  const navigate = useNavigationStore((s) => s.navigate);
  const { playlists, refreshPlaylists } = useLibraryStore();
  const setQueue = usePlayerStore((s) => s.setQueue);
  const pushToast = useUiStore((s) => s.pushToast);

  const playlist = playlists.find((p) => p.id === entityId) ?? null;
  const [tracks, setTracks] = useState<TrackRecordIpc[]>([]);
  const [rules, setRules] = useState<SmartRuleIpc[]>([]);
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
          icon={<ListMusic size={22} />}
          title="Playlist Not Found"
          description="Select an existing playlist or create a new one."
          action={<Button variant="secondary" size="sm" onClick={() => navigate('playlists')}>Back to Playlists</Button>}
        />
      </div>
    );
  }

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
      pushToast({ tone: 'success', title: 'Playlist updated' });
    }
  };

  const handleExportM3u = async () => {
    const res = await tauriClient.playlistExportM3u(playlist.id);
    if (res.ok) {
      await navigator.clipboard?.writeText(res.data);
      pushToast({ tone: 'success', title: 'Exported M3U copied to clipboard', description: `${tracks.length} track entries` });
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
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-end', gap: 14 }}>
        <div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
            <Badge tone="accent">{playlist.isSmart ? 'Smart Playlist' : 'Playlist'}</Badge>
            <Badge tone="neutral">{tracks.length} tracks</Badge>
            <Badge tone="neutral">{formatDuration(tracks.reduce((a, t) => a + t.durationMs, 0))}</Badge>
          </div>
          <h1 style={{ fontSize: 28, fontWeight: 800 }}>{playlist.name}</h1>
          {playlist.description && <p style={{ color: 'var(--text-secondary)' }}>{playlist.description}</p>}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Play size={14} />}
            disabled={tracks.length === 0}
            onClick={() => setQueue(tracks.map(toDomainTrack), 0, true)}
          >
            Play All
          </Button>
          <Button variant="secondary" size="sm" leftIcon={<Download size={14} />} onClick={() => void handleExportM3u()}>
            Export M3U
          </Button>
        </div>
      </div>

      <Card>
        <div className="sn-grid-2">
          <Input label="Name" value={editName} onChange={(e) => setEditName(e.target.value)} />
          <Input label="Description" value={editDesc} onChange={(e) => setEditDesc(e.target.value)} />
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }}>
          <Switch label="Public Playlist" checked={editPublic} onChange={setEditPublic} />
          <Button variant="secondary" size="sm" leftIcon={<Save size={14} />} onClick={() => void handleSaveMeta()}>
            Save Changes
          </Button>
        </div>
      </Card>

      {playlist.isSmart && (
        <Card elevated>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Sparkles size={16} style={{ color: 'var(--accent-primary)' }} />
              <h2 style={{ fontSize: 15, fontWeight: 700 }}>Smart Playlist Rules</h2>
            </div>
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
              Add Rule
            </Button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {rules.map((rule, idx) => (
              <div key={rule.id} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1.5fr 36px', gap: 8 }}>
                <select
                  value={rule.field}
                  onChange={(e) => {
                    const next = rules.map((r, i) => (i === idx ? { ...r, field: e.target.value } : r));
                    void handleSaveSmartRules(next);
                  }}
                  style={{ padding: 8, borderRadius: 'var(--radius-sm)', background: 'var(--bg-surface)', border: '1px solid var(--border-default)' }}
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
                  value={rule.operator}
                  onChange={(e) => {
                    const next = rules.map((r, i) => (i === idx ? { ...r, operator: e.target.value } : r));
                    void handleSaveSmartRules(next);
                  }}
                  style={{ padding: 8, borderRadius: 'var(--radius-sm)', background: 'var(--bg-surface)', border: '1px solid var(--border-default)' }}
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
        </Card>
      )}

      <TrackList
        tracks={tracks}
        draggable={!playlist.isSmart}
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
            icon={<ListMusic size={20} />}
            title="No Tracks in This Playlist"
            description="Right-click any track in your Library or Search results to add it here."
          />
        }
      />
    </div>
  );
};

export const ArtistDetailPage: React.FC = () => {
  const entityId = useNavigationStore((s) => s.current.entityId);
  const navigate = useNavigationStore((s) => s.navigate);
  const { artists, albums, toggleFollowArtist } = useLibraryStore();
  const [tracks, setTracks] = useState<TrackRecordIpc[]>([]);

  const artist = artists.find((a) => a.id === entityId || a.name === entityId) ?? null;
  const artistAlbums = artist ? albums.filter((al) => al.artistId === artist.id) : [];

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
          icon={<User size={22} />}
          title={entityId ?? 'Artist Not Found'}
          description="Select an artist from your library to explore their tracks and discography."
          action={<Button variant="secondary" size="sm" onClick={() => navigate('artists')}>All Artists</Button>}
        />
      </div>
    );
  }

  return (
    <div className="sn-page-container">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <Badge tone="accent">Artist</Badge>
          <h1 style={{ fontSize: 30, fontWeight: 800, marginTop: 4 }}>{artist.name}</h1>
          <p style={{ color: 'var(--text-secondary)' }}>
            {artist.albumCount} releases · {artist.trackCount} tracks in catalog
          </p>
        </div>
        <Button variant={artist.followed ? 'primary' : 'secondary'} size="sm" onClick={() => void toggleFollowArtist(artist.id)}>
          {artist.followed ? 'Following' : 'Follow Artist'}
        </Button>
      </div>

      {artist.biography && <Card elevated><p style={{ color: 'var(--text-secondary)', fontSize: 13.5 }}>{artist.biography}</p></Card>}

      <section>
        <h2 style={{ fontSize: 18, fontWeight: 700, marginBottom: 10 }}>Popular Tracks</h2>
        <TrackList tracks={tracks} />
      </section>

      {artistAlbums.length > 0 && (
        <section>
          <h2 style={{ fontSize: 18, fontWeight: 700, marginBottom: 10 }}>Discography</h2>
          <div className="sn-card-grid">
            {artistAlbums.map((al) => (
              <Card key={al.id} interactive onClick={() => navigate('album-detail', { entityId: al.id })} style={{ cursor: 'pointer', padding: 14 }}>
                <div style={{ fontWeight: 700 }}>{al.title}</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {al.albumType.toUpperCase()} {al.releaseYear ? `· ${al.releaseYear}` : ''}
                </div>
              </Card>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

export const AlbumDetailPage: React.FC = () => {
  const entityId = useNavigationStore((s) => s.current.entityId);
  const navigate = useNavigationStore((s) => s.navigate);
  const { albums, toggleSaveAlbum } = useLibraryStore();
  const { setQueue, toggleShuffle } = usePlayerStore();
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
          icon={<Disc3 size={22} />}
          title={entityId ?? 'Album Not Found'}
          description="Select an album from your library to view its tracklist and release info."
          action={<Button variant="secondary" size="sm" onClick={() => navigate('albums')}>All Albums</Button>}
        />
      </div>
    );
  }

  return (
    <div className="sn-page-container">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 14 }}>
        <div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Badge tone="accent">{album.albumType.toUpperCase()}</Badge>
            {album.genre && <Badge tone="neutral">{album.genre}</Badge>}
            {album.releaseYear && <Badge tone="neutral">{album.releaseYear}</Badge>}
          </div>
          <h1 style={{ fontSize: 30, fontWeight: 800, marginTop: 6 }}>{album.title}</h1>
          <p style={{ color: 'var(--text-secondary)' }}>
            {album.artistName} · {album.totalTracks} tracks · {formatDuration(album.totalDurationMs)}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button variant="primary" size="sm" leftIcon={<Play size={14} />} disabled={tracks.length === 0} onClick={() => setQueue(tracks.map(toDomainTrack), 0, true)}>
            Play
          </Button>
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<Shuffle size={14} />}
            disabled={tracks.length === 0}
            onClick={() => {
              toggleShuffle();
              setQueue(tracks.map(toDomainTrack), 0, true);
            }}
          >
            Shuffle
          </Button>
          <Button variant="secondary" size="sm" onClick={() => void toggleSaveAlbum(album.id)}>
            {album.saved ? 'Saved' : 'Save Album'}
          </Button>
        </div>
      </div>

      <TrackList tracks={tracks} />
    </div>
  );
};

export const TrackDetailPage: React.FC = () => {
  const entityId = useNavigationStore((s) => s.current.entityId);
  const navigate = useNavigationStore((s) => s.navigate);
  const { tracks, refreshTracks } = useLibraryStore();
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
          icon={<Music2 size={22} />}
          title="No Track Selected"
          description="Select any track to inspect signal specifications and edit embedded tags."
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
      pushToast({ tone: 'success', title: 'Track tags saved to disk & SQLite' });
    } else {
      pushToast({ tone: 'error', title: 'Tag update failed', description: res.error.message });
    }
  };

  return (
    <div className="sn-page-container">
      <h1 style={{ fontSize: 26, fontWeight: 800 }}>{track.title}</h1>
      <div className="sn-grid-2">
        <Card>
          <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 12 }}>Edit Metadata Tags</h2>
          <form onSubmit={(e) => void handleSaveTags(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
            <Input label="Artist" value={artistName} onChange={(e) => setArtistName(e.target.value)} />
            <Input label="Album" value={albumTitle} onChange={(e) => setAlbumTitle(e.target.value)} />
            <div className="sn-grid-2">
              <Input label="Genre" value={genre} onChange={(e) => setGenre(e.target.value)} />
              <Input label="Release Year" value={year} onChange={(e) => setYear(e.target.value)} />
            </div>
            <Button type="submit" variant="primary" size="sm" leftIcon={<Save size={14} />}>
              Save Metadata
            </Button>
          </form>
        </Card>

        <Card elevated>
          <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 12 }}>Technical Audio Specs</h2>
          <div className="font-mono" style={{ fontSize: 12.5, display: 'flex', flexDirection: 'column', gap: 6, color: 'var(--text-secondary)' }}>
            <div>codec: {track.codec ?? 'unknown'}</div>
            <div>sample_rate: {track.sampleRate ? `${track.sampleRate} Hz` : 'unknown'}</div>
            <div>bit_depth: {track.bitDepth ? `${track.bitDepth}-bit` : 'n/a'}</div>
            <div>bitrate: {track.bitrateKbps ? `${track.bitrateKbps} kbps` : 'n/a'}</div>
            <div>duration: {formatDuration(track.durationMs)}</div>
            <div>play_count: {track.playCount} · skips: {track.skipCount}</div>
            <div style={{ wordBreak: 'break-all' }}>location: {track.sourceUri}</div>
          </div>
        </Card>
      </div>
    </div>
  );
};
