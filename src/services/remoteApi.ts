import { androidBridge } from '@/services/androidBridge';
import {
  scoreOfficialAudioCandidate,
  type OfficialCatalogTrack,
} from '@/services/itunesCatalog';
import { useOfflineCacheStore } from '@/stores/offlineCacheStore';
import type { Track } from '@/types/domain';

const SERVER_URL_STORAGE_KEY = 'sonora.remote_api_server_url.v1';
const BACKUP_SERVER_URLS_STORAGE_KEY = 'sonora.remote_api_backup_urls.v1';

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
  matchedTrackId?: string;
  matchedTitle?: string;
  matchedChannel?: string;
  serverUrl?: string;
  fallbackStreams?: RemoteResolvedStream[];
  errorCode?: 'no_server_url' | 'stream_error';
  error?: string;
}

export interface RemoteServerCheck {
  url: string;
  ok: boolean;
  message: string;
  elapsedMs?: number;
}

export interface RemoteTestResult {
  ok: boolean;
  message: string;
  elapsedMs?: number;
  checks?: RemoteServerCheck[];
}

/**
 * Sanitizes pasted server URLs to `scheme://host[:port]` (defaulting to `https://`),
 * stripping stray markdown characters, quotes, whitespace, queries, fragments, and
 * trailing paths such as `/streams/...`, `/search`, or `/api/v1/...`.
 */
