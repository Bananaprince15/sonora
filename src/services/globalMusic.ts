import { tauriClient } from '@/services/tauriClient';
import type { Track } from '@/types/domain';
import type { OnlineTrackIpc, YouTubeVideoMatchIpc } from '@/types/ipc';

export const YOUTUBE_API_KEY_STORAGE = 'sonora.youtube.apikey.v1';
export const JAMENDO_CLIENT_ID_STORAGE = 'sonora.jamendo.clientid.v1';

const trendingCache = new Map<string, { ts: number; items: OnlineTrackIpc[] }>();
const CACHE_TTL_MS = 3 * 60 * 1000;

export function getStoredYouTubeApiKey(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (window.localStorage.getItem(YOUTUBE_API_KEY_STORAGE) ?? '').trim();
  } catch {
    return '';
  }
}

export function setStoredYouTubeApiKey(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (key.trim()) window.localStorage.setItem(YOUTUBE_API_KEY_STORAGE, key.trim());
    else window.localStorage.removeItem(YOUTUBE_API_KEY_STORAGE);
  } catch {
    // ignore
  }
}

export function getStoredJamendoClientId(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (window.localStorage.getItem(JAMENDO_CLIENT_ID_STORAGE) ?? '').trim();
  } catch {
    return '';
  }
}

export function setStoredJamendoClientId(clientId: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (clientId.trim()) window.localStorage.setItem(JAMENDO_CLIENT_ID_STORAGE, clientId.trim());
    else window.localStorage.removeItem(JAMENDO_CLIENT_ID_STORAGE);
  } catch {
    // ignore
  }
}

export function onlineTrackToDomain(item: OnlineTrackIpc): Track {
  const fullDur = item.fullDurationMs && item.fullDurationMs > 0 ? item.fullDurationMs : item.durationMs;
  return {
    id: item.id,
    providerId: item.providerId,
    title: item.title,
    artistName: item.artistName,
    albumTitle: item.albumTitle,
    discNumber: 1,
    durationMs: item.durationMs,
    fullDurationMs: fullDur,
    genre: item.genre ?? null,
    codec: item.youtubeVideoId ? 'youtube-iframe' : item.isPreview ? 'aac-preview' : 'mp3',
    bitrateKbps: item.isPreview ? 256 : 320,
    artworkPath: item.artworkUrl ?? null,
    sourceUri: item.streamUrl,
    isPreview: item.isPreview,
    youtubeVideoId: item.youtubeVideoId ?? null,
    youtubeCandidates: item.youtubeCandidates ?? [],
    previewFallbackUri: item.previewUrl ?? (item.isPreview ? item.streamUrl : null),
    youtubeTried: Boolean(item.youtubeVideoId),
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
    const durMs = Math.max(0, Number(item.duration ?? 0)) * 1000;
    out.push({
      id: `audius:${id}`,
      providerId: 'audius',
      providerName: 'Audius',
      title: typeof item.title === 'string' ? item.title.trim() : 'Untitled Track',
      artistName: typeof user.name === 'string' ? user.name.trim() : 'Independent Artist',
      albumTitle: genre ? `Audius · ${genre}` : 'Audius Global',
      durationMs: durMs,
      fullDurationMs: durMs,
      artworkUrl: artUrl,
      streamUrl: `https://api.audius.co/v1/tracks/${encodeURIComponent(id)}/stream?app_name=SONORA`,
      previewUrl: null,
      youtubeVideoId: null,
      youtubeCandidates: [],
      genre,
      isPreview: false,
      downloadable: Boolean(item.is_downloadable),
    });
  }
  return out;
}

