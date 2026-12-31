import { useShallow } from 'zustand/react/shallow';
import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Disc3, Flame, Play, Clock, TrendingUp, Trophy, User } from 'lucide-react';
import { Artwork } from '@/components/media/MediaPrimitives';
import { SegmentedControl, triggerLightHaptic } from '@/components/settings/SettingsPrimitives';
import { Button, EmptyState, Skeleton, Tabs } from '@/components/ui';
import { RollingNumber } from '@/components/ui/RollingNumber';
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
import { useListeningStatsStore } from '@/stores/listeningStatsStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { useNewYearStore } from '@/stores/newYearStore';
import { usePlayerStore } from '@/stores/playerStore';
import type { Track } from '@/types/domain';
import { formatDuration } from '@/utils/format';
import { SONORA_SPRING_SNAPPY, useMotionSafe } from '@/utils/motion';

type ChartTab = 'top100' | 'albums' | 'wrapped';

export const DiscoverPage: React.FC = () => {
  const current = useNavigationStore((s) => s.current);
  const navigate = useNavigationStore((s) => s.navigate);
  const { tracks, recentlyPlayed } = useLibraryStore();
  const stats = useListeningStatsStore();
  const { currentTrack, status, setQueue } = usePlayerStore(
    useShallow((s) => ({ currentTrack: s.currentTrack, status: s.status, setQueue: s.setQueue }))
  );
  const motionSafe = useMotionSafe();

  const isRanksMode = current.entityId === 'ranks';

  const [region, setRegion] = useState<ChartRegion>('lk');
  const [tab, setTab] = useState<ChartTab>(isRanksMode ? 'wrapped' : 'top100');

  const [topSongs, setTopSongs] = useState<ChartSong[]>([]);
  const [topAlbums, setTopAlbums] = useState<ChartAlbum[]>([]);
  const [fullTracks, setFullTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    stats.hydrate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setTab(isRanksMode ? 'wrapped' : 'top100');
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
    const dbPlays = stats.totalPlays;
    const totalPlays = dbPlays > 0 ? dbPlays : tracks.reduce((acc, t) => acc + (t.playCount || 0), 0) + recentlyPlayed.length;
    const totalMinutes = Math.round(stats.totalListenedMs / 60_000);
    const likedCount = tracks.filter((t) => t.liked).length;
    const topArtist =
      stats.topArtists[0]?.artistName ??
      (() => {
        const m = new Map<string, number>();
        for (const t of [...recentlyPlayed, ...tracks]) {
          m.set(t.artistName, (m.get(t.artistName) ?? 0) + Math.max(1, t.playCount));
        }
        return Array.from(m.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Start listening';
      })();
    return { totalPlays, totalMinutes, likedCount, topArtist, deviceSongs: tracks.length };
  }, [stats.totalPlays, stats.totalListenedMs, stats.topArtists, tracks, recentlyPlayed]);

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
          <div className="sn-oled-banner-card__actions" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {topSongs.length > 0 && (
              <button
                type="button"
                className="sn-oled-white-pill"
                onClick={() => handlePlayTop100(0)}
              >
                Play Top Chart
              </button>
            )}
            <button
              type="button"
              className="sn-ny-btn sn-ny-btn--gold"
              onClick={() => {
                androidBridge.haptic();
                useNewYearStore.getState().openReplayDeck();
              }}
            >
              <Clock size={14} />
              <span>2026 Replay</span>
            </button>
          </div>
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

      {/* Listening Insights (Mini-Wrapped) Dashboard backed by Room DB */}
      {tab === 'wrapped' && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 16 }} aria-label="Listening Insights">
          <SegmentedControl<'7' | '30' | '0'>
            ariaLabel="Stats timeframe"
            options={[
              { value: '7', label: '7 Days' },
              { value: '30', label: '30 Days' },
              { value: '0', label: 'All Time' },
            ]}
            value={String(stats.windowDays) as '7' | '30' | '0'}
            onChange={(days) => {
              triggerLightHaptic();
              stats.setWindowDays(Number(days) as 0 | 7 | 30);
            }}
          />

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(136px, 1fr))', gap: 10 }}>
            <div className="sn-ios-card" style={{ padding: 14 }}>
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Listening Time</span>
              <div className="sn-tabular" style={{ fontSize: 24, fontWeight: 700, color: '#FFFFFF', marginTop: 4 }}>
                <RollingNumber value={wrappedStats.totalMinutes} />{' '}
                <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)' }}>min</span>
              </div>
            </div>
            <div className="sn-ios-card" style={{ padding: 14 }}>
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Total Streams</span>
              <div className="sn-tabular" style={{ fontSize: 24, fontWeight: 700, color: '#FFFFFF', marginTop: 4 }}>
                <RollingNumber value={wrappedStats.totalPlays} />
              </div>
            </div>
            <div className="sn-ios-card" style={{ padding: 14 }}>
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Listening Streak</span>
              <div className="sn-tabular" style={{ fontSize: 24, fontWeight: 700, color: '#0A84FF', marginTop: 4 }}>
                <RollingNumber value={stats.streakDays} />{' '}
                <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)' }}>
                  {stats.streakDays === 1 ? 'day' : 'days'}
                </span>
              </div>
            </div>
            <div className="sn-ios-card" style={{ padding: 14 }}>
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Top Artist</span>
              <div style={{ fontSize: 16, fontWeight: 700, color: '#FFFFFF', marginTop: 6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {wrappedStats.topArtist}
              </div>
            </div>
          </div>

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
              <span className="sn-ios-badge" style={{ backgroundColor: '#0A84FF' }}>
                <Clock size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Total Listening Plays</span>
                <span className="sn-ios-row__desc sn-tabular">{wrappedStats.totalPlays} plays · {wrappedStats.totalMinutes} minutes tracked</span>
              </div>
            </div>
            <div className="sn-ios-row">
              <span className="sn-ios-badge" style={{ backgroundColor: '#30D158' }}>
                <Disc3 size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Songs on This Phone</span>
                <span className="sn-ios-row__desc sn-tabular">{wrappedStats.deviceSongs} lossless / local tracks</span>
              </div>
            </div>
          </section>

          {stats.topTracks.length > 0 && (() => {
            const maxTrackPlays = Math.max(1, ...stats.topTracks.map((x) => x.playCount));
            return (
              <section className="sn-oled-section">
                <h2 className="sn-oled-section__title">Top Tracks</h2>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {stats.topTracks.slice(0, 10).map((t, i) => {
                    const sharePct = Math.max(8, Math.round((t.playCount / maxTrackPlays) * 100));
                    return (
                      <div key={t.trackId} className="sn-chart-row" style={{ borderRadius: 12, paddingRight: 10 }}>
                        <span className={`sn-chart-row__rank sn-tabular ${i < 3 ? 'sn-chart-row__rank--top' : ''}`.trim()}>
                          {String(i + 1).padStart(2, '0')}
                        </span>
                        <Artwork src={t.artworkUrl} alt={t.title} size={46} />
                        <div className="sn-chart-row__meta" style={{ gap: 4 }}>
                          <span className="sn-chart-row__title">{t.title}</span>
                          <span className="sn-chart-row__sub sn-tabular">
                            {t.artistName} · {t.playCount} {t.playCount === 1 ? 'play' : 'plays'} · {Math.max(1, Math.round(t.totalListenedMs / 60_000))} min
                          </span>
                          <div
                            aria-hidden="true"
                            style={{
                              width: '100%',
                              height: 4,
                              borderRadius: 4,
                              backgroundColor: 'rgba(255,255,255,0.08)',
                              overflow: 'hidden',
                            }}
                          >
                            <div
                              data-play-share-bar="true"
                              style={{
                                width: `${sharePct}%`,
                                height: '100%',
                                borderRadius: 4,
                                backgroundColor: '#0A84FF',
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })()}

          {stats.topArtists.length > 0 && (() => {
            const maxArtistPlays = Math.max(1, ...stats.topArtists.map((x) => x.playCount));
            return (
              <section className="sn-oled-section">
                <h2 className="sn-oled-section__title">Top Artists</h2>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {stats.topArtists.slice(0, 10).map((a, i) => {
                    const sharePct = Math.max(8, Math.round((a.playCount / maxArtistPlays) * 100));
                    return (
                      <div key={a.artistName} className="sn-chart-row" style={{ borderRadius: 12, paddingRight: 10 }}>
                        <span className={`sn-chart-row__rank sn-tabular ${i < 3 ? 'sn-chart-row__rank--top' : ''}`.trim()}>
                          {String(i + 1).padStart(2, '0')}
                        </span>
                        <Artwork src={a.artworkUrl} alt={a.artistName} size={46} fallbackKind="artist" />
                        <div className="sn-chart-row__meta" style={{ gap: 4 }}>
                          <span className="sn-chart-row__title">{a.artistName}</span>
                          <span className="sn-chart-row__sub sn-tabular">
                            {a.playCount} plays · {Math.max(1, Math.round(a.totalListenedMs / 60_000))} min
                          </span>
                          <div
                            aria-hidden="true"
                            style={{
                              width: '100%',
                              height: 4,
                              borderRadius: 4,
                              backgroundColor: 'rgba(255,255,255,0.08)',
                              overflow: 'hidden',
                            }}
                          >
                            <div
                              style={{
                                width: `${sharePct}%`,
                                height: '100%',
                                borderRadius: 4,
                                backgroundColor: '#0A84FF',
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })()}
        </section>
      )}
    </div>
  );
};
