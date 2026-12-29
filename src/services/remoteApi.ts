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

  // Prefer native Android bridge (bypasses WebView CORS and reads SharedPreferences directly)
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
            error: 'Server timed out. Check the URL and try again.',
          });
        }
      }, 18_000);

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

  // Web / Desktop fetch fallback
  const controller = new AbortController();
  const abortTimer = window.setTimeout(() => controller.abort(), 14_000);
  if (signal) {
    signal.addEventListener('abort', () => controller.abort(), { once: true });
  }

  try {
    const endpoint = `${baseUrl}/search?q=${encodeURIComponent(trimmed)}&filter=music_songs`;
    const resp = await fetch(endpoint, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!resp.ok) {
      return {
        ok: false,
        tracks: [],
        errorCode: 'http_error',
        error: `Server returned HTTP ${resp.status}.`,
      };
    }
    const json = (await resp.json()) as { items?: Array<Record<string, unknown>> };
    const items = Array.isArray(json.items) ? json.items : [];
    const tracks: RemoteApiTrack[] = [];

    for (const item of items) {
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

    return { ok: true, tracks };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      tracks: [],
      errorCode: isAbort ? 'timeout' : 'network_error',
      error: isAbort
        ? 'Request timed out. Verify the Server URL and try again.'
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
            error: 'Timed out resolving stream URL.',
          });
        }
      }, 18_000);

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
  const abortTimer = window.setTimeout(() => controller.abort(), 14_000);

  try {
    const endpoint = `${baseUrl}/streams/${encodeURIComponent(cleanId)}`;
    const resp = await fetch(endpoint, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!resp.ok) {
      return { ok: false, errorCode: 'stream_error', error: `Server returned HTTP ${resp.status}.` };
    }
    const json = (await resp.json()) as { audioStreams?: Array<Record<string, unknown>> };
    const streams = Array.isArray(json.audioStreams) ? json.audioStreams : [];

    let best: RemoteResolvedStream | null = null;
    let bestBps = -1;

    for (const s of streams) {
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

    if (!best) {
      return { ok: false, errorCode: 'stream_error', error: 'No playable audio streams found for this track.' };
    }

    return { ok: true, stream: best };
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
