import fs from 'node:fs';
import path from 'node:path';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActiveLevelBars } from '@/components/media/ActiveLevelBars';
import { EditorialDetailHeader } from '@/components/media/EditorialDetailHeader';
import { SwipeableTrackRow } from '@/components/media/SwipeableTrackRow';
import { MobileLayout } from '@/components/mobile/MobileLayout';
import { HapticTouchPreview } from '@/components/ui/HapticTouchPreview';
import { GeneralSettingsPage } from '@/pages/SettingsPages';
import { SearchPage } from '@/pages/SearchPage';
import { useContextPreviewStore } from '@/stores/contextPreviewStore';
import { useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import { applyUiPrefsToDom, useUiStore } from '@/stores/uiStore';
import type { Track } from '@/types/domain';
import { installGlobalBackHandler } from '@/utils/backHandler';

const SAMPLE_TRACK: Track = {
  id: 'itunes:v064-1',
  providerId: 'remote_api',
  title: 'Midnight Echoes',
  artistName: 'Kasun Kalhara',
  albumTitle: 'Colombo Nights',
  discNumber: 1,
  durationMs: 215_000,
  artworkPath: null,
  sourceUri: 'itunes:v064-1',
  liked: false,
  playCount: 3,
  dateAdded: '2026-12-30T00:00:00.000Z',
};

function installMockHapticBridge() {
  const calls: string[] = [];
  const bridge = {
    isAndroid: () => true,
    getPlatformMetaJson: () => JSON.stringify({ platform: 'android', sdkInt: 35, versionName: '0.6.4' }),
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
    performHaptic: vi.fn(() => calls.push('legacy')),
    triggerHaptic: vi.fn((type: string) => calls.push(type)),
    setSystemBarColors: vi.fn(),
  };
  (window as unknown as Record<string, unknown>).__SONORA_ANDROID__ = bridge;
  return { bridge, calls };
}

describe('SONORA v0.6.4 — Editorial Content, Gestures, Physics & Haptics', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    document.documentElement.removeAttribute('data-glass-style');
    useContextPreviewStore.setState({ target: null });
    useNavigationStore.setState({ current: { route: 'home' }, history: [] });
    usePlayerStore.setState({
      currentTrack: SAMPLE_TRACK,
      queue: [SAMPLE_TRACK],
      queueIndex: 0,
      status: 'playing',
      positionMs: 12_000,
      durationMs: 215_000,
    });
    useUiStore.setState({ liquidGlassStyle: 'balanced', offlineMode: false });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete (window as unknown as Record<string, unknown>).__SONORA_ANDROID__;
  });

  it('supports two-stage right swipe (Play Next 56..115px / Add to Queue >115px) and left swipe Add to Queue', () => {
    const { calls } = installMockHapticBridge();
    const onPlayNext = vi.fn();
    const onAddToQueue = vi.fn();

    const { getByTestId } = render(
      <SwipeableTrackRow onPlayNext={onPlayNext} onAddToQueue={onAddToQueue}>
        <div data-testid="row">Row</div>
      </SwipeableTrackRow>,
    );
    const row = getByTestId('row').closest('[data-swipe-row="true"]')!;

    // Stage 1: short right swipe (dx = 88)
    fireEvent.touchStart(row, { touches: [{ clientX: 10, clientY: 20 }] });
    fireEvent.touchMove(row, { touches: [{ clientX: 98, clientY: 20 }] });
    expect(row.getAttribute('data-swipe-stage')).toBe('next');
    fireEvent.touchEnd(row);
    expect(onPlayNext).toHaveBeenCalledTimes(1);
    expect(onAddToQueue).not.toHaveBeenCalled();
    expect(calls).toContain('tick');
    expect(calls).toContain('confirm');

    // Stage 2: deep right swipe (dx = 150)
    calls.length = 0;
    fireEvent.touchStart(row, { touches: [{ clientX: 10, clientY: 20 }] });
    fireEvent.touchMove(row, { touches: [{ clientX: 160, clientY: 20 }] });
    expect(row.getAttribute('data-swipe-stage')).toBe('queue');
    fireEvent.touchEnd(row);
    expect(onAddToQueue).toHaveBeenCalledTimes(1);
    expect(calls).toContain('heavy');
    expect(calls).toContain('confirm');

    // Backward-compatible left swipe (dx = -90)
    fireEvent.touchStart(row, { touches: [{ clientX: 140, clientY: 20 }] });
    fireEvent.touchMove(row, { touches: [{ clientX: 50, clientY: 20 }] });
    fireEvent.touchEnd(row);
    expect(onAddToQueue).toHaveBeenCalledTimes(2);
  });

  it('opens HapticTouchPreview on 420ms long-press and dismisses first via predictive back stack', () => {
    const { calls } = installMockHapticBridge();
    const uninstall = installGlobalBackHandler();
    const onLongPress = vi.fn((rect: DOMRect) => {
      useContextPreviewStore.getState().openPreview({
        kind: 'song',
        id: SAMPLE_TRACK.id,
        title: SAMPLE_TRACK.title,
        subtitle: SAMPLE_TRACK.artistName,
        track: SAMPLE_TRACK,
        anchorRect: rect,
      });
    });

    const { getByTestId } = render(
      <>
        <SwipeableTrackRow
          onPlayNext={vi.fn()}
          onAddToQueue={vi.fn()}
          onLongPress={onLongPress}
        >
          <div data-testid="press-target">Target</div>
        </SwipeableTrackRow>
        <HapticTouchPreview />
      </>,
    );

    const row = getByTestId('press-target').closest('[data-swipe-row="true"]')!;
    fireEvent.touchStart(row, { touches: [{ clientX: 40, clientY: 40 }] });
    act(() => {
      vi.advanceTimersByTime(430);
    });

    expect(onLongPress).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('menu', { name: /Haptic Touch actions/i })).toBeInTheDocument();
    expect(calls).toContain('heavy');

    let handled = false;
    act(() => {
      handled = Boolean(window.__sonoraHandleBack?.());
    });
    expect(handled).toBe(true);
    expect(useContextPreviewStore.getState().target).toBeNull();
    uninstall();
  });

  it('renders EditorialDetailHeader (album & artist variants) with sticky bar, Play/Shuffle pair, and ActiveLevelBars', () => {
    const onPlay = vi.fn();
    const onShuffle = vi.fn();
    const { rerender, container } = render(
      <>
        <EditorialDetailHeader
          variant="album"
          title="Colombo Nights"
          subtitle="Kasun Kalhara"
          meta="2026 · 10 tracks"
          onBack={vi.fn()}
          onPlay={onPlay}
          onShuffle={onShuffle}
        />
        <ActiveLevelBars playing />
      </>,
    );

    expect(container.querySelector('[data-editorial-header="album"]')).toBeInTheDocument();
    expect(container.querySelector('[data-editorial-sticky-bar="true"]')).toBeInTheDocument();
    const actionBar = container.querySelector('[data-editorial-actions="true"]')!;
    fireEvent.click(within(actionBar as HTMLElement).getByRole('button', { name: 'Play' }));
    fireEvent.click(within(actionBar as HTMLElement).getByRole('button', { name: 'Shuffle' }));
    expect(onPlay).toHaveBeenCalledTimes(1);
    expect(onShuffle).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-active-level-bars="true"]')?.getAttribute('data-playing')).toBe('true');

    rerender(
      <>
        <EditorialDetailHeader variant="artist" title="Kasun Kalhara" subtitle="4 releases" />
        <ActiveLevelBars playing={false} />
      </>,
    );
    expect(container.querySelector('[data-editorial-header="artist"]')).toBeInTheDocument();
    expect(container.querySelector('[data-active-level-bars="true"]')?.getAttribute('data-playing')).toBe('false');
  });

  it('applies Liquid Glass Style (clear/balanced/frosted) to root attribute and renders control in Settings', () => {
    applyUiPrefsToDom({ accentHex: '#0a84ff', liteMode: false, liquidGlassStyle: 'clear' });
    expect(document.documentElement.getAttribute('data-glass-style')).toBe('clear');

    render(<GeneralSettingsPage />);
    const control = document.querySelector('[data-glass-style-control="true"]')!;
    expect(control).toBeInTheDocument();

    fireEvent.click(within(control as HTMLElement).getByRole('tab', { name: 'Frosted' }));
    expect(useUiStore.getState().liquidGlassStyle).toBe('frosted');
    expect(document.documentElement.getAttribute('data-glass-style')).toBe('frosted');
  });

  it('caps search history at 8, shows instant In Your Library results, and triggers reject haptic on empty submit', async () => {
    const { calls } = installMockHapticBridge();
    useLibraryStore.setState({
      searchHistory: Array.from({ length: 10 }, (_, i) => `term-${i + 1}`),
      likedSongs: [
        {
          id: 'liked:echoes',
          providerId: 'local',
          title: 'Echoes of Galle',
          artistName: 'Kasun Kalhara',
          albumTitle: 'South Coast',
          trackNumber: 1,
          discNumber: 1,
          durationMs: 200_000,
          bitrateKbps: 320,
          sampleRate: 48000,
          codec: 'OPUS',
          sourceUri: 'file:///echoes.opus',
          liked: true,
          playCount: 2,
          skipCount: 0,
          rating: 0,
          dateAdded: '2026-12-30T00:00:00.000Z',
          isMissing: false,
          isDuplicate: false,
        },
      ],
    });

    render(<SearchPage />);

    // Empty submit triggers reject haptic
    const form = screen.getByRole('search');
    fireEvent.submit(form);
    expect(calls).toContain('reject');

    // Rendered recent searches capped at 8
    expect(document.querySelectorAll('.sn-recent-row').length).toBe(8);

    // Typing yields synchronous instant library block before network returns
    const input = screen.getByPlaceholderText(/Songs, artists, albums/i);
    fireEvent.change(input, { target: { value: 'Echoes' } });
    const instant = document.querySelector('[data-instant-library-results="true"]');
    expect(instant).toBeInTheDocument();
    expect(within(instant as HTMLElement).getByText('Echoes of Galle')).toBeInTheDocument();

    // Persisting a new search caps store history to 8 items
    await act(async () => {
      await useLibraryStore.getState().runSearch('new-query');
    });
    expect(useLibraryStore.getState().searchHistory.length).toBeLessThanOrEqual(8);
  });

  it('renders 5-tab condensing dock, browse stage, and supports Mini-Player horizontal swipe-to-skip', () => {
    const { bridge } = installMockHapticBridge();
    const { container } = render(<MobileLayout />);

    const nav = screen.getByRole('navigation', { name: /Mobile navigation/i });
    const tabs = within(nav).getAllByRole('button');
    expect(tabs.map((b) => b.textContent?.trim())).toEqual([
      'Home',
      'Explore',
      'Library',
      'Friends',
      'Search',
    ]);
    expect(container.querySelector('[data-browse-stage="true"]')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open Ranks' })).toBeInTheDocument();

    // Scroll condensing
    const main = container.querySelector('.sn-mobile-scroll') as HTMLElement;
    Object.defineProperty(main, 'clientHeight', { value: 600, configurable: true });
    Object.defineProperty(main, 'scrollHeight', { value: 1800, configurable: true });
    Object.defineProperty(main, 'scrollTop', { value: 120, configurable: true, writable: true });
    fireEvent.scroll(main);
    expect(nav.getAttribute('data-dock-condensed')).toBe('true');

    // Horizontal swipe on Mini-Player skips track
    const mini = screen.getByRole('region', { name: 'Mini player' });
    fireEvent.touchStart(mini, { touches: [{ clientX: 200, clientY: 20 }] });
    fireEvent.touchMove(mini, { touches: [{ clientX: 120, clientY: 20 }] });
    fireEvent.touchEnd(mini, { changedTouches: [{ clientX: 120, clientY: 20 }] });
    expect(bridge.next).toHaveBeenCalledTimes(1);

    fireEvent.touchStart(mini, { touches: [{ clientX: 100, clientY: 20 }] });
    fireEvent.touchMove(mini, { touches: [{ clientX: 180, clientY: 20 }] });
    fireEvent.touchEnd(mini, { changedTouches: [{ clientX: 180, clientY: 20 }] });
    expect(bridge.previous).toHaveBeenCalledTimes(1);
  });

  it('verifies native Android predictive back, triggerHaptic bridge, and zero CSS gradients/pills', () => {
    const manifest = fs.readFileSync(
      path.resolve(process.cwd(), 'src-tauri/gen/android/app/src/main/AndroidManifest.xml'),
      'utf8',
    );
    expect(manifest).toContain('android:enableOnBackInvokedCallback="true"');

    const mainActivity = fs.readFileSync(
      path.resolve(process.cwd(), 'src-tauri/gen/android/app/src/main/java/app/sonora/desktop/MainActivity.kt'),
      'utf8',
    );
    expect(mainActivity).toContain('moveTaskToBack(true)');
    expect(mainActivity).not.toMatch(/override\s+fun\s+onBackPressed\s*\(/);

    const bridgeKt = fs.readFileSync(
      path.resolve(process.cwd(), 'src-tauri/gen/android/app/src/main/java/app/sonora/desktop/SonoraAndroidBridge.kt'),
      'utf8',
    );
    expect(bridgeKt).toContain('fun triggerHaptic(type: String)');
    expect(bridgeKt).not.toContain('FLAG_IGNORE_GLOBAL_SETTING');

    for (const rel of ['src/styles/mobile.css', 'src/styles/components.css', 'src/styles/tokens.css']) {
      const css = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      expect(css, `${rel} must stay free of linear-gradient`).not.toContain('linear-gradient');
      expect(css, `${rel} must stay free of radial-gradient`).not.toContain('radial-gradient');
      expect(css, `${rel} must stay free of 999px`).not.toContain('999px');
      expect(css, `${rel} must stay free of 9999px`).not.toContain('9999px');
      expect(css, `${rel} must stay free of #1ed760`).not.toContain('#1ed760');
    }
  });
});
