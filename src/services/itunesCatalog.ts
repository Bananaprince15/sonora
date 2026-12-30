import { androidBridge } from '@/services/androidBridge';

export interface OfficialCatalogTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  artworkUrl: string | null;
  releaseYear: number | null;
  genre: string | null;
  previewUrl: string | null;
}

export interface OfficialCatalogSearchResult {
  ok: boolean;
  tracks: OfficialCatalogTrack[];
  error?: string;
}

const BANNED_MODIFIERS: RegExp[] = [
  /\bremix\b/i,
  /\bslowed\b/i,
  /\breverb\b/i,
  /\bsped\s*up\b/i,
  /\bnightcore\b/i,
  /\b8d\b/i,
  /\bcover\b/i,
  /\bkaraoke\b/i,
  /\binstrumental\b/i,
  /\bmashup\b/i,
  /\blive\b/i,
];

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function upgradeItunesArtworkTo600(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  return trimmed.replace(/100x100bb/i, '600x600bb').replace(/100x100/i, '600x600');
}

/**
 * Scores a stream candidate against an official catalog track.
 * Returns `null` when hard-rejected (contains remix, slowed, reverb, sped up, nightcore,
 * 8d, cover, karaoke, instrumental, mashup, or live unless present in the official title).
 */
export function scoreOfficialAudioCandidate(params: {
  candidateTitle: string;
  candidateChannel: string;
  candidateDurationMs: number;
  officialTitle: string;
  officialArtist: string;
  officialDurationMs: number;
}): number | null {
  const {
    candidateTitle,
    candidateChannel,
    candidateDurationMs,
    officialTitle,
    officialArtist,
    officialDurationMs,
  } = params;

  for (const regex of BANNED_MODIFIERS) {
    if (regex.test(candidateTitle) && !regex.test(officialTitle)) {
      return null;
    }
  }

  let score = 0;
  const candTitleNorm = normalizeText(candidateTitle);
  // Reject Shorts (< 45s) unless official track itself is short
  if (candidateDurationMs > 0 && candidateDurationMs < 45_000 && (officialDurationMs === 0 || officialDurationMs >= 60_000)) {
    return null;
  }

  // Reject junk tags absent from official title
  for (const rx of [/\bkaraoke\b/i, /\bnightcore\b/i, /\bslowed\b/i, /\b8d\b/i, /\bmashup\b/i, /\bdj\s*nonstop\b/i]) {
    if (rx.test(candidateTitle) && !rx.test(officialTitle)) {
      return null;
    }
  }

  const candChanNorm = normalizeText(candidateChannel);
  const offTitleNorm = normalizeText(officialTitle);
  const offArtistNorm = normalizeText(officialArtist);
  const chanTrim = candidateChannel.trim();

  const titleWords = offTitleNorm.split(' ').filter((w) => w.length >= 2);
  const titleWordMatches = titleWords.filter((w) => candTitleNorm.includes(w)).length;
  const coreTitleMatched =
    (offTitleNorm.length > 0 && candTitleNorm.includes(offTitleNorm)) ||
    (titleWords.length > 0 && titleWordMatches >= Math.ceil(titleWords.length / 2));

  const artistMatched =
    offArtistNorm.length > 0 &&
    (candChanNorm.includes(offArtistNorm) || candTitleNorm.includes(offArtistNorm));
  const diffSec =
    officialDurationMs > 0 && candidateDurationMs > 0
      ? Math.abs(candidateDurationMs - officialDurationMs) / 1000
      : Number.POSITIVE_INFINITY;
  const artistAndDurationMatched =
    artistMatched && (officialDurationMs <= 0 || candidateDurationMs <= 0 || diffSec <= 40);

  if (!coreTitleMatched && !artistAndDurationMatched) {
    return null;
  }

  if (/-\s*topic$/i.test(chanTrim)) {
    score += 120;
  } else if (/vevo/i.test(chanTrim)) {
    score += 100;
  } else if (offArtistNorm && candChanNorm === offArtistNorm) {
    score += 90;
  } else if (offArtistNorm && candChanNorm.includes(offArtistNorm)) {
    score += 55;
  }

  if (offTitleNorm && candTitleNorm === offTitleNorm) {
    score += 80;
  } else if (offTitleNorm && candTitleNorm.includes(offTitleNorm)) {
    score += 60;
  } else if (coreTitleMatched) {
    score += 40;
  } else if (artistAndDurationMatched) {
    score += 35;
  }

  if (/official\s+audio/i.test(candidateTitle)) {
    score += 30;
  } else if (/official\s+video|music\s+video/i.test(candidateTitle)) {
    score += 8;
  }

  if (officialDurationMs > 0 && candidateDurationMs > 0) {
    if (diffSec <= 5) score += 100;
    else if (diffSec <= 20) score += 80;
    else if (diffSec <= 40) score += 50;
    else if (diffSec <= 90) score -= 45;
    else score -= 100;
  }

  return score;
}

