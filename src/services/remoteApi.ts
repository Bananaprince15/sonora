import { androidBridge } from '@/services/androidBridge';
import type { Track } from '@/types/domain';

const SERVER_URL_STORAGE_KEY = 'sonora.remote_api_server_url.v1';

export interface RemoteApiTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  artworkUrl: string | null;
}

export interface RemoteResolvedStream {
  url: string;
  mimeType: string | null;
  bitrateKbps: number | null;
  codec: string | null;
}

export interface RemoteSearchResult {
  ok: boolean;
  tracks: RemoteApiTrack[];
  errorCode?: 'no_server_url' | 'timeout' | 'http_error' | 'network_error' | 'parse_error';
  error?: string;
}

export interface RemoteStreamResult {
  ok: boolean;
  stream?: RemoteResolvedStream;
  errorCode?: 'no_server_url' | 'stream_error';
  error?: string;
}

export interface RemoteTestResult {
  ok: boolean;
  message: string;
}

export function normalizeServerUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export function getConfiguredServerUrl(): string {
  if (androidBridge.isAndroid()) {
    const nativeUrl = normalizeServerUrl(androidBridge.getRemoteServerUrl());
    if (nativeUrl) return nativeUrl;
  }
  if (typeof window === 'undefined') return '';
  try {
    return normalizeServerUrl(window.localStorage.getItem(SERVER_URL_STORAGE_KEY) ?? '');
  } catch {
    return '';
  }
}

