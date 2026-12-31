import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CATEGORY_SEED_POOLS,
  enforceArtistDiversity,
  pickRotatingSeeds,
  recordRecentlyShownIds,
  VIBE_PRESETS,
  weightedShuffle,
} from '@/services/vibeMixes';
import { CHART_CACHE_TTL_MS, fetchMadeFromYourPlays } from '@/services/homeCharts';

const ROOT = path.resolve(__dirname, '../..');

function readRepoFile(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

describe('v0.6.5 Recommendations, Multi-Seed Mixes, Charts & Visual Fixes', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('defines rich 6+ seed pools for every Home vibe and Search category', () => {
    expect(VIBE_PRESETS.length).toBeGreaterThanOrEqual(6);
    for (const preset of VIBE_PRESETS) {
      expect(preset.seedPool.length).toBeGreaterThanOrEqual(6);
    }
    const requiredCats = [
      'chill',
      'commute',
      'workout',
      'party',
      'sinhala-south-asian',
      'hindi-hits',
      'hip-hop',
      'focus',
      'rock-indie',
    ];
    for (const key of requiredCats) {
      expect(CATEGORY_SEED_POOLS[key]?.length).toBeGreaterThanOrEqual(6);
    }
  });

  it('rotates seeds across consecutive draws without repeating the previous set', () => {
    const pool = ['s1', 's2', 's3', 's4', 's5', 's6'];
    const first = pickRotatingSeeds('mix:test', pool, 3);
    const second = pickRotatingSeeds('mix:test', pool, 3);
    expect(first).toHaveLength(3);
    expect(second).toHaveLength(3);
    const overlap = second.filter((s) => first.includes(s));
    expect(overlap.length).toBe(0);
  });

  it('enforces max 2 tracks per artist and avoids back-to-back repeats', () => {
    const input = [
      { id: '1', title: 'Song A1', artist: 'Artist A' },
      { id: '2', title: 'Song A2', artist: 'Artist A' },
      { id: '3', title: 'Song A3', artist: 'Artist A' },
      { id: '4', title: 'Song B1', artist: 'Artist B' },
      { id: '5', title: 'Song B2', artist: 'Artist B' },
      { id: '6', title: 'Song C1', artist: 'Artist C' },
    ];
    const result = enforceArtistDiversity(input, 2);
    const countA = result.filter((t) => t.artist === 'Artist A').length;
    expect(countA).toBeLessThanOrEqual(2);
    for (let i = 1; i < result.length; i++) {
      expect(result[i]!.artist).not.toBe(result[i - 1]!.artist);
    }
  });

  it('weightedShuffle preserves every item', () => {
    const items = ['a', 'b', 'c', 'd', 'e', 'f'];
    const shuffled = weightedShuffle(items);
    expect(shuffled).toHaveLength(items.length);
    expect(shuffled.sort()).toEqual([...items].sort());
  });

  it('persists recently shown IDs with a bounded cap of 120', () => {
    const ids = Array.from({ length: 150 }, (_, i) => `track:${i}`);
    recordRecentlyShownIds(ids);
    const raw = window.localStorage.getItem('sonora.recently_shown.v1');
    expect(raw).toBeTruthy();
    const parsed = JSON.parse(raw!) as Array<{ id: string; atMs: number }>;
    expect(parsed.length).toBeLessThanOrEqual(120);
  });

  it('uses a 3-hour TTL for regional/global chart caches', () => {
    expect(CHART_CACHE_TTL_MS).toBe(3 * 60 * 60 * 1000);
  });

  it('builds a multi-artist subtitle for fetchMadeFromYourPlays', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          results: [
            {
              trackId: 101,
              trackName: 'Track One',
              artistName: 'Artist One',
              collectionName: 'Album One',
              artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg',
              trackTimeMillis: 200000,
            },
            {
              trackId: 102,
              trackName: 'Track Two',
              artistName: 'Artist Two',
              collectionName: 'Album Two',
              artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg',
              trackTimeMillis: 210000,
            },
          ],
        }),
      }),
    );

    const res = await fetchMadeFromYourPlays(
      [
        { id: 't1', title: 'Seed 1', artistName: 'Yugantha Perera' },
        { id: 't2', title: 'Seed 2', artistName: 'Arijit Singh' },
        { id: 't3', title: 'Seed 3', artistName: 'The Weeknd' },
      ],
      ['Yugantha Perera', 'Arijit Singh', 'The Weeknd'],
      true,
    );

    expect(res.subtitle).toContain('Yugantha Perera');
    expect(res.subtitle).toContain('Arijit Singh');
    expect(res.subtitle).toContain('& more');
    expect(res.tracks.length).toBeGreaterThan(0);
  });

  it('ships native SonoraRecommendationEngine.kt and wires bridge methods safely', () => {
    const engineKt = readRepoFile(
      'src-tauri/gen/android/app/src/main/java/app/sonora/desktop/SonoraRecommendationEngine.kt',
    );
    expect(engineKt).toContain('cacheStreamInfo');
    expect(engineKt).toContain('getRelatedTracks');
    expect(engineKt).toContain('relatedItems');
    expect(engineKt).toContain('searchTrendingMusic');
    expect(engineKt).toContain('fetchGlobalDeezerCharts');

    const bridgeKt = readRepoFile(
      'src-tauri/gen/android/app/src/main/java/app/sonora/desktop/SonoraAndroidBridge.kt',
    );
    expect(bridgeKt).toContain('fun getRelatedTracks(');
    expect(bridgeKt).toContain('fun searchTrendingYouTubeMusic(');
    expect(bridgeKt).toContain('fun fetchGlobalDeezerCharts(');

    const homePage = readRepoFile('src/pages/HomePage.tsx');
    expect(homePage).toContain('fetchMadeFromYourPlays');
    expect(homePage).toContain('fetchMoreLikeTrack');
    expect(homePage).toContain('Shuffle Refresh');

    const searchPage = readRepoFile('src/pages/SearchPage.tsx');
    expect(searchPage).not.toContain('sn-cat-card__watermark');
    expect(searchPage).toContain('sn-oled-search-sticky');
    expect(searchPage).toContain('buildFreshMixFromSeedPool');
    expect(searchPage).toContain('Shuffle Refresh');
  });

  it('preserves strict CSS invariants (no gradients, no pill radii, no #1ed760)', () => {
    for (const cssPath of [
      'src/styles/mobile.css',
      'src/styles/components.css',
      'src/styles/tokens.css',
    ]) {
      const css = readRepoFile(cssPath);
      expect(css, cssPath).not.toMatch(/linear-gradient|radial-gradient|999px|9999px|#1ed760/i);
    }
  });
});
