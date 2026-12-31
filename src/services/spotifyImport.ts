import { androidBridge } from '@/services/androidBridge';

export interface SpotifyParsedTrack {
  canonicalId: string;
  spotifyTrackId?: string | null;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  artworkUrl?: string | null;
}

export interface SpotifyImportPreview {
  ok: boolean;
  kind: string;
  sourceUrl: string;
  name: string;
  artworkUrl?: string | null;
  tracks: SpotifyParsedTrack[];
  truncatedAt100?: boolean;
  cancelled?: boolean;
  error?: string | null;
}

const SPOTIFY_URI_REGEX = /^spotify:(?:user:[^:]+:)?(playlist|album|track):([A-Za-z0-9]+)/i;
const SPOTIFY_URL_REGEX = /(?:open\.spotify\.com\/(?:intl-[a-zA-Z-]+\/)?)(playlist|album|track)\/([A-Za-z0-9]+)/i;
const SHORT_HOST_REGEX = /^https?:\/\/(?:spotify\.link|spoti\.fi|spotify\.app\.link)\//i;
const LEADING_INDEX_REGEX = /^\s*\d+[.)\]]\s+/;

function normalizeSpaces(raw: string): string {
  return raw.replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
}

function stableSlugId(title: string, artist: string): string {
  const str = `${title.toLowerCase()}|${artist.toLowerCase()}`;
  let h1 = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h1 ^= str.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  return `sp:${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

function extractSpotifyTrackId(uri?: string | null): string | null {
  if (!uri) return null;
  const trimmed = uri.trim();
  const u = SPOTIFY_URI_REGEX.exec(trimmed);
  if (u && u[1]?.toLowerCase() === 'track' && u[2]) return u[2];
  const l = SPOTIFY_URL_REGEX.exec(trimmed);
  if (l && l[1]?.toLowerCase() === 'track' && l[2]) return l[2];
  return null;
}

/** Normalize any Spotify share URL, intl-prefixed link, short link, or URI. */
export function normalizeSpotifyLink(raw: string): {
  valid: boolean;
  isShortLink: boolean;
  kind?: 'playlist' | 'album' | 'track';
  id?: string;
  canonicalUrl?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: false, isShortLink: false };

  const uriMatch = SPOTIFY_URI_REGEX.exec(trimmed);
  if (uriMatch && uriMatch[1] && uriMatch[2]) {
    const kind = uriMatch[1].toLowerCase() as 'playlist' | 'album' | 'track';
    const id = uriMatch[2];
    return {
      valid: true,
      isShortLink: false,
      kind,
      id,
      canonicalUrl: `https://open.spotify.com/${kind}/${id}`,
    };
  }

  if (SHORT_HOST_REGEX.test(trimmed)) {
    return { valid: true, isShortLink: true, canonicalUrl: trimmed };
  }

  const noQuery = trimmed.split('?')[0]?.split('#')[0] ?? trimmed;
  const urlMatch = SPOTIFY_URL_REGEX.exec(noQuery);
  if (urlMatch && urlMatch[1] && urlMatch[2]) {
    const kind = urlMatch[1].toLowerCase() as 'playlist' | 'album' | 'track';
    const id = urlMatch[2];
    return {
      valid: true,
      isShortLink: false,
      kind,
      id,
      canonicalUrl: `https://open.spotify.com/${kind}/${id}`,
    };
  }

  return { valid: false, isShortLink: false };
}

/** Proper RFC-4180 CSV parser supporting quoted fields containing commas, escaped quotes (""), and CRLF. */
export function parseRfc4180Csv(input: string): string[][] {
  const cleaned = input.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      row.push(field);
      field = '';
      if (row.some((c) => c.trim().length > 0)) rows.push(row);
      row = [];
      if (cleaned[i + 1] === '\n') i += 1;
    } else if (ch === '\n') {
      row.push(field);
      field = '';
      if (row.some((c) => c.trim().length > 0)) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((c) => c.trim().length > 0)) rows.push(row);
  }
  return rows;
}

function parseDurationMs(raw?: string): number {
  if (!raw) return 0;
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) return Math.max(0, Number(trimmed));
  const parts = trimmed.split(':').map((p) => Number(p.trim()));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return Math.max(0, (parts[0]! * 60 + parts[1]!) * 1000);
  if (parts.length === 3) return Math.max(0, (parts[0]! * 3600 + parts[1]! * 60 + parts[2]!) * 1000);
  return 0;
}

