import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import {
  ChevronLeft,
  Compass,
  FolderOpen,
  Heart,
  Home,
  Info,
  Library,
  ListMusic,
  Mic2,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sliders,
  Smartphone,
  Sparkles,
  Sun,
  User,
} from 'lucide-react';
import { SonoraLogo } from '@/components/brand/SonoraLogo';
import { Artwork } from '@/components/media/MediaPrimitives';
import { AnimatedLikeButton, AnimatedPlayIcon } from '@/components/media/MotionControls';
import { MobileNowPlayingSheet } from '@/components/mobile/MobileNowPlayingSheet';
import { Input } from '@/components/ui';
import { PageRouter } from '@/pages/PageRouter';
import { androidBridge } from '@/services/androidBridge';
import { useLayoutStore } from '@/stores/layoutStore';
import { useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useThemeStore } from '@/stores/themeStore';
import { useUiStore } from '@/stores/uiStore';
import type { AppRoute } from '@/types/domain';
import {
  DEFAULT_SONORA_PALETTE,
  extractArtworkPalette,
  type AmbientPalette,
} from '@/utils/colorExtract';
import { SONORA_SPRING, SONORA_SPRING_SHEET, useMotionSafe } from '@/utils/motion';

const ROOT_MOBILE_ROUTES = new Set<AppRoute>(['home', 'search', 'library', 'discover']);

const ROUTE_TITLES: Partial<Record<AppRoute, string>> = {
  library: 'Your Library',
  discover: 'Discover & Live Radio',
  'liked-songs': 'Liked Songs',
  'recently-played': 'Recently Played',
  albums: 'Albums',
  artists: 'Artists',
  playlists: 'Playlists',
  'playlist-detail': 'Playlist',
  'album-detail': 'Album',
  'artist-detail': 'Artist',
  'track-detail': 'Song Info',
  equalizer: 'Equalizer',
  queue: 'Queue',
  lyrics: 'Lyrics',
  downloads: 'Downloads',
  'local-files': 'Local Music',
  podcasts: 'Podcasts',
  audiobooks: 'Audiobooks',
  profile: 'Profile',
  'friends-activity': 'Friends',
  'settings-general': 'Settings',
  'settings-audio': 'Audio Settings',
  'settings-privacy': 'Privacy',
  'settings-account': 'Account',
  about: 'About SONORA',
  'update-center': 'Updates',
};

