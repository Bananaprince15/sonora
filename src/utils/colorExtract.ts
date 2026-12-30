import { resolveArtworkSrc } from '@/utils/artwork';

export type UnitRgb = [number, number, number];
export type MeshRgbTuple = [UnitRgb, UnitRgb, UnitRgb, UnitRgb, UnitRgb];

export interface AmbientPalette {
  primaryHex: string;
  deepHex: string;
  surfaceTint: string;
  glowRgba: string;
  artRgb: string;
  vibrantHex: string;
  darkVibrantHex: string;
  mutedHex: string;
  dominantHex: string;
  deepAccentHex: string;
  meshRgb: MeshRgbTuple;
}

const MAX_CACHE_ENTRIES = 240;
const PALETTE_CACHE = new Map<string, AmbientPalette>();

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [clampByte(r), clampByte(g), clampByte(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

export function hexToRgbBytes(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = parseInt((clean[0] ?? '0') + (clean[0] ?? '0'), 16);
    const g = parseInt((clean[1] ?? '0') + (clean[1] ?? '0'), 16);
    const b = parseInt((clean[2] ?? '0') + (clean[2] ?? '0'), 16);
    return [Number.isFinite(r) ? r : 18, Number.isFinite(g) ? g : 24, Number.isFinite(b) ? b : 36];
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return [Number.isFinite(r) ? r : 18, Number.isFinite(g) ? g : 24, Number.isFinite(b) ? b : 36];
  }
  return [18, 24, 36];
}

export function hexToUnitRgb(hex: string): UnitRgb {
  const [r, g, b] = hexToRgbBytes(hex);
  return [r / 255, g / 255, b / 255];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const l = (max + min) / 2;
  if (d === 0) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;
  return [h * 360, s, l];
}

function hslToRgb(hDeg: number, s: number, l: number): [number, number, number] {
  const h = (((hDeg % 360) + 360) % 360) / 360;
  const sat = Math.max(0, Math.min(1, s));
  const lig = Math.max(0, Math.min(1, l));
  if (sat === 0) {
    const v = clampByte(lig * 255);
    return [v, v, v];
  }
  const q = lig < 0.5 ? lig * (1 + sat) : lig + sat - lig * sat;
  const p = 2 * lig - q;
  const hue2rgb = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [
    clampByte(hue2rgb(h + 1 / 3) * 255),
    clampByte(hue2rgb(h) * 255),
    clampByte(hue2rgb(h - 1 / 3) * 255),
  ];
}

/**
 * Boosts saturation (1.25x–1.4x) and clamps lightness <= 42% so album colors stay
 * genuinely luminous and vivid (never muddy brown/gray, never washing out white text).
 */
export function enrichMeshColor(
  r: number,
  g: number,
  b: number,
  opts: { satBoost?: number; minL?: number; maxL?: number; hueShiftDeg?: number } = {}
): [number, number, number] {
  const { satBoost = 1.32, minL = 0.16, maxL = 0.42, hueShiftDeg = 0 } = opts;
  const [h, s, l] = rgbToHsl(r, g, b);
  const clampedL = Math.max(minL, Math.min(maxL, l));
  if (s < 0.07) {
    return hslToRgb(h + hueShiftDeg, Math.min(0.18, s * 1.1), clampedL);
  }
  const boostedS = Math.max(Math.min(0.94, s * satBoost), Math.min(0.48, s + 0.12));
  return hslToRgb(h + hueShiftDeg, boostedS, clampedL);
}

function buildPaletteFromHexes(
  vibrantHex: string,
  darkVibrantHex: string,
  mutedHex: string,
  dominantHex: string,
  deepAccentHex: string
): AmbientPalette {
  const [vr, vg, vb] = hexToRgbBytes(vibrantHex);
  const [dr, dg, db] = hexToRgbBytes(dominantHex);
  const [ar, ag, ab] = hexToRgbBytes(deepAccentHex);
  const artR = clampByte(vr * 0.72 + dr * 0.28);
  const artG = clampByte(vg * 0.72 + dg * 0.28);
  const artB = clampByte(vb * 0.72 + db * 0.28);
  return {
    primaryHex: dominantHex,
    deepHex: deepAccentHex,
    surfaceTint: `rgba(${clampByte(dr * 0.42 + 12)}, ${clampByte(dg * 0.42 + 12)}, ${clampByte(db * 0.46 + 18)}, 0.72)`,
    glowRgba: `rgba(${artR}, ${artG}, ${artB}, 0.52)`,
    artRgb: `${artR}, ${artG}, ${artB}`,
    vibrantHex,
    darkVibrantHex,
    mutedHex,
    dominantHex,
    deepAccentHex: rgbToHex(ar, ag, ab),
    meshRgb: [
      hexToUnitRgb(vibrantHex),
      hexToUnitRgb(darkVibrantHex),
      hexToUnitRgb(mutedHex),
      hexToUnitRgb(dominantHex),
      hexToUnitRgb(deepAccentHex),
    ],
  };
}

/**
 * Rich, luminous non-purple-pink fallback palettes (lightness <= 42%) used before artwork loads.
 */
const FALLBACK_PALETTES: AmbientPalette[] = [
  // Deep ocean sapphire
  buildPaletteFromHexes('#0a78e6', '#104e9e', '#1a5d8a', '#0e3c73', '#07101f'),
  // Luminous crimson ember
  buildPaletteFromHexes('#bf2633', '#8c1a2e', '#99381f', '#6b1420', '#170709'),
  // Forest emerald
  buildPaletteFromHexes('#179c6b', '#0f6b54', '#1f705c', '#0e4a3d', '#061411'),
  // Warm amber sunset
  buildPaletteFromHexes('#c96a1c', '#944314', '#a85a23', '#6b2f0e', '#170c06'),
  // Slate cobalt
  buildPaletteFromHexes('#2e6ec2', '#1f4987', '#295780', '#19355e', '#08101c'),
];

export const DEFAULT_SONORA_PALETTE: AmbientPalette = FALLBACK_PALETTES[0]!;

function deterministicFallback(seed: string): AmbientPalette {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  const idx = Math.abs(hash) % FALLBACK_PALETTES.length;
  return FALLBACK_PALETTES[idx] ?? FALLBACK_PALETTES[0]!;
}

function setCacheEntry(key: string, value: AmbientPalette): void {
  if (PALETTE_CACHE.has(key)) {
    PALETTE_CACHE.delete(key);
  } else if (PALETTE_CACHE.size >= MAX_CACHE_ENTRIES) {
    const firstKey = PALETTE_CACHE.keys().next().value;
    if (firstKey) PALETTE_CACHE.delete(firstKey);
  }
  PALETTE_CACHE.set(key, value);
}

/**
 * Derives a luminous 5-color fluid mesh palette from Android's native `ArtworkPaletteExtractor` hints
 * with 1.25x–1.36x saturation boost and <= 42% lightness clamp so vivid covers never turn muddy brown/gray.
 */
export function paletteFromNativeHints(
  nativePalette: { dominantHex: string; darkMutedHex: string; vibrantHex: string },
  base?: AmbientPalette
): AmbientPalette {
  const fallback = base ?? DEFAULT_SONORA_PALETTE;
  const vibRaw = hexToRgbBytes(nativePalette.vibrantHex || fallback.vibrantHex);
  const domRaw = hexToRgbBytes(nativePalette.dominantHex || fallback.dominantHex);
  const darkRaw = hexToRgbBytes(nativePalette.darkMutedHex || fallback.deepAccentHex);

  const [vr, vg, vb] = enrichMeshColor(vibRaw[0], vibRaw[1], vibRaw[2], {
    satBoost: 1.36,
    minL: 0.24,
    maxL: 0.42,
  });
  const [dr, dg, db] = enrichMeshColor(domRaw[0], domRaw[1], domRaw[2], {
    satBoost: 1.3,
    minL: 0.17,
    maxL: 0.36,
  });
  const [dvr, dvg, dvb] = enrichMeshColor(vr, vg, vb, {
    satBoost: 1.28,
    minL: 0.18,
    maxL: 0.35,
    hueShiftDeg: 18,
  });
  const [mr, mg, mb] = enrichMeshColor(dr, dg, db, {
    satBoost: 1.26,
    minL: 0.15,
    maxL: 0.32,
    hueShiftDeg: -20,
  });
  const [kr, kg, kb] = enrichMeshColor(darkRaw[0], darkRaw[1], darkRaw[2], {
    satBoost: 1.25,
    minL: 0.06,
    maxL: 0.13,
  });

  return buildPaletteFromHexes(
    rgbToHex(vr, vg, vb),
    rgbToHex(dvr, dvg, dvb),
    rgbToHex(mr, mg, mb),
    rgbToHex(dr, dg, db),
    rgbToHex(kr, kg, kb)
  );
}

interface HueBucket {
  weight: number;
  satWeight: number;
  r: number;
  g: number;
  b: number;
  vr: number;
  vg: number;
  vb: number;
  mr: number;
  mg: number;
  mb: number;
  mutedWeight: number;
}

/**
 * Battery-conscious, cached 5-color artwork palette extractor using a tiny 28×28 offscreen canvas.
 * Buckets pixels into 12 hue sectors to produce vibrant, dark vibrant, muted, dominant, and deep accent hues.
 */
export function extractArtworkPalette(
  artworkPath: string | null | undefined,
  fallbackSeed: string
): Promise<AmbientPalette> {
  const resolved = resolveArtworkSrc(artworkPath, 'thumb');
  const cacheKey = resolved ?? `seed:${fallbackSeed}`;
  const cached = PALETTE_CACHE.get(cacheKey);
  if (cached) return Promise.resolve(cached);

  if (!resolved || typeof document === 'undefined' || typeof Image === 'undefined') {
    const fb = deterministicFallback(fallbackSeed);
    setCacheEntry(cacheKey, fb);
    return Promise.resolve(fb);
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';

    const finishWithFallback = () => {
      const fb = deterministicFallback(fallbackSeed);
      setCacheEntry(cacheKey, fb);
      resolve(fb);
    };

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const size = 28;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finishWithFallback();
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        const buckets: HueBucket[] = Array.from({ length: 12 }, () => ({
          weight: 0,
          satWeight: 0,
          r: 0,
          g: 0,
          b: 0,
          vr: 0,
          vg: 0,
          vb: 0,
          mr: 0,
          mg: 0,
          mb: 0,
          mutedWeight: 0,
        }));

        let totalValid = 0;
        let chromaticPixels = 0;
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i] ?? 0;
          const g = data[i + 1] ?? 0;
          const b = data[i + 2] ?? 0;
          const a = data[i + 3] ?? 255;
          if (a < 128) continue;

          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          if (luma < 12 || luma > 246) continue;

          totalValid += 1;
          sumR += r;
          sumG += g;
          sumB += b;

          const [h, s] = rgbToHsl(r, g, b);
          if (s >= 0.14) chromaticPixels += 1;

          const sector = Math.min(11, Math.floor((h % 360) / 30));
          const bucket = buckets[sector]!;
          const w = 0.4 + s * 1.8;
          bucket.weight += w;
          bucket.r += r * w;
          bucket.g += g * w;
          bucket.b += b * w;

          const sw = Math.pow(s, 1.5) * (1 - Math.abs(luma / 255 - 0.52) * 1.1);
          if (sw > 0.02) {
            bucket.satWeight += sw;
            bucket.vr += r * sw;
            bucket.vg += g * sw;
            bucket.vb += b * sw;
          }

          if (s >= 0.08 && s <= 0.58) {
            const mw = 0.6;
            bucket.mutedWeight += mw;
            bucket.mr += r * mw;
            bucket.mg += g * mw;
            bucket.mb += b * mw;
          }
        }

        if (totalValid < 8) {
          finishWithFallback();
          return;
        }

        // White / grayscale cover protection: tasteful cool slate palette rather than blinding wash
        if (chromaticPixels < totalValid * 0.08) {
          const avgLuma = (0.299 * sumR + 0.587 * sumG + 0.114 * sumB) / totalValid;
          const slate =
            avgLuma > 165
              ? buildPaletteFromHexes('#4f86c6', '#2a3f5f', '#3d4a5c', '#253244', '#0b0e14')
              : buildPaletteFromHexes('#6b7a90', '#2b3442', '#3a404a', '#1f252e', '#090b0f');
          setCacheEntry(cacheKey, slate);
          resolve(slate);
          return;
        }

        const byWeight = [...buckets].sort((a, b) => b.weight - a.weight);
        const bySat = [...buckets].sort((a, b) => b.satWeight - a.satWeight);

        const domB = byWeight[0]!;
        const vibB = bySat[0] && bySat[0].satWeight > 0.1 ? bySat[0] : domB;
        const secB = byWeight.find((b) => b !== domB && b.weight > 0.2) ?? bySat[1] ?? domB;
        const tertB = bySat.find((b) => b !== vibB && b !== secB && b.satWeight > 0.08) ?? secB;

        const [drRaw, dgRaw, dbRaw] = enrichMeshColor(
          domB.r / Math.max(0.01, domB.weight),
          domB.g / Math.max(0.01, domB.weight),
          domB.b / Math.max(0.01, domB.weight),
          { satBoost: 1.3, minL: 0.16, maxL: 0.36 }
        );

        const [vrRaw, vgRaw, vbRaw] = enrichMeshColor(
          vibB.satWeight > 0.1 ? vibB.vr / vibB.satWeight : drRaw,
          vibB.satWeight > 0.1 ? vibB.vg / vibB.satWeight : dgRaw,
          vibB.satWeight > 0.1 ? vibB.vb / vibB.satWeight : dbRaw,
          { satBoost: 1.38, minL: 0.24, maxL: 0.42 }
        );

        const [dvrRaw, dvgRaw, dvbRaw] = enrichMeshColor(
          tertB.satWeight > 0.08 ? tertB.vr / tertB.satWeight : vrRaw,
          tertB.satWeight > 0.08 ? tertB.vg / tertB.satWeight : vgRaw,
          tertB.satWeight > 0.08 ? tertB.vb / tertB.satWeight : vbRaw,
          { satBoost: 1.32, minL: 0.18, maxL: 0.36, hueShiftDeg: tertB === vibB ? 16 : 0 }
        );

        const [mrRaw, mgRaw, mbRaw] = enrichMeshColor(
          secB.mutedWeight > 0.2 ? secB.mr / secB.mutedWeight : secB.r / Math.max(0.01, secB.weight),
          secB.mutedWeight > 0.2 ? secB.mg / secB.mutedWeight : secB.g / Math.max(0.01, secB.weight),
          secB.mutedWeight > 0.2 ? secB.mb / secB.mutedWeight : secB.b / Math.max(0.01, secB.weight),
          { satBoost: 1.26, minL: 0.15, maxL: 0.32, hueShiftDeg: secB === domB ? -18 : 0 }
        );

        const [krRaw, kgRaw, kbRaw] = enrichMeshColor(drRaw, dgRaw, dbRaw, {
          satBoost: 1.25,
          minL: 0.06,
          maxL: 0.12,
        });

        const palette = buildPaletteFromHexes(
          rgbToHex(vrRaw, vgRaw, vbRaw),
          rgbToHex(dvrRaw, dvgRaw, dvbRaw),
          rgbToHex(mrRaw, mgRaw, mbRaw),
          rgbToHex(drRaw, dgRaw, dbRaw),
          rgbToHex(krRaw, kgRaw, kbRaw)
        );
        setCacheEntry(cacheKey, palette);
        resolve(palette);
      } catch {
        finishWithFallback();
      }
    };

    img.onerror = finishWithFallback;
    img.src = resolved;
  });
}