export function parseItunesSearchJson(json: unknown): OfficialCatalogTrack[] {
  if (!json || typeof json !== 'object') return [];
  const results = (json as { results?: unknown }).results;
  if (!Array.isArray(results)) return [];
  const out: OfficialCatalogTrack[] = [];

  for (const raw of results) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const trackId = Number(item.trackId ?? 0);
    const title = String(item.trackName ?? '').trim();
    const artist = String(item.artistName ?? '').trim();
    if (!trackId || !title || !artist) continue;

    const releaseDate = typeof item.releaseDate === 'string' ? item.releaseDate : '';
    const yearMatch = /^(\d{4})/.exec(releaseDate);

    out.push({
      id: `itunes:${trackId}`,
      title,
      artist,
      album: String(item.collectionName ?? 'Single').trim() || 'Single',
      durationMs: Math.max(0, Number(item.trackTimeMillis ?? 0)),
      artworkUrl: upgradeItunesArtworkTo600(
        typeof item.artworkUrl100 === 'string' ? item.artworkUrl100 : null
      ),
      releaseYear: yearMatch ? Number(yearMatch[1]) : null,
      genre:
        typeof item.primaryGenreName === 'string' && item.primaryGenreName.trim()
          ? item.primaryGenreName.trim()
          : null,
      previewUrl:
        typeof item.previewUrl === 'string' && item.previewUrl.trim()
          ? item.previewUrl.trim()
          : null,
    });
  }
  return out;
}

let itunesReqSeq = 0;

export async function searchOfficialItunesCatalog(
  query: string,
  limit = 25,
  signal?: AbortSignal
): Promise<OfficialCatalogSearchResult> {
  const trimmed = query.trim();
  if (!trimmed) return { ok: true, tracks: [] };

  if (androidBridge.isAndroid()) {
    const requestId = `itunes-${Date.now()}-${++itunesReqSeq}`;
    const handled = await new Promise<OfficialCatalogSearchResult | null>((resolve) => {
      let settled = false;
      const cleanup = () => {
        window.removeEventListener('sonora:android-itunes-search', onEvent);
        window.clearTimeout(timer);
      };
      const onEvent = (evt: Event) => {
        const detail = (
          evt as CustomEvent<{
            requestId?: string;
            ok?: boolean;
            error?: string | null;
            tracks?: OfficialCatalogTrack[];
          }>
        ).detail;
        if (!detail || detail.requestId !== requestId || settled) return;
        settled = true;
        cleanup();
        resolve({
          ok: Boolean(detail.ok),
          tracks: Array.isArray(detail.tracks) ? detail.tracks : [],
          error: detail.error ?? undefined,
        });
      };
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanup();
          resolve({ ok: false, tracks: [], error: 'Catalog search timed out after 12s.' });
        }
      }, 15_000);

      window.addEventListener('sonora:android-itunes-search', onEvent);
      try {
        const dispatched = androidBridge.searchItunesCatalog(requestId, trimmed);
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
            error: err instanceof Error ? err.message : 'Failed to dispatch catalog search.',
          });
        }
      }
    });
    if (handled) return handled;
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 12_000);
  if (signal) {
    if (signal.aborted) {
      window.clearTimeout(timer);
      return { ok: false, tracks: [], error: 'Search cancelled' };
    }
    signal.addEventListener('abort', () => controller.abort(), { once: true });
  }

  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(trimmed)}&media=music&entity=song&limit=${limit}`;
    const resp = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!resp.ok) {
      return { ok: false, tracks: [], error: `iTunes Search returned HTTP ${resp.status}` };
    }
    const json = await resp.json();
    return { ok: true, tracks: parseItunesSearchJson(json) };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      tracks: [],
      error: isAbort
        ? 'Catalog search timed out after 12s.'
        : err instanceof Error
          ? err.message
          : 'Failed to load official catalog.',
    };
  } finally {
    window.clearTimeout(timer);
  }
}
