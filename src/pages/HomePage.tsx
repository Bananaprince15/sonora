import { useShallow } from 'zustand/react/shallow';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  Brain,
  Coffee,
  Dumbbell,
  Loader2,
  Moon,
  Music,
  Play,
  Plus,
  RefreshCw,
  Settings,
  Shuffle,
  Clock,
  Trophy,
  Zap,
} from 'lucide-react';
import { SonoraLogo } from '@/components/brand/SonoraLogo';
import { AlbumDetailSheet } from '@/components/home/AlbumDetailSheet';
import {
  HomeContextSheet,
  type HomeContextTarget,
} from '@/components/home/HomeContextSheet';
import { ActiveLevelBars } from '@/components/media/ActiveLevelBars';
import { Artwork } from '@/components/media/MediaPrimitives';
import { SwipeableTrackRow } from '@/components/media/SwipeableTrackRow';
import { NewYearCountdownCard } from '@/components/newyear/NewYearCountdownCard';
import { SegmentedControl, TactileButton, triggerLightHaptic } from '@/components/settings/SettingsPrimitives';
import { MarqueeText } from '@/components/ui';
import { DepthCarousel } from '@/components/ui/DepthCarousel';
import { androidBridge } from '@/services/androidBridge';
import {
  CHART_REGIONS,
  fetchBecauseYouPlayed,
  fetchHomeCharts,
  getCachedHomeCharts,
  fetchMadeFromYourPlays,
  fetchMoreLikeTrack,
  fetchOfficialAlbumDetail,
  type ChartAlbum,
  type ChartSong,
  type HomeChartsData,
  type PersonalizedSeedTrack,
} from '@/services/homeCharts';
import {
  getAllConfiguredServerUrls,
  getConfiguredServerUrl,
  matchAndResolveOfficialTrack,
  officialTrackToDomain,
} from '@/services/remoteApi';
import { fetchVibeMixTracks, VIBE_PRESETS, type VibeIconName } from '@/services/vibeMixes';
import { useContextPreviewStore } from '@/stores/contextPreviewStore';
import { useLibraryOrgStore } from '@/stores/libraryOrgStore';
import { useLibraryStore } from '@/stores/libraryStore';
import { useListeningStatsStore } from '@/stores/listeningStatsStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { useNewYearStore } from '@/stores/newYearStore';
import { usePlayerStore } from '@/stores/playerStore';
import { type ChartRegion, useUiStore } from '@/stores/uiStore';
import type { Track } from '@/types/domain';
import { getTimeGreeting } from '@/utils/format';
import { SONORA_SPRING_SNAPPY, useMotionSafe } from '@/utils/motion';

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

function renderVibeIcon(name: VibeIconName) {
  switch (name) {
    case 'brain':
      return <Brain size={17} />;
    case 'moon':
      return <Moon size={17} />;
    case 'coffee':
      return <Coffee size={17} />;
    case 'dumbbell':
      return <Dumbbell size={17} />;
    case 'music':
      return <Music size={17} />;
    case 'zap':
      return <Zap size={17} />;
  }
}

const EqBars3: React.FC = () => (
  <span className="sn-eq-bars-3" aria-label="Now playing">
    <span />
    <span />
    <span />
  </span>
);

interface QuickResumeTile {
  key: string;
  title: string;
  subtitle: string;
  artworkUrl?: string | null;
  trackId?: string;
  kind: 'event' | 'liked_song' | 'liked_collection' | 'pin' | 'album';
  onPress: () => void;
}

