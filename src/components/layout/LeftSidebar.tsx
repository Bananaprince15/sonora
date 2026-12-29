import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  BookOpen,
  ChevronRight,
  Clock,
  Compass,
  Disc3,
  Download,
  FolderOpen,
  Heart,
  Home,
  Library,
  ListMusic,
  Mic2,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  User,
  X,
} from 'lucide-react';
import { SonoraLogo } from '@/components/brand/SonoraLogo';
import { Button, Tooltip } from '@/components/ui';
import { ContextMenu } from '@/components/ui/ContextMenu';
import { useLayoutStore } from '@/stores/layoutStore';
import { useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import type { ContextMenuEntry } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import type { AppRoute } from '@/types/domain';
import { resolveArtworkSrc } from '@/utils/artwork';

type SidebarFilter = 'all' | 'playlists' | 'artists' | 'albums' | 'podcasts' | 'local';
type SidebarSort = 'recents' | 'alpha';

interface LibraryListItem {
  key: string;
  route: AppRoute;
  entityId?: string;
  title: string;
  subtitle: string;
  category: SidebarFilter;
  artwork?: string | null;
  circle?: boolean;
  likedStyle?: boolean;
  icon: React.ReactNode;
  playlistId?: string;
}

export const LeftSidebar: React.FC = () => {
  const {
    leftSidebarWidth,
    leftSidebarCollapsed,
    setLeftSidebarWidth,
    toggleLeftSidebarCollapsed,
    setCreatePlaylistModalOpen,
  } = useLayoutStore();

  const current = useNavigationStore((s) => s.current);
  const navigate = useNavigationStore((s) => s.navigate);
  const { tracks, playlists, albums, artists, podcasts, audiobooks, recentlyPlayed, downloads, deletePlaylist, duplicatePlaylist } =
    useLibraryStore();
  const pushToast = useUiStore((s) => s.pushToast);

  const [resizing, setResizing] = useState(false);
  const [filter, setFilter] = useState<SidebarFilter>('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [sortBy, setSortBy] = useState<SidebarSort>('recents');
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; items: ContextMenuEntry[] } | null>(null);
  const chipsRef = useRef<HTMLDivElement | null>(null);

  const scrollChipsRight = () => {
    const el = chipsRef.current;
    if (!el) return;
    if (el.scrollLeft + el.clientWidth >= el.scrollWidth - 8) {
      el.scrollTo({ left: 0, behavior: 'smooth' });
    } else {
      el.scrollBy({ left: 140, behavior: 'smooth' });
    }
  };

  const startResize = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      setResizing(true);
      const startX = e.clientX;
      const startWidth = leftSidebarWidth;

      const onMove = (moveEvent: MouseEvent) => {
        setLeftSidebarWidth(startWidth + (moveEvent.clientX - startX));
      };
      const onUp = () => {
        setResizing(false);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [leftSidebarWidth, setLeftSidebarWidth]
  );

  const likedSongs = useLibraryStore((s) => s.likedSongs);
  const likedCount = likedSongs.length;

  const libraryItems = useMemo<LibraryListItem[]>(() => {
    const pinned: LibraryListItem[] = [
      {
        key: 'liked-songs',
        route: 'liked-songs',
        title: 'Liked Songs',
        subtitle: `Playlist · ${likedCount} ${likedCount === 1 ? 'song' : 'songs'}`,
        category: 'playlists',
        likedStyle: true,
        icon: <Heart size={18} fill="currentColor" />,
      },
      {
        key: 'recently-played',
        route: 'recently-played',
        title: 'Recently Played',
        subtitle: `History · ${recentlyPlayed.length} tracks`,
        category: 'local',
        icon: <Clock size={18} />,
      },
      {
        key: 'local-files',
        route: 'local-files',
        title: 'Local Files',
        subtitle: `Local · ${tracks.filter((t) => t.providerId === 'local').length} tracks`,
        category: 'local',
        icon: <FolderOpen size={18} />,
      },
      {
        key: 'downloads',
        route: 'downloads',
        title: 'Downloads',
        subtitle: `Offline · ${downloads.length} items`,
        category: 'local',
        icon: <Download size={18} />,
      },
      {
        key: 'podcasts',
        route: 'podcasts',
        title: 'Podcasts',
        subtitle: `Shows · ${podcasts.length} followed`,
        category: 'podcasts',
        icon: <Mic2 size={18} />,
      },
      {
        key: 'audiobooks',
        route: 'audiobooks',
        title: 'Audiobooks',
        subtitle: `Library · ${audiobooks.length} titles`,
        category: 'podcasts',
        icon: <BookOpen size={18} />,
      },
    ];

    const playlistRows: LibraryListItem[] = playlists.map((pl) => ({
      key: `pl-${pl.id}`,
      route: 'playlist-detail',
      entityId: pl.id,
      title: pl.name,
      subtitle: `${pl.isSmart ? 'Smart Playlist' : 'Playlist'} · ${pl.trackCount} songs`,
      category: 'playlists',
      artwork: pl.artworkPath,
      icon: <ListMusic size={18} />,
      playlistId: pl.id,
    }));

    const albumRows: LibraryListItem[] = albums.map((al) => ({
      key: `al-${al.id}`,
      route: 'album-detail',
      entityId: al.id,
      title: al.title,
      subtitle: `Album · ${al.artistName}`,
      category: 'albums',
      artwork: al.artworkPath,
      icon: <Disc3 size={18} />,
    }));

    const artistRows: LibraryListItem[] = artists.map((ar) => ({
      key: `ar-${ar.id}`,
      route: 'artist-detail',
      entityId: ar.id,
      title: ar.name,
      subtitle: 'Artist',
      category: 'artists',
      artwork: ar.artworkPath,
      circle: true,
      icon: <User size={18} />,
    }));

    let combined = [...pinned, ...playlistRows, ...albumRows, ...artistRows];
    if (filter !== 'all') {
      combined = combined.filter((item) => item.category === filter);
    }
    const q = searchText.trim().toLowerCase();
    if (q) {
      combined = combined.filter(
        (item) => item.title.toLowerCase().includes(q) || item.subtitle.toLowerCase().includes(q)
      );
    }
    if (sortBy === 'alpha') {
      combined = [...combined].sort((a, b) => a.title.localeCompare(b.title));
    }
    return combined;
  }, [
    likedCount,
    recentlyPlayed.length,
    tracks,
    downloads.length,
    podcasts.length,
    audiobooks.length,
    playlists,
    albums,
    artists,
    filter,
    searchText,
    sortBy,
  ]);

  const width = leftSidebarCollapsed ? 76 : leftSidebarWidth;

  const isItemActive = (item: LibraryListItem) => {
    if (item.entityId) {
      return current.route === item.route && current.entityId === item.entityId;
    }
    return current.route === item.route;
  };

  const handleRowContextMenu = (e: React.MouseEvent, item: LibraryListItem) => {
    if (!item.playlistId) return;
    e.preventDefault();
    const plId = item.playlistId;
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          id: 'open',
          label: 'Open playlist',
          onSelect: () => navigate('playlist-detail', { entityId: plId }),
        },
        {
          id: 'dup',
          label: 'Duplicate playlist',
          onSelect: () => {
            void duplicatePlaylist(plId);
            pushToast({ tone: 'info', title: `Duplicated "${item.title}"` });
          },
        },
        {
          id: 'del',
          label: 'Delete playlist',
          danger: true,
          onSelect: () => {
            void deletePlaylist(plId);
            pushToast({ tone: 'warning', title: `Deleted "${item.title}"` });
          },
        },
      ],
    });
  };

  return (
    <aside
      aria-label="Primary Navigation and Library"
      className="sn-left-sidebar"
      style={{ width }}
    >
      {/* Top Panel: Brand + Home & Search */}
      <div className="sn-sidebar-panel sn-sidebar-nav-box">
        <div
          className="sn-sidebar-brand-row"
          style={leftSidebarCollapsed ? { justifyContent: 'center', padding: '2px 0 6px' } : undefined}
        >
          <button
            type="button"
            className="sn-link-btn"
            style={{ textDecoration: 'none' }}
            aria-label="SONORA Home"
            onClick={() => navigate('home')}
          >
            <SonoraLogo size={26} showWordmark={!leftSidebarCollapsed} />
          </button>
          {!leftSidebarCollapsed && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Collapse sidebar"
              onClick={toggleLeftSidebarCollapsed}
              style={{ width: 28, height: 28 }}
            >
              <PanelLeftClose size={16} />
            </Button>
          )}
        </div>

        <nav aria-label="Main navigation" style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {[
            { route: 'home' as AppRoute, label: 'Home', icon: <Home size={20} /> },
            { route: 'search' as AppRoute, label: 'Search', icon: <Search size={20} /> },
            { route: 'discover' as AppRoute, label: 'Discover', icon: <Compass size={20} /> },
          ].map((item) => {
            const active = current.route === item.route;
            const btn = (
              <button
                key={item.route}
                type="button"
                aria-label={item.label}
                className={[
                  'sn-nav-item',
                  active ? 'sn-nav-item--active' : '',
                  leftSidebarCollapsed ? 'sn-nav-item--collapsed' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                aria-current={active ? 'page' : undefined}
                onClick={() => navigate(item.route)}
              >
                {item.icon}
                {!leftSidebarCollapsed && <span>{item.label}</span>}
              </button>
            );
            return leftSidebarCollapsed ? (
              <Tooltip key={item.route} content={item.label}>
                {btn}
              </Tooltip>
            ) : (
              btn
            );
          })}
        </nav>
      </div>

      {/* Bottom Panel: Spotify-style Your Library */}
      <div className="sn-sidebar-panel sn-sidebar-library-box">
        <div
          className="sn-sidebar-library__header"
          style={leftSidebarCollapsed ? { flexDirection: 'column', padding: '12px 8px 6px' } : undefined}
        >
          <button
            type="button"
            className="sn-sidebar-library__toggle"
            aria-label={leftSidebarCollapsed ? 'Expand Your Library' : 'Your Library'}
            onClick={() => {
              if (leftSidebarCollapsed) {
                toggleLeftSidebarCollapsed();
              } else {
                navigate('library');
              }
            }}
            style={
              current.route === 'library'
                ? { color: 'var(--text-primary)' }
                : undefined
            }
          >
            {leftSidebarCollapsed ? <PanelLeftOpen size={20} /> : <Library size={20} />}
            {!leftSidebarCollapsed && <span>Your Library</span>}
          </button>

          <Tooltip content="Create playlist">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Create playlist"
              onClick={() => setCreatePlaylistModalOpen(true)}
              style={{ width: 30, height: 30 }}
            >
              <Plus size={18} />
            </Button>
          </Tooltip>
        </div>

        {!leftSidebarCollapsed && (
          <>
            <div className="sn-sidebar-chips-wrap">
              <div ref={chipsRef} className="sn-sidebar-chips" role="group" aria-label="Filter library">
                {filter !== 'all' && (
                  <button
                    type="button"
                    className="sn-chip"
                    aria-label="Clear filter"
                    onClick={() => setFilter('all')}
                    style={{ width: 32, padding: 0, justifyContent: 'center' }}
                  >
                    <X size={14} />
                  </button>
                )}
                {(
                  [
                    { id: 'playlists', label: 'Playlists' },
                    { id: 'artists', label: 'Artists' },
                    { id: 'albums', label: 'Albums' },
                    { id: 'podcasts', label: 'Podcasts' },
                    { id: 'local', label: 'Local' },
                  ] as { id: SidebarFilter; label: string }[]
                ).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    className={`sn-chip ${filter === chip.id ? 'sn-chip--active' : ''}`.trim()}
                    onClick={() => setFilter(filter === chip.id ? 'all' : chip.id)}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="sn-sidebar-chips__next"
                aria-label="Scroll library filters"
                onClick={scrollChipsRight}
              >
                <ChevronRight size={14} />
              </button>
            </div>

            <div className="sn-sidebar-search-row">
              {searchOpen ? (
                <div
                  className="sn-input-wrap"
                  style={{ height: 30, flex: 1, padding: '0 8px', background: 'var(--bg-surface-secondary)' }}
                >
                  <Search size={13} className="sn-input__icon" />
                  <input
                    type="text"
                    className="sn-input"
                    aria-label="Search in Your Library"
                    placeholder="Search in Your Library"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    autoFocus
                    style={{ fontSize: 12.5 }}
                  />
                  <button
                    type="button"
                    aria-label="Close library search"
                    onClick={() => {
                      setSearchText('');
                      setSearchOpen(false);
                    }}
                    style={{ border: 'none', background: 'transparent', color: 'var(--text-secondary)', display: 'flex' }}
                  >
                    <X size={13} />
                  </button>
                </div>
              ) : (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Search in Your Library"
                  style={{ width: 28, height: 28 }}
                  onClick={() => setSearchOpen(true)}
                >
                  <Search size={15} />
                </Button>
              )}

              <button
                type="button"
                className="sn-btn sn-btn--ghost"
                style={{ height: 28, padding: '0 8px', fontSize: 12, fontWeight: 500 }}
                onClick={() => setSortBy((s) => (s === 'recents' ? 'alpha' : 'recents'))}
              >
                <span>{sortBy === 'recents' ? 'Recents' : 'A–Z'}</span>
                <ArrowUpDown size={12} />
              </button>
            </div>
          </>
        )}

        <div className="sn-sidebar-scroll" role="list" aria-label="Library items">
          {libraryItems.map((item) => {
            const active = isItemActive(item);
            const artUrl = resolveArtworkSrc(item.artwork);
            const row = (
              <button
                key={item.key}
                type="button"
                role="listitem"
                aria-label={leftSidebarCollapsed ? item.title : undefined}
                className={[
                  'sn-lib-row',
                  active ? 'sn-lib-row--active' : '',
                  leftSidebarCollapsed ? 'sn-lib-row--collapsed' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() =>
                  navigate(item.route, item.entityId ? { entityId: item.entityId } : undefined)
                }
                onContextMenu={(e) => handleRowContextMenu(e, item)}
              >
                <div
                  className={[
                    'sn-lib-row__thumb',
                    item.circle ? 'sn-lib-row__thumb--circle' : '',
                    item.likedStyle ? 'sn-lib-row__thumb--liked' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  {artUrl ? <img src={artUrl} alt={item.title} loading="lazy" /> : item.icon}
                </div>
                {!leftSidebarCollapsed && (
                  <div className="sn-lib-row__meta">
                    <span className="sn-lib-row__title">{item.title}</span>
                    <span className="sn-lib-row__sub">{item.subtitle}</span>
                  </div>
                )}
              </button>
            );

            return leftSidebarCollapsed ? (
              <Tooltip key={item.key} content={item.title}>
                {row}
              </Tooltip>
            ) : (
              row
            );
          })}
        </div>
      </div>

      {!leftSidebarCollapsed && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize left sidebar"
          className={`sn-resize-handle sn-resize-handle--right ${
            resizing ? 'sn-resize-handle--active' : ''
          }`.trim()}
          onMouseDown={startResize}
        />
      )}

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items}
          onClose={() => setContextMenu(null)}
        />
      )}
    </aside>
  );
};
