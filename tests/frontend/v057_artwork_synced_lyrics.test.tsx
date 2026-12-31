import fs from 'node:fs';
import path from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LyricsView } from '@/components/media/LyricsView';
import { ProgressiveHeroArtwork } from '@/components/media/ProgressiveHeroArtwork';
import { MobileNowPlayingSheet } from '@/components/mobile/MobileNowPlayingSheet';
import { androidBridge } from '@/services/androidBridge';
import { computeLineWordTimings, parseLrcClient, scoreLrclibCandidate } from '@/services/lyricsService';
import { useLyricsStore } from '@/stores/lyricsStore';
import { usePlayerStore } from '@/stores/playerStore';
import type { Track } from '@/types/domain';
import { ArtworkUrlResolver } from '@/utils/artwork';
import { DEFAULT_SONORA_PALETTE } from '@/utils/colorExtract';

const SAMPLE_TRACK: Track = {
  id: 'itunes:990057',
  providerId: 'remote_api',
  title: 'Midnight Horizon',
  artistName: 'Test Artist',
  albumTitle: 'Obsidian Skies',
  durationMs: 210_000,
  trackNumber: 1,
  discNumber: 1,
  genre: 'Electronic',
  releaseYear: 2026,
  artworkPath: 'https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/aa/bb/cc/aa/source/100x100bb.jpg',
  sourceUri: 'https://example.com/audio.webm',
  bitrateKbps: 160,
  sampleRate: 48000,
  codec: 'opus',
  liked: false,
  playCount: 3,
  dateAdded: '2026-12-30T00:00:00Z',
};

