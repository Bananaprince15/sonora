import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { SonoraSplashScreen } from '@/components/mobile/SonoraSplashScreen';
import { LocalFilesPage } from '@/pages/MediaSourcePages';
import { AboutPage } from '@/pages/SettingsPages';
import { androidBridge } from '@/services/androidBridge';
import { testRemoteServerConnection } from '@/services/remoteApi';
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
  it('renders creator attribution on splash screen and redesigned About page', () => {
    render(<SonoraSplashScreen />);
    expect(screen.getByText(/Created by Banana Prince/i)).toBeInTheDocument();

    cleanup();
    render(<AboutPage />);
    expect(screen.getByText(/Bosilu Dissanayake/i)).toBeInTheDocument();
    expect(screen.getByText(/Creator & Lead Developer/i)).toBeInTheDocument();
  });

  it('renders OLED Liquid Glass 4-tab dock with Ranks moved to Home top bar', async () => {
    mockAndroidBridge();
    Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 390 });

    render(<App />);

    expect(screen.getByRole('navigation', { name: /Mobile navigation/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Home' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Explore' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Library' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Friends' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ranks' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open Ranks' })).toBeInTheDocument();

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

  it('preserves this-binding on all native WebView JavaBridge methods (Chromium GinJavaBridge simulation)', async () => {
    const called: string[] = [];
    let nextTestOutcome = {
      ok: true,
      message: 'Connected',
      checks: [{ url: 'https://api.example.com', ok: true, message: 'Connected' }],
    };

    function createStrictMethod<T extends unknown[], R>(name: string, impl: (...args: T) => R) {
      return function (this: unknown, ...args: T): R {
        if (this !== rawBridge) {
          throw new Error(
            `Error invoking ${name}: Java bridge method can't be invoked on a non-injected object`
          );
        }
        called.push(name);
        return impl(...args);
      };
    }

    const rawBridge: NonNullable<Window['__SONORA_ANDROID__']> = {
      isAndroid: createStrictMethod('isAndroid', () => true),
      getPlatformMetaJson: createStrictMethod('getPlatformMetaJson', () =>
        JSON.stringify({ sdkInt: 34, release: '14', model: 'Pixel 8', manufacturer: 'Google' })
      ),
      loadQueue: createStrictMethod('loadQueue', () => undefined),
      playPause: createStrictMethod('playPause', () => undefined),
      setPlaying: createStrictMethod('setPlaying', () => undefined),
      stop: createStrictMethod('stop', () => undefined),
      seekTo: createStrictMethod('seekTo', () => undefined),
      next: createStrictMethod('next', () => undefined),
      previous: createStrictMethod('previous', () => undefined),
      setVolume: createStrictMethod('setVolume', () => undefined),
      setSpeed: createStrictMethod('setSpeed', () => undefined),
      setShuffleRepeat: createStrictMethod('setShuffleRepeat', () => undefined),
      setSleepTimerEndOfTrack: createStrictMethod('setSleepTimerEndOfTrack', () => undefined),
      setDsp: createStrictMethod('setDsp', () => undefined),
      getSnapshotJson: createStrictMethod('getSnapshotJson', () => '{}'),
      scanDeviceMusic: createStrictMethod('scanDeviceMusic', () => undefined),
      pickSafMusicFolder: createStrictMethod('pickSafMusicFolder', () => undefined),
      pickSafAudioFiles: createStrictMethod('pickSafAudioFiles', () => undefined),
      performHaptic: createStrictMethod('performHaptic', () => undefined),
      setSystemBarColors: createStrictMethod('setSystemBarColors', () => undefined),
      getRemoteServerUrl: createStrictMethod('getRemoteServerUrl', () => 'https://api.example.com'),
      setRemoteServerUrl: createStrictMethod('setRemoteServerUrl', () => undefined),
      getBackupServerUrlsJson: createStrictMethod('getBackupServerUrlsJson', () =>
        JSON.stringify(['https://backup.example.com'])
      ),
      setBackupServerUrlsJson: createStrictMethod('setBackupServerUrlsJson', () => undefined),
      testRemoteServerConnection: createStrictMethod(
        'testRemoteServerConnection',
        (requestId: string) => {
          queueMicrotask(() => {
            window.dispatchEvent(
              new CustomEvent('sonora:android-remote-test', {
                detail: { requestId, ...nextTestOutcome },
              })
            );
          });
        }
      ),
      searchItunesCatalog: createStrictMethod('searchItunesCatalog', () => undefined),
      matchAndResolveOfficialTrack: createStrictMethod('matchAndResolveOfficialTrack', () => undefined),
      searchRemoteApi: createStrictMethod('searchRemoteApi', () => undefined),
      resolveRemoteStream: createStrictMethod('resolveRemoteStream', () => undefined),
      loadNativeLyrics: createStrictMethod('loadNativeLyrics', () => undefined),
      downloadTrackOffline: createStrictMethod('downloadTrackOffline', () => undefined),
      listOfflineDownloadsJson: createStrictMethod('listOfflineDownloadsJson', () =>
        JSON.stringify({ items: [], totalBytes: 0 })
      ),
      removeOfflineDownload: createStrictMethod('removeOfflineDownload', () => undefined),
      getOfflineAudioPath: createStrictMethod('getOfflineAudioPath', () => ''),
      getListeningStatsJson: createStrictMethod('getListeningStatsJson', () =>
        JSON.stringify({ totalPlays: 1, totalListenedMs: 120000, topTracks: [], topArtists: [], recentEvents: [] })
      ),
      recordListeningEvent: createStrictMethod('recordListeningEvent', () => undefined),
      fetchAppleCharts: createStrictMethod('fetchAppleCharts', () => undefined),
      fetchItunesAlbumLookup: createStrictMethod('fetchItunesAlbumLookup', () => undefined),
      getCacheSummaryJson: createStrictMethod('getCacheSummaryJson', () =>
        JSON.stringify({ offlineBytes: 1024, offlineCount: 1, lyricsBytes: 256, lyricsCount: 2 })
      ),
      clearAppCache: createStrictMethod('clearAppCache', () => '{"ok":true}'),
    };

    window.__SONORA_ANDROID__ = rawBridge;

    const sampleTrack = {
      id: 'itunes:1',
      providerId: 'itunes',
      title: 'Test Song',
      artistName: 'Test Artist',
      albumTitle: 'Test Album',
      discNumber: 1,
      durationMs: 180_000,
      artworkPath: 'https://example.com/art.jpg',
      sourceUri: 'https://example.com/audio.m4a',
      liked: false,
      playCount: 0,
      dateAdded: '2026-01-01T00:00:00Z',
    };

    expect(androidBridge.isAndroid()).toBe(true);
    expect(androidBridge.getDeviceInfo()?.model).toBe('Pixel 8');
    androidBridge.haptic();
    androidBridge.setSystemBars('#09090B', '#09090B');
    androidBridge.loadQueue([sampleTrack], 0, true);
    androidBridge.setPlaying(true);
    androidBridge.stop();
    androidBridge.seekTo(1000);
    androidBridge.next();
    androidBridge.previous();
    androidBridge.setVolume(0.8, false);
    androidBridge.setSpeed(1.25);
    androidBridge.setShuffleRepeat(true, 'all');
    androidBridge.setSleepTimerEndOfTrack(true);
    androidBridge.setDsp({
      eqEnabled: true,
      presetName: 'Flat',
      bandsDb: [0, 0, 0, 0, 0],
      preampDb: 0,
      bassBoostDb: 0,
      trebleBoostDb: 0,
      balance: 0,
      monoDownmix: false,
      normalizationEnabled: true,
      replaygainDb: 0,
      crossfadeMs: 0,
      gaplessEnabled: true,
    });
    expect(androidBridge.getRemoteServerUrl()).toBe('https://api.example.com');
    androidBridge.setRemoteServerUrl('https://api.example.com');
    expect(androidBridge.getBackupServerUrls()).toEqual(['https://backup.example.com']);
    androidBridge.setBackupServerUrls(['https://backup.example.com']);
    expect(androidBridge.testRemoteServerConnection('direct-1')).toBe(true);
    expect(androidBridge.searchItunesCatalog('itunes-1', 'daft punk')).toBe(true);
    expect(
      androidBridge.matchAndResolveOfficialTrack('match-1', {
        id: 'itunes:1',
        title: 'Test Song',
        artist: 'Test Artist',
        durationMs: 180_000,
      })
    ).toBe(true);
    expect(androidBridge.searchRemoteApi('rsrch-1', 'daft punk')).toBe(true);
    expect(androidBridge.resolveRemoteStream('rstrm-1', 'abc123')).toBe(true);
    expect(androidBridge.loadNativeLyrics('lyr-1', 'Test Song', 'Test Artist', 180_000, false)).toBe(true);
    expect(androidBridge.downloadTrackOffline(sampleTrack)).toBe(true);
    expect(androidBridge.listOfflineDownloads()).toEqual({ items: [], totalBytes: 0 });
    androidBridge.removeOfflineDownload('itunes:1');
    expect(androidBridge.getOfflineAudioPath('itunes:1')).toBe('');
    expect(androidBridge.getListeningStats()?.totalPlays).toBe(1);
    androidBridge.recordListeningEvent({
      trackId: 'itunes:1',
      title: 'Test Song',
      artistName: 'Test Artist',
      albumTitle: 'Test Album',
      durationListenedMs: 120_000,
    });
    expect(androidBridge.fetchAppleCharts('ch-1', 'lk')).toBe(true);
    expect(androidBridge.fetchItunesAlbumLookup('alb-1', '1440935467')).toBe(true);
    expect(androidBridge.getCacheSummary()).toEqual({
      offlineBytes: 1024,
      offlineCount: 1,
      lyricsBytes: 256,
      lyricsCount: 2,
      streamCacheBytes: 0,
      cacheCapMb: 2048,
    });
    expect(androidBridge.clearAppCache()).toBe(true);

    // End-to-end testRemoteServerConnection() success + real HTTP error surfacing
    const okRes = await testRemoteServerConnection();
    expect(okRes).toMatchObject({ ok: true, message: 'Connected' });

    nextTestOutcome = {
      ok: false,
      message: 'HTTP 502 from server',
      checks: [{ url: 'https://api.example.com', ok: false, message: 'HTTP 502 from server' }],
    };
    const failRes = await testRemoteServerConnection();
    expect(failRes).toMatchObject({ ok: false, message: 'HTTP 502 from server' });

    // Confirm synchronous exceptions from the injected bridge are caught cleanly
    rawBridge.testRemoteServerConnection = createStrictMethod('testRemoteServerConnection', () => {
      throw new Error('Synthetic JavaBridge failure');
    });
    const thrownRes = await testRemoteServerConnection();
    expect(thrownRes).toMatchObject({ ok: false, message: 'Synthetic JavaBridge failure' });

    expect(called).toContain('testRemoteServerConnection');
    expect(called).toContain('searchItunesCatalog');
    expect(called).toContain('matchAndResolveOfficialTrack');
    expect(called).toContain('searchRemoteApi');
    expect(called).toContain('resolveRemoteStream');
    expect(called).toContain('loadNativeLyrics');
    expect(called).toContain('downloadTrackOffline');
    expect(called).toContain('fetchAppleCharts');
    expect(called).toContain('fetchItunesAlbumLookup');
    expect(called).toContain('getCacheSummaryJson');
    expect(called).toContain('clearAppCache');
    expect(called).toContain('performHaptic');
    expect(called).toContain('setSystemBarColors');
  });
});
