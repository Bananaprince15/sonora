import { render, screen, fireEvent } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MobileNowPlayingSheet } from '@/components/mobile/MobileNowPlayingSheet';
import { LikedSongsPage } from '@/pages/LibraryPages';
import { androidBridge } from '@/services/androidBridge';
import { extractPrimaryArtist, sanitizeCatalogTitle } from '@/services/remoteApi';
import { useLibraryStore } from '@/stores/libraryStore';
import { usePlayerStore } from '@/stores/playerStore';
import { DEFAULT_SONORA_PALETTE } from '@/utils/colorExtract';

describe('SONORA v0.5.3 targeted fixes', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useLibraryStore.setState({ likedSongs: [], tracks: [], recentlyPlayed: [] });
    usePlayerStore.setState({
      currentTrack: null,
      queue: [],
      queueIndex: -1,
      status: 'stopped',
      playbackError: null,
    });
    delete (window as { __SONORA_ANDROID__?: unknown }).__SONORA_ANDROID__;
  });

  it('sanitizes noisy English catalog titles and extracts primary artist', () => {
    expect(sanitizeCatalogTitle('Blinding Lights (feat. Rosalía) [Explicit]')).toBe('Blinding Lights');
    expect(sanitizeCatalogTitle('As It Was (Remastered 2024) - From Motion Picture | Deluxe')).toBe('As It Was');
    expect(sanitizeCatalogTitle('Levitating (Deluxe Edition) (Radio Edit)')).toBe('Levitating');
    expect(extractPrimaryArtist('The Weeknd, Ariana Grande & Daft Punk')).toBe('The Weeknd');
    expect(extractPrimaryArtist('Dua Lipa feat. DaBaby')).toBe('Dua Lipa');
  });

  it('renders MobileNowPlayingSheet without wave/orbital canvases and keeps Retry banner on error', () => {
    usePlayerStore.setState({
      currentTrack: {
        id: 'itunes:1001',
        providerId: 'remote_api',
        title: 'Starboy',
        artistName: 'The Weeknd',
        albumTitle: 'Starboy',
        discNumber: 1,
        durationMs: 230_000,
        sourceUri: '',
        liked: false,
        playCount: 0,
        dateAdded: new Date().toISOString(),
      },
      status: 'stopped',
      playbackError: 'HTTP 403 from stream host',
    });

    const { container } = render(
      <MobileNowPlayingSheet open={true} palette={DEFAULT_SONORA_PALETTE} onClose={() => {}} />
    );

    expect(container.querySelector('canvas:not([data-fluid-mesh="true"])')).toBeNull();
    expect(container.querySelector('.sn-visualizer')).toBeNull();
    expect(screen.queryByLabelText(/audio .* visualizer/i)).toBeNull();
    expect(screen.queryByLabelText(/Cycle Full Cover, Vinyl/i)).toBeNull();
    expect(screen.getAllByText('Starboy').length).toBeGreaterThan(0);
    expect(screen.getByText('HTTP 403 from stream host')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Retry/i })).toBeInTheDocument();
  });

  it('persists Liked Songs in unified store and reflects immediately in LikedSongsPage', async () => {
    const sampleTrack = {
      id: 'itunes:9988',
      providerId: 'remote_api',
      title: 'Midnight City',
      artistName: 'M83',
      albumTitle: 'Hurry Up, We’re Dreaming',
      discNumber: 1,
      durationMs: 243_000,
      sourceUri: 'https://stream.example/m83.m4a',
      liked: false,
      playCount: 0,
      dateAdded: new Date().toISOString(),
    };

    usePlayerStore.setState({ currentTrack: sampleTrack, queue: [sampleTrack], queueIndex: 0 });
    await useLibraryStore.getState().toggleLikeTrackRecord(sampleTrack);

    expect(useLibraryStore.getState().isTrackLiked('itunes:9988')).toBe(true);
    expect(usePlayerStore.getState().currentTrack?.liked).toBe(true);

    render(<LikedSongsPage />);
    expect(screen.getByText('Midnight City')).toBeInTheDocument();
    expect(screen.getByText('1 songs')).toBeInTheDocument();

    // Tapping heart again unlikes cleanly
    const unlikeBtn = screen.getByRole('button', { name: /Unlike Midnight City/i });
    fireEvent.click(unlikeBtn);
    await vi.waitFor(() => {
      expect(useLibraryStore.getState().isTrackLiked('itunes:9988')).toBe(false);
    });
  });

  it('invokes getLikedSongsJson and toggleLikedSong directly on raw injected bridge object', () => {
    const rawBridge = {
      isAndroid() {
        return true;
      },
      getLikedSongsJson() {
        if (this !== rawBridge) throw new Error("Java bridge method can't be invoked on a non-injected object");
        return JSON.stringify({ ok: true, count: 1, items: [{ canonicalId: 'itunes:1', title: 'One', artist: 'A', album: 'B', durationMs: 1000, sourceType: 'remote_api', likedAt: 1 }] });
      },
      toggleLikedSong(json: string) {
        if (this !== rawBridge) throw new Error("Java bridge method can't be invoked on a non-injected object");
        expect(JSON.parse(json).canonicalId).toBe('itunes:1');
      },
    };
    (window as { __SONORA_ANDROID__?: unknown }).__SONORA_ANDROID__ = rawBridge;

    const list = androidBridge.getLikedSongs();
    expect(list).toHaveLength(1);
    expect(list[0]?.canonicalId).toBe('itunes:1');

    const ok = androidBridge.toggleLikedSong({
      canonicalId: 'itunes:1',
      title: 'One',
      artist: 'A',
      album: 'B',
      durationMs: 1000,
      sourceType: 'remote_api',
    });
    expect(ok).toBe(true);
  });
});
