import type { OnlineTrackIpc } from '@/types/ipc';

export interface PersonalCloudConfig {
  enabled: boolean;
  serverUrl: string;
  username: string;
  passwordOrToken: string;
  usePlainPasswordAuth?: boolean;
}

const CLOUD_STORAGE_KEY = 'sonora.personal_cloud.v1';
const IMPORTED_STREAMS_KEY = 'sonora.imported_streams.v1';

export function getPersonalCloudConfig(): PersonalCloudConfig {
  if (typeof window === 'undefined') {
    return { enabled: false, serverUrl: '', username: '', passwordOrToken: '' };
  }
  try {
    const raw = window.localStorage.getItem(CLOUD_STORAGE_KEY);
    if (!raw) return { enabled: false, serverUrl: '', username: '', passwordOrToken: '' };
    const parsed = JSON.parse(raw) as Partial<PersonalCloudConfig>;
    return {
      enabled: Boolean(parsed.enabled && parsed.serverUrl),
      serverUrl: (parsed.serverUrl ?? '').trim().replace(/\/+$/, ''),
      username: (parsed.username ?? '').trim(),
      passwordOrToken: parsed.passwordOrToken ?? '',
      usePlainPasswordAuth: Boolean(parsed.usePlainPasswordAuth),
    };
  } catch {
    return { enabled: false, serverUrl: '', username: '', passwordOrToken: '' };
  }
}

export function savePersonalCloudConfig(cfg: PersonalCloudConfig): void {
  if (typeof window === 'undefined') return;
  const normalized: PersonalCloudConfig = {
    ...cfg,
    serverUrl: cfg.serverUrl.trim().replace(/\/+$/, ''),
    username: cfg.username.trim(),
  };
  try {
    window.localStorage.setItem(CLOUD_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // ignore storage quota errors
  }
}

export function getImportedLinkTracks(): OnlineTrackIpc[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(IMPORTED_STREAMS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OnlineTrackIpc[]) : [];
  } catch {
    return [];
  }
}

function saveImportedLinkTracks(tracks: OnlineTrackIpc[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(IMPORTED_STREAMS_KEY, JSON.stringify(tracks.slice(0, 500)));
  } catch {
    // ignore
  }
}

/**
 * Pure TypeScript MD5 implementation for OpenSubsonic token = md5(password + salt) authentication.
 * Works inside Android WebView, desktop Tauri, and browsers without external dependencies.
 */
