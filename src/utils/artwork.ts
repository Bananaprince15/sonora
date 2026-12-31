import { convertFileSrc } from '@tauri-apps/api/core';
import { tauriClient } from '@/services/tauriClient';

export type ArtworkSizeHint = 'thumb' | 'card' | 'full';
export type ArtworkSlot = 'thumb' | 'card' | 'full' | 'hero' | 'heroFallback';

const HQ_ART_CACHE_KEY = 'sonora.hq_art.v1';
const hqArtMemory = new Map<string, string>();
let hqArtHydrated = false;
const MAX_CONCURRENT_ARTWORK_UPGRADES = 3;
let activeArtworkUpgrades = 0;
const artworkUpgradeQueue: Array<() => void> = [];
let artworkScrollPaused = false;
let artworkScrollQuietTimer: ReturnType<typeof setTimeout> | null = null;

/** Mark scrolling active to pause background iTunes artwork upgrade fetches briefly. */
export function notifyArtworkScrollActivity(): void {
  artworkScrollPaused = true;
  if (artworkScrollQuietTimer !== null) {
    clearTimeout(artworkScrollQuietTimer);
  }
  artworkScrollQuietTimer = setTimeout(() => {
    artworkScrollPaused = false;
    artworkScrollQuietTimer = null;
    drainArtworkQueue();
  }, 180);
}

export function isArtworkScrollPaused(): boolean {
  return artworkScrollPaused;
}

function drainArtworkQueue(): void {
  while (
    activeArtworkUpgrades < MAX_CONCURRENT_ARTWORK_UPGRADES &&
    !artworkScrollPaused &&
    artworkUpgradeQueue.length > 0
  ) {
    const next = artworkUpgradeQueue.shift();
    next?.();
  }
}

function withArtworkUpgradeSlot<T>(task: () => Promise<T>, bypassScrollPause: boolean): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      activeArtworkUpgrades += 1;
      task()
        .then(resolve, reject)
        .finally(() => {
          activeArtworkUpgrades = Math.max(0, activeArtworkUpgrades - 1);
          drainArtworkQueue();
        });
    };
    if (
      activeArtworkUpgrades < MAX_CONCURRENT_ARTWORK_UPGRADES &&
      (bypassScrollPause || !artworkScrollPaused)
    ) {
      run();
    } else {
      artworkUpgradeQueue.push(run);
    }
  });
}

function hydrateHqArtCache(): void {
  if (hqArtHydrated || typeof window === 'undefined') return;
  hqArtHydrated = true;
  try {
    const raw = window.localStorage.getItem(HQ_ART_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, string>;
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string') hqArtMemory.set(k, v);
    }
  } catch {
    // ignore storage errors
  }
}

function persistHqArtCache(): void {
  if (typeof window === 'undefined') return;
  try {
    const obj: Record<string, string> = {};
    let count = 0;
    for (const [k, v] of hqArtMemory.entries()) {
      obj[k] = v;
      if (++count >= 200) break;
    }
    window.localStorage.setItem(HQ_ART_CACHE_KEY, JSON.stringify(obj));
  } catch {
    // ignore quota errors
  }
}

function cleanLookupText(raw: string): string {
  return raw
    .replace(
      /\s*[([](?:feat\.?|ft\.?|featuring|explicit|clean|remaster(?:ed)?|deluxe|bonus|official|30s preview|remix|audio|video|hd|4k)[^\])]*[\])]/gi,
      ''
    )
    .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.+$/i, '')
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractPrimaryArtist(raw: string): string {
  const cleaned = cleanLookupText(raw);
  const first = cleaned.split(/\s*(?:,|&|\bx\b)\s*/i)[0]?.trim();
  return first && first.length >= 2 ? first : cleaned;
}