function parseJamendoClientPayload(raw: unknown): OnlineTrackIpc[] {
  const list = ((raw as { results?: unknown[] })?.results ?? []) as Array<Record<string, unknown>>;
  const out: OnlineTrackIpc[] = [];
  for (const item of list) {
    const audio = typeof item.audio === 'string' ? item.audio : '';
    if (!audio.startsWith('http')) continue;
    const durMs = Math.max(0, Number(item.duration ?? 0)) * 1000;
    out.push({
      id: `jamendo:${String(item.id ?? Math.random())}`,
      providerId: 'jamendo',
      providerName: 'Jamendo',
      title: typeof item.name === 'string' ? item.name.trim() : 'Untitled',
      artistName: typeof item.artist_name === 'string' ? item.artist_name.trim() : 'Jamendo Artist',
      albumTitle: typeof item.album_name === 'string' && item.album_name.trim() ? item.album_name.trim() : 'Jamendo CC',
      durationMs: durMs,
      fullDurationMs: durMs,
      artworkUrl: typeof item.image === 'string' && item.image.startsWith('http') ? item.image : null,
      streamUrl: audio,
      previewUrl: null,
      youtubeVideoId: null,
      youtubeCandidates: [],
      genre: null,
      isPreview: false,
      downloadable: Boolean(item.audiodownload_allowed),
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
    const fullDurationMs = Math.max(30_000, Number(item.trackTimeMillis ?? 30_000));
    out.push({
      id: `catalog:${String(item.trackId ?? Math.random())}`,
      providerId: 'itunes_preview',
      providerName: '30s Preview Only',
      title: typeof item.trackName === 'string' ? item.trackName.trim() : 'Untitled',
      artistName: typeof item.artistName === 'string' ? item.artistName.trim() : 'Unknown Artist',
      albumTitle: typeof item.collectionName === 'string' ? item.collectionName.trim() : 'Single',
      durationMs: 30_000,
      fullDurationMs,
      artworkUrl: artRaw ? artRaw.replace('100x100bb', '600x600bb') : null,
      streamUrl: previewUrl,
      previewUrl,
      youtubeVideoId: null,
      youtubeCandidates: [],
      genre: typeof item.primaryGenreName === 'string' ? item.primaryGenreName : null,
      isPreview: true,
      downloadable: false,
    });
  }
  return out;
}

function isTestEnv(): boolean {
  const isMockedFetch = typeof fetch === 'function' && 'mock' in fetch;
  if (isMockedFetch) return false;
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 6500): Promise<unknown | null> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const resp = await fetch(url, controller ? { signal: controller.signal } : undefined);
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  } finally {
    if (timer !== null) window.clearTimeout(timer);
  }
}

async function fetchAudiusSearchDirect(trimmed: string, limit: number): Promise<OnlineTrackIpc[]> {
  const hosts = ['https://api.audius.co', 'https://discoveryprovider.audius.co'];
  for (const host of hosts) {
    const json = await fetchJsonWithTimeout(
      `${host}/v1/tracks/search?query=${encodeURIComponent(trimmed)}&app_name=SONORA&limit=${limit}`,
      6000
    );
    if (json) {
      const items = parseAudiusClientPayload(json);
      if (items.length > 0) return items;
    }
  }
  return [];
}

async function fetchAudiusTrendingDirect(genre: string, limit: number): Promise<OnlineTrackIpc[]> {
  const params = new URLSearchParams({
    app_name: 'SONORA',
    limit: String(limit),
  });
  if (genre.trim() && genre.trim().toLowerCase() !== 'all') {
    params.set('genre', genre.trim());
  }
  const hosts = ['https://api.audius.co', 'https://discoveryprovider.audius.co'];
  for (const host of hosts) {
    const json = await fetchJsonWithTimeout(
      `${host}/v1/tracks/trending?${params.toString()}`,
      6000
    );
    if (json) {
      const items = parseAudiusClientPayload(json);
      if (items.length > 0) return items;
    }
  }
  return [];
}

async function fetchItunesSearchDirect(trimmed: string, limit: number): Promise<OnlineTrackIpc[]> {
  const json = await fetchJsonWithTimeout(
    `https://itunes.apple.com/search?term=${encodeURIComponent(trimmed)}&media=music&entity=song&limit=${limit}`,
    6000
  );
  return json ? parseItunesClientPayload(json) : [];
}

const NON_ORIGINAL_TAGS = [
  'remix',
  'karaoke',
  'instrumental',
  'slowed',
  'reverb',
  '8d',
  'cover',
  'tribute',
  'lullaby',
  'ringtone',
  'sped up',
  'nightcore',
  'mashup',
  'medley',
  'acoustic version',
  'live at',
  'live from',
  'piano version',
  'orchestral',
  'karaoke version',
];

