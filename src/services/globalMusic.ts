import { fetchPersonalCloudFeatured, searchPersonalCloud } from '@/services/personalCloud';
import { tauriClient } from '@/services/tauriClient';
import type { Track } from '@/types/domain';
import type { OnlineTrackIpc, YouTubeVideoMatchIpc } from '@/types/ipc';

export const YOUTUBE_API_KEY_STORAGE = 'sonora.youtube.apikey.v1';
export const JAMENDO_CLIENT_ID_STORAGE = 'sonora.jamendo.clientid.v1';

const trendingCache = new Map<string, { ts: number; items: OnlineTrackIpc[] }>();
const searchCache = new Map<string, { ts: number; items: OnlineTrackIpc[] }>();
const CACHE_TTL_MS = 5 * 60 * 1000;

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

function parseHearthisClientPayload(raw: unknown): OnlineTrackIpc[] {
  if (!Array.isArray(raw)) return [];
  const out: OnlineTrackIpc[] = [];
  for (const rawItem of raw) {
    const item = rawItem as Record<string, unknown>;
    if (!item || typeof item !== 'object') continue;
    const id = item.id !== undefined ? String(item.id).trim() : '';
    const streamUrl = typeof item.stream_url === 'string' ? item.stream_url.trim() : '';
    if (!id || !streamUrl.startsWith('http')) continue;
    const durSec = Number(item.duration ?? 0);
    // Filter out ultra-short clips (<15s) while allowing songs & mixes
    if (Number.isFinite(durSec) && durSec > 0 && durSec < 15) continue;
    const durMs = Math.max(0, durSec) * 1000;
    const user = (item.user ?? {}) as Record<string, unknown>;
    const artist =
      (typeof user.username === 'string' && user.username.trim()) || 'Independent Artist';
    const artUrl =
      (typeof item.artwork_url === 'string' && item.artwork_url.startsWith('http') && item.artwork_url) ||
      (typeof item.thumb === 'string' && item.thumb.startsWith('http') && item.thumb) ||
      null;
    const genre = typeof item.genre === 'string' && item.genre.trim() ? item.genre.trim() : null;
    const downloadable = item.downloadable === '1' || item.downloadable === 1 || item.downloadable === true;

    out.push({
      id: `hearthis:${id}`,
      providerId: 'hearthis',
      providerName: 'Hearthis Hi-Fi',
      title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : 'Untitled Track',
      artistName: artist,
      albumTitle: genre ? `Hi-Fi · ${genre}` : 'Hi-Fi Full Stream',
      durationMs: durMs,
      fullDurationMs: durMs,
      artworkUrl: artUrl,
      streamUrl,
      previewUrl: null,
      youtubeVideoId: null,
      youtubeCandidates: [],
      genre,
      isPreview: false,
      downloadable,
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

function isTestEnv(): boolean {
  const isMockedFetch = typeof fetch === 'function' && 'mock' in fetch;
  if (isMockedFetch) return false;
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 5500): Promise<unknown | null> {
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
  const json = await fetchJsonWithTimeout(
    `https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(trimmed)}&app_name=SONORA&limit=${limit}`,
    5500
  );
  return json ? parseAudiusClientPayload(json) : [];
}

async function fetchHearthisSearchDirect(trimmed: string, limit: number): Promise<OnlineTrackIpc[]> {
  const json = await fetchJsonWithTimeout(
    `https://api-v2.hearthis.at/search?t=${encodeURIComponent(trimmed)}&page=1&count=${limit}`,
    5500
  );
  return json ? parseHearthisClientPayload(json) : [];
}

async function fetchAudiusTrendingDirect(genre: string, limit: number): Promise<OnlineTrackIpc[]> {
  const params = new URLSearchParams({
    app_name: 'SONORA',
    limit: String(limit),
  });
  if (genre.trim() && genre.trim().toLowerCase() !== 'all') {
    params.set('genre', genre.trim());
  }
  const json = await fetchJsonWithTimeout(
    `https://api.audius.co/v1/tracks/trending?${params.toString()}`,
    5500
  );
  return json ? parseAudiusClientPayload(json) : [];
}

async function fetchHearthisPopularDirect(limit: number): Promise<OnlineTrackIpc[]> {
  const json = await fetchJsonWithTimeout(
    `https://api-v2.hearthis.at/feed/?type=popular&page=1&count=${limit}`,
    5500
  );
  return json ? parseHearthisClientPayload(json) : [];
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
  if (!qNorm) return 0;

  const titleRaw = item.title.toLowerCase();
  const titleNorm = normalizeForRank(item.title);
  const artistNorm = normalizeForRank(item.artistName);
  const albumLower = item.albumTitle.toLowerCase();

  let score = 0;

  if (titleNorm === qNorm) score += 150;
  else if (titleNorm.startsWith(`${qNorm} `) || titleNorm.startsWith(qNorm)) score += 95;
  else if (titleNorm.includes(qNorm)) score += 55;

  if (artistNorm === qNorm) score += 65;
  else if (artistNorm.includes(qNorm)) score += 35;

  const qTokens = qNorm.split(' ').filter((w) => w.length >= 2);
  let matchedTokens = 0;
  for (const tok of qTokens) {
    if (titleNorm.includes(tok) || artistNorm.includes(tok)) matchedTokens += 1;
  }
  if (qTokens.length > 0) {
    score += Math.round((matchedTokens / qTokens.length) * 40);
  }

  // Prefer normal song lengths (1.5 min – 8 min) over 60-minute DJ podcasts when searching a song
  if (item.durationMs >= 90_000 && item.durationMs <= 480_000) {
    score += 22;
  } else if (item.durationMs > 1_200_000 && !qNorm.includes('mix') && !qNorm.includes('set')) {
    score -= 35;
  }

  for (const tag of NON_ORIGINAL_TAGS) {
    if (!qNorm.includes(tag) && (titleRaw.includes(tag) || albumLower.includes(tag))) {
      score -= 85;
      break;
    }
  }

  if (!titleRaw.includes('(') && !titleRaw.includes('[')) {
    score += 12;
  }

  return score;
}

function mergeDedupTracks(lists: OnlineTrackIpc[][], query = ''): OnlineTrackIpc[] {
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const merged: OnlineTrackIpc[] = [];

  for (const list of lists) {
    for (const item of list) {
      if (item.isPreview) continue;
      const normKey = `${item.title.toLowerCase().trim()}::${item.artistName.toLowerCase().trim()}`;
      if (seenIds.has(item.id) || seenKeys.has(normKey)) continue;
      seenIds.add(item.id);
      seenKeys.add(normKey);
      merged.push(item);
    }
  }

  if (query.trim()) {
    return merged
      .map((item, idx) => ({ item, idx, score: scoreTrackRelevance(item, query) }))
      .sort((a, b) => b.score - a.score || a.idx - b.idx)
      .map((x) => x.item);
  }

  return merged;
}

export async function resolveYouTubeForSong(
  _title: string,
  _artist: string
): Promise<YouTubeVideoMatchIpc | null> {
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
    5500
  );
  return json ? parseJamendoClientPayload(json) : [];
}

async function fetchInternetArchiveSearchDirect(query: string, limit = 8): Promise<OnlineTrackIpc[]> {
  if (isTestEnv()) return [];
  const q = query.trim();
  if (!q) return [];
  const lucene = `mediatype:(audio) AND format:(VBR MP3) AND NOT collection:(podcasts OR librivoxaudio OR oldtimeradio) AND (${q})`;
  const params = new URLSearchParams({
    q: lucene,
    'fl[]': 'identifier,title,creator,year',
    'sort[]': 'downloads desc',
    rows: String(Math.min(8, limit)),
    page: '1',
    output: 'json',
  });
  // Append multiple fl[] fields cleanly
  const searchUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(lucene)}&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=year&sort[]=downloads+desc&rows=${Math.min(6, limit)}&page=1&output=json`;
  void params;
  const json = (await fetchJsonWithTimeout(searchUrl, 5000)) as {
    response?: { docs?: Array<Record<string, unknown>> };
  } | null;
  const docs = json?.response?.docs ?? [];
  if (docs.length === 0) return [];

  const resolved = await Promise.all(
    docs.slice(0, 4).map(async (doc): Promise<OnlineTrackIpc | null> => {
      const identifier = String(doc.identifier ?? '').trim();
      if (!identifier) return null;
      const meta = (await fetchJsonWithTimeout(
        `https://archive.org/metadata/${encodeURIComponent(identifier)}`,
        4000
      )) as { files?: Array<Record<string, unknown>> } | null;
      const files = meta?.files ?? [];
      const mp3File = files.find((f) => {
        const name = String(f.name ?? '').toLowerCase();
        const fmt = String(f.format ?? '').toLowerCase();
        return name.endsWith('.mp3') && !name.includes('64kb') && (fmt.includes('mp3') || name.endsWith('.mp3'));
      });
      if (!mp3File) return null;
      const fileName = String(mp3File.name ?? '').trim();
      if (!fileName) return null;
      const durSec = Number(mp3File.length ?? 0);
      const rawCreator = Array.isArray(doc.creator) ? doc.creator[0] : doc.creator;
      const trackTitle =
        String(mp3File.title ?? doc.title ?? fileName.replace(/\.mp3$/i, '')).trim() || 'Untitled';
      const artistName = String(mp3File.artist ?? rawCreator ?? 'Open Archive').trim() || 'Open Archive';

      return {
        id: `ia:${identifier}:${fileName}`,
        providerId: 'internet_archive',
        providerName: 'Archive HQ',
        title: trackTitle,
        artistName,
        albumTitle: String(doc.title ?? 'Archive Audio').trim(),
        durationMs: Number.isFinite(durSec) && durSec > 0 ? Math.round(durSec * 1000) : 0,
        artworkUrl: `https://archive.org/services/img/${encodeURIComponent(identifier)}`,
        streamUrl: `https://archive.org/download/${encodeURIComponent(identifier)}/${encodeURIComponent(fileName).replace(/%2F/gi, '/')}`,
        genre: null,
        downloadable: true,
        isPreview: false,
      };
    })
  );

  return resolved.filter((x): x is OnlineTrackIpc => x !== null);
}

