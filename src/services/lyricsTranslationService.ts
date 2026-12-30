import {
  androidBridge,
  type AndroidLyricsTranslationEvent,
} from '@/services/androidBridge';

export interface LyricsLanguageOption {
  code: string;
  label: string;
  nativeLabel: string;
}

export const LYRICS_LANGUAGES: LyricsLanguageOption[] = [
  { code: 'en', label: 'English', nativeLabel: 'English' },
  { code: 'si', label: 'Sinhala', nativeLabel: 'සිංහල' },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी' },
  { code: 'ta', label: 'Tamil', nativeLabel: 'தமிழ்' },
  { code: 'ja', label: 'Japanese', nativeLabel: '日本語' },
  { code: 'ko', label: 'Korean', nativeLabel: '한국어' },
  { code: 'es', label: 'Spanish', nativeLabel: 'Español' },
  { code: 'fr', label: 'French', nativeLabel: 'Français' },
];

export interface LyricsTranslationResult {
  ok: boolean;
  canonicalId: string;
  targetLang: string;
  translations: string[];
  pronunciations: string[];
  fromCache?: boolean;
  error?: string | null;
}

const LOCAL_CACHE_PREFIX = 'sonora.lyrics_tr.v1:';
const memoryCache = new Map<string, LyricsTranslationResult>();

function makeCacheKey(canonicalId: string, targetLang: string): string {
  return `${canonicalId}:${targetLang.toLowerCase()}`;
}

function readLocalCache(key: string): LyricsTranslationResult | null {
  const mem = memoryCache.get(key);
  if (mem) return mem;
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${LOCAL_CACHE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LyricsTranslationResult;
    if (parsed && parsed.ok && Array.isArray(parsed.translations)) {
      memoryCache.set(key, parsed);
      return parsed;
    }
  } catch {
    // ignore corrupt cache
  }
  return null;
}

