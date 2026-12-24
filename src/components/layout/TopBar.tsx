import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Info,
  Moon,
  RefreshCw,
  Search,
  Settings,
  Sliders,
  Sun,
  User,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { Button, Input, Tooltip } from '@/components/ui';
import { useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { useThemeStore } from '@/stores/themeStore';

interface TopBarProps {
  searchInputRef: React.RefObject<HTMLInputElement | null>;
}

export const TopBar: React.FC<TopBarProps> = ({ searchInputRef }) => {
  const { current, navigate, goBack, goForward, canGoBack, canGoForward } = useNavigationStore();
  const { theme, toggleTheme } = useThemeStore();
  const currentUser = useLibraryStore((s) => s.currentUser);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const searchValue = current.route === 'search' ? current.query ?? '' : '';

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const initial = (currentUser.displayName || 'S').trim().charAt(0).toUpperCase();

  return (
    <header className="sn-header-bar">
      <div className="sn-header-bar__left">
        <button
          type="button"
          className="sn-nav-circle-btn"
          aria-label="Go back"
          disabled={!canGoBack()}
          onClick={goBack}
        >
          <ChevronLeft size={19} />
        </button>
        <button
          type="button"
          className="sn-nav-circle-btn"
          aria-label="Go forward"
          disabled={!canGoForward()}
          onClick={goForward}
        >
          <ChevronRight size={19} />
        </button>
      </div>

      <div className="sn-header-bar__search">
        <div style={{ position: 'relative' }}>
          <Input
            ref={searchInputRef}
            aria-label="Global search"
            leadingIcon={<Search size={17} />}
            placeholder="What do you want to play?"
            value={searchValue}
            onFocus={() => {
              if (current.route !== 'search') {
                navigate('search', { query: '' });
              }
            }}
            onChange={(e) => {
              navigate('search', { query: e.target.value });
            }}
          />
          {searchValue && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => navigate('search', { query: '' })}
              style={{
                position: 'absolute',
                right: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                border: 'none',
                background: 'transparent',
                color: 'var(--text-secondary)',
                display: 'flex',
                padding: 4,
              }}
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      <div className="sn-header-bar__right" ref={menuRef}>
        <Tooltip content="Friends Activity" placement="bottom">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Friends Activity"
            onClick={() => navigate('friends-activity')}
            style={{ color: current.route === 'friends-activity' ? 'var(--text-primary)' : undefined }}
          >
            <Users size={17} />
          </Button>
        </Tooltip>

        <Tooltip content={theme === 'dark' ? 'Light theme' : 'Dark theme'} placement="bottom">
          <Button
            variant="ghost"
            size="icon"
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            onClick={toggleTheme}
          >
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </Button>
        </Tooltip>

        {menuOpen ? (
          <button
            type="button"
            className="sn-avatar-btn"
            aria-label="Account and settings menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(false)}
          >
            {initial}
          </button>
        ) : (
          <Tooltip content={currentUser.displayName} placement="bottom">
            <button
              type="button"
              className="sn-avatar-btn"
              aria-label="Account and settings menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(true)}
            >
              {initial}
            </button>
          </Tooltip>
        )}

        {menuOpen && (
          <div className="sn-popover sn-popover--down" role="menu" aria-label="Account menu" style={{ width: 210 }}>
            <button
              type="button"
              role="menuitem"
              className="sn-context-menu__item"
              onClick={() => {
                navigate('profile');
                setMenuOpen(false);
              }}
            >
              <span>Profile</span>
              <User size={14} style={{ color: 'var(--text-secondary)' }} />
            </button>
            <button
              type="button"
              role="menuitem"
              className="sn-context-menu__item"
              onClick={() => {
                navigate('settings-account');
                setMenuOpen(false);
              }}
            >
              <span>Account</span>
              <UserCog size={14} style={{ color: 'var(--text-secondary)' }} />
            </button>
            <button
              type="button"
              role="menuitem"
              className="sn-context-menu__item"
              onClick={() => {
                navigate('equalizer');
                setMenuOpen(false);
              }}
            >
              <span>Equalizer</span>
              <Sliders size={14} style={{ color: 'var(--text-secondary)' }} />
            </button>
            <button
              type="button"
              role="menuitem"
              className="sn-context-menu__item"
              onClick={() => {
                navigate('settings-general');
                setMenuOpen(false);
              }}
            >
              <span>Settings</span>
              <Settings size={14} style={{ color: 'var(--text-secondary)' }} />
            </button>
            <div className="sn-context-menu__sep" />
            <button
              type="button"
              role="menuitem"
              className="sn-context-menu__item"
              onClick={() => {
                navigate('update-center');
                setMenuOpen(false);
              }}
            >
              <span>Update Center</span>
              <RefreshCw size={14} style={{ color: 'var(--text-secondary)' }} />
            </button>
            <button
              type="button"
              role="menuitem"
              className="sn-context-menu__item"
              onClick={() => {
                navigate('about');
                setMenuOpen(false);
              }}
            >
              <span>About SONORA</span>
              <Info size={14} style={{ color: 'var(--text-secondary)' }} />
            </button>
          </div>
        )}
      </div>
    </header>
  );
};
