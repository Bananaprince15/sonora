import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Disc3, Flame, Play, Sparkles, TrendingUp, Trophy, User } from 'lucide-react';
import { Artwork } from '@/components/media/MediaPrimitives';
import { Button, EmptyState, Skeleton, Tabs } from '@/components/ui';
import { androidBridge } from '@/services/androidBridge';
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
import { useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import type { Track } from '@/types/domain';
import { formatDuration } from '@/utils/format';
import { SONORA_SPRING_SNAPPY, useMotionSafe } from '@/utils/motion';

type ChartTab = 'top100' | 'albums' | 'wrapped';

export const DiscoverPage: React.FC = () => {
  const current = useNavigationStore((s) => s.current);
  const navigate = useNavigationStore((s) => s.navigate);
  const { tracks, recentlyPlayed } = useLibraryStore();
  const { currentTrack, status, setQueue } = usePlayerStore();
  const motionSafe = useMotionSafe();

  const isRanksMode = current.entityId === 'ranks';

  const [region, setRegion] = useState<ChartRegion>('lk');
  const [tab, setTab] = useState<ChartTab>(isRanksMode ? 'top100' : 'top100');

  const [topSongs, setTopSongs] = useState<ChartSong[]>([]);
  const [topAlbums, setTopAlbums] = useState<ChartAlbum[]>([]);
  const [fullTracks, setFullTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setTab(isRanksMode ? 'top100' : 'top100');
  }, [isRanksMode]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void Promise.all([
      fetchTop100Songs(region, 60),
      fetchTopAlbums(region, 40),
      fetchFullLengthChart('', 24),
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

  const wrappedStats = useMemo(() => {
    const totalPlays = tracks.reduce((acc, t) => acc + (t.playCount || 0), 0) + recentlyPlayed.length;
    const likedCount = tracks.filter((t) => t.liked).length;
    const topArtistMap = new Map<string, number>();
    for (const t of [...recentlyPlayed, ...tracks]) {
      topArtistMap.set(t.artistName, (topArtistMap.get(t.artistName) ?? 0) + Math.max(1, t.playCount));
    }
    const topArtist =
      Array.from(topArtistMap.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Full-Length Discovery';
    return { totalPlays, likedCount, topArtist, deviceSongs: tracks.length };
  }, [tracks, recentlyPlayed]);

  const handlePlayTop100 = (startIndex = 0) => {
    if (topSongs.length === 0) return;
    androidBridge.haptic();
    setQueue(topSongs.map(chartSongToDomain), startIndex, true);
  };

  return (
    <div className="sn-oled-page">
      {/* Large OLED Title + Profile Avatar */}
      <div className="sn-oled-hero-header">
        <div className="sn-oled-hero-header__left">
          <h1 className="sn-oled-display-title">{isRanksMode ? 'Ranks' : 'Explore'}</h1>
        </div>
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

      {/* Wrapped Summary Card when in Ranks / Wrapped view */}
      {isRanksMode && (
        <section className="sn-oled-banner-card">
          <div className="sn-oled-banner-card__top">
            <span className="sn-oled-banner-card__badge" aria-hidden="true">
              <span className="sn-oled-banner-card__badge-inner">
                <Trophy size={15} />
              </span>
            </span>
            <div className="sn-oled-banner-card__text">
              <div className="sn-oled-banner-card__title">Your SONORA Wrapped &amp; Ranks</div>
              <div className="sn-oled-banner-card__desc">
                Top artist: <strong style={{ color: '#FFFFFF' }}>{wrappedStats.topArtist}</strong> ·{' '}
                {wrappedStats.totalPlays} plays · {wrappedStats.likedCount} liked · {wrappedStats.deviceSongs} on phone
              </div>
            </div>
          </div>
          {topSongs.length > 0 && (
            <div className="sn-oled-banner-card__actions">
              <button
                type="button"
                className="sn-oled-white-pill"
                onClick={() => handlePlayTop100(0)}
              >
                Play Top Chart
              </button>
            </div>
          )}
        </section>
      )}

      {/* Explore Genre Moods Rail when in Explore mode */}
      {!isRanksMode && fullTracks.length > 0 && (
        <section className="sn-oled-section">
          <div>
            <h2 className="sn-oled-section__title">Trending Worldwide</h2>
            <p className="sn-oled-section__eyebrow">100% FULL-LENGTH · ZERO PREVIEWS</p>
          </div>
          <div className="sn-oled-rail">
            {fullTracks.slice(0, 10).map((item, idx) => (
              <button
                key={item.id}
                type="button"
                className="sn-oled-square-card"
                onClick={() => {
                  androidBridge.haptic();
                  setQueue(fullTracks, idx, true);
                }}
              >
                <div className="sn-oled-square-card__art">
                  <Artwork src={item.artworkPath} alt={item.title} size={168} />
                </div>
                <span className="sn-oled-square-caption">{item.title}</span>
                <span className="sn-oled-square-sub">{item.artistName}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Region Selector Strip (Defaults to Sri Lanka + Global + India + UK + Japan + Korea) */}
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

      {/* View Switcher */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <Tabs<ChartTab>
          layoutId="charts-view-tabs"
          value={tab}
          onChange={setTab}
          ariaLabel="Chart sections"
          options={[
            { id: 'top100', label: `Top Songs${topSongs.length ? ` (${topSongs.length})` : ''}` },
            { id: 'albums', label: `Albums${topAlbums.length ? ` (${topAlbums.length})` : ''}` },
            { id: 'wrapped', label: 'Your Stats' },
          ]}
        />
        {tab === 'top100' && topSongs.length > 0 && (
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Play size={13} fill="currentColor" strokeWidth={0} />}
            onClick={() => handlePlayTop100(0)}
          >
            Play All
          </Button>
        )}
      </div>

      {/* Ranked Full-Length Songs Leaderboard */}
      {tab === 'top100' && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {loading && topSongs.length === 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} aria-label="Loading Top 100 chart">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '6px 4px' }}>
                  <Skeleton width={26} height={18} />
                  <Skeleton width={50} height={50} />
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
              description="Connect to the internet to load live full-length regional and global charts."
            />
          ) : (
            topSongs.map((song, idx) => {
              const isActive = currentTrack?.id === song.id;
              const isTop3 = song.rank <= 3;
              return (
                <motion.button
                  key={song.id}
                  type="button"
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
                    size={50}
                    eager={idx < 10}
                  />
                  <div className="sn-chart-row__meta">
                    <span className="sn-chart-row__title">{song.title}</span>
                    <span className="sn-chart-row__sub">
                      {song.artistName}
                      {song.durationMs > 0 ? ` · ${formatDuration(song.durationMs)}` : ''}
                    </span>
                  </div>
                  {isActive && status === 'playing' && (
                    <span className="sn-eq-bars" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                      <span />
                    </span>
                  )}
                </motion.button>
              );
            })
          )}
        </section>
      )}

      {/* Top Albums */}
      {tab === 'albums' && (
        <section>
          {topAlbums.length === 0 && !loading ? (
            <EmptyState
              icon={<Disc3 size={28} />}
              title="No albums loaded"
              description="Switch region or search for any album."
            />
          ) : (
            <div className="sn-cat-cards-grid">
              {topAlbums.map((al) => (
                <button
                  key={al.id}
                  type="button"
                  className="sn-oled-square-card"
                  style={{ width: '100%' }}
                  onClick={() => navigate('search', { query: `${al.title} ${al.artistName}` })}
                >
                  <div className="sn-oled-square-card__art" style={{ width: '100%', height: 'auto', aspectRatio: '1 / 1' }}>
                    <Artwork src={al.artworkLarge ?? al.artworkThumb} alt={al.title} size={168} />
                  </div>
                  <span className="sn-oled-square-caption">
                    #{al.rank} {al.title}
                  </span>
                  <span className="sn-oled-square-sub">{al.artistName}</span>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Listening Wrapped Stats */}
      {tab === 'wrapped' && (
        <section className="sn-ios-card">
          <div className="sn-ios-row">
            <span className="sn-ios-badge" style={{ backgroundColor: '#FA2D48' }}>
              <Flame size={16} />
            </span>
            <div className="sn-ios-row__body">
              <span className="sn-ios-row__title">Top Artist</span>
              <span className="sn-ios-row__desc">{wrappedStats.topArtist}</span>
            </div>
          </div>
          <div className="sn-ios-row">
            <span className="sn-ios-badge" style={{ backgroundColor: '#8B5CF6' }}>
              <Sparkles size={16} />
            </span>
            <div className="sn-ios-row__body">
              <span className="sn-ios-row__title">Total Listening Plays</span>
              <span className="sn-ios-row__desc">{wrappedStats.totalPlays} full songs played</span>
            </div>
          </div>
          <div className="sn-ios-row">
            <span className="sn-ios-badge" style={{ backgroundColor: '#10B981' }}>
              <Disc3 size={16} />
            </span>
            <div className="sn-ios-row__body">
              <span className="sn-ios-row__title">Songs on This Phone</span>
              <span className="sn-ios-row__desc">{wrappedStats.deviceSongs} lossless / local tracks</span>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
