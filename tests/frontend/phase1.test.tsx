import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '@/App';
import { tauriClient } from '@/services/tauriClient';
import { useLayoutStore } from '@/stores/layoutStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useThemeStore } from '@/stores/themeStore';
import { useUiStore } from '@/stores/uiStore';
import type { AppRoute } from '@/types/domain';

describe('SONORA Phase 1 & 2 Shell, Navigation, Layout & Shortcuts', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useThemeStore.setState({ theme: 'dark' });
    useUiStore.setState({ toasts: [], animationsEnabled: false });
    useNavigationStore.setState({
      history: [{ route: 'home' }],
      index: 0,
      current: { route: 'home' },
    });
    useLayoutStore.setState({
      leftSidebarWidth: 248,
      leftSidebarCollapsed: false,
      rightSidebarWidth: 332,
      rightSidebarOpen: true,
      rightSidebarTab: 'now-playing',
      libraryExpanded: true,
      playerViewMode: 'normal',
      createPlaylistModalOpen: false,
    });
    usePlayerStore.setState({
      currentTrack: null,
      status: 'stopped',
      positionMs: 0,
      durationMs: 0,
      volume: 0.85,
      muted: false,
      shuffle: false,
      repeatMode: 'off',
      queue: [],
      queueIndex: -1,
      history: [],
    });
  });

  it('defaults to dark mode and toggles to light mode cleanly', async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    await user.click(screen.getByRole('button', { name: /switch to light theme/i }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(window.localStorage.getItem('sonora.theme')).toBe('light');
  });

  it('navigates across all 27 required routes without errors', () => {
    const allRoutes: AppRoute[] = [
      'home', 'search', 'library', 'liked-songs', 'recently-played',
      'albums', 'artists', 'playlists', 'playlist-detail', 'artist-detail',
      'album-detail', 'track-detail', 'queue', 'lyrics', 'downloads',
      'local-files', 'podcasts', 'audiobooks', 'profile', 'friends-activity',
      'equalizer', 'settings-audio', 'settings-general', 'settings-privacy',
      'settings-account', 'about', 'update-center',
    ];
    expect(allRoutes).toHaveLength(27);

    render(<App />);
    for (const route of allRoutes) {
      act(() => {
        useNavigationStore.getState().navigate(route);
      });
      expect(useNavigationStore.getState().current.route).toBe(route);
    }
  });

  it('switches between normal, mini-player, and full-screen player modes', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: /switch to mini-player/i }));
    expect(screen.getByRole('region', { name: /sonora mini-player/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /restore window/i }));
    await user.click(screen.getByRole('button', { name: /switch to full-screen player/i }));
    expect(screen.getByRole('region', { name: /sonora full-screen player/i })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: /sonora full-screen player/i })).not.toBeInTheDocument();
    });
  });

  it('respects text input focus so Space does not toggle playback while typing', async () => {
    const user = userEvent.setup();
    usePlayerStore.getState().setTrack(
      {
        id: 't1',
        providerId: 'local',
        title: 'Nocturne',
        artistName: 'Test Artist',
        albumTitle: 'Test Album',
        discNumber: 1,
        durationMs: 240_000,
        sourceUri: '/tmp/test.flac',
        liked: false,
        playCount: 0,
        dateAdded: '2026-01-01T00:00:00Z',
      },
      true
    );

    render(<App />);
    const searchInput = screen.getByRole('textbox', { name: /global search/i });
    await user.click(searchInput);
    await user.keyboard('hello world');

    expect(usePlayerStore.getState().status).toBe('playing');
  });

  it('supports Ctrl+E equalizer navigation and Create Playlist modal via Ctrl+N', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.keyboard('{Control>}e{/Control}');
    expect(useNavigationStore.getState().current.route).toBe('equalizer');

    await user.keyboard('{Control>}n{/Control}');
    expect(screen.getByRole('dialog', { name: /create playlist/i })).toBeInTheDocument();
  });

  it('returns DESKTOP_RUNTIME_REQUIRED honestly when invoked outside Tauri', async () => {
    const res = await tauriClient.pingBackend();
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('DESKTOP_RUNTIME_REQUIRED');
    }
  });
});