export function normalizeServerUrl(raw: string): string {
  const cleaned = raw.replace(/[`"'*<>[\]()\s]+/g, '').trim();
  if (!cleaned) return '';
  const withScheme = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin;
  } catch {
    const m = /^(https?:\/\/[^/?#]+)/i.exec(withScheme);
    return (m?.[1] ?? withScheme).replace(/\/+$/, '');
  }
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

export function getBackupServerUrls(): string[] {
  if (androidBridge.isAndroid()) {
    const nativeList = androidBridge.getBackupServerUrls();
    if (nativeList.length > 0) return nativeList.map(normalizeServerUrl).filter(Boolean);
  }
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(BACKUP_SERVER_URLS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(parsed.map((x) => normalizeServerUrl(String(x ?? ''))).filter(Boolean))
    );
  } catch {
    return [];
  }
}

export function saveBackupServerUrls(urls: string[]): string[] {
  const cleaned = Array.from(new Set(urls.map(normalizeServerUrl).filter(Boolean)));
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(BACKUP_SERVER_URLS_STORAGE_KEY, JSON.stringify(cleaned));
    } catch {
      // ignore
    }
  }
  if (androidBridge.isAndroid()) {
    androidBridge.setBackupServerUrls(cleaned);
  }
  return cleaned;
}

export function getAllConfiguredServerUrls(): string[] {
  const all: string[] = [];
  const primary = getConfiguredServerUrl();
  if (primary) all.push(primary);
  for (const backup of getBackupServerUrls()) {
    if (!all.includes(backup)) all.push(backup);
  }
  return all;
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

function resolveStreamUrlAgainstOrigin(rawUrl: string, baseUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed === 'null') return null;
  const lower = trimmed.toLowerCase();
  if (lower.includes('mhtml') || lower.includes('storyboard')) return null;
  const resolved = trimmed.startsWith('/') ? `${baseUrl.replace(/\/+$/, '')}${trimmed}` : trimmed;
  return /^https?:\/\//i.test(resolved) ? resolved : null;
}

export function getAudioCodecPreference(): 'opus' | 'aac' {
  return androidBridge.getAudioCodecPreference();
}

export function prioritizeCompatibleJsStreams(
  streams: RemoteResolvedStream[],
  codecPref: 'opus' | 'aac' = getAudioCodecPreference()
): RemoteResolvedStream[] {
  const rank = (s: RemoteResolvedStream): number => {
    const mime = `${s.mimeType ?? ''} ${s.codec ?? ''}`.toLowerCase();
    const kbps = s.bitrateKbps ?? 0;
    const isMp4 = mime.includes('mp4') || mime.includes('m4a') || mime.includes('aac') || mime.includes('mp4a');
    const isWebm = mime.includes('webm') || mime.includes('opus');
    if (codecPref === 'aac') {
      if (isMp4 && kbps >= 128 && kbps <= 320) return 500 + kbps;
      if (isMp4) return 400 + kbps;
      if (isWebm && kbps >= 120) return 300 + kbps;
      if (isWebm) return 200 + kbps;
      return 100 + kbps;
    }
    // Default: Opus 48 kHz first (itag 774 / 251)
    if (isWebm && kbps >= 200) return 600 + kbps;
    if (isWebm && kbps >= 120) return 500 + kbps;
    if (isWebm) return 400 + kbps;
    if (isMp4 && kbps >= 200) return 350 + kbps;
    if (isMp4 && kbps >= 128) return 300 + kbps;
    if (isMp4) return 200 + kbps;
    return 100 + kbps;
  };
  const seen = new Set<string>();
  return streams
    .filter((s) => {
      if (seen.has(s.url)) return false;
      seen.add(s.url);
      return true;
    })
    .sort((a, b) => rank(b) - rank(a))
    .slice(0, 5);
}

function parsePipedStreamsPayload(json: unknown, baseUrl = ''): RemoteResolvedStream[] {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return [];
  const streams = (json as { audioStreams?: unknown }).audioStreams;
  if (!Array.isArray(streams)) return [];

  const collected: RemoteResolvedStream[] = [];
  for (const raw of streams) {
    if (!raw || typeof raw !== 'object') continue;
    const s = raw as Record<string, unknown>;
    const mime = typeof s.mimeType === 'string' && s.mimeType.trim() ? s.mimeType.trim() : null;
    if (mime && mime.toLowerCase().includes('mhtml')) continue;
    const url = resolveStreamUrlAgainstOrigin(String(s.url ?? ''), baseUrl);
    if (!url) continue;
    const bps = Number(s.bitrate ?? 0);
    const codec = typeof s.codec === 'string' && s.codec.trim() ? s.codec.trim() : null;
    collected.push({
      url,
      mimeType: mime,
      bitrateKbps: Number.isFinite(bps) && bps > 0 ? Math.round(bps / 1000) : null,
      codec,
    });
  }
  return prioritizeCompatibleJsStreams(collected);
}

function parseInvidiousStreamsPayload(json: unknown, baseUrl = ''): RemoteResolvedStream[] {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return [];
  const formats = (json as { adaptiveFormats?: unknown }).adaptiveFormats;
  if (!Array.isArray(formats)) return [];

  const collected: RemoteResolvedStream[] = [];
  for (const raw of formats) {
    if (!raw || typeof raw !== 'object') continue;
    const fmt = raw as Record<string, unknown>;
    const typeRaw = String(fmt.type ?? '').trim();
    if (!typeRaw.toLowerCase().startsWith('audio/')) continue;
    if (typeRaw.toLowerCase().includes('mhtml')) continue;
    const url = resolveStreamUrlAgainstOrigin(String(fmt.url ?? ''), baseUrl);
    if (!url) continue;
    const bps = Number(fmt.bitrate ?? 0);
    const mimeOnly = typeRaw.split(';')[0]?.trim() || null;
    collected.push({
      url,
      mimeType: mimeOnly,
      bitrateKbps: Number.isFinite(bps) && bps > 0 ? Math.round(bps / 1000) : null,
      codec: typeRaw.includes('opus') ? 'opus' : typeRaw.includes('mp4a') ? 'mp4a.40.2' : null,
    });
  }
  return prioritizeCompatibleJsStreams(collected);
}

async function fetchWithTimeout(url: string, signal?: AbortSignal, timeoutMs = 12_000): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  if (signal) {
    signal.addEventListener('abort', () => controller.abort(), { once: true });
  }
  try {
    return await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timer);
  }
}

async function testSingleServer(baseUrl: string): Promise<RemoteServerCheck> {
  const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const elapsed = () =>
    Math.max(1, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - start));
  try {
    const resp = await fetchWithTimeout(`${baseUrl}/search?q=test&filter=music_songs`);
    if (resp.status === 200) return { url: baseUrl, ok: true, message: 'Connected', elapsedMs: elapsed() };
    if (resp.status === 404) {
      const invResp = await fetchWithTimeout(`${baseUrl}/api/v1/search?q=test&type=video`);
      if (invResp.status === 200) return { url: baseUrl, ok: true, message: 'Connected', elapsedMs: elapsed() };
      return {
        url: baseUrl,
        ok: false,
        message: `HTTP ${invResp.status} from /api/v1/search`,
        elapsedMs: elapsed(),
      };
    }
    return { url: baseUrl, ok: false, message: `HTTP ${resp.status} from server`, elapsedMs: elapsed() };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      url: baseUrl,
      ok: false,
      message: isAbort
        ? 'Timed out after 12s'
        : err instanceof Error
          ? err.message
          : 'Unable to reach server',
      elapsedMs: elapsed(),
    };
  }
}

export async function testRemoteServerConnection(): Promise<RemoteTestResult> {
  const servers = getAllConfiguredServerUrls();
  if (servers.length === 0) {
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
        const detail = (
          evt as CustomEvent<{
            requestId?: string;
            ok?: boolean;
            message?: string;
            elapsedMs?: number;
            checks?: RemoteServerCheck[];
          }>
        ).detail;
        if (!detail || detail.requestId !== requestId || settled) return;
        settled = true;
        cleanup();
        const checks = Array.isArray(detail.checks) ? detail.checks : undefined;
        resolve({
          ok: Boolean(detail.ok),
          message: detail.message ?? (detail.ok ? 'Connected' : 'Connection failed'),
          elapsedMs:
            typeof detail.elapsedMs === 'number'
              ? detail.elapsedMs
              : checks?.[0]?.elapsedMs,
          checks,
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
      try {
        const dispatched = androidBridge.testRemoteServerConnection(requestId);
        if (!dispatched) {
          settled = true;
          cleanup();
          resolve(null);
        }
      } catch (err) {
        if (!settled) {
          settled = true;
          cleanup();
          resolve({
            ok: false,
            message: err instanceof Error ? err.message : 'Connection test failed.',
          });
        }
      }
    });
    if (handled) return handled;
  }

  const checks = await Promise.all(servers.map((s) => testSingleServer(s)));
  const anyOk = checks.some((c) => c.ok);
  const message =
    checks.length === 1
      ? checks[0]?.message ?? 'Connection failed'
      : checks
          .map((c, idx) => `${idx === 0 ? 'Primary' : `Backup ${idx}`} (${c.url}): ${c.message}`)
          .join(' | ');
  return { ok: anyOk, message, elapsedMs: checks[0]?.elapsedMs, checks };
}

async function searchSingleServer(
  baseUrl: string,
  query: string,
  signal?: AbortSignal
): Promise<RemoteSearchResult> {
  try {
    const encoded = encodeURIComponent(query);
    const resp = await fetchWithTimeout(`${baseUrl}/search?q=${encoded}&filter=music_songs`, signal);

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

    const invResp = await fetchWithTimeout(`${baseUrl}/api/v1/search?q=${encoded}&type=video`, signal);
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
  }
}

export async function searchRemoteApiTracks(
  query: string,
  signal?: AbortSignal
): Promise<RemoteSearchResult> {
  const servers = getAllConfiguredServerUrls();
  if (servers.length === 0) {
    return {
      ok: false,
      tracks: [],
      errorCode: 'no_server_url',
      error: 'No Server URL configured. Open Settings to enter your API server URL.',
    };
  }

  const trimmed = query.trim();
  if (!trimmed) return { ok: true, tracks: [] };

  if (androidBridge.isAndroid()) {
    const requestId = nextRequestId('rsrch');
    const handled = await new Promise<RemoteSearchResult | null>((resolve) => {
      let settled = false;
      const cleanup = () => {
        window.removeEventListener('sonora:android-remote-search', onEvent);
        window.clearTimeout(timer);
      };
      const onEvent = (evt: Event) => {
        const detail = (
          evt as CustomEvent<{
            requestId?: string;
            ok?: boolean;
            errorCode?: RemoteSearchResult['errorCode'];
            error?: string;
            tracks?: RemoteApiTrack[];
          }>
        ).detail;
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
      try {
        const dispatched = androidBridge.searchRemoteApi(requestId, trimmed);
        if (!dispatched) {
          settled = true;
          cleanup();
          resolve(null);
        }
      } catch (err) {
        if (!settled) {
          settled = true;
          cleanup();
          resolve({
            ok: false,
            tracks: [],
            errorCode: 'network_error',
            error: err instanceof Error ? err.message : 'Remote search failed.',
          });
        }
      }
    });
    if (handled) return handled;
  }

  let lastRes: RemoteSearchResult = { ok: false, tracks: [], errorCode: 'network_error', error: 'Search failed.' };
  for (const baseUrl of servers) {
    const res = await searchSingleServer(baseUrl, trimmed, signal);
    if (res.ok) return res;
    lastRes = res;
  }
  return lastRes;
}

async function resolveStreamOnSingleServer(
  baseUrl: string,
  cleanId: string
): Promise<RemoteStreamResult> {
  try {
    const encodedId = encodeURIComponent(cleanId);
    const resp = await fetchWithTimeout(`${baseUrl}/streams/${encodedId}`);
    let pipedStatus = `HTTP ${resp.status}`;
    if (resp.status === 200) {
      try {
        const list = parsePipedStreamsPayload(await resp.json(), baseUrl);
        if (list.length > 0 && list[0]) {
          return {
            ok: true,
            stream: list[0],
            fallbackStreams: list.slice(1),
            serverUrl: baseUrl,
            matchedTrackId: cleanId,
          };
        }
        pipedStatus = 'No audioStreams in /streams';
      } catch {
        pipedStatus = 'Invalid JSON from /streams';
      }
    }

    const invResp = await fetchWithTimeout(`${baseUrl}/api/v1/videos/${encodedId}`);
    if (invResp.status !== 200) {
      return {
        ok: false,
        errorCode: 'stream_error',
        error: `Piped (${pipedStatus}); Invidious /api/v1/videos returned HTTP ${invResp.status}`,
      };
    }
    const invList = parseInvidiousStreamsPayload(await invResp.json(), baseUrl);
    if (invList.length === 0 || !invList[0]) {
      return {
        ok: false,
        errorCode: 'stream_error',
        error: 'No playable audio streams found in /streams or /api/v1/videos.',
      };
    }
    return {
      ok: true,
      stream: invList[0],
      fallbackStreams: invList.slice(1),
      serverUrl: baseUrl,
      matchedTrackId: cleanId,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      errorCode: 'stream_error',
      error: isAbort
        ? 'Timed out after 12s resolving stream URL.'
        : err instanceof Error
          ? err.message
          : 'Failed to resolve stream URL.',
    };
  }
}

async function resolveStreamOnSingleServerWithRetry(
  baseUrl: string,
  cleanId: string
): Promise<RemoteStreamResult> {
  let last: RemoteStreamResult = { ok: false, errorCode: 'stream_error', error: 'Stream failed.' };
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await resolveStreamOnSingleServer(baseUrl, cleanId);
    if (res.ok) return res;
    last = res;
    const msg = res.error ?? '';
    const retryable = /403|404|50\d|timed out/i.test(msg);
    if (!retryable || attempt === 1) break;
  }
  return last;
}

export async function resolveRemoteApiStream(trackId: string): Promise<RemoteStreamResult> {
  const servers = getAllConfiguredServerUrls();
  if (servers.length === 0) {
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
        const detail = (
          evt as CustomEvent<{
            requestId?: string;
            ok?: boolean;
            errorCode?: RemoteStreamResult['errorCode'];
            error?: string;
            stream?: RemoteResolvedStream;
          }>
        ).detail;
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
      try {
        const dispatched = androidBridge.resolveRemoteStream(requestId, cleanId);
        if (!dispatched) {
          settled = true;
          cleanup();
          resolve(null);
        }
      } catch (err) {
        if (!settled) {
          settled = true;
          cleanup();
          resolve({
            ok: false,
            errorCode: 'stream_error',
            error: err instanceof Error ? err.message : 'Failed to resolve stream URL.',
          });
        }
      }
    });
    if (handled) return handled;
  }

  const errors: string[] = [];
  for (const baseUrl of servers) {
    const res = await resolveStreamOnSingleServerWithRetry(baseUrl, cleanId);
    if (res.ok) return res;
    errors.push(`${baseUrl}: ${res.error ?? 'error'}`);
  }
  return { ok: false, errorCode: 'stream_error', error: errors.join(' | ') };
}

/**
 * Matches an official iTunes catalog track against configured Piped / Invidious servers
 * using strict anti-remix scoring, `- Topic`/`VEVO` prioritization, ±15s duration scoring,
 * 1x retry on 403/404/timeout, and automatic multi-server backup failover.
 */
export async function matchAndResolveOfficialTrack(
  official: OfficialCatalogTrack
): Promise<RemoteStreamResult> {
  // 1) Offline cache short-circuit
  const cachedUri = useOfflineCacheStore.getState().getOfflineUri(official.id);
  if (cachedUri && (cachedUri.startsWith('file://') || cachedUri.startsWith('content://'))) {
    return {
      ok: true,
      matchedTrackId: official.id,
      matchedTitle: official.title,
      matchedChannel: 'Offline Cache',
      serverUrl: 'local://offline',
      stream: { url: cachedUri, mimeType: null, bitrateKbps: null, codec: null },
    };
  }

  const servers = getAllConfiguredServerUrls();
  if (androidBridge.isAndroid()) {
    const requestId = nextRequestId('omatch');
    const handled = await new Promise<RemoteStreamResult>((resolve) => {
      let settled = false;
      const cleanup = () => {
        window.removeEventListener('sonora:android-official-match', onEvent);
        window.clearTimeout(timer);
      };
      const onEvent = (evt: Event) => {
        const detail = (
          evt as CustomEvent<{
            requestId?: string;
            ok?: boolean;
            matchedTrackId?: string;
            matchedTitle?: string;
            matchedChannel?: string;
            serverUrl?: string;
            stream?: RemoteResolvedStream;
            fallbackStreams?: RemoteResolvedStream[];
            errorCode?: RemoteStreamResult['errorCode'];
            error?: string;
          }>
        ).detail;
        if (!detail || detail.requestId !== requestId || settled) return;
        settled = true;
        cleanup();
        resolve({
          ok: Boolean(detail.ok && detail.stream?.url),
          stream: detail.stream,
          fallbackStreams: Array.isArray(detail.fallbackStreams) ? detail.fallbackStreams : [],
          matchedTrackId: detail.matchedTrackId,
          matchedTitle: detail.matchedTitle,
          matchedChannel: detail.matchedChannel,
          serverUrl: detail.serverUrl,
          errorCode: detail.errorCode,
          error: detail.error,
        });
      };
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanup();
          resolve({
            ok: false,
            errorCode: 'stream_error',
            error: 'Native resolver timed out after 32s',
          });
        }
      }, 32_000);

      window.addEventListener('sonora:android-official-match', onEvent);
      try {
        const dispatched = androidBridge.matchAndResolveOfficialTrack(requestId, {
          id: official.id,
          title: official.title,
          artist: official.artist,
          durationMs: official.durationMs,
        });
        if (!dispatched) {
          settled = true;
          cleanup();
          resolve({
            ok: false,
            errorCode: 'stream_error',
            error: 'Native Android bridge method matchAndResolveOfficialTrack is unavailable.',
          });
        }
      } catch (err) {
        if (!settled) {
          settled = true;
          cleanup();
          resolve({
            ok: false,
            errorCode: 'stream_error',
            error: err instanceof Error ? err.message : 'Failed to match official audio stream.',
          });
        }
      }
    });
    return handled;
  }

  if (servers.length === 0) {
    return {
      ok: false,
      errorCode: 'no_server_url',
      error: 'No Server URL configured. Open Settings to enter your primary server URL.',
    };
  }

  const cleanTitle = sanitizeCatalogTitle(official.title);
  const primaryArtist = extractPrimaryArtist(official.artist);
  const pass1Query = `${cleanTitle} ${primaryArtist} official audio`.trim();
  const pass2Query = `${cleanTitle} ${primaryArtist}`.trim();
  const triedIds = new Set<string>();
  let candidatesTried = 0;
  const errors: string[] = [];

  for (const baseUrl of servers) {
    for (const q of [pass1Query, pass2Query]) {
      if (candidatesTried >= 5) break;
      const searchRes = await searchSingleServer(baseUrl, q);
      if (!searchRes.ok) {
        errors.push(`${baseUrl}: ${searchRes.error ?? 'search failed'}`);
        continue;
      }
      const ranked = searchRes.tracks
        .filter((c) => c.id && !triedIds.has(c.id))
        .map((c) => ({
          track: c,
          score: scoreOfficialAudioCandidate({
            candidateTitle: c.title,
            candidateChannel: c.artist,
            candidateDurationMs: c.durationMs,
            officialTitle: cleanTitle,
            officialArtist: primaryArtist,
            officialDurationMs: official.durationMs,
          }),
        }))
        .filter((x): x is { track: RemoteApiTrack; score: number } => x.score !== null)
        .sort((a, b) => b.score - a.score)
        .map((x) => x.track);

      if (ranked.length === 0) {
        errors.push(`No relevant match for "${cleanTitle}" (${q})`);
        continue;
      }

      const limit = Math.max(1, 5 - candidatesTried);
      for (const candidate of ranked.slice(0, limit)) {
        if (triedIds.has(candidate.id)) continue;
        triedIds.add(candidate.id);
        candidatesTried += 1;
        const streamRes = await resolveStreamOnSingleServerWithRetry(baseUrl, candidate.id);
        if (streamRes.ok && streamRes.stream) {
          return {
            ok: true,
            stream: streamRes.stream,
            fallbackStreams: streamRes.fallbackStreams ?? [],
            matchedTrackId: candidate.id,
            matchedTitle: candidate.title,
            matchedChannel: candidate.artist,
            serverUrl: baseUrl,
          };
        }
        errors.push(`${candidate.id}: ${streamRes.error ?? 'stream failed'}`);
        if (candidatesTried >= 5) break;
      }
    }
  }

  return {
    ok: false,
    errorCode: 'stream_error',
    error:
      errors.length > 0
        ? `Remote: ${Array.from(new Set(errors)).slice(0, 2).join('; ')}`
        : `No playable audio stream found for "${cleanTitle}".`,
  };
}

export function sanitizeCatalogTitle(rawTitle: string): string {
  return rawTitle
    .replace(/\s*[\[(]\s*(?:feat\.?|ft\.?)[^\])]*[\])]/gi, '')
    .replace(
      /\s*[\[(]\s*(?:explicit|clean|deluxe(?:\s+edition)?|bonus\s+track|single\s+version|radio\s+edit|remastered(?:\s+\d{4})?|\d{4}\s+remaster)\s*[\])]/gi,
      ''
    )
    .replace(/\s+-\s+From\s+.+$/i, '')
    .replace(/\s*\|\s*.+$/, '')
    .replace(/\s+/g, ' ')
    .trim() || rawTitle.trim();
}

export function extractPrimaryArtist(rawArtist: string): string {
  const first = rawArtist
    .split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|\bx\b)\s*/i)
    .find((s) => s.trim().length > 0);
  return (first ?? rawArtist).replace(/\s+/g, ' ').trim();
}

export function officialTrackToDomain(
  official: OfficialCatalogTrack,
  resolved: RemoteResolvedStream,
  matchedRemoteId?: string,
  fallbackStreams?: RemoteResolvedStream[]
): Track {
  const codecRaw = (resolved.codec || resolved.mimeType?.split('/')[1] || 'AAC').toUpperCase();
  const codec = codecRaw.includes('OPUS')
    ? 'OPUS'
    : codecRaw.includes('MP4') || codecRaw.includes('AAC')
      ? 'AAC'
      : codecRaw;
  return {
    id: official.id,
    providerId: 'remote_api',
    externalId: matchedRemoteId ?? null,
    matchedRemoteId: matchedRemoteId ?? null,
    fallbackStreams: fallbackStreams ?? [],
    title: official.title,
    artistName: official.artist,
    albumTitle: official.album || 'Single',
    discNumber: 1,
    durationMs: official.durationMs,
    fullDurationMs: official.durationMs,
    releaseYear: official.releaseYear,
    genre: official.genre,
    codec,
    bitrateKbps: resolved.bitrateKbps ?? undefined,
    artworkPath: official.artworkUrl,
    sourceUri: resolved.url,
    previewFallbackUri: official.previewUrl,
    isPreview: false,
    liked: false,
    playCount: 0,
    dateAdded: new Date().toISOString(),
  };
}

export function remoteTrackToDomain(track: RemoteApiTrack, resolved: RemoteResolvedStream): Track {
  const codecRaw = (resolved.codec || resolved.mimeType?.split('/')[1] || 'AAC').toUpperCase();
  return {
    id: `remote:${track.id}`,
    providerId: 'remote_api',
    externalId: track.id,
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
