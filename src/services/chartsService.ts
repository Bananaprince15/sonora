import { fetchGlobalTrending, onlineTrackToDomain } from '@/services/globalMusic';
import type { Track } from '@/types/domain';
import type { OnlineTrackIpc } from '@/types/ipc';

export type ChartRegion = 'us' | 'lk' | 'gb' | 'in' | 'jp' | 'kr';

export interface ChartRegionOption {
  id: ChartRegion;
  label: string;
  title: string;
}

export const CHART_REGIONS: ChartRegionOption[] = [
  { id: 'us', label: 'Global', title: 'Top 100 Global' },
  { id: 'lk', label: 'Sri Lanka', title: 'Top 100 Sri Lanka' },
  { id: 'gb', label: 'UK', title: 'Top 100 United Kingdom' },
  { id: 'in', label: 'India', title: 'Top 100 India' },
  { id: 'jp', label: 'Japan', title: 'Top 100 Japan' },
  { id: 'kr', label: 'Korea', title: 'Top 100 South Korea' },
];

export interface ChartSong {
  rank: number;
  id: string;
  title: string;
  artistName: string;
  albumTitle: string;
  genre: string | null;
  artworkThumb: string | null;
  artworkLarge: string | null;
  streamUrl: string;
  durationMs: number;
  isPreview: boolean;
  providerId: string;
}

export interface ChartAlbum {
  rank: number;
  id: string;
  title: string;
  artistName: string;
  genre: string | null;
  releaseDate: string | null;
  trackCount: number;
  artworkThumb: string | null;
  artworkLarge: string | null;
}

const songsCache = new Map<string, { ts: number; items: ChartSong[] }>();
const albumsCache = new Map<string, { ts: number; items: ChartAlbum[] }>();
const CHART_TTL_MS = 10 * 60 * 1000;

function isTestEnv(): boolean {
  const isMockedFetch = typeof fetch === 'function' && 'mock' in fetch;
  if (isMockedFetch) return false;
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
}

function getLabel(field: unknown): string {
  if (!field || typeof field !== 'object') return '';
  const val = (field as { label?: unknown }).label;
  return typeof val === 'string' ? val.trim() : '';
}

function pickItunesImages(images: unknown): { thumb: string | null; large: string | null } {
  if (!Array.isArray(images) || images.length === 0) return { thumb: null, large: null };
  const last = images[images.length - 1];
  const baseUrl = getLabel(last);
  if (!baseUrl) return { thumb: null, large: null };
  // Use crisp 200x200bb for fast list/card loading and 600x600bb for full-screen Now Playing
  const thumb = baseUrl.replace(/\d+x\d+bb/, '200x200bb');
  const large = baseUrl.replace(/\d+x\d+bb/, '600x600bb');
  return { thumb, large };
}

function extractAudioEnclosure(linkField: unknown): { url: string; durationMs: number } {
  const links = Array.isArray(linkField) ? linkField : linkField ? [linkField] : [];
  for (const item of links) {
    const attrs = (item as { attributes?: Record<string, unknown> })?.attributes;
    if (!attrs) continue;
    const href = typeof attrs.href === 'string' ? attrs.href : '';
    const type = typeof attrs.type === 'string' ? attrs.type : '';
    if (href.startsWith('https://') && (type.startsWith('audio/') || attrs.rel === 'enclosure')) {
      const durNode = (item as { 'im:duration'?: { label?: string } })['im:duration'];
      const durMs = Number(durNode?.label ?? 30_000) || 30_000;
      return { url: href, durationMs: durMs };
    }
  }
  return { url: '', durationMs: 30_000 };
}

