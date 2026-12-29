import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import {
  ChevronLeft,
  FastForward,
  Home,
  LayoutGrid,
  ListMusic,
  Pause,
  Play,
  RefreshCw,
  Search,
  Trophy,
  User,
  Users,
} from 'lucide-react';
import { Artwork } from '@/components/media/MediaPrimitives';
import { MobileNowPlayingSheet } from '@/components/mobile/MobileNowPlayingSheet';
import { PageRouter } from '@/pages/PageRouter';
import { androidBridge } from '@/services/androidBridge';
import { useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import type { AppRoute } from '@/types/domain';
import {
  DEFAULT_SONORA_PALETTE,
  extractArtworkPalette,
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

  // Pull-to-refresh touch tracking
  const scrollRef = useRef<HTMLElement | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    androidBridge.setSystemBars('#09090B', '#09090B');
  }, []);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
    setScrolledY(0);
  }, [current.route, current.entityId]);

  useEffect(() => {
    if (nativePalette) {
      setPalette((prev) => ({
        ...prev,
        primaryHex: nativePalette.dominantHex,
        deepHex: nativePalette.darkMutedHex,
        accentHex: nativePalette.vibrantHex,
      }));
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
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [nowPlayingOpen]);

  const handleScroll = (e: React.UIEvent<HTMLElement>) => {
    const top = e.currentTarget.scrollTop;
    setScrolledY(top);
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
  // Collapse bottom dock into compact [Home Orb] [Mini Pill] [Search Orb] when on subpages or scrolled deep
  const compactDock = !isRootRoute || (Boolean(currentTrack) && scrolledY > 110);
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
  const isRanksActive = current.route === 'discover' && current.entityId === 'ranks';

  return (
    <LayoutGroup id="sonora-player-morph">
      <div className="sn-mobile-shell" data-mobile-shell="true">
        {/* Subpage Top Bar (< Back Circle + Centered Title) OR Sticky Scrolled Title */}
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

        {/* Main Pure-Black OLED Scrollable Viewport */}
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

        {/* Morphing iOS 26 Liquid Glass Bottom Chrome */}
        <div className="sn-lg-dock-host">
          {compactDock ? (
            /* COMPACT DOCK: [Home Orb] + [Compact Mini-Player Pill] + [Search Orb] */
            <nav className="sn-lg-compact-bar" aria-label="Mobile navigation">
              <button
                type="button"
                className="sn-lg-orb sn-lg-orb--accent"
                aria-label="Home"
                onClick={() => {
                  androidBridge.haptic();
                  navigate('home');
                }}
              >
                <Home size={22} fill="currentColor" strokeWidth={1.6} />
              </button>

              {currentTrack && !nowPlayingOpen ? (
                <motion.div
                  role="region"
                  aria-label="Mini player"
                  className="sn-lg-mini-compact"
                  style={{ backgroundColor: palette.surfaceTint || undefined }}
                  drag={motionSafe ? 'x' : false}
                  dragConstraints={{ left: 0, right: 0 }}
                  dragElastic={0.22}
                  onDragEnd={(_, info) => {
                    if (info.offset.x < -56 || info.velocity.x < -420) {
                      androidBridge.haptic();
                      nextTrack();
                    } else if (info.offset.x > 56 || info.velocity.x > 420) {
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
                    className="sn-lg-mini-compact__art"
                  >
                    <Artwork src={currentTrack.artworkPath} alt={currentTrack.albumTitle} size={38} circle />
                  </motion.div>
                  <span className="sn-lg-mini-compact__title">{currentTrack.title}</span>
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
                    {isPlaying ? (
                      <Pause size={20} fill="#FFFFFF" strokeWidth={0} />
                    ) : (
                      <Play size={20} fill="#FFFFFF" strokeWidth={0} style={{ marginLeft: 2 }} />
                    )}
                  </button>
                </motion.div>
              ) : (
                <button
                  type="button"
                  className="sn-lg-mini-compact sn-lg-mini-compact--idle"
                  aria-label="Library"
                  onClick={() => {
                    androidBridge.haptic();
                    navigate('library');
                  }}
                >
                  <ListMusic size={18} style={{ color: 'var(--accent-primary)' }} />
                  <span className="sn-lg-mini-compact__title">SONORA Library</span>
                </button>
              )}

              <button
                type="button"
                className={`sn-lg-orb ${!isRootRoute || current.route === 'search' ? 'sn-lg-orb--accent-stroke' : ''}`.trim()}
                aria-label="Search"
                onClick={() => {
                  androidBridge.haptic();
                  navigate('search');
                }}
              >
                <Search size={22} />
              </button>
            </nav>
          ) : (
            /* EXPANDED DOCK: Floating Full Liquid Glass Mini-Player + [5-Tab Capsule] + [Detached Search Orb] (Screenshots 1, 3, 4, 7, 9) */
            <>
              <AnimatePresence>
                {currentTrack && !nowPlayingOpen && (
                  <motion.div
                    key="lg-mini-expanded"
                    role="region"
                    aria-label="Mini player"
                    className="sn-lg-mini"
                    style={{ backgroundColor: palette.surfaceTint || undefined }}
                    initial={motionSafe ? { opacity: 0, y: 14 } : undefined}
                    animate={motionSafe ? { opacity: 1, y: 0 } : undefined}
                    exit={motionSafe ? { opacity: 0, y: 10 } : undefined}
                    transition={SONORA_SPRING}
                    drag={motionSafe ? 'x' : false}
                    dragConstraints={{ left: 0, right: 0 }}
                    dragElastic={0.22}
                    onDragEnd={(_, info) => {
                      if (info.offset.x < -64) {
                        androidBridge.haptic();
                        nextTrack();
                      } else if (info.offset.x > 64) {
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
                      <span className="sn-lg-mini__title">{currentTrack.title}</span>
                      <span
                        className="sn-lg-mini__artist"
                        style={playbackError ? { color: '#FF453A' } : undefined}
                      >
                        {playbackError ? playbackError : currentTrack.artistName}
                      </span>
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
                          {isPlaying ? (
                            <Pause size={21} fill="#FFFFFF" strokeWidth={0} />
                          ) : (
                            <Play size={21} fill="#FFFFFF" strokeWidth={0} style={{ marginLeft: 2 }} />
                          )}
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
                        <FastForward size={21} fill="#FFFFFF" strokeWidth={0} />
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <nav className="sn-lg-nav-row" aria-label="Mobile navigation">
                <div className="sn-lg-capsule">
                  {(
                    [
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
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      className={`sn-lg-tab ${tab.active ? 'sn-lg-tab--active' : ''}`.trim()}
                      aria-current={tab.active ? 'page' : undefined}
                      onClick={() => {
                        androidBridge.haptic();
                        tab.onSelect();
                      }}
                    >
                      {tab.active && (
                        <motion.span
                          layoutId={motionSafe ? 'sonora-lg-active-bubble' : undefined}
                          transition={SONORA_SPRING}
                          className="sn-lg-tab__bubble"
                          aria-hidden="true"
                        />
                      )}
                      <span className="sn-lg-tab__icon">{tab.icon}</span>
                      <span className="sn-lg-tab__label">{tab.label}</span>
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  className={`sn-lg-search-orb ${current.route === 'search' ? 'sn-lg-search-orb--active' : ''}`.trim()}
                  aria-label="Search"
                  aria-current={current.route === 'search' ? 'page' : undefined}
                  onClick={() => {
                    androidBridge.haptic();
                    navigate('search');
                  }}
                >
                  <Search size={23} />
                </button>
              </nav>
            </>
          )}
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
