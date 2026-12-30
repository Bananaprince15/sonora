import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import {
  ChevronLeft,
  FastForward,
  Home,
  LayoutGrid,
  ListMusic,
  RefreshCw,
  Search,
  Trophy,
  User,
  Users,
} from 'lucide-react';
import { Artwork } from '@/components/media/MediaPrimitives';
import { AnimatedPlayIcon } from '@/components/media/MotionControls';
import { MobileNowPlayingSheet } from '@/components/mobile/MobileNowPlayingSheet';
import { MarqueeText } from '@/components/ui';
import { PageRouter } from '@/pages/PageRouter';
import { androidBridge, type AudioRouteStatePayload } from '@/services/androidBridge';
import { useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import type { AppRoute } from '@/types/domain';
import { installGlobalBackHandler } from '@/utils/backHandler';
import {
  DEFAULT_SONORA_PALETTE,
  extractArtworkPalette,
  paletteFromNativeHints,
  type AmbientPalette,
} from '@/utils/colorExtract';
import { getTimeGreeting } from '@/utils/format';
import { SONORA_SPRING, SONORA_SPRING_SHEET, useMotionSafe } from '@/utils/motion';

const ROOT_DOCK_ROUTES = new Set<AppRoute>([
  'home',
  'discover',
  'library',
  'friends-activity',
  'search',
]);

const SUBPAGE_TITLES: Partial<Record<AppRoute, string>> = {
  'liked-songs': 'Liked songs',
  'recently-played': 'History',
  albums: 'Albums',
  artists: 'Artists',
  playlists: 'Playlists',
  'playlist-detail': 'Playlist',
  'album-detail': 'Album',
  'artist-detail': 'Artist',
  'track-detail': 'Song',
  equalizer: 'Sound effects',
  queue: 'Queue',
  lyrics: 'Lyrics',
  downloads: 'Downloads',
  'local-files': 'On this phone',
  podcasts: 'Podcasts',
  audiobooks: 'Audiobooks',
  profile: 'Account',
  'settings-general': 'Settings',
  'settings-audio': 'Playback & Sound',
  'settings-privacy': 'Privacy',
  'settings-account': 'Account',
  about: 'About',
  'update-center': 'Updates',
};

export const MobileLayout: React.FC = () => {
  const { current, navigate, goBack, canGoBack } = useNavigationStore();
  const {
    currentTrack,
    status,
    positionMs,
    durationMs,
    nativePalette,
    playbackError,
    togglePlayPause,
    nextTrack,
    previousTrack,
    retryCurrentTrack,
  } = usePlayerStore();
  const { hydrateAll, refreshRecommendations } = useLibraryStore();
  const motionSafe = useMotionSafe();

  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [palette, setPalette] = useState<AmbientPalette>(DEFAULT_SONORA_PALETTE);
  const [scrolledY, setScrolledY] = useState(0);

  const scrollRef = useRef<HTMLElement | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    androidBridge.setSystemBars('#09090B', '#09090B');
    const uninstallBack = installGlobalBackHandler();
    const onAudioRoute = (evt: Event) => {
      const detail = (evt as CustomEvent<AudioRouteStatePayload>).detail;
      if (!detail?.changed) return;
      const profile = detail.appliedProfile;
      if (profile) {
        usePlayerStore.getState().setEqState({
          eqEnabled: Boolean(profile.eqEnabled),
          ...(Array.isArray(profile.bandsDb) && profile.bandsDb.length > 0
            ? { eqBandsDb: profile.bandsDb }
            : {}),
          ...(profile.presetName ? { eqPresetName: profile.presetName } : {}),
          ...(typeof profile.bassBoostDb === 'number' ? { bassBoostDb: profile.bassBoostDb } : {}),
          ...(typeof profile.trebleBoostDb === 'number'
            ? { trebleBoostDb: profile.trebleBoostDb }
            : {}),
        });
        useUiStore.getState().pushToast({
          tone: 'info',
          title: `${detail.label} EQ applied`,
          description: profile.presetName ? `Preset: ${profile.presetName}` : 'Saved 10-band curve active',
        });
      }
    };
    window.addEventListener('sonora:android-audio-route', onAudioRoute);
    return () => {
      uninstallBack();
      window.removeEventListener('sonora:android-audio-route', onAudioRoute);
    };
  }, []);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
    setScrolledY(0);
  }, [current.route, current.entityId]);

  useEffect(() => {
    if (nativePalette) {
      setPalette((prev) => paletteFromNativeHints(nativePalette, prev));
      return;
    }
    if (!currentTrack) {
      setPalette(DEFAULT_SONORA_PALETTE);
      return;
    }
    let active = true;
    void extractArtworkPalette(
      currentTrack.artworkPath,
      `${currentTrack.albumTitle}-${currentTrack.artistName}`
    ).then((extracted) => {
      if (active) setPalette(extracted);
    });
    return () => {
      active = false;
    };
  }, [currentTrack, nativePalette]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && nowPlayingOpen) {
        setNowPlayingOpen(false);
      }
    };
    const onOpenNowPlaying = () => {
      setNowPlayingOpen(true);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('sonora:open-now-playing', onOpenNowPlaying);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('sonora:open-now-playing', onOpenNowPlaying);
    };
  }, [nowPlayingOpen]);

  const handleScroll = (e: React.UIEvent<HTMLElement>) => {
    setScrolledY(e.currentTarget.scrollTop);
  };

  const handlePullTouchStart = (e: React.TouchEvent) => {
    const scroller = scrollRef.current;
    if (scroller && scroller.scrollTop <= 2) {
      touchStartYRef.current = e.touches[0]?.clientY ?? null;
    } else {
      touchStartYRef.current = null;
    }
  };

  const handlePullTouchEnd = (e: React.TouchEvent) => {
    const startY = touchStartYRef.current;
    touchStartYRef.current = null;
    if (startY === null || refreshing) return;
    const endY = e.changedTouches[0]?.clientY ?? startY;
    if (endY - startY > 92 && (scrollRef.current?.scrollTop ?? 0) <= 2) {
      setRefreshing(true);
      androidBridge.haptic();
      window.dispatchEvent(new CustomEvent('sonora:pull-refresh'));
      void Promise.all([hydrateAll(), refreshRecommendations()]).finally(() => {
        window.setTimeout(() => setRefreshing(false), 380);
      });
    }
  };

  const isPlaying = status === 'playing';
  const isRootRoute = ROOT_DOCK_ROUTES.has(current.route);
  const showStickyHeader = !isRootRoute || scrolledY > 56;
  const progressPct =
    durationMs > 0 ? Math.max(0, Math.min(100, (positionMs / durationMs) * 100)) : 0;

  const stickyTitle =
    current.route === 'home'
      ? getTimeGreeting()
      : current.route === 'library'
        ? 'Library'
        : current.route === 'search'
          ? 'Search'
          : current.route === 'discover'
            ? current.entityId === 'ranks'
              ? 'Ranks'
              : 'Explore'
            : current.route === 'friends-activity'
              ? 'Friends'
              : SUBPAGE_TITLES[current.route] ?? 'SONORA';

  const isExploreActive = current.route === 'discover' && current.entityId !== 'ranks';
  const isRanksActive = current.route === 'discover' && current.entityId === 'ranks';

  const dockTabs = useMemo(
    () => [
      {
        id: 'home',
        label: 'Home',
        active: current.route === 'home',
        icon: <Home size={20} fill={current.route === 'home' ? 'currentColor' : 'none'} />,
        onSelect: () => navigate('home'),
      },
      {
        id: 'explore',
        label: 'Explore',
        active: isExploreActive,
        icon: <LayoutGrid size={20} fill={isExploreActive ? 'currentColor' : 'none'} />,
        onSelect: () => navigate('discover', { entityId: 'explore' }),
      },
      {
        id: 'library',
        label: 'Library',
        active: current.route === 'library',
        icon: <ListMusic size={20} />,
        onSelect: () => navigate('library'),
      },
      {
        id: 'friends',
        label: 'Friends',
        active: current.route === 'friends-activity',
        icon: <Users size={20} />,
        onSelect: () => navigate('friends-activity'),
      },
      {
        id: 'ranks',
        label: 'Ranks',
        active: isRanksActive,
        icon: <Trophy size={20} fill={isRanksActive ? 'currentColor' : 'none'} />,
        onSelect: () => navigate('discover', { entityId: 'ranks' }),
      },
      {
        id: 'search',
        label: 'Search',
        active: current.route === 'search',
        icon: <Search size={20} />,
        onSelect: () => navigate('search'),
      },
    ],
    [current.route, isExploreActive, isRanksActive, navigate]
  );

  const activeTabIndex = Math.max(
    0,
    dockTabs.findIndex((t) => t.active)
  );
  const hasActiveDockTab = dockTabs.some((t) => t.active);

  return (
    <LayoutGroup id="sonora-player-morph">
      <div className="sn-mobile-shell" data-mobile-shell="true">
        {/* Subpage Top Bar (< Back + Centered Title) OR Sticky Scrolled Title */}
        {showStickyHeader && (
          <header
            className={`sn-oled-topbar ${!isRootRoute ? 'sn-oled-topbar--subpage' : 'sn-oled-topbar--sticky'}`.trim()}
          >
            {!isRootRoute ? (
              <button
                type="button"
                className="sn-lg-back-orb"
                aria-label="Go back"
                onClick={() => {
                  androidBridge.haptic();
                  if (canGoBack()) goBack();
                  else navigate('home');
                }}
              >
                <ChevronLeft size={22} />
              </button>
            ) : (
              <span style={{ width: 42 }} aria-hidden="true" />
            )}

            <span className="sn-oled-topbar__title">{stickyTitle}</span>

            {!isRootRoute && current.route !== 'settings-general' ? (
              <button
                type="button"
                className="sn-oled-avatar-btn"
                aria-label="Open Settings"
                onClick={() => navigate('settings-general')}
              >
                <User size={18} />
              </button>
            ) : (
              <span style={{ width: 42 }} aria-hidden="true" />
            )}
          </header>
        )}

        {/* Main Obsidian Scrollable Viewport */}
        <main
          ref={scrollRef}
          className={`sn-mobile-scroll ${!isRootRoute ? 'sn-mobile-scroll--subpage' : ''}`.trim()}
          onScroll={handleScroll}
          onTouchStart={handlePullTouchStart}
          onTouchEnd={handlePullTouchEnd}
        >
          {refreshing && (
            <div className="sn-ptr-pill" role="status">
              <RefreshCw size={15} className="sn-spin" />
              <span>Refreshing…</span>
            </div>
          )}
          <PageRouter />
        </main>

        {/* Edge-to-Edge Apple Liquid Glass Bottom Dock + Docked Mini-Player */}
        <div className="sn-lg-dock-host sn-lg-dock-host--edge">
          <div
            className="sn-lg-dock-fade"
            aria-hidden="true"
            style={{ background: 'linear-gradient(to top, #000 15%, transparent)' }}
          />
          <AnimatePresence>
            {currentTrack && !nowPlayingOpen && (
              <motion.div
                key="lg-mini-docked"
                role="region"
                aria-label="Mini player"
                className="sn-lg-mini"
                style={
                  {
                    '--mini-accent': palette.vibrantHex || '#FFFFFF',
                    '--mini-accent-glow': palette.glowRgba || 'rgba(255,255,255,0.45)',
                  } as React.CSSProperties
                }
                initial={motionSafe ? { opacity: 0, y: 14 } : undefined}
                animate={motionSafe ? { opacity: 1, y: 0 } : undefined}
                exit={motionSafe ? { opacity: 0, y: 10 } : undefined}
                transition={SONORA_SPRING}
                drag={motionSafe ? true : false}
                dragConstraints={{ left: 0, right: 0, top: 0, bottom: 0 }}
                dragElastic={{ left: 0.22, right: 0.22, top: 0.26, bottom: 0.04 }}
                onDragEnd={(_, info) => {
                  if (info.offset.y < -36 || info.velocity.y < -360) {
                    androidBridge.haptic();
                    setNowPlayingOpen(true);
                  } else if (info.offset.x < -64 || info.velocity.x < -420) {
                    androidBridge.haptic();
                    nextTrack();
                  } else if (info.offset.x > 64 || info.velocity.x > 420) {
                    androidBridge.haptic();
                    previousTrack();
                  }
                }}
                onClick={() => {
                  androidBridge.haptic();
                  setNowPlayingOpen(true);
                }}
              >
                <motion.div
                  layoutId={motionSafe ? 'sonora-active-artwork' : undefined}
                  transition={SONORA_SPRING_SHEET}
                  className="sn-lg-mini__art"
                >
                  <Artwork src={currentTrack.artworkPath} alt={currentTrack.albumTitle} size={44} />
                </motion.div>

                <div className="sn-lg-mini__meta">
                  <MarqueeText text={currentTrack.title} className="sn-lg-mini__title" />
                  <MarqueeText
                    text={playbackError ? playbackError : currentTrack.artistName}
                    className="sn-lg-mini__artist"
                    style={playbackError ? { color: '#FF6961' } : undefined}
                  />
                </div>

                <div className="sn-lg-mini__controls">
                  {playbackError ? (
                    <button
                      type="button"
                      className="sn-lg-mini-btn"
                      aria-label="Retry playback"
                      title="Retry"
                      style={{
                        width: 'auto',
                        padding: '0 10px',
                        borderRadius: 10,
                        backgroundColor: 'rgba(10, 132, 255, 0.22)',
                        border: '1px solid rgba(10, 132, 255, 0.45)',
                        color: '#FFFFFF',
                        fontSize: 12,
                        fontWeight: 600,
                        gap: 4,
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        androidBridge.haptic();
                        void retryCurrentTrack();
                      }}
                    >
                      <RefreshCw size={13} />
                      <span>Retry</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="sn-lg-mini-btn"
                      aria-label={isPlaying ? 'Pause' : 'Play'}
                      onClick={(e) => {
                        e.stopPropagation();
                        androidBridge.haptic();
                        togglePlayPause();
                      }}
                    >
                      <AnimatedPlayIcon isPlaying={isPlaying} size={20} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="sn-lg-mini-btn"
                    aria-label="Next track"
                    onClick={(e) => {
                      e.stopPropagation();
                      androidBridge.haptic();
                      nextTrack();
                    }}
                  >
                    <FastForward size={20} fill="#FFFFFF" strokeWidth={0} />
                  </button>
                </div>

                {/* 2px Glowing Progress Hairline */}
                <div
                  className="sn-lg-mini__progress-hairline"
                  data-mini-progress="true"
                  aria-hidden="true"
                >
                  <div
                    className="sn-lg-mini__progress-hairline-fill"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <nav className="sn-lg-edge-dock" aria-label="Mobile navigation">
            <div className="sn-lg-edge-dock__track">
              {hasActiveDockTab && (
                <div
                  className="sn-lg-edge-dock__slider"
                  aria-hidden="true"
                  style={{
                    transform: `translateX(${activeTabIndex * 100}%)`,
                  }}
                >
                  <div className="sn-lg-edge-dock__slider-inner" />
                </div>
              )}

              {dockTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={`sn-lg-edge-tab ${tab.active ? 'sn-lg-edge-tab--active' : ''}`.trim()}
                  aria-current={tab.active ? 'page' : undefined}
                  onClick={() => {
                    androidBridge.haptic();
                    tab.onSelect();
                  }}
                >
                  <span className="sn-lg-edge-tab__icon">{tab.icon}</span>
                  <span className="sn-lg-edge-tab__label">{tab.label}</span>
                </button>
              ))}
            </div>
          </nav>
        </div>

        {/* Full-Screen Immersive Now Playing Sheet */}
        <MobileNowPlayingSheet
          open={nowPlayingOpen}
          palette={palette}
          onClose={() => setNowPlayingOpen(false)}
        />
      </div>
    </LayoutGroup>
  );
};
