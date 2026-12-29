import { androidBridge } from '@/services/androidBridge';
import { tauriClient } from '@/services/tauriClient';
import type { Track } from '@/types/domain';
import type { LyricLineIpc, LyricsRecordIpc } from '@/types/ipc';

const CUSTOM_LYRICS_STORAGE_PREFIX = 'sonora.lyrics.v1.';

interface LrclibJsonItem {
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

/**
 * Strips parenthetical/trailing metadata noise (`feat.`, `ft.`, `30s Preview`,
 * `Official Audio`, `Official Video`, `Remastered`, etc.) so LRCLIB queries match cleanly.
 */
export function cleanLyricsTitle(raw: string): string {
  let s = raw.trim();
  const noiseKeywords =
    /(feat\.?|ft\.?|featuring|30s\s*preview|preview|official|lyric|audio|video|remaster|explicit|clean|\bhd\b|\b4k\b)/i;

  s = s.replace(/\(([^)]*)\)/g, (full, inner: string) => (noiseKeywords.test(inner) ? '' : full));
  s = s.replace(/\[([^\]]*)\]/g, (full, inner: string) => (noiseKeywords.test(inner) ? '' : full));
  s = s.replace(/\s+(feat\.?|ft\.?|featuring)\s+.+$/i, '');
  s = s.replace(/\s*-?\s*30s\s*preview(\s*only)?$/i, '');
  s = s.replace(
    /\s*-\s*(radio\s*edit|remaster(?:ed)?(?:\s*\d{4})?|official\s*(?:audio|video|music\s*video|lyric\s*video)|single\s*version|album\s*version|explicit|clean)\s*$/i,
    ''
  );

  return s
    .replace(/\s+/g, ' ')
    .replace(/^[-|\s]+|[-|\s]+$/g, '')
    .trim();
}

export function cleanLyricsArtist(raw: string): string {
  let s = raw.trim();
  s = s.replace(/\s*-\s*Topic$/i, '').replace(/\s*VEVO$/i, '');
  s = s.replace(/\s+(feat\.?|ft\.?|featuring)\s+.+$/i, '');
  const primary = s.split(/\s*(?:,|&|\bx\b)\s*/i)[0]?.trim();
  return (primary && primary.length >= 2 ? primary : s).replace(/\s+/g, ' ').trim();
}

export function cleanLyricsAlbum(raw: string): string {
  const cleaned = cleanLyricsTitle(raw);
  if (/^(audius|youtube|jamendo|global internet radio|single|unknown album)/i.test(cleaned)) {
    return '';
  }
  return cleaned;
}

/** Parses standard `[mm:ss.xx]` or `[mm:ss.xxx]` LRC lines into sorted millisecond cues. */
export function parseLrcClient(lrc: string): LyricLineIpc[] {
  const lines: LyricLineIpc[] = [];
  const tagRegex = /\[(\d{1,3}):(\d{1,2})(?:\.(\d{1,3}))?\]/g;

  for (const rawLine of lrc.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    tagRegex.lastIndex = 0;
    while ((match = tagRegex.exec(trimmed)) !== null) {
      const mins = Number(match[1] ?? 0);
      const secs = Number(match[2] ?? 0);
      const frac = match[3] ?? '0';
      const ms =
        frac.length === 1
          ? Number(frac) * 100
          : frac.length === 2
            ? Number(frac) * 10
            : Number(frac.slice(0, 3));
      timestamps.push(mins * 60_000 + secs * 1000 + ms);
    }
    if (timestamps.length === 0) continue;
    const text = trimmed.replace(tagRegex, '').trim();
    for (const timeMs of timestamps) {
      lines.push({ timeMs, text });
    }
  }

  lines.sort((a, b) => a.timeMs - b.timeMs);
  return lines;
}

function hasUsableLyrics(item: LrclibJsonItem): boolean {
  return Boolean(
    (item.syncedLyrics && item.syncedLyrics.trim()) ||
      (item.plainLyrics && item.plainLyrics.trim()) ||
      item.instrumental
  );
}

export function scoreLrclibCandidate(
  cand: LrclibJsonItem,
  titleClean: string,
  artistClean: string,
  fullDurationSecs: number
): number {
  if (!hasUsableLyrics(cand)) return -10_000;
  let score = 0;
  if (cand.syncedLyrics?.trim()) score += 45;
  else if (cand.plainLyrics?.trim()) score += 20;

  const tTarget = titleClean.toLowerCase();
  const aTarget = artistClean.toLowerCase();
  const candT = (cand.trackName ?? '').toLowerCase();
  const candA = (cand.artistName ?? '').toLowerCase();

  if (tTarget) {
    if (candT === tTarget) score += 40;
    else if (candT.includes(tTarget) || tTarget.includes(candT)) score += 22;
  }
  if (aTarget) {
    if (candA === aTarget) score += 35;
    else if (candA.includes(aTarget) || aTarget.includes(candA)) score += 20;
  }
  if (fullDurationSecs >= 45 && typeof cand.duration === 'number') {
    score -= Math.min(45, Math.abs(Math.round(cand.duration) - fullDurationSecs));
  }
  return score;
}

