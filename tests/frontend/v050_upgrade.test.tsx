import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LyricsView } from '@/components/media/LyricsView';
import {
  parseItunesSearchJson,
  scoreOfficialAudioCandidate,
  upgradeItunesArtworkTo600,
} from '@/services/itunesCatalog';
import {
  computeDriftAdjustedPositionMs,
  generateJamRoomCode,
  useJamSessionStore,
} from '@/services/jamSessionService';
import {
  matchAndResolveOfficialTrack,
  normalizeServerUrl,
  saveBackupServerUrls,
  saveConfiguredServerUrl,
} from '@/services/remoteApi';
import { MAX_PINNED_FAVORITES, useLibraryOrgStore } from '@/stores/libraryOrgStore';
import { aggregateListeningEvents } from '@/stores/listeningStatsStore';
import { useLyricsStore } from '@/stores/lyricsStore';
import { usePlayerStore } from '@/stores/playerStore';
import { transliterateLyricLine } from '@/utils/lyricsTransliterate';

afterEach(() => {
  cleanup();
  saveConfiguredServerUrl('');
  saveBackupServerUrls([]);
  usePlayerStore.getState().clearQueue();
  usePlayerStore.getState().setSleepTimerMinutes(null);
  useLyricsStore.getState().clear();
  useJamSessionStore.getState().leaveJam('Test');
  vi.unstubAllGlobals();
});