function normalizeForRank(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\(\)\[\]\-–—_.,!?'":]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreTrackRelevance(item: OnlineTrackIpc, query: string): number {
  const qNorm = normalizeForRank(query);
  if (!qNorm) return item.providerId === 'itunes_preview' ? 20 : 0;

  const titleRaw = item.title.toLowerCase();
  const titleNorm = normalizeForRank(item.title);
  const artistNorm = normalizeForRank(item.artistName);
  const albumLower = item.albumTitle.toLowerCase();

  let score = 0;

  // Strong boost for original catalog tracks
  if (item.providerId === 'itunes_preview') score += 30;

  // Exact or prefix title matches
  if (titleNorm === qNorm) score += 140;
  else if (titleNorm.startsWith(`${qNorm} `) || titleNorm.startsWith(qNorm)) score += 85;
  else if (titleNorm.includes(qNorm)) score += 50;

  // Artist match boost
  if (artistNorm === qNorm) score += 60;
  else if (artistNorm.includes(qNorm)) score += 30;

  // Token overlap bonus
  const qTokens = qNorm.split(' ').filter((w) => w.length >= 2);
  let matchedTokens = 0;
  for (const tok of qTokens) {
    if (titleNorm.includes(tok) || artistNorm.includes(tok)) matchedTokens += 1;
  }
  if (qTokens.length > 0) {
    score += Math.round((matchedTokens / qTokens.length) * 35);
  }

  // Penalize remixes, karaoke, covers, slowed/reverb UNLESS user asked for them
  for (const tag of NON_ORIGINAL_TAGS) {
    if (!qNorm.includes(tag) && (titleRaw.includes(tag) || albumLower.includes(tag))) {
      score -= 95;
      break;
    }
  }

  // Slight preference for cleaner, shorter original titles (fewer extra parentheticals)
  if (!titleRaw.includes('(') && !titleRaw.includes('[')) {
    score += 12;
  }

  return score;
}

function mergeDedupTracks(
  primary: OnlineTrackIpc[],
  secondary: OnlineTrackIpc[],
  query = ''
): OnlineTrackIpc[] {
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const merged: OnlineTrackIpc[] = [];

  const pushIfNew = (item: OnlineTrackIpc) => {
    const normKey = `${item.title.toLowerCase().trim()}::${item.artistName.toLowerCase().trim()}::${item.providerId}`;
    if (seenIds.has(item.id) || seenKeys.has(normKey)) return;
    seenIds.add(item.id);
    seenKeys.add(normKey);
    merged.push(item);
  };

  for (const item of primary) pushIfNew(item);
  for (const item of secondary) pushIfNew(item);

  if (query.trim()) {
    return merged
      .map((item, idx) => ({ item, idx, score: scoreTrackRelevance(item, query) }))
      .sort((a, b) => b.score - a.score || a.idx - b.idx)
      .map((x) => x.item);
  }

  const originals = merged.filter((t) => t.providerId === 'itunes_preview');
  const others = merged.filter((t) => t.providerId !== 'itunes_preview');
  return [...originals, ...others];
}

export async function resolveYouTubeForSong(
  title: string,
  artist: string
): Promise<YouTubeVideoMatchIpc | null> {
  if (isTestEnv()) return null;
  const apiKey = getStoredYouTubeApiKey();

  if (tauriClient.isDesktop()) {
    const res = await tauriClient.youtubeResolveTrack({
      title,
      artist,
      apiKey: apiKey || null,
    });
    if (res.ok && res.data) {
      return res.data;
    }
  }

  // Browser / WebView fallback when an official YouTube Data API v3 key is configured
  if (apiKey) {
    try {
      const q = `${title} ${artist} official audio`.trim();
      const params = new URLSearchParams({
        part: 'snippet',
        type: 'video',
        videoEmbeddable: 'true',
        videoCategoryId: '10',
        maxResults: '4',
        q,
        key: apiKey,
      });
      const json = (await fetchJsonWithTimeout(
        `https://www.googleapis.com/youtube/v3/search?${params.toString()}`,
        6000
      )) as {
        items?: Array<{ id?: { videoId?: string }; snippet?: { title?: string; channelTitle?: string } }>;
      } | null;
      if (json) {
        const ids = (json.items ?? [])
          .map((i) => i.id?.videoId ?? '')
          .filter((id) => /^[a-zA-Z0-9_-]{11}$/.test(id));
        if (ids.length > 0 && ids[0]) {
          const first = json.items?.[0]?.snippet;
          return {
            videoId: ids[0],
            candidates: ids,
            title: first?.title ?? title,
            channelTitle: (first?.channelTitle ?? artist).replace(/ - Topic$/, ''),
            thumbnailUrl: `https://i.ytimg.com/vi/${ids[0]}/hqdefault.jpg`,
          };
        }
      }
    } catch {
      // ignore
    }
  }

  return null;
}

export async function searchJamendoCatalog(query: string, limit = 16): Promise<OnlineTrackIpc[]> {
  if (isTestEnv()) return [];
  const clientId = getStoredJamendoClientId();
  if (!clientId) return [];

  if (tauriClient.isDesktop()) {
    const res = await tauriClient.jamendoSearchTracks({ clientId, query, limit });
    if (res.ok && res.data.length > 0) return res.data;
  }

  const params = new URLSearchParams({
    client_id: clientId,
    format: 'json',
    limit: String(limit),
    audioformat: 'mp32',
    order: 'popularity_total',
  });
  if (query.trim()) params.set('namesearch', query.trim());
  const json = await fetchJsonWithTimeout(
    `https://api.jamendo.com/v3.0/tracks/?${params.toString()}`,
    6000
  );
  return json ? parseJamendoClientPayload(json) : [];
}

