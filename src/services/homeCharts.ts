import { androidBridge } from '@/services/androidBridge';
import type { OfficialCatalogTrack } from '@/services/itunesCatalog';
import type { ChartRegion } from '@/stores/uiStore';

export const CHART_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const CHART_CACHE_PREFIX = 'sonora.home_charts.v1:';
const BYP_CACHE_PREFIX = 'sonora.home_byp.v1:';

export const CHART_REGIONS: readonly { value: ChartRegion; label: string }[] = [
  { value: 'lk', label: 'Sri Lanka' },
  { value: 'in', label: 'India' },
  { value: 'us', label: 'Global' },
  { value: 'gb', label: 'UK' },
];

export interface ChartAlbum {
  id: string;
  collectionId: string;
  title: string;
  artist: string;
  releaseDate: string;
  genre: string | null;
  artworkUrl: string | null;
  trackCount: number | null;
}

export interface ChartSong {
  id: string;
  collectionId: string | null;
  title: string;
  artist: string;
  album: string;
  releaseDate: string;
  genre: string | null;
  artworkUrl: string | null;
  durationMs: number;
}

export interface HomeChartsData {
  region: ChartRegion;
  source: string;
  albums: ChartAlbum[];
  songs: ChartSong[];
  fetchedAtMs: number;
  fromCache: boolean;
  blendedWith?: ChartRegion[];
}

export interface AlbumDetailTrack extends OfficialCatalogTrack {
  trackNumber: number;
}

export interface AlbumDetailPayload {
  ok: boolean;
  collection: ChartAlbum | null;
  tracks: AlbumDetailTrack[];
  error?: string;
}

const DJ_OR_FILLER_PATTERNS: RegExp[] = [
  /\bdj\b/i,
  /\bnon[\s-]?stop\b/i,
  /\bmixtape\b/i,
  /\bmashup\b/i,
  /\bmegamix\b/i,
  /\bbootleg\b/i,
  /\bnightcore\b/i,
  /\bslowed\b/i,
  /\breverb\b/i,
  /\bsped\s*up\b/i,
  /\b8d\b/i,
  /\bkaraoke\b/i,
  /\bringtone\b/i,
  /\binstrumental\s+cover\b/i,
  /\btribute\b/i,
  /\bvarious\s+artists\b/i,
];

export function upgradeAppleArtwork600(raw?: string | null): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed || trimmed === 'null') return null;
  return trimmed
    .replace(/\d{2,4}x\d{2,4}bb/g, '600x600bb')
    .replace(/\d{2,4}x\d{2,4}(?=\.(?:jpg|jpeg|png|webp))/i, '600x600');
}

export function isDjOrFillerEntry(title: string, artist: string): boolean {
  const combined = `${title} ${artist}`;
  return DJ_OR_FILLER_PATTERNS.some((re) => re.test(combined));
}

function normKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function primaryArtistKey(artist: string): string {
  return normKey(artist.split(/[,&]|feat\.?|ft\.?/i)[0] ?? artist);
}

/**
 * Filters DJ mixes/remixes (when enabled), removes duplicates, and reorders so
 * consecutive entries from the same artist never exceed `maxConsecutiveArtist`.
 */
export function curateChartList<T extends { id: string; title: string; artist: string }>(
  items: T[],
  hideDjRemixes: boolean,
  maxConsecutiveArtist = 2
): T[] {
  const seen = new Set<string>();
  const filtered: T[] = [];
  for (const item of items) {
    if (!item.title.trim()) continue;
    if (hideDjRemixes && isDjOrFillerEntry(item.title, item.artist)) continue;
    const dedupeKey = `${normKey(item.title)}::${primaryArtistKey(item.artist)}`;
    if (seen.has(dedupeKey) || seen.has(`id:${item.id}`)) continue;
    seen.add(dedupeKey);
    seen.add(`id:${item.id}`);
    filtered.push(item);
  }

  // Defer items that would exceed consecutive artist cap
  const ordered: T[] = [];
  const deferred: T[] = [];
  const pushWithCap = (entry: T): boolean => {
    const len = ordered.length;
    if (len >= maxConsecutiveArtist) {
      const aKey = primaryArtistKey(entry.artist);
      let sameRun = 0;
      for (let i = len - 1; i >= len - maxConsecutiveArtist; i--) {
        if (primaryArtistKey(ordered[i]!.artist) === aKey) sameRun += 1;
      }
      if (sameRun >= maxConsecutiveArtist) return false;
    }
    ordered.push(entry);
    return true;
  };

  for (const item of filtered) {
    if (!pushWithCap(item)) {
      deferred.push(item);
    }
  }
  for (const item of deferred) {
    if (!pushWithCap(item)) {
      ordered.push(item);
    }
  }
  return ordered;
}

