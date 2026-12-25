import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Disc3,
  FolderPlus,
  Heart,
  Play,
  RefreshCw,
} from 'lucide-react';
import {
  MediaCard,
  ShelfSection,
} from '@/components/media/MediaPrimitives';
import { Button, Skeleton } from '@/components/ui';
import { androidBridge } from '@/services/androidBridge';
import { fetchGlobalTrending, onlineTrackToDomain } from '@/services/globalMusic';
import { toDomainTrack, useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import type { Track } from '@/types/domain';
import { resolveArtworkSrc } from '@/utils/artwork';
import { formatDuration, getTimeGreeting } from '@/utils/format';
import { SONORA_SPRING_SNAPPY, STAGGER_CONTAINER, STAGGER_ITEM, useMotionSafe } from '@/utils/motion';

export const HomePage: React.FC = () => {
  const navigate = useNavigationStore((s) => s.navigate);
  const { setQueue } = usePlayerStore();
  const {
    tracks,
    albums,
    artists,
    playlists,
    recentlyPlayed,
    recommendations,
    refreshRecommendations,
  } = useLibraryStore();

  const [fullTrending, setFullTrending] = useState<Track[]>([]);
  const [loadingTrending, setLoadingTrending] = useState(true);
  const motionSafe = useMotionSafe();
  const greeting = getTimeGreeting();

  useEffect(() => {
    let active = true;
    setLoadingTrending(true);
    void fetchGlobalTrending('', 18)
      .then((items) => {
        if (active) setFullTrending(items.map(onlineTrackToDomain));
      })
      .finally(() => {
        if (active) setLoadingTrending(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Apple Music "Top Picks" — big horizontal editorial cards combining local albums + full-length trending
  const topPicks = useMemo(() => {
    const picks: {
      key: string;
      eyebrow: string;
      title: string;
      subtitle: string;
      artworkSrc?: string | null;
      onPlay: () => void;
    }[] = [];

    for (const al of albums.slice(0, 3)) {
      const albumTracks = tracks.filter((t) => t.albumId === al.id || t.albumTitle === al.title);
      picks.push({
        key: `pick-al-${al.id}`,
        eyebrow: 'FROM YOUR LIBRARY',
        title: al.title,
        subtitle: al.artistName,
        artworkSrc: al.artworkPath,
        onPlay: () => {
          if (albumTracks.length > 0) setQueue(albumTracks.map(toDomainTrack), 0, true);
          else navigate('album-detail', { entityId: al.id });
        },
      });
    }

    for (let i = 0; i < Math.min(6, fullTrending.length); i++) {
      const item = fullTrending[i]!;
      picks.push({
        key: `pick-tr-${item.id}`,
        eyebrow: item.genre ? item.genre.toUpperCase() : 'FULL LENGTH · 320 KBPS',
        title: item.title,
        subtitle: item.artistName,
        artworkSrc: item.artworkPath,
        onPlay: () => setQueue(fullTrending, i, true),
      });
    }

    return picks;
  }, [albums, tracks, fullTrending, setQueue, navigate]);

  const madeForYouMixes = useMemo(() => {
    if (!recommendations) return [];
    return [...recommendations.dailyMixes, ...recommendations.moodMixes];
  }, [recommendations]);

  const handleImportAudio = () => {
    androidBridge.haptic();
    if (androidBridge.isAndroid()) {
      androidBridge.pickSafAudioFiles();
    } else {
      navigate('local-files');
    }
  };

  return (
    <div className="sn-page-container">
      {/* Apple Music "Listen Now" Greeting Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 'clamp(28px, 3.2vw, 34px)', fontWeight: 700, letterSpacing: '-0.03em' }}>
            {greeting}
          </h1>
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

      {/* Apple Music Signature Big Horizontal "Top Picks" Cards */}
      {(loadingTrending || topPicks.length > 0) && (
        <section className="sn-shelf">
          <div className="sn-shelf__header">
            <h2 className="sn-shelf__title">Top Picks for You</h2>
          </div>

          {loadingTrending && topPicks.length === 0 ? (
            <div className="sn-apple-picks-rail">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="sn-apple-pick-card" style={{ pointerEvents: 'none' }}>
                  <Skeleton height={270} />
                </div>
              ))}
            </div>
          ) : (
            <motion.div
              className="sn-apple-picks-rail"
              variants={motionSafe ? STAGGER_CONTAINER : undefined}
              initial={motionSafe ? 'hidden' : undefined}
              animate={motionSafe ? 'show' : undefined}
            >
              {topPicks.map((pick) => {
                const artUrl = resolveArtworkSrc(pick.artworkSrc, 'card');
                return (
                  <motion.button
                    key={pick.key}
                    type="button"
                    variants={motionSafe ? STAGGER_ITEM : undefined}
                    whileTap={motionSafe ? { scale: 0.97 } : undefined}
                    transition={SONORA_SPRING_SNAPPY}
                    className="sn-apple-pick-card"
                    onClick={pick.onPlay}
                  >
                    <div className="sn-apple-pick-card__media">
                      {artUrl ? (
                        <img src={artUrl} alt={pick.title} decoding="async" />
                      ) : (
                        <div className="sn-apple-pick-card__fallback">
                          <Disc3 size={44} />
                        </div>
                      )}
                      <span className="sn-apple-pick-card__play" aria-hidden="true">
                        <Play size={16} fill="currentColor" strokeWidth={0} style={{ marginLeft: 2 }} />
                      </span>
                    </div>
                    <div className="sn-apple-pick-card__caption">
                      <span className="sn-apple-pick-card__eyebrow">{pick.eyebrow}</span>
                      <span className="sn-apple-pick-card__title">{pick.title}</span>
                      <span className="sn-apple-pick-card__sub">{pick.subtitle}</span>
                    </div>
                  </motion.button>
                );
              })}
            </motion.div>
          )}
        </section>
      )}

      {/* Recently Played 2-Row Compact Art Grid */}
      {recentlyPlayed.length > 0 && (
        <ShelfSection
          title="Recently Played"
          actionLabel="See all"
          onAction={() => navigate('recently-played')}
        >
          <div className="sn-home-quick-grid">
            {recentlyPlayed.slice(0, 6).map((t) => {
              const artUrl = resolveArtworkSrc(t.artworkPath, 'thumb');
              return (
                <motion.button
                  key={`rec-${t.id}`}
                  type="button"
                  whileTap={motionSafe ? { scale: 0.97 } : undefined}
                  transition={SONORA_SPRING_SNAPPY}
                  className="sn-home-quick-tile"
                  onClick={() => setQueue([toDomainTrack(t)], 0, true)}
                >
                  <span className="sn-home-quick-tile__art">
                    {artUrl ? <img src={artUrl} alt={t.title} decoding="async" /> : <Disc3 size={18} />}
                  </span>
                  <span className="sn-home-quick-tile__label">{t.title}</span>
                </motion.button>
              );
            })}
          </div>
        </ShelfSection>
      )}

      {/* Full-Length Trending (Audius 320kbps — 100% Background Audio) */}
      {fullTrending.length > 0 && (
        <ShelfSection
          title="Full-Length Trending"
          actionLabel="Search"
          onAction={() => navigate('search')}
        >
          <div className="sn-shelf__grid">
            {fullTrending.slice(0, 10).map((item, idx) => (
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

      {/* Your Local Library (or 1-Tap Import Audio Files CTA when empty) */}
      {tracks.length > 0 ? (
        <ShelfSection
          title="Your Local Library"
          actionLabel="Import more"
          onAction={handleImportAudio}
        >
          <div className="sn-shelf__grid">
            {tracks.slice(0, 8).map((t, idx) => (
              <MediaCard
                key={t.id}
                title={t.title}
                subtitle={t.artistName}
                artworkSrc={t.artworkPath}
                fallbackKind="track"
                onClick={() => setQueue(tracks.map(toDomainTrack), idx, true)}
                onPlay={() => setQueue(tracks.map(toDomainTrack), idx, true)}
              />
            ))}
          </div>
        </ShelfSection>
      ) : (
        <section className="sn-apple-import-card" aria-label="Import your audio files">
          <div className="sn-apple-import-card__icon">
            <FolderPlus size={24} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>
              Add Your Own Music
            </div>
            <div style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 2 }}>
              Pick MP3, FLAC, or M4A files from your device for lossless background playback.
            </div>
          </div>
          <Button variant="primary" size="md" onClick={handleImportAudio}>
            Import Files
          </Button>
        </section>
      )}

      {/* Quick Liked Songs Shortcut */}
      {madeForYouMixes.length > 0 && (
        <ShelfSection title="Made for You">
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

      {albums.length > 0 && (
        <ShelfSection title="Your Albums" actionLabel="See all" onAction={() => navigate('albums')}>
          <div className="sn-shelf__grid">
            {albums.slice(0, 6).map((al) => {
              const albumTracks = tracks.filter((t) => t.albumId === al.id || t.albumTitle === al.title);
              return (
                <MediaCard
                  key={al.id}
                  title={al.title}
                  subtitle={al.artistName}
                  artworkSrc={al.artworkPath}
                  fallbackKind="album"
                  onClick={() => navigate('album-detail', { entityId: al.id })}
                  onPlay={albumTracks.length > 0 ? () => setQueue(albumTracks.map(toDomainTrack), 0, true) : undefined}
                />
              );
            })}
          </div>
        </ShelfSection>
      )}

      {artists.length > 0 && (
        <ShelfSection title="Artists" actionLabel="See all" onAction={() => navigate('artists')}>
          <div className="sn-shelf__grid">
            {artists.slice(0, 6).map((ar) => (
              <MediaCard
                key={ar.id}
                title={ar.name}
                subtitle="Artist"
                artworkSrc={ar.artworkPath}
                circle
                fallbackKind="artist"
                onClick={() => navigate('artist-detail', { entityId: ar.id })}
              />
            ))}
          </div>
        </ShelfSection>
      )}

      {playlists.length > 0 && (
        <ShelfSection title="Playlists" actionLabel="See all" onAction={() => navigate('playlists')}>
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

      {/* Subtle Liked Songs Quick Row */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <Button variant="secondary" size="sm" leftIcon={<Heart size={14} />} onClick={() => navigate('liked-songs')}>
          Liked Songs
        </Button>
        <Button variant="secondary" size="sm" leftIcon={<FolderPlus size={14} />} onClick={handleImportAudio}>
          Import Audio Files
        </Button>
      </div>
    </div>
  );
};
