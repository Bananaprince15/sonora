import { curateChartList, isDjOrFillerEntry } from '@/services/homeCharts';
import {
  searchOfficialItunesCatalog,
  type OfficialCatalogTrack,
} from '@/services/itunesCatalog';

export type VibeIconName = 'brain' | 'moon' | 'coffee' | 'dumbbell' | 'music' | 'zap';

export interface VibePreset {
  id: string;
  label: string;
  subtitle: string;
  accentHex: string;
  query: string;
  seedPool: readonly string[];
  iconName: VibeIconName;
}

const RECENTLY_SHOWN_KEY = 'sonora.recently_shown.v1';
const LAST_SEEDS_KEY = 'sonora.mix_last_seeds.v1';
const MAX_RECENTLY_SHOWN = 120;
const NOVELTY_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6 hours

interface RecentlyShownEntry {
  id: string;
  atMs: number;
}

export const VIBE_PRESETS: readonly VibePreset[] = [
  {
    id: 'focus',
    label: 'Focus',
    subtitle: 'Deep Flow',
    accentHex: '#0A84FF',
    query: 'lo-fi ambient focus instrumental',
    seedPool: [
      'ambient piano study music',
      'lo-fi chill beats instrumental',
      'soft acoustic guitar focus',
      'deep focus electronic ambient',
      'minimal classical piano calm',
      'rainy day jazz instrumental',
      'film score instrumental study',
    ],
    iconName: 'brain',
  },
  {
    id: 'late-night',
    label: 'Late Night',
    subtitle: 'After Hours',
    accentHex: '#64D2FF',
    query: 'late night r&b chill pop',
    seedPool: [
      'late night R&B slow jams',
      'The Weeknd Frank Ocean PARTYNEXTDOOR',
      'chill dark hip hop vibes',
      'midnight indie soul',
      'ambient R&B night drive',
      'dream pop after hours',
      'moody alternative R&B 2026',
    ],
    iconName: 'moon',
  },
  {
    id: 'chill',
    label: 'Chill',
    subtitle: 'Easy Listening',
    accentHex: '#30D158',
    query: 'acoustic chill indie hits',
    seedPool: [
      'acoustic chill indie hits',
      'sunday morning folk acoustic',
      'soft pop chillout 2026',
      'warm neo soul grooves',
      'bedroom pop relaxing songs',
      'mellow singer songwriter hits',
      'tropical chill acoustic',
    ],
    iconName: 'coffee',
  },
  {
    id: 'workout',
    label: 'Workout',
    subtitle: 'High Tempo',
    accentHex: '#FF9F0A',
    query: 'workout hip hop electronic energy',
    seedPool: [
      'high energy hip hop gym',
      'upbeat electronic dance hits',
      'fast tempo workout pop',
      'trap hype tracks',
      'club bangers 2026',
      'running cardio EDM anthems',
      'aggressive rap workout motivation',
    ],
    iconName: 'dumbbell',
  },
  {
    id: 'sri-lankan-hits',
    label: 'Sri Lankan Hits',
    subtitle: 'Colombo Top',
    accentHex: '#F5D08A',
    query: 'Sinhala pop hits Sri Lanka',
    seedPool: [
      'new Sinhala songs 2026',
      'Sri Lanka top trending songs',
      'Sinhala acoustic hits',
      'Colombo pop rap Sinhala',
      'Yugantha Perera Dhyan Hewage Ridma Weerawardena',
      'Yohani Costa Umaria Sinhala hits',
      'Sinhala romance hits',
      'classic Sinhala hits remastered',
    ],
    iconName: 'music',
  },
  {
    id: 'energy',
    label: 'Energy',
    subtitle: 'Upbeat Mix',
    accentHex: '#32ADE6',
    query: 'upbeat dance pop anthems',
    seedPool: [
      'upbeat dance pop anthems',
      'feel good pop hits 2026',
      'festival EDM drop hits',
      'high tempo hip hop party',
      'nu disco funk dance hits',
      'summer pop bangers',
      'energetic indie rock anthems',
    ],
    iconName: 'zap',
  },
];

