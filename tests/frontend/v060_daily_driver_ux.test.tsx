import fs from 'node:fs';
import path from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LyricShareCardModal } from '@/components/media/LyricShareCardModal';
import { PlaylistMosaicArtwork } from '@/components/media/PlaylistMosaicArtwork';
import { SwipeableTrackRow } from '@/components/media/SwipeableTrackRow';
import { LibraryPage, LikedSongsPage } from '@/pages/LibraryPages';
import { GeneralSettingsPage } from '@/pages/SettingsPages';
import { androidBridge } from '@/services/androidBridge';
import { startSongRadio } from '@/services/songRadioService';
import { useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { useOfflineCacheStore } from '@/stores/offlineCacheStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import {
  BACK_PRIORITY,
  handleSonoraBackPress,
  installGlobalBackHandler,
  registerBackHandler,
} from '@/utils/backHandler';
import { DEFAULT_SONORA_PALETTE } from '@/utils/colorExtract';

function makeTrack(id: string, title: string, artist: string, durationMs = 180_000) {
  return {
    id,
    providerId: 'remote_api' as const,
    title,
    artistName: artist,
    albumTitle: 'Album',
    discNumber: 1,
    durationMs,
    artworkPath: `https://example.com/${id}.jpg`,
    sourceUri: id,
    liked: true,
    playCount: 5,
    skipCount: 0,
    rating: 0,
    dateAdded: '2026-12-01T00:00:00.000Z',
    isMissing: false,
    isDuplicate: false,
  };
}

