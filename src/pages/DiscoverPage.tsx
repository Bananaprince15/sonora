import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Disc3, Play, TrendingUp } from 'lucide-react';
import { Artwork, MediaCard, ShelfSection } from '@/components/media/MediaPrimitives';
import { Button, EmptyState, Skeleton, Tabs } from '@/components/ui';
import {
  CHART_REGIONS,
  chartSongToDomain,
  fetchFullLengthChart,
  fetchTop100Songs,
  fetchTopAlbums,
  type ChartAlbum,
  type ChartRegion,
  type ChartSong,
} from '@/services/chartsService';
import { toDomainTrack, useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import type { Track } from '@/types/domain';
import { formatDuration } from '@/utils/format';
import { SONORA_SPRING_SNAPPY, STAGGER_CONTAINER, STAGGER_ITEM, useMotionSafe } from '@/utils/motion';

type ChartTab = 'top100' | 'albums' | 'full';

export const DiscoverPage: React.FC = () => {
  const navigate = useNavigationStore((s) => s.navigate);
  const { recommendations } = useLibraryStore();
  const { currentTrack, status, setQueue } = usePlayerStore();
  const motionSafe = useMotionSafe();

  const [region, setRegion] = useState<ChartRegion>('us');
  const [tab, setTab] = useState<ChartTab>('top100');

  const [topSongs, setTopSongs] = useState<ChartSong[]>([]);
  const [topAlbums, setTopAlbums] = useState<ChartAlbum[]>([]);
  const [fullTracks, setFullTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void Promise.all([
      fetchTop100Songs(region, 100),
      fetchTopAlbums(region, 50),
      fetchFullLengthChart('', 30),
    ])
      .then(([songs, albums, full]) => {
        if (!active) return;
        setTopSongs(songs);
        setTopAlbums(albums);
        setFullTracks(full);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [region]);

  const activeRegionMeta = CHART_REGIONS.find((r) => r.id === region) ?? CHART_REGIONS[0]!;

  const handlePlayTop100 = (startIndex = 0) => {
    if (topSongs.length === 0) return;
    setQueue(topSongs.map(chartSongToDomain), startIndex, true);
  };

  return (
    <div className="sn-page-container">
      {/* Clean Header */}
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 'clamp(24px, 2.8vw, 30px)', fontWeight: 700, letterSpacing: '-0.025em' }}>
            {activeRegionMeta.title}
          </h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: 13.5, marginTop: 2 }}>
            Updated daily · Official global &amp; regional charts
          </p>
        </div>

        {tab === 'top100' && topSongs.length > 0 && (
          <Button
            variant="primary"
            size="md"
            leftIcon={<Play size={14} fill="currentColor" strokeWidth={0} />}
            onClick={() => handlePlayTop100(0)}
          >
            Play Chart
          </Button>
        )}

        {tab === 'full' && fullTracks.length > 0 && (
          <Button
            variant="primary"
            size="md"
            leftIcon={<Play size={14} fill="currentColor" strokeWidth={0} />}
            onClick={() => setQueue(fullTracks, 0, true)}
          >
            Play All
          </Button>
        )}
      </div>

      {/* Region Selector Strip (Zero Visible Scrollbar) */}
      <div className="sn-chip-rail" role="group" aria-label="Chart region">
        {CHART_REGIONS.map((r) => (
          <button
            key={r.id}
            type="button"
            className={`sn-chip ${region === r.id ? 'sn-chip--active' : ''}`.trim()}
            onClick={() => setRegion(r.id)}
          >
            {r.label}
          </button>
        ))}
      </div>

      {/* Chart View Switcher */}
      <Tabs<ChartTab>
        layoutId="charts-view-tabs"
        value={tab}
        onChange={setTab}
        ariaLabel="Chart sections"
        options={[
          { id: 'top100', label: `Top 100 Songs${topSongs.length ? ` (${topSongs.length})` : ''}` },
          { id: 'albums', label: `Top 50 Albums${topAlbums.length ? ` (${topAlbums.length})` : ''}` },
          { id: 'full', label: `Full-Length (${fullTracks.length})` },
        ]}
      />

      {/* Top 100 Ranked Songs List */}
      {tab === 'top100' && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {loading && topSongs.length === 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} aria-label="Loading Top 100 chart">
              {Array.from({ length: 10 }).map((_, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '6px 4px' }}>
                  <Skeleton width={26} height={18} />
                  <Skeleton width={48} height={48} />
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <Skeleton width="52%" height={15} />
                    <Skeleton width="32%" height={12} />
                  </div>
                </div>
              ))}
            </div>
          ) : topSongs.length === 0 ? (
            <EmptyState
              icon={<TrendingUp size={28} />}
              title="Charts unavailable offline"
              description="Connect to the internet to load live Top 100 charts."
            />
          ) : (
            <motion.div
              style={{ display: 'flex', flexDirection: 'column', gap: 2 }}
              variants={motionSafe ? STAGGER_CONTAINER : undefined}
              initial={motionSafe ? 'hidden' : undefined}
              animate={motionSafe ? 'show' : undefined}
            >
              {topSongs.map((song, idx) => {
                const isActive = currentTrack?.id === song.id;
                const isTop3 = song.rank <= 3;
                return (
                  <motion.button
                    key={song.id}
                    type="button"
                    variants={motionSafe ? STAGGER_ITEM : undefined}
                    whileTap={motionSafe ? { scale: 0.985 } : undefined}
                    transition={SONORA_SPRING_SNAPPY}
                    className={`sn-chart-row ${isActive ? 'sn-chart-row--active' : ''}`.trim()}
                    onClick={() => handlePlayTop100(idx)}
                  >
                    <span className={`sn-chart-row__rank ${isTop3 ? 'sn-chart-row__rank--top' : ''}`.trim()}>
                      {String(song.rank).padStart(2, '0')}
                    </span>
                    <Artwork
                      src={song.artworkThumb}
                      alt={song.title}
                      size={48}
                      sharp
                      eager={idx < 12}
                    />
                    <div className="sn-chart-row__meta">
                      <span className="sn-chart-row__title">{song.title}</span>
                      <span className="sn-chart-row__sub">
                        {song.artistName}
                        {song.genre ? ` · ${song.genre}` : ''}
                      </span>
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
        </section>
      )}

      {/* Top 50 Albums Grid */}
      {tab === 'albums' && (
        <section>
          {loading && topAlbums.length === 0 ? (
            <div className="sn-shelf__grid">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="sn-media-card" style={{ pointerEvents: 'none' }}>
                  <Skeleton height={160} />
                  <Skeleton height={15} width="76%" />
                  <Skeleton height={13} width="54%" />
                </div>
              ))}
            </div>
          ) : topAlbums.length === 0 ? (
            <EmptyState
              icon={<Disc3 size={28} />}
              title="Top albums unavailable offline"
              description="Connect to the internet to browse Top 50 Albums."
            />
          ) : (
            <motion.div
              className="sn-shelf__grid"
              variants={motionSafe ? STAGGER_CONTAINER : undefined}
              initial={motionSafe ? 'hidden' : undefined}
              animate={motionSafe ? 'show' : undefined}
            >
              {topAlbums.map((al) => (
                <motion.div key={al.id} variants={motionSafe ? STAGGER_ITEM : undefined}>
                  <MediaCard
                    title={`#${al.rank} · ${al.title}`}
                    subtitle={al.artistName}
                    artworkSrc={al.artworkThumb}
                    fallbackKind="album"
                    onClick={() => navigate('search', { query: `${al.title} ${al.artistName}` })}
                    onPlay={() => navigate('search', { query: `${al.title} ${al.artistName}` })}
                  />
                </motion.div>
              ))}
            </motion.div>
          )}
        </section>
      )}

      {/* Full-Length Audio-Only Trending Chart (Audius 320kbps) */}
      {tab === 'full' && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {fullTracks.length === 0 ? (
            <EmptyState
              icon={<TrendingUp size={28} />}
              title="Full-length chart loading"
              description="Connect to the internet to stream full-length independent tracks in the background."
            />
          ) : (
            fullTracks.map((track, idx) => {
              const isActive = currentTrack?.id === track.id;
              return (
                <button
                  key={track.id}
                  type="button"
                  className={`sn-chart-row ${isActive ? 'sn-chart-row--active' : ''}`.trim()}
                  onClick={() => setQueue(fullTracks, idx, true)}
                >
                  <span className={`sn-chart-row__rank ${idx < 3 ? 'sn-chart-row__rank--top' : ''}`.trim()}>
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <Artwork src={track.artworkPath} alt={track.title} size={48} sharp eager={idx < 10} />
                  <div className="sn-chart-row__meta">
                    <span className="sn-chart-row__title">{track.title}</span>
                    <span className="sn-chart-row__sub">
                      {track.artistName}
                      {track.durationMs > 0 ? ` · ${formatDuration(track.durationMs)}` : ''}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </section>
      )}

      {/* Personalized Daily Mixes when local library has tracks */}
      {recommendations && recommendations.dailyMixes.length > 0 && (
        <ShelfSection title="Daily mixes">
          <div className="sn-shelf__grid">
            {recommendations.dailyMixes.map((mix) => (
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
    </div>
  );
};