function loadLocalBrowserLyrics(trackId: string): LyricsRecordIpc | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${CUSTOM_LYRICS_STORAGE_PREFIX}${trackId}`);
    if (!raw) return null;
    return JSON.parse(raw) as LyricsRecordIpc;
  } catch {
    return null;
  }
}

function saveLocalBrowserLyrics(rec: LyricsRecordIpc): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${CUSTOM_LYRICS_STORAGE_PREFIX}${rec.trackId}`, JSON.stringify(rec));
  } catch {
    // ignore storage quota errors
  }
}

function isJsdomEnv(): boolean {
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
}

/**
 * Resolves lyrics automatically for a track:
 * 1) Local SQLite / browser cache (embedded tags, sidecar `.lrc`, or user-imported/pasted lyrics)
 * 2) LRCLIB `/api/get` with cleaned title, cleaned artist, and full track duration
 * 3) LRCLIB `/api/search` fuzzy fallback picking the highest-scoring closest match
 */
export async function resolveLyricsForTrack(
  track: Track,
  forceRefresh = false
): Promise<{ record: LyricsRecordIpc | null; syncedLines: LyricLineIpc[] }> {
  if (track.providerId === 'internet_radio' || track.id.startsWith('radio:')) {
    return { record: null, syncedLines: [] };
  }

  // 0) On Android, check Room DB cache + LRCLIB via OkHttp on Dispatchers.IO so lyrics work offline
  if (androidBridge.isAndroid()) {
    const requestId = `lyr-${Date.now()}-${Math.floor(Math.random() * 10_000)}`;
    const nativeRes = await new Promise<{ record: LyricsRecordIpc | null; syncedLines: LyricLineIpc[] } | null>((resolve) => {
      let settled = false;
      const cleanup = () => {
        window.removeEventListener('sonora:android-lyrics', onEvent);
        window.clearTimeout(timer);
      };
      const onEvent = (evt: Event) => {
        const detail = (
          evt as CustomEvent<{
            requestId?: string;
            found?: boolean;
            isSynced?: boolean;
            isInstrumental?: boolean;
            plainLyrics?: string | null;
            translatedLrc?: string | null;
            source?: string;
            fromCache?: boolean;
            lines?: Array<{ timeMs: number; text: string }>;
          }>
        ).detail;
        if (!detail || detail.requestId !== requestId || settled) return;
        settled = true;
        cleanup();
        if (!detail.found) {
          resolve({ record: null, syncedLines: [] });
          return;
        }
        const syncedLines: LyricLineIpc[] = Array.isArray(detail.lines)
          ? detail.lines.map((l) => ({ timeMs: Number(l.timeMs ?? 0), text: String(l.text ?? '') }))
          : [];
        const reconstructedLrc =
          syncedLines.length > 0
            ? syncedLines
                .map((l) => {
                  const m = Math.floor(l.timeMs / 60000);
                  const s = Math.floor((l.timeMs % 60000) / 1000);
                  const cs = Math.floor((l.timeMs % 1000) / 10);
                  return `[${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}]${l.text}`;
                })
                .join('\n')
            : null;
        resolve({
          record: {
            trackId: track.id,
            source: detail.fromCache ? `${detail.source ?? 'lrclib'} · offline` : detail.source ?? 'lrclib',
            isSynced: Boolean(detail.isSynced && syncedLines.length > 0),
            isInstrumental: Boolean(detail.isInstrumental),
            plainLyrics: detail.plainLyrics ?? null,
            syncedLrc: reconstructedLrc,
            language: null,
          },
          syncedLines,
        });
      };
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanup();
          resolve(null);
        }
      }, 14_000);

      window.addEventListener('sonora:android-lyrics', onEvent);
      try {
        const dispatched = androidBridge.loadNativeLyrics(
          requestId,
          track.title,
          track.artistName,
          track.fullDurationMs && track.fullDurationMs > track.durationMs ? track.fullDurationMs : track.durationMs,
          forceRefresh
        );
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

  // 1) Check cached / embedded / custom lyrics first
  if (!forceRefresh) {
    if (tauriClient.isDesktop()) {
      const cached = await tauriClient.lyricsGet(track.id);
      if (cached.ok && cached.data) {
        const lines = cached.data.syncedLrc ? parseLrcClient(cached.data.syncedLrc) : [];
        return { record: cached.data, syncedLines: lines };
      }
    }
    const localCached = loadLocalBrowserLyrics(track.id);
    if (localCached) {
      const lines = localCached.syncedLrc ? parseLrcClient(localCached.syncedLrc) : [];
      return { record: localCached, syncedLines: lines };
    }
  }

  const cleanedTitle = cleanLyricsTitle(track.title);
  const cleanedArtist = cleanLyricsArtist(track.artistName);
  const cleanedAlbum = cleanLyricsAlbum(track.albumTitle);
  const fullDurationMs =
    track.fullDurationMs && track.fullDurationMs > track.durationMs
      ? track.fullDurationMs
      : track.durationMs;
  const fullDurationSecs = Math.round(fullDurationMs / 1000);

  if (!cleanedTitle) {
    return { record: null, syncedLines: [] };
  }

  // 2) Tauri backend LRCLIB lookup (exact /api/get -> /api/search fallback -> SQLite cache)
  if (tauriClient.isDesktop()) {
    const res = await tauriClient.lyricsFetchOnline({
      trackId: track.id,
      title: cleanedTitle,
      artist: cleanedArtist,
      album: cleanedAlbum,
      durationSecs: fullDurationSecs,
    });
    if (res.ok && res.data) {
      const lines = res.data.syncedLrc ? parseLrcClient(res.data.syncedLrc) : [];
      return { record: res.data, syncedLines: lines };
    }
    return { record: null, syncedLines: [] };
  }

  const isMockedFetch = typeof fetch === 'function' && 'mock' in fetch;
  if (isJsdomEnv() && !isMockedFetch) {
    return { record: null, syncedLines: [] };
  }

  // 3) Direct CORS-enabled LRCLIB lookup in browser preview mode
  const toRecord = (item: LrclibJsonItem): LyricsRecordIpc => ({
    trackId: track.id,
    source: 'lrclib',
    isSynced: Boolean(item.syncedLyrics?.trim()),
    isInstrumental: Boolean(item.instrumental),
    plainLyrics: item.plainLyrics ?? null,
    syncedLrc: item.syncedLyrics ?? null,
    language: null,
  });

  try {
    const getParams = new URLSearchParams({
      track_name: cleanedTitle,
      artist_name: cleanedArtist,
    });
    if (cleanedAlbum) getParams.set('album_name', cleanedAlbum);
    if (fullDurationSecs >= 45) getParams.set('duration', String(fullDurationSecs));

    const exactResp = await fetch(`https://lrclib.net/api/get?${getParams.toString()}`);
    if (exactResp.ok) {
      const data = (await exactResp.json()) as LrclibJsonItem;
      if (hasUsableLyrics(data)) {
        const rec = toRecord(data);
        saveLocalBrowserLyrics(rec);
        return { record: rec, syncedLines: rec.syncedLrc ? parseLrcClient(rec.syncedLrc) : [] };
      }
    }
  } catch {
    // proceed to search fallback
  }

  const searchAttempts = [
    new URLSearchParams({ track_name: cleanedTitle, artist_name: cleanedArtist }),
    new URLSearchParams({ q: `${cleanedTitle} ${cleanedArtist}`.trim() }),
  ];

  for (const params of searchAttempts) {
    try {
      const resp = await fetch(`https://lrclib.net/api/search?${params.toString()}`);
      if (!resp.ok) continue;
      const list = (await resp.json()) as LrclibJsonItem[];
      const usable = list.filter(hasUsableLyrics);
      if (usable.length === 0) continue;
      usable.sort(
        (a, b) =>
          scoreLrclibCandidate(b, cleanedTitle, cleanedArtist, fullDurationSecs) -
          scoreLrclibCandidate(a, cleanedTitle, cleanedArtist, fullDurationSecs)
      );
      const best = usable[0];
      if (best) {
        const rec = toRecord(best);
        saveLocalBrowserLyrics(rec);
        return { record: rec, syncedLines: rec.syncedLrc ? parseLrcClient(rec.syncedLrc) : [] };
      }
    } catch {
      // ignore network error and try next query
    }
  }

  return { record: null, syncedLines: [] };
}

/** Saves user-pasted lyrics or imported `.lrc` content to SQLite (and localStorage fallback). */
export async function saveUserLyricsForTrack(
  trackId: string,
  rawText: string,
  source: 'pasted' | 'lrc_import' = 'pasted'
): Promise<{ record: LyricsRecordIpc; syncedLines: LyricLineIpc[] }> {
  const trimmed = rawText.trim();
  const syncedLines = parseLrcClient(trimmed);
  const isSynced = syncedLines.length > 0;

  if (tauriClient.isDesktop()) {
    const res = await tauriClient.lyricsSaveCustom({ trackId, text: trimmed, source });
    if (res.ok) {
      return { record: res.data, syncedLines };
    }
  }

  const record: LyricsRecordIpc = {
    trackId,
    source,
    isSynced,
    isInstrumental: false,
    plainLyrics: isSynced
      ? syncedLines
          .map((l) => l.text)
          .filter(Boolean)
          .join('\n')
      : trimmed,
    syncedLrc: isSynced ? trimmed : null,
    language: null,
  };
  saveLocalBrowserLyrics(record);
  return { record, syncedLines };
}
