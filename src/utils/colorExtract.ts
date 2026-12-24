import { resolveArtworkSrc } from '@/utils/artwork';

export interface AmbientPalette {
  primaryHex: string;
  deepHex: string;
  surfaceTint: string;
}

const PALETTE_CACHE = new Map<string, AmbientPalette>();

const FALLBACK_PALETTES: AmbientPalette[] = [
  { primaryHex: '#1f4d3a', deepHex: '#0d1f18', surfaceTint: '#1a382c' },
  { primaryHex: '#243c5a', deepHex: '#0e1724', surfaceTint: '#1c2d42' },
  { primaryHex: '#4b2c3b', deepHex: '#1c1016', surfaceTint: '#36202a' },
  { primaryHex: '#3c3354', deepHex: '#161320', surfaceTint: '#2b253d' },
  { primaryHex: '#4c3b28', deepHex: '#1c160e', surfaceTint: '#362a1d' },
];

function deterministicFallback(seed: string): AmbientPalette {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  const idx = Math.abs(hash) % FALLBACK_PALETTES.length;
  return FALLBACK_PALETTES[idx] ?? FALLBACK_PALETTES[0]!;
}

function rgbToHex(r: number, g: number, b: number): string {
  const clampByte = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clampByte(r), clampByte(g), clampByte(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

/**
 * Battery-conscious, cached dominant color extractor using a tiny 20x20 offscreen canvas.
 * Produces rich, dark-clamped Spotify-style Now Playing & Mini-Player ambient hues.
 */
export function extractArtworkPalette(
  artworkPath: string | null | undefined,
  fallbackSeed: string
): Promise<AmbientPalette> {
  const resolved = resolveArtworkSrc(artworkPath);
  const cacheKey = resolved ?? `seed:${fallbackSeed}`;
  const cached = PALETTE_CACHE.get(cacheKey);
  if (cached) return Promise.resolve(cached);

  if (!resolved || typeof document === 'undefined' || typeof Image === 'undefined') {
    const fb = deterministicFallback(fallbackSeed);
    PALETTE_CACHE.set(cacheKey, fb);
    return Promise.resolve(fb);
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';

    const finishWithFallback = () => {
      const fb = deterministicFallback(fallbackSeed);
      PALETTE_CACHE.set(cacheKey, fb);
      resolve(fb);
    };

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const size = 20;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finishWithFallback();
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let weightSum = 0;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i] ?? 0;
          const g = data[i + 1] ?? 0;
          const b = data[i + 2] ?? 0;
          const a = data[i + 3] ?? 255;
          if (a < 128) continue;

          const maxC = Math.max(r, g, b);
          const minC = Math.min(r, g, b);
          const saturation = maxC === 0 ? 0 : (maxC - minC) / maxC;
          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          if (luma < 18 || luma > 242) continue;

          const weight = 0.4 + saturation * 1.8;
          rSum += r * weight;
          gSum += g * weight;
          bSum += b * weight;
          weightSum += weight;
        }

        if (weightSum <= 0.01) {
          finishWithFallback();
          return;
        }

        // Clamp luminance so white primary text ALWAYS maintains high WCAG contrast
        let rAvg = rSum / weightSum;
        let gAvg = gSum / weightSum;
        let bAvg = bSum / weightSum;
        const luma = 0.299 * rAvg + 0.587 * gAvg + 0.114 * bAvg;
        if (luma > 125) {
          const scale = 125 / luma;
          rAvg *= scale;
          gAvg *= scale;
          bAvg *= scale;
        } else if (luma < 38) {
          const boost = 38 / Math.max(1, luma);
          rAvg = Math.min(130, rAvg * boost);
          gAvg = Math.min(130, gAvg * boost);
          bAvg = Math.min(130, bAvg * boost);
        }

        const palette: AmbientPalette = {
          primaryHex: rgbToHex(rAvg * 0.85, gAvg * 0.85, bAvg * 0.85),
          deepHex: rgbToHex(rAvg * 0.28, gAvg * 0.28, bAvg * 0.28),
          surfaceTint: rgbToHex(rAvg * 0.52 + 16, gAvg * 0.52 + 16, bAvg * 0.52 + 16),
        };
        if (PALETTE_CACHE.size > 200) {
          const firstKey = PALETTE_CACHE.keys().next().value;
          if (firstKey) PALETTE_CACHE.delete(firstKey);
        }
        PALETTE_CACHE.set(cacheKey, palette);
        resolve(palette);
      } catch {
        finishWithFallback();
      }
    };

    img.onerror = finishWithFallback;
    img.src = resolved;
  });
}
