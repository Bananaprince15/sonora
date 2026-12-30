import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { scoreOfficialAudioCandidate } from '@/services/itunesCatalog';
import { androidBridge } from '@/services/androidBridge';
import { matchAndResolveOfficialTrack } from '@/services/remoteApi';
import { MobileNowPlayingSheet } from '@/components/mobile/MobileNowPlayingSheet';
import { usePlayerStore } from '@/stores/playerStore';
import { DEFAULT_SONORA_PALETTE } from '@/utils/colorExtract';

describe('SONORA v0.5.6 On-Device NewPipeExtractor & Diagnostics', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('matches Sinhala/non-Latin title via primary artist + ±40s duration while rejecting Shorts and junk tags', () => {
    const validSinhala = scoreOfficialAudioCandidate({
      candidateTitle: 'ඇයි කලේ - Yugantha Perera (Official Audio)',
      candidateChannel: 'Yugantha Perera',
      candidateDurationMs: 215_000,
      officialTitle: 'Ai Kale',
      officialArtist: 'Yugantha Perera',
      officialDurationMs: 210_000,
    });
    expect(validSinhala).not.toBeNull();
    expect(validSinhala as number).toBeGreaterThan(0);

    const shortClip = scoreOfficialAudioCandidate({
      candidateTitle: 'Ai Kale - Yugantha Perera #shorts',
      candidateChannel: 'Yugantha Perera',
      candidateDurationMs: 32_000,
      officialTitle: 'Ai Kale',
      officialArtist: 'Yugantha Perera',
      officialDurationMs: 210_000,
    });
    expect(shortClip).toBeNull();

    const karaoke = scoreOfficialAudioCandidate({
      candidateTitle: 'Ai Kale Karaoke - Yugantha Perera',
      candidateChannel: 'Karaoke SL',
      candidateDurationMs: 210_000,
      officialTitle: 'Ai Kale',
      officialArtist: 'Yugantha Perera',
      officialDurationMs: 210_000,
    });
    expect(karaoke).toBeNull();
  });

  it('dispatches matchAndResolveOfficialTrack to native Android bridge even with no remote server URL configured', async () => {
    vi.spyOn(androidBridge, 'isAndroid').mockReturnValue(true);
    const matchSpy = vi
      .spyOn(androidBridge, 'matchAndResolveOfficialTrack')
      .mockImplementation((requestId: string) => {
        window.setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent('sonora:android-official-match', {
              detail: {
                requestId,
                ok: true,
                stream: {
                  url: 'https://rr1.googlevideo.com/videoplayback?id=abc',
                  mimeType: 'audio/mp4',
                  bitrateKbps: 128,
                  sampleRateHz: 44100,
                  codec: 'mp4a.40.2',
                },
                matchedTitle: 'ඇයි කලේ',
                matchedChannel: 'Yugantha Perera - Topic',
                matchedTrackId: 'z5y8Clp_TdE',
                serverUrl: 'on-device:newpipe',
              },
            }),
          );
        }, 0);
        return true;
      });

    const result = await matchAndResolveOfficialTrack({
      id: 'itunes-ai-kale',
      title: 'Ai Kale',
      artist: 'Yugantha Perera',
      album: 'Ai Kale - Single',
      durationMs: 210_000,
      artworkUrl: null,
      releaseYear: 2026,
      genre: 'Pop',
      previewUrl: null,
    });

    expect(matchSpy).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(true);
    expect(result.stream?.url).toContain('googlevideo.com');
  });

  it('expands the Now Playing diagnostic error banner on tap to show full error text', () => {
    const longErr =
      'On-device: ExtractionException: Sign in to confirm you are not a bot | Remote: no server configured';
    usePlayerStore.setState({
      currentTrack: {
        id: 'itunes-test-1',
        title: 'Ai Kale',
        artist_name: 'Yugantha Perera',
        album_title: 'Single',
        artist_id: 'artist-1',
        album_id: 'album-1',
        duration_ms: 210_000,
        track_number: 1,
        disc_number: 1,
        play_count: 0,
        is_liked: false,
        is_local: false,
        file_path: '',
        source_url: '',
        cover_url: '',
        genre: 'Pop',
        release_year: 2026,
        format: 'aac',
        bitrate_kbps: 128,
        sample_rate_hz: 44100,
        has_lyrics: false,
        added_at: Date.now(),
      },
      status: 'error',
      playbackError: longErr,
    } as never);

    render(
      <MobileNowPlayingSheet
        open={true}
        palette={DEFAULT_SONORA_PALETTE}
        onClose={() => {}}
      />
    );
    const bannerBtn = screen.getByRole('button', {
      expanded: false,
      name: new RegExp(longErr.slice(0, 20)),
    });
    expect(bannerBtn).toBeTruthy();
    fireEvent.click(bannerBtn);
    expect(bannerBtn.getAttribute('aria-expanded')).toBe('true');
    expect(bannerBtn.textContent).toContain('Sign in to confirm');
  });
});
