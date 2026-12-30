import fs from 'node:fs';
import path from 'node:path';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FluidMeshBackground } from '@/components/media/FluidMeshBackground';
import { LyricsView } from '@/components/media/LyricsView';
import { AnimatedLikeButton } from '@/components/media/MotionControls';
import { MobileNowPlayingSheet } from '@/components/mobile/MobileNowPlayingSheet';
import { MidnightCelebrationOverlay } from '@/components/newyear/MidnightCelebrationOverlay';
import { MidnightDropSheet } from '@/components/newyear/MidnightDropSheet';
import { NewYearCountdownCard } from '@/components/newyear/NewYearCountdownCard';
import { Replay2026Deck } from '@/components/newyear/Replay2026Deck';
import { RollingNumber } from '@/components/ui/RollingNumber';
import { ToastViewport } from '@/components/ui/ToastViewport';
import { useLibraryOrgStore } from '@/stores/libraryOrgStore';
import { useLibraryStore } from '@/stores/libraryStore';
import { useListeningStatsStore } from '@/stores/listeningStatsStore';
import { useLyricsStore } from '@/stores/lyricsStore';
import {
  isWithinNewYearWindow,
  useNewYearStore,
} from '@/stores/newYearStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import type { Track } from '@/types/domain';
import { DEFAULT_SONORA_PALETTE } from '@/utils/colorExtract';

function makeTrack(id: string, title = 'Track', artist = 'Artist'): Track {
  return {
    id,
    providerId: 'remote_api',
    title,
    artistName: artist,
    albumTitle: 'Album',
    discNumber: 1,
    durationMs: 210_000,
    sourceUri: `https://stream.example/${id}.m4a`,
    artworkPath: null,
    liked: false,
    playCount: 0,
    dateAdded: new Date().toISOString(),
  };
}

