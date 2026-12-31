import { LiveProgressFill } from '@/components/media/LiveTime';
import { notifyArtworkScrollActivity } from '@/utils/artwork';
import { useShallow } from 'zustand/react/shallow';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimatePresence,
  animate,
  LayoutGroup,
  motion,
  useMotionValue,
  useTransform,
} from 'framer-motion';
import {
  ChevronLeft,
  FastForward,
  Home,
  LayoutGrid,
  ListMusic,
  RefreshCw,
  Search,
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

const SHEET_MORPH_SPRING = { type: 'spring' as const, stiffness: 320, damping: 30 };

export const MobileLayout: React.FC = () => {
  const { current, navigate, goBack, canGoBack } = useNavigationStore();
  const { currentTrack, status, nativePalette, playbackError, togglePlayPause, nextTrack, previousTrack, retryCurrentTrack } = usePlayerStore(
    useShallow((s) => ({ currentTrack: s.currentTrack, status: s.status, nativePalette: s.nativePalette, playbackError: s.playbackError, togglePlayPause: s.togglePlayPause, nextTrack: s.nextTrack, previousTrack: s.previousTrack, retryCurrentTrack: s.retryCurrentTrack }))
  );
  const { hydrateAll, refreshRecommendations } = useLibraryStore();
  const motionSafe = useMotionSafe();

  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [palette, setPalette] = useState<AmbientPalette>(DEFAULT_SONORA_PALETTE);
  const [scrolledY, setScrolledY] = useState(0);
  const [dockCondensed, setDockCondensed] = useState(false);

  const sheetProgress = useMotionValue(0);
  const browseScale = useTransform(sheetProgress, [0, 1], [1, 0.94]);
  const browseRadius = useTransform(sheetProgress, [0, 1], [0, 20]);
  const miniX = useMotionValue(0);
  const miniY = useMotionValue(0);

  const scrollRef = useRef<HTMLElement | null>(null);
  const lastScrollTopRef = useRef(0);
  const scrollDeltaRef = useRef(0);
  const touchStartYRef = useRef<number | null>(null);
  const miniGestureRef = useRef<{
    x: number;
    y: number;
    t: number;
    locked: 'x' | 'y' | null;
    dragged: boolean;
  } | null>(null);
  const miniSuppressClickRef = useRef(false);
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
    lastScrollTopRef.current = 0;
    scrollDeltaRef.current = 0;
    setScrolledY(0);
    setDockCondensed(false);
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
    const el = e.currentTarget;
    notifyArtworkScrollActivity();
    const nextTop = el.scrollTop;
    setScrolledY(nextTop);

    const nearBottom = nextTop + el.clientHeight >= el.scrollHeight - 24;
    if (nextTop <= 12 || nearBottom) {
      scrollDeltaRef.current = 0;
      setDockCondensed(false);
      lastScrollTopRef.current = nextTop;
      return;
    }

    const delta = nextTop - lastScrollTopRef.current;
    lastScrollTopRef.current = nextTop;
    if ((delta > 0 && scrollDeltaRef.current < 0) || (delta < 0 && scrollDeltaRef.current > 0)) {
      scrollDeltaRef.current = 0;
    }
    scrollDeltaRef.current += delta;

    if (scrollDeltaRef.current > 32) {
      setDockCondensed(true);
      scrollDeltaRef.current = 0;
    } else if (scrollDeltaRef.current < -16) {
      setDockCondensed(false);
      scrollDeltaRef.current = 0;
    }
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
      androidBridge.triggerHaptic('confirm');
      window.dispatchEvent(new CustomEvent('sonora:pull-refresh'));
      void Promise.all([hydrateAll(), refreshRecommendations()]).finally(() => {
        window.setTimeout(() => setRefreshing(false), 380);
      });
    }
  };

  const handleMiniTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    if (!t) return;
    miniSuppressClickRef.current = false;
    miniGestureRef.current = {
      x: t.clientX,
      y: t.clientY,
      t: Date.now(),
      locked: null,
      dragged: false,
    };
  };

  const handleMiniTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const g = miniGestureRef.current;
    const t = e.touches[0];
    if (!g || !t) return;
    const dx = t.clientX - g.x;
    const dy = t.clientY - g.y;
    if (!g.locked) {
      if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        g.locked = 'x';
        g.dragged = true;
      } else if (dy < -10 && Math.abs(dy) > Math.abs(dx)) {
        g.locked = 'y';
        g.dragged = true;
      } else {
        return;
      }
    }

    if (g.locked === 'x') {
      const clampedX = Math.max(-96, Math.min(96, dx));
      miniX.set(clampedX);
    } else if (g.locked === 'y') {
      const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
      const clampedDy = Math.min(0, dy);
      miniY.set(clampedDy * 0.45);
      sheetProgress.set(Math.max(0, Math.min(1, -clampedDy / Math.max(320, vh * 0.65))));
    }
  };

  const handleMiniTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const g = miniGestureRef.current;
    miniGestureRef.current = null;
    if (!g) return;
    const t = e.changedTouches[0];
    const endX = t ? t.clientX : g.x;
    const endY = t ? t.clientY : g.y;
    const dx = endX - g.x;
    const dy = endY - g.y;
    const dt = Math.max(1, Date.now() - g.t);
    const vx = dx / dt;
    const vy = dy / dt;

    if (g.dragged) {
      miniSuppressClickRef.current = true;
    }

    if (g.locked === 'x') {
      if (dx < -52 || vx < -0.45) {
        androidBridge.triggerHaptic('tick');
        nextTrack();
      } else if (dx > 52 || vx > 0.45) {
        androidBridge.triggerHaptic('tick');
        previousTrack();
      }
      animate(miniX, 0, SHEET_MORPH_SPRING);
    } else if (g.locked === 'y') {
      const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
      if (-dy > vh * 0.28 || -vy > 0.45) {
        androidBridge.triggerHaptic('tick');
        setNowPlayingOpen(true);
        animate(sheetProgress, 1, SHEET_MORPH_SPRING);
      } else {
        animate(sheetProgress, 0, SHEET_MORPH_SPRING);
      }
      animate(miniY, 0, SHEET_MORPH_SPRING);
    } else {
      miniX.set(0);
      miniY.set(0);
    }
  };

  const handleMiniTouchCancel = () => {
    miniGestureRef.current = null;
    animate(miniX, 0, SHEET_MORPH_SPRING);
    animate(miniY, 0, SHEET_MORPH_SPRING);
    if (!nowPlayingOpen) {
      animate(sheetProgress, 0, SHEET_MORPH_SPRING);
    }
  };

  const isPlaying = status === 'playing';
  const isRootRoute = ROOT_DOCK_ROUTES.has(current.route);
  const showStickyHeader = !isRootRoute || scrolledY > 56;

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
        id: 'search',
        label: 'Search',
        active: current.route === 'search',
        icon: <Search size={20} />,
        onSelect: () => navigate('search'),
      },
    ],
    [current.route, isExploreActive, navigate]
  );

  const activeTabIndex = Math.max(
    0,
    dockTabs.findIndex((t) => t.active)
  );
  const hasActiveDockTab = dockTabs.some((t) => t.active);

  return (
    <LayoutGroup id="sonora-player-morph">
      <div className="sn-mobile-shell" data-mobile-shell="true">
        <motion.div
          className="sn-browse-stage"
          data-browse-stage="true"
          style={
            motionSafe
              ? { scale: browseScale, borderRadius: browseRadius }
              : undefined
          }
        >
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
                    androidBridge.triggerHaptic('tick');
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
                  onClick={() => {
                    androidBridge.triggerHaptic('tick');
                    navigate('settings-general');
                  }}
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
        </motion.div>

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
                    ...(motionSafe ? { x: miniX, y: miniY } : undefined),
                  } as React.CSSProperties
                }
                initial={motionSafe ? { opacity: 0, y: 14 } : undefined}
                animate={motionSafe ? { opacity: 1, y: 0 } : undefined}
                exit={motionSafe ? { opacity: 0, y: 10 } : undefined}
                transition={SONORA_SPRING}
                onTouchStart={handleMiniTouchStart}
                onTouchMove={handleMiniTouchMove}
                onTouchEnd={handleMiniTouchEnd}
                onTouchCancel={handleMiniTouchCancel}
                onClick={() => {
                  if (miniSuppressClickRef.current) {
                    miniSuppressClickRef.current = false;
                    return;
                  }
                  androidBridge.triggerHaptic('tick');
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
                        androidBridge.triggerHaptic('confirm');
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
                        androidBridge.triggerHaptic('tick');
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
                      androidBridge.triggerHaptic('tick');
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
                  <LiveProgressFill className="sn-lg-mini__progress-hairline-fill" />
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <nav
            className={`sn-lg-edge-dock ${dockCondensed ? 'sn-lg-edge-dock--condensed' : ''}`.trim()}
            data-dock-condensed={dockCondensed ? 'true' : 'false'}
            aria-label="Mobile navigation"
          >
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
                    androidBridge.triggerHaptic('tick');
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
          sheetProgress={sheetProgress}
          onClose={() => setNowPlayingOpen(false)}
        />
      </div>
    </LayoutGroup>
  );
};