describe('SONORA v0.5.0 Upgrade Verification', () => {
  it('auto-prepends https:// and trims trailing slashes on Server URLs', () => {
    expect(normalizeServerUrl('piped.example.com/')).toBe('https://piped.example.com');
    expect(normalizeServerUrl('  http://localhost:8080///  ')).toBe('http://localhost:8080');
    expect(normalizeServerUrl('')).toBe('');
  });

  it('parses iTunes Search API results and upgrades artwork to 600x600bb', () => {
    expect(upgradeItunesArtworkTo600('https://is1-ssl.mzstatic.com/image/thumb/a/100x100bb.jpg')).toBe(
      'https://is1-ssl.mzstatic.com/image/thumb/a/600x600bb.jpg'
    );
    const parsed = parseItunesSearchJson({
      results: [
        {
          trackId: 1440857781,
          trackName: 'Blinding Lights',
          artistName: 'The Weeknd',
          collectionName: 'After Hours',
          trackTimeMillis: 200040,
          artworkUrl100: 'https://img.example.com/cover/100x100bb.jpg',
          releaseDate: '2019-11-29T08:00:00Z',
          primaryGenreName: 'Pop',
        },
      ],
    });
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      id: 'itunes:1440857781',
      title: 'Blinding Lights',
      artist: 'The Weeknd',
      album: 'After Hours',
      durationMs: 200040,
      artworkUrl: 'https://img.example.com/cover/600x600bb.jpg',
      releaseYear: 2019,
      genre: 'Pop',
    });
  });

  it('rejects remixes/slowed/reverb/sped up/nightcore/8d/cover/karaoke/instrumental/mashup/live unless in official title', () => {
    const banned = [
      'Blinding Lights (Remix)',
      'Blinding Lights slowed + reverb',
      'Blinding Lights sped up',
      'Blinding Lights nightcore',
      'Blinding Lights 8D Audio',
      'Blinding Lights cover',
      'Blinding Lights karaoke',
      'Blinding Lights instrumental',
      'Blinding Lights mashup',
      'Blinding Lights (Live)',
    ];
    for (const title of banned) {
      const score = scoreOfficialAudioCandidate({
        candidateTitle: title,
        candidateChannel: 'Random Channel',
        candidateDurationMs: 200_000,
        officialTitle: 'Blinding Lights',
        officialArtist: 'The Weeknd',
        officialDurationMs: 200_000,
      });
      expect(score).toBeNull();
    }

    // Allowed if modifier exists in official title
    expect(
      scoreOfficialAudioCandidate({
        candidateTitle: 'Midnight (Remix) Official Audio',
        candidateChannel: 'Artist - Topic',
        candidateDurationMs: 185_000,
        officialTitle: 'Midnight (Remix)',
        officialArtist: 'Artist',
        officialDurationMs: 185_000,
      })
    ).not.toBeNull();

    // Prioritizes - Topic & ±15s duration over random channel
    const topicScore = scoreOfficialAudioCandidate({
      candidateTitle: 'Blinding Lights',
      candidateChannel: 'The Weeknd - Topic',
      candidateDurationMs: 201_000,
      officialTitle: 'Blinding Lights',
      officialArtist: 'The Weeknd',
      officialDurationMs: 200_000,
    })!;
    const randomScore = scoreOfficialAudioCandidate({
      candidateTitle: 'Blinding Lights audio',
      candidateChannel: 'Music Uploads',
      candidateDurationMs: 260_000,
      officialTitle: 'Blinding Lights',
      officialArtist: 'The Weeknd',
      officialDurationMs: 200_000,
    })!;
    expect(topicScore).toBeGreaterThan(randomScore);
  });

  it('fails over from primary server to backup server on 403/404 and matches official - Topic audio', async () => {
    saveConfiguredServerUrl('primary.example.com');
    saveBackupServerUrls(['backup.example.com']);

    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.startsWith('https://primary.example.com')) {
        return { ok: false, status: 403, text: async () => 'Forbidden' };
      }
      if (url.includes('backup.example.com/search')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [
              { url: '/watch?v=remix1', title: 'Starboy (Slowed + Reverb)', uploaderName: 'DJ', duration: 230 },
              { url: '/watch?v=orig1', title: 'Starboy', uploaderName: 'The Weeknd - Topic', duration: 230 },
            ],
          }),
        };
      }
      if (url.includes('backup.example.com/streams/orig1')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            audioStreams: [
              { url: 'https://cdn.example.com/starboy.m4a', mimeType: 'audio/mp4', bitrate: 256000, codec: 'mp4a.40.2' },
            ],
          }),
        };
      }
      return { ok: false, status: 404 };
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await matchAndResolveOfficialTrack({
      id: 'itunes:1',
      title: 'Starboy',
      artist: 'The Weeknd',
      album: 'Starboy',
      durationMs: 230_000,
      artworkUrl: null,
      releaseYear: 2016,
      genre: 'Pop',
      previewUrl: null,
    });

    expect(res.ok).toBe(true);
    expect(res.matchedTrackId).toBe('orig1');
    expect(res.serverUrl).toBe('https://backup.example.com');
    expect(res.stream?.url).toBe('https://cdn.example.com/starboy.m4a');
  });

  it('transliterates foreign-language lyrics and toggles display in LyricsView', () => {
    expect(transliterateLyricLine('안녕')).toBe('annyeong');
    expect(transliterateLyricLine('こんにちは')).toBe('konnichiha');
    expect(transliterateLyricLine('Привет')).toBe('Privet');
    expect(transliterateLyricLine('Hello world')).toBeNull();

    usePlayerStore.getState().setQueue(
      [
        {
          id: 't-ko',
          providerId: 'local',
          title: 'Spring Day',
          artistName: 'Artist',
          albumTitle: 'Album',
          discNumber: 1,
          durationMs: 200_000,
          sourceUri: 'https://example.com/a.mp3',
          liked: false,
          playCount: 0,
          dateAdded: '2026-01-01T00:00:00Z',
        },
      ],
      0,
      false
    );
    useLyricsStore.setState({
      trackId: 't-ko',
      status: 'loaded',
      record: {
        trackId: 't-ko',
        source: 'lrclib · offline',
        isSynced: true,
        isInstrumental: false,
        plainLyrics: null,
        syncedLrc: '[00:05.00]안녕',
        language: null,
      },
      syncedLines: [{ timeMs: 5000, text: '안녕' }],
    });

    render(<LyricsView />);
    const toggleBtn = screen.getByRole('button', { name: /Toggle transliteration and translation/i });
    fireEvent.click(toggleBtn);
    expect(screen.getByText('annyeong')).toBeInTheDocument();
  });

  it('supports End-of-Track sleep timer and 0.5x-2.0x playback speed clamping', () => {
    usePlayerStore.getState().setSleepTimerEndOfTrack(true);
    expect(usePlayerStore.getState().sleepTimerMode).toBe('end_of_track');
    usePlayerStore.getState().setPlaybackSpeed(0.25);
    expect(usePlayerStore.getState().playbackSpeed).toBe(0.5);
    usePlayerStore.getState().setPlaybackSpeed(3.0);
    expect(usePlayerStore.getState().playbackSpeed).toBe(2.0);
  });

  it('enforces max 6 pinned favorites and manages playlist folders', () => {
    const org = useLibraryOrgStore.getState();
    // Clean any pre-existing pins
    for (const p of [...org.pinned]) org.togglePin(p);

    for (let i = 1; i <= MAX_PINNED_FAVORITES; i++) {
      const res = org.togglePin({ id: `pl-${i}`, kind: 'playlist', title: `Mix ${i}`, subtitle: '10 songs' });
      expect(res.ok).toBe(true);
    }
    const overflow = org.togglePin({ id: 'pl-7', kind: 'playlist', title: 'Mix 7', subtitle: '10 songs' });
    expect(overflow.ok).toBe(false);

    const folder = org.createFolder('Workout');
    expect(folder).not.toBeNull();
    org.movePlaylistToFolder('pl-1', folder!.id);
    expect(useLibraryOrgStore.getState().folders.find((f) => f.id === folder!.id)?.playlistIds).toContain('pl-1');
    org.deleteFolder(folder!.id);
  });

  it('aggregates listening stats accurately and computes Jam timestamp drift', () => {
    const summary = aggregateListeningEvents([
      { trackId: 'a', title: 'Track A', artistName: 'Artist 1', albumTitle: 'Al', durationListenedMs: 180_000, playedAtMs: 100 },
      { trackId: 'a', title: 'Track A', artistName: 'Artist 1', albumTitle: 'Al', durationListenedMs: 120_000, playedAtMs: 200 },
      { trackId: 'b', title: 'Track B', artistName: 'Artist 2', albumTitle: 'Al2', durationListenedMs: 240_000, playedAtMs: 300 },
    ]);
    expect(summary.totalPlays).toBe(3);
    expect(summary.totalListenedMs).toBe(540_000);
    expect(summary.topTracks[0]?.trackId).toBe('a');
    expect(summary.topArtists[0]?.artistName).toBe('Artist 1');

    const code = generateJamRoomCode();
    expect(code).toMatch(/^[A-Z0-9]{6}$/);
    expect(
      computeDriftAdjustedPositionMs(
        {
          type: 'sync',
          roomCode: code,
          senderId: 'host',
          hostName: 'Host',
          track: null,
          isPlaying: true,
          positionMs: 10_000,
          updatedAtMs: 100_000,
        },
        104_500
      )
    ).toBe(14_500);
  });
});
