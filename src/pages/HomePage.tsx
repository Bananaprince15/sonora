import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Settings,
  User,
} from 'lucide-react';
import { SonoraLogo } from '@/components/brand/SonoraLogo';
import { AlbumDetailSheet } from '@/components/home/AlbumDetailSheet';
import { Artwork } from '@/components/media/MediaPrimitives';
import { NewYearCountdownCard } from '@/components/newyear/NewYearCountdownCard';
import { SegmentedControl, TactileButton, triggerLightHaptic } from '@/components/settings/SettingsPrimitives';
import { MarqueeText } from '@/components/ui';
import { DepthCarousel } from '@/components/ui/DepthCarousel';
import { androidBridge } from '@/services/androidBridge';
import {
  CHART_REGIONS,
  fetchBecauseYouPlayed,
  fetchHomeCharts,
  type ChartAlbum,
  type ChartSong,
  type HomeChartsData,
} from '@/services/homeCharts';
import {
  getAllConfiguredServerUrls,
  matchAndResolveOfficialTrack,
  officialTrackToDomain,
} from '@/services/remoteApi';
import { useListeningStatsStore } from '@/stores/listeningStatsStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import { type ChartRegion, useUiStore } from '@/stores/uiStore';
import type { Track } from '@/types/domain';
import { getTimeGreeting } from '@/utils/format';
import {
  SONORA_SPRING_SNAPPY,
  useMotionSafe,
} from '@/utils/motion';

function chartSongToCatalog(song: ChartSong) {
  return {
    id: song.id,
    title: song.title,
    artist: song.artist,
    album: song.album || song.title,
    durationMs: song.durationMs,
    artworkUrl: song.artworkUrl,
    releaseYear: song.releaseDate ? Number(song.releaseDate.slice(0, 4)) || null : null,
    genre: song.genre,
    previewUrl: null,
  };
}

function chartSongToPreviewDomain(song: ChartSong): Track {
  return {
    id: song.id,
    providerId: 'remote_api',
    title: song.title,
    artistName: song.artist,
    albumTitle: song.album || song.title,
    discNumber: 1,
    durationMs: song.durationMs,
    fullDurationMs: song.durationMs,
    releaseYear: song.releaseDate ? Number(song.releaseDate.slice(0, 4)) || null : null,
    genre: song.genre,
    artworkPath: song.artworkUrl,
    sourceUri: song.id,
    liked: false,
    playCount: 0,
    dateAdded: new Date().toISOString(),
  };
}