/** Pure-TS mirror of Kotlin `SpotifyImporter.parseCsvOrText` supporting unlimited Exportify CSV or plain-text rows. */
export function parseSpotifyCsvOrText(
  rawContent: string,
  suggestedName = 'Imported Playlist',
): SpotifyImportPreview {
  const cleaned = rawContent.replace(/^\uFEFF/, '').trim();
  const cleanName =
    suggestedName
      .replace(/\.(?:csv|txt)$/i, '')
      .replace(/_/g, ' ')
      .trim() || 'Imported Playlist';

  if (!cleaned) {
    return {
      ok: false,
      kind: 'csv',
      sourceUrl: '',
      name: cleanName,
      tracks: [],
      error: 'The selected file or text is empty.',
    };
  }

  const csvRows = parseRfc4180Csv(cleaned);
  const header = (csvRows[0] ?? []).map((h) => normalizeSpaces(h).toLowerCase());
  const titleIdx = header.findIndex((h) => ['track name', 'title', 'song', 'name', 'track'].includes(h));
  const artistIdx = header.findIndex((h) =>
    ['artist name(s)', 'artist', 'artists', 'artist name'].includes(h),
  );
  const albumIdx = header.findIndex((h) => ['album name', 'album'].includes(h));
  const durIdx = header.findIndex((h) => ['duration (ms)', 'duration_ms', 'duration'].includes(h));
  const uriIdx = header.findIndex((h) => ['track uri', 'spotify uri', 'uri'].includes(h));

  const tracks: SpotifyParsedTrack[] = [];
  const seen = new Set<string>();

  if (titleIdx >= 0 && csvRows.length > 1) {
    for (let r = 1; r < csvRows.length; r += 1) {
      const cols = csvRows[r]!;
      const title = normalizeSpaces(cols[titleIdx] ?? '');
      if (!title) continue;
      const artist =
        normalizeSpaces((artistIdx >= 0 ? cols[artistIdx] ?? '' : '').replace(/;/g, ', ')) ||
        'Unknown Artist';
      const album = (albumIdx >= 0 ? normalizeSpaces(cols[albumIdx] ?? '') : '') || 'Single';
      const durationMs = durIdx >= 0 ? parseDurationMs(cols[durIdx]) : 0;
      const spotifyTrackId = uriIdx >= 0 ? extractSpotifyTrackId(cols[uriIdx]) : null;
      const canonicalId = spotifyTrackId ? `sp:${spotifyTrackId}` : stableSlugId(title, artist);
      const dedupeKey = `${title.toLowerCase()}|${artist.toLowerCase()}`;
      if (seen.has(canonicalId) || seen.has(dedupeKey)) continue;
      seen.add(canonicalId);
      seen.add(dedupeKey);
      tracks.push({
        canonicalId,
        spotifyTrackId,
        title,
        artist,
        album,
        durationMs,
        artworkUrl: null,
      });
    }
    if (tracks.length > 0) {
      return {
        ok: true,
        kind: 'csv',
        sourceUrl: '',
        name: cleanName,
        tracks,
        truncatedAt100: false,
      };
    }
  }

  for (const rawLine of cleaned.split(/\r?\n/)) {
    const line = normalizeSpaces(rawLine.replace(LEADING_INDEX_REGEX, ''));
    if (!line || line.startsWith('#')) continue;
    const sep = line.includes(' - ')
      ? ' - '
      : line.includes(' — ')
        ? ' — '
        : line.includes(' – ')
          ? ' – '
          : null;
    const artist = sep ? line.slice(0, line.indexOf(sep)).trim() || 'Unknown Artist' : 'Unknown Artist';
    const title = sep ? line.slice(line.indexOf(sep) + sep.length).trim() : line;
    if (!title) continue;
    const canonicalId = stableSlugId(title, artist);
    const dedupeKey = `${title.toLowerCase()}|${artist.toLowerCase()}`;
    if (seen.has(canonicalId) || seen.has(dedupeKey)) continue;
    seen.add(canonicalId);
    seen.add(dedupeKey);
    tracks.push({
      canonicalId,
      spotifyTrackId: null,
      title,
      artist,
      album: 'Single',
      durationMs: 0,
      artworkUrl: null,
    });
  }

  if (tracks.length > 0) {
    return {
      ok: true,
      kind: 'text',
      sourceUrl: '',
      name: cleanName,
      tracks,
      truncatedAt100: false,
    };
  }

  return {
    ok: false,
    kind: 'csv',
    sourceUrl: '',
    name: cleanName,
    tracks: [],
    error: 'No tracks recognized. Use Exportify CSV headers or one "Artist - Title" per line.',
  };
}

export const WEB_IMPORTED_TRACKS_PREFIX = 'sonora.web_playlist_tracks.v1:';
export const WEB_PLAYLISTS_KEY = 'sonora.web_playlists.v1';

export function isAndroidSpotifyImportAvailable(): boolean {
  return androidBridge.isAndroid();
}
