import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  extractTrackIdFromUrl,
  resolveRemoteApiStream,
  saveConfiguredServerUrl,
  searchRemoteApiTracks,
  testRemoteServerConnection,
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
      status: 200,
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
      status: 200,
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
    expect(res.fallbackStreams).toEqual([
      {
        url: 'https://cdn.example.com/low.m4a',
        mimeType: 'audio/mp4',
        bitrateKbps: 64,
        codec: 'mp4a.40.2',
      },
    ]);
  });

  it('falls back to Invidious /api/v1/search?q=...&type=video when Piped /search returns 404', async () => {
    saveConfiguredServerUrl('https://invidious.example.com/');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        statusText: 'Not Found',
        text: async () => 'Not Found',
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [
          {
            type: 'video',
            videoId: 'inv999',
            title: 'Midnight City',
            author: 'M83',
            lengthSeconds: 243,
            videoThumbnails: [{ url: 'https://invidious.example.com/thumb.jpg' }],
          },
        ],
      });
    vi.stubGlobal('fetch', fetchMock);

    const res = await searchRemoteApiTracks('midnight city');
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'https://invidious.example.com/search?q=midnight%20city&filter=music_songs',
      expect.any(Object)
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'https://invidious.example.com/api/v1/search?q=midnight%20city&type=video',
      expect.any(Object)
    );
    expect(res.ok).toBe(true);
    expect(res.tracks[0]).toMatchObject({
      id: 'inv999',
      title: 'Midnight City',
      artist: 'M83',
      durationMs: 243_000,
      artworkUrl: 'https://invidious.example.com/thumb.jpg',
    });
  });

  it('falls back to Invidious /api/v1/videos/{trackId} and picks highest-bitrate audio-only adaptiveFormat', async () => {
    saveConfiguredServerUrl('https://invidious.example.com');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        statusText: 'Not Found',
        text: async () => 'Not Found',
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          adaptiveFormats: [
            { url: 'https://cdn.example.com/video.mp4', type: 'video/mp4; codecs="avc1.64001F"', bitrate: '2000000' },
            { url: 'https://cdn.example.com/audio-low.m4a', type: 'audio/mp4; codecs="mp4a.40.2"', bitrate: '128000' },
            { url: 'https://cdn.example.com/audio-high.webm', type: 'audio/webm; codecs="opus"', bitrate: '165000' },
          ],
        }),
      });
    vi.stubGlobal('fetch', fetchMock);

    const res = await resolveRemoteApiStream('inv999');
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'https://invidious.example.com/streams/inv999',
      expect.any(Object)
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'https://invidious.example.com/api/v1/videos/inv999',
      expect.any(Object)
    );
    expect(res.ok).toBe(true);
    expect(res.stream).toEqual({
      url: 'https://cdn.example.com/audio-high.webm',
      mimeType: 'audio/webm',
      bitrateKbps: 165,
      codec: 'opus',
    });
    expect(res.fallbackStreams).toEqual([
      {
        url: 'https://cdn.example.com/audio-low.m4a',
        mimeType: 'audio/mp4',
        bitrateKbps: 128,
        codec: 'mp4a.40.2',
      },
    ]);
  });

  it('reports exact HTTP status error when both Piped and Invidious search fail', async () => {
    saveConfiguredServerUrl('https://broken.example.com');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 404, statusText: 'Not Found', text: async () => 'Not Found' })
      .mockResolvedValueOnce({ ok: false, status: 503, statusText: 'Service Unavailable', text: async () => 'Service Unavailable' });
    vi.stubGlobal('fetch', fetchMock);

    const res = await searchRemoteApiTracks('test');
    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe('http_error');
    expect(res.error).toContain('503');
  });

  it('testRemoteServerConnection returns Connected on 200 and error message on failure', async () => {
    saveConfiguredServerUrl('https://my-api.example.com');
    const okFetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal('fetch', okFetch);

    const okRes = await testRemoteServerConnection();
    expect(okRes).toMatchObject({
      ok: true,
      message: 'Connected',
      checks: [{ url: 'https://my-api.example.com', ok: true, message: 'Connected' }],
    });

    const failFetch = vi.fn().mockResolvedValue({ ok: false, status: 500, statusText: 'Internal Server Error' });
    vi.stubGlobal('fetch', failFetch);

    const failRes = await testRemoteServerConnection();
    expect(failRes.ok).toBe(false);
    expect(failRes.message).toContain('500');
  });
});