export const MobileLayout: React.FC = () => {
  const { current, navigate, goBack, canGoBack } = useNavigationStore();
  const {
    currentTrack,
    status,
    positionMs,
    durationMs,
    togglePlayPause,
    nextTrack,
    previousTrack,
    toggleCurrentTrackLike,
  } = usePlayerStore();
  const { currentUser, hydrateAll, refreshRecommendations } = useLibraryStore();
  const { theme, toggleTheme } = useThemeStore();
  const setCreatePlaylistModalOpen = useLayoutStore((s) => s.setCreatePlaylistModalOpen);
  const pushToast = useUiStore((s) => s.pushToast);
  const motionSafe = useMotionSafe();

  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [createDrawerOpen, setCreateDrawerOpen] = useState(false);
  const [accountDrawerOpen, setAccountDrawerOpen] = useState(false);
  const [palette, setPalette] = useState<AmbientPalette>(DEFAULT_SONORA_PALETTE);

  // Pull-to-refresh touch tracking
  const scrollRef = useRef<HTMLElement | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [current.route, current.entityId]);

  useEffect(() => {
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
  }, [currentTrack]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (nowPlayingOpen) setNowPlayingOpen(false);
        else if (createDrawerOpen) setCreateDrawerOpen(false);
        else if (accountDrawerOpen) setAccountDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [nowPlayingOpen, createDrawerOpen, accountDrawerOpen]);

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
    if (endY - startY > 88 && (scrollRef.current?.scrollTop ?? 0) <= 2) {
      setRefreshing(true);
      androidBridge.haptic();
      void Promise.all([hydrateAll(), refreshRecommendations()]).finally(() => {
        window.setTimeout(() => setRefreshing(false), 380);
      });
    }
  };

  const isPlaying = status === 'playing';
  const progressPct = durationMs > 0 ? Math.min(100, (positionMs / durationMs) * 100) : isPlaying ? 100 : 0;
  const isRootRoute = ROOT_MOBILE_ROUTES.has(current.route);
  const initial = (currentUser.displayName || 'S').trim().charAt(0).toUpperCase();

  return (
    <LayoutGroup id="sonora-player-morph">
      <div className="sn-mobile-shell" data-mobile-shell="true">
        {/* Mobile Flat Top Bar (>= 48px touch targets) */}
        <header className="sn-mobile-header">
          <div className="sn-mobile-header__left">
            {!isRootRoute && canGoBack() ? (
              <button
                type="button"
                className="sn-nav-circle-btn"
                aria-label="Go back"
                onClick={goBack}
              >
                <ChevronLeft size={24} />
              </button>
            ) : (
              <button
                type="button"
                className="sn-avatar-btn"
                aria-label="Account and settings menu"
                onClick={() => setAccountDrawerOpen(true)}
              >
                {initial}
              </button>
            )}

            {current.route === 'home' ? (
              <SonoraLogo size={26} />
            ) : current.route === 'search' ? (
              <span className="sn-mobile-header__title">Search</span>
            ) : (
              <span className="sn-mobile-header__title">
                {ROUTE_TITLES[current.route] ?? 'SONORA'}
              </span>
            )}
          </div>

          <div className="sn-mobile-header__actions">
            {androidBridge.isAndroid() && (
              <button
                type="button"
                className="sn-transport-icon"
                aria-label="Scan phone music"
                onClick={() => {
                  androidBridge.haptic();
                  androidBridge.scanDeviceMusic();
                  pushToast({ tone: 'info', title: 'Scanning device music…' });
                }}
              >
                <Smartphone size={21} />
              </button>
            )}
            <button
              type="button"
              className="sn-transport-icon"
              aria-label="Open Equalizer"
              onClick={() => navigate('equalizer')}
            >
              <Sliders size={21} />
            </button>
            <button
              type="button"
              className="sn-transport-icon"
              aria-label="Open Settings"
              onClick={() => navigate('settings-general')}
            >
              <Settings size={21} />
            </button>
          </div>
        </header>

        {/* Inline Mobile Search Bar when on Search tab */}
        {current.route === 'search' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              (document.activeElement as HTMLElement | null)?.blur?.();
            }}
            style={{ padding: '10px 16px 8px', flexShrink: 0, position: 'relative' }}
          >
            <Input
              type="search"
              enterKeyHint="search"
              aria-label="Global search"
              leadingIcon={<Search size={19} />}
              placeholder="Search any song, artist, album…"
              value={current.query ?? ''}
              onChange={(e) => navigate('search', { query: e.target.value })}
            />
            {(current.query ?? '').length > 0 && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => navigate('search', { query: '' })}
                style={{
                  position: 'absolute',
                  right: 22,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  width: 34,
                  height: 34,
                  borderRadius: '999px',
                  border: 'none',
                  background: 'var(--bg-surface-hover)',
                  color: 'var(--text-primary)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                ×
              </button>
            )}
          </form>
        )}

        {/* Main Scrollable Page Content with Pull-to-Refresh */}
        <main
          ref={scrollRef}
          className="sn-mobile-scroll"
          onTouchStart={handlePullTouchStart}
          onTouchEnd={handlePullTouchEnd}
        >
          {refreshing && (
            <div className="sn-ptr-pill" role="status">
              <RefreshCw size={15} className="sn-spin" />
              <span>Refreshing library…</span>
            </div>
          )}
          <PageRouter />
        </main>

        {/* Flat Persistent Mini-Player + 5-Tab Mobile Bottom Bar */}
        <div className="sn-mobile-chrome-dock">
          <AnimatePresence>
            {currentTrack && !nowPlayingOpen && (
              <motion.div
                key="mobile-mini-player"
                role="region"
                aria-label="Mini player"
                className="sn-mobile-mini"
                initial={motionSafe ? { opacity: 0, y: 16 } : undefined}
                animate={motionSafe ? { opacity: 1, y: 0 } : undefined}
                exit={motionSafe ? { opacity: 0, y: 12 } : undefined}
                transition={SONORA_SPRING}
                drag={motionSafe ? 'x' : false}
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={0.25}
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
                  style={{ width: 46, height: 46, borderRadius: 6, overflow: 'hidden', flexShrink: 0 }}
                >
                  <Artwork src={currentTrack.artworkPath} alt={currentTrack.albumTitle} size={46} sharp />
                </motion.div>

                <div className="sn-mobile-mini__meta">
                  <span className="sn-mobile-mini__title">{currentTrack.title}</span>
                  <span className="sn-mobile-mini__artist">{currentTrack.artistName}</span>
                </div>

                <AnimatedLikeButton
                  liked={currentTrack.liked}
                  size={20}
                  ariaLabel={currentTrack.liked ? 'Unlike current track' : 'Like current track'}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleCurrentTrackLike();
                  }}
                  style={{
                    minWidth: 48,
                    minHeight: 48,
                    color: currentTrack.liked ? 'var(--accent-coral)' : 'var(--text-primary)',
                  }}
                />

                <motion.button
                  type="button"
                  whileTap={motionSafe ? { scale: 0.9 } : undefined}
                  className="sn-transport-icon"
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  onClick={(e) => {
                    e.stopPropagation();
                    androidBridge.haptic();
                    togglePlayPause();
                  }}
                  style={{ minWidth: 48, minHeight: 48, color: 'var(--text-primary)' }}
                >
                  <AnimatedPlayIcon isPlaying={isPlaying} size={22} />
                </motion.button>

                <div className="sn-mobile-mini__progress" aria-hidden="true">
                  <div className="sn-mobile-mini__progress-fill" style={{ width: `${progressPct}%` }} />
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Clean Flat 5-Tab Bottom Navigation with Spring Sliding Active Indicator */}
          <nav className="sn-mobile-nav" aria-label="Mobile navigation">
            {(
              [
                { id: 'home', label: 'Home', icon: <Home size={22} />, route: 'home' as AppRoute },
                { id: 'search', label: 'Search', icon: <Search size={22} />, route: 'search' as AppRoute },
                { id: 'library', label: 'Your Library', icon: <Library size={22} />, route: 'library' as AppRoute },
                { id: 'discover', label: 'Discover', icon: <Compass size={22} />, route: 'discover' as AppRoute },
              ] as const
            ).map((tab) => {
              const active = current.route === tab.route && !createDrawerOpen;
              return (
                <button
                  key={tab.id}
                  type="button"
                  className={`sn-mobile-nav__btn ${active ? 'sn-mobile-nav__btn--active' : ''}`.trim()}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    androidBridge.haptic();
                    navigate(tab.route);
                  }}
                >
                  {active && (
                    <motion.span
                      layoutId={motionSafe ? 'sonora-mobile-nav-indicator' : undefined}
                      transition={SONORA_SPRING}
                      className="sn-mobile-nav__indicator"
                      aria-hidden="true"
                    />
                  )}
                  <span className="sn-mobile-nav__content">
                    {tab.icon}
                    <span>{tab.label}</span>
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              className={`sn-mobile-nav__btn ${createDrawerOpen ? 'sn-mobile-nav__btn--active' : ''}`.trim()}
              onClick={() => {
                androidBridge.haptic();
                setCreateDrawerOpen(true);
              }}
            >
              {createDrawerOpen && (
                <motion.span
                  layoutId={motionSafe ? 'sonora-mobile-nav-indicator' : undefined}
                  transition={SONORA_SPRING}
                  className="sn-mobile-nav__indicator"
                  aria-hidden="true"
                />
              )}
              <span className="sn-mobile-nav__content">
                <Plus size={23} />
                <span>Create</span>
              </span>
            </button>
          </nav>
        </div>

        {/* Immersive Shared-Element Full-Screen Now Playing Sheet */}
        <MobileNowPlayingSheet
          open={nowPlayingOpen}
          palette={palette}
          onClose={() => setNowPlayingOpen(false)}
        />

        {/* Create Action Bottom Sheet */}
        <AnimatePresence>
          {createDrawerOpen && (
            <motion.div
              className="sn-drawer-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setCreateDrawerOpen(false)}
            >
              <motion.div
                role="dialog"
                aria-label="Create and import"
                className="sn-drawer"
                initial={motionSafe ? { y: '100%' } : undefined}
                animate={motionSafe ? { y: 0 } : undefined}
                exit={motionSafe ? { y: '100%' } : undefined}
                transition={SONORA_SPRING_SHEET}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="sn-drawer__grabber" />
                <button
                  type="button"
                  className="sn-drawer__item"
                  onClick={() => {
                    setCreateDrawerOpen(false);
                    setCreatePlaylistModalOpen(true);
                  }}
                >
                  <ListMusic size={24} style={{ color: 'var(--accent-hover)' }} />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 16 }}>Playlist</div>
                    <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                      Build a custom playlist or rule-based Smart Playlist
                    </div>
                  </div>
                </button>

                {androidBridge.isAndroid() ? (
                  <>
                    <button
                      type="button"
                      className="sn-drawer__item"
                      onClick={() => {
                        setCreateDrawerOpen(false);
                        androidBridge.scanDeviceMusic();
                        pushToast({ tone: 'info', title: 'Scanning music on your Android phone…' });
                      }}
                    >
                      <Smartphone size={24} style={{ color: 'var(--accent-coral)' }} />
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 16 }}>Scan Phone Music</div>
                        <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                          Index all MP3, FLAC, WAV, M4A &amp; OGG songs on your device
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      className="sn-drawer__item"
                      onClick={() => {
                        setCreateDrawerOpen(false);
                        androidBridge.pickSafMusicFolder();
                      }}
                    >
                      <FolderOpen size={24} style={{ color: 'var(--text-secondary)' }} />
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 16 }}>Pick Music Folder</div>
                        <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                          Choose a specific folder via Android Storage Access Framework
                        </div>
                      </div>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="sn-drawer__item"
                    onClick={() => {
                      setCreateDrawerOpen(false);
                      navigate('local-files');
                    }}
                  >
                    <FolderOpen size={24} style={{ color: 'var(--accent-coral)' }} />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 16 }}>Import Local Music</div>
                      <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                        Add local folders and audio files to your library
                      </div>
                    </div>
                  </button>
                )}

                <button
                  type="button"
                  className="sn-drawer__item"
                  onClick={() => {
                    setCreateDrawerOpen(false);
                    navigate('podcasts');
                  }}
                >
                  <Mic2 size={24} style={{ color: 'var(--text-secondary)' }} />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 16 }}>Subscribe to Podcast RSS</div>
                    <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                      Stream episodes or download for offline playback
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  className="sn-drawer__item"
                  onClick={() => {
                    setCreateDrawerOpen(false);
                    navigate('discover');
                  }}
                >
                  <Sparkles size={24} style={{ color: 'var(--accent-hover)' }} />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 16 }}>Stream Full Global Music</div>
                    <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                      Discover Audius full tracks, Jamendo, and live radio worldwide
                    </div>
                  </div>
                </button>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Mobile Profile / Quick Navigation Drawer */}
        <AnimatePresence>
          {accountDrawerOpen && (
            <motion.div
              className="sn-drawer-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setAccountDrawerOpen(false)}
            >
              <motion.div
                role="dialog"
                aria-label="Account and app menu"
                className="sn-drawer"
                initial={motionSafe ? { y: '100%' } : undefined}
                animate={motionSafe ? { y: 0 } : undefined}
                exit={motionSafe ? { y: '100%' } : undefined}
                transition={SONORA_SPRING_SHEET}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="sn-drawer__grabber" />
                <div style={{ padding: '4px 12px 12px', borderBottom: '1px solid var(--border-subtle)' }}>
                  <div style={{ fontWeight: 800, fontSize: 17 }}>{currentUser.displayName}</div>
                  <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                    {currentUser.isGuest ? 'Offline Guest Profile' : `@${currentUser.username}`}
                  </div>
                </div>

                {[
                  { label: 'Liked Songs', icon: <Heart size={21} />, route: 'liked-songs' as AppRoute },
                  { label: 'Local Music & Storage', icon: <FolderOpen size={21} />, route: 'local-files' as AppRoute },
                  { label: 'Downloads & Offline', icon: <Compass size={21} />, route: 'downloads' as AppRoute },
                  { label: 'Equalizer & Audio DSP', icon: <Sliders size={21} />, route: 'equalizer' as AppRoute },
                  { label: 'Profile & Account', icon: <User size={21} />, route: 'profile' as AppRoute },
                  { label: 'Settings', icon: <Settings size={21} />, route: 'settings-general' as AppRoute },
                  { label: 'About SONORA', icon: <Info size={21} />, route: 'about' as AppRoute },
                ].map((item) => (
                  <button
                    key={item.route}
                    type="button"
                    className="sn-drawer__item"
                    onClick={() => {
                      setAccountDrawerOpen(false);
                      navigate(item.route);
                    }}
                  >
                    {item.icon}
                    <span style={{ fontWeight: 600, fontSize: 15.5 }}>{item.label}</span>
                  </button>
                ))}

                <button
                  type="button"
                  className="sn-drawer__item"
                  onClick={() => {
                    toggleTheme();
                    setAccountDrawerOpen(false);
                  }}
                >
                  {theme === 'dark' ? <Sun size={21} /> : <Moon size={21} />}
                  <span style={{ fontWeight: 600, fontSize: 15.5 }}>
                    {theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                  </span>
                </button>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </LayoutGroup>
  );
};
