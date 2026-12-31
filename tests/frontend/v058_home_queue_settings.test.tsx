import fs from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueueSheet } from '@/components/mobile/QueueSheet';
import { ToastViewport } from '@/components/ui/ToastViewport';
import { HomePage } from '@/pages/HomePage';
import { GeneralSettingsPage } from '@/pages/SettingsPages';
import { androidBridge } from '@/services/androidBridge';
import { clearHomeChartsCache } from '@/services/homeCharts';
import { useLibraryOrgStore } from '@/stores/libraryOrgStore';
import { useLibraryStore } from '@/stores/libraryStore';
import { useListeningStatsStore } from '@/stores/listeningStatsStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import type { Track } from '@/types/domain';

function makeTrack(id: string, title: string, artist: string, durationMs = 200_000): Track {
  return {
    id,
    providerId: 'remote_api',
    title,
    artistName: artist,
    albumTitle: `${title} Album`,
    discNumber: 1,
    durationMs,
    artworkPath: `https://is1-ssl.mzstatic.com/image/${id}/600x600bb.jpg`,
    sourceUri: `https://example.com/${id}.webm`,
    liked: false,
    playCount: 1,
    dateAdded: '2026-12-30T00:00:00.000Z',
  };
}

function buildChartsFetchMock() {
  return vi.fn().mockImplementation(async (url: string) => {
    if (url.includes('/rss/topalbums')) {
      return {
        ok: true,
        json: async () => ({
          feed: {
            entry: [
              {
                id: { attributes: { 'im:id': 'alb-1' } },
                'im:name': { label: 'Midnight Echoes' },
                'im:artist': { label: 'Aura' },
                'im:image': [{ label: 'https://is1-ssl.mzstatic.com/image/alb1/170x170bb.png' }],
                category: { attributes: { label: 'Pop' } },
                'im:releaseDate': { label: '2026-10-01T00:00:00-07:00' },
                'im:itemCount': { label: '10' },
              },
              {
                id: { attributes: { 'im:id': 'alb-2' } },
                'im:name': { label: 'Silver Skyline' },
                'im:artist': { label: 'Kavi' },
                'im:image': [{ label: 'https://is1-ssl.mzstatic.com/image/alb2/170x170bb.png' }],
                category: { attributes: { label: 'Pop' } },
                'im:releaseDate': { label: '2026-11-01T00:00:00-07:00' },
                'im:itemCount': { label: '9' },
              },
            ],
          },
        }),
      };
    }
    if (url.includes('/rss/topsongs')) {
      return {
        ok: true,
        json: async () => ({
          feed: {
            entry: [
              {
                id: { attributes: { 'im:id': 'song-1' } },
                'im:name': { label: 'Harbor Lights' },
                'im:artist': { label: 'Aura' },
                'im:collection': { 'im:name': { label: 'Midnight Echoes' } },
                'im:image': [{ label: 'https://is1-ssl.mzstatic.com/image/s1/170x170bb.png' }],
                category: { attributes: { label: 'Pop' } },
              },
            ],
          },
        }),
      };
    }
    if (url.includes('itunes.apple.com/search')) {
      return {
        ok: true,
        json: async () => ({
          results: [
            {
              trackId: 901,
              trackName: 'Blue Hour',
              artistName: 'Nocturne',
              collectionName: 'After Dark',
              trackTimeMillis: 198_000,
              artworkUrl100: 'https://is1-ssl.mzstatic.com/image/901/100x100bb.jpg',
              primaryGenreName: 'Chill',
            },
          ],
        }),
      };
    }
    return { ok: true, json: async () => ({ feed: { entry: [] }, results: [] }) };
  });
}

