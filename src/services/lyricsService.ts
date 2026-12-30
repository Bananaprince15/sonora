import { androidBridge } from '@/services/androidBridge';
import { tauriClient } from '@/services/tauriClient';
import type { Track } from '@/types/domain';
import type { LyricLineIpc, LyricsRecordIpc, LyricWordCue } from '@/types/ipc';

const CUSTOM_LYRICS_STORAGE_PREFIX = 'sonora.lyrics.v1.';

export interface ComputedLyricLine {
  timeMs: number;
  endMs: number;
  text: string;
  words: LyricWordCue[];
}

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

function parseTimestampFracMs(frac: string): number {
  if (frac.length === 1) return Number(frac) * 100;
  if (frac.length === 2) return Number(frac) * 10;
  return Number(frac.slice(0, 3));
}

function parseEnhancedWordCues(content: string, lineStartMs: number): {
  cleanText: string;
  words?: LyricWordCue[];
} {
  const wordTagRegex = /<(\d{1,3}):(\d{1,2})(?:\.(\d{1,3}))?>/g;
  if (!wordTagRegex.test(content)) {
    return { cleanText: content.trim() };
  }
  wordTagRegex.lastIndex = 0;

  const markers: { timeMs: number; start: number; end: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = wordTagRegex.exec(content)) !== null) {
    const mins = Number(m[1] ?? 0);
    const secs = Number(m[2] ?? 0);
    const ms = parseTimestampFracMs(m[3] ?? '0');
    markers.push({
      timeMs: mins * 60_000 + secs * 1000 + ms,
      start: m.index,
      end: m.index + m[0].length,
    });
  }

  const rawWords: { text: string; startMs: number }[] = [];
  // Text appearing before the very first inline <mm:ss.xx> tag belongs to lineStartMs
  const leading = content.slice(0, markers[0]?.start ?? 0).trim();
  if (leading) {
    for (const token of leading.split(/\s+/).filter(Boolean)) {
      rawWords.push({ text: token, startMs: lineStartMs });
    }
  }

  for (let i = 0; i < markers.length; i++) {
    const cur = markers[i];
    if (!cur) continue;
    const nextStart = markers[i + 1]?.start ?? content.length;
    const segment = content.slice(cur.end, nextStart).trim();
    if (!segment) continue;
    const tokens = segment.split(/\s+/).filter(Boolean);
    if (tokens.length === 1) {
      rawWords.push({ text: tokens[0]!, startMs: cur.timeMs });
    } else {
      const nextMarkerMs = markers[i + 1]?.timeMs ?? cur.timeMs + Math.max(400, segment.length * 80);
      const totalChars = Math.max(1, tokens.reduce((sum, tok) => sum + tok.length, 0));
      let cursorMs = cur.timeMs;
      const span = Math.max(tokens.length * 90, nextMarkerMs - cur.timeMs);
      for (const tok of tokens) {
        rawWords.push({ text: tok, startMs: Math.round(cursorMs) });
        cursorMs += (tok.length / totalChars) * span;
      }
    }
  }

  const cleanText = content.replace(wordTagRegex, '').replace(/\s+/g, ' ').trim();
  if (rawWords.length === 0) {
    return { cleanText };
  }

  const words: LyricWordCue[] = rawWords.map((w, idx) => {
    const nextStart = rawWords[idx + 1]?.startMs;
    const fallbackEnd = w.startMs + Math.min(900, Math.max(180, w.text.length * 95));
    const endMs = nextStart !== undefined && nextStart > w.startMs ? nextStart : fallbackEnd;
    return {
      text: w.text,
      startMs: w.startMs,
      endMs: Math.max(w.startMs + 60, endMs),
    };
  });

  return { cleanText, words };
}

/**
 * Parses standard `[mm:ss.xx]`/`[mm:ss.xxx]` AND Enhanced LRC `<mm:ss.xx>` word-synced lines
 * into sorted millisecond cues. Only attaches `words` when inline word tags are present.
 */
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
      const ms = parseTimestampFracMs(match[3] ?? '0');
      timestamps.push(mins * 60_000 + secs * 1000 + ms);
    }
    if (timestamps.length === 0) continue;
    const rawContent = trimmed.replace(tagRegex, '').trim();
    for (const timeMs of timestamps) {
      const { cleanText, words } = parseEnhancedWordCues(rawContent, timeMs);
      if (words && words.length > 0 && timestamps.length === 1) {
        lines.push({ timeMs, text: cleanText, words });
      } else {
        lines.push({ timeMs, text: cleanText });
      }
    }
  }

  lines.sort((a, b) => a.timeMs - b.timeMs);
  return lines;
}

/**
 * Computes per-word millisecond timings for Apple Music-style left-to-right glow illumination.
 * Uses exact Enhanced LRC `<mm:ss.xx>` word cues when present, otherwise character-weighted timing:
 * `lineEndMs = min(nextLineStartMs - 80, lineStartMs + clamp(charCount * 95, 1800, 6500))`.
 */
