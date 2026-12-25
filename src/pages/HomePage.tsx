import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Clock,
  Disc3,
  FolderOpen,
  Heart,
  ListMusic,
  Mic2,
  RefreshCw,
  TrendingUp,
} from 'lucide-react';
import {
  Artwork,
  MediaCard,
  ShelfSection,
} from '@/components/media/MediaPrimitives';
import { TrackList } from '@/components/media/TrackList';
import { Button, EmptyState, Skeleton } from '@/components/ui';
import {
  chartSongToDomain,
  fetchFullLengthChart,
  fetchTop100Songs,
  fetchTopAlbums,
  type ChartAlbum,
  type ChartSong,
} from '@/services/chartsService';
import { toDomainTrack, useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import type { Track } from '@/types/domain';
import { resolveArtworkSrc } from '@/utils/artwork';
import { formatDuration, getTimeGreeting } from '@/utils/format';
import { SONORA_SPRING_SNAPPY, STAGGER_CONTAINER, STAGGER_ITEM, useMotionSafe } from '@/utils/motion';

type HomeFilter = 'all' | 'music' | 'podcasts';

export const HomePage: React.FC = () => {
  const navigate = useNavigationStore((s) => s.navigate);
  const { setQueue, currentTrack, status } = usePlayerStore();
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
  const [top100, setTop100] = useState<ChartSong[]>([]);
  const [topAlbums, setTopAlbums] = useState<ChartAlbum[]>([]);
  const [fullTrending, setFullTrending] = useState<Track[]>([]);
  const [loadingCharts, setLoadingCharts] = useState(true);
  const motionSafe = useMotionSafe();
  const greeting = getTimeGreeting();

  useEffect(() => {
    let active = true;
    setLoadingCharts(true);
    void Promise.all([
      fetchTop100Songs('us', 20),
      fetchTopAlbums('us', 12),
      fetchFullLengthChart('', 10),
    ])
      .then(([songs, chartAlbums, full]) => {
        if (!active) return;
        setTop100(songs);
        setTopAlbums(chartAlbums);
        setFullTrending(full);
      })
      .finally(() => {
        if (active) setLoadingCharts(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const showMusic = homeFilter === 'all' || homeFilter === 'music';
  const showPodcasts = homeFilter === 'all' || homeFilter === 'podcasts';

  const madeForYouMixes = useMemo(() => {
    if (!recommendations) return [];
    return [...recommendations.dailyMixes, ...recommendations.moodMixes];
  }, [recommendations]);

  const quickGrid = useMemo(() => {
    const items: {
      key: string;
      title: string;
      artworkSrc?: string | null;
      icon: React.ReactNode;
      accent?: boolean;
      onClick: () => void;
    }[] = [
      {
        key: 'liked',
        title: 'Liked Songs',
        icon: <Heart size={18} fill="currentColor" />,
        accent: true,
        onClick: () => navigate('liked-songs'),
      },
      {
        key: 'top100',
        title: 'Top 100 Global',
        artworkSrc: top100[0]?.artworkThumb ?? null,
        icon: <TrendingUp size={18} />,
        onClick: () => navigate('discover'),
      },
      {
        key: 'recent',
        title: 'Recently Played',
        artworkSrc: recentlyPlayed[0]?.artworkPath ?? null,
        icon: <Clock size={18} />,
        onClick: () => navigate('recently-played'),
      },
      {
        key: 'local',
        title: 'Local Files',
        icon: <FolderOpen size={18} />,
        onClick: () => navigate('local-files'),
      },
    ];

    for (const pl of playlists.slice(0, 2)) {
      items.push({
        key: `pl-${pl.id}`,
        title: pl.name,
        artworkSrc: pl.artworkPath,
        icon: <ListMusic size={18} />,
        onClick: () => navigate('playlist-detail', { entityId: pl.id }),
      });
    }

    if (items.length < 6) {
      items.push({
        key: 'top-albums',
        title: 'Top Albums',
        artworkSrc: topAlbums[0]?.artworkThumb ?? null,
        icon: <Disc3 size={18} />,
        onClick: () => navigate('discover'),
      });
    }
    if (items.length < 6) {
      items.push({
        key: 'podcasts',
        title: 'Podcasts',
        icon: <Mic2 size={18} />,
        onClick: () => navigate('podcasts'),
      });
    }

    return items.slice(0, 6);
  }, [top100, topAlbums, recentlyPlayed, playlists, navigate]);

  return (
    <div className="sn-page-container">
      {/* Greeting & Filter Bar */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <h1 style={{ fontSize: 'clamp(25px, 2.8vw, 31px)', fontWeight: 700, letterSpacing: '-0.025em' }}>
            {greeting}
          </h1>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 6 }} role="group" aria-label="Home content filter">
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
                leftIcon={<RefreshCw size={14} />}
                onClick={() => void refreshRecommendations()}
              >
                Refresh
              </Button>
            )}
          </div>
        </div>

        {/* Compact 2-Column Flagship Quick-Access Grid */}
        <section className="sn-home-quick-grid" aria-label="Quick navigation shortcuts">
          {quickGrid.map((item) => {
            const artUrl = resolveArtworkSrc(item.artworkSrc, 'thumb');
            return (
              <motion.button
                key={item.key}
                type="button"
                whileTap={motionSafe ? { scale: 0.97 } : undefined}
                transition={SONORA_SPRING_SNAPPY}
                className="sn-home-quick-tile"
                onClick={item.onClick}
              >
                <span
                  className="sn-home-quick-tile__art"
                  style={
                    item.accent
                      ? { backgroundColor: 'var(--accent-primary)', color: '#FFFFFF' }
                      : undefined
                  }
                >
                  {artUrl ? <img src={artUrl} alt={item.title} decoding="async" /> : item.icon}
                </span>
                <span className="sn-home-quick-tile__label">{item.title}</span>
              </motion.button>
            );
          })}
        </section>
      </div>

      {/* Real Top 100 Global Chart Preview */}
      {showMusic && (loadingCharts || top100.length > 0) && (
        <ShelfSection
          title="Top 100 Global"
          actionLabel="See all 100"
          onAction={() => navigate('discover')}
        >
          {loadingCharts && top100.length === 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} aria-label="Loading Top 100">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <Skeleton width={24} height={16} />
                  <Skeleton width={46} height={46} />
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <Skeleton width="55%" height={14} />
                    <Skeleton width="35%" height={12} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <motion.div
              className="sn-chart-preview-grid"
              variants={motionSafe ? STAGGER_CONTAINER : undefined}
              initial={motionSafe ? 'hidden' : undefined}
              animate={motionSafe ? 'show' : undefined}
            >
              {top100.slice(0, 8).map((song, idx) => {
                const isActive = currentTrack?.id === song.id;
                return (
                  <motion.button
                    key={song.id}
                    type="button"
                    variants={motionSafe ? STAGGER_ITEM : undefined}
                    whileTap={motionSafe ? { scale: 0.98 } : undefined}
                    transition={SONORA_SPRING_SNAPPY}
                    className={`sn-chart-row ${isActive ? 'sn-chart-row--active' : ''}`.trim()}
                    onClick={() => setQueue(top100.map(chartSongToDomain), idx, true)}
                  >
                    <span className={`sn-chart-row__rank ${song.rank <= 3 ? 'sn-chart-row__rank--top' : ''}`.trim()}>
                      {String(song.rank).padStart(2, '0')}
                    </span>
                    <Artwork src={song.artworkThumb} alt={song.title} size={46} sharp eager={idx < 8} />
                    <div className="sn-chart-row__meta">
                      <span className="sn-chart-row__title">{song.title}</span>
                      <span className="sn-chart-row__sub">{song.artistName}</span>
                    </div>
                    {isActive && status === 'playing' && (
                      <span className="sn-eq-bars" aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </span>
                    )}
                  </motion.button>
                );
              })}
            </motion.div>
          )}
        </ShelfSection>
      )}

      {/* Top Albums Chart */}
      {showMusic && topAlbums.length > 0 && (
        <ShelfSection
          title="Top Albums"
          actionLabel="See all"
          onAction={() => navigate('discover')}
        >
          <motion.div
            className="sn-shelf__grid"
            variants={motionSafe ? STAGGER_CONTAINER : undefined}
            initial={motionSafe ? 'hidden' : undefined}
            animate={motionSafe ? 'show' : undefined}
          >
            {topAlbums.slice(0, 8).map((al) => (
              <motion.div key={al.id} variants={motionSafe ? STAGGER_ITEM : undefined}>
                <MediaCard
                  title={al.title}
                  subtitle={`#${al.rank} · ${al.artistName}`}
                  artworkSrc={al.artworkThumb}
                  fallbackKind="album"
                  onClick={() => navigate('search', { query: `${al.title} ${al.artistName}` })}
                  onPlay={() => navigate('search', { query: `${al.title} ${al.artistName}` })}
                />
              </motion.div>
            ))}
          </motion.div>
        </ShelfSection>
      )}

      {/* Full-Length Trending (Audius 320kbps) */}
      {showMusic && fullTrending.length > 0 && (
        <ShelfSection
          title="Full-Length Trending"
          actionLabel="See all"
          onAction={() => navigate('discover')}
        >
          <div className="sn-shelf__grid">
            {fullTrending.slice(0, 8).map((item, idx) => (
              <MediaCard
                key={item.id}
                title={item.title}
                subtitle={`${item.artistName}${item.durationMs > 0 ? ` · ${formatDuration(item.durationMs)}` : ''}`}
                artworkSrc={item.artworkPath}
                fallbackKind="track"
                onClick={() => setQueue(fullTrending, idx, true)}
                onPlay={() => setQueue(fullTrending, idx, true)}
              />
            ))}
          </div>
        </ShelfSection>
      )}

      {/* Made For You & Mood Mixes */}
      {showMusic && madeForYouMixes.length > 0 && (
        <ShelfSection title="Made for you">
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
          actionLabel="See all"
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

      {/* Albums */}
      {showMusic && albums.length > 0 && (
        <ShelfSection
          title="Your Albums"
          actionLabel="See all"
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
          title="Artists"
          actionLabel="See all"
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

      {/* Playlists */}
      {showMusic && playlists.length > 0 && (
        <ShelfSection
          title="Playlists"
          actionLabel="See all"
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

      {/* Frequently Played */}
      {showMusic && recommendations && recommendations.frequentlyPlayed.length > 0 && (
        <ShelfSection title="Frequently played">
          <TrackList tracks={recommendations.frequentlyPlayed.slice(0, 6)} showHeader={false} />
        </ShelfSection>
      )}

      {/* Podcasts */}
      {showPodcasts && podcasts.length > 0 && (
        <ShelfSection
          title="Podcasts"
          actionLabel="See all"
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

      {/* Quiet Empty Prompt when completely offline with zero library */}
      {!loadingCharts && tracks.length === 0 && podcasts.length === 0 && top100.length === 0 && fullTrending.length === 0 && (
        <EmptyState
          icon={<Disc3 size={30} />}
          title="Your library is empty"
          description="Connect to the internet for Top 100 charts, or scan your local music folders."
          action={
            <Button variant="primary" size="md" leftIcon={<FolderOpen size={15} />} onClick={() => navigate('local-files')}>
              Add local files
            </Button>
          }
        />
      )}
    </div>
  );
};