export const HomePage: React.FC = React.memo(() => {
  const navigate = useNavigationStore((s) => s.navigate);
  const { setQueue, addToQueue, playNextInQueue, currentTrack, status } = usePlayerStore(
    useShallow((s) => ({ setQueue: s.setQueue, addToQueue: s.addToQueue, playNextInQueue: s.playNextInQueue, currentTrack: s.currentTrack, status: s.status }))
  );
  const { chartRegion, hideDjRemixes, offlineMode, updateUiPrefs, pushToast } = useUiStore(
    useShallow((s) => ({
      chartRegion: s.chartRegion,
      hideDjRemixes: s.hideDjRemixes,
      offlineMode: s.offlineMode,
      updateUiPrefs: s.updateUiPrefs,
      pushToast: s.pushToast,
    }))
  );
  const { recentEvents, topArtists, jumpBackIn, hydrate: hydrateStats } = useListeningStatsStore(
    useShallow((s) => ({
      recentEvents: s.recentEvents,
      topArtists: s.topArtists,
      jumpBackIn: s.jumpBackIn,
      hydrate: s.hydrate,
    }))
  );
  const likedSongs = useLibraryStore((s) => s.likedSongs);
  const pinned = useLibraryOrgStore((s) => s.pinned);
  const motionSafe = useMotionSafe();

  const [charts, setCharts] = useState<HomeChartsData | null>(() =>
    typeof window !== 'undefined' ? getCachedHomeCharts(chartRegion, hideDjRemixes) : null
  );
  const [loading, setLoading] = useState<boolean>(() =>
    typeof window !== 'undefined' ? !getCachedHomeCharts(chartRegion, hideDjRemixes) : true
  );
  const [error, setError] = useState<string | null>(null);
  const [bypAlbums, setBypAlbums] = useState<ChartAlbum[]>([]);
  const [madeForYou, setMadeForYou] = useState<{ subtitle: string; tracks: ChartSong[] }>({
    subtitle: '',
    tracks: [],
  });
  const [moreLikeSeed, setMoreLikeSeed] = useState<PersonalizedSeedTrack | null>(null);
  const [moreLikeTracks, setMoreLikeTracks] = useState<ChartSong[]>([]);
  const [refreshSeq, setRefreshSeq] = useState(0);
  const [selectedAlbum, setSelectedAlbum] = useState<ChartAlbum | null>(null);
  const [contextTarget, setContextTarget] = useState<HomeContextTarget | null>(null);
  const [resolvingSongId, setResolvingSongId] = useState<string | null>(null);
  const [quickPlayingAlbumId, setQuickPlayingAlbumId] = useState<string | null>(null);
  const [activeVibeId, setActiveVibeId] = useState<string | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);

  const longPressTimerRef = useRef<number | null>(null);
  const longPressFiredRef = useRef<boolean>(false);

  const clearLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearLongPress();
  }, [clearLongPress]);

  const makeLongPressProps = (target: HomeContextTarget) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== undefined && e.button !== 0) return;
      longPressFiredRef.current = false;
      clearLongPress();
      longPressTimerRef.current = window.setTimeout(() => {
        longPressFiredRef.current = true;
        androidBridge.triggerHaptic('heavy');
        setContextTarget(target);
      }, 420);
    },
    onPointerUp: clearLongPress,
    onPointerLeave: clearLongPress,
    onPointerCancel: clearLongPress,
    onPointerMove: clearLongPress,
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      clearLongPress();
      androidBridge.haptic();
      setContextTarget(target);
    },
  });

  const greeting = getTimeGreeting();
  const isEngineReady =
    androidBridge.getPlaybackMode() === 'on_device' || Boolean(getConfiguredServerUrl());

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
    if (offlineMode) {
      setLoading(false);
      return;
    }
    let active = true;
    const cached = getCachedHomeCharts(chartRegion, hideDjRemixes);
    if (cached) {
      setCharts(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);

    const runFetch = () => {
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
    };

    const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
    const delayMs = cached && !isJsdom ? 700 : 0;
    const timer = delayMs > 0 ? window.setTimeout(runFetch, delayMs) : null;
    if (!timer) runFetch();

    return () => {
      active = false;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [chartRegion, hideDjRemixes]);

  useEffect(() => {
    const onPullRefresh = () => {
      hydrateStats();
      setRefreshSeq((n) => n + 1);
      void loadCharts(chartRegion, hideDjRemixes, true);
    };
    window.addEventListener('sonora:pull-refresh', onPullRefresh);
    return () => window.removeEventListener('sonora:pull-refresh', onPullRefresh);
  }, [chartRegion, hideDjRemixes, hydrateStats, loadCharts]);

  const topArtistNames = useMemo(() => {
    const recentArtistList = recentEvents.map((e) => e.artistName);
    const rankedArtistList = topArtists.map((a) => a.artistName);
    const likedArtistList = likedSongs.map((s) => s.artistName);
    return Array.from(new Set([...recentArtistList, ...rankedArtistList, ...likedArtistList]))
      .map((a) => a.trim())
      .filter((a) => a && a.toLowerCase() !== 'unknown artist')
      .slice(0, 6);
  }, [recentEvents, topArtists, likedSongs]);

  const seedTracks = useMemo<PersonalizedSeedTrack[]>(() => {
    const seen = new Set<string>();
    const out: PersonalizedSeedTrack[] = [];
    for (const ev of recentEvents) {
      if (!ev.trackId || seen.has(ev.trackId)) continue;
      seen.add(ev.trackId);
      out.push({
        id: ev.trackId,
        title: ev.title,
        artistName: ev.artistName,
        artworkUrl: ev.artworkUrl ?? null,
        durationMs: ev.durationListenedMs || 0,
      });
      if (out.length >= 10) break;
    }
    for (const ls of likedSongs) {
      if (!ls.id || seen.has(ls.id)) continue;
      seen.add(ls.id);
      out.push({
        id: ls.id,
        title: ls.title,
        artistName: ls.artistName,
        artworkUrl: ls.artworkPath ?? null,
        durationMs: ls.durationMs || 0,
      });
      if (out.length >= 12) break;
    }
    return out;
  }, [recentEvents, likedSongs]);

  const topArtistsKey = topArtistNames.join('|');
  const seedKey = seedTracks.slice(0, 6).map((s) => s.id).join('|');

  useEffect(() => {
    if (offlineMode || (!topArtistsKey && !seedKey)) {
      setBypAlbums([]);
      setMadeForYou({ subtitle: '', tracks: [] });
      setMoreLikeSeed(null);
      setMoreLikeTracks([]);
      return;
    }
    let active = true;
    const forceRefresh = refreshSeq > 0;

    const runPersonalization = () => {
      if (!active) return;
      void fetchBecauseYouPlayed(topArtistNames, hideDjRemixes, undefined, forceRefresh).then((items) => {
        if (active) setBypAlbums(items);
      });

      if (seedTracks.length >= 3 || topArtistNames.length >= 2) {
        void fetchMadeFromYourPlays(seedTracks, topArtistNames, hideDjRemixes, forceRefresh).then(
          (res) => {
            if (active) setMadeForYou(res);
          }
        );

        const recentPool = seedTracks.slice(0, 5);
        if (recentPool.length > 0) {
          let nextIdx = 0;
          try {
            const storageKey = 'sonora.more_like_idx.v1';
            const prev = Number(window.localStorage.getItem(storageKey) ?? '-1');
            nextIdx = ((Number.isFinite(prev) ? prev : -1) + 1) % recentPool.length;
            window.localStorage.setItem(storageKey, String(nextIdx));
          } catch {
            nextIdx = refreshSeq % recentPool.length;
          }
          const chosenSeed = recentPool[nextIdx]!;
          setMoreLikeSeed(chosenSeed);
          void fetchMoreLikeTrack(chosenSeed, hideDjRemixes, 10).then((items) => {
            if (active) setMoreLikeTracks(items);
          });
        }
      } else {
        setMadeForYou({ subtitle: '', tracks: [] });
        setMoreLikeSeed(null);
        setMoreLikeTracks([]);
      }
    };

    const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
    const delayMs = !forceRefresh && !isJsdom ? 700 : 0;
    const timer = delayMs > 0 ? window.setTimeout(runPersonalization, delayMs) : null;
    if (!timer) runPersonalization();

    return () => {
      active = false;
      if (timer !== null) window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topArtistsKey, seedKey, hideDjRemixes, offlineMode, refreshSeq]);

  const topAlbums = useMemo(() => charts?.albums.slice(0, 12) ?? [], [charts]);
  const popularReleases = useMemo(() => {
    if (!charts || charts.albums.length <= 10) return [];
    return charts.albums.slice(10, 20);
  }, [charts]);

  const topSongColumns = useMemo(() => {
    const songs = charts?.songs.slice(0, 16) ?? [];
    const cols: { songs: ChartSong[]; startIndex: number }[] = [];
    for (let i = 0; i < songs.length; i += 4) {
      cols.push({ songs: songs.slice(i, i + 4), startIndex: i });
    }
    return cols;
  }, [charts]);

  const handlePlayChartSong = useCallback(
    async (song: ChartSong) => {
      triggerLightHaptic();
      if (!androidBridge.isAndroid() && getAllConfiguredServerUrls().length === 0) {
        setStreamError('No Server URL configured. Open Settings to enable full-length playback.');
        pushToast({
          tone: 'warning',
          title: 'Server URL needed',
          description: 'Open Settings → Sources & Advanced to connect your server.',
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
            artworkUrl: song.artworkUrl,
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
    },
    [pushToast, setQueue]
  );

  const handleQuickPlayAlbum = async (album: ChartAlbum) => {
    triggerLightHaptic();
    if (!androidBridge.isAndroid() && getAllConfiguredServerUrls().length === 0) {
      setSelectedAlbum(album);
      return;
    }
    setQuickPlayingAlbumId(album.collectionId);
    setStreamError(null);
    try {
      const detail = await fetchOfficialAlbumDetail(album.collectionId, album);
      const first = detail.tracks[0];
      if (!first) {
        setSelectedAlbum(album);
        return;
      }
      const res = await matchAndResolveOfficialTrack(first);
      if (res.ok && res.stream?.url) {
        const firstDomain = officialTrackToDomain(first, res.stream, res.matchedTrackId, res.fallbackStreams);
        const restDomains = detail.tracks.slice(1).map((t) =>
          officialTrackToDomain(t, { url: '', mimeType: null, bitrateKbps: null, codec: null })
        );
        setQueue([firstDomain, ...restDomains], 0, true);
        pushToast({
          tone: 'success',
          artworkUrl: album.artworkUrl,
          title: `Playing ${album.title}`,
          description: album.artist,
        });
      } else {
        setSelectedAlbum(album);
      }
    } catch {
      setSelectedAlbum(album);
    } finally {
      setQuickPlayingAlbumId(null);
    }
  };

  const handleLaunchVibeMix = async (vibeId: string, label: string) => {
    triggerLightHaptic();
    setActiveVibeId(vibeId);
    pushToast({
      tone: 'info',
      iconKind: 'queue',
      title: `Starting ${label} Mix`,
      description: 'Curating official tracks…',
    });
    try {
      const extraUserSeed =
        topArtistNames.length > 0
          ? topArtistNames[Math.floor(Math.random() * topArtistNames.length)]
          : null;
      const { tracks, error: vibeErr } = await fetchVibeMixTracks(vibeId, hideDjRemixes, {
        extraUserSeed,
        forceRefresh: true,
      });
      if (vibeErr || tracks.length === 0) {
        pushToast({
          tone: 'warning',
          title: `${label} Mix unavailable`,
          description: vibeErr ?? 'No matching tracks found right now.',
        });
        return;
      }
      const first = tracks[0]!;
      const restDomains = tracks.slice(1).map((t) =>
        officialTrackToDomain(t, { url: '', mimeType: null, bitrateKbps: null, codec: null })
      );
      if (!androidBridge.isAndroid() && getAllConfiguredServerUrls().length === 0) {
        navigate('search');
        pushToast({
          tone: 'warning',
          title: 'Server URL needed',
          description: 'Connect a server in Settings to stream Vibe Mixes.',
        });
        return;
      }
      const res = await matchAndResolveOfficialTrack(first);
      if (res.ok && res.stream?.url) {
        const firstDomain = officialTrackToDomain(first, res.stream, res.matchedTrackId, res.fallbackStreams);
        setQueue([firstDomain, ...restDomains], 0, true);
        pushToast({
          tone: 'success',
          artworkUrl: first.artworkUrl,
          title: `${label} Mix`,
          description: `${tracks.length} tracks queued`,
        });
      } else {
        setStreamError(res.error ?? `Could not start ${label} Mix.`);
      }
    } finally {
      setActiveVibeId(null);
    }
  };

  // Compact 2x2 "Jump Back In" tiles: history -> likedSongs -> pinned -> topAlbums fallback
  const quickResumeTiles = useMemo<QuickResumeTile[]>(() => {
    const out: QuickResumeTile[] = [];
    const seen = new Set<string>();

    const sourceHistory = jumpBackIn.length > 0 ? jumpBackIn : recentEvents;
    for (const ev of sourceHistory) {
      if (out.length >= 4) break;
      if (seen.has(ev.trackId)) continue;
      seen.add(ev.trackId);
      out.push({
        key: `jbi-${ev.trackId}`,
        title: ev.title,
        subtitle: ev.artistName,
        artworkUrl: ev.artworkUrl ?? null,
        trackId: ev.trackId,
        kind: 'event',
        onPress: () => {
          triggerLightHaptic();
          const isLocal =
            ev.trackId.startsWith('local:') ||
            ev.trackId.startsWith('content://') ||
            ev.trackId.startsWith('file://');
          if (isLocal) {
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
        },
      });
    }

    if (out.length < 4 && likedSongs.length > 0) {
      const likedKey = 'collection:liked_songs';
      if (!seen.has(likedKey)) {
        seen.add(likedKey);
        out.push({
          key: likedKey,
          title: 'Liked Songs',
          subtitle: `${likedSongs.length} saved`,
          artworkUrl: likedSongs[0]?.artworkPath ?? null,
          kind: 'liked_collection',
          onPress: () => {
            triggerLightHaptic();
            navigate('liked-songs');
          },
        });
      }
      for (const ls of likedSongs) {
        if (out.length >= 4) break;
        if (seen.has(ls.id)) continue;
        seen.add(ls.id);
        out.push({
          key: `like-${ls.id}`,
          title: ls.title,
          subtitle: ls.artistName,
          artworkUrl: ls.artworkPath ?? null,
          trackId: ls.id,
          kind: 'liked_song',
          onPress: () => {
            triggerLightHaptic();
            void handlePlayChartSong({
              id: ls.id,
              collectionId: ls.albumId ?? null,
              title: ls.title,
              artist: ls.artistName,
              album: ls.albumTitle || ls.title,
              artworkUrl: ls.artworkPath ?? null,
              durationMs: ls.durationMs || 0,
              genre: ls.genre ?? null,
              releaseDate: '',
            });
          },
        });
      }
    }

    for (const pin of pinned) {
      if (out.length >= 4) break;
      const pk = `pin:${pin.kind}:${pin.id}`;
      if (seen.has(pk) || seen.has(pin.id)) continue;
      seen.add(pk);
      out.push({
        key: pk,
        title: pin.title,
        subtitle: pin.subtitle || 'Pinned',
        artworkUrl: pin.artworkPath ?? null,
        kind: 'pin',
        onPress: () => {
          triggerLightHaptic();
          if (pin.kind === 'liked_songs') navigate('liked-songs');
          else if (pin.kind === 'playlist') navigate('playlist-detail', { entityId: pin.id });
          else if (pin.kind === 'album' && pin.collectionId) {
            setSelectedAlbum({
              id: pin.collectionId,
              collectionId: pin.collectionId,
              title: pin.title,
              artist: pin.subtitle,
              releaseDate: '',
              genre: null,
              artworkUrl: pin.artworkPath ?? null,
              trackCount: null,
            });
          } else {
            navigate('library');
          }
        },
      });
    }

    return out.slice(0, 4);
  }, [jumpBackIn, recentEvents, likedSongs, pinned, navigate, setQueue, handlePlayChartSong]);

  const regionLabel = CHART_REGIONS.find((r) => r.value === chartRegion)?.label ?? 'Global';

  const renderAlbumCard = (album: ChartAlbum, idx: number, showRank: boolean, keyPrefix: string) => {
    const isQuickBusy = quickPlayingAlbumId === album.collectionId;
    return (
      <div
        key={`${keyPrefix}-${album.id}`}
        className="sn-chart-album-card-wrap"
        {...makeLongPressProps({
          kind: 'album',
          id: album.id,
          title: album.title,
          subtitle: album.artist,
          artworkUrl: album.artworkUrl,
          album,
        })}
      >
        <motion.button
          type="button"
          initial={motionSafe ? { opacity: 0, y: 10 } : undefined}
          animate={{ opacity: 1, y: 0 }}
          whileTap={motionSafe ? { scale: 0.96 } : undefined}
          transition={{ ...SONORA_SPRING_SNAPPY, delay: Math.min(0.24, idx * 0.03) }}
          className="sn-chart-album-card sn-chart-album-card--glass"
          onClick={() => {
            if (longPressFiredRef.current) {
              longPressFiredRef.current = false;
              return;
            }
            triggerLightHaptic();
            setSelectedAlbum(album);
          }}
        >
          <div className="sn-chart-album-card__art">
            <Artwork src={album.artworkUrl} alt={album.title} size={140} />
            {showRank && <span className="sn-chart-rank-badge">#{idx + 2}</span>}
          </div>
          <span className="sn-oled-square-caption" style={{ fontSize: 14 }}>
            {album.title}
          </span>
          <span className="sn-oled-square-sub">{album.artist}</span>
        </motion.button>
        <button
          type="button"
          className="sn-album-quick-play"
          aria-label="Quick play album"
          title={`Play ${album.title}`}
          disabled={quickPlayingAlbumId !== null}
          onClick={(e) => {
            e.stopPropagation();
            void handleQuickPlayAlbum(album);
          }}
        >
          {isQuickBusy ? (
            <Loader2 size={14} className="sn-spin" />
          ) : (
            <Play size={14} fill="#FFFFFF" strokeWidth={0} style={{ marginLeft: 1 }} />
          )}
        </button>
      </div>
    );
  };

  return (
    <div className="sn-oled-page sn-home-page">
      {/* Cleaner Editorial Top Bar */}
      <div className="sn-oled-hero-header">
        <div className="sn-oled-hero-header__left">
          <SonoraLogo size={18} mutedWordmark />
          <h1 className="sn-oled-display-title" style={{ letterSpacing: '-0.03em' }}>
            {greeting}
          </h1>
        </div>
        <div className="sn-home-header-actions">
          <button
            type="button"
            className="sn-home-icon-btn sn-tactile-btn"
            aria-label="Open Ranks"
            title="Ranks"
            onClick={() => {
              androidBridge.triggerHaptic('tick');
              navigate('discover', { entityId: 'ranks' });
            }}
          >
            <Trophy size={16} />
          </button>
          <button
            type="button"
            className="sn-home-icon-btn sn-tactile-btn"
            aria-label="Open 2026 Replay"
            title="2026 Replay"
            onClick={() => {
              androidBridge.triggerHaptic('tick');
              useNewYearStore.getState().openReplayDeck();
            }}
          >
            <Clock size={16} color="#F5D08A" />
          </button>
          <button
            type="button"
            className="sn-home-icon-btn sn-tactile-btn"
            aria-label="Open Settings"
            title="Settings"
            onClick={() => {
              androidBridge.triggerHaptic('tick');
              navigate('settings-general');
            }}
          >
            <Settings size={17} />
            {isEngineReady && (
              <span
                className="sn-home-engine-dot"
                data-engine-ready-dot="true"
                aria-hidden="true"
              />
            )}
          </button>
        </div>
      </div>

      {/* Sliding Chart Region Segmented Control synced with Settings */}
      <SegmentedControl<ChartRegion>
        ariaLabel="Chart region"
        options={CHART_REGIONS}
        value={chartRegion}
        onChange={(nextRegion) => updateUiPrefs({ chartRegion: nextRegion })}
      />

      {/* New Year 2027 Countdown Bento Card (auto-active Dec 30, 2026 - Jan 3, 2027) */}
      <NewYearCountdownCard />

      {/* Compact 2x2 "Jump Back In" Quick-Resume Grid */}
      {quickResumeTiles.length > 0 && (
        <section aria-label="Jump Back In" className="sn-home-jbi-section">
          <div className="sn-home-jbi-grid" data-jump-back-grid="true">
            {quickResumeTiles.map((tile) => {
              const isTilePlaying = Boolean(
                tile.trackId && currentTrack?.id === tile.trackId && status === 'playing'
              );
              return (
                <motion.button
                  key={tile.key}
                  type="button"
                  whileTap={motionSafe ? { scale: 0.97 } : undefined}
                  transition={SONORA_SPRING_SNAPPY}
                  className={`sn-home-jbi-tile ${isTilePlaying ? 'sn-home-jbi-tile--active' : ''}`.trim()}
                  onClick={tile.onPress}
                >
                  <div className="sn-home-jbi-tile__art">
                    <Artwork
                      src={tile.artworkUrl}
                      alt={tile.title}
                      size={44}
                      fallbackKind={tile.kind === 'album' ? 'album' : 'track'}
                    />
                  </div>
                  <div className="sn-home-jbi-tile__meta">
                    <span className="sn-home-jbi-tile__title">{tile.title}</span>
                    <span className="sn-home-jbi-tile__sub">{tile.subtitle}</span>
                  </div>
                  {isTilePlaying && <EqBars3 />}
                </motion.button>
              );
            })}
          </div>
        </section>
      )}

      {/* Horizontal Mood & Vibe Quick-Start Strip (12px rounded-rectangle tiles, zero pills) */}
      <section aria-label="Mood and Vibe Mixes" className="sn-home-vibe-section">
        <div className="sn-home-vibe-strip" data-vibe-strip="true">
          {VIBE_PRESETS.map((vibe) => {
            const busy = activeVibeId === vibe.id;
            return (
              <motion.button
                key={vibe.id}
                type="button"
                whileTap={motionSafe ? { scale: 0.96 } : undefined}
                transition={SONORA_SPRING_SNAPPY}
                className={`sn-home-vibe-card ${busy ? 'sn-home-vibe-card--active' : ''}`.trim()}
                disabled={activeVibeId !== null}
                onClick={() => void handleLaunchVibeMix(vibe.id, vibe.label)}
              >
                <span
                  className="sn-home-vibe-card__icon"
                  style={{ color: vibe.accentHex }}
                >
                  {busy ? <Loader2 size={16} className="sn-spin" /> : renderVibeIcon(vibe.iconName)}
                </span>
                <span className="sn-home-vibe-card__text">
                  <span className="sn-home-vibe-card__label">{vibe.label}</span>
                  <span className="sn-home-vibe-card__sub">{vibe.subtitle}</span>
                </span>
              </motion.button>
            );
          })}
        </div>
      </section>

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
          style={{ display: 'flex', flexDirection: 'column', gap: 24 }}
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
                <h2 className="sn-oled-section__title" style={{ fontSize: 20, letterSpacing: '-0.03em' }}>
                  Top Albums
                </h2>
                <p className="sn-oled-section__eyebrow">
                  {regionLabel} · Official Chart
                  {charts?.blendedWith && charts.blendedWith.length > 0 ? ' + Global Mix' : ''}
                </p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {loading && <Loader2 size={15} className="sn-spin" color="#0A84FF" />}
                <button
                  type="button"
                  className="sn-home-see-all"
                  onClick={() => {
                    androidBridge.haptic();
                    navigate('discover', { entityId: 'explore' });
                  }}
                >
                  See All
                </button>
              </div>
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
                  <div
                    style={{ position: 'relative' }}
                    {...makeLongPressProps({
                      kind: 'album',
                      id: topAlbums[0].id,
                      title: topAlbums[0].title,
                      subtitle: topAlbums[0].artist,
                      artworkUrl: topAlbums[0].artworkUrl,
                      album: topAlbums[0],
                    })}
                  >
                    <motion.button
                      type="button"
                      data-featured-hero="true"
                      className="sn-home-featured-hero"
                      initial={motionSafe ? { opacity: 0, y: 12, scale: 0.985 } : undefined}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      whileTap={motionSafe ? { scale: 0.975 } : undefined}
                      transition={SONORA_SPRING_SNAPPY}
                      onClick={() => {
                        if (longPressFiredRef.current) {
                          longPressFiredRef.current = false;
                          return;
                        }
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
                  </div>
                )}

                <DepthCarousel className="sn-oled-rail" ariaLabel="Top Albums">
                  {topAlbums.slice(1).map((album, idx) =>
                    renderAlbumCard(album, idx, true, 'top')
                  )}
                </DepthCarousel>
              </>
            )}
          </section>

          {/* Top Songs / Top Lists */}
          <section className="sn-oled-section" aria-label="Top Songs">
            <div className="sn-oled-section__row">
              <div>
                <h2 className="sn-oled-section__title" style={{ fontSize: 20, letterSpacing: '-0.03em' }}>
                  Top Songs
                </h2>
                <p className="sn-oled-section__eyebrow">
                  {regionLabel} · Most Played Rankings
                </p>
              </div>
              <button
                type="button"
                className="sn-home-see-all"
                onClick={() => {
                  androidBridge.haptic();
                  navigate('discover', { entityId: 'ranks' });
                }}
              >
                See All
              </button>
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
                      const songAlbum: ChartAlbum | null = song.collectionId
                        ? {
                            id: song.collectionId,
                            collectionId: song.collectionId,
                            title: song.album || song.title,
                            artist: song.artist,
                            releaseDate: song.releaseDate,
                            genre: song.genre,
                            artworkUrl: song.artworkUrl,
                            trackCount: null,
                          }
                        : null;
                      return (
                        <SwipeableTrackRow
                          key={song.id}
                          onPlayNext={() => {
                            playNextInQueue(chartSongToPreviewDomain(song));
                            pushToast({
                              tone: 'info',
                              iconKind: 'next',
                              artworkUrl: song.artworkUrl,
                              title: 'Playing Next',
                              description: song.title,
                            });
                          }}
                          onAddToQueue={() => {
                            addToQueue(chartSongToPreviewDomain(song));
                            pushToast({
                              tone: 'info',
                              iconKind: 'queue',
                              artworkUrl: song.artworkUrl,
                              title: 'Added to Queue',
                              description: song.title,
                            });
                          }}
                          onLongPress={(rect) => {
                            useContextPreviewStore.getState().openPreview({
                              kind: 'song',
                              id: song.id,
                              title: song.title,
                              subtitle: song.artist,
                              artworkUrl: song.artworkUrl,
                              album: songAlbum,
                              track: chartSongToPreviewDomain(song),
                              anchorRect: rect,
                              onOpenAlbum: (al) => setSelectedAlbum(al),
                            });
                          }}
                        >
                        <div
                          className={`sn-song-mix-row sn-tactile-row ${isActive ? 'sn-song-mix-row--active' : ''}`.trim()}
                        >
                          <button
                            type="button"
                            className="sn-song-mix-row__main"
                            disabled={resolvingSongId !== null}
                            onClick={() => {
                              void handlePlayChartSong(song);
                            }}
                          >
                            <span
                              className={`sn-chart-song-rank ${rank <= 3 ? 'sn-chart-song-rank--top' : ''}`.trim()}
                            >
                              {isBusy ? (
                                <Loader2 size={14} className="sn-spin" />
                              ) : isActive ? (
                                <ActiveLevelBars playing={status === 'playing'} />
                              ) : (
                                rank
                              )}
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
                              androidBridge.triggerHaptic('confirm');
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
                        </SwipeableTrackRow>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Personalized Made From Your Plays (Multi-Artist Tracks + Albums) */}
          {(madeForYou.tracks.length > 0 || bypAlbums.length > 0) && (
            <section className="sn-oled-section" aria-label="Because You Played">
              <div className="sn-oled-section__row">
                <div style={{ minWidth: 0 }}>
                  <h2 className="sn-oled-section__title" style={{ fontSize: 20, letterSpacing: '-0.03em' }}>
                    Made From Your Plays
                  </h2>
                  <p className="sn-oled-section__eyebrow">
                    {madeForYou.subtitle || topArtistNames.join(' · ')}
                  </p>
                </div>
                <button
                  type="button"
                  className="sn-home-see-all"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexShrink: 0 }}
                  onClick={() => {
                    triggerLightHaptic();
                    setRefreshSeq((n) => n + 1);
                  }}
                >
                  <Shuffle size={13} />
                  <span>Shuffle Refresh</span>
                </button>
              </div>

              {madeForYou.tracks.length > 0 && (
                <div className="sn-song-mix-rail" data-made-for-you-rail="true">
                  {Array.from({ length: Math.ceil(madeForYou.tracks.length / 4) }).map((_, cIdx) => {
                    const colSongs = madeForYou.tracks.slice(cIdx * 4, cIdx * 4 + 4);
                    return (
                      <div key={cIdx} className="sn-song-mix-col">
                        {colSongs.map((song) => {
                          const isActive = currentTrack?.id === song.id;
                          const isBusy = resolvingSongId === song.id;
                          return (
                            <SwipeableTrackRow
                              key={`mfy-${song.id}`}
                              onPlayNext={() => {
                                playNextInQueue(chartSongToPreviewDomain(song));
                                pushToast({
                                  tone: 'info',
                                  iconKind: 'next',
                                  artworkUrl: song.artworkUrl,
                                  title: 'Playing Next',
                                  description: song.title,
                                });
                              }}
                              onAddToQueue={() => {
                                addToQueue(chartSongToPreviewDomain(song));
                                pushToast({
                                  tone: 'info',
                                  iconKind: 'queue',
                                  artworkUrl: song.artworkUrl,
                                  title: 'Added to Queue',
                                  description: song.title,
                                });
                              }}
                              onLongPress={(rect) => {
                                useContextPreviewStore.getState().openPreview({
                                  kind: 'song',
                                  id: song.id,
                                  title: song.title,
                                  subtitle: song.artist,
                                  artworkUrl: song.artworkUrl,
                                  track: chartSongToPreviewDomain(song),
                                  anchorRect: rect,
                                });
                              }}
                            >
                              <div
                                className={`sn-song-mix-row sn-tactile-row ${isActive ? 'sn-song-mix-row--active' : ''}`.trim()}
                              >
                                <button
                                  type="button"
                                  className="sn-song-mix-row__main"
                                  disabled={resolvingSongId !== null}
                                  onClick={() => {
                                    void handlePlayChartSong(song);
                                  }}
                                >
                                  <Artwork src={song.artworkUrl} alt={song.title} size={52} />
                                  <div className="sn-song-mix-row__meta">
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                                      {isBusy ? (
                                        <Loader2 size={13} className="sn-spin" />
                                      ) : isActive ? (
                                        <ActiveLevelBars playing={status === 'playing'} />
                                      ) : null}
                                      <span className="sn-song-mix-row__title">{song.title}</span>
                                    </div>
                                    <span className="sn-song-mix-row__artist">{song.artist}</span>
                                  </div>
                                </button>
                                <button
                                  type="button"
                                  className="sn-more-pill"
                                  aria-label={`Queue ${song.title}`}
                                  onClick={() => {
                                    androidBridge.triggerHaptic('confirm');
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
                            </SwipeableTrackRow>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              )}

              {bypAlbums.length > 0 && (
                <DepthCarousel className="sn-oled-rail" ariaLabel="Made From Your Plays Albums">
                  {bypAlbums.map((album, idx) => renderAlbumCard(album, idx, false, 'byp'))}
                </DepthCarousel>
              )}
            </section>
          )}

          {/* Rotating "More Like {Recent Track}" Rail */}
          {moreLikeSeed && moreLikeTracks.length > 0 && (
            <section className="sn-oled-section" aria-label={`More Like ${moreLikeSeed.title}`}>
              <div className="sn-oled-section__row">
                <div style={{ minWidth: 0 }}>
                  <h2
                    className="sn-oled-section__title"
                    style={{
                      fontSize: 20,
                      letterSpacing: '-0.03em',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    More Like {moreLikeSeed.title}
                  </h2>
                  <p className="sn-oled-section__eyebrow">
                    Related to {moreLikeSeed.artistName}
                  </p>
                </div>
                <button
                  type="button"
                  className="sn-home-see-all"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexShrink: 0 }}
                  onClick={() => {
                    triggerLightHaptic();
                    setRefreshSeq((n) => n + 1);
                  }}
                >
                  <Shuffle size={13} />
                  <span>Shuffle Refresh</span>
                </button>
              </div>
              <div className="sn-song-mix-rail" data-more-like-rail="true">
                {Array.from({ length: Math.ceil(moreLikeTracks.length / 4) }).map((_, cIdx) => {
                  const colSongs = moreLikeTracks.slice(cIdx * 4, cIdx * 4 + 4);
                  return (
                    <div key={cIdx} className="sn-song-mix-col">
                      {colSongs.map((song) => {
                        const isActive = currentTrack?.id === song.id;
                        const isBusy = resolvingSongId === song.id;
                        return (
                          <SwipeableTrackRow
                            key={`ml-${song.id}`}
                            onPlayNext={() => {
                              playNextInQueue(chartSongToPreviewDomain(song));
                              pushToast({
                                tone: 'info',
                                iconKind: 'next',
                                artworkUrl: song.artworkUrl,
                                title: 'Playing Next',
                                description: song.title,
                              });
                            }}
                            onAddToQueue={() => {
                              addToQueue(chartSongToPreviewDomain(song));
                              pushToast({
                                tone: 'info',
                                iconKind: 'queue',
                                artworkUrl: song.artworkUrl,
                                title: 'Added to Queue',
                                description: song.title,
                              });
                            }}
                            onLongPress={(rect) => {
                              useContextPreviewStore.getState().openPreview({
                                kind: 'song',
                                id: song.id,
                                title: song.title,
                                subtitle: song.artist,
                                artworkUrl: song.artworkUrl,
                                track: chartSongToPreviewDomain(song),
                                anchorRect: rect,
                              });
                            }}
                          >
                            <div
                              className={`sn-song-mix-row sn-tactile-row ${isActive ? 'sn-song-mix-row--active' : ''}`.trim()}
                            >
                              <button
                                type="button"
                                className="sn-song-mix-row__main"
                                disabled={resolvingSongId !== null}
                                onClick={() => {
                                  void handlePlayChartSong(song);
                                }}
                              >
                                <Artwork src={song.artworkUrl} alt={song.title} size={52} />
                                <div className="sn-song-mix-row__meta">
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                                    {isBusy ? (
                                      <Loader2 size={13} className="sn-spin" />
                                    ) : isActive ? (
                                      <ActiveLevelBars playing={status === 'playing'} />
                                    ) : null}
                                    <span className="sn-song-mix-row__title">{song.title}</span>
                                  </div>
                                  <span className="sn-song-mix-row__artist">{song.artist}</span>
                                </div>
                              </button>
                              <button
                                type="button"
                                className="sn-more-pill"
                                aria-label={`Queue ${song.title}`}
                                onClick={() => {
                                  androidBridge.triggerHaptic('confirm');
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
                          </SwipeableTrackRow>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Popular Releases */}
          {popularReleases.length > 0 && (
            <section className="sn-oled-section" aria-label="Popular Releases">
              <div className="sn-oled-section__row">
                <div>
                  <h2 className="sn-oled-section__title" style={{ fontSize: 20, letterSpacing: '-0.03em' }}>
                    Popular Releases
                  </h2>
                  <p className="sn-oled-section__eyebrow">
                    Trending Across {regionLabel}
                  </p>
                </div>
                <button
                  type="button"
                  className="sn-home-see-all"
                  onClick={() => {
                    androidBridge.haptic();
                    navigate('discover', { entityId: 'explore' });
                  }}
                >
                  See All
                </button>
              </div>
              <DepthCarousel className="sn-oled-rail" ariaLabel="Popular Releases">
                {popularReleases.map((album, idx) => renderAlbumCard(album, idx, false, 'pop'))}
              </DepthCarousel>
            </section>
          )}
        </motion.div>
      </AnimatePresence>

      {/* Spring-Animated Official Album Detail Sheet */}
      <AlbumDetailSheet album={selectedAlbum} onClose={() => setSelectedAlbum(null)} />

      {/* Long-Press / Context-Menu Quick Action Sheet */}
      <HomeContextSheet
        target={contextTarget}
        onClose={() => setContextTarget(null)}
        onOpenAlbum={(album) => setSelectedAlbum(album)}
      />
    </div>
  );
});
HomePage.displayName = 'HomePage';
