import { tauriClient } from '@/services/tauriClient';
import type { Track } from '@/types/domain';
import type { OnlineTrackIpc } from '@/types/ipc';

const trendingCache = new Map<string, { ts: number; items: OnlineTrackIpc[] }>();
const CACHE_TTL_MS = 3 * 60 * 1000;

export function onlineTrackToDomain(item: OnlineTrackIpc): Track {
  return {
    id: item.id,
    providerId: item.providerId,
    title: item.title,
    artistName: item.artistName,
    albumTitle: item.isPreview ? `${item.albumTitle} (30s Preview)` : item.albumTitle,
    discNumber: 1,
    durationMs: item.durationMs,
    genre: item.genre ?? null,
    codec: item.isPreview ? 'aac' : 'mp3',
    bitrateKbps: item.isPreview ? 256 : 320,
    artworkPath: item.artworkUrl ?? null,
    sourceUri: item.streamUrl,
    liked: false,
    playCount: 0,
    dateAdded: new Date().toISOString(),
  };
}

function parseAudiusClientPayload(raw: unknown): OnlineTrackIpc[] {
  const list = ((raw as { data?: unknown[] })?.data ?? []) as Array<Record<string, unknown>>;
  const out: OnlineTrackIpc[] = [];
  for (const item of list) {
    if (item.is_streamable === false) continue;
    const id = typeof item.id === 'string' ? item.id : '';
    if (!id) continue;
    const user = (item.user ?? {}) as Record<string, unknown>;
    const artwork = (item.artwork ?? {}) as Record<string, unknown>;
    const artUrl =
      (typeof artwork['480x480'] === 'string' && artwork['480x480']) ||
      (typeof artwork['1000x1000'] === 'string' && artwork['1000x1000']) ||
      (typeof artwork['150x150'] === 'string' && artwork['150x150']) ||
      null;
    const genre = typeof item.genre === 'string' && item.genre.trim() ? item.genre.trim() : null;
    out.push({
      id: `audius:${id}`,
      providerId: 'audius',
      providerName: 'Audius',
      title: typeof item.title === 'string' ? item.title.trim() : 'Untitled Track',
      artistName: typeof user.name === 'string' ? user.name.trim() : 'Independent Artist',
      albumTitle: genre ? `Audius · ${genre}` : 'Audius Global',
      durationMs: Math.max(0, Number(item.duration ?? 0)) * 1000,
      artworkUrl: artUrl,
      streamUrl: `https://api.audius.co/v1/tracks/${encodeURIComponent(id)}/stream?app_name=SONORA`,
      genre,
      isPreview: false,
      downloadable: Boolean(item.is_downloadable),
    });
  }
  return out;
}

function parseItunesClientPayload(raw: unknown): OnlineTrackIpc[] {
  const list = ((raw as { results?: unknown[] })?.results ?? []) as Array<Record<string, unknown>>;
  const out: OnlineTrackIpc[] = [];
  for (const item of list) {
    const previewUrl = typeof item.previewUrl === 'string' ? item.previewUrl : '';
    if (!previewUrl.startsWith('https://')) continue;
    const artRaw = typeof item.artworkUrl100 === 'string' ? item.artworkUrl100 : null;
    out.push({
      id: `itunes:${String(item.trackId ?? Math.random())}`,
      providerId: 'itunes_preview',
      providerName: 'Catalog Preview (30s)',
      title: typeof item.trackName === 'string' ? item.trackName.trim() : 'Untitled',
      artistName: typeof item.artistName === 'string' ? item.artistName.trim() : 'Unknown Artist',
      albumTitle: typeof item.collectionName === 'string' ? item.collectionName.trim() : 'Single',
      durationMs: 30_000,
      artworkUrl: artRaw ? artRaw.replace('100x100bb', '600x600bb') : null,
      streamUrl: previewUrl,
      genre: typeof item.primaryGenreName === 'string' ? item.primaryGenreName : null,
      isPreview: true,
      downloadable: false,
    });
  }
  return out;
}

function isTestEnv(): boolean {
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
}

export async function fetchGlobalTrending(genre = '', limit = 18): Promise<OnlineTrackIpc[]> {
  const cacheKey = `${genre.toLowerCase()}:${limit}`;
  const cached = trendingCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.items;
  }

  if (tauriClient.isDesktop()) {
    const res = await tauriClient.globalTrendingTracks({
      genre: genre.trim() || undefined,
      limit,
    });
    if (res.ok) {
      trendingCache.set(cacheKey, { ts: Date.now(), items: res.data });
      return res.data;
    }
    return [];
  }

  if (isTestEnv()) return [];

  try {
    const params = new URLSearchParams({
      app_name: 'SONORA',
      limit: String(limit),
    });
    if (genre.trim() && genre.trim().toLowerCase() !== 'all') {
      params.set('genre', genre.trim());
    }
    const resp = await fetch(`https://api.audius.co/v1/tracks/trending?${params.toString()}`);
    if (!resp.ok) return [];
    const items = parseAudiusClientPayload(await resp.json());
    trendingCache.set(cacheKey, { ts: Date.now(), items });
    return items;
  } catch {
    return [];
  }
}

export async function searchGlobalCatalog(query: string, limit = 16): Promise<OnlineTrackIpc[]> {
  const trimmed = query.trim();
  if (!trimmed) {
    return fetchGlobalTrending('', limit);
  }

  if (tauriClient.isDesktop()) {
    const res = await tauriClient.globalSearchMusic({ query: trimmed, limit });
    return res.ok ? res.data : [];
  }

  if (isTestEnv()) return [];

  const [audius, itunes] = await Promise.all([
    fetch(
      `https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(trimmed)}&app_name=SONORA&limit=${limit}`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j ? parseAudiusClientPayload(j) : []))
      .catch(() => [] as OnlineTrackIpc[]),
    fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(trimmed)}&media=music&entity=song&limit=${limit}`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j ? parseItunesClientPayload(j) : []))
      .catch(() => [] as OnlineTrackIpc[]),
  ]);

  return [...audius, ...itunes];
}