const YT_HOST_REGEX = /(?:i\.ytimg\.com|img\.youtube\.com|yt3\.ggpht\.com)/i;
const YT_VIDEO_ID_REGEX = /https?:\/\/(?:i\.ytimg\.com|img\.youtube\.com)\/vi(?:_webp)?\/([^/?#]+)\//i;
const YT_VARIANT_REGEX = /(\/vi(?:_webp)?\/[^/?#]+\/)[^/?#]+/i;
const YT_LETTERBOX_REGEX = /\/vi(?:_webp)?\/[^/?#]+\/(?:hqdefault|sddefault|mqdefault|default)\.(?:jpg|webp)/i;
const APPLE_DIM_BB_REGEX = /\d{2,4}x\d{2,4}bb/;
const APPLE_DIM_PLAIN_REGEX = /\d{2,4}x\d{2,4}(?=\.(?:jpg|jpeg|png|webp))/i;
const SUBSONIC_SIZE_REGEX = /([?&]size=)\d+/i;

function isJsdomEnv(): boolean {
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
}

/**
 * Centralized high-resolution album artwork URL resolver mirrored with native `ArtworkUrlResolver.kt`.
 * - Apple/iTunes `mzstatic.com`: hero/full -> `1000x1000bb`, heroFallback -> `600x600bb`, card -> `400x400bb`, thumb -> `200x200bb`.
 * - OpenSubsonic `/rest/getCoverArt`: hero/full/heroFallback -> `size=1000`, card -> `size=400`, thumb -> `size=200`.
 * - YouTube thumbnails: descending `maxresdefault.jpg` -> `sddefault.jpg` -> `hqdefault.jpg` with 4:3 letterbox detection.
 */
export const ArtworkUrlResolver = {
  isYouTubeThumbnail(url?: string | null): boolean {
    if (!url) return false;
    return YT_HOST_REGEX.test(url);
  },

  isLetterboxedYouTubeUrl(url?: string | null): boolean {
    if (!url) return false;
    if (!/i\.ytimg\.com|img\.youtube\.com/i.test(url)) return false;
    return YT_LETTERBOX_REGEX.test(url);
  },

  getYouTubeCandidates(url?: string | null): string[] {
    if (!url) return [];
    const trimmed = url.trim();
    const match = YT_VIDEO_ID_REGEX.exec(trimmed);
    const videoId = match?.[1];
    if (!videoId) return [trimmed];
    return [
      `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
      `https://i.ytimg.com/vi/${videoId}/sddefault.jpg`,
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    ];
  },

  resolve(rawUrl: string | null | undefined, slot: ArtworkSlot = 'card'): string | null {
    if (!rawUrl) return null;
    const trimmed = rawUrl.trim();
    if (!trimmed) return null;

    if (
      trimmed.startsWith('data:') ||
      trimmed.startsWith('blob:') ||
      trimmed.startsWith('asset:')
    ) {
      return trimmed;
    }

    if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
      if (tauriClient.isDesktop()) {
        try {
          return convertFileSrc(trimmed);
        } catch {
          return trimmed;
        }
      }
      return trimmed;
    }

    const lower = trimmed.toLowerCase();
    if (lower.includes('mzstatic.com')) {
      const appleDim =
        slot === 'hero' || slot === 'full'
          ? '1000x1000bb'
          : slot === 'heroFallback'
            ? '600x600bb'
            : slot === 'card'
              ? '400x400bb'
              : '200x200bb';
      if (APPLE_DIM_BB_REGEX.test(trimmed)) {
        return trimmed.replace(APPLE_DIM_BB_REGEX, appleDim);
      }
      if (APPLE_DIM_PLAIN_REGEX.test(trimmed)) {
        return trimmed.replace(APPLE_DIM_PLAIN_REGEX, appleDim.replace(/bb$/, ''));
      }
      return trimmed;
    }

    if (lower.includes('/rest/getcoverart')) {
      const targetSize =
        slot === 'hero' || slot === 'full' || slot === 'heroFallback'
          ? 1000
          : slot === 'card'
            ? 400
            : 200;
      if (SUBSONIC_SIZE_REGEX.test(trimmed)) {
        return trimmed.replace(SUBSONIC_SIZE_REGEX, `$1${targetSize}`);
      }
      const sep = trimmed.includes('?') ? '&' : '?';
      return `${trimmed}${sep}size=${targetSize}`;
    }

    if (lower.includes('i.ytimg.com') || lower.includes('img.youtube.com')) {
      if (YT_VARIANT_REGEX.test(trimmed)) {
        const variant = slot === 'thumb' ? 'hqdefault.jpg' : 'maxresdefault.jpg';
        return trimmed.replace(YT_VARIANT_REGEX, `$1${variant}`);
      }
      return trimmed;
    }

    if (lower.includes('img.hearthis.at')) {
      return slot === 'thumb'
        ? trimmed.replace('w500_h500', 'w200_h200')
        : trimmed.replace('w200_h200', 'w500_h500');
    }

    if (slot === 'thumb' && lower.includes('/1000x1000.')) {
      return trimmed.replace('/1000x1000.', '/200x200.');
    }
    if (slot === 'card' && lower.includes('/1000x1000.')) {
      return trimmed.replace('/1000x1000.', '/400x400.');
    }

    return trimmed;
  },

  getFallbackCandidates(rawUrl: string | null | undefined, slot: ArtworkSlot): string[] {
    if (!rawUrl) return [];
    const primary = ArtworkUrlResolver.resolve(rawUrl, slot);
    const list: string[] = [];
    const pushUnique = (u: string | null | undefined) => {
      if (u && !list.includes(u)) list.push(u);
    };
    pushUnique(primary);
    if (rawUrl.toLowerCase().includes('mzstatic.com') && (slot === 'hero' || slot === 'full')) {
      pushUnique(ArtworkUrlResolver.resolve(rawUrl, 'heroFallback'));
      pushUnique(ArtworkUrlResolver.resolve(rawUrl, 'card'));
    }
    if (ArtworkUrlResolver.isYouTubeThumbnail(rawUrl)) {
      for (const c of ArtworkUrlResolver.getYouTubeCandidates(rawUrl)) {
        pushUnique(c);
      }
    }
    pushUnique(rawUrl.trim());
    return list;
  },

  async lookupOfficialSquareArtwork(
    canonicalId: string,
    title: string,
    artist: string
  ): Promise<string | null> {
    hydrateHqArtCache();
    const key = canonicalId.trim();
    if (!key) return null;
    if (hqArtMemory.has(key)) {
      const hit = hqArtMemory.get(key) ?? '';
      return hit || null;
    }

    const isMockedFetch = typeof fetch === 'function' && 'mock' in fetch;
    if (isJsdomEnv() && !isMockedFetch) {
      return null;
    }

    const cleanTitle = cleanLookupText(title);
    const primaryArtist = extractPrimaryArtist(artist);
    const term = `${cleanTitle} ${primaryArtist}`.trim();
    if (!term) return null;

    return withArtworkUpgradeSlot(async () => {
      if (hqArtMemory.has(key)) {
        return hqArtMemory.get(key) || null;
      }
      try {
        const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=3`;
        const resp = await fetch(url, { headers: { Accept: 'application/json' } });
        if (!resp.ok) return null;
        const data = (await resp.json()) as {
          results?: Array<{ artworkUrl100?: string }>;
        };
        const art100 = data.results?.[0]?.artworkUrl100;
        if (art100) {
          const upgraded = ArtworkUrlResolver.resolve(art100, 'hero');
          if (upgraded) {
            hqArtMemory.set(key, upgraded);
            persistHqArtCache();
            return upgraded;
          }
        }
      } catch {
        return null;
      }

      hqArtMemory.set(key, '');
      persistHqArtCache();
      return null;
    }, isJsdomEnv() && isMockedFetch);
  },

  clearCacheForTests(): void {
    hqArtMemory.clear();
    hqArtHydrated = false;
  },
};

/**
 * Resolves a local file path or URL into a safe, size-optimized `<img>` src for both
 * Tauri desktop/Android and web preview environments.
 */
export function resolveArtworkSrc(
  path?: string | null,
  sizeHint: ArtworkSizeHint = 'card'
): string | null {
  return ArtworkUrlResolver.resolve(path, sizeHint);
}