export async function fetchGlobalTrending(genre = '', limit = 20): Promise<OnlineTrackIpc[]> {
  const cacheKey = `${genre.toLowerCase()}:${limit}`;
  const cached = trendingCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.items;
  }

  if (isTestEnv()) return [];

  const [cloud, audius, hearthis] = await Promise.all([
    fetchPersonalCloudFeatured(Math.min(10, limit)),
    fetchAudiusTrendingDirect(genre, limit),
    genre.trim() && genre.trim().toLowerCase() !== 'all'
      ? fetchHearthisSearchDirect(genre.trim(), Math.min(14, limit))
      : fetchHearthisPopularDirect(Math.min(14, limit)),
  ]);

  let combined = mergeDedupTracks([cloud, audius, hearthis]);

  if (combined.length === 0 && tauriClient.isDesktop()) {
    const res = await tauriClient.globalTrendingTracks({
      genre: genre.trim() || undefined,
      limit,
    });
    if (res.ok && res.data.length > 0) {
      combined = mergeDedupTracks([res.data]);
    }
  }

  // Keep Home Trending & Top Picks focused on crisp songs (1-9 min) rather than 30-60 min DJ sets
  const songSized = combined.filter(
    (t) =>
      t.providerId === 'personal_cloud' ||
      t.providerId === 'imported_link' ||
      ((t.durationMs === 0 || (t.durationMs >= 60_000 && t.durationMs <= 540_000)) &&
        !/\b(dj set|live set|podcast|episode|radio show)\b/i.test(t.title))
  );
  if (songSized.length >= 6) {
    combined = songSized;
  }

  if (combined.length > 0) {
    trendingCache.set(cacheKey, { ts: Date.now(), items: combined });
  }
  return combined;
}