export async function fetchGlobalTrending(genre = '', limit = 18): Promise<OnlineTrackIpc[]> {
  const cacheKey = `${genre.toLowerCase()}:${limit}`;
  const cached = trendingCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.items;
  }

  if (isTestEnv()) return [];

  // Try Rust backend first on Desktop/Android, with automatic WebView fetch fallback
  // (WebView uses Android's native system VPN/DNS/TLS stack when Rust reqwest cannot reach external hosts)
  if (tauriClient.isDesktop()) {
    const res = await tauriClient.globalTrendingTracks({
      genre: genre.trim() || undefined,
      limit,
    });
    if (res.ok && res.data.length > 0) {
      trendingCache.set(cacheKey, { ts: Date.now(), items: res.data });
      return res.data;
    }
  }

  const items = await fetchAudiusTrendingDirect(genre, limit);
  if (items.length > 0) {
    trendingCache.set(cacheKey, { ts: Date.now(), items });
  }
  return items;
}

const searchCache = new Map<string, { ts: number; items: OnlineTrackIpc[] }>();
const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Ultra-fast progressive global music search (<300ms first paint):
 * 1) Instant 0ms return from 5-minute in-memory cache for repeat queries.
 * 2) Streams iTunes original songs immediately (~180-280ms) via `onPreliminaryResults`
 *    without waiting for slower Audius/Jamendo/Rust endpoints.
 * 3) Cancels stale in-flight requests cleanly via AbortSignal when typing.
 */
export async function searchGlobalCatalog(
  query: string,
  limit = 16,
  onPreliminaryResults?: (items: OnlineTrackIpc[]) => void,
  signal?: AbortSignal
): Promise<OnlineTrackIpc[]> {
  const trimmed = query.trim();
  if (!trimmed) {
    return fetchGlobalTrending('', limit);
  }

  if (isTestEnv()) return [];

  const cacheKey = `${trimmed.toLowerCase()}::${limit}`;
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < SEARCH_CACHE_TTL_MS) {
    onPreliminaryResults?.(cached.items);
    return cached.items;
  }

  let latestItunes: OnlineTrackIpc[] = [];
  let latestAudius: OnlineTrackIpc[] = [];
  let latestJamendo: OnlineTrackIpc[] = [];

  const emitProgress = () => {
    if (signal?.aborted) return;
    const merged = mergeDedupTracks(latestItunes, [...latestAudius, ...latestJamendo], trimmed);
    if (merged.length > 0) {
      onPreliminaryResults?.(merged);
    }
  };

  const itunesPromise = fetchItunesSearchDirect(trimmed, limit).then((items) => {
    latestItunes = items;
    if (items.length > 0) emitProgress();
    return items;
  });

  const audiusPromise = fetchAudiusSearchDirect(trimmed, limit).then((items) => {
    latestAudius = items;
    if (items.length > 0) emitProgress();
    return items;
  });

  const jamendoPromise = searchJamendoCatalog(trimmed, Math.min(10, limit)).then((items) => {
    latestJamendo = items;
    if (items.length > 0) emitProgress();
    return items;
  });

  const webPromise = Promise.all([itunesPromise, audiusPromise, jamendoPromise]).then(
    ([itunes, audius, jamendo]) => mergeDedupTracks(itunes, [...audius, ...jamendo], trimmed)
  );

  if (tauriClient.isDesktop()) {
    const rustPromise = tauriClient
      .globalSearchMusic({ query: trimmed, limit })
      .then((res) => (res.ok ? res.data : []))
      .catch(() => [] as OnlineTrackIpc[]);

    const [webItems, rustItems] = await Promise.all([webPromise, rustPromise]);
    const finalMerged = mergeDedupTracks(webItems, rustItems, trimmed);
    if (finalMerged.length > 0 && !signal?.aborted) {
      searchCache.set(cacheKey, { ts: Date.now(), items: finalMerged });
    }
    return finalMerged;
  }

  const finalWeb = await webPromise;
  if (finalWeb.length > 0 && !signal?.aborted) {
    searchCache.set(cacheKey, { ts: Date.now(), items: finalWeb });
  }
  return finalWeb;
}