function md5Hex(input: string): string {
  const utf8 = new TextEncoder().encode(input);
  const bitLen = utf8.length * 8;
  const padLen = ((56 - ((utf8.length + 1) % 64)) + 64) % 64;
  const buf = new Uint8Array(utf8.length + 1 + padLen + 8);
  buf.set(utf8);
  buf[utf8.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(buf.length - 8, bitLen >>> 0, true);
  view.setUint32(buf.length - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  const s = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const K = new Uint32Array(64);
  for (let i = 0; i < 64; i++) {
    K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
  }

  const rotl = (x: number, n: number) => ((x << n) | (x >>> (32 - n))) >>> 0;

  for (let offset = 0; offset < buf.length; offset += 64) {
    const M = new Uint32Array(16);
    for (let j = 0; j < 16; j++) {
      M[j] = view.getUint32(offset + j * 4, true);
    }
    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;

    for (let i = 0; i < 64; i++) {
      let F = 0;
      let g = 0;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }
      F = (F + A + K[i]! + M[g]!) >>> 0;
      A = D;
      D = C;
      C = B;
      B = (B + rotl(F, s[i]!)) >>> 0;
    }

    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, a0, true);
  outView.setUint32(4, b0, true);
  outView.setUint32(8, c0, true);
  outView.setUint32(12, d0, true);
  return Array.from(out)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function buildSubsonicAuthParams(cfg: PersonalCloudConfig): URLSearchParams {
  const salt = 'sonora26';
  const params = new URLSearchParams({
    u: cfg.username,
    v: '1.16.1',
    c: 'SONORA',
    f: 'json',
  });
  if (cfg.usePlainPasswordAuth) {
    params.set('p', cfg.passwordOrToken);
  } else {
    params.set('t', md5Hex(`${cfg.passwordOrToken}${salt}`));
    params.set('s', salt);
  }
  return params;
}

function mapSubsonicSong(cfg: PersonalCloudConfig, song: Record<string, unknown>): OnlineTrackIpc | null {
  const id = String(song.id ?? '').trim();
  if (!id) return null;
  const title = String(song.title ?? 'Untitled').trim();
  const artistName = String(song.artist ?? 'Unknown Artist').trim();
  const albumTitle = String(song.album ?? 'Personal Cloud').trim();
  const durationSec = Number(song.duration ?? 0);
  const suffix = String(song.suffix ?? 'flac').toLowerCase();
  const bitRate = Number(song.bitRate ?? 320);

  const streamParams = buildSubsonicAuthParams(cfg);
  streamParams.set('id', id);
  streamParams.set('maxBitRate', '0'); // 0 = original lossless FLAC / maximum quality

  let artworkUrl: string | null = null;
  const coverArt = String(song.coverArt ?? id).trim();
  if (coverArt) {
    const coverParams = buildSubsonicAuthParams(cfg);
    coverParams.set('id', coverArt);
    coverParams.set('size', '500');
    artworkUrl = `${cfg.serverUrl}/rest/getCoverArt.view?${coverParams.toString()}`;
  }

  return {
    id: `subsonic:${id}`,
    providerId: 'personal_cloud',
    providerName: suffix === 'flac' ? 'Cloud FLAC' : `Cloud ${bitRate}k`,
    title,
    artistName,
    albumTitle,
    durationMs: durationSec > 0 ? Math.round(durationSec * 1000) : 0,
    artworkUrl,
    streamUrl: `${cfg.serverUrl}/rest/stream.view?${streamParams.toString()}`,
    genre: typeof song.genre === 'string' ? song.genre : null,
    downloadable: true,
    isPreview: false,
  };
}

export async function testPersonalCloudConnection(
  cfg: PersonalCloudConfig
): Promise<{ ok: boolean; message: string }> {
  if (!cfg.serverUrl || !cfg.username) {
    return { ok: false, message: 'Enter server URL and username' };
  }
  try {
    const params = buildSubsonicAuthParams(cfg);
    const resp = await fetch(`${cfg.serverUrl}/rest/ping.view?${params.toString()}`);
    if (!resp.ok) return { ok: false, message: `Server returned HTTP ${resp.status}` };
    const json = (await resp.json()) as { 'subsonic-response'?: { status?: string; error?: { message?: string } } };
    const sr = json['subsonic-response'];
    if (sr?.status === 'ok') {
      return { ok: true, message: 'Connected to Personal Hi-Fi Cloud' };
    }
    return { ok: false, message: sr?.error?.message ?? 'Authentication failed' };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Unable to reach server',
    };
  }
}

export async function searchPersonalCloud(
  query: string,
  limit = 24,
  externalSignal?: AbortSignal
): Promise<OnlineTrackIpc[]> {
  const cfg = getPersonalCloudConfig();
  const imported = getImportedLinkTracks();
  const qLower = query.trim().toLowerCase();
  const matchedImported = qLower
    ? imported.filter((t) => `${t.title} ${t.artistName} ${t.albumTitle}`.toLowerCase().includes(qLower))
    : imported;

  if (!cfg.enabled || !cfg.serverUrl || !cfg.username) {
    return matchedImported;
  }

  try {
    const params = buildSubsonicAuthParams(cfg);
    params.set('query', query.trim());
    params.set('songCount', String(limit));
    params.set('albumCount', '0');
    params.set('artistCount', '0');
    const resp = await fetch(`${cfg.serverUrl}/rest/search3.view?${params.toString()}`, {
      signal: externalSignal,
    });
    if (!resp.ok) return matchedImported;
    const json = (await resp.json()) as {
      'subsonic-response'?: {
        searchResult3?: { song?: Array<Record<string, unknown>> };
      };
    };
    const songs = json['subsonic-response']?.searchResult3?.song ?? [];
    const mapped = songs
      .map((s) => mapSubsonicSong(cfg, s))
      .filter((x): x is OnlineTrackIpc => x !== null);
    return [...mapped, ...matchedImported];
  } catch {
    return matchedImported;
  }
}

export async function fetchPersonalCloudFeatured(limit = 20): Promise<OnlineTrackIpc[]> {
  const cfg = getPersonalCloudConfig();
  const imported = getImportedLinkTracks();
  if (!cfg.enabled || !cfg.serverUrl || !cfg.username) {
    return imported.slice(0, limit);
  }
  try {
    const params = buildSubsonicAuthParams(cfg);
    params.set('size', String(limit));
    const resp = await fetch(`${cfg.serverUrl}/rest/getRandomSongs.view?${params.toString()}`);
    if (!resp.ok) return imported.slice(0, limit);
    const json = (await resp.json()) as {
      'subsonic-response'?: {
        randomSongs?: { song?: Array<Record<string, unknown>> };
      };
    };
    const songs = json['subsonic-response']?.randomSongs?.song ?? [];
    const mapped = songs
      .map((s) => mapSubsonicSong(cfg, s))
      .filter((x): x is OnlineTrackIpc => x !== null);
    return [...mapped, ...imported].slice(0, limit);
  } catch {
    return imported.slice(0, limit);
  }
}

/**
 * Parses an M3U / M3U8 playlist URL, JSON tracklist URL, or direct MP3/FLAC/M4A stream link
 * and saves the playable full-length tracks locally so they appear in Library & Search.
 */
export async function importPlaylistOrStreamFromLink(
  rawUrl: string
): Promise<{ ok: boolean; importedCount: number; tracks: OnlineTrackIpc[]; message: string }> {
  const url = rawUrl.trim();
  if (!/^https?:\/\/\S+$/i.test(url)) {
    return { ok: false, importedCount: 0, tracks: [], message: 'Enter a valid https:// link' };
  }

  // Direct single audio stream link (.mp3, .flac, .m4a, .wav, .ogg, .opus)
  if (/\.(mp3|flac|m4a|wav|ogg|aac|opus)(\?.*)?$/i.test(url)) {
    const rawTitle =
      decodeURIComponent(url.split('?')[0]?.split('/').pop() || 'Imported Hi-Fi Track')
        .replace(/\.(mp3|flac|m4a|wav|ogg|aac|opus)$/i, '')
        .replace(/[-_]+/g, ' ')
        .trim() || 'Imported Hi-Fi Track';
    const track: OnlineTrackIpc = {
      id: `link:${url}`,
      providerId: 'imported_link',
      providerName: 'Direct Hi-Fi',
      title: rawTitle,
      artistName: 'Imported Stream',
      albumTitle: 'Saved Links',
      durationMs: 0,
      artworkUrl: null,
      streamUrl: url,
      genre: null,
      downloadable: true,
      isPreview: false,
    };
    const existing = getImportedLinkTracks().filter((t) => t.id !== track.id);
    const updated = [track, ...existing];
    saveImportedLinkTracks(updated);
    return { ok: true, importedCount: 1, tracks: [track], message: `Added "${rawTitle}"` };
  }

  try {
    const resp = await fetch(url);
    if (!resp.ok) {
      return { ok: false, importedCount: 0, tracks: [], message: `Link returned HTTP ${resp.status}` };
    }
    const text = await resp.text();
    const lines = text.split(/\r?\n/).map((l) => l.trim());
    const parsedTracks: OnlineTrackIpc[] = [];

    // Check if M3U / M3U8 format
    let pendingTitle = '';
    let pendingArtist = 'Imported Playlist';
    let pendingDurationMs = 0;

    for (const line of lines) {
      if (!line) continue;
      if (line.startsWith('#EXTINF:')) {
        const meta = line.slice(8);
        const commaIdx = meta.indexOf(',');
        const durSec = Number(meta.slice(0, commaIdx >= 0 ? commaIdx : undefined).split(' ')[0]);
        if (Number.isFinite(durSec) && durSec > 0) pendingDurationMs = Math.round(durSec * 1000);
        const display = commaIdx >= 0 ? meta.slice(commaIdx + 1).trim() : '';
        if (display.includes(' - ')) {
          const [art, ttl] = display.split(' - ', 2);
          pendingArtist = art?.trim() || 'Imported Playlist';
          pendingTitle = ttl?.trim() || display;
        } else {
          pendingTitle = display;
        }
      } else if (!line.startsWith('#') && /^https?:\/\/\S+$/i.test(line)) {
        const fallbackName =
          decodeURIComponent(line.split('?')[0]?.split('/').pop() || `Track ${parsedTracks.length + 1}`)
            .replace(/\.[a-z0-9]{2,5}$/i, '')
            .replace(/[-_]+/g, ' ')
            .trim() || `Track ${parsedTracks.length + 1}`;
        parsedTracks.push({
          id: `m3u:${line}`,
          providerId: 'imported_link',
          providerName: 'Playlist Link',
          title: pendingTitle || fallbackName,
          artistName: pendingArtist,
          albumTitle: 'Imported Playlist',
          durationMs: pendingDurationMs,
          artworkUrl: null,
          streamUrl: line,
          genre: null,
          downloadable: true,
          isPreview: false,
        });
        pendingTitle = '';
        pendingArtist = 'Imported Playlist';
        pendingDurationMs = 0;
      }
    }

    if (parsedTracks.length > 0) {
      const existingIds = new Set(parsedTracks.map((t) => t.id));
      const merged = [...parsedTracks, ...getImportedLinkTracks().filter((t) => !existingIds.has(t.id))];
      saveImportedLinkTracks(merged);
      return {
        ok: true,
        importedCount: parsedTracks.length,
        tracks: parsedTracks,
        message: `Imported ${parsedTracks.length} full-length songs`,
      };
    }

    // Fallback: treat URL itself as a live stream endpoint
    const liveTrack: OnlineTrackIpc = {
      id: `stream:${url}`,
      providerId: 'imported_link',
      providerName: 'Direct Stream',
      title: url.replace(/^https?:\/\//i, '').split('/')[0] || 'Custom Stream',
      artistName: 'Custom Audio Stream',
      albumTitle: 'Saved Links',
      durationMs: 0,
      artworkUrl: null,
      streamUrl: url,
      genre: null,
      downloadable: false,
      isPreview: false,
    };
    const existing = getImportedLinkTracks().filter((t) => t.id !== liveTrack.id);
    saveImportedLinkTracks([liveTrack, ...existing]);
    return { ok: true, importedCount: 1, tracks: [liveTrack], message: 'Added custom audio stream' };
  } catch {
    // If CORS prevents reading playlist text in browser, still allow native ExoPlayer direct playback
    const directTrack: OnlineTrackIpc = {
      id: `stream:${url}`,
      providerId: 'imported_link',
      providerName: 'Direct Stream',
      title: decodeURIComponent(url.split('?')[0]?.split('/').pop() || 'Direct Audio Stream'),
      artistName: 'Direct Stream',
      albumTitle: 'Saved Links',
      durationMs: 0,
      artworkUrl: null,
      streamUrl: url,
      genre: null,
      downloadable: false,
      isPreview: false,
    };
    const existing = getImportedLinkTracks().filter((t) => t.id !== directTrack.id);
    saveImportedLinkTracks([directTrack, ...existing]);
    return { ok: true, importedCount: 1, tracks: [directTrack], message: 'Added direct stream to library' };
  }
}
