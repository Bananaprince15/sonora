import { androidBridge } from '@/services/androidBridge';
import { isDjOrFillerEntry } from '@/services/homeCharts';
import { searchOfficialItunesCatalog } from '@/services/itunesCatalog';
import { requestNativeRelatedTracks } from '@/services/nativeRecommendations';
import type { Track } from '@/types/domain';

function isJsdomEnv(): boolean {
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
}

function normTitle(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function primaryArtistOf(raw: string): string {
  return (
    raw
      .replace(/\s*-\s*Topic$/i, '')
      .replace(/\s*VEVO$/i, '')
      .split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|\bx\b)\s*/i)[0]
      ?.trim() || raw.trim()
  );
}

/**
 * Fetches similar tracks for Autoplay ∞ and Song Radio:
 * 1. On Android, expands the real YouTube `relatedItems` graph via native
 *    `SonoraRecommendationEngine.getRelatedTracks(...)` (reusing cached StreamInfo).
 * 2. Falls back cleanly to iTunes catalog discovery when offline/web or sparse.
 */
export async function fetchAutoplaySimilarTracks(
  seedTrack: Track,
  excludeIds: Set<string>,
  hideDjRemixes: boolean,
  limit = 5,
  extraSeedTracks: Track[] = []
): Promise<Track[]> {
  const isMockedFetch = typeof fetch === 'function' && 'mock' in fetch;
  if (isJsdomEnv() && !isMockedFetch && !androidBridge.isAndroid()) {
    return [];
  }

  const seedNorm = normTitle(seedTrack.title);
  const collected: Track[] = [];
  const seenIds = new Set<string>(excludeIds);
  const seenTitles = new Set<string>([seedNorm]);

  const pushUniqueTrack = (track: Track): boolean => {
    if (collected.length >= limit) return false;
    if (seenIds.has(track.id)) return false;
    if (hideDjRemixes && isDjOrFillerEntry(track.title, track.artistName)) return false;
    const tNorm = normTitle(track.title);
    if (!tNorm || seenTitles.has(tNorm)) return false;
    seenIds.add(track.id);
    seenTitles.add(tNorm);
    collected.push(track);
    return true;
  };

  // 1. Native on-device YouTube relatedItems graph (uses current track + up to 2 recent seeds)
  if (androidBridge.isAndroid()) {
    const seeds = [seedTrack, ...extraSeedTracks].slice(0, 3);
    for (const seed of seeds) {
      if (collected.length >= limit) break;
      try {
        const related = await requestNativeRelatedTracks(seed, Math.max(limit * 2, 10));
        for (const item of related) {
          if (collected.length >= limit) break;
          pushUniqueTrack({
            id: item.id,
            providerId: 'remote_api',
            matchedRemoteId: item.videoId,
            title: item.title,
            artistName: item.artist,
            albumTitle: item.album || 'YouTube Music',
            discNumber: 1,
            durationMs: item.durationMs,
            fullDurationMs: item.durationMs,
            artworkPath: item.artworkUrl ?? null,
            sourceUri: item.videoId || item.id,
            liked: false,
            playCount: 0,
            dateAdded: new Date().toISOString(),
          });
        }
      } catch {
        // continue to next seed / iTunes fallback
      }
    }
    if (collected.length >= limit) {
      return collected;
    }
  }

  // 2. Fallback / supplement via iTunes Search catalog
  const artistQuery = primaryArtistOf(seedTrack.artistName);
  const tryQuery = async (query: string) => {
    const clean = query.trim();
    if (!clean || collected.length >= limit) return;
    const res = await searchOfficialItunesCatalog(clean, 20);
    if (!res.ok) return;
    for (const item of res.tracks) {
      if (collected.length >= limit) break;
      pushUniqueTrack({
        id: item.id,
        providerId: 'remote_api',
        title: item.title,
        artistName: item.artist,
        albumTitle: item.album || item.title,
        discNumber: 1,
        durationMs: item.durationMs,
        fullDurationMs: item.durationMs,
        releaseYear: item.releaseYear ?? null,
        genre: item.genre ?? null,
        artworkPath: item.artworkUrl ?? null,
        sourceUri: item.id,
        previewFallbackUri: item.previewUrl ?? null,
        liked: false,
        playCount: 0,
        dateAdded: new Date().toISOString(),
      });
    }
  };

  if (artistQuery) {
    await tryQuery(artistQuery);
  }
  if (collected.length < limit) {
    const fallbackQuery = seedTrack.genre?.trim() || seedTrack.title.trim();
    await tryQuery(fallbackQuery);
  }

  return collected;
}