function writeLocalCache(key: string, result: LyricsTranslationResult): void {
  if (!result.ok) return;
  memoryCache.set(key, result);
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${LOCAL_CACHE_PREFIX}${key}`, JSON.stringify(result));
  } catch {
    // ignore storage quota errors
  }
}

export function isDuplicateLyricSubline(base: string, candidate?: string | null): boolean {
  if (!candidate) return true;
  const a = base.trim().replace(/\s+/g, ' ').toLowerCase();
  const b = candidate.trim().replace(/\s+/g, ' ').toLowerCase();
  if (!b) return true;
  return a === b;
}

function chunkLyricLines(lines: string[]): { indices: number[]; texts: string[] }[] {
  const chunks: { indices: number[]; texts: string[] }[] = [];
  let curIndices: number[] = [];
  let curTexts: string[] = [];
  let curChars = 0;

  lines.forEach((raw, idx) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (curTexts.length > 0 && (curTexts.length >= 15 || curChars + trimmed.length + 1 > 1400)) {
      chunks.push({ indices: curIndices, texts: curTexts });
      curIndices = [];
      curTexts = [];
      curChars = 0;
    }
    curIndices.push(idx);
    curTexts.push(trimmed);
    curChars += trimmed.length + 1;
  });

  if (curTexts.length > 0) {
    chunks.push({ indices: curIndices, texts: curTexts });
  }
  return chunks;
}

async function fetchWebGtxTranslation(
  canonicalId: string,
  targetLang: string,
  lines: string[]
): Promise<LyricsTranslationResult> {
  if (typeof fetch !== 'function') {
    return {
      ok: false,
      canonicalId,
      targetLang,
      translations: [],
      pronunciations: [],
      error: 'Translation unavailable',
    };
  }

  const translations = new Array<string>(lines.length).fill('');
  const pronunciations = new Array<string>(lines.length).fill('');
  const chunks = chunkLyricLines(lines);

  for (const chunk of chunks) {
    const queryText = chunk.texts.join('\n');
    const url =
      `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(targetLang)}` +
      `&dt=t&dt=rm&q=${encodeURIComponent(queryText)}`;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), 12_000) : null;
    try {
      const resp = await fetch(url, { signal: controller?.signal });
      if (!resp.ok) {
        return {
          ok: false,
          canonicalId,
          targetLang,
          translations: [],
          pronunciations: [],
          error: `HTTP ${resp.status}`,
        };
      }
      const data = (await resp.json()) as unknown[];
      const segments = Array.isArray(data?.[0]) ? (data[0] as unknown[]) : [];
      let joinedTrans = '';
      let joinedRom = '';
      for (const seg of segments) {
        if (!Array.isArray(seg)) continue;
        if (typeof seg[0] === 'string') joinedTrans += seg[0];
        if (typeof seg[3] === 'string' && seg[3].trim()) {
          joinedRom += (joinedRom ? ' ' : '') + seg[3].trim();
        }
      }
      const splitTrans = joinedTrans.split('\n');
      const splitRom = joinedRom.split('\n');
      chunk.indices.forEach((origIdx, k) => {
        translations[origIdx] = (splitTrans[k] ?? '').trim();
        if (splitRom[k]) {
          pronunciations[origIdx] = splitRom[k].trim();
        } else if (chunk.texts.length === 1 && joinedRom) {
          pronunciations[origIdx] = joinedRom;
        }
      });
    } catch (err) {
      return {
        ok: false,
        canonicalId,
        targetLang,
        translations: [],
        pronunciations: [],
        error: err instanceof Error ? err.message : 'Translation failed',
      };
    } finally {
      if (timer !== null) window.clearTimeout(timer);
    }
  }

  return {
    ok: true,
    canonicalId,
    targetLang,
    translations,
    pronunciations,
    fromCache: false,
  };
}

export async function requestLyricsTranslation(
  canonicalId: string,
  targetLang: string,
  lines: string[],
  forceRefresh = false
): Promise<LyricsTranslationResult> {
  const cleanId = canonicalId.trim();
  const cleanLang = targetLang.trim().toLowerCase() || 'en';
  if (!cleanId || lines.length === 0) {
    return {
      ok: true,
      canonicalId: cleanId,
      targetLang: cleanLang,
      translations: [],
      pronunciations: [],
    };
  }

  const key = makeCacheKey(cleanId, cleanLang);
  if (!forceRefresh) {
    const cached = readLocalCache(key);
    if (cached && cached.translations.length === lines.length) {
      return { ...cached, fromCache: true };
    }
  }

  // Native Android Room-backed translator path
  if (androidBridge.isAndroid() && typeof window !== 'undefined') {
    const dispatched = new Promise<LyricsTranslationResult | null>((resolve) => {
      let settled = false;
      const finish = (val: LyricsTranslationResult | null) => {
        if (settled) return;
        settled = true;
        window.removeEventListener('sonora-lyrics-translated', onTranslated);
        window.clearTimeout(timeoutId);
        resolve(val);
      };

      const onTranslated = (evt: Event) => {
        const detail = (evt as CustomEvent<AndroidLyricsTranslationEvent>).detail;
        if (!detail) return;
        if (detail.canonicalId !== cleanId || detail.targetLang.toLowerCase() !== cleanLang) return;
        if (detail.ok) {
          const result: LyricsTranslationResult = {
            ok: true,
            canonicalId: cleanId,
            targetLang: cleanLang,
            translations: Array.isArray(detail.translations) ? detail.translations : [],
            pronunciations: Array.isArray(detail.pronunciations) ? detail.pronunciations : [],
            fromCache: detail.fromCache,
          };
          writeLocalCache(key, result);
          finish(result);
        } else {
          finish({
            ok: false,
            canonicalId: cleanId,
            targetLang: cleanLang,
            translations: [],
            pronunciations: [],
            error: detail.error ?? 'Translation unavailable',
          });
        }
      };

      window.addEventListener('sonora-lyrics-translated', onTranslated);
      const timeoutId = window.setTimeout(() => {
        finish({
          ok: false,
          canonicalId: cleanId,
          targetLang: cleanLang,
          translations: [],
          pronunciations: [],
          error: 'Translation timed out',
        });
      }, 15_000);

      const called = androidBridge.requestLyricsTranslation(cleanId, cleanLang, lines);
      if (!called) {
        finish(null);
      }
    });

    const nativeRes = await dispatched;
    if (nativeRes !== null) return nativeRes;
  }

  // Web / Desktop fallback using public GTX endpoint
  const webRes = await fetchWebGtxTranslation(cleanId, cleanLang, lines);
  if (webRes.ok) {
    writeLocalCache(key, webRes);
  }
  return webRes;
}

export function clearLyricsTranslationMemoryCache(): void {
  memoryCache.clear();
}