beforeEach(() => {
  localStorage.clear();
  clearHomeChartsCache();
  vi.spyOn(useListeningStatsStore.getState(), 'hydrate').mockImplementation(() => {});
  useUiStore.setState({
    toasts: [],
    chartRegion: 'lk',
    hideDjRemixes: true,
    autoplaySimilar: true,
    gyroTiltEnabled: true,
    liteMode: false,
    lyricsTargetLang: 'en',
  });
  useListeningStatsStore.setState({
    recentEvents: [],
    jumpBackIn: [],
    topArtists: [],
    topTracks: [],
  });
  useLibraryStore.setState({
    likedSongs: [],
    playlists: [],
  });
  useLibraryOrgStore.setState({
    pinned: [],
  });
  usePlayerStore.setState({
    currentTrack: null,
    queue: [],
    queueIndex: -1,
    status: 'stopped',
    activeTrackInstanceId: 1,
    autoplayTrackIds: [],
    autoplayLoading: false,
    history: [],
    shuffle: false,
    repeatMode: 'off',
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('SONORA v0.5.8 Home, Queue & Settings Refinement Pass', () => {
  it('renders Home editorial top bar, 2x2 Jump Back In grid from history with active 3-bar eq, and Liked+Pinned fallback', async () => {
    vi.stubGlobal('fetch', buildChartsFetchMock());
    const active = makeTrack('hist-1', 'Starlight Drive', 'Mira');
    usePlayerStore.setState({ currentTrack: active, status: 'playing', queue: [active], queueIndex: 0 });
    useListeningStatsStore.setState({
      jumpBackIn: [
        {
          trackId: 'hist-1',
          title: 'Starlight Drive',
          artistName: 'Mira',
          albumTitle: 'Night EP',
          durationListenedMs: 180_000,
          playedAtMs: Date.now(),
        },
        {
          trackId: 'hist-2',
          title: 'Ocean Breeze',
          artistName: 'Nisal',
          albumTitle: 'Coast',
          durationListenedMs: 190_000,
          playedAtMs: Date.now() - 10_000,
        },
      ],
    });

    const { unmount } = render(<HomePage />);
    expect(screen.getByRole('button', { name: 'Open 2026 Replay' })).toBeInTheDocument();
    const settingsBtn = screen.getByRole('button', { name: 'Open Settings' });
    expect(settingsBtn).toBeInTheDocument();
    expect(settingsBtn.querySelector('[data-engine-ready-dot="true"]')).toBeInTheDocument();

    const jbi = document.querySelector('[data-jump-back-grid="true"]');
    expect(jbi).toBeInTheDocument();
    expect(within(jbi as HTMLElement).getByText('Starlight Drive')).toBeInTheDocument();
    expect(within(jbi as HTMLElement).getByText('Ocean Breeze')).toBeInTheDocument();
    expect(jbi?.querySelector('.sn-eq-bars-3')).toBeInTheDocument();
    unmount();

    // Empty history falls back cleanly to Liked Songs + Pinned items (and does NOT duplicate topAlbums)
    useListeningStatsStore.setState({ jumpBackIn: [], recentEvents: [] });
    useLibraryStore.setState({
      likedSongs: [
        {
          ...makeTrack('lk-1', 'Rain Song', 'Kasun'),
          skipCount: 0,
          rating: 0,
          isMissing: false,
          isDuplicate: false,
        },
      ],
    });
    useLibraryOrgStore.setState({
      pinned: [
        {
          id: 'pin-pl-1',
          kind: 'playlist',
          title: 'Evening Focus',
          subtitle: 'Playlist',
          artworkPath: null,
        },
      ],
    });

    render(<HomePage />);
    const jbiFallback = document.querySelector('[data-jump-back-grid="true"]') as HTMLElement;
    expect(jbiFallback).toBeInTheDocument();
    expect(within(jbiFallback).getByText('Liked Songs')).toBeInTheDocument();
    expect(within(jbiFallback).getByText('Evening Focus')).toBeInTheDocument();
    expect(await screen.findByText('Silver Skyline')).toBeInTheDocument();
    expect(within(jbiFallback).queryByText('Midnight Echoes')).not.toBeInTheDocument();
  });

  it('renders 6-item Mood & Vibe strip, launches Late Night banner, quick-play badge, and HomeContextSheet', async () => {
    vi.stubGlobal('fetch', buildChartsFetchMock());

    render(
      <>
        <ToastViewport />
        <HomePage />
      </>
    );

    const vibeStrip = document.querySelector('[data-vibe-strip="true"]') as HTMLElement;
    expect(vibeStrip).toBeInTheDocument();
    for (const label of ['Focus', 'Late Night', 'Chill', 'Workout', 'Sri Lankan Hits', 'Energy']) {
      expect(within(vibeStrip).getByText(label)).toBeInTheDocument();
    }

    fireEvent.click(within(vibeStrip).getByText('Late Night'));
    await waitFor(() => {
      expect(screen.getByText(/Late Night Mix/i)).toBeInTheDocument();
    });

    // Wait for album rail to render Quick play album badge and open HomeContextSheet via right-click
    const quickPlayBtn = await screen.findByRole('button', { name: 'Quick play album' });
    expect(quickPlayBtn).toBeInTheDocument();

    const albumCard = screen.getByRole('button', { name: /Silver Skyline/i });
    fireEvent.contextMenu(albumCard);

    const ctxDialog = await screen.findByRole('dialog', { name: 'Track and album actions' });
    expect(within(ctxDialog).getByRole('menuitem', { name: 'Play Next' })).toBeInTheDocument();
    expect(within(ctxDialog).getByRole('menuitem', { name: 'Add to Queue' })).toBeInTheDocument();
    expect(within(ctxDialog).getByRole('menuitem', { name: 'Pin to Library' })).toBeInTheDocument();
    expect(within(ctxDialog).getByRole('menuitem', { name: 'Go to Album' })).toBeInTheDocument();
  });

  it('supports QueueSheet in-place Clear+Undo, promoteToPlayNext, Autoplay divider, Save as Playlist, and empty state', async () => {
    const t1 = makeTrack('q1', 'Current Track', 'Artist 1');
    const t2 = makeTrack('q2', 'Next Track', 'Artist 2');
    const t3 = makeTrack('q3', 'Third Track', 'Artist 3');
    const autoTrack = makeTrack('qa1', 'Similar Flow', 'Artist 4');

    const loadQueueSpy = vi.spyOn(androidBridge, 'loadQueue').mockImplementation(() => {});
    const removeItemSpy = vi.spyOn(androidBridge, 'removeQueueItem').mockReturnValue(true);
    const moveItemSpy = vi.spyOn(androidBridge, 'moveQueueItem').mockReturnValue(true);
    vi.spyOn(androidBridge, 'isAndroid').mockReturnValue(true);

    usePlayerStore.setState({
      currentTrack: t1,
      queue: [t1, t2, t3],
      queueIndex: 0,
      status: 'playing',
      activeTrackInstanceId: 42,
      history: [makeTrack('h1', 'Past Song', 'History Artist')],
    });

    render(
      <>
        <ToastViewport />
        <QueueSheet open={true} verifiedAudioSpec="OPUS · 160 kbps" onClose={() => {}} />
      </>
    );

    const npHeader = document.querySelector('[data-queue-now-playing="true"]') as HTMLElement;
    expect(npHeader).toBeInTheDocument();
    expect(within(npHeader).getByText('Current Track')).toBeInTheDocument();
    expect(within(npHeader).getByText('OPUS · 160 kbps')).toBeInTheDocument();

    // 4-button utility bar
    const toolbar = screen.getByRole('toolbar', { name: 'Queue controls' });
    expect(within(toolbar).getByRole('button', { name: 'Shuffle' })).toBeInTheDocument();
    expect(within(toolbar).getByRole('button', { name: /Repeat:/i })).toBeInTheDocument();
    expect(within(toolbar).getByRole('button', { name: 'Autoplay similar tracks' })).toBeInTheDocument();
    expect(within(toolbar).getByRole('button', { name: 'Clear upcoming queue' })).toBeInTheDocument();

    // In-place promoteToPlayNext must NEVER call loadQueue or bump activeTrackInstanceId
    usePlayerStore.getState().promoteToPlayNext(2);
    expect(moveItemSpy).toHaveBeenCalledWith(2, 1);
    expect(usePlayerStore.getState().queue.map((t) => t.id)).toEqual(['q1', 'q3', 'q2']);
    expect(usePlayerStore.getState().activeTrackInstanceId).toBe(42);
    expect(loadQueueSpy).not.toHaveBeenCalled();

    // Save Queue as Playlist inline form
    fireEvent.click(screen.getByRole('button', { name: 'Save Queue as Playlist' }));
    expect(screen.getByLabelText('Playlist name')).toBeInTheDocument();

    // Autoplay divider renders when autoplay tracks are appended in-place
    usePlayerStore.getState().appendAutoplayTracks([autoTrack]);
    expect(await screen.findByText('Autoplay · Similar Tracks')).toBeInTheDocument();
    expect(document.querySelector('[data-autoplay-divider="true"]')).toBeInTheDocument();

    // Clear upcoming removes only upcoming items in-place & shows Undo banner
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Clear upcoming queue' }));
    expect(removeItemSpy).toHaveBeenCalled();
    expect(usePlayerStore.getState().queue.map((t) => t.id)).toEqual(['q1']);
    expect(usePlayerStore.getState().activeTrackInstanceId).toBe(42);
    expect(loadQueueSpy).not.toHaveBeenCalled();

    // Empty state actions
    expect(screen.getByRole('button', { name: /Autoplay ∞/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Shuffle Liked Songs' })).toBeInTheDocument();

    // Undo restores removed tracks without calling loadQueue
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => {
      expect(usePlayerStore.getState().queue.map((t) => t.id)).toEqual(['q1', 'q3', 'q2', 'qa1']);
    });
    expect(usePlayerStore.getState().activeTrackInstanceId).toBe(42);
    expect(loadQueueSpy).not.toHaveBeenCalled();

    // History tab renders past tracks
    fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    expect(screen.getByText('Past Song')).toBeInTheDocument();
  });

  it('renders redesigned Settings bento card, 5 eyebrows, storage bar, toggles, lang picker, accordions, and Diagnostics modal', () => {
    render(<GeneralSettingsPage />);

    const bento = document.querySelector('[data-settings-summary-bento="true"]') as HTMLElement;
    expect(bento).toBeInTheDocument();
    expect(within(bento).getByText('Audio')).toBeInTheDocument();
    expect(within(bento).getByText('Cache')).toBeInTheDocument();
    expect(within(bento).getByText('Library')).toBeInTheDocument();

    for (const eyebrow of [
      'AUDIO & PLAYBACK',
      'STORAGE & LIBRARY',
      'APPEARANCE & EXPERIENCE',
      'SOURCES & ADVANCED',
      'ABOUT SONORA',
    ]) {
      expect(screen.getByText(eyebrow)).toBeInTheDocument();
    }

    expect(document.querySelector('[data-storage-segmented-bar="true"]')).toBeInTheDocument();

    // Autoplay Similar Tracks & Motion & Tilt Effects switches sync to uiStore
    const autoplayRow = screen.getByText('Autoplay Similar Tracks').closest('.sn-ios-row') as HTMLElement;
    fireEvent.click(within(autoplayRow).getByRole('switch'));
    expect(useUiStore.getState().autoplaySimilar).toBe(false);

    const motionRow = screen.getByText('Motion & Tilt Effects').closest('.sn-ios-row') as HTMLElement;
    fireEvent.click(within(motionRow).getByRole('switch'));
    expect(useUiStore.getState().gyroTiltEnabled).toBe(false);

    // Default Lyrics Translation Language selector updates lyricsTargetLang
    fireEvent.click(screen.getByText('Default Lyrics Translation Language'));
    fireEvent.click(screen.getByRole('option', { name: /Sinhala/i }));
    expect(useUiStore.getState().lyricsTargetLang).toBe('si');

    // Collapsible rows present
    fireEvent.click(screen.getByText('Advanced'));
    expect(screen.getByText('Remote Server (Sonora-api)')).toBeInTheDocument();
    expect(screen.getByText('Personal Hi-Fi Cloud (OpenSubsonic)')).toBeInTheDocument();
    expect(screen.getByText('Import Link')).toBeInTheDocument();

    // Open Diagnostics & Playback Inspector modal sub-sheet
    fireEvent.click(screen.getByText('Diagnostics & Playback Inspector'));
    const diagDialog = screen.getByRole('dialog', { name: 'Diagnostics and Playback Inspector' });
    expect(within(diagDialog).getByText('Engine: Native-OnDevice-v2')).toBeInTheDocument();
    expect(within(diagDialog).getByRole('button', { name: 'Run Diagnostics' })).toBeInTheDocument();
    expect(within(diagDialog).getByText('No playback events recorded yet.')).toBeInTheDocument();
  });

  it('enforces zero gradients, zero pill radii, and zero Spotify-green hex across src/styles/*.css', () => {
    const stylesDir = path.resolve(process.cwd(), 'src/styles');
    const files = fs.readdirSync(stylesDir).filter((f) => f.endsWith('.css'));
    const forbidden = [/linear-gradient/i, /radial-gradient/i, /999px/i, /9999px/i, /#1ed760/i];

    for (const file of files) {
      const content = fs.readFileSync(path.join(stylesDir, file), 'utf8');
      for (const re of forbidden) {
        expect(re.test(content), `${file} matched forbidden pattern ${re}`).toBe(false);
      }
    }
  });
});