function extractAlbumId(href: string): string | null {
  const m = /\/album\/[^/]+\/(\d+)/.exec(href) ?? /\/id(\d+)/.exec(href);
  return m?.[1] ?? null;
}

function parseItunesRssAlbumsJson(json: unknown): ChartAlbum[] {
  const entries = (json as { feed?: { entry?: unknown[] } })?.feed?.entry;
  if (!Array.isArray(entries)) return [];
  const out: ChartAlbum[] = [];
  for (const raw of entries) {
    const e = raw as Record<string, unknown>;
    const title = String((e['im:name'] as { label?: unknown } | undefined)?.label ?? '').trim();
    const artist = String((e['im:artist'] as { label?: unknown } | undefined)?.label ?? '').trim();
    const idObj = e.id as { attributes?: { 'im:id'?: unknown } } | undefined;
    const id = String(idObj?.attributes?.['im:id'] ?? '').trim();
    if (!id || !title) continue;
    const images = Array.isArray(e['im:image']) ? (e['im:image'] as { label?: unknown }[]) : [];
    const biggest = images[images.length - 1]?.label;
    const genre =
      ((e.category as { attributes?: { label?: unknown } } | undefined)?.attributes?.label as
        | string
        | undefined) ?? null;
    const rel = String((e['im:releaseDate'] as { label?: unknown } | undefined)?.label ?? '');
    const countRaw = Number((e['im:itemCount'] as { label?: unknown } | undefined)?.label ?? 0);
    out.push({
      id,
      collectionId: id,
      title,
      artist: artist || 'Unknown Artist',
      releaseDate: rel,
      genre,
      artworkUrl: upgradeAppleArtwork600(typeof biggest === 'string' ? biggest : null),
      trackCount: Number.isFinite(countRaw) && countRaw > 0 ? countRaw : null,
    });
  }
  return out;
}

function parseItunesRssSongsJson(json: unknown): ChartSong[] {
  const entries = (json as { feed?: { entry?: unknown[] } })?.feed?.entry;
  if (!Array.isArray(entries)) return [];
  const out: ChartSong[] = [];
  for (const raw of entries) {
    const e = raw as Record<string, unknown>;
    const title = String((e['im:name'] as { label?: unknown } | undefined)?.label ?? '').trim();
    const artist = String((e['im:artist'] as { label?: unknown } | undefined)?.label ?? '').trim();
    const idObj = e.id as { attributes?: { 'im:id'?: unknown } } | undefined;
    const rawId = String(idObj?.attributes?.['im:id'] ?? '').trim();
    if (!rawId || !title) continue;
    const images = Array.isArray(e['im:image']) ? (e['im:image'] as { label?: unknown }[]) : [];
    const biggest = images[images.length - 1]?.label;
    const colObj = e['im:collection'] as
      | { 'im:name'?: { label?: unknown }; link?: { attributes?: { href?: unknown } } }
      | undefined;
    const albumTitle = String(colObj?.['im:name']?.label ?? title).trim() || title;
    const colHref = String(colObj?.link?.attributes?.href ?? '');
    const genre =
      ((e.category as { attributes?: { label?: unknown } } | undefined)?.attributes?.label as
        | string
        | undefined) ?? null;
    const rel = String((e['im:releaseDate'] as { label?: unknown } | undefined)?.label ?? '');
    out.push({
      id: `itunes:${rawId}`,
      collectionId: extractAlbumId(colHref),
      title,
      artist: artist || 'Unknown Artist',
      album: albumTitle,
      releaseDate: rel,
      genre,
      artworkUrl: upgradeAppleArtwork600(typeof biggest === 'string' ? biggest : null),
      durationMs: 0,
    });
  }
  return out;
}

let chartSeq = 0;

