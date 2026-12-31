import fs from 'node:fs';
import path from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ExpandingScrubber } from '@/components/media/ExpandingScrubber';
import { FluidMeshBackground } from '@/components/media/FluidMeshBackground';
import { LyricsView } from '@/components/media/LyricsView';
import { MobileLayout } from '@/components/mobile/MobileLayout';
import { MobileNowPlayingSheet } from '@/components/mobile/MobileNowPlayingSheet';
import { MarqueeText } from '@/components/ui';
import { useLyricsStore } from '@/stores/lyricsStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import {
  DEFAULT_SONORA_PALETTE,
  extractArtworkPalette,
  paletteFromNativeHints,
} from '@/utils/colorExtract';

const SAMPLE_TRACK = {
  id: 'itunes:4040',
  providerId: 'remote_api' as const,
  title: 'Nightcall (Very Long Extended Edition Title For Marquee Verification)',
  artistName: 'Kavinsky',
  albumTitle: 'OutRun',
  discNumber: 1,
  durationMs: 258_000,
  sourceUri: 'https://stream.example/nightcall.m4a',
  artworkPath: null,
  liked: false,
  playCount: 0,
  dateAdded: new Date().toISOString(),
};

describe('SONORA v0.5.4 Apple Liquid Glass & Motion overhaul', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useUiStore.setState({ liteMode: false, animationsEnabled: true, coloursFromCover: true });
    useNavigationStore.setState({
      current: { route: 'home' },
      history: [],
    });
    usePlayerStore.setState({
      currentTrack: null,
      queue: [],
      queueIndex: -1,
      status: 'stopped',
      positionMs: 0,
      durationMs: 0,
      audioQualityLabel: null,
      playbackError: null,
      nativePalette: null,
    });
    useLyricsStore.setState({
      trackId: null,
      status: 'idle',
      record: null,
      syncedLines: [],
    });
  });

  it('produces 5-color cached artwork palette and adapts native Palette hints', async () => {
    const p1 = await extractArtworkPalette(null, 'midnight-blue');
    const p2 = await extractArtworkPalette(null, 'midnight-blue');
    expect(p1).toEqual(p2);
    expect(p1.meshRgb).toHaveLength(5);
    expect(p1.vibrantHex).toMatch(/^#[0-9a-f]{6}$/i);
    expect(p1.darkVibrantHex).toMatch(/^#[0-9a-f]{6}$/i);
    expect(p1.mutedHex).toMatch(/^#[0-9a-f]{6}$/i);
    expect(p1.dominantHex).toMatch(/^#[0-9a-f]{6}$/i);
    expect(p1.deepAccentHex).toMatch(/^#[0-9a-f]{6}$/i);

    const hinted = paletteFromNativeHints(
      { dominantHex: '#184d7a', darkMutedHex: '#0a1624', vibrantHex: '#2596ff' },
      DEFAULT_SONORA_PALETTE
    );
    expect(hinted.meshRgb).toHaveLength(5);
    expect(hinted.dominantHex).not.toBe('');
    expect(hinted.deepAccentHex).not.toBe('');
  });

  it('renders FluidMeshBackground with grain & scrim, and falls back cleanly in liteMode', () => {
    const { container, rerender } = render(
      <FluidMeshBackground palette={DEFAULT_SONORA_PALETTE} isPlaying={true} />
    );
    expect(container.querySelector('.sn-fluid-mesh')).toBeInTheDocument();
    expect(container.querySelector('[data-fluid-mesh="true"]')).toBeInTheDocument();
    expect(container.querySelector('[data-film-grain="true"]')).toBeInTheDocument();
    expect(container.querySelector('[data-mesh-scrim="true"]')).toBeInTheDocument();

    useUiStore.setState({ liteMode: true });
    rerender(<FluidMeshBackground palette={DEFAULT_SONORA_PALETTE} isPlaying={false} />);
    expect(container.querySelector('[data-fluid-mesh="true"]')).toBeNull();
    expect(container.querySelector('.sn-fluid-mesh')).toHaveAttribute('data-renderer-mode', 'lite');
  });

  it('renders MarqueeText and ExpandingScrubber with scrubbing state and tabular times', () => {
    const onSeek = vi.fn();
    const { container } = render(
      <div>
        <MarqueeText text={SAMPLE_TRACK.title} />
        <ExpandingScrubber positionMs={60_000} durationMs={240_000} onSeek={onSeek} />
      </div>
    );

    expect(container.querySelector('.sn-marquee')).toBeInTheDocument();
    const scrubRoot = container.querySelector('.sn-exp-scrub')!;
    expect(scrubRoot).toHaveAttribute('data-scrubbing', 'false');
    expect(screen.getByText('1:00')).toBeInTheDocument();
    expect(screen.getByText('-3:00')).toBeInTheDocument();

    const range = screen.getByRole('slider', { name: 'Seek track position' });
    fireEvent.change(range, { target: { value: '120000' } });
    expect(onSeek).toHaveBeenCalledWith(120000);
  });

  it('breathes hero artwork on play/pause and hides fabricated audio spec badge until reported', () => {
    usePlayerStore.setState({
      currentTrack: SAMPLE_TRACK,
      queue: [SAMPLE_TRACK],
      queueIndex: 0,
      status: 'playing',
      durationMs: 258_000,
      positionMs: 30_000,
      audioQualityLabel: null,
    });

    const { container, rerender } = render(
      <MobileNowPlayingSheet open={true} palette={DEFAULT_SONORA_PALETTE} onClose={() => {}} />
    );

    const artFrame = container.querySelector('.sn-np-hero-frame')!;
    expect(artFrame).toHaveAttribute('data-playing', 'true');
    expect(container.querySelector('[data-audio-spec-badge="true"]')).toBeNull();
    expect(container.querySelector('[data-fluid-mesh="true"]')).toBeInTheDocument();
    expect(container.querySelector('.sn-visualizer')).toBeNull();

    // Pause shrinks artwork and real ExoPlayer badge fades in when reported
    usePlayerStore.setState({
      status: 'paused',
      audioQualityLabel: 'AAC · 256 kbps · 44.1 kHz',
    });
    rerender(
      <MobileNowPlayingSheet open={true} palette={DEFAULT_SONORA_PALETTE} onClose={() => {}} />
    );

    expect(container.querySelector('.sn-np-hero-frame')).toHaveAttribute('data-playing', 'false');
    expect(container.querySelector('.sn-np-hero-frame')).toHaveClass('sn-np-hero-frame--paused');
    expect(container.querySelector('[data-audio-spec-badge="true"]')).toHaveTextContent(
      'AAC · 256 kbps · 44.1 kHz'
    );
  });

  it('renders cinematic synced lyrics with depth-of-field, interlude dots, and tap-to-seek', () => {
    const seekSpy = vi.fn();
    usePlayerStore.setState({
      currentTrack: SAMPLE_TRACK,
      status: 'playing',
      positionMs: 2_000,
      durationMs: 120_000,
      seek: seekSpy,
    });
    useLyricsStore.setState({
      trackId: SAMPLE_TRACK.id,
      status: 'loaded',
      record: {
        trackId: SAMPLE_TRACK.id,
        source: 'lrclib',
        isSynced: true,
        isInstrumental: false,
        syncedLrc: '[00:08.00] First line\n[00:18.00] Second line\n[00:22.00] Third line',
        plainLyrics: null,
      },
      syncedLines: [
        { timeMs: 8000, text: 'First line' },
        { timeMs: 18000, text: 'Second line' },
        { timeMs: 22000, text: 'Third line' },
      ],
    });

    const { container, rerender } = render(<LyricsView cinematic hideToolbar />);
    // Intro gap >= 5000ms renders breathing dots
    expect(container.querySelector('[data-interlude-dots="true"]')).toBeInTheDocument();

    // Active line 0 with mid-song gap >= 5500ms renders interlude dots & blur on distant line
    usePlayerStore.setState({ positionMs: 10_000 });
    rerender(<LyricsView cinematic hideToolbar />);
    const lines = screen.getAllByRole('listitem');
    expect(lines[0]).toHaveAttribute('aria-current', 'true');
    expect(lines[2]).toHaveAttribute('data-distance', '2');
    expect(lines[2]?.getAttribute('style')).toContain('filter: none');
    expect(lines[2]?.getAttribute('style')).toContain('scale(0.975)');
    expect(container.querySelector('[data-interlude-dots="true"]')).toBeInTheDocument();

    // Tap-to-seek jumps immediately
    fireEvent.click(lines[1]!);
    expect(seekSpy).toHaveBeenCalledWith(18000);
  });

  it('renders edge-to-edge Liquid Glass bottom dock with 5 tabs and 2px mini-player progress hairline', () => {
    usePlayerStore.setState({
      currentTrack: SAMPLE_TRACK,
      queue: [SAMPLE_TRACK],
      queueIndex: 0,
      status: 'playing',
      positionMs: 129_000,
      durationMs: 258_000,
    });

    const { container } = render(<MobileLayout />);
    const nav = screen.getByRole('navigation', { name: /Mobile navigation/i });
    const navButtons = within(nav).getAllByRole('button');
    expect(navButtons.map((b) => b.textContent?.trim())).toEqual([
      'Home',
      'Explore',
      'Library',
      'Friends',
      'Search',
    ]);
    expect(container.querySelector('.sn-lg-edge-dock__slider')).toBeInTheDocument();

    const mini = screen.getByRole('region', { name: 'Mini player' });
    const progress = mini.querySelector('[data-mini-progress="true"]');
    expect(progress).toBeInTheDocument();
  });

  it('enforces zero 999px/9999px pills and zero CSS gradients across stylesheets', () => {
    const mobileCss = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/mobile.css'), 'utf8');
    const componentsCss = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/components.css'), 'utf8');
    const tokensCss = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8');

    for (const [name, css] of [
      ['mobile.css', mobileCss],
      ['components.css', componentsCss],
      ['tokens.css', tokensCss],
    ] as const) {
      expect(css, `${name} must not contain 999px`).not.toMatch(/999px|9999px/);
      expect(css, `${name} must not contain linear-gradient`).not.toContain('linear-gradient');
      expect(css, `${name} must not contain radial-gradient`).not.toContain('radial-gradient');
      expect(css.toLowerCase(), `${name} must not contain #1ed760`).not.toContain('#1ed760');
    }

    expect(mobileCss).toContain('min-width: 48px');
    expect(mobileCss).toContain('min-height: 48px');
  });
});