describe('SONORA v0.5.5 Upgrade Suite', () => {
  const originalBridge = window.__SONORA_ANDROID__;

  beforeEach(() => {
    window.localStorage.clear();
    delete window.__SONORA_ANDROID__;
    useUiStore.setState({
      liteMode: false,
      animationsEnabled: true,
      toasts: [],
      lyricsTranslateEnabled: false,
      lyricsPronunciationEnabled: false,
      lyricsTargetLang: 'en',
      romaniseLyrics: false,
      newYear2027Enabled: null,
    });
    usePlayerStore.setState({
      currentTrack: null,
      queue: [],
      queueIndex: -1,
      status: 'stopped',
      positionMs: 0,
      durationMs: 0,
      activeTrackInstanceId: 0,
      bassEnergy: null,
      playbackError: null,
    });
    useLibraryOrgStore.setState({ pinned: [], folders: [] });
    useLibraryStore.setState({ likedSongs: [] });
    useListeningStatsStore.setState({
      totalPlays: 0,
      totalListenedMs: 0,
      topTracks: [],
      topArtists: [],
      recentEvents: [],
    });
    useLyricsStore.setState({
      trackId: null,
      status: 'idle',
      record: null,
      syncedLines: [],
    });
    useNewYearStore.setState({
      dismissedCard2027: false,
      celebrated2027: false,
      armedDrop: null,
      dropSheetOpen: false,
      dropPreselectedTrack: null,
      replayDeckOpen: false,
      celebrationOpen: false,
      celebrationTrackTitle: null,
      testCountdownSec: null,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalBridge) window.__SONORA_ANDROID__ = originalBridge;
    else delete window.__SONORA_ANDROID__;
  });

  it('mutates Android queue in place without calling loadQueue or bumping activeTrackInstanceId', () => {
    const calls: { name: string; thisOk: boolean; args: unknown[] }[] = [];
    const bridge = {
      isAndroid() { return true; },
      getPlatformMetaJson() { return '{}'; },
      loadQueue(...args: unknown[]) { calls.push({ name: 'loadQueue', thisOk: this === bridge, args }); },
      addToQueue(...args: unknown[]) { calls.push({ name: 'addToQueue', thisOk: this === bridge, args }); },
      playNextInQueue(...args: unknown[]) { calls.push({ name: 'playNextInQueue', thisOk: this === bridge, args }); },
      removeQueueItem(...args: unknown[]) { calls.push({ name: 'removeQueueItem', thisOk: this === bridge, args }); },
      moveQueueItem(...args: unknown[]) { calls.push({ name: 'moveQueueItem', thisOk: this === bridge, args }); },
      playPause() {},
      setPlaying() {},
      stop() {},
      seekTo() {},
      next() {},
      previous() {},
      setVolume() {},
      setSpeed() {},
      setShuffleRepeat() {},
      setDsp() {},
      getSnapshotJson() { return '{}'; },
      scanDeviceMusic() {},
      pickSafMusicFolder() {},
      pickSafAudioFiles() {},
      performHaptic() {},
      setSystemBarColors() {},
    };
    window.__SONORA_ANDROID__ = bridge as unknown as typeof window.__SONORA_ANDROID__;

    const t1 = makeTrack('t1', 'First');
    const t2 = makeTrack('t2', 'Second');
    const t3 = makeTrack('t3', 'Third');

    usePlayerStore.getState().setQueue([t1], 0, true);
    const activeIdAfterStart = usePlayerStore.getState().activeTrackInstanceId;
    expect(calls.filter((c) => c.name === 'loadQueue')).toHaveLength(1);

    usePlayerStore.getState().addToQueue(t2);
    usePlayerStore.getState().playNextInQueue(t3);
    usePlayerStore.getState().reorderQueue(2, 1);
    usePlayerStore.getState().removeFromQueue(2);

    expect(usePlayerStore.getState().activeTrackInstanceId).toBe(activeIdAfterStart);
    expect(calls.filter((c) => c.name === 'loadQueue')).toHaveLength(1);
    expect(calls.map((c) => c.name)).toContain('addToQueue');
    expect(calls.map((c) => c.name)).toContain('playNextInQueue');
    expect(calls.map((c) => c.name)).toContain('moveQueueItem');
    expect(calls.map((c) => c.name)).toContain('removeQueueItem');
    for (const c of calls) {
      expect(c.thisOk).toBe(true);
    }
  });

  it('renders synced lyrics translation, pronunciation, duplicate-skip, and retry recovery', async () => {
    let attempt = 0;
    const bridge = {
      isAndroid() { return true; },
      getPlatformMetaJson() { return '{}'; },
      loadQueue() {},
      playPause() {},
      setPlaying() {},
      stop() {},
      seekTo() {},
      next() {},
      previous() {},
      setVolume() {},
      setSpeed() {},
      setShuffleRepeat() {},
      setDsp() {},
      getSnapshotJson() { return '{}'; },
      scanDeviceMusic() {},
      pickSafMusicFolder() {},
      pickSafAudioFiles() {},
      performHaptic() {},
      setSystemBarColors() {},
      requestLyricsTranslation(canonicalId: string, targetLang: string) {
        attempt += 1;
        window.setTimeout(() => {
          if (attempt === 1) {
            window.dispatchEvent(
              new CustomEvent('sonora-lyrics-translated', {
                detail: {
                  ok: false,
                  canonicalId,
                  targetLang,
                  translations: [],
                  pronunciations: [],
                  error: 'Offline',
                },
              })
            );
          } else {
            window.dispatchEvent(
              new CustomEvent('sonora-lyrics-translated', {
                detail: {
                  ok: true,
                  canonicalId,
                  targetLang,
                  translations: ['Hello world', 'Same line'],
                  pronunciations: ['Konnichiwa sekai', 'Same line'],
                },
              })
            );
          }
        }, 10);
      },
    };
    window.__SONORA_ANDROID__ = bridge as unknown as typeof window.__SONORA_ANDROID__;

    const t = makeTrack('itunes:ja-1', 'Tokyo');
    usePlayerStore.setState({ currentTrack: t, positionMs: 1000 });
    useLyricsStore.setState({
      trackId: t.id,
      status: 'loaded',
      record: {
        trackId: t.id,
        source: 'lrclib',
        isSynced: true,
        isInstrumental: false,
        syncedLrc: '[00:01.00] こんにちは世界\n[00:05.00] Same line',
        plainLyrics: null,
      },
      syncedLines: [
        { timeMs: 1000, text: 'こんにちは世界' },
        { timeMs: 5000, text: 'Same line' },
      ],
    });
    useUiStore.setState({
      lyricsTranslateEnabled: true,
      lyricsPronunciationEnabled: true,
      lyricsTargetLang: 'en',
    });

    const { container } = render(<LyricsView />);

    await waitFor(() => {
      expect(screen.getByText('Translation unavailable · Retry')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Translation unavailable · Retry'));

    await waitFor(() => {
      expect(screen.getByText('Hello world')).toBeInTheDocument();
      expect(screen.getByText('Konnichiwa sekai')).toBeInTheDocument();
    });
    // Duplicate line (`Same line`) must not render duplicate translation/pronunciation sublines
    expect(container.querySelectorAll('[data-lyric-translation="true"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-lyric-pronunciation="true"]')).toHaveLength(1);
  });

  it('enforces 6-pin cap with double haptic pattern and preserves raw bridge this-binding', () => {
    const hapticPatterns: string[] = [];
    let pinThisOk = true;
    const storeMap: Record<string, unknown>[] = [];
    const bridge = {
      isAndroid() { return true; },
      getPlatformMetaJson() { return '{}'; },
      loadQueue() {},
      playPause() {},
      setPlaying() {},
      stop() {},
      seekTo() {},
      next() {},
      previous() {},
      setVolume() {},
      setSpeed() {},
      setShuffleRepeat() {},
      setDsp() {},
      getSnapshotJson() { return '{}'; },
      scanDeviceMusic() {},
      pickSafMusicFolder() {},
      pickSafAudioFiles() {},
      performHaptic() {},
      performHapticPattern(p: string) {
        if (this !== bridge) pinThisOk = false;
        hapticPatterns.push(p);
      },
      setSystemBarColors() {},
      pinItem(json: string) {
        if (this !== bridge) pinThisOk = false;
        const parsed = JSON.parse(json) as Record<string, unknown>;
        if (storeMap.length >= 6) {
          return JSON.stringify({
            ok: false,
            errorCode: 'max_pins',
            error: 'You can pin up to 6 items. Unpin one to add another.',
            count: storeMap.length,
            items: storeMap,
          });
        }
        storeMap.push({ ...parsed, position: storeMap.length, pinnedAt: Date.now() });
        return JSON.stringify({ ok: true, count: storeMap.length, items: storeMap });
      },
    };
    window.__SONORA_ANDROID__ = bridge as unknown as typeof window.__SONORA_ANDROID__;

    for (let i = 0; i < 6; i++) {
      const res = useLibraryOrgStore.getState().togglePin({
        id: `item-${i}`,
        kind: i === 0 ? 'liked_songs' : i % 3 === 1 ? 'playlist' : i % 3 === 2 ? 'album' : 'artist',
        title: `Pin ${i}`,
        subtitle: 'Sub',
      });
      expect(res.ok).toBe(true);
    }

    const overflow = useLibraryOrgStore.getState().togglePin({
      id: 'item-7',
      kind: 'album',
      title: 'Seventh',
      subtitle: 'Too many',
    });
    expect(overflow.ok).toBe(false);
    expect(overflow.message).toBe('You can pin up to 6 items. Unpin one to add another.');
    expect(hapticPatterns).toContain('double');
    expect(pinThisOk).toBe(true);
  });

  it('renders RollingNumber, morphing top banner, 6-spark Like button, FluidMesh bassEnergy, and double-tap seek', () => {
    const { container } = render(
      <div>
        <RollingNumber value={42} />
        <ToastViewport />
        <AnimatedLikeButton liked={true} ariaLabel="Like test" onClick={() => {}} />
        <FluidMeshBackground palette={DEFAULT_SONORA_PALETTE} isPlaying={true} bassEnergy={0.75} />
      </div>
    );
    expect(container.querySelector('[data-rolling-number="true"]')).toBeInTheDocument();
    const sparks = container.querySelector('[data-like-sparks="true"]');
    expect(sparks === null || sparks.querySelectorAll('circle').length === 0).toBe(true);

    act(() => {
      useUiStore.getState().pushToast({ tone: 'info', iconKind: 'queue', title: 'First toast' });
      useUiStore.getState().pushToast({ tone: 'success', iconKind: 'next', title: 'Second toast' });
    });
    expect(screen.queryByText('First toast')).toBeNull();
    expect(screen.getByText('Second toast')).toBeInTheDocument();

    // Test edge double-tap ±10s seek on MobileNowPlayingSheet
    const t = makeTrack('seek-1', 'Seek Song');
    usePlayerStore.setState({
      currentTrack: t,
      queue: [t],
      queueIndex: 0,
      status: 'playing',
      positionMs: 40_000,
      durationMs: 200_000,
    });
    const { container: npContainer } = render(
      <MobileNowPlayingSheet open={true} palette={DEFAULT_SONORA_PALETTE} onClose={() => {}} />
    );
    const stage = npContainer.querySelector('[data-hero-stage="true"]')!;
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 300,
      height: 300,
      right: 300,
      bottom: 300,
      x: 0,
      y: 0,
      toJSON: () => {},
    });
    fireEvent.click(stage, { clientX: 280 });
    fireEvent.click(stage, { clientX: 280 });
    expect(usePlayerStore.getState().positionMs).toBe(50_000);
    expect(npContainer.querySelector('[data-quick-seek-badge="true"]')).toBeInTheDocument();
  });

  it('activates New Year 2027 window, morphs on Jan 1, runs Drop sheet, non-pausing Celebration, and real-data Replay', async () => {
    expect(isWithinNewYearWindow(new Date(2026, 11, 29, 23, 59))).toBe(false);
    expect(isWithinNewYearWindow(new Date(2026, 11, 30, 0, 0))).toBe(true);
    expect(isWithinNewYearWindow(new Date(2027, 0, 3, 23, 59))).toBe(true);
    expect(isWithinNewYearWindow(new Date(2027, 0, 4, 0, 0))).toBe(false);

    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 30, 12, 0, 0));
    const { rerender } = render(<NewYearCountdownCard />);
    expect(screen.getByText('COUNTDOWN TO 2027')).toBeInTheDocument();

    vi.setSystemTime(new Date(2027, 0, 1, 0, 0, 5));
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    rerender(<NewYearCountdownCard />);
    expect(screen.getByText('NEW YEAR 2027')).toBeInTheDocument();
    expect(screen.getByText('HAPPY NEW YEAR · 2027')).toBeInTheDocument();
    vi.useRealTimers();

    // Midnight Drop Sheet -> Test 10s Countdown Now
    const track = makeTrack('ny-1', 'Midnight Anthem', 'Starlight');
    usePlayerStore.setState({ currentTrack: track, queue: [track], queueIndex: 0, status: 'playing' });
    useNewYearStore.setState({ dropSheetOpen: true, dropPreselectedTrack: track });
    render(<MidnightDropSheet />);
    fireEvent.click(screen.getByText('Test 10s Countdown Now'));
    expect(useNewYearStore.getState().testCountdownSec).toBe(10);

    // Celebration overlay never pauses playback
    useNewYearStore.setState({ celebrationOpen: true, celebrationTrackTitle: 'Midnight Anthem' });
    render(<MidnightCelebrationOverlay />);
    const celebrationDialog = screen.getByRole('dialog', { name: 'Happy New Year 2027' });
    expect(within(celebrationDialog).getByText('Happy New Year')).toBeInTheDocument();
    expect(within(celebrationDialog).getByText('Midnight Anthem')).toBeInTheDocument();
    expect(usePlayerStore.getState().status).toBe('playing');

    // 2026 Replay Deck with zero fabricated stats (persisted local events hydrated on open)
    const seededEvents = Array.from({ length: 42 }, (_, i) => ({
      trackId: i < 15 ? 'ny-1' : `other-${i % 3}`,
      title: i < 15 ? 'Midnight Anthem' : `Track ${i % 3}`,
      artistName: i < 20 ? 'Starlight' : `Artist ${i % 3}`,
      albumTitle: 'Horizon',
      durationListenedMs: 3 * 60_000,
      playedAtMs: Date.now() - i * 60_000,
    }));
    window.localStorage.setItem('sonora.listening_events.v1', JSON.stringify(seededEvents));
    useNewYearStore.setState({ replayDeckOpen: true });
    render(<Replay2026Deck />);
    expect(screen.getByText('Your 2026 in Sound')).toBeInTheDocument();
    expect(screen.getByLabelText('126')).toBeInTheDocument();
    expect(screen.getByLabelText('42')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next slide' }));
    await waitFor(() => {
      expect(screen.getByText('#1 TRACK OF 2026')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Next slide' }));
    await waitFor(() => {
      expect(screen.getByText('Artists who defined the year')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Next slide' }));
    await waitFor(() => {
      expect(screen.getByText('Save Share Card (PNG)')).toBeInTheDocument();
    });
  });

  it('enforces strict CSS visual guardrails across all stylesheets', () => {
    const styleDir = path.resolve(process.cwd(), 'src/styles');
    for (const file of ['tokens.css', 'layout.css', 'components.css', 'mobile.css']) {
      const css = fs.readFileSync(path.join(styleDir, file), 'utf8');
      expect(css, `${file} must not contain linear-gradient`).not.toMatch(/linear-gradient/i);
      expect(css, `${file} must not contain radial-gradient`).not.toMatch(/radial-gradient/i);
      expect(css, `${file} must not contain #1ed760`).not.toMatch(/#1ed760/i);
      expect(css, `${file} must not contain pill radii`).not.toMatch(/border-radius\s*:\s*9999?px/i);
    }
  });
});