async function fetchRawRegionChart(
  region: ChartRegion,
  signal?: AbortSignal
): Promise<{ ok: boolean; source: string; albums: ChartAlbum[]; songs: ChartSong[] }> {
  if (androidBridge.isAndroid()) {
    const requestId = `charts-${Date.now()}-${++chartSeq}`;
    const nativeRes = await new Promise<{
      ok: boolean;
      source: string;
      albums: ChartAlbum[];
      songs: ChartSong[];
    } | null>((resolve) => {
      let settled = false;
      const cleanup = () => {
        window.removeEventListener('sonora:android-apple-charts', onEvent);
        window.clearTimeout(timer);
      };
      const onEvent = (evt: Event) => {
        const detail = (
          evt as CustomEvent<{
            requestId?: string;
            ok?: boolean;
            source?: string;
            albums?: ChartAlbum[];
            songs?: ChartSong[];
          }>
        ).detail;
        if (!detail || detail.requestId !== requestId || settled) return;
        settled = true;
        cleanup();
        resolve({
          ok: Boolean(detail.ok),
          source: detail.source ?? 'apple-rss-v2',
          albums: Array.isArray(detail.albums)
            ? detail.albums.map((a) => ({ ...a, artworkUrl: upgradeAppleArtwork600(a.artworkUrl) }))
            : [],
          songs: Array.isArray(detail.songs)
            ? detail.songs.map((s) => ({ ...s, artworkUrl: upgradeAppleArtwork600(s.artworkUrl) }))
            : [],
        });
      };
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanup();
          resolve(null);
        }
      }, 15_000);
      window.addEventListener('sonora:android-apple-charts', onEvent);
      try {
        const dispatched = androidBridge.fetchAppleCharts(requestId, region);
        if (!dispatched) {
          settled = true;
          cleanup();
          resolve(null);
        }
      } catch {
        if (!settled) {
          settled = true;
          cleanup();
          resolve(null);
        }
      }
    });
    if (nativeRes && nativeRes.ok) return nativeRes;
  }

  // Browser / desktop CORS-friendly Apple iTunes RSS JSON feed
  try {
    const [albResp, sngResp] = await Promise.all([
      fetch(`https://itunes.apple.com/${region}/rss/topalbums/limit=25/json`, { signal }),
      fetch(`https://itunes.apple.com/${region}/rss/topsongs/limit=25/json`, { signal }),
    ]);
    const albums = albResp.ok ? parseItunesRssAlbumsJson(await albResp.json()) : [];
    const songs = sngResp.ok ? parseItunesRssSongsJson(await sngResp.json()) : [];
    return {
      ok: albums.length > 0 || songs.length > 0,
      source: 'itunes-rss',
      albums,
      songs,
    };
  } catch {
    return { ok: false, source: 'error', albums: [], songs: [] };
  }
}

function readCachedCharts(key: string): HomeChartsData | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as HomeChartsData;
    if (!parsed || typeof parsed.fetchedAtMs !== 'number') return null;
    if (Date.now() - parsed.fetchedAtMs > CHART_CACHE_TTL_MS) return null;
    return { ...parsed, fromCache: true };
  } catch {
    return null;
  }
}

function writeCachedCharts(key: string, data: HomeChartsData): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify({ ...data, fromCache: false }));
  } catch {
    // ignore quota errors
  }
}

export async function fetchHomeCharts(
  region: ChartRegion,
  hideDjRemixes: boolean,
  forceRefresh = false,
  signal?: AbortSignal
): Promise<HomeChartsData> {
  const cacheKey = `${CHART_CACHE_PREFIX}${region}:${hideDjRemixes ? 'clean' : 'all'}`;
  if (!forceRefresh) {
    const cached = readCachedCharts(cacheKey);
    if (cached && (cached.albums.length > 0 || cached.songs.length > 0)) {
      return cached;
    }
  }

  const primary = await fetchRawRegionChart(region, signal);
  let albums = curateChartList(primary.albums, hideDjRemixes, 2);
  let songs = curateChartList(primary.songs, hideDjRemixes, 2);
  const blendedWith: ChartRegion[] = [];

  // Thin-Region Smart Blend: supplement regions with fewer than 10 clean albums or songs
  if (albums.length < 10 || songs.length < 10) {
    const fallbacks: ChartRegion[] = (['in', 'us'] as ChartRegion[]).filter((cc) => cc !== region);
    for (const fb of fallbacks) {
      if (albums.length >= 10 && songs.length >= 10) break;
      const extra = await fetchRawRegionChart(fb, signal);
      if (!extra.ok) continue;
      blendedWith.push(fb);
      if (albums.length < 10) {
        albums = curateChartList([...albums, ...extra.albums], hideDjRemixes, 2);
      }
      if (songs.length < 10) {
        songs = curateChartList([...songs, ...extra.songs], hideDjRemixes, 2);
      }
    }
  }

  const result: HomeChartsData = {
    region,
    source: primary.source,
    albums: albums.slice(0, 20),
    songs: songs.slice(0, 20),
    fetchedAtMs: Date.now(),
    fromCache: false,
    blendedWith: blendedWith.length > 0 ? blendedWith : undefined,
  };

  if (result.albums.length > 0 || result.songs.length > 0) {
    writeCachedCharts(cacheKey, result);
  }
  return result;
}