export function saveConfiguredServerUrl(rawUrl: string): string {
  const normalized = normalizeServerUrl(rawUrl);
  if (typeof window !== 'undefined') {
    try {
      if (normalized) {
        window.localStorage.setItem(SERVER_URL_STORAGE_KEY, normalized);
      } else {
        window.localStorage.removeItem(SERVER_URL_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }
  if (androidBridge.isAndroid()) {
    androidBridge.setRemoteServerUrl(normalized);
  }
  return normalized;
}

export function extractTrackIdFromUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  const vIdx = trimmed.indexOf('v=');
  if (vIdx >= 0) {
    return trimmed.slice(vIdx + 2).split('&')[0]?.split('#')[0]?.trim() ?? '';
  }
  if (trimmed.includes('/streams/')) {
    return trimmed.split('/streams/')[1]?.split('?')[0]?.split('/')[0]?.trim() ?? '';
  }
  return trimmed.split('/').pop()?.split('?')[0]?.trim() ?? '';
}

let reqSeq = 0;
function nextRequestId(prefix: string): string {
  return `${prefix}-${Date.now()}-${++reqSeq}`;
}

function parsePipedSearchPayload(json: unknown): RemoteApiTrack[] | null {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null;
  const items = (json as { items?: unknown }).items;
  if (!Array.isArray(items)) return null;
  const tracks: RemoteApiTrack[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const id = extractTrackIdFromUrl(String(item.url ?? ''));
    if (!id) continue;
    const durationSec = Number(item.duration ?? 0);
    tracks.push({
      id,
      title: String(item.title ?? 'Untitled').trim() || 'Untitled',
      artist: String(item.uploaderName ?? 'Unknown Artist').trim() || 'Unknown Artist',
      album: 'Remote Server',
      durationMs: Number.isFinite(durationSec) && durationSec > 0 ? Math.round(durationSec * 1000) : 0,
      artworkUrl:
        typeof item.thumbnail === 'string' && item.thumbnail.trim() ? item.thumbnail.trim() : null,
    });
  }
  return tracks;
}

function parseInvidiousSearchPayload(json: unknown): RemoteApiTrack[] | null {
  if (!Array.isArray(json)) return null;
  const tracks: RemoteApiTrack[] = [];
  for (const raw of json) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const videoId = String(item.videoId ?? '').trim();
    if (!videoId) continue;
    const durationSec = Number(item.lengthSeconds ?? 0);
    const thumbs = Array.isArray(item.videoThumbnails) ? item.videoThumbnails : [];
    const firstThumb =
      thumbs[0] && typeof thumbs[0] === 'object'
        ? String((thumbs[0] as Record<string, unknown>).url ?? '').trim()
        : '';
    tracks.push({
      id: videoId,
      title: String(item.title ?? 'Untitled').trim() || 'Untitled',
      artist: String(item.author ?? 'Unknown Artist').trim() || 'Unknown Artist',
      album: 'Remote Server',
      durationMs: Number.isFinite(durationSec) && durationSec > 0 ? Math.round(durationSec * 1000) : 0,
      artworkUrl: firstThumb || null,
    });
  }
  return tracks;
}

function parsePipedStreamsPayload(json: unknown): RemoteResolvedStream | null {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null;
  const streams = (json as { audioStreams?: unknown }).audioStreams;
  if (!Array.isArray(streams)) return null;

  let best: RemoteResolvedStream | null = null;
  let bestBps = -1;

  for (const raw of streams) {
    if (!raw || typeof raw !== 'object') continue;
    const s = raw as Record<string, unknown>;
    const url = String(s.url ?? '').trim();
    if (!url) continue;
    const bps = Number(s.bitrate ?? 0);
    if (bps > bestBps) {
      bestBps = bps;
      const mime = typeof s.mimeType === 'string' && s.mimeType.trim() ? s.mimeType.trim() : null;
      const codec = typeof s.codec === 'string' && s.codec.trim() ? s.codec.trim() : null;
      best = {
        url,
        mimeType: mime,
        bitrateKbps: Number.isFinite(bps) && bps > 0 ? Math.round(bps / 1000) : null,
        codec,
      };
    }
  }
  return best;
}

function parseInvidiousStreamsPayload(json: unknown): RemoteResolvedStream | null {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null;
  const formats = (json as { adaptiveFormats?: unknown }).adaptiveFormats;
  if (!Array.isArray(formats)) return null;

  let best: RemoteResolvedStream | null = null;
  let bestBps = -1;

  for (const raw of formats) {
    if (!raw || typeof raw !== 'object') continue;
    const fmt = raw as Record<string, unknown>;
    const typeRaw = String(fmt.type ?? '').trim();
    if (!typeRaw.toLowerCase().startsWith('audio/')) continue;
    const url = String(fmt.url ?? '').trim();
    if (!url) continue;
    const bps = Number(fmt.bitrate ?? 0);
    if (bps > bestBps) {
      bestBps = bps;
      const mimeOnly = typeRaw.split(';')[0]?.trim() || null;
      best = {
        url,
        mimeType: mimeOnly,
        bitrateKbps: Number.isFinite(bps) && bps > 0 ? Math.round(bps / 1000) : null,
        codec: typeRaw.includes('opus') ? 'opus' : typeRaw.includes('mp4a') ? 'mp4a.40.2' : null,
      };
    }
  }
  return best;
}

export async function testRemoteServerConnection(): Promise<RemoteTestResult> {
  const baseUrl = getConfiguredServerUrl();
  if (!baseUrl) {
    return {
      ok: false,
      message: 'No Server URL saved. Enter a URL and tap Save Server URL first.',
    };
  }

  if (androidBridge.isAndroid()) {
    const requestId = nextRequestId('rtest');
    const handled = await new Promise<RemoteTestResult | null>((resolve) => {
      let settled = false;
      const cleanup = () => {
        window.removeEventListener('sonora:android-remote-test', onEvent);
        window.clearTimeout(timer);
      };
      const onEvent = (evt: Event) => {
        const detail = (evt as CustomEvent<{
          requestId?: string;
          ok?: boolean;
          message?: string;
        }>).detail;
        if (!detail || detail.requestId !== requestId || settled) return;
        settled = true;
        cleanup();
        resolve({
          ok: Boolean(detail.ok),
          message: detail.message ?? (detail.ok ? 'Connected' : 'Connection failed'),
        });
      };
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanup();
          resolve({ ok: false, message: 'Timed out after 12s' });
        }
      }, 15_000);

      window.addEventListener('sonora:android-remote-test', onEvent);
      const dispatched = androidBridge.testRemoteServerConnection(requestId);
      if (!dispatched) {
        settled = true;
        cleanup();
        resolve(null);
      }
    });
    if (handled) return handled;
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 12_000);
  try {
    const resp = await fetch(`${baseUrl}/search?q=test&filter=music_songs`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (resp.status === 200) return { ok: true, message: 'Connected' };
    if (resp.status === 404) {
      const invResp = await fetch(`${baseUrl}/api/v1/search?q=test&type=video`, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (invResp.status === 200) return { ok: true, message: 'Connected' };
      return { ok: false, message: `HTTP ${invResp.status} from /api/v1/search` };
    }
    return { ok: false, message: `HTTP ${resp.status} from server` };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      message: isAbort
        ? 'Timed out after 12s'
        : err instanceof Error
          ? err.message
          : 'Unable to reach server',
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function searchRemoteApiTracks(
  query: string,
  signal?: AbortSignal
): Promise<RemoteSearchResult> {
  const baseUrl = getConfiguredServerUrl();
  if (!baseUrl) {
    return {
      ok: false,
      tracks: [],
      errorCode: 'no_server_url',
      error: 'No Server URL configured. Open Settings to enter your API server URL.',
    };
  }

  const trimmed = query.trim();
  if (!trimmed) {
    return { ok: true, tracks: [] };
  }

  if (androidBridge.isAndroid()) {
    const requestId = nextRequestId('rsrch');
    const handled = await new Promise<RemoteSearchResult | null>((resolve) => {
      let settled = false;
      const cleanup = () => {
        window.removeEventListener('sonora:android-remote-search', onEvent);
        window.clearTimeout(timer);
      };
      const onEvent = (evt: Event) => {
        const detail = (evt as CustomEvent<{
          requestId?: string;
          ok?: boolean;
          errorCode?: RemoteSearchResult['errorCode'];
          error?: string;
          tracks?: RemoteApiTrack[];
        }>).detail;
        if (!detail || detail.requestId !== requestId || settled) return;
        settled = true;
        cleanup();
        resolve({
          ok: Boolean(detail.ok),
          tracks: Array.isArray(detail.tracks) ? detail.tracks : [],
          errorCode: detail.errorCode ?? undefined,
          error: detail.error ?? undefined,
        });
      };
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanup();
          resolve({
            ok: false,
            tracks: [],
            errorCode: 'timeout',
            error: 'Server timed out after 12s. Check the URL and tap Retry.',
          });
        }
      }, 15_000);

      window.addEventListener('sonora:android-remote-search', onEvent);
      const dispatched = androidBridge.searchRemoteApi(requestId, trimmed);
      if (!dispatched) {
        settled = true;
        cleanup();
        resolve(null);
      }
    });
    if (handled) return handled;
  }

  const controller = new AbortController();
  const abortTimer = window.setTimeout(() => controller.abort(), 12_000);
  if (signal) {
    signal.addEventListener('abort', () => controller.abort(), { once: true });
  }

  try {
    const encoded = encodeURIComponent(trimmed);
    const resp = await fetch(`${baseUrl}/search?q=${encoded}&filter=music_songs`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });

    let fallbackReason: string | null = null;
    if (resp.status === 200) {
      try {
        const parsed = parsePipedSearchPayload(await resp.json());
        if (parsed !== null) return { ok: true, tracks: parsed };
        fallbackReason = 'Invalid Piped search JSON';
      } catch {
        fallbackReason = 'Invalid Piped search JSON';
      }
    } else if (resp.status === 404) {
      fallbackReason = 'HTTP 404 on /search';
    } else {
      return {
        ok: false,
        tracks: [],
        errorCode: 'http_error',
        error: `HTTP ${resp.status} from /search`,
      };
    }

    // Automatic Invidious fallback
    const invResp = await fetch(`${baseUrl}/api/v1/search?q=${encoded}&type=video`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (invResp.status !== 200) {
      return {
        ok: false,
        tracks: [],
        errorCode: 'http_error',
        error: `${fallbackReason}; Invidious /api/v1/search returned HTTP ${invResp.status}`,
      };
    }
    const invParsed = parseInvidiousSearchPayload(await invResp.json());
    if (invParsed === null) {
      return {
        ok: false,
        tracks: [],
        errorCode: 'parse_error',
        error: 'Invalid JSON from /api/v1/search',
      };
    }
    return { ok: true, tracks: invParsed };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      tracks: [],
      errorCode: isAbort ? 'timeout' : 'network_error',
      error: isAbort
        ? 'Timed out after 12s. Verify the Server URL and tap Retry.'
        : err instanceof Error
          ? err.message
          : 'Unable to reach the configured server.',
    };
  } finally {
    window.clearTimeout(abortTimer);
  }
}

