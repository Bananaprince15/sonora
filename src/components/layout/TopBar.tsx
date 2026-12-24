import React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Moon,
  PanelRight,
  Search,
  Sliders,
  Sun,
  UserCircle2,
} from 'lucide-react';
import { Button, Input } from '@/components/ui';
import { useLayoutStore } from '@/stores/layoutStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { useThemeStore } from '@/stores/themeStore';

interface TopBarProps {
  searchInputRef: React.RefObject<HTMLInputElement | null>;
}

export const TopBar: React.FC<TopBarProps> = ({ searchInputRef }) => {
  const { current, navigate, goBack, goForward, canGoBack, canGoForward } = useNavigationStore();
  const { theme, toggleTheme } = useThemeStore();
  const { rightSidebarOpen, toggleRightSidebar } = useLayoutStore();

  const handleSearchChange = (value: string) => {
    navigate('search', { query: value });
  };

  return (
    <header className="sn-header-bar">
      <div className="sn-header-bar__left">
        <div style={{ display: 'flex', gap: 4 }}>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Navigate back"
            disabled={!canGoBack()}
            onClick={goBack}
            style={{ width: 32, height: 32 }}
          >
            <ChevronLeft size={17} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Navigate forward"
            disabled={!canGoForward()}
            onClick={goForward}
            style={{ width: 32, height: 32 }}
          >
            <ChevronRight size={17} />
          </Button>
        </div>

        <div className="sn-header-bar__search">
          <Input
            ref={searchInputRef}
            aria-label="Global search"
            placeholder="Search tracks, albums, artists, playlists, podcasts... (Ctrl+K)"
            leadingIcon={<Search size={15} />}
            value={current.route === 'search' ? current.query ?? '' : ''}
            onFocus={() => {
              if (current.route !== 'search') navigate('search', { query: '' });
            }}
            onChange={(e) => handleSearchChange(e.target.value)}
            style={{ height: 36 }}
          />
        </div>
      </div>

      <div className="sn-header-bar__right">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Open Equalizer"
          onClick={() => navigate('equalizer')}
        >
          <Sliders size={16} />
        </Button>

        <Button
          variant="ghost"
          size="icon"
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          onClick={toggleTheme}
        >
          {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </Button>

        <Button
          variant="ghost"
          size="icon"
          aria-label="Open User Profile"
          onClick={() => navigate('profile')}
        >
          <UserCircle2 size={18} />
        </Button>

        <Button
          variant={rightSidebarOpen ? 'secondary' : 'ghost'}
          size="icon"
          aria-label={rightSidebarOpen ? 'Hide right panel' : 'Show right panel'}
          onClick={() => toggleRightSidebar()}
        >
          <PanelRight size={16} />
        </Button>
      </div>
    </header>
  );
};