export const HomePage: React.FC = () => {
  const navigate = useNavigationStore((s) => s.navigate);
  const { setQueue, addToQueue, currentTrack } = usePlayerStore();
  const { chartRegion, hideDjRemixes, updateUiPrefs, pushToast } = useUiStore();
  const { recentEvents, topArtists, jumpBackIn, hydrate: hydrateStats } = useListeningStatsStore();
  const motionSafe = useMotionSafe();

  const [charts, setCharts] = useState<HomeChartsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [bypAlbums, setBypAlbums] = useState<ChartAlbum[]>([]);
  const [selectedAlbum, setSelectedAlbum] = useState<ChartAlbum | null>(null);
  const [resolvingSongId, setResolvingSongId] = useState<string | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);

  const greeting = getTimeGreeting();

  const loadCharts = useCallback(
    async (region: ChartRegion, cleanFilter: boolean, forceRefresh = false) => {
      setLoading(true);
      setError(null);
      try {
        const data = await fetchHomeCharts(region, cleanFilter, forceRefresh);
        setCharts(data);
        if (data.albums.length === 0 && data.songs.length === 0) {
          setError('Unable to load official charts right now. Pull down or tap Retry.');
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load official charts.');
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    hydrateStats();
  }, [hydrateStats]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void fetchHomeCharts(chartRegion, hideDjRemixes, false)
      .then((data) => {
        if (!active) return;
        setCharts(data);
        if (data.albums.length === 0 && data.songs.length === 0) {
          setError('Unable to load official charts right now. Pull down or tap Retry.');
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load official charts.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [chartRegion, hideDjRemixes]);

  // Listen to MobileLayout pull-to-refresh gesture
  useEffect(() => {
    const onPullRefresh = () => {
      hydrateStats();
      void loadCharts(chartRegion, hideDjRemixes, true);
    };
    window.addEventListener('sonora:pull-refresh', onPullRefresh);
    return () => window.removeEventListener('sonora:pull-refresh', onPullRefresh);
  }, [chartRegion, hideDjRemixes, hydrateStats, loadCharts]);

  // Personalized "Because You Played" albums from local Room DB history
  const topArtistNames = useMemo(() => {
    const recentArtistList = recentEvents.map((e) => e.artistName);
    const rankedArtistList = topArtists.map((a) => a.artistName);
    return Array.from(new Set([...recentArtistList, ...rankedArtistList])).filter(Boolean).slice(0, 3);
  }, [recentEvents, topArtists]);

  const topArtistsKey = topArtistNames.join('|');

  useEffect(() => {
    if (!topArtistsKey) {
      setBypAlbums([]);
      return;
    }
    let active = true;
    void fetchBecauseYouPlayed(topArtistNames, hideDjRemixes).then((items) => {
      if (active) setBypAlbums(items);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topArtistsKey, hideDjRemixes]);

  const topAlbums = useMemo(() => charts?.albums.slice(0, 12) ?? [], [charts]);
  const popularReleases = useMemo(() => {
    if (!charts || charts.albums.length <= 10) return [];
    return charts.albums.slice(10, 20);
  }, [charts]);

  // Group Top Songs into horizontal snap columns of 4 ranked rows each
  const topSongColumns = useMemo(() => {
    const songs = charts?.songs.slice(0, 16) ?? [];
    const cols: { songs: ChartSong[]; startIndex: number }[] = [];
    for (let i = 0; i < songs.length; i += 4) {
      cols.push({ songs: songs.slice(i, i + 4), startIndex: i });
    }
    return cols;
  }, [charts]);

  const handlePlayChartSong = async (song: ChartSong) => {
    triggerLightHaptic();
    if (!androidBridge.isAndroid() && getAllConfiguredServerUrls().length === 0) {
      setStreamError('No Server URL configured. Open Settings to enable full-length playback.');
      pushToast({
        tone: 'warning',
        title: 'Server URL needed',
        description: 'Open Settings → Music Source & Failover to connect your server.',
      });
      return;
    }
    setResolvingSongId(song.id);
    setStreamError(null);
    try {
      const cat = chartSongToCatalog(song);
      const res = await matchAndResolveOfficialTrack(cat);
      if (res.ok && res.stream?.url) {
        const domain = officialTrackToDomain(cat, res.stream, res.matchedTrackId, res.fallbackStreams);
        setQueue([domain], 0, true);
        pushToast({
          tone: 'success',
          title: `Playing ${song.title}`,
          description: res.matchedChannel ?? song.artist,
        });
      } else {
        const msg = res.error ?? 'Could not match an official audio stream.';
        setStreamError(msg);
        usePlayerStore.getState().showFailedTrack(
          officialTrackToDomain(cat, { url: '', mimeType: null, bitrateKbps: null, codec: null }),
          msg
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Playback failed.';
      setStreamError(msg);
    } finally {
      setResolvingSongId(null);
    }
  };

  const regionLabel = CHART_REGIONS.find((r) => r.value === chartRegion)?.label ?? 'Global';

  return (
    <div className="sn-oled-page">
      {/* Header */}
      <div className="sn-oled-hero-header">
        <div className="sn-oled-hero-header__left">
          <SonoraLogo size={18} mutedWordmark />
          <h1 className="sn-oled-display-title">{greeting}</h1>
        </div>
        <button
          type="button"
          className="sn-oled-avatar-btn sn-tactile-btn"
          aria-label="Open Settings"
          onClick={() => {
            androidBridge.haptic();
            navigate('settings-general');
          }}
          style={{ width: 42, height: 42, borderRadius: 12 }}
        >
          <User size={18} />
        </button>
      </div>

      {/* Sliding Chart Region Segmented Control synced with Settings → Home Feed */}
      <SegmentedControl<ChartRegion>
        ariaLabel="Chart region"
        options={CHART_REGIONS}
        value={chartRegion}
        onChange={(nextRegion) => updateUiPrefs({ chartRegion: nextRegion })}
      />

      {/* New Year 2027 Countdown Bento Card (auto-active Dec 30, 2026 - Jan 3, 2027) */}
      <NewYearCountdownCard />

      {streamError && (
        <div
          role="alert"
          style={{
            padding: '11px 14px',
            borderRadius: 12,
            backgroundColor: 'rgba(255,69,58,0.12)',
            border: '1px solid rgba(255,69,58,0.28)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            fontSize: 13,
            color: '#FF6961',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <AlertCircle size={15} style={{ flexShrink: 0 }} />
            <span>{streamError}</span>
          </div>
          {streamError.includes('Settings') && (
            <TactileButton
              variant="glass"
              size="sm"
              leftIcon={<Settings size={13} />}
              onClick={() => navigate('settings-general')}
            >
              Settings
            </TactileButton>
          )}
        </div>
      )}

      {/* Smooth Crossfade Between Region Chart Feeds */}
      <AnimatePresence mode="wait">
        <motion.div
          key={`${chartRegion}-${hideDjRemixes ? 'clean' : 'all'}`}
          initial={motionSafe ? { opacity: 0, y: 6 } : undefined}
          animate={motionSafe ? { opacity: 1, y: 0 } : undefined}
          exit={motionSafe ? { opacity: 0, y: -4 } : undefined}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          style={{ display: 'flex', flexDirection: 'column', gap: 26 }}
        >
          {/* Error State */}
          {!loading && error && topAlbums.length === 0 && topSongColumns.length === 0 && (
            <section
              style={{
                padding: '20px 16px',
                borderRadius: 16,
                backgroundColor: '#141418',
                border: '1px solid rgba(255,255,255,0.1)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: 12,
              }}
            >
              <div style={{ fontSize: 14, color: 'var(--text-secondary)' }}>{error}</div>
              <TactileButton
                variant="primary"
                size="sm"
                leftIcon={<RefreshCw size={14} />}
                onClick={() => void loadCharts(chartRegion, hideDjRemixes, true)}
              >
                Retry Charts
              </TactileButton>
            </section>
          )}

          {/* Top Albums */}
          <section className="sn-oled-section" aria-label="Top Albums">
            <div className="sn-oled-section__row">
              <div>
                <h2 className="sn-oled-section__title" style={{ letterSpacing: '-0.03em' }}>
                  Top Albums
                </h2>
                <p className="sn-oled-section__eyebrow">
                  {regionLabel} · Official Chart
                  {charts?.blendedWith && charts.blendedWith.length > 0 ? ' + Global Mix' : ''}
                </p>
              </div>
              {loading && <Loader2 size={16} className="sn-spin" color="#0A84FF" />}
            </div>

            {loading && topAlbums.length === 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="sn-shimmer-card" style={{ width: '100%', height: 108, borderRadius: 16 }} />
                <div className="sn-oled-rail">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="sn-chart-album-card" style={{ pointerEvents: 'none' }}>
                      <div className="sn-shimmer-card" style={{ width: 156, height: 156 }} />
                      <div className="sn-shimmer-card" style={{ width: '82%', height: 14 }} />
                      <div className="sn-shimmer-card" style={{ width: '58%', height: 12 }} />
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {topAlbums[0] && (
                  <motion.button
                    type="button"
                    data-featured-hero="true"
                    className="sn-home-featured-hero"
                    initial={motionSafe ? { opacity: 0, y: 12, scale: 0.985 } : undefined}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    whileTap={motionSafe ? { scale: 0.975 } : undefined}
                    transition={SONORA_SPRING_SNAPPY}
                    onClick={() => {
                      triggerLightHaptic();
                      setSelectedAlbum(topAlbums[0]!);
                    }}
                  >
                    <div className="sn-home-featured-hero__art">
                      <Artwork src={topAlbums[0].artworkUrl} alt={topAlbums[0].title} size={84} />
                    </div>
                    <div className="sn-home-featured-hero__body">
                      <span className="sn-home-featured-hero__badge">#1 TOP ALBUM</span>
                      <MarqueeText
                        text={topAlbums[0].title}
                        className="sn-home-featured-hero__title"
                      />
                      <span className="sn-home-featured-hero__artist">
                        {topAlbums[0].artist}
                      </span>
                    </div>
                    <span className="sn-home-featured-hero__play" aria-hidden="true">
                      <Play size={18} fill="#FFFFFF" strokeWidth={0} style={{ marginLeft: 2 }} />
                    </span>
                  </motion.button>
                )}

                <DepthCarousel className="sn-oled-rail" ariaLabel="Top Albums">
                  {topAlbums.slice(1).map((album, idx) => (
                    <motion.button
                      key={album.id}
                      type="button"
                      initial={motionSafe ? { opacity: 0, y: 10 } : undefined}
                      animate={{ opacity: 1, y: 0 }}
                      whileTap={motionSafe ? { scale: 0.96 } : undefined}
                      transition={{ ...SONORA_SPRING_SNAPPY, delay: Math.min(0.24, idx * 0.03) }}
                      className="sn-chart-album-card sn-chart-album-card--glass"
                      onClick={() => {
                        triggerLightHaptic();
                        setSelectedAlbum(album);
                      }}
                    >
                      <div className="sn-chart-album-card__art">
                        <Artwork src={album.artworkUrl} alt={album.title} size={140} />
                        <span className="sn-chart-rank-badge">#{idx + 2}</span>
                      </div>
                      <span className="sn-oled-square-caption" style={{ fontSize: 14 }}>
                        {album.title}
                      </span>
                      <span className="sn-oled-square-sub">{album.artist}</span>
                    </motion.button>
                  ))}
                </DepthCarousel>
              </>
            )}
          </section>

          {/* Jump Back In — Real Play History Rail */}
          {jumpBackIn.length > 0 && (
            <section className="sn-oled-section" aria-label="Jump Back In">
              <div>
                <h2 className="sn-oled-section__title" style={{ letterSpacing: '-0.03em' }}>
                  Jump Back In
                </h2>
                <p className="sn-oled-section__eyebrow">
                  Recently Listened
                </p>
              </div>
              <DepthCarousel className="sn-oled-rail" ariaLabel="Jump Back In">
                {jumpBackIn.slice(0, 10).map((ev) => (
                  <button
                    key={`jbi-${ev.trackId}`}
                    type="button"
                    className="sn-chart-album-card sn-chart-album-card--glass"
                    onClick={() => {
                      const isLocal =
                        ev.trackId.startsWith('local:') ||
                        ev.trackId.startsWith('content://') ||
                        ev.trackId.startsWith('file://');
                      if (isLocal) {
                        triggerLightHaptic();
                        setQueue(
                          [
                            {
                              id: ev.trackId,
                              providerId: 'local',
                              title: ev.title,
                              artistName: ev.artistName,
                              albumTitle: ev.albumTitle || 'Single',
                              discNumber: 1,
                              durationMs: ev.durationListenedMs || 0,
                              artworkPath: ev.artworkUrl ?? null,
                              sourceUri: ev.trackId,
                              liked: false,
                              playCount: 1,
                              dateAdded: new Date(ev.playedAtMs || Date.now()).toISOString(),
                            },
                          ],
                          0,
                          true
                        );
                      } else {
                        void handlePlayChartSong({
                          id: ev.trackId,
                          collectionId: null,
                          title: ev.title,
                          artist: ev.artistName,
                          album: ev.albumTitle || ev.title,
                          artworkUrl: ev.artworkUrl ?? null,
                          durationMs: ev.durationListenedMs || 0,
                          genre: null,
                          releaseDate: '',
                        });
                      }
                    }}
                  >
                    <div className="sn-chart-album-card__art">
                      <Artwork src={ev.artworkUrl} alt={ev.title} size={140} />
                    </div>
                    <span className="sn-oled-square-caption" style={{ fontSize: 14 }}>
                      {ev.title}
                    </span>
                    <span className="sn-oled-square-sub">{ev.artistName}</span>
                  </button>
                ))}
              </DepthCarousel>
            </section>
          )}

          {/* Top Songs / Top Lists */}
          <section className="sn-oled-section" aria-label="Top Songs">
            <div>
              <h2 className="sn-oled-section__title" style={{ letterSpacing: '-0.4px' }}>
                Top Songs
              </h2>
              <p className="sn-oled-section__eyebrow">
                {regionLabel} · Most Played Rankings
              </p>
            </div>

            {loading && topSongColumns.length === 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div className="sn-shimmer-card" style={{ width: 52, height: 52 }} />
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div className="sn-shimmer-card" style={{ width: '65%', height: 14 }} />
                      <div className="sn-shimmer-card" style={{ width: '40%', height: 12 }} />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="sn-song-mix-rail">
                {topSongColumns.map((col, cIdx) => (
                  <div key={cIdx} className="sn-song-mix-col">
                    {col.songs.map((song, rIdx) => {
                      const rank = col.startIndex + rIdx + 1;
                      const isActive = currentTrack?.id === song.id;
                      const isBusy = resolvingSongId === song.id;
                      return (
                        <div
                          key={song.id}
                          className={`sn-song-mix-row sn-tactile-row ${isActive ? 'sn-song-mix-row--active' : ''}`.trim()}
                        >
                          <button
                            type="button"
                            className="sn-song-mix-row__main"
                            disabled={resolvingSongId !== null}
                            onClick={() => void handlePlayChartSong(song)}
                          >
                            <span
                              className={`sn-chart-song-rank ${rank <= 3 ? 'sn-chart-song-rank--top' : ''}`.trim()}
                            >
                              {isBusy ? <Loader2 size={14} className="sn-spin" /> : rank}
                            </span>
                            <Artwork src={song.artworkUrl} alt={song.title} size={52} />
                            <div className="sn-song-mix-row__meta">
                              <span className="sn-song-mix-row__title">{song.title}</span>
                              <span className="sn-song-mix-row__artist">{song.artist}</span>
                            </div>
                          </button>
                          <button
                            type="button"
                            className="sn-more-pill"
                            aria-label={`Queue ${song.title}`}
                            onClick={() => {
                              triggerLightHaptic();
                              addToQueue(chartSongToPreviewDomain(song));
                              pushToast({
                                tone: 'info',
                                iconKind: 'queue',
                                artworkUrl: song.artworkUrl,
                                title: 'Added to queue',
                                description: song.title,
                              });
                            }}
                          >
                            <Plus size={16} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Personalized Because You Played (shown once local listening history exists) */}
          {bypAlbums.length > 0 && (
            <section className="sn-oled-section" aria-label="Because You Played">
              <div>
                <h2 className="sn-oled-section__title" style={{ letterSpacing: '-0.4px' }}>
                  Because You Played
                </h2>
                <p className="sn-oled-section__eyebrow">
                  {topArtistNames.join(' · ')}
                </p>
              </div>
              <DepthCarousel className="sn-oled-rail" ariaLabel="Because You Played">
                {bypAlbums.map((album) => (
                  <button
                    key={`byp-${album.id}`}
                    type="button"
                    className="sn-chart-album-card sn-chart-album-card--glass"
                    onClick={() => {
                      triggerLightHaptic();
                      setSelectedAlbum(album);
                    }}
                  >
                    <div className="sn-chart-album-card__art">
                      <Artwork src={album.artworkUrl} alt={album.title} size={140} />
                    </div>
                    <span className="sn-oled-square-caption" style={{ fontSize: 14 }}>
                      {album.title}
                    </span>
                    <span className="sn-oled-square-sub">{album.artist}</span>
                  </button>
                ))}
              </DepthCarousel>
            </section>
          )}

          {/* Popular Releases (Curated Tail Slice of Official Charts) */}
          {popularReleases.length > 0 && (
            <section className="sn-oled-section" aria-label="Popular Releases">
              <div>
                <h2 className="sn-oled-section__title" style={{ letterSpacing: '-0.03em' }}>
                  Popular Releases
                </h2>
                <p className="sn-oled-section__eyebrow">
                  Trending Across {regionLabel}
                </p>
              </div>
              <DepthCarousel className="sn-oled-rail" ariaLabel="Popular Releases">
                {popularReleases.map((album) => (
                  <button
                    key={`pop-${album.id}`}
                    type="button"
                    className="sn-chart-album-card sn-chart-album-card--glass"
                    onClick={() => {
                      triggerLightHaptic();
                      setSelectedAlbum(album);
                    }}
                  >
                    <div className="sn-chart-album-card__art">
                      <Artwork src={album.artworkUrl} alt={album.title} size={140} />
                    </div>
                    <span className="sn-oled-square-caption" style={{ fontSize: 14 }}>
                      {album.title}
                    </span>
                    <span className="sn-oled-square-sub">{album.artist}</span>
                  </button>
                ))}
              </DepthCarousel>
            </section>
          )}
        </motion.div>
      </AnimatePresence>

      {/* Spring-Animated Official Album Detail Sheet */}
      <AlbumDetailSheet album={selectedAlbum} onClose={() => setSelectedAlbum(null)} />
    </div>
  );
};