export async function fetchBecauseYouPlayed(
  topArtists: string[],
  hideDjRemixes: boolean,
  signal?: AbortSignal
): Promise<ChartAlbum[]> {
  const cleanArtists = topArtists
    .map((a) => a.trim())
    .filter((a) => a && a.toLowerCase() !== 'unknown artist')
    .slice(0, 3);
  if (cleanArtists.length === 0) return [];

  const cacheKey = `${BYP_CACHE_PREFIX}${normKey(cleanArtists.join('|'))}:${hideDjRemixes ? 'clean' : 'all'}`;
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(cacheKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { fetchedAtMs: number; albums: ChartAlbum[] };
        if (Date.now() - parsed.fetchedAtMs < CHART_CACHE_TTL_MS && Array.isArray(parsed.albums)) {
          return parsed.albums;
        }
      }
    } catch {
      // ignore
    }
  }

  const collected: ChartAlbum[] = [];
  await Promise.all(
    cleanArtists.map(async (artist) => {
      try {
        const resp = await fetch(
          `https://itunes.apple.com/search?term=${encodeURIComponent(artist)}&entity=album&limit=8`,
          { signal }
        );
        if (!resp.ok) return;
        const json = (await resp.json()) as { results?: Record<string, unknown>[] };
        for (const item of json.results ?? []) {
          const id = String(item.collectionId ?? '').trim();
          const title = String(item.collectionName ?? '').trim();
          const itemArtist = String(item.artistName ?? artist).trim();
          if (!id || !title) continue;
          collected.push({
            id,
            collectionId: id,
            title,
            artist: itemArtist,
            releaseDate: String(item.releaseDate ?? ''),
            genre: typeof item.primaryGenreName === 'string' ? item.primaryGenreName : null,
            artworkUrl: upgradeAppleArtwork600(
              typeof item.artworkUrl100 === 'string' ? item.artworkUrl100 : null
            ),
            trackCount: typeof item.trackCount === 'number' ? item.trackCount : null,
          });
        }
      } catch {
        // ignore individual artist lookup failures
      }
    })
  );

  const curated = curateChartList(collected, hideDjRemixes, 2).slice(0, 12);
  if (curated.length > 0 && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        cacheKey,
        JSON.stringify({ fetchedAtMs: Date.now(), albums: curated })
      );
    } catch {
      // ignore
    }
  }
  return curated;
}