async function fetchWithTimeout(url: string, timeoutMs = 5500): Promise<unknown | null> {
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

export function chartSongToDomain(song: ChartSong): Track {
  return {
    id: song.id,
    providerId: song.providerId,
    title: song.title,
    artistName: song.artistName,
    albumTitle: song.albumTitle,
    discNumber: 1,
    durationMs: song.durationMs,
    fullDurationMs: song.durationMs,
    genre: song.genre,
    codec: song.isPreview ? 'aac-preview' : 'mp3',
    bitrateKbps: song.isPreview ? 256 : 320,
    artworkPath: song.artworkLarge ?? song.artworkThumb,
    sourceUri: song.streamUrl,
    isPreview: song.isPreview,
    previewFallbackUri: song.isPreview ? song.streamUrl : null,
    liked: false,
    playCount: 0,
    dateAdded: new Date().toISOString(),
  };
}

/**
 * Fetches real Top 100 Songs from the official iTunes RSS Charts endpoint for any region.
 * Single fast JSON request (~200-350ms), cached in memory for 10 minutes.
 */
export async function fetchTop100Songs(region: ChartRegion = 'us', limit = 100): Promise<ChartSong[]> {
  const key = `${region}:${limit}`;
  const cached = songsCache.get(key);
  if (cached && Date.now() - cached.ts < CHART_TTL_MS) {
    return cached.items;
  }
  if (isTestEnv()) return [];

  const capped = Math.max(10, Math.min(100, limit));
  const json = (await fetchWithTimeout(
    `https://itunes.apple.com/${region}/rss/topsongs/limit=${capped}/json`,
    5500
  )) as { feed?: { entry?: Array<Record<string, unknown>> } } | null;

  const entries = json?.feed?.entry ?? [];
  const items: ChartSong[] = [];

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry) continue;
    const audio = extractAudioEnclosure(entry.link);
    if (!audio.url) continue;
    const idAttrs = (entry.id as { attributes?: Record<string, string> })?.attributes;
    const rawId = idAttrs?.['im:id'] ?? String(i + 1);
    const title = getLabel(entry['im:name']) || 'Untitled';
    const artistName = getLabel(entry['im:artist']) || 'Unknown Artist';
    const collection = (entry['im:collection'] as { 'im:name'?: unknown })?.['im:name'];
    const albumTitle = getLabel(collection) || 'Single';
    const genre =
      ((entry.category as { attributes?: Record<string, string> })?.attributes?.label ?? '').trim() ||
      null;
    const { thumb, large } = pickItunesImages(entry['im:image']);

    items.push({
      rank: items.length + 1,
      id: `chart:${region}:${rawId}`,
      title,
      artistName,
      albumTitle,
      genre,
      artworkThumb: thumb,
      artworkLarge: large,
      streamUrl: audio.url,
      durationMs: audio.durationMs,
      isPreview: true,
      providerId: 'itunes_chart',
    });
  }

  if (items.length > 0) {
    songsCache.set(key, { ts: Date.now(), items });
  }
  return items;
}

/**
 * Fetches real Top 50 Albums from the official iTunes RSS Charts endpoint for any region.
 */
export async function fetchTopAlbums(region: ChartRegion = 'us', limit = 50): Promise<ChartAlbum[]> {
  const key = `${region}:${limit}`;
  const cached = albumsCache.get(key);
  if (cached && Date.now() - cached.ts < CHART_TTL_MS) {
    return cached.items;
  }
  if (isTestEnv()) return [];

  const capped = Math.max(10, Math.min(50, limit));
  const json = (await fetchWithTimeout(
    `https://itunes.apple.com/${region}/rss/topalbums/limit=${capped}/json`,
    5500
  )) as { feed?: { entry?: Array<Record<string, unknown>> } } | null;

  const entries = json?.feed?.entry ?? [];
  const items: ChartAlbum[] = [];

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry) continue;
    const idAttrs = (entry.id as { attributes?: Record<string, string> })?.attributes;
    const rawId = idAttrs?.['im:id'] ?? String(i + 1);
    const title = getLabel(entry['im:name']) || 'Untitled Album';
    const artistName = getLabel(entry['im:artist']) || 'Unknown Artist';
    const genre =
      ((entry.category as { attributes?: Record<string, string> })?.attributes?.label ?? '').trim() ||
      null;
    const releaseDate =
      ((entry['im:releaseDate'] as { attributes?: Record<string, string> })?.attributes?.label ?? '').trim() ||
      null;
    const trackCount = Number(getLabel(entry['im:itemCount']) || 0) || 0;
    const { thumb, large } = pickItunesImages(entry['im:image']);

    items.push({
      rank: items.length + 1,
      id: `chart-album:${region}:${rawId}`,
      title,
      artistName,
      genre,
      releaseDate,
      trackCount,
      artworkThumb: thumb,
      artworkLarge: large,
    });
  }

  if (items.length > 0) {
    albumsCache.set(key, { ts: Date.now(), items });
  }
  return items;
}

/**
 * Fetches full-length audio-only trending tracks from Audius (320kbps MP3, background-safe).
 */
export async function fetchFullLengthChart(genre = '', limit = 30): Promise<Track[]> {
  const raw: OnlineTrackIpc[] = await fetchGlobalTrending(genre, limit);
  return raw.map(onlineTrackToDomain);
}