export function computeLineWordTimings(
  lines: LyricLineIpc[],
  durationMs: number
): ComputedLyricLine[] {
  return lines.map((line, idx) => {
    const lineStartMs = Math.max(0, line.timeMs);
    const nextLine = lines[idx + 1];
    const cleanText = line.text.trim();
    const charCount = cleanText.length;
    const naturalEndMs = lineStartMs + Math.min(6500, Math.max(1800, charCount * 95));
    const boundedByNext =
      nextLine !== undefined ? Math.max(lineStartMs + 220, nextLine.timeMs - 80) : undefined;
    const boundedByDuration =
      durationMs > lineStartMs ? Math.max(lineStartMs + 220, durationMs) : undefined;

    let lineEndMs = naturalEndMs;
    if (boundedByNext !== undefined) lineEndMs = Math.min(lineEndMs, boundedByNext);
    if (boundedByDuration !== undefined) lineEndMs = Math.min(lineEndMs, boundedByDuration);
    lineEndMs = Math.max(lineStartMs + 200, Math.round(lineEndMs));

    if (line.words && line.words.length > 0) {
      const normalizedWords = line.words.map((w, wIdx) => {
        const nextWord = line.words?.[wIdx + 1];
        const startMs = Math.max(lineStartMs, w.startMs);
        const endMs = nextWord
          ? Math.max(startMs + 60, Math.min(lineEndMs, nextWord.startMs))
          : Math.max(startMs + 60, Math.max(w.endMs, Math.min(lineEndMs, w.endMs)));
        return { text: w.text, startMs, endMs };
      });
      const lastWordEnd = normalizedWords[normalizedWords.length - 1]?.endMs ?? lineEndMs;
      return {
        timeMs: lineStartMs,
        endMs: Math.max(lineEndMs, lastWordEnd),
        text: line.text,
        words: normalizedWords,
      };
    }

    const tokens = cleanText.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) {
      return {
        timeMs: lineStartMs,
        endMs: lineEndMs,
        text: line.text,
        words: [{ text: '♪', startMs: lineStartMs, endMs: lineEndMs }],
      };
    }

    const weights = tokens.map((t) => Math.max(1, t.length + 0.35));
    const totalWeight = weights.reduce((acc, v) => acc + v, 0);
    const spanMs = Math.max(200, lineEndMs - lineStartMs);
    let cursor = lineStartMs;
    const words: LyricWordCue[] = tokens.map((tok, tIdx) => {
      const isLast = tIdx === tokens.length - 1;
      const wStart = Math.round(cursor);
      const portion = (weights[tIdx]! / totalWeight) * spanMs;
      cursor += portion;
      const wEnd = isLast ? lineEndMs : Math.max(wStart + 50, Math.round(cursor));
      return { text: tok, startMs: wStart, endMs: Math.min(lineEndMs, Math.max(wStart + 40, wEnd)) };
    });

    return { timeMs: lineStartMs, endMs: lineEndMs, text: line.text, words };
  });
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
  const hasSynced = Boolean(cand.syncedLyrics?.trim());
  if (hasSynced) score += 70;
  else if (cand.plainLyrics?.trim()) score += 18;

  const tTarget = titleClean.toLowerCase();
  const aTarget = artistClean.toLowerCase();
  const candT = (cand.trackName ?? '').toLowerCase();
  const candA = (cand.artistName ?? '').toLowerCase();

  if (tTarget) {
    if (candT === tTarget) score += 45;
    else if (candT.includes(tTarget) || tTarget.includes(candT)) score += 24;
  }
  if (aTarget) {
    if (candA === aTarget) score += 40;
    else if (candA.includes(aTarget) || aTarget.includes(candA)) score += 22;
  }
  if (fullDurationSecs >= 45 && typeof cand.duration === 'number') {
    const diff = Math.abs(Math.round(cand.duration) - fullDurationSecs);
    if (hasSynced && diff <= 12) {
      score += 36 - diff * 2;
    } else if (diff <= 12) {
      score += 18 - diff;
    } else {
      score -= Math.min(60, diff * 1.5);
    }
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
            rawSyncedLrc?: string | null;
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
        const rawSynced = typeof detail.rawSyncedLrc === 'string' && detail.rawSyncedLrc.trim()
          ? detail.rawSyncedLrc.trim()
          : null;
        const parsedFromRaw = rawSynced ? parseLrcClient(rawSynced) : [];
        const syncedLines: LyricLineIpc[] =
          parsedFromRaw.length > 0
            ? parsedFromRaw
            : Array.isArray(detail.lines)
              ? detail.lines.map((l) => ({ timeMs: Number(l.timeMs ?? 0), text: String(l.text ?? '') }))
              : [];
        const reconstructedLrc =
          rawSynced ??
          (syncedLines.length > 0
            ? syncedLines
                .map((l) => {
                  const m = Math.floor(l.timeMs / 60000);
                  const s = Math.floor((l.timeMs % 60000) / 1000);
                  const cs = Math.floor((l.timeMs % 1000) / 10);
                  return `[${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}]${l.text}`;
                })
                .join('\n')
            : null);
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
        const dispatched = androidBridge.loadNativeLyricsWithAlbum(
          requestId,
          track.title,
          track.artistName,
          cleanLyricsAlbum(track.albumTitle),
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
