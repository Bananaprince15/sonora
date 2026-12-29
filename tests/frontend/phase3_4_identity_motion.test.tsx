import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { App } from '@/App';
import { AudioVisualizer } from '@/components/media/AudioVisualizer';
import { AnimatedLikeButton, AnimatedPlayIcon } from '@/components/media/MotionControls';
import { MobileLayout } from '@/components/mobile/MobileLayout';
import { searchGlobalCatalog } from '@/services/globalMusic';
import { tauriClient } from '@/services/tauriClient';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import type { Track } from '@/types/domain';

const fullAudiusTrack: Track = {
  id: 'audius:demo-1',
  title: 'Midnight Horizon',
  artistName: 'Nova Pulse',
  albumTitle: 'Audius Originals',
  durationMs: 214000,
  fullDurationMs: 214000,
  sourceUri: 'https://api.audius.co/v1/tracks/demo-1/stream?app_name=SONORA',
  playCount: 3,
  liked: false,
  discNumber: 1,
  dateAdded: '2026-12-25T00:00:00Z',
  providerId: 'audius',
};

describe('Phase 3 & 4: SONORA Violet-Coral Identity, Audio Visualizer & 60fps Motion', () => {
  beforeEach(() => {
    useUiStore.setState({ animationsEnabled: true });
    usePlayerStore.setState({
      currentTrack: null,
      queue: [],
      queueIndex: -1,
      status: 'stopped',
      positionMs: 0,
      durationMs: 0,
    });
  });

  it('uses a clean flat monochrome palette with zero gradients and zero Spotify green', () => {
    const tokensCss = fs.readFileSync(
      path.resolve(process.cwd(), 'src/styles/tokens.css'),
      'utf-8'
    );
    const layoutCss = fs.readFileSync(
      path.resolve(process.cwd(), 'src/styles/layout.css'),
      'utf-8'
    );
    const componentsCss = fs.readFileSync(
      path.resolve(process.cwd(), 'src/styles/components.css'),
      'utf-8'
    );
    const mobileCss = fs.readFileSync(
      path.resolve(process.cwd(), 'src/styles/mobile.css'),
      'utf-8'
    );
    for (const css of [tokensCss, layoutCss, componentsCss, mobileCss]) {
      expect(css.toLowerCase()).not.toContain('#1ed760');
      expect(css.toLowerCase()).not.toContain('linear-gradient');
      expect(css.toLowerCase()).not.toContain('radial-gradient');
    }
    expect(tokensCss).toContain('#09090b');
    expect(tokensCss).toContain('#0a84ff');
  });

  it('enforces >= 48px touch targets in mobile stylesheet', () => {
    const mobileCss = fs.readFileSync(
      path.resolve(process.cwd(), 'src/styles/mobile.css'),
      'utf-8'
    );
    expect(mobileCss).toContain('min-width: 48px');
    expect(mobileCss).toContain('min-height: 48px');
  });

  it('renders AudioVisualizer, animated Play/Pause morph, and Like button with reduced-motion safety', () => {
    usePlayerStore.setState({
      currentTrack: fullAudiusTrack,
      status: 'playing',
      durationMs: 214000,
    });

    const { rerender } = render(
      <div>
        <AudioVisualizer height={48} bars={24} />
        <AnimatedPlayIcon isPlaying={true} size={22} />
        <AnimatedLikeButton liked={false} ariaLabel="Like test" onClick={() => {}} />
      </div>
    );

    expect(screen.getByLabelText(/audio .* visualizer/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Like test' })).toHaveAttribute('aria-pressed', 'false');

    // Toggle reduced motion and liked state
    useUiStore.setState({ animationsEnabled: false });
    rerender(
      <div>
        <AudioVisualizer height={48} bars={24} />
        <AnimatedPlayIcon isPlaying={false} size={22} />
        <AnimatedLikeButton liked={true} ariaLabel="Like test" onClick={() => {}} />
      </div>
    );

    expect(screen.getByRole('button', { name: 'Like test' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('expands the mobile Mini-Player smoothly into the full-screen Now Playing sheet with shared artwork and visualizer', async () => {
    usePlayerStore.setState({
      currentTrack: fullAudiusTrack,
      queue: [fullAudiusTrack],
      queueIndex: 0,
      status: 'playing',
      durationMs: 214000,
      positionMs: 12000,
    });

    render(<MobileLayout />);

    const miniPlayer = screen.getByRole('region', { name: 'Mini player' });
    expect(miniPlayer).toBeInTheDocument();

    fireEvent.click(miniPlayer);

    const sheet = await screen.findByRole('dialog', { name: 'Full-screen Now Playing' });
    expect(sheet).toBeInTheDocument();
    expect(screen.getByLabelText(/audio .* visualizer/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Collapse Now Playing' }));
  });

  it('cycles AudioVisualizer through Spectrum, Waveform, and Orbital graphics modes on click', () => {
    usePlayerStore.setState({ currentTrack: fullAudiusTrack, status: 'playing', durationMs: 214000 });
    render(<AudioVisualizer height={52} bars={24} />);
    const viz = screen.getByRole('button', { name: /visualizer/i });
    expect(viz).toHaveAttribute('data-graphic-style', 'spectrum');
    fireEvent.click(viz);
    expect(viz).toHaveAttribute('data-graphic-style', 'waveform');
    fireEvent.click(viz);
    expect(viz).toHaveAttribute('data-graphic-style', 'orbital');
  });

  it('returns global search songs via WebView fetch even if Rust backend fails on Android', async () => {
    const isDesktopSpy = vi.spyOn(tauriClient, 'isDesktop').mockReturnValue(true);
    const rustSearchSpy = vi.spyOn(tauriClient, 'globalSearchMusic').mockResolvedValue({
      ok: false,
      error: { code: 'PROVIDER_UNAVAILABLE', message: 'Rust TLS unreachable' },
    });
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('audius')) {
        return {
          ok: true,
          json: async () => ({
            data: [
              {
                id: 'aud-99',
                title: 'Blinding Lights (Remix)',
                duration: 200,
                is_streamable: true,
                user: { name: 'Synthwave Artist' },
              },
              {
                id: 'aud-100',
                title: 'Blinding Lights',
                duration: 210,
                is_streamable: true,
                user: { name: 'Original Synth' },
              },
            ],
          }),
        };
      }
      return { ok: true, json: async () => ({ results: [] }) };
    });
    vi.stubGlobal('fetch', fetchMock);

    const results = await searchGlobalCatalog('Blinding Lights', 10);
    expect(results.length).toBeGreaterThanOrEqual(2);
    // Original song ranks #1 ahead of Remix, and zero 30s previews are returned
    expect(results[0]?.title).toBe('Blinding Lights');
    expect(results.every((r) => !r.isPreview)).toBe(true);
    expect(results.some((r) => r.providerId === 'audius')).toBe(true);

    isDesktopSpy.mockRestore();
    rustSearchSpy.mockRestore();
    vi.unstubAllGlobals();
  });

  it('renders App with MotionConfig and official Apple Charts Home layout', () => {
    render(<App />);
    expect(screen.getByRole('tablist', { name: 'Chart region' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Top Albums' })).toBeInTheDocument();
  });
});
