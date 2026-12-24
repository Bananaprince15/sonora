import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '@/App';
import { TrackList } from '@/components/media/TrackList';
import { useLayoutStore } from '@/stores/layoutStore';
import { toDomainTrack, useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import type { TrackRecordIpc } from '@/types/ipc';

function makeTrack(i: number): TrackRecordIpc {
  return {
    id: `trk-${i}`,
    providerId: 'local',
    title: `Studio Track ${i}`,
    artistName: `Artist ${i % 15}`,
    albumTitle: `Album ${i % 8}`,
    discNumber: 1,
    durationMs: 210_000 + i * 1000,
    genre: i % 2 === 0 ? 'Jazz' : 'Electronic',
    codec: 'flac',
    sampleRate: 96_000,
    bitDepth: 24,
    playCount: i % 5,
    skipCount: 0,
    rating: 4,
    sourceUri: `/music/track_${i}.flac`,
    dateAdded: '2026-01-01T00:00:00Z',
    liked: i === 0,
    isMissing: false,
    isDuplicate: false,
  };
}

describe('SONORA Full-Stack Frontend Integration (Phases 4–10)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useUiStore.setState({ toasts: [], animationsEnabled: false });
    useNavigationStore.setState({ history: [{ route: 'home' }], index: 0, current: { route: 'home' } });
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
    useLibraryStore.setState({
      tracks: [makeTrack(0), makeTrack(1), makeTrack(2)],
      albums: [],
      artists: [],
      playlists: [],
      searchResults: null,
      searchHistory: [],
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
      playbackSpeed: 1.0,
      eqEnabled: false,
      eqPresetName: 'Flat',
      eqBandsDb: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      queue: [],
      queueIndex: -1,
      history: [],
      sleepTimerEndAt: null,
    });
  });

  it('creates a new playlist via modal and displays it in Playlists page', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: /create playlist/i }));
    const nameInput = screen.getByLabelText(/playlist name/i);
    await user.type(nameInput, 'Audiophile Vinyl Reference');
    await user.click(screen.getByRole('button', { name: /^create$/i }));

    expect(useLibraryStore.getState().playlists.some((p) => p.name === 'Audiophile Vinyl Reference')).toBe(true);
  });

  it('updates 10-band EQ preset and DSP crossfade/mono settings live', async () => {
    const user = userEvent.setup();
    render(<App />);

    act(() => {
      useNavigationStore.getState().navigate('equalizer');
    });

    await user.click(screen.getByRole('button', { name: 'Bass Booster' }));
    const state = usePlayerStore.getState();
    expect(state.eqEnabled).toBe(true);
    expect(state.eqPresetName).toBe('Bass Booster');
    expect(state.eqBandsDb[0]).toBe(6);

    const monoSwitch = screen.getByRole('switch', { name: /mono audio downmix/i });
    await user.click(monoSwitch);
    expect(usePlayerStore.getState().monoAudio).toBe(true);
  });

  it('manages queue reorder, removal, and saving queue as a playlist', async () => {
    const user = userEvent.setup();
    const tracks = [makeTrack(0), makeTrack(1), makeTrack(2)].map(toDomainTrack);
    usePlayerStore.getState().setQueue(tracks, 0, true);
    usePlayerStore.getState().reorderQueue(2, 1);
    expect(usePlayerStore.getState().queue[1]?.id).toBe('trk-2');

    render(<App />);
    act(() => {
      useNavigationStore.getState().navigate('queue');
    });

    await user.click(screen.getByRole('button', { name: /save as playlist/i }));
    expect(useLibraryStore.getState().playlists.length).toBe(1);
  });

  it('virtualizes large 2,000-track libraries without rendering all rows into the DOM', () => {
    const bigLibrary = Array.from({ length: 2000 }, (_, i) => makeTrack(i));
    render(<TrackList tracks={bigLibrary} />);

    // Only viewport + overscan rows should exist in the DOM (< 50 out of 2,000)
    const playButtons = screen.getAllByRole('button', { name: /^play studio track/i });
    expect(playButtons.length).toBeGreaterThan(5);
    expect(playButtons.length).toBeLessThan(60);
  });

  it('configures audiobook sleep timer cleanly', async () => {
    const user = userEvent.setup();
    render(<App />);

    act(() => {
      useNavigationStore.getState().navigate('audiobooks');
    });

    await user.click(screen.getByRole('button', { name: '30m' }));
    expect(usePlayerStore.getState().sleepTimerEndAt).not.toBeNull();
  });
});
