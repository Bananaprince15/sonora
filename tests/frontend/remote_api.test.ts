import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  extractTrackIdFromUrl,
  resolveRemoteApiStream,
  saveConfiguredServerUrl,
  searchRemoteApiTracks,
} from '@/services/remoteApi';

afterEach(() => {
  saveConfiguredServerUrl('');
  vi.unstubAllGlobals();
});

describe('Remote REST API AudioSourceRepository Client', () => {
  it('extracts track IDs after v= from relative and full URLs', () => {
    expect(extractTrackIdFromUrl('/watch?v=abc123')).toBe('abc123');
    expect(extractTrackIdFromUrl('https://example.com/watch?v=xyz789&list=1')).toBe('xyz789');
    expect(extractTrackIdFromUrl('/streams/track-42')).toBe('track-42');
  });

  it('returns no_server_url when no Server URL is configured', async () => {
    const res = await searchRemoteApiTracks('hello');
    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe('no_server_url');
  });

  it('queries /search?q=...&filter=music_songs and parses items[]', async () => {
    saveConfiguredServerUrl('https://my-api.example.com/');
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        items: [
          {
            url: '/watch?v=abc123',
            title: 'Starlight',
            uploaderName: 'Muse',
            duration: 240,
            thumbnail: 'https://img.example.com/cover.jpg',
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await searchRemoteApiTracks('starlight');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://my-api.example.com/search?q=starlight&filter=music_songs',
      expect.any(Object)
    );
    expect(res.ok).toBe(true);
    expect(res.tracks[0]).toMatchObject({
      id: 'abc123',
      title: 'Starlight',
      artist: 'Muse',
      durationMs: 240_000,
      artworkUrl: 'https://img.example.com/cover.jpg',
    });
  });

  it('queries /streams/{trackId} and picks highest bitrate non-empty url', async () => {
    saveConfiguredServerUrl('https://my-api.example.com');
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        audioStreams: [
          { url: '', mimeType: 'audio/mp4', bitrate: 512000, codec: 'mp4a.40.2' },
          { url: 'https://cdn.example.com/low.m4a', mimeType: 'audio/mp4', bitrate: 64000, codec: 'mp4a.40.2' },
          { url: 'https://cdn.example.com/high.webm', mimeType: 'audio/webm', bitrate: 160000, codec: 'opus' },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await resolveRemoteApiStream('abc123');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://my-api.example.com/streams/abc123',
      expect.any(Object)
    );
    expect(res.ok).toBe(true);
    expect(res.stream).toEqual({
      url: 'https://cdn.example.com/high.webm',
      mimeType: 'audio/webm',
      bitrateKbps: 160,
      codec: 'opus',
    });
  });
});