export const CATEGORY_SEED_POOLS: Record<string, readonly string[]> = {
  chill: VIBE_PRESETS.find((v) => v.id === 'chill')!.seedPool,
  focus: VIBE_PRESETS.find((v) => v.id === 'focus')!.seedPool,
  workout: VIBE_PRESETS.find((v) => v.id === 'workout')!.seedPool,
  'sinhala-south-asian': VIBE_PRESETS.find((v) => v.id === 'sri-lankan-hits')!.seedPool,
  commute: [
    'global pop hits 2026',
    'road trip sing along pop',
    'morning commute feel good hits',
    'catchy indie pop anthems',
    'driving R&B pop grooves',
    'throwback 2010s pop hits',
  ],
  party: [
    'dance club hits 2026',
    'reggaeton latin party hits',
    'afrobeats global dance hits',
    'house party EDM anthems',
    'hip hop club bangers',
    'upbeat pop party classics',
  ],
  'hindi-hits': [
    'Bollywood trending hits 2026',
    'Arijit Singh Sachet Tandon Mithoon hits',
    'Indian indie pop hits',
    'Punjabi pop global hits',
    'Bollywood late night acoustic',
    'latest Hindi film songs',
    'Shreya Ghoshal Pritam classic hits',
  ],
  'hip-hop': [
    'hip hop trending hits 2026',
    'Drake Kendrick Lamar Travis Scott',
    'melodic rap chill vibes',
    'boom bap modern hip hop',
    'UK rap grime hits',
    'classic 2000s hip hop anthems',
  ],
  'rock-indie': [
    'indie rock hits 2026',
    'Arctic Monkeys Tame Impala vibes',
    'modern alternative rock anthems',
    'classic rock essentials',
    'dreamy shoegaze indie',
    'surf rock upbeat indie',
  ],
};

function normKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function primaryArtistKey(artist: string): string {
  return normKey(artist.split(/[,&]|feat\.?|ft\.?|\bx\b/i)[0] ?? artist);
}

function readRecentlyShown(): Map<string, number> {
  const map = new Map<string, number>();
  if (typeof window === 'undefined') return map;
  try {
    const raw = window.localStorage.getItem(RECENTLY_SHOWN_KEY);
    if (!raw) return map;
    const arr = JSON.parse(raw) as RecentlyShownEntry[];
    if (!Array.isArray(arr)) return map;
    const cutoff = Date.now() - NOVELTY_COOLDOWN_MS;
    for (const e of arr) {
      if (e && typeof e.id === 'string' && typeof e.atMs === 'number' && e.atMs >= cutoff) {
        map.set(e.id, e.atMs);
      }
    }
  } catch {
    // ignore storage errors
  }
  return map;
}

export function recordRecentlyShownIds(ids: string[]): void {
  if (typeof window === 'undefined' || ids.length === 0) return;
  try {
    const existing = readRecentlyShown();
    const now = Date.now();
    for (const id of ids) {
      if (id) existing.set(id, now);
    }
    const entries: RecentlyShownEntry[] = Array.from(existing.entries())
      .map(([id, atMs]) => ({ id, atMs }))
      .sort((a, b) => b.atMs - a.atMs)
      .slice(0, MAX_RECENTLY_SHOWN);
    window.localStorage.setItem(RECENTLY_SHOWN_KEY, JSON.stringify(entries));
  } catch {
    // ignore quota errors
  }
}

function readLastUsedSeeds(): Record<string, string[]> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LAST_SEEDS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string[]>) : {};
  } catch {
    return {};
  }
}

function saveLastUsedSeeds(mixKey: string, seeds: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    const all = readLastUsedSeeds();
    all[mixKey] = seeds;
    window.localStorage.setItem(LAST_SEEDS_KEY, JSON.stringify(all));
  } catch {
    // ignore
  }
}

export function pickRotatingSeeds(
  mixKey: string,
  pool: readonly string[],
  count = 3,
  extraUserSeed?: string | null,
): string[] {
  const uniquePool = Array.from(new Set(pool.map((s) => s.trim()).filter(Boolean)));
  if (uniquePool.length === 0) return extraUserSeed ? [extraUserSeed] : [];

  const last = new Set(readLastUsedSeeds()[mixKey] ?? []);
  const fresh = uniquePool.filter((s) => !last.has(s));
  const ordered = [...shuffleArray(fresh), ...shuffleArray(uniquePool.filter((s) => last.has(s)))];
  const picked = ordered.slice(0, Math.min(count, uniquePool.length));

  if (extraUserSeed && extraUserSeed.trim() && !picked.includes(extraUserSeed.trim())) {
    picked.push(extraUserSeed.trim());
  }

  saveLastUsedSeeds(mixKey, picked);
  return picked;
}

export function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

/**
 * Weighted Fisher-Yates shuffle that keeps stronger hits biased toward the front
 * while ensuring a visibly different ordering on every open/refresh.
 */