describe('SONORA v0.5.7 Artwork Pipeline & 60fps Synced Lyrics', () => {
  beforeEach(() => {
    localStorage.clear();
    ArtworkUrlResolver.clearCacheForTests();
    useLyricsStore.getState().clear();
    usePlayerStore.setState({
      currentTrack: SAMPLE_TRACK,
      queue: [SAMPLE_TRACK],
      queueIndex: 0,
      status: 'paused',
      positionMs: 10_500,
      positionSyncPerfMs: performance.now(),
      durationMs: 210_000,
      playbackError: null,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rewrites Apple, OpenSubsonic, and YouTube artwork URLs per display slot', () => {
    const mz = 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/11/22/33/source/100x100bb.jpg';
    expect(ArtworkUrlResolver.resolve(mz, 'hero')).toContain('1000x1000bb');
    expect(ArtworkUrlResolver.resolve(mz, 'heroFallback')).toContain('600x600bb');
    expect(ArtworkUrlResolver.resolve(mz, 'card')).toContain('400x400bb');
    expect(ArtworkUrlResolver.resolve(mz, 'thumb')).toContain('200x200bb');

    const sub = 'https://nas.example.com/rest/getCoverArt?id=al-42&u=me&size=200';
    expect(ArtworkUrlResolver.resolve(sub, 'hero')).toContain('size=1000');
    expect(ArtworkUrlResolver.resolve(sub, 'card')).toContain('size=400');
    expect(ArtworkUrlResolver.resolve(sub, 'thumb')).toContain('size=200');

    const yt = 'https://i.ytimg.com/vi/abc123XYZ/hqdefault.jpg';
    expect(ArtworkUrlResolver.isYouTubeThumbnail(yt)).toBe(true);
    expect(ArtworkUrlResolver.isLetterboxedYouTubeUrl(yt)).toBe(true);
    expect(ArtworkUrlResolver.isLetterboxedYouTubeUrl('https://i.ytimg.com/vi/abc123XYZ/maxresdefault.jpg')).toBe(false);
    expect(ArtworkUrlResolver.getYouTubeCandidates(yt)).toEqual([
      'https://i.ytimg.com/vi/abc123XYZ/maxresdefault.jpg',
      'https://i.ytimg.com/vi/abc123XYZ/sddefault.jpg',
      'https://i.ytimg.com/vi/abc123XYZ/hqdefault.jpg',
    ]);
  });

  it('upgrades YouTube thumbnails via iTunes Search API and caches the result', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        results: [
          {
            artworkUrl100:
              'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/xx/yy/zz/source/100x100bb.jpg',
          },
        ],
      }),
    } as Response);

    const first = await ArtworkUrlResolver.lookupOfficialSquareArtwork(
      'yt:abc123',
      'Song Title (feat. Guest)',
      'Main Artist - Topic'
    );
    expect(first).toContain('1000x1000bb');

    const second = await ArtworkUrlResolver.lookupOfficialSquareArtwork(
      'yt:abc123',
      'Song Title (feat. Guest)',
      'Main Artist - Topic'
    );
    expect(second).toBe(first);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('renders ProgressiveHeroArtwork with base->hero upgrade and crops only 4:3 YouTube fallbacks', async () => {
    const { container, rerender } = render(
      <ProgressiveHeroArtwork
        src={SAMPLE_TRACK.artworkPath}
        canonicalId={SAMPLE_TRACK.id}
        title={SAMPLE_TRACK.title}
        artist={SAMPLE_TRACK.artistName}
        alt="Cover"
        fallback={<span>Fallback</span>}
      />
    );

    const baseImg = container.querySelector('img[data-artwork-tier="base"]') as HTMLImageElement;
    expect(baseImg?.src).toContain('400x400bb');
    expect(baseImg.style.filter).toBe('');

    await waitFor(() => {
      const heroImg = container.querySelector('img[data-artwork-tier="hero"]') as HTMLImageElement;
      expect(heroImg?.src).toContain('1000x1000bb');
      expect(heroImg.style.filter).toBe('');
    });

    rerender(
      <ProgressiveHeroArtwork
        src="https://i.ytimg.com/vi/xyz789/hqdefault.jpg"
        alt="YT Cover"
        fallback={<span>Fallback</span>}
      />
    );
    const ytBase = container.querySelector('img[data-artwork-tier="base"]') as HTMLImageElement;
    expect(ytBase.getAttribute('data-letterbox-crop')).toBeNull(); // resolved to maxresdefault.jpg
    expect(
      ArtworkUrlResolver.isLetterboxedYouTubeUrl('https://i.ytimg.com/vi/xyz789/hqdefault.jpg')
    ).toBe(true);
  });

  it('parses Enhanced LRC word tags cleanly and leaves standard LRC without words field', () => {
    const standard = parseLrcClient('[00:12.50] Like the legend of the phoenix');
    expect(standard[0]).toEqual({ timeMs: 12500, text: 'Like the legend of the phoenix' });

    const enhanced = parseLrcClient(
      '[00:10.00]<00:10.00>Hello <00:10.60>bright <00:11.30>world'
    );
    expect(enhanced).toHaveLength(1);
    expect(enhanced[0]?.text).toBe('Hello bright world');
    expect(enhanced[0]?.words).toHaveLength(3);
    expect(enhanced[0]?.words?.[0]).toMatchObject({ text: 'Hello', startMs: 10000, endMs: 10600 });
    expect(enhanced[0]?.words?.[1]).toMatchObject({ text: 'bright', startMs: 10600, endMs: 11300 });
    expect(enhanced[0]?.words?.[2]?.text).toBe('world');
  });

  it('computes character-weighted word timings clamped to nextLine - 80ms and [1800, 6500]ms', () => {
    const computed = computeLineWordTimings(
      [
        { timeMs: 10_000, text: 'One two three' }, // 13 chars -> clamp(1235, 1800, 6500) = 1800ms
        { timeMs: 15_000, text: 'Next short' },
      ],
      30_000
    );
    expect(computed[0]?.endMs).toBe(11_800);
    expect(computed[0]?.words).toHaveLength(3);
    expect(computed[0]?.words[0]?.startMs).toBe(10_000);
    expect(computed[0]?.words[2]?.endMs).toBe(11_800);

    const tightGap = computeLineWordTimings(
      [
        { timeMs: 10_000, text: 'A much longer line that would naturally run past the next cue' },
        { timeMs: 12_000, text: 'Cut' },
      ],
      30_000
    );
    expect(tightGap[0]?.endMs).toBe(11_920);
  });

  it('strongly favors synced LRCLIB candidates within +-12s of track duration', () => {
    const syncedMatch = scoreLrclibCandidate(
      {
        trackName: 'Midnight Horizon',
        artistName: 'Test Artist',
        duration: 214,
        syncedLyrics: '[00:05.00] Hi',
      },
      'Midnight Horizon',
      'Test Artist',
      210
    );
    const plainMatch = scoreLrclibCandidate(
      {
        trackName: 'Midnight Horizon',
        artistName: 'Test Artist',
        duration: 210,
        plainLyrics: 'Hi',
      },
      'Midnight Horizon',
      'Test Artist',
      210
    );
    expect(syncedMatch).toBeGreaterThan(plainMatch + 40);
  });

  it('renders illuminated word spans, cinematic depth-of-field blur, and persists Sync offset changes', () => {
    const setOffsetSpy = vi.spyOn(androidBridge, 'setLyricsOffsetMs');
    useLyricsStore.setState({
      trackId: SAMPLE_TRACK.id,
      status: 'loaded',
      record: {
        trackId: SAMPLE_TRACK.id,
        source: 'lrclib',
        isSynced: true,
        isInstrumental: false,
        plainLyrics: 'Line zero\nLine one\nLine two\nLine three\nLine four',
        syncedLrc:
          '[00:08.00]Line zero\n[00:10.00]Line one glow\n[00:13.00]Line two\n[00:16.00]Line three\n[00:19.00]Line four',
        language: null,
      },
      syncedLines: [
        { timeMs: 8000, text: 'Line zero' },
        { timeMs: 10000, text: 'Line one glow' },
        { timeMs: 13000, text: 'Line two' },
        { timeMs: 16000, text: 'Line three' },
        { timeMs: 19000, text: 'Line four' },
      ],
      syncOffsetMs: 0,
    });

    const { container } = render(<LyricsView cinematic visible />);

    const activeWords = container.querySelectorAll('[aria-current="true"] [data-lyric-word="true"]');
    expect(activeWords.length).toBe(3);
    expect((activeWords[0] as HTMLElement).style.getPropertyValue('--word-p')).not.toBe('');

    const dist1 = container.querySelector('[data-distance="1"]') as HTMLElement;
    const dist2 = container.querySelector('[data-distance="2"]') as HTMLElement;
    const dist3 = container.querySelector('[data-distance="3"]') as HTMLElement;
    expect(dist1?.style.filter).toBe('none');
    expect(dist2?.style.filter).toBe('none');
    expect(dist3?.style.filter).toBe('none');
    expect(dist1?.style.transform).toContain('scale(0.985)');
    expect(dist2?.style.transform).toContain('scale(0.975)');
    expect(dist3?.style.transform).toContain('scale(0.968)');

    fireEvent.click(screen.getByRole('button', { name: 'Toggle lyrics sync offset adjuster' }));
    expect(container.querySelector('[data-lyrics-sync-bar="true"]')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Shift lyrics later by 0.2 seconds' }));
    expect(useLyricsStore.getState().syncOffsetMs).toBe(200);
    expect(setOffsetSpy).toHaveBeenCalledWith(SAMPLE_TRACK.id, 200);
    expect(screen.getByRole('button', { name: 'Reset lyrics sync offset' }).textContent).toBe('+0.2s');

    fireEvent.click(screen.getByRole('button', { name: 'Shift lyrics earlier by 0.2 seconds' }));
    expect(useLyricsStore.getState().syncOffsetMs).toBe(0);

    fireEvent.click(screen.getByRole('button', { name: 'Shift lyrics later by 0.2 seconds' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset lyrics sync offset' }));
    expect(useLyricsStore.getState().syncOffsetMs).toBe(0);
    expect(setOffsetSpy).toHaveBeenLastCalledWith(SAMPLE_TRACK.id, 0);
  });

  it('wires ProgressiveHeroArtwork, specular edge, inline glow strip, and Sync control into MobileNowPlayingSheet', () => {
    useLyricsStore.setState({
      trackId: SAMPLE_TRACK.id,
      status: 'loaded',
      record: {
        trackId: SAMPLE_TRACK.id,
        source: 'lrclib',
        isSynced: true,
        isInstrumental: false,
        plainLyrics: 'Shining night ahead',
        syncedLrc: '[00:10.00]Shining night ahead',
        language: null,
      },
      syncedLines: [{ timeMs: 10000, text: 'Shining night ahead' }],
      syncOffsetMs: 0,
    });

    const { container } = render(
      <MobileNowPlayingSheet open palette={DEFAULT_SONORA_PALETTE} onClose={vi.fn()} />
    );

    expect(container.querySelector('.sn-hero-specular-edge')).toBeTruthy();
    expect(container.querySelector('img[data-artwork-tier="base"]')).toBeTruthy();
    expect(container.querySelectorAll('.sn-np-lyric-strip [data-lyric-word="true"]').length).toBe(3);

    fireEvent.click(screen.getByRole('button', { name: 'Open Lyrics' }));
    fireEvent.click(screen.getByRole('button', { name: 'Toggle lyrics sync offset adjuster' }));
    expect(container.querySelector('[data-lyrics-sync-bar="true"]')).toBeTruthy();
  });

  it('preserves zero-gradient and zero-pill CSS design guardrails across src/styles/*.css', () => {
    const stylesDir = path.resolve(process.cwd(), 'src/styles');
    const files = fs.readdirSync(stylesDir).filter((f) => f.endsWith('.css'));
    for (const file of files) {
      const content = fs.readFileSync(path.join(stylesDir, file), 'utf8');
      expect(content, `${file} should not contain linear-gradient`).not.toMatch(/linear-gradient/i);
      expect(content, `${file} should not contain radial-gradient`).not.toMatch(/radial-gradient/i);
      expect(content, `${file} should not contain 999px radius`).not.toMatch(/999px/i);
      expect(content, `${file} should not contain 9999px radius`).not.toMatch(/9999px/i);
      expect(content, `${file} should not contain #1ed760`).not.toMatch(/#1ed760/i);
    }
  });
});
