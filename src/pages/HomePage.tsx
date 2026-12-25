import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Clock,
  Compass,
  Disc3,
  FolderOpen,
  Heart,
  ListMusic,
  Mic2,
  Play,
  RefreshCw,
  Search,
} from 'lucide-react';
import {
  MediaCard,
  ShelfSection,
} from '@/components/media/MediaPrimitives';
import { TrackList } from '@/components/media/TrackList';
import { Button, EmptyState, Skeleton } from '@/components/ui';
import { fetchGlobalTrending, onlineTrackToDomain } from '@/services/globalMusic';
import { toDomainTrack, useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import type { OnlineTrackIpc } from '@/types/ipc';
import { resolveArtworkSrc } from '@/utils/artwork';
import { formatDuration, getTimeGreeting } from '@/utils/format';
import { STAGGER_CONTAINER, STAGGER_ITEM, useMotionSafe } from '@/utils/motion';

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
  const [globalTrending, setGlobalTrending] = useState<OnlineTrackIpc[]>([]);
  const [loadingTrending, setLoadingTrending] = useState(true);
  const motionSafe = useMotionSafe();
  const greeting = getTimeGreeting();

  useEffect(() => {
    let active = true;
    setLoadingTrending(true);
    void fetchGlobalTrending('', 12)
      .then((items) => {
        if (active) setGlobalTrending(items);
      })
      .finally(() => {
        if (active) setLoadingTrending(false);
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

  const featuredHero = useMemo(() => {
    if (currentTrack) {
      return {
        eyebrow: status === 'playing' ? 'NOW SPINNING' : 'READY TO RESUME',
        title: currentTrack.title,
        subtitle: `${currentTrack.artistName} · ${currentTrack.albumTitle}${currentTrack.durationMs > 0 ? ` · ${formatDuration(currentTrack.durationMs)}` : ''}`,
        artworkSrc: currentTrack.artworkPath,
        ctaLabel: status === 'playing' ? 'Open Queue' : 'Play Now',
        onPrimary: () => {
          if (status === 'playing') navigate('queue');
          else usePlayerStore.getState().togglePlayPause();
        },
        onSecondary: () => navigate('lyrics'),
        secondaryLabel: 'Synced Lyrics',
      };
    }
    const top = globalTrending[0];
    if (top) {
      return {
        eyebrow: `FEATURED · FULL TRACK${top.genre ? ` · ${top.genre.toUpperCase()}` : ''}`,
        title: top.title,
        subtitle: `${top.artistName}${top.durationMs > 0 ? ` · ${formatDuration(top.durationMs)}` : ''}`,
        artworkSrc: top.artworkUrl,
        ctaLabel: 'Play Featured',
        onPrimary: () => setQueue(globalTrending.map(onlineTrackToDomain), 0, true),
        onSecondary: () => navigate('search'),
        secondaryLabel: 'Search Any Song',
      };
    }
    const localFirst = tracks[0];
    if (localFirst) {
      return {
        eyebrow: 'FROM YOUR LIBRARY',
        title: localFirst.title,
        subtitle: `${localFirst.artistName} · ${localFirst.albumTitle}`,
        artworkSrc: localFirst.artworkPath,
        ctaLabel: 'Play Track',
        onPrimary: () => setQueue(tracks.map(toDomainTrack), 0, true),
        onSecondary: () => navigate('search'),
        secondaryLabel: 'Search Global',
      };
    }
    return null;
  }, [currentTrack, status, globalTrending, tracks, navigate, setQueue]);

  const quickPills = useMemo(() => {
    const items: {
      key: string;
      title: string;
      artworkSrc?: string | null;
      icon: React.ReactNode;
      coralOrb?: boolean;
      onClick: () => void;
    }[] = [
      {
        key: 'liked',
        title: 'Liked Songs',
        icon: <Heart size={16} fill="currentColor" />,
        coralOrb: true,
        onClick: () => navigate('liked-songs'),
      },
      {
        key: 'discover',
        title: 'Global Trending',
        artworkSrc: globalTrending[0]?.artworkUrl ?? null,
        icon: <Compass size={16} />,
        onClick: () => navigate('discover'),
      },
      {
        key: 'recent',
        title: 'Recently Played',
        icon: <Clock size={16} />,
        onClick: () => navigate('recently-played'),
      },
      {
        key: 'local',
        title: 'Local Files',
        icon: <FolderOpen size={16} />,
        onClick: () => navigate('local-files'),
      },
      {
        key: 'podcasts',
        title: 'Podcasts',
        icon: <Mic2 size={16} />,
        onClick: () => navigate('podcasts'),
      },
    ];

    for (const pl of playlists.slice(0, 4)) {
      items.push({
        key: `pl-${pl.id}`,
        title: pl.name,
        artworkSrc: pl.artworkPath,
        icon: <ListMusic size={16} />,
        onClick: () => navigate('playlist-detail', { entityId: pl.id }),
      });
    }

    return items;
  }, [globalTrending, playlists, navigate]);

  const featuredArtUrl = featuredHero ? resolveArtworkSrc(featuredHero.artworkSrc) : null;

  return (
    <div className="sn-page-container">
      {/* Greeting & Filter Bar */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <h1 style={{ fontSize: 'clamp(26px, 2.8vw, 32px)', fontWeight: 700, letterSpacing: '-0.025em' }}>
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

        {/* Editorial Featured / Now Spinning Hi-Fi Hero */}
        {showMusic && featuredHero && (
          <motion.section
            className="sn-editorial-hero"
            aria-label="Featured spotlight"
            initial={motionSafe ? { opacity: 0, y: 10 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, ease: [0.2, 0, 0, 1] }}
          >
            <div className="sn-editorial-hero__art-wrap">
              <div className="sn-editorial-hero__vinyl" aria-hidden="true" />
              <div className="sn-editorial-hero__cover">
                {featuredArtUrl ? (
                  <img src={featuredArtUrl} alt={featuredHero.title} />
                ) : (
                  <div
                    style={{
                      width: '100%',
                      height: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'var(--text-tertiary)',
                    }}
                  >
                    <Disc3 size={42} />
                  </div>
                )}
              </div>
            </div>

            <div className="sn-editorial-hero__body">
              <div className="sn-editorial-hero__eyebrow">
                <span className="sn-live-dot" aria-hidden="true" />
                <span>{featuredHero.eyebrow}</span>
              </div>
              <h2 className="sn-editorial-hero__title">{featuredHero.title}</h2>
              <p className="sn-editorial-hero__sub">{featuredHero.subtitle}</p>
              <div className="sn-editorial-hero__actions">
                <Button
                  variant="primary"
                  size="md"
                  leftIcon={<Play size={15} fill="currentColor" />}
                  onClick={featuredHero.onPrimary}
                >
                  {featuredHero.ctaLabel}
                </Button>
                <Button
                  variant="secondary"
                  size="md"
                  leftIcon={<Search size={15} />}
                  onClick={featuredHero.onSecondary}
                >
                  {featuredHero.secondaryLabel}
                </Button>
              </div>
            </div>
          </motion.section>
        )}

        {/* Quick Navigation Row */}
        <section className="sn-quick-rail" aria-label="Quick navigation shortcuts">
          {quickPills.map((item) => {
            const artUrl = resolveArtworkSrc(item.artworkSrc);
            return (
              <button
                key={item.key}
                type="button"
                className="sn-quick-pill"
                onClick={item.onClick}
              >
                <span
                  className="sn-quick-pill__orb"
                  style={
                    item.coralOrb
                      ? { backgroundColor: 'var(--accent-primary)', color: '#FFFFFF' }
                      : undefined
                  }
                >
                  {artUrl ? <img src={artUrl} alt={item.title} loading="lazy" /> : item.icon}
                </span>
                <span>{item.title}</span>
              </button>
            );
          })}
        </section>
      </div>

      {/* Trending Worldwide */}
      {showMusic && (loadingTrending || globalTrending.length > 0) && (
        <ShelfSection
          title="Trending"
          actionLabel="See all"
          onAction={() => navigate('discover')}
        >
          {loadingTrending && globalTrending.length === 0 ? (
            <div className="sn-shelf__grid" aria-label="Loading trending tracks">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="sn-media-card" style={{ pointerEvents: 'none' }}>
                  <Skeleton height={160} />
                  <Skeleton height={15} width="76%" />
                  <Skeleton height={13} width="54%" />
                </div>
              ))}
            </div>
          ) : (
            <motion.div
              className="sn-shelf__grid"
              variants={motionSafe ? STAGGER_CONTAINER : undefined}
              initial={motionSafe ? 'hidden' : undefined}
              animate={motionSafe ? 'show' : undefined}
            >
              {globalTrending.slice(0, 8).map((item, idx) => (
                <motion.div key={item.id} variants={motionSafe ? STAGGER_ITEM : undefined}>
                  <MediaCard
                    title={item.title}
                    subtitle={`${item.artistName}${item.genre ? ` · ${item.genre}` : ''}`}
                    artworkSrc={item.artworkUrl}
                    fallbackKind="track"
                    onClick={() => setQueue(globalTrending.map(onlineTrackToDomain), idx, true)}
                    onPlay={() => setQueue(globalTrending.map(onlineTrackToDomain), idx, true)}
                  />
                </motion.div>
              ))}
            </motion.div>
          )}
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
          title="Albums"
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

      {/* Recommended Tracks */}
      {showMusic && recommendations && recommendations.discoverTracks.length > 0 && (
        <ShelfSection title="Recommended">
          <TrackList tracks={recommendations.discoverTracks.slice(0, 6)} showHeader={false} />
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

      {/* Quiet Empty / Local Library Prompt */}
      {!loadingTrending && tracks.length === 0 && podcasts.length === 0 && globalTrending.length === 0 ? (
        <EmptyState
          icon={<Disc3 size={30} />}
          title="Your library is empty"
          description="Stream full tracks in Discover, search global music, or scan your local audio files."
          action={
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
              <Button variant="primary" size="md" leftIcon={<Compass size={15} />} onClick={() => navigate('discover')}>
                Discover music
              </Button>
              <Button variant="secondary" size="md" leftIcon={<FolderOpen size={15} />} onClick={() => navigate('local-files')}>
                Add local files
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
            <div style={{ fontSize: 14.5, fontWeight: 600 }}>Add local music</div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 2 }}>
              Scan MP3, FLAC, WAV, OGG, or M4A folders on your device.
            </div>
          </div>
          <Button variant="secondary" size="sm" leftIcon={<FolderOpen size={14} />} onClick={() => navigate('local-files')}>
            Local files
          </Button>
        </section>
      ) : null}
    </div>
  );
};