describe('SONORA v0.6.0 Daily-Driver UX & Ecosystem Upgrade (Phases 1–4)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useNavigationStore.setState({
      history: [{ route: 'home' }],
      index: 0,
      current: { route: 'home' },
    });
    useUiStore.setState({
      offlineMode: false,
      autoDownloadLikedWifi: false,
      deviceEqAutoSwitch: true,
      autoplaySimilar: false,
      toasts: [],
    });
    useOfflineCacheStore.setState({ items: [], totalBytes: 0, progressById: {} });
    useLibraryStore.setState({
      tracks: [],
      likedSongs: [],
      recentlyPlayed: [],
      playlists: [],
      searchHistory: [],
    });
  });

  it('Phase 1: enforces priority Android back-swipe stack and opens Settings Advanced as a slide-over sub-screen', async () => {
    const order: string[] = [];
    const u1 = registerBackHandler(BACK_PRIORITY.NOW_PLAYING, () => {
      order.push('now_playing');
    });
    const u2 = registerBackHandler(BACK_PRIORITY.MODAL, () => {
      order.push('modal');
    });

    expect(handleSonoraBackPress()).toBe(true);
    expect(order).toEqual(['modal']);
    u2();
    expect(handleSonoraBackPress()).toBe(true);
    expect(order).toEqual(['modal', 'now_playing']);
    u1();

    // Non-home route jumps back to Home, then Home returns false
    useNavigationStore.getState().navigate('library');
    expect(handleSonoraBackPress()).toBe(true);
    expect(useNavigationStore.getState().current.route).toBe('home');
    expect(handleSonoraBackPress()).toBe(false);

    // Settings Advanced slide-over sub-screen closes via global back handler
    const uninstall = installGlobalBackHandler();
    render(<GeneralSettingsPage />);
    fireEvent.click(screen.getByText('Advanced'));
    expect(document.querySelector('[data-settings-subscreen="advanced"]')).toBeInTheDocument();
    expect(window.__sonoraHandleBack?.()).toBe(true);
    await waitFor(() => {
      expect(document.querySelector('[data-settings-subscreen="advanced"]')).not.toBeInTheDocument();
    });
    uninstall();
  });

  it('Phase 2: SwipeableTrackRow fires Play Next on right swipe and Add to Queue on left swipe', () => {
    const onPlayNext = vi.fn();
    const onAddToQueue = vi.fn();
    render(
      <SwipeableTrackRow onPlayNext={onPlayNext} onAddToQueue={onAddToQueue}>
        <div>Test Track Row</div>
      </SwipeableTrackRow>,
    );
    const row = document.querySelector('[data-swipe-row="true"]') as HTMLElement;

    // Swipe right -> Play Next
    fireEvent.touchStart(row, { touches: [{ clientX: 20, clientY: 10 }] });
    fireEvent.touchMove(row, { touches: [{ clientX: 110, clientY: 12 }] });
    fireEvent.touchEnd(row);
    expect(onPlayNext).toHaveBeenCalledTimes(1);
    expect(onAddToQueue).not.toHaveBeenCalled();

    // Swipe left -> Add to Queue
    fireEvent.touchStart(row, { touches: [{ clientX: 140, clientY: 10 }] });
    fireEvent.touchMove(row, { touches: [{ clientX: 40, clientY: 12 }] });
    fireEvent.touchEnd(row);
    expect(onAddToQueue).toHaveBeenCalledTimes(1);
  });

  it('Phase 2: LikedSongsPage inline filter & sort works live and Start Song Radio queues station with Autoplay', async () => {
    const t1 = makeTrack('t1', 'Zeta Nights', 'Bravo', 120_000);
    const t2 = makeTrack('t2', 'Alpha Dawn', 'Alpha', 240_000);
    useLibraryStore.setState({ likedSongs: [t1, t2] });

    render(<LikedSongsPage />);
    expect(document.querySelector('[data-liked-filter-bar="true"]')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Filter liked songs'), { target: { value: 'Alpha' } });
    expect(screen.getByText('Alpha Dawn')).toBeInTheDocument();
    expect(screen.queryByText('Zeta Nights')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Filter liked songs'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Sort liked songs'), { target: { value: 'title' } });
    expect(screen.getByText('Alpha Dawn')).toBeInTheDocument();

    const setQueueSpy = vi.spyOn(usePlayerStore.getState(), 'setQueue').mockResolvedValue();
    const count = await startSongRadio({
      id: t1.id,
      providerId: 'remote_api',
      title: t1.title,
      artistName: t1.artistName,
      albumTitle: t1.albumTitle,
      discNumber: 1,
      durationMs: t1.durationMs,
      sourceUri: t1.sourceUri,
      liked: true,
      playCount: 1,
      dateAdded: t1.dateAdded,
    });
    expect(count).toBeGreaterThanOrEqual(1);
    expect(useUiStore.getState().autoplaySimilar).toBe(true);
    expect(setQueueSpy).toHaveBeenCalled();
    setQueueSpy.mockRestore();
  });

  it('Phase 3: Offline Mode toggle in Library + Auto-Download Liked Songs on Wi-Fi hook', async () => {
    render(<LibraryPage />);
    const toggle = screen.getByRole('button', { name: /Offline Mode/i });
    fireEvent.click(toggle);
    expect(useUiStore.getState().offlineMode).toBe(true);

    // Wi-Fi auto-download on like
    useUiStore.setState({ autoDownloadLikedWifi: true });
    const isAndroidSpy = vi.spyOn(androidBridge, 'isAndroid').mockReturnValue(true);
    const toggleSpy = vi.spyOn(androidBridge, 'toggleLikedSong').mockReturnValue(true);
    const wifiSpy = vi.spyOn(androidBridge, 'isOnWifi').mockReturnValue(true);
    const dlSpy = vi.spyOn(androidBridge, 'downloadTrackOffline').mockReturnValue(true);

    await useLibraryStore.getState().toggleLikeTrackRecord(makeTrack('wifi-1', 'Rain', 'Artist'));
    expect(dlSpy).toHaveBeenCalledTimes(1);

    isAndroidSpy.mockRestore();
    toggleSpy.mockRestore();
    wifiSpy.mockRestore();
    dlSpy.mockRestore();
  });

  it('Phase 4: renders 2x2 PlaylistMosaicArtwork, Smart Playlists in Library, and LyricShareCardModal', async () => {
    const { container } = render(
      <PlaylistMosaicArtwork
        alt="Road Trip"
        artworks={[
          'https://example.com/1.jpg',
          'https://example.com/2.jpg',
          'https://example.com/3.jpg',
          'https://example.com/4.jpg',
        ]}
      />,
    );
    const mosaic = container.querySelector('[data-playlist-mosaic="true"]') as HTMLElement;
    expect(mosaic).toBeInTheDocument();
    expect(mosaic.querySelectorAll('img').length).toBe(4);

    render(<LibraryPage />);
    expect(document.querySelector('[data-smart-playlists="true"]')).toBeInTheDocument();
    expect(screen.getByText('Most Played')).toBeInTheDocument();
    expect(screen.getByText('Recently Added')).toBeInTheDocument();
    expect(screen.getByText('Offline Ready')).toBeInTheDocument();

    render(
      <LyricShareCardModal
        open
        track={{
          id: 'tr-1',
          providerId: 'remote_api',
          title: 'Starlight',
          artistName: 'Muse',
          albumTitle: 'Black Holes',
          discNumber: 1,
          durationMs: 240_000,
          sourceUri: 'tr-1',
          liked: false,
          playCount: 0,
          dateAdded: '2026-12-30T00:00:00.000Z',
        }}
        lines={['Hold you in my arms', 'I just wanted to hold', 'You in my arms']}
        initialIndex={0}
        palette={DEFAULT_SONORA_PALETTE}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByRole('dialog', { name: 'Share lyric card' })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText('Share Card')).toBeInTheDocument();
    });
  });

  it('Verifies native Kotlin/XML deliverables for Back-Swipe, Device EQ Monitor, and 4x1 Compact Widget', () => {
    const androidRoot = path.resolve(process.cwd(), 'src-tauri/gen/android/app/src/main');
    const mainAct = fs.readFileSync(
      path.join(androidRoot, 'java/app/sonora/desktop/MainActivity.kt'),
      'utf8',
    );
    expect(mainAct).toContain('setContent');
    expect(mainAct).toContain('SonoraApp');
    const sonoraApp = fs.readFileSync(
      path.join(androidRoot, 'java/app/sonora/desktop/ui/SonoraApp.kt'),
      'utf8',
    );
    expect(sonoraApp).toContain('BackHandler');

    const routeMon = fs.readFileSync(
      path.join(androidRoot, 'java/app/sonora/desktop/SonoraAudioRouteMonitor.kt'),
      'utf8',
    );
    expect(routeMon).toContain('AudioDeviceCallback');

    const manifest = fs.readFileSync(path.join(androidRoot, 'AndroidManifest.xml'), 'utf8');
    expect(manifest).toContain('SonoraCompactWidgetProvider');
    expect(fs.existsSync(path.join(androidRoot, 'res/layout/widget_sonora_4x1.xml'))).toBe(true);
    expect(fs.existsSync(path.join(androidRoot, 'res/xml/sonora_compact_widget_info.xml'))).toBe(true);
  });
});