export async function fetchOfficialAlbumDetail(
  collectionId: string,
  fallback?: Partial<ChartAlbum>
): Promise<AlbumDetailPayload> {
  const cleanId = collectionId.replace(/[^0-9]/g, '');
  if (!cleanId) {
    return { ok: false, collection: null, tracks: [], error: 'Invalid album ID.' };
  }

  if (androidBridge.isAndroid()) {
    const requestId = `alblook-${Date.now()}-${++chartSeq}`;
    const nativeRes = await new Promise<AlbumDetailPayload | null>((resolve) => {
      let settled = false;
      const cleanup = () => {
        window.removeEventListener('sonora:android-album-lookup', onEvent);
        window.clearTimeout(timer);
      };
      const onEvent = (evt: Event) => {
        const detail = (
          evt as CustomEvent<{
            requestId?: string;
            ok?: boolean;
            collection?: ChartAlbum | null;
            tracks?: AlbumDetailTrack[];
            error?: string;
          }>
        ).detail;
        if (!detail || detail.requestId !== requestId || settled) return;
        settled = true;
        cleanup();
        resolve({
          ok: Boolean(detail.ok),
          collection: detail.collection
            ? { ...detail.collection, artworkUrl: upgradeAppleArtwork600(detail.collection.artworkUrl) }
            : (fallback as ChartAlbum) ?? null,
          tracks: Array.isArray(detail.tracks)
            ? detail.tracks.map((t, i) => ({
                ...t,
                artworkUrl: upgradeAppleArtwork600(t.artworkUrl),
                trackNumber: Number(t.trackNumber ?? i + 1),
              }))
            : [],
          error: detail.error,
        });
      };
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanup();
          resolve(null);
        }
      }, 15_000);
      window.addEventListener('sonora:android-album-lookup', onEvent);
      try {
        const dispatched = androidBridge.fetchItunesAlbumLookup(requestId, cleanId);
        if (!dispatched) {
          settled = true;
          cleanup();
          resolve(null);
        }
      } catch {
        if (!settled) {
          settled = true;
          cleanup();
          resolve(null);
        }
      }
    });
    if (nativeRes) return nativeRes;
  }

  try {
    const resp = await fetch(`https://itunes.apple.com/lookup?id=${cleanId}&entity=song`);
    if (!resp.ok) {
      return {
        ok: false,
        collection: null,
        tracks: [],
        error: `iTunes Lookup returned HTTP ${resp.status}`,
      };
    }
    const json = (await resp.json()) as { results?: Record<string, unknown>[] };
    let collection: ChartAlbum | null = null;
    const tracks: AlbumDetailTrack[] = [];
    for (const item of json.results ?? []) {
      if (item.wrapperType === 'collection') {
        collection = {
          id: String(item.collectionId ?? cleanId),
          collectionId: String(item.collectionId ?? cleanId),
          title: String(item.collectionName ?? fallback?.title ?? 'Album'),
          artist: String(item.artistName ?? fallback?.artist ?? 'Unknown Artist'),
          releaseDate: String(item.releaseDate ?? fallback?.releaseDate ?? ''),
          genre: typeof item.primaryGenreName === 'string' ? item.primaryGenreName : fallback?.genre ?? null,
          artworkUrl: upgradeAppleArtwork600(
            typeof item.artworkUrl100 === 'string' ? item.artworkUrl100 : fallback?.artworkUrl
          ),
          trackCount: typeof item.trackCount === 'number' ? item.trackCount : null,
        };
      } else if (item.wrapperType === 'track') {
        const tid = Number(item.trackId ?? 0);
        if (!tid) continue;
        tracks.push({
          id: `itunes:${tid}`,
          title: String(item.trackName ?? 'Untitled'),
          artist: String(item.artistName ?? fallback?.artist ?? 'Unknown Artist'),
          album: String(item.collectionName ?? fallback?.title ?? 'Album'),
          durationMs: Math.max(0, Number(item.trackTimeMillis ?? 0)),
          artworkUrl: upgradeAppleArtwork600(
            typeof item.artworkUrl100 === 'string' ? item.artworkUrl100 : fallback?.artworkUrl
          ),
          releaseYear: String(item.releaseDate ?? '').slice(0, 4)
            ? Number(String(item.releaseDate).slice(0, 4)) || null
            : null,
          genre: typeof item.primaryGenreName === 'string' ? item.primaryGenreName : null,
          previewUrl: typeof item.previewUrl === 'string' ? item.previewUrl : null,
          trackNumber: Number(item.trackNumber ?? tracks.length + 1),
        });
      }
    }
    return {
      ok: true,
      collection: collection ?? (fallback as ChartAlbum) ?? null,
      tracks,
    };
  } catch (err) {
    return {
      ok: false,
      collection: null,
      tracks: [],
      error: err instanceof Error ? err.message : 'Unable to load album details.',
    };
  }
}

export function getHomeChartsCacheBytes(): number {
  if (typeof window === 'undefined') return 0;
  let total = 0;
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && (k.startsWith(CHART_CACHE_PREFIX) || k.startsWith(BYP_CACHE_PREFIX))) {
        total += (window.localStorage.getItem(k) ?? '').length;
      }
    }
  } catch {
    return 0;
  }
  return total;
}

export function clearHomeChartsCache(): void {
  if (typeof window === 'undefined') return;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && (k.startsWith(CHART_CACHE_PREFIX) || k.startsWith(BYP_CACHE_PREFIX))) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
}