/**
 * Multi-provider 100% Full-Length High-Quality Global Music Search (Zero YouTube, Zero 30s Previews):
 * Queries Personal Cloud (OpenSubsonic/Navidrome + Imported Playlist Links) + Audius Open Streaming +
 * Hearthis.at Official API v2 + Internet Archive Open Audio + Jamendo CC concurrently,
 * streaming results progressively in ~220ms and ranking clean song-length matches first.
 */
export async function searchGlobalCatalog(
  query: string,
  limit = 20,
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
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    onPreliminaryResults?.(cached.items);
    return cached.items;
  }

  let latestCloud: OnlineTrackIpc[] = [];
  let latestAudius: OnlineTrackIpc[] = [];
  let latestHearthis: OnlineTrackIpc[] = [];
  let latestJamendo: OnlineTrackIpc[] = [];
  let latestArchive: OnlineTrackIpc[] = [];

  const emitProgress = () => {
    if (signal?.aborted) return;
    const merged = mergeDedupTracks(
      [latestCloud, latestAudius, latestHearthis, latestJamendo, latestArchive],
      trimmed
    );
    if (merged.length > 0) {
      onPreliminaryResults?.(merged);
    }
  };

  const cloudPromise = searchPersonalCloud(trimmed, limit, signal).then((items) => {
    latestCloud = items;
    if (items.length > 0) emitProgress();
    return items;
  });

  const audiusPromise = fetchAudiusSearchDirect(trimmed, limit).then((items) => {
    latestAudius = items;
    if (items.length > 0) emitProgress();
    return items;
  });

  const hearthisPromise = fetchHearthisSearchDirect(trimmed, limit).then((items) => {
    latestHearthis = items;
    if (items.length > 0) emitProgress();
    return items;
  });

  const jamendoPromise = searchJamendoCatalog(trimmed, Math.min(10, limit)).then((items) => {
    latestJamendo = items;
    if (items.length > 0) emitProgress();
    return items;
  });

  const archivePromise = fetchInternetArchiveSearchDirect(trimmed, 6).then((items) => {
    latestArchive = items;
    if (items.length > 0) emitProgress();
    return items;
  });

  const webPromise = Promise.all([
    cloudPromise,
    audiusPromise,
    hearthisPromise,
    jamendoPromise,
    archivePromise,
  ]).then(([cloud, audius, hearthis, jamendo, archive]) =>
    mergeDedupTracks([cloud, audius, hearthis, jamendo, archive], trimmed)
  );

  if (tauriClient.isDesktop()) {
    const rustPromise = tauriClient
      .globalSearchMusic({ query: trimmed, limit })
      .then((res) => (res.ok ? res.data.filter((t) => !t.isPreview && !t.youtubeVideoId) : []))
      .catch(() => [] as OnlineTrackIpc[]);

    const [webItems, rustItems] = await Promise.all([webPromise, rustPromise]);
    const finalMerged = mergeDedupTracks([webItems, rustItems], trimmed);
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
