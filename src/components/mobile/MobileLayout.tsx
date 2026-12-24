import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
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
  Pause,
  Play,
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
import { extractArtworkPalette, type AmbientPalette } from '@/utils/colorExtract';

const DEFAULT_PALETTE: AmbientPalette = {
  primaryHex: '#1f4d3a',
  deepHex: '#0d1f18',
  surfaceTint: '#242424',
};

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
  const animationsEnabled = useUiStore((s) => s.animationsEnabled);
  const pushToast = useUiStore((s) => s.pushToast);

  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [createDrawerOpen, setCreateDrawerOpen] = useState(false);
  const [accountDrawerOpen, setAccountDrawerOpen] = useState(false);
  const [palette, setPalette] = useState<AmbientPalette>(DEFAULT_PALETTE);

  // Pull-to-refresh touch tracking
  const scrollRef = useRef<HTMLElement | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const miniSwipeXRef = useRef<number | null>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [current.route, current.entityId]);

  useEffect(() => {
    if (!currentTrack) {
      setPalette(DEFAULT_PALETTE);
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

  // Handle Android hardware Back button when full-screen sheets are open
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
    <div className="sn-mobile-shell" data-mobile-shell="true">
      {/* Compact Spotify-style Mobile Top Bar */}
      <header className="sn-mobile-header">
        <div className="sn-mobile-header__left">
          {!isRootRoute && canGoBack() ? (
            <button
              type="button"
              className="sn-nav-circle-btn"
              aria-label="Go back"
              onClick={goBack}
            >
              <ChevronLeft size={20} />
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
            <SonoraLogo size={24} />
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
              <Smartphone size={18} />
            </button>
          )}
          <button
            type="button"
            className="sn-transport-icon"
            aria-label="Open Equalizer"
            onClick={() => navigate('equalizer')}
          >
            <Sliders size={18} />
          </button>
          <button
            type="button"
            className="sn-transport-icon"
            aria-label="Open Settings"
            onClick={() => navigate('settings-general')}
          >
            <Settings size={18} />
          </button>
        </div>
      </header>

      {/* Inline Mobile Search Bar when on Search tab */}
      {current.route === 'search' && (
        <div style={{ padding: '0 16px 10px', flexShrink: 0 }}>
          <Input
            aria-label="Global search"
            leadingIcon={<Search size={17} />}
            placeholder="What do you want to listen to?"
            value={current.query ?? ''}
            onChange={(e) => navigate('search', { query: e.target.value })}
          />
        </div>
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
            <RefreshCw size={13} className="sn-spin" />
            <span>Refreshing library…</span>
          </div>
        )}
        <PageRouter />
      </main>

      {/* Floating Persistent Mini-Player + 5-Tab Mobile Bottom Navigation */}
      <div className="sn-mobile-chrome-dock">
        {currentTrack && (
          <div
            role="region"
            aria-label="Mini player"
            className="sn-mobile-mini"
            style={{ '--mini-tint': palette.surfaceTint } as React.CSSProperties}
            onClick={() => {
              androidBridge.haptic();
              setNowPlayingOpen(true);
            }}
            onTouchStart={(e) => {
              miniSwipeXRef.current = e.touches[0]?.clientX ?? null;
            }}
            onTouchEnd={(e) => {
              const startX = miniSwipeXRef.current;
              miniSwipeXRef.current = null;
              if (startX === null) return;
              const dx = (e.changedTouches[0]?.clientX ?? startX) - startX;
              if (dx < -56) {
                androidBridge.haptic();
                nextTrack();
              } else if (dx > 56) {
                androidBridge.haptic();
                previousTrack();
              }
            }}
          >
            <Artwork src={currentTrack.artworkPath} alt={currentTrack.albumTitle} size={42} sharp />

            <div className="sn-mobile-mini__meta">
              <span className="sn-mobile-mini__title">{currentTrack.title}</span>
              <span className="sn-mobile-mini__artist">{currentTrack.artistName}</span>
            </div>

            <button
              type="button"
              className="sn-transport-icon"
              aria-label={currentTrack.liked ? 'Unlike current track' : 'Like current track'}
              onClick={(e) => {
                e.stopPropagation();
                toggleCurrentTrackLike();
              }}
              style={{
                width: 34,
                height: 34,
                color: currentTrack.liked ? 'var(--accent-primary)' : '#FFFFFF',
              }}
            >
              <Heart size={18} fill={currentTrack.liked ? 'var(--accent-primary)' : 'none'} />
            </button>

            <button
              type="button"
              className="sn-transport-icon"
              aria-label={isPlaying ? 'Pause' : 'Play'}
              onClick={(e) => {
                e.stopPropagation();
                androidBridge.haptic();
                togglePlayPause();
              }}
              style={{ width: 36, height: 36, color: '#FFFFFF' }}
            >
              {isPlaying ? (
                <Pause size={20} fill="currentColor" strokeWidth={0} />
              ) : (
                <Play size={20} fill="currentColor" strokeWidth={0} style={{ marginLeft: 2 }} />
              )}
            </button>

            <div className="sn-mobile-mini__progress" aria-hidden="true">
              <div className="sn-mobile-mini__progress-fill" style={{ width: `${progressPct}%` }} />
            </div>
          </div>
        )}

        {/* 5-Tab Persistent Bottom Navigation */}
        <nav className="sn-mobile-nav" aria-label="Mobile navigation">
          {(
            [
              { id: 'home', label: 'Home', icon: <Home size={21} />, route: 'home' as AppRoute },
              { id: 'search', label: 'Search', icon: <Search size={21} />, route: 'search' as AppRoute },
              { id: 'library', label: 'Your Library', icon: <Library size={21} />, route: 'library' as AppRoute },
              { id: 'discover', label: 'Discover', icon: <Compass size={21} />, route: 'discover' as AppRoute },
            ] as const
          ).map((tab) => {
            const active = current.route === tab.route;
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
                {tab.icon}
                <span>{tab.label}</span>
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
            <Plus size={22} />
            <span>Create</span>
          </button>
        </nav>
      </div>

      {/* Immersive Full-Screen Now Playing Sheet */}
      <MobileNowPlayingSheet
        open={nowPlayingOpen}
        palette={palette}
        onClose={() => setNowPlayingOpen(false)}
      />

      {/* Spotify-Style "Create" Action Bottom Sheet */}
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
              initial={animationsEnabled ? { y: '100%' } : undefined}
              animate={animationsEnabled ? { y: 0 } : undefined}
              exit={animationsEnabled ? { y: '100%' } : undefined}
              transition={{ type: 'spring', stiffness: 420, damping: 36 }}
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
                <ListMusic size={22} style={{ color: 'var(--accent-primary)' }} />
                <div>
                  <div style={{ fontWeight: 700, fontSize: 15 }}>Playlist</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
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
                    <Smartphone size={22} style={{ color: 'var(--accent-primary)' }} />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 15 }}>Scan Phone Music</div>
                      <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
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
                    <FolderOpen size={22} style={{ color: 'var(--text-secondary)' }} />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 15 }}>Pick Music Folder</div>
                      <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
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
                  <FolderOpen size={22} style={{ color: 'var(--accent-primary)' }} />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 15 }}>Import Local Music</div>
                    <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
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
                <Mic2 size={22} style={{ color: 'var(--text-secondary)' }} />
                <div>
                  <div style={{ fontWeight: 700, fontSize: 15 }}>Subscribe to Podcast RSS</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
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
                <Sparkles size={22} style={{ color: 'var(--text-secondary)' }} />
                <div>
                  <div style={{ fontWeight: 700, fontSize: 15 }}>Stream Global Radio</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                    Listen live to worldwide music stations without downloading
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
              initial={animationsEnabled ? { y: '100%' } : undefined}
              animate={animationsEnabled ? { y: 0 } : undefined}
              exit={animationsEnabled ? { y: '100%' } : undefined}
              transition={{ type: 'spring', stiffness: 420, damping: 36 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="sn-drawer__grabber" />
              <div style={{ padding: '4px 10px 10px', borderBottom: '1px solid var(--border-subtle)' }}>
                <div style={{ fontWeight: 700, fontSize: 16 }}>{currentUser.displayName}</div>
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  {currentUser.isGuest ? 'Offline Guest Profile' : `@${currentUser.username}`}
                </div>
              </div>

              {[
                { label: 'Liked Songs', icon: <Heart size={19} />, route: 'liked-songs' as AppRoute },
                { label: 'Local Music & Storage', icon: <FolderOpen size={19} />, route: 'local-files' as AppRoute },
                { label: 'Downloads & Offline', icon: <Compass size={19} />, route: 'downloads' as AppRoute },
                { label: 'Equalizer & Audio DSP', icon: <Sliders size={19} />, route: 'equalizer' as AppRoute },
                { label: 'Profile & Account', icon: <User size={19} />, route: 'profile' as AppRoute },
                { label: 'Settings', icon: <Settings size={19} />, route: 'settings-general' as AppRoute },
                { label: 'About SONORA', icon: <Info size={19} />, route: 'about' as AppRoute },
              ].map((item) => (
                <button
                  key={item.route}
                  type="button"
                  className="sn-drawer__item"
                  style={{ padding: '10px' }}
                  onClick={() => {
                    setAccountDrawerOpen(false);
                    navigate(item.route);
                  }}
                >
                  {item.icon}
                  <span style={{ fontWeight: 600, fontSize: 14.5 }}>{item.label}</span>
                </button>
              ))}

              <button
                type="button"
                className="sn-drawer__item"
                style={{ padding: '10px' }}
                onClick={() => {
                  toggleTheme();
                  setAccountDrawerOpen(false);
                }}
              >
                {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
                <span style={{ fontWeight: 600, fontSize: 14.5 }}>
                  {theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                </span>
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
