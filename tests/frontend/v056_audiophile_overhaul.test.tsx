import fs from 'node:fs';
import path from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MobileNowPlayingSheet } from '@/components/mobile/MobileNowPlayingSheet';
import { RanksPage } from '@/pages/RanksPage';
import { GeneralSettingsPage } from '@/pages/SettingsPages';
import { prioritizeCompatibleJsStreams } from '@/services/remoteApi';
import { useListeningStatsStore } from '@/stores/listeningStatsStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import { DEFAULT_SONORA_PALETTE } from '@/utils/colorExtract';

describe('SONORA v0.5.6 Audiophile Overhaul', () => {
  beforeEach(() => {
    localStorage.clear();
    usePlayerStore.setState({
      eqEnabled: false,
      eqPresetName: 'Flat',
      eqBandsDb: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      bassBoostDb: 0,
      limiterActive: false,
      skipSilenceEnabled: false,
      usbBitPerfectActive: false,
      isLossless: false,
      isHiRes: false,
      audioQualityLabel: null,
      playbackError: null,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('ranks Opus 48 kHz ahead of 128 kbps AAC by default and respects AAC preference override', () => {
    const streams = [
      { url: 'https://example.com/aac-128.m4a', mimeType: 'audio/mp4', codec: 'mp4a.40.2', bitrateKbps: 128 },
      { url: 'https://example.com/opus-148.webm', mimeType: 'audio/webm', codec: 'opus', bitrateKbps: 148 },
      { url: 'https://example.com/opus-256.webm', mimeType: 'audio/webm', codec: 'opus', bitrateKbps: 256 },
    ];

    const opusFirst = prioritizeCompatibleJsStreams(streams, 'opus');
    expect(opusFirst[0]?.url).toContain('opus-256');
    expect(opusFirst[1]?.url).toContain('opus-148');
    expect(opusFirst[2]?.url).toContain('aac-128');

    const aacFirst = prioritizeCompatibleJsStreams(streams, 'aac');
    expect(aacFirst[0]?.url).toContain('aac-128');
  });

  it('renders HI-RES badge, 10-band EQ modal (32 Hz - 16 kHz), Bass Punch preset, and Limiter Active badge', () => {
    usePlayerStore.setState({
      currentTrack: {
        id: 'local:flac-1',
        providerId: 'local',
        title: 'Studio Master',
        artistName: 'Test Artist',
        albumTitle: 'Hi-Res Sessions',
        discNumber: 1,
        durationMs: 240_000,
        codec: 'FLAC',
        sampleRate: 96_000,
        bitrateKbps: 2800,
        artworkPath: null,
        sourceUri: 'content://media/external/audio/1',
        liked: false,
        playCount: 1,
        dateAdded: new Date().toISOString(),
      },
      status: 'playing',
      audioQualityLabel: 'FLAC · 2800 kbps · 96.0 kHz · 24-bit',
      isLossless: true,
      isHiRes: true,
    });

    render(<MobileNowPlayingSheet open={true} palette={DEFAULT_SONORA_PALETTE} onClose={() => {}} />);
    expect(screen.getByText('FLAC · 2800 kbps · 96.0 kHz · 24-bit')).toBeInTheDocument();
    expect(screen.getByText('HI-RES')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Toggle 10-Band EQ & Sound Sheet' }));
    expect(screen.getByRole('dialog', { name: '10-Band Equalizer and Sound Controls' })).toBeInTheDocument();

    const expectedBands = [
      '32 Hz band',
      '64 Hz band',
      '125 Hz band',
      '250 Hz band',
      '500 Hz band',
      '1 kHz band',
      '2 kHz band',
      '4 kHz band',
      '8 kHz band',
      '16 kHz band',
    ];
    for (const label of expectedBands) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole('button', { name: 'Bass Punch' }));
    expect(usePlayerStore.getState().eqPresetName).toBe('Bass Punch');
    expect(usePlayerStore.getState().eqBandsDb.length).toBe(10);
    expect(screen.getByText('Limiter Active')).toBeInTheDocument();
  });

  it('renders Settings audiophile controls, cache limit, backup buttons, and Playback Inspector', () => {
    render(<GeneralSettingsPage />);

    expect(screen.getByText('Audio Codec Preference')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Opus 48 kHz' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'AAC' })).toBeInTheDocument();
    expect(screen.getByText('Trim Dead Silence')).toBeInTheDocument();
    expect(screen.getByText('Audio Cache Limit')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '500 MB' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '1 GB' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '2 GB' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '4 GB' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export JSON' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import JSON' })).toBeInTheDocument();
    expect(screen.getByText('Clear Audio Cache')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear' })).toBeInTheDocument();

    fireEvent.click(screen.getByText('Advanced'));
    fireEvent.click(screen.getByText('Diagnostics & Playback Inspector'));
    expect(screen.getByText('Engine: Native-OnDevice-v2')).toBeInTheDocument();
    expect(screen.getByText('No playback events recorded yet.')).toBeInTheDocument();
  });

  it('switches Ranks timeframe window and renders streak + proportional play-share bars', () => {
    vi.spyOn(useListeningStatsStore.getState(), 'hydrate').mockImplementation(() => {});
    const setWindowSpy = vi.spyOn(useListeningStatsStore.getState(), 'setWindowDays').mockImplementation(() => {});
    useListeningStatsStore.setState({
      windowDays: 0,
      totalPlays: 12,
      totalListenedMs: 36 * 60_000,
      streakDays: 4,
      topTracks: [
        {
          trackId: 't-1',
          title: 'Top Song',
          artistName: 'Artist A',
          albumTitle: 'Album A',
          playCount: 8,
          totalListenedMs: 24 * 60_000,
        },
        {
          trackId: 't-2',
          title: 'Second Song',
          artistName: 'Artist B',
          albumTitle: 'Album B',
          playCount: 4,
          totalListenedMs: 12 * 60_000,
        },
      ],
      topArtists: [
        {
          artistName: 'Artist A',
          playCount: 8,
          totalListenedMs: 24 * 60_000,
        },
      ],
      recentEvents: [],
      jumpBackIn: [],
    });

    useNavigationStore.setState({
      current: { route: 'ranks' },
    });

    render(<RanksPage />);
    expect(screen.getByText('Listening Streak')).toBeInTheDocument();
    const bars = document.querySelectorAll('[data-play-share-bar="true"]');
    expect(bars.length).toBe(2);

    fireEvent.click(screen.getByRole('tab', { name: '7 Days' }));
    expect(setWindowSpy).toHaveBeenCalledWith(7);

    fireEvent.click(screen.getByRole('tab', { name: '30 Days' }));
    expect(setWindowSpy).toHaveBeenCalledWith(30);
  });

  it('preserves strict CSS guardrails across src/styles/*.css', () => {
    const stylesDir = path.resolve(process.cwd(), 'src/styles');
    const files = fs.readdirSync(stylesDir).filter((f) => f.endsWith('.css'));
    const forbidden = [/999px/i, /9999px/i, /linear-gradient/i, /#1ed760/i];

    for (const file of files) {
      const content = fs.readFileSync(path.join(stylesDir, file), 'utf8');
      for (const re of forbidden) {
        expect(re.test(content), `${file} matched forbidden pattern ${re}`).toBe(false);
      }
    }
  });
});
