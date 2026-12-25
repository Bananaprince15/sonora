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
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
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

  // Browser fallback when an official YouTube Data API v3 key is configured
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
      const resp = await fetch(`https://www.googleapis.com/youtube/v3/search?${params.toString()}`);
      if (resp.ok) {
        const json = (await resp.json()) as {
          items?: Array<{ id?: { videoId?: string }; snippet?: { title?: string; channelTitle?: string } }>;
        };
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
    return res.ok ? res.data : [];
  }

  try {
    const params = new URLSearchParams({
      client_id: clientId,
      format: 'json',
      limit: String(limit),
      audioformat: 'mp32',
      order: 'popularity_total',
    });
    if (query.trim()) params.set('namesearch', query.trim());
    const resp = await fetch(`https://api.jamendo.com/v3.0/tracks/?${params.toString()}`);
    if (!resp.ok) return [];
    return parseJamendoClientPayload(await resp.json());
  } catch {
    return [];
  }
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

  const jamendoPromise = searchJamendoCatalog(trimmed, Math.min(10, limit));

  if (tauriClient.isDesktop()) {
    const [res, jamendo] = await Promise.all([
      tauriClient.globalSearchMusic({ query: trimmed, limit }),
      jamendoPromise,
    ]);
    const main = res.ok ? res.data : [];
    return [...jamendo, ...main];
  }

  if (isTestEnv()) return [];

  const [audius, jamendo, itunes] = await Promise.all([
    fetch(
      `https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(trimmed)}&app_name=SONORA&limit=${limit}`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j ? parseAudiusClientPayload(j) : []))
      .catch(() => [] as OnlineTrackIpc[]),
    jamendoPromise,
    fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(trimmed)}&media=music&entity=song&limit=${limit}`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j ? parseItunesClientPayload(j) : []))
      .catch(() => [] as OnlineTrackIpc[]),
  ]);

  // If YouTube Data API v3 key is configured in browser mode, upgrade top 3 catalog hits immediately
  if (getStoredYouTubeApiKey() && itunes.length > 0) {
    const top = itunes.slice(0, 3);
    await Promise.all(
      top.map(async (item) => {
        const yt = await resolveYouTubeForSong(item.title, item.artistName);
        if (yt) {
          item.providerId = 'youtube';
          item.providerName = 'YouTube Official';
          item.durationMs = item.fullDurationMs ?? item.durationMs;
          item.streamUrl = `youtube://${yt.videoId}`;
          item.youtubeVideoId = yt.videoId;
          item.youtubeCandidates = yt.candidates;
          item.isPreview = false;
        }
      })
    );
  }

  const upgraded = itunes.filter((t) => !t.isPreview);
  const previews = itunes.filter((t) => t.isPreview);
  return [...upgraded, ...audius, ...jamendo, ...previews];
}