export function weightedShuffle<T>(items: T[]): T[] {
  if (items.length <= 2) return [...items];
  const scored = items.map((item, idx) => {
    const rankBias = 1 - idx / Math.max(1, items.length);
    const jitter = Math.random();
    return { item, score: rankBias * 0.42 + jitter * 0.58 };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.item);
}

/**
 * Enforces max `maxPerArtist` tracks per artist and never places the same artist back-to-back.
 */
export function enforceArtistDiversity<T extends { id: string; title: string; artist: string }>(
  items: T[],
  maxPerArtist = 2,
): T[] {
  const counts = new Map<string, number>();
  const out: T[] = [];
  const deferred: T[] = [];

  for (const item of items) {
    const aKey = primaryArtistKey(item.artist);
    const cur = counts.get(aKey) ?? 0;
    if (cur >= maxPerArtist) continue;
    const prevKey = out.length > 0 ? primaryArtistKey(out[out.length - 1]!.artist) : '';
    if (aKey && aKey === prevKey) {
      deferred.push(item);
      continue;
    }
    counts.set(aKey, cur + 1);
    out.push(item);
  }

  for (const item of deferred) {
    const aKey = primaryArtistKey(item.artist);
    const cur = counts.get(aKey) ?? 0;
    if (cur >= maxPerArtist) continue;
    // Try inserting at a non-adjacent slot first
    let inserted = false;
    for (let i = 1; i < out.length; i++) {
      const before = primaryArtistKey(out[i - 1]!.artist);
      const after = primaryArtistKey(out[i]!.artist);
      if (aKey !== before && aKey !== after) {
        out.splice(i, 0, item);
        counts.set(aKey, cur + 1);
        inserted = true;
        break;
      }
    }
    if (!inserted) {
      out.push(item);
      counts.set(aKey, cur + 1);
    }
  }

  return out;
}

export interface BuildFreshMixOptions {
  hideDjRemixes: boolean;
  excludeIds?: Set<string>;
  extraUserSeed?: string | null;
  limit?: number;
  forceRefresh?: boolean;
  signal?: AbortSignal;
}

export async function buildFreshMixFromSeedPool(
  mixKey: string,
  seedPool: readonly string[],
  options: BuildFreshMixOptions,
): Promise<{ tracks: OfficialCatalogTrack[]; seedsUsed: string[]; error?: string }> {
  const {
    hideDjRemixes,
    excludeIds,
    extraUserSeed,
    limit = 18,
    signal,
  } = options;

  const seedsUsed = pickRotatingSeeds(mixKey, seedPool, 3, extraUserSeed);
  if (seedsUsed.length === 0) {
    return { tracks: [], seedsUsed: [], error: 'No mix seeds configured.' };
  }

  const settled = await Promise.allSettled(
    seedsUsed.map((seed) => searchOfficialItunesCatalog(seed, 16, signal)),
  );

  const merged: OfficialCatalogTrack[] = [];
  let firstError: string | undefined;
  for (const res of settled) {
    if (res.status === 'fulfilled' && res.value.ok) {
      merged.push(...res.value.tracks);
    } else if (res.status === 'fulfilled' && res.value.error && !firstError) {
      firstError = res.value.error;
    }
  }

  if (merged.length === 0) {
    return { tracks: [], seedsUsed, error: firstError ?? 'Could not load mix tracks right now.' };
  }

  // Filter junk & deduplicate by normalized (title, artist)
  const seenKey = new Set<string>();
  const deduped: OfficialCatalogTrack[] = [];
  for (const item of merged) {
    if (!item.title.trim()) continue;
    if (hideDjRemixes && isDjOrFillerEntry(item.title, item.artist)) continue;
    if (excludeIds?.has(item.id)) continue;
    const key = `${normKey(item.title)}::${primaryArtistKey(item.artist)}`;
    if (seenKey.has(key) || seenKey.has(`id:${item.id}`)) continue;
    seenKey.add(key);
    seenKey.add(`id:${item.id}`);
    deduped.push(item);
  }

  // Novelty suppression: prefer tracks NOT shown/played in the last 6 hours
  const recentlyShown = readRecentlyShown();
  const freshBucket: OfficialCatalogTrack[] = [];
  const repeatBucket: OfficialCatalogTrack[] = [];
  for (const item of deduped) {
    if (recentlyShown.has(item.id)) {
      repeatBucket.push(item);
    } else {
      freshBucket.push(item);
    }
  }

  const shuffled = [...weightedShuffle(freshBucket), ...weightedShuffle(repeatBucket)];
  const diverse = enforceArtistDiversity(shuffled, 2).slice(0, limit);
  const finalTracks =
    diverse.length > 0 ? diverse : curateChartList(merged, hideDjRemixes, 2).slice(0, limit);

  recordRecentlyShownIds(finalTracks.map((t) => t.id));
  return { tracks: finalTracks, seedsUsed };
}

export async function fetchVibeMixTracks(
  vibeId: string,
  hideDjRemixes: boolean,
  options?: { extraUserSeed?: string | null; forceRefresh?: boolean; signal?: AbortSignal },
): Promise<{ preset: VibePreset | null; tracks: OfficialCatalogTrack[]; seedsUsed?: string[]; error?: string }> {
  const preset = VIBE_PRESETS.find((v) => v.id === vibeId) ?? null;
  if (!preset) {
    return { preset: null, tracks: [], error: 'Unknown vibe preset.' };
  }
  const res = await buildFreshMixFromSeedPool(`vibe:${preset.id}`, preset.seedPool, {
    hideDjRemixes,
    extraUserSeed: options?.extraUserSeed,
    forceRefresh: options?.forceRefresh,
    signal: options?.signal,
    limit: 16,
  });
  return { preset, tracks: res.tracks, seedsUsed: res.seedsUsed, error: res.error };
}
