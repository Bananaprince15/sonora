import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LyricsView } from '@/components/media/LyricsView';
import {
  cleanLyricsArtist,
  cleanLyricsTitle,
  parseLrcClient,
  scoreLrclibCandidate,
} from '@/services/lyricsService';
import { useLyricsStore } from '@/stores/lyricsStore';
import { usePlayerStore } from '@/stores/playerStore';
import type { Track } from '@/types/domain';

const sampleTrack: Track = {
  id: 'youtube:5NV6Rdv1a3I',
  title: 'Get Lucky (feat. Pharrell Williams) (30s Preview)',
  artistName: 'Daft Punk - Topic',
  albumTitle: 'Random Access Memories',
  durationMs: 248000,
  fullDurationMs: 248000,
  sourceUri: 'youtube://5NV6Rdv1a3I',
  youtubeVideoId: '5NV6Rdv1a3I',
  playCount: 0,
  liked: false,
  discNumber: 1,
  dateAdded: '2026-12-25T00:00:00Z',
  providerId: 'youtube',
};

describe('Phase 2: Automatic Smart Lyrics', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useLyricsStore.getState().clear();
    usePlayerStore.setState({
      currentTrack: null,
      queue: [],
      queueIndex: -1,
      status: 'stopped',
      positionMs: 0,
      durationMs: 0,
    });
  });

  it('cleans feat., 30s Preview, Official Video, and Topic suffixes cleanly', () => {
    expect(cleanLyricsTitle('Get Lucky (feat. Pharrell Williams) (30s Preview)')).toBe('Get Lucky');
    expect(cleanLyricsTitle('Blinding Lights [Official Music Video] ft. Someone')).toBe('Blinding Lights');
    expect(cleanLyricsTitle('Starboy - Radio Edit')).toBe('Starboy');
    expect(cleanLyricsArtist('Daft Punk - Topic')).toBe('Daft Punk');
    expect(cleanLyricsArtist('The Weeknd feat. Daft Punk')).toBe('The Weeknd');
  });

  it('parses LRC timestamps and prefers synced candidates closest in duration', () => {
    const parsed = parseLrcClient('[00:12.50] Like the legend of the phoenix\n[00:18.00] All ends with beginnings');
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toEqual({ timeMs: 12500, text: 'Like the legend of the phoenix' });
    expect(parsed[1]).toEqual({ timeMs: 18000, text: 'All ends with beginnings' });

    const syncedMatch = scoreLrclibCandidate(
      { trackName: 'Get Lucky', artistName: 'Daft Punk', duration: 248, syncedLyrics: '[00:12.00] Hi' },
      'Get Lucky',
      'Daft Punk',
      248
    );
    const wrongDurationPlain = scoreLrclibCandidate(
      { trackName: 'Get Lucky Remix', artistName: 'Cover Band', duration: 90, plainLyrics: 'Hi' },
      'Get Lucky',
      'Daft Punk',
      248
    );
    expect(syncedMatch).toBeGreaterThan(wrongDurationPlain + 60);
  });

  it('highlights active synced line and seeks when a line is clicked', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        syncedLyrics: '[00:05.00] First glowing line\n[00:25.00] Second glowing line',
        plainLyrics: 'First glowing line\nSecond glowing line',
        instrumental: false,
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const seekSpy = vi.fn();
    usePlayerStore.setState({
      currentTrack: sampleTrack,
      positionMs: 26000,
      durationMs: 248000,
      seek: seekSpy,
    });

    render(<LyricsView />);

    const secondLine = await screen.findByText('Second glowing line');
    const secondBtn = secondLine.closest('button');
    expect(secondBtn).toHaveAttribute('aria-current', 'true');

    const firstLine = screen.getByText('First glowing line');
    fireEvent.click(firstLine);
    expect(seekSpy).toHaveBeenCalledWith(5000);

    vi.unstubAllGlobals();
  });

  it('shows "No lyrics found" and lets user paste synced LRC text or import a .lrc file', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => [],
    });
    vi.stubGlobal('fetch', fetchMock);

    usePlayerStore.setState({
      currentTrack: {
        ...sampleTrack,
        id: 'local:rare-demo',
        title: 'Untitled Rare Instrumental Jam',
        artistName: 'Unknown Local Artist',
      },
      positionMs: 0,
      durationMs: 180000,
    });

    render(<LyricsView />);

    expect(await screen.findByText('No lyrics found')).toBeInTheDocument();

    // Paste custom LRC
    fireEvent.click(screen.getByRole('button', { name: /Paste lyrics text/i }));
    const textarea = screen.getByLabelText(/Paste plain lyrics or synced LRC timestamps/i);
    fireEvent.change(textarea, {
      target: { value: '[00:04.00] Custom pasted verse\n[00:10.00] Custom chorus line' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save lyrics/i }));

    expect(await screen.findByText('Custom pasted verse')).toBeInTheDocument();
    expect(screen.getByText('Custom chorus line')).toBeInTheDocument();

    // Import .lrc file
    const fileInput = screen.getByLabelText(/Import LRC lyrics file/i) as HTMLInputElement;
    const lrcFile = new File(['[00:02.00] Imported from file line'], 'custom.lrc', {
      type: 'text/plain',
    });
    Object.defineProperty(lrcFile, 'text', {
      value: async () => '[00:02.00] Imported from file line',
    });
    fireEvent.change(fileInput, { target: { files: [lrcFile] } });

    await waitFor(() => {
      expect(screen.getByText('Imported from file line')).toBeInTheDocument();
    });

    vi.unstubAllGlobals();
  });
});
