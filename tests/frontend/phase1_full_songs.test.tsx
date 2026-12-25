import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { YouTubeStage } from '@/components/media/YouTubeStage';
import { onlineTrackToDomain } from '@/services/globalMusic';
import { parseYouTubeVideoId } from '@/services/youtubePlayer';
import { describeTrackSource, isYouTubeTrack, usePlayerStore } from '@/stores/playerStore';

afterEach(() => {
  cleanup();
  usePlayerStore.getState().clearQueue();
});

describe('Phase 1: Legal Full-Song Playback, Visible YouTube IFrame & Honest Preview Labeling', () => {
  it('parses official YouTube video IDs from watch URLs, short links, embeds, and bare IDs', () => {
    expect(parseYouTubeVideoId('https://www.youtube.com/watch?v=5NV6Rdv1a3I')).toBe('5NV6Rdv1a3I');
    expect(parseYouTubeVideoId('https://youtu.be/5NV6Rdv1a3I?t=15')).toBe('5NV6Rdv1a3I');
    expect(parseYouTubeVideoId('https://www.youtube.com/embed/h5EofwRzit0')).toBe('h5EofwRzit0');
    expect(parseYouTubeVideoId('5NV6Rdv1a3I')).toBe('5NV6Rdv1a3I');
    expect(parseYouTubeVideoId('not-a-valid-url')).toBeNull();
  });

  it('distinguishes YouTube Full, Audius Full, Jamendo Full, and 30s Preview Only tracks accurately', () => {
    const ytTrack = onlineTrackToDomain({
      id: 'catalog:617154366',
      providerId: 'youtube',
      providerName: 'YouTube Official',
      title: 'Get Lucky',
      artistName: 'Daft Punk',
      albumTitle: 'Random Access Memories',
      durationMs: 369_629,
      fullDurationMs: 369_629,
      streamUrl: 'youtube://5NV6Rdv1a3I',
      previewUrl: 'https://audio-ssl.itunes.apple.com/preview.m4a',
      youtubeVideoId: '5NV6Rdv1a3I',
      youtubeCandidates: ['5NV6Rdv1a3I', 'h5EofwRzit0'],
      isPreview: false,
      downloadable: false,
    });

    expect(isYouTubeTrack(ytTrack)).toBe(true);
    const ytDesc = describeTrackSource(ytTrack);
    expect(ytDesc.label).toBe('YouTube Full');
    expect(ytDesc.isPreview).toBe(false);
    expect(ytDesc.supportsBackground).toBe(false);

    const audiusTrack = onlineTrackToDomain({
      id: 'audius:ZOWv4G4',
      providerId: 'audius',
      providerName: 'Audius',
      title: 'Trap Jumpin',
      artistName: 'RXPHY',
      albumTitle: 'Audius · Hip-Hop/Rap',
      durationMs: 164_000,
      fullDurationMs: 164_000,
      streamUrl: 'https://api.audius.co/v1/tracks/ZOWv4G4/stream?app_name=SONORA',
      isPreview: false,
      downloadable: true,
    });
    expect(describeTrackSource(audiusTrack)).toMatchObject({
      label: 'Audius Full',
      isPreview: false,
      supportsBackground: true,
    });

    const previewOnlyTrack = onlineTrackToDomain({
      id: 'catalog:999',
      providerId: 'itunes_preview',
      providerName: '30s Preview Only',
      title: 'Rare Bonus Track',
      artistName: 'Studio Archive',
      albumTitle: 'Vault',
      durationMs: 30_000,
      fullDurationMs: 245_000,
      streamUrl: 'https://audio-ssl.itunes.apple.com/rare.m4a',
      previewUrl: 'https://audio-ssl.itunes.apple.com/rare.m4a',
      isPreview: true,
      downloadable: false,
    });
    expect(previewOnlyTrack.fullDurationMs).toBe(245_000);
    expect(describeTrackSource(previewOnlyTrack)).toMatchObject({
      label: '30s Preview Only',
      isPreview: true,
    });
  });

  it('keeps the YouTubeStage visible when a YouTube track plays and falls back cleanly to 30s Preview Only on embed restriction', () => {
    const ytTrack = onlineTrackToDomain({
      id: 'catalog:617154366',
      providerId: 'youtube',
      providerName: 'YouTube Official',
      title: 'Get Lucky',
      artistName: 'Daft Punk',
      albumTitle: 'Random Access Memories',
      durationMs: 369_629,
      fullDurationMs: 369_629,
      streamUrl: 'youtube://5NV6Rdv1a3I',
      previewUrl: 'https://audio-ssl.itunes.apple.com/preview.m4a',
      youtubeVideoId: '5NV6Rdv1a3I',
      youtubeCandidates: ['5NV6Rdv1a3I'],
      isPreview: false,
      downloadable: false,
    });

    usePlayerStore.getState().setTrack(ytTrack, true);
    render(<YouTubeStage />);

    const stage = screen.getByLabelText(/Official YouTube Video Player/i);
    expect(stage.className).toContain('sn-yt-stage--visible');
    expect(screen.getByText(/Visible per YouTube terms/i)).toBeInTheDocument();

    let fellBack = false;
    act(() => {
      fellBack = usePlayerStore.getState().fallbackCurrentTrackToPreview();
    });
    expect(fellBack).toBe(true);
    const cur = usePlayerStore.getState().currentTrack;
    expect(cur?.isPreview).toBe(true);
    expect(cur?.durationMs).toBe(30_000);
    expect(cur?.fullDurationMs).toBe(369_629);
    expect(describeTrackSource(cur).label).toBe('30s Preview Only');
  });
});
