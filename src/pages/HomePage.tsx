import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Compass,
  Disc3,
  FolderOpen,
  Heart,
  ListMusic,
  Mic2,
  RefreshCw,
} from 'lucide-react';
import {
  MediaCard,
  ShelfSection,
  ShortcutTile,
} from '@/components/media/MediaPrimitives';
import { TrackList } from '@/components/media/TrackList';
import { Button, EmptyState } from '@/components/ui';
import { fetchGlobalTrending, onlineTrackToDomain } from '@/services/globalMusic';
import { toDomainTrack, useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import type { OnlineTrackIpc } from '@/types/ipc';
import { getTimeGreeting } from '@/utils/format';

type HomeFilter = 'all' | 'music' | 'podcasts';

export const HomePage: React.FC = () => {
  const navigate = useNavigationStore((s) => s.navigate);
  const { setQueue } = usePlayerStore();
  const {
    tracks,
    albums,
    artists,
    playlists,
    podcasts,
    recentlyPlayed,
    recommendations,
    refreshRecommendations,
  } = useLibraryStore();

  const [homeFilter, setHomeFilter] = useState<HomeFilter>('all');
  const [globalTrending, setGlobalTrending] = useState<OnlineTrackIpc[]>([]);
  const greeting = getTimeGreeting();

  useEffect(() => {
    let active = true;
    void fetchGlobalTrending('', 12).then((items) => {
      if (active) setGlobalTrending(items);
    });
    return () => {
      active = false;
    };
  }, []);

  const likedTracks = useMemo(() => tracks.filter((t) => t.liked), [tracks]);
  const showMusic = homeFilter === 'all' || homeFilter === 'music';
  const showPodcasts = homeFilter === 'all' || homeFilter === 'podcasts';

  const madeForYouMixes = useMemo(() => {
    if (!recommendations) return [];
    return [...recommendations.dailyMixes, ...recommendations.moodMixes];
  }, [recommendations]);

  const shortcutItems = useMemo(() => {
    const items: {
      key: string;
      title: string;
      artworkSrc?: string | null;
      icon?: React.ReactNode;
      accentBg?: string;
      onClick: () => void;
      onPlay?: () => void;
    }[] = [
      {
        key: 'liked',
        title: 'Liked Songs',
        icon: <Heart size={20} fill="currentColor" />,
        accentBg: '#1ED760',
        onClick: () => navigate('liked-songs'),
        onPlay:
          likedTracks.length > 0
            ? () => setQueue(likedTracks.map(toDomainTrack), 0, true)
            : undefined,
      },
      {
        key: 'discover',
        title: 'Global Trending',
        artworkSrc: globalTrending[0]?.artworkUrl ?? null,
        icon: <Compass size={20} />,
        onClick: () => navigate('discover'),
        onPlay:
          globalTrending.length > 0
            ? () => setQueue(globalTrending.map(onlineTrackToDomain), 0, true)
            : undefined,
      },
      {
        key: 'recent',
        title: 'Recently Played',
        icon: <Clock size={20} />,
        onClick: () => navigate('recently-played'),
        onPlay:
          recentlyPlayed.length > 0
            ? () => setQueue(recentlyPlayed.map(toDomainTrack), 0, true)
            : undefined,
      },
    ];

    for (const pl of playlists.slice(0, 3)) {
      items.push({
        key: `pl-${pl.id}`,
        title: pl.name,
        artworkSrc: pl.artworkPath,
        icon: <ListMusic size={20} />,
        onClick: () => navigate('playlist-detail', { entityId: pl.id }),
      });
    }

    for (const al of albums.slice(0, Math.max(0, 8 - items.length))) {
      const albumTracks = tracks.filter((t) => t.albumId === al.id || t.albumTitle === al.title);
      items.push({
        key: `al-${al.id}`,
        title: al.title,
        artworkSrc: al.artworkPath,
        icon: <Disc3 size={20} />,
        onClick: () => navigate('album-detail', { entityId: al.id }),
        onPlay:
          albumTracks.length > 0
            ? () => setQueue(albumTracks.map(toDomainTrack), 0, true)
            : undefined,
      });
    }

    if (items.length < 6) {
      items.push({
        key: 'local',
        title: 'Local Files',
        icon: <FolderOpen size={20} />,
        onClick: () => navigate('local-files'),
        onPlay:
          tracks.length > 0
            ? () => setQueue(tracks.map(toDomainTrack), 0, true)
            : undefined,
      });
      items.push({
        key: 'podcasts',
        title: 'Podcasts',
        icon: <Mic2 size={20} />,
        onClick: () => navigate('podcasts'),
      });
    }

    return items.slice(0, 8);
  }, [likedTracks, globalTrending, recentlyPlayed, playlists, albums, tracks, navigate, setQueue]);

  return (
    <div className="sn-page-container">
      {/* Top Filter Chips & Greeting */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ display: 'flex', gap: 8 }} role="group" aria-label="Home content filter">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'music', label: 'Music' },
                { id: 'podcasts', label: 'Podcasts' },
              ] as { id: HomeFilter; label: string }[]
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                className={`sn-chip ${homeFilter === chip.id ? 'sn-chip--active' : ''}`.trim()}
                onClick={() => setHomeFilter(chip.id)}
              >
                {chip.label}
              </button>
            ))}
          </div>

          {tracks.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<RefreshCw size={13} />}
              onClick={() => void refreshRecommendations()}
            >
              Refresh mixes
            </Button>
          )}
        </div>

        <h1 style={{ fontSize: 28, fontWeight: 700 }}>{greeting}</h1>

        {/* Spotify 2x4 Shortcut Tiles */}
        <section className="sn-shortcut-grid" aria-label="Quick navigation shortcuts">
          {shortcutItems.map((item) => (
            <ShortcutTile
              key={item.key}
              title={item.title}
              artworkSrc={item.artworkSrc}
              icon={item.icon}
              accentBg={item.accentBg}
              onClick={item.onClick}
              onPlay={item.onPlay}
            />
          ))}
        </section>
      </div>

      {/* Trending Worldwide — Instant Full-Track Global Streaming */}
      {showMusic && globalTrending.length > 0 && (
        <ShelfSection
          title="Trending worldwide"
          actionLabel="Show all"
          onAction={() => navigate('discover')}
        >
          <div className="sn-shelf__grid">
            {globalTrending.slice(0, 8).map((item, idx) => (
              <MediaCard
                key={item.id}
                title={item.title}
                subtitle={`${item.artistName}${item.genre ? ` · ${item.genre}` : ''}`}
                artworkSrc={item.artworkUrl}
                fallbackKind="track"
                onClick={() => setQueue(globalTrending.map(onlineTrackToDomain), idx, true)}
                onPlay={() => setQueue(globalTrending.map(onlineTrackToDomain), idx, true)}
              />
            ))}
          </div>
        </ShelfSection>
      )}

      {/* Made For You & Mood Mixes */}
      {showMusic && madeForYouMixes.length > 0 && (
        <ShelfSection title="Made For You">
          <div className="sn-shelf__grid">
            {madeForYouMixes.map((mix) => (
              <MediaCard
                key={mix.id}
                title={mix.title}
                subtitle={mix.subtitle}
                artworkSrc={mix.tracks[0]?.artworkPath}
                fallbackKind="playlist"
                onClick={() => setQueue(mix.tracks.map(toDomainTrack), 0, true)}
                onPlay={() => setQueue(mix.tracks.map(toDomainTrack), 0, true)}
              />
            ))}
          </div>
        </ShelfSection>
      )}

      {/* Recently Played */}
      {showMusic && recentlyPlayed.length > 0 && (
        <ShelfSection
          title="Recently played"
          actionLabel="Show all"
          onAction={() => navigate('recently-played')}
        >
          <div className="sn-shelf__grid">
            {recentlyPlayed.slice(0, 6).map((t) => (
              <MediaCard
                key={`rec-${t.id}`}
                title={t.title}
                subtitle={t.artistName}
                artworkSrc={t.artworkPath}
                fallbackKind="track"
                onClick={() => navigate('album-detail', { entityId: t.albumId ?? t.albumTitle })}
                onPlay={() => setQueue([toDomainTrack(t)], 0, true)}
              />
            ))}
          </div>
        </ShelfSection>
      )}

      {/* Albums in Library */}
      {showMusic && albums.length > 0 && (
        <ShelfSection
          title="Popular albums"
          actionLabel="Show all"
          onAction={() => navigate('albums')}
        >
          <div className="sn-shelf__grid">
            {albums.slice(0, 6).map((al) => {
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
        </ShelfSection>
      )}

      {/* Artists */}
      {showMusic && artists.length > 0 && (
        <ShelfSection
          title="Your artists"
          actionLabel="Show all"
          onAction={() => navigate('artists')}
        >
          <div className="sn-shelf__grid">
            {artists.slice(0, 6).map((ar) => {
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
        </ShelfSection>
      )}

      {/* User Playlists */}
      {showMusic && playlists.length > 0 && (
        <ShelfSection
          title="Your playlists"
          actionLabel="Show all"
          onAction={() => navigate('playlists')}
        >
          <div className="sn-shelf__grid">
            {playlists.slice(0, 6).map((pl) => (
              <MediaCard
                key={pl.id}
                title={pl.name}
                subtitle={pl.description || `${pl.trackCount} songs`}
                artworkSrc={pl.artworkPath}
                fallbackKind="playlist"
                onClick={() => navigate('playlist-detail', { entityId: pl.id })}
              />
            ))}
          </div>
        </ShelfSection>
      )}

      {/* Frequently Played Tracks */}
      {showMusic && recommendations && recommendations.frequentlyPlayed.length > 0 && (
        <ShelfSection title="Frequently played">
          <TrackList tracks={recommendations.frequentlyPlayed.slice(0, 6)} showHeader={false} />
        </ShelfSection>
      )}

      {/* Discover From Catalog */}
      {showMusic && recommendations && recommendations.discoverTracks.length > 0 && (
        <ShelfSection title="Recommended tracks">
          <TrackList tracks={recommendations.discoverTracks.slice(0, 6)} showHeader={false} />
        </ShelfSection>
      )}

      {/* Podcasts */}
      {showPodcasts && podcasts.length > 0 && (
        <ShelfSection
          title="Your shows"
          actionLabel="Show all"
          onAction={() => navigate('podcasts')}
        >
          <div className="sn-shelf__grid">
            {podcasts.slice(0, 6).map((pod) => (
              <MediaCard
                key={pod.id}
                title={pod.title}
                subtitle={pod.author}
                artworkSrc={pod.artworkUrl}
                fallbackIcon={<Mic2 size={32} />}
                onClick={() => navigate('podcasts')}
              />
            ))}
          </div>
        </ShelfSection>
      )}

      {/* Clean Empty State or Compact Local Import Strip */}
      {tracks.length === 0 && podcasts.length === 0 && globalTrending.length === 0 ? (
        <EmptyState
          icon={<Disc3 size={32} />}
          title="Your library is empty"
          description="Stream trending global music and live radio in Discover, scan local audio files (FLAC, MP3, WAV, OGG, M4A), or subscribe to podcasts."
          action={
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
              <Button variant="primary" size="md" leftIcon={<Compass size={15} />} onClick={() => navigate('discover')}>
                Discover global music
              </Button>
              <Button variant="secondary" size="md" leftIcon={<FolderOpen size={15} />} onClick={() => navigate('local-files')}>
                Add local music
              </Button>
            </div>
          }
        />
      ) : tracks.length === 0 ? (
        <section
          className="sn-card"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '14px 18px',
          }}
        >
          <div>
            <div style={{ fontSize: 15, fontWeight: 600 }}>Have music on your device?</div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 2 }}>
              Scan local MP3, FLAC, WAV, OGG, or M4A tracks to mix them with global streaming and offline playlists.
            </div>
          </div>
          <Button variant="secondary" size="sm" leftIcon={<FolderOpen size={14} />} onClick={() => navigate('local-files')}>
            Scan local music
          </Button>
        </section>
      ) : null}
    </div>
  );
};
