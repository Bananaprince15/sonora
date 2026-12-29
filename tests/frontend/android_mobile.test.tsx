import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { SonoraSplashScreen } from '@/components/mobile/SonoraSplashScreen';
import { LocalFilesPage } from '@/pages/MediaSourcePages';
import { AboutPage } from '@/pages/SettingsPages';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';

function mockAndroidBridge() {
  const bridge = {
    isAndroid: () => true,
    getPlatformMetaJson: () => JSON.stringify({ sdkInt: 34, release: '14', model: 'Pixel 8', manufacturer: 'Google' }),
    loadQueue: vi.fn(),
    playPause: vi.fn(),
    setPlaying: vi.fn(),
    stop: vi.fn(),
    seekTo: vi.fn(),
    next: vi.fn(),
    previous: vi.fn(),
    setVolume: vi.fn(),
    setSpeed: vi.fn(),
    setShuffleRepeat: vi.fn(),
    setDsp: vi.fn(),
    getSnapshotJson: () => '{}',
    scanDeviceMusic: vi.fn(),
    pickSafMusicFolder: vi.fn(),
    pickSafAudioFiles: vi.fn(),
    performHaptic: vi.fn(),
    setSystemBarColors: vi.fn(),
  };
  window.__SONORA_ANDROID__ = bridge;
  return bridge;
}

afterEach(() => {
  cleanup();
  delete window.__SONORA_ANDROID__;
  try {
    window.sessionStorage.clear();
  } catch {
    // ignore
  }
  Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 1280 });
  useNavigationStore.getState().navigate('home');
  usePlayerStore.getState().clearQueue();
});

describe('SONORA Android Mobile & Global Streaming', () => {
  it('renders creator attribution on splash screen and About page', () => {
    render(<SonoraSplashScreen />);
    expect(screen.getByText(/Created by Banana Prince/i)).toBeInTheDocument();

    cleanup();
    render(<AboutPage />);
    expect(screen.getAllByText(/Created by Banana Prince/i).length).toBeGreaterThanOrEqual(1);
  });

  it('renders OLED Liquid Glass 5-tab capsule + detached Search orb navigation on Android', async () => {
    mockAndroidBridge();
    Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 390 });

    render(<App />);

    expect(screen.getByRole('navigation', { name: /Mobile navigation/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Home' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Explore' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Library' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Friends' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ranks' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByPlaceholderText(/Songs, artists, albums/i)).toBeInTheDocument();
  });

  it('routes playback and DSP settings through native Android Media3 bridge', () => {
    const bridge = mockAndroidBridge();
    usePlayerStore.getState().setQueue(
      [
        {
          id: 'audius:test-1',
          providerId: 'audius',
          title: 'Midnight Pulse',
          artistName: 'Global Artist',
          albumTitle: 'Audius · Electronic',
          discNumber: 1,
          durationMs: 210_000,
          artworkPath: 'https://example.org/art.jpg',
          sourceUri: 'https://api.audius.co/v1/tracks/test-1/stream?app_name=SONORA',
          liked: false,
          playCount: 0,
          dateAdded: '2026-01-01T00:00:00Z',
        },
      ],
      0,
      true
    );

    expect(bridge.loadQueue).toHaveBeenCalledTimes(1);
    const [payloadJson, idx, autoPlay] = bridge.loadQueue.mock.calls[0] as [string, number, boolean];
    expect(idx).toBe(0);
    expect(autoPlay).toBe(true);
    expect(payloadJson).toContain('Midnight Pulse');

    usePlayerStore.getState().setEqState({ bassBoostDb: 4.5 });
    expect(bridge.setDsp).toHaveBeenCalled();
  });

  it('shows native Android MediaStore and SAF scan buttons on LocalFilesPage', () => {
    const bridge = mockAndroidBridge();
    render(<LocalFilesPage />);

    const scanBtn = screen.getByRole('button', { name: /Scan Phone Music/i });
    const folderBtn = screen.getByRole('button', { name: /Pick Music Folder/i });
    const filesBtn = screen.getByRole('button', { name: /Import Audio Files/i });

    fireEvent.click(scanBtn);
    fireEvent.click(folderBtn);
    fireEvent.click(filesBtn);

    expect(bridge.scanDeviceMusic).toHaveBeenCalledTimes(1);
    expect(bridge.pickSafMusicFolder).toHaveBeenCalledTimes(1);
    expect(bridge.pickSafAudioFiles).toHaveBeenCalledTimes(1);
  });
});
