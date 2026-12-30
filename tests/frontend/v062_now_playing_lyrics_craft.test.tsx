import fs from 'node:fs';
import path from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FluidMeshBackground } from '@/components/media/FluidMeshBackground';
import { MobileNowPlayingSheet } from '@/components/mobile/MobileNowPlayingSheet';
import { useLyricsStore } from '@/stores/lyricsStore';
import { usePlayerStore } from '@/stores/playerStore';
import type { Track } from '@/types/domain';
import { DEFAULT_SONORA_PALETTE, enrichMeshColor } from '@/utils/colorExtract';

function rgbToHslLocal(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const l = (max + min) / 2;
  if (d === 0) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;
  return [h * 360, s, l];
}

const SAMPLE_TRACK: Track = {
  id: 'itunes:990062',
  providerId: 'remote_api',
  title: 'Velvet Horizon',
  artistName: 'Test Artist',
  albumTitle: 'Neon Night',
  durationMs: 245_000,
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
  playCount: 4,
  dateAdded: '2026-12-30T00:00:00Z',
};

describe('SONORA v0.6.2 Apple Music-Craft Now Playing & Synced Lyrics', () => {
  beforeEach(() => {
    localStorage.clear();
    useLyricsStore.getState().clear();
    usePlayerStore.setState({
      currentTrack: SAMPLE_TRACK,
      queue: [SAMPLE_TRACK],
      queueIndex: 0,
      status: 'playing',
      positionMs: 54_000,
      positionSyncPerfMs: performance.now(),
      durationMs: 245_000,
      playbackError: null,
      sleepTimerMode: 'off',
      sleepTimerEndAt: null,
      audioQualityLabel: 'OPUS · 160 kbps · 48 kHz',
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('enrichMeshColor boosts saturation and clamps lightness <= 42% across hues and bright covers', () => {
    const cases: Array<[string, [number, number, number]]> = [
      ['crimson', [190, 80, 90]],
      ['sapphire', [75, 130, 210]],
      ['amber', [215, 155, 85]],
      ['bright pastel', [240, 210, 215]],
    ];

    for (const [label, [r, g, b]] of cases) {
      const [, origS] = rgbToHslLocal(r, g, b);
      const [er, eg, eb] = enrichMeshColor(r, g, b);
      const [, newS, newL] = rgbToHslLocal(er, eg, eb);
      expect(newL, `${label} lightness`).toBeLessThanOrEqual(0.43);
      if (origS >= 0.07) {
        expect(newS, `${label} saturation`).toBeGreaterThan(origS);
      }
    }

    expect(DEFAULT_SONORA_PALETTE.artRgb).toMatch(/^\d+,\s*\d+,\s*\d+$/);
  });

  it('FluidMeshBackground renders lightweight 180x320 canvas, 2% grain, and readability scrim', () => {
    const { container } = render(
      <FluidMeshBackground palette={DEFAULT_SONORA_PALETTE} isPlaying intensity="player" />
    );

    const root = container.querySelector('[data-fluid-mesh="true"]');
    expect(root).not.toBeNull();
    const canvas = container.querySelector('canvas');
    expect(canvas).not.toBeNull();
    expect(canvas?.getAttribute('width')).toBe('180');
    expect(canvas?.getAttribute('height')).toBe('320');

    const grain = container.querySelector('[data-film-grain="true"]') as HTMLElement | null;
    expect(grain).not.toBeNull();
    expect(grain?.style.opacity).toBe('0.02');

    const scrim = container.querySelector('[data-mesh-scrim="true"]') as HTMLElement | null;
    expect(scrim).not.toBeNull();
    const normalizedScrim = (scrim?.style.background ?? '').replace(/\s+/g, '');
    expect(normalizedScrim).toContain('rgba(0,0,0,0.12)');
    expect(normalizedScrim).toContain('rgba(0,0,0,0.28)');
    expect(normalizedScrim).toContain('rgba(0,0,0,0.68)');
  });

  it('places audio spec badge centered between timestamps with no duplicate EQ/Timer text and renders 4 bottom icons', () => {
    const { container, rerender } = render(
      <MobileNowPlayingSheet open onClose={() => {}} palette={DEFAULT_SONORA_PALETTE} />
    );

    const seekBlock = container.querySelector('.sn-np-seek-block');
    expect(seekBlock).not.toBeNull();
    const centerSlot = seekBlock?.querySelector('.sn-exp-scrub__center');
    expect(centerSlot).not.toBeNull();
    const specBadge = centerSlot?.querySelector('[data-audio-spec-badge="true"]');
    expect(specBadge).not.toBeNull();
    expect(specBadge?.textContent).toContain('OPUS');
    expect(seekBlock?.textContent).not.toMatch(/\bEQ\b/);
    expect(seekBlock?.textContent).not.toMatch(/\bTimer\b/);
    expect(container.querySelector('.sn-np-telemetry-pills')).toBeNull();

    const toolbar = screen.getByRole('toolbar', { name: 'Player tools' });
    expect(toolbar.classList.contains('sn-np-action-capsule--four')).toBe(true);
    expect(screen.getByRole('button', { name: 'Open Lyrics' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Toggle 10-Band EQ & Sound Sheet' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sleep timer' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open Queue' })).toBeTruthy();
    expect(container.querySelector('[data-sleep-badge="true"]')).toBeNull();

    usePlayerStore.setState({
      sleepTimerMode: 'duration',
      sleepTimerEndAt: Date.now() + 15 * 60_000,
    });
    rerender(<MobileNowPlayingSheet open onClose={() => {}} palette={DEFAULT_SONORA_PALETTE} />);
    const sleepBadge = container.querySelector('[data-sleep-badge="true"]');
    expect(sleepBadge).not.toBeNull();
    expect(sleepBadge?.textContent).toMatch(/^\d+m$/);
  });

  it('renders Full-Screen Synced Lyrics with compact sticky header, edge fade mask, and bottom mini controls', () => {
    useLyricsStore.setState({
      trackId: SAMPLE_TRACK.id,
      syncedLines: [
        { timeMs: 0, text: 'First glowing line here' },
        { timeMs: 52_000, text: 'Second active line shining' },
        { timeMs: 60_000, text: 'Third upcoming line fades' },
      ],
      record: {
        trackId: SAMPLE_TRACK.id,
        source: 'lrclib',
        isSynced: true,
        isInstrumental: false,
        plainLyrics: 'First glowing line here\nSecond active line shining\nThird upcoming line fades',
        syncedLrc: '[00:00.00] First glowing line here\n[00:52.00] Second active line shining\n[01:00.00] Third upcoming line fades',
      },
      status: 'loaded',
    });

    const { container } = render(
      <MobileNowPlayingSheet open onClose={() => {}} palette={DEFAULT_SONORA_PALETTE} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open Lyrics' }));

    expect(container.querySelector('.sn-np-lyrics-mini-header')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Toggle translation' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Toggle pronunciation' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Toggle lyrics sync offset adjuster' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back to Artwork' })).toBeTruthy();

    const scroll = container.querySelector('.sn-np-lyrics-scroll') as HTMLElement | null;
    expect(scroll).not.toBeNull();
    expect(scroll?.style.maskImage || scroll?.style.webkitMaskImage).toContain('transparent');

    const footer = container.querySelector('.sn-np-lyrics-footer');
    expect(footer).not.toBeNull();
    expect(footer?.querySelector('[aria-label="Previous track"]')).not.toBeNull();
    expect(footer?.querySelector('[aria-label="Pause"]')).not.toBeNull();
    expect(footer?.querySelector('[aria-label="Next track"]')).not.toBeNull();
  });

  it('keeps src/styles/*.css free of banned tokens and preserves 48px touch targets in mobile.css', () => {
    const stylesDir = path.resolve(process.cwd(), 'src/styles');
    const files = fs.readdirSync(stylesDir).filter((f) => f.endsWith('.css'));
    for (const file of files) {
      const content = fs.readFileSync(path.join(stylesDir, file), 'utf8');
      expect(content, `${file} linear-gradient`).not.toContain('linear-gradient');
      expect(content, `${file} radial-gradient`).not.toContain('radial-gradient');
      expect(content, `${file} 999px`).not.toContain('999px');
      expect(content, `${file} 9999px`).not.toContain('9999px');
      expect(content.toLowerCase(), `${file} #1ed760`).not.toContain('#1ed760');
    }
    const mobileCss = fs.readFileSync(path.join(stylesDir, 'mobile.css'), 'utf8');
    expect(mobileCss).toContain('min-width: 48px');
    expect(mobileCss).toContain('min-height: 48px');
  });
});
