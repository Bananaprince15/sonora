import { isDjOrFillerEntry } from '@/services/homeCharts';
import { searchOfficialItunesCatalog } from '@/services/itunesCatalog';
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
 * Fetches similar official tracks using the existing iTunes Search catalog
 * (no Audius calls, zero edits to the native audio resolver).
 */
export async function fetchAutoplaySimilarTracks(
  seedTrack: Track,
  excludeIds: Set<string>,
  hideDjRemixes: boolean,
  limit = 5
): Promise<Track[]> {
  const isMockedFetch = typeof fetch === 'function' && 'mock' in fetch;
  if (isJsdomEnv() && !isMockedFetch) {
    return [];
  }

  const artistQuery = primaryArtistOf(seedTrack.artistName);
  const seedNorm = normTitle(seedTrack.title);
  const collected: Track[] = [];
  const seenIds = new Set<string>(excludeIds);
  const seenTitles = new Set<string>([seedNorm]);

  const tryQuery = async (query: string) => {
    const clean = query.trim();
    if (!clean || collected.length >= limit) return;
    const res = await searchOfficialItunesCatalog(clean, 20);
    if (!res.ok) return;
    for (const item of res.tracks) {
      if (collected.length >= limit) break;
      if (seenIds.has(item.id)) continue;
      if (hideDjRemixes && isDjOrFillerEntry(item.title, item.artist)) continue;
      const tNorm = normTitle(item.title);
      if (!tNorm || seenTitles.has(tNorm)) continue;
      seenIds.add(item.id);
      seenTitles.add(tNorm);
      collected.push({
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