export async function resolveRemoteApiStream(trackId: string): Promise<RemoteStreamResult> {
  const baseUrl = getConfiguredServerUrl();
  if (!baseUrl) {
    return {
      ok: false,
      errorCode: 'no_server_url',
      error: 'No Server URL configured. Open Settings to enter your API server URL.',
    };
  }

  const cleanId = trackId.replace(/^remote:/, '').trim();
  if (!cleanId) {
    return { ok: false, errorCode: 'stream_error', error: 'Invalid track ID.' };
  }

  if (androidBridge.isAndroid()) {
    const requestId = nextRequestId('rstrm');
    const handled = await new Promise<RemoteStreamResult | null>((resolve) => {
      let settled = false;
      const cleanup = () => {
        window.removeEventListener('sonora:android-remote-stream', onEvent);
        window.clearTimeout(timer);
      };
      const onEvent = (evt: Event) => {
        const detail = (evt as CustomEvent<{
          requestId?: string;
          ok?: boolean;
          errorCode?: RemoteStreamResult['errorCode'];
          error?: string;
          stream?: RemoteResolvedStream;
        }>).detail;
        if (!detail || detail.requestId !== requestId || settled) return;
        settled = true;
        cleanup();
        resolve({
          ok: Boolean(detail.ok && detail.stream?.url),
          stream: detail.stream,
          errorCode: detail.errorCode ?? undefined,
          error: detail.error ?? undefined,
        });
      };
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanup();
          resolve({
            ok: false,
            errorCode: 'stream_error',
            error: 'Timed out after 12s resolving stream URL.',
          });
        }
      }, 15_000);

      window.addEventListener('sonora:android-remote-stream', onEvent);
      const dispatched = androidBridge.resolveRemoteStream(requestId, cleanId);
      if (!dispatched) {
        settled = true;
        cleanup();
        resolve(null);
      }
    });
    if (handled) return handled;
  }

  const controller = new AbortController();
  const abortTimer = window.setTimeout(() => controller.abort(), 12_000);

  try {
    const encodedId = encodeURIComponent(cleanId);
    const resp = await fetch(`${baseUrl}/streams/${encodedId}`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    let pipedStatus = `HTTP ${resp.status}`;
    if (resp.status === 200) {
      try {
        const best = parsePipedStreamsPayload(await resp.json());
        if (best) return { ok: true, stream: best };
        pipedStatus = 'No audioStreams in /streams';
      } catch {
        pipedStatus = 'Invalid JSON from /streams';
      }
    }

    // Automatic Invidious fallback: /api/v1/videos/{trackId}
    const invResp = await fetch(`${baseUrl}/api/v1/videos/${encodedId}`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (invResp.status !== 200) {
      return {
        ok: false,
        errorCode: 'stream_error',
        error: `Piped (${pipedStatus}); Invidious /api/v1/videos returned HTTP ${invResp.status}`,
      };
    }
    const invBest = parseInvidiousStreamsPayload(await invResp.json());
    if (!invBest) {
      return {
        ok: false,
        errorCode: 'stream_error',
        error: 'No playable audio streams found in /streams or /api/v1/videos.',
      };
    }
    return { ok: true, stream: invBest };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'stream_error',
      error: err instanceof Error ? err.message : 'Failed to resolve stream URL.',
    };
  } finally {
    window.clearTimeout(abortTimer);
  }
}

export function remoteTrackToDomain(track: RemoteApiTrack, resolved: RemoteResolvedStream): Track {
  const codecRaw = (resolved.codec || resolved.mimeType?.split('/')[1] || 'AAC').toUpperCase();
  return {
    id: `remote:${track.id}`,
    providerId: 'remote_api',
    title: track.title,
    artistName: track.artist,
    albumTitle: track.album || 'Remote Server',
    discNumber: 1,
    durationMs: track.durationMs,
    fullDurationMs: track.durationMs,
    codec: codecRaw.includes('OPUS') ? 'OPUS' : codecRaw.includes('MP4') || codecRaw.includes('AAC') ? 'AAC' : codecRaw,
    bitrateKbps: resolved.bitrateKbps ?? undefined,
    artworkPath: track.artworkUrl,
    sourceUri: resolved.url,
    isPreview: false,
    liked: false,
    playCount: 0,
    dateAdded: new Date().toISOString(),
  };
}
