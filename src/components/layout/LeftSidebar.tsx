import React, { useCallback, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Clock,
  Disc3,
  Download,
  FolderOpen,
  Heart,
  Home,
  Info,
  Library,
  ListMusic,
  Mic2,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sliders,
  User,
  Users,
} from 'lucide-react';
import { SonoraLogo } from '@/components/brand/SonoraLogo';
import { Button, Tooltip } from '@/components/ui';
import { useLayoutStore } from '@/stores/layoutStore';
import { useNavigationStore } from '@/stores/navigationStore';
import type { AppRoute } from '@/types/domain';

interface NavEntry {
  route: AppRoute;
  label: string;
  icon: React.ReactNode;
}

const PRIMARY_NAV: NavEntry[] = [
  { route: 'home', label: 'Home', icon: <Home size={17} /> },
  { route: 'search', label: 'Search', icon: <Search size={17} /> },
  { route: 'library', label: 'Your Library', icon: <Library size={17} /> },
];

const LIBRARY_NAV: NavEntry[] = [
  { route: 'playlists', label: 'Playlists', icon: <ListMusic size={16} /> },
  { route: 'liked-songs', label: 'Liked Songs', icon: <Heart size={16} /> },
  { route: 'albums', label: 'Albums', icon: <Disc3 size={16} /> },
  { route: 'artists', label: 'Artists', icon: <User size={16} /> },
  { route: 'podcasts', label: 'Podcasts', icon: <Mic2 size={16} /> },
  { route: 'audiobooks', label: 'Audiobooks', icon: <BookOpen size={16} /> },
  { route: 'recently-played', label: 'Recently Played', icon: <Clock size={16} /> },
  { route: 'downloads', label: 'Downloads', icon: <Download size={16} /> },
  { route: 'local-files', label: 'Local Files', icon: <FolderOpen size={16} /> },
];

const STUDIO_NAV: NavEntry[] = [
  { route: 'equalizer', label: 'Equalizer', icon: <Sliders size={16} /> },
  { route: 'friends-activity', label: 'Friends Activity', icon: <Users size={16} /> },
  { route: 'settings-general', label: 'Settings', icon: <Settings size={16} /> },
  { route: 'update-center', label: 'Update Center', icon: <RefreshCw size={16} /> },
  { route: 'about', label: 'About SONORA', icon: <Info size={16} /> },
];

export const LeftSidebar: React.FC = () => {
  const {
    leftSidebarWidth,
    leftSidebarCollapsed,
    libraryExpanded,
    setLeftSidebarWidth,
    toggleLeftSidebarCollapsed,
    toggleLibraryExpanded,
    setCreatePlaylistModalOpen,
  } = useLayoutStore();

  const currentRoute = useNavigationStore((s) => s.current.route);
  const navigate = useNavigationStore((s) => s.navigate);
  const [resizing, setResizing] = useState(false);

  const startResize = useCallback(
    (e: React.MouseEvent) => {
      if (leftSidebarCollapsed) return;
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
    [leftSidebarCollapsed, leftSidebarWidth, setLeftSidebarWidth]
  );

  const renderNavItem = (item: NavEntry) => {
    const active =
      currentRoute === item.route ||
      (item.route === 'settings-general' && currentRoute.startsWith('settings-'));

    const btn = (
      <button
        key={item.route}
        type="button"
        className={`sn-nav-item ${active ? 'sn-nav-item--active' : ''} ${
          leftSidebarCollapsed ? 'sn-nav-item--collapsed' : ''
        }`.trim()}
        aria-current={active ? 'page' : undefined}
        aria-label={leftSidebarCollapsed ? item.label : undefined}
        onClick={() => navigate(item.route)}
      >
        {item.icon}
        {!leftSidebarCollapsed && <span className="sn-nav-item__label">{item.label}</span>}
      </button>
    );

    return leftSidebarCollapsed ? (
      <Tooltip key={item.route} content={item.label}>
        {btn}
      </Tooltip>
    ) : (
      btn
    );
  };

  return (
    <aside
      aria-label="Primary navigation"
      className="sn-left-sidebar"
      style={{ width: leftSidebarCollapsed ? 72 : leftSidebarWidth }}
    >
      <div className="sn-left-sidebar__header">
        <button
          type="button"
          onClick={() => navigate('home')}
          style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
          aria-label="Go to SONORA Home"
        >
          <SonoraLogo size={30} showWordmark={!leftSidebarCollapsed} />
        </button>

        {!leftSidebarCollapsed && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Collapse sidebar"
            onClick={toggleLeftSidebarCollapsed}
            style={{ width: 30, height: 30 }}
          >
            <PanelLeftClose size={16} />
          </Button>
        )}
      </div>

      {leftSidebarCollapsed && (
        <div style={{ display: 'flex', justifyContent: 'center', paddingBottom: 8 }}>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Expand sidebar"
            onClick={toggleLeftSidebarCollapsed}
            style={{ width: 32, height: 32 }}
          >
            <PanelLeftOpen size={16} />
          </Button>
        </div>
      )}

      <div className="sn-left-sidebar__scroll">
        <nav className="sn-nav-section" aria-label="Main views">
          {PRIMARY_NAV.map(renderNavItem)}
        </nav>

        <div className="sn-nav-divider" />

        <div className="sn-nav-section">
          {!leftSidebarCollapsed && (
            <button
              type="button"
              className="sn-nav-section__header"
              onClick={toggleLibraryExpanded}
              aria-expanded={libraryExpanded}
            >
              <span>Collection</span>
              {libraryExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </button>
          )}

          {(libraryExpanded || leftSidebarCollapsed) && LIBRARY_NAV.map(renderNavItem)}

          <button
            type="button"
            className={`sn-nav-item ${leftSidebarCollapsed ? 'sn-nav-item--collapsed' : ''}`.trim()}
            onClick={() => setCreatePlaylistModalOpen(true)}
            style={{ color: 'var(--accent-primary)', marginTop: 4 }}
            aria-label="Create Playlist"
          >
            <Plus size={16} />
            {!leftSidebarCollapsed && <span className="sn-nav-item__label">Create Playlist</span>}
          </button>
        </div>

        <div className="sn-nav-divider" />

        <nav className="sn-nav-section" aria-label="Studio & settings">
          {!leftSidebarCollapsed && (
            <span className="sn-nav-section__header" style={{ cursor: 'default' }}>
              Studio &amp; System
            </span>
          )}
          {STUDIO_NAV.map(renderNavItem)}
        </nav>
      </div>

      {!leftSidebarCollapsed && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize navigation sidebar"
          className={`sn-resize-handle sn-resize-handle--right ${
            resizing ? 'sn-resize-handle--active' : ''
          }`.trim()}
          onMouseDown={startResize}
        />
      )}
    </aside>
  );
};
