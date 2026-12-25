import { resolveArtworkSrc } from '@/utils/artwork';

export interface AmbientPalette {
  primaryHex: string;
  deepHex: string;
  surfaceTint: string;
  glowRgba: string;
}

const PALETTE_CACHE = new Map<string, AmbientPalette>();

const FALLBACK_PALETTES: AmbientPalette[] = [
  {
    primaryHex: '#37236b',
    deepHex: '#0d0f28',
    surfaceTint: 'rgba(34, 24, 72, 0.86)',
    glowRgba: 'rgba(139, 92, 246, 0.34)',
  },
  {
    primaryHex: '#5c244f',
    deepHex: '#150d26',
    surfaceTint: 'rgba(56, 24, 54, 0.86)',
    glowRgba: 'rgba(236, 72, 153, 0.3)',
  },
  {
    primaryHex: '#632b38',
    deepHex: '#160d1f',
    surfaceTint: 'rgba(62, 27, 42, 0.86)',
    glowRgba: 'rgba(255, 107, 91, 0.28)',
  },
  {
    primaryHex: '#252f66',
    deepHex: '#0a0f26',
    surfaceTint: 'rgba(25, 34, 72, 0.86)',
    glowRgba: 'rgba(129, 140, 248, 0.32)',
  },
  {
    primaryHex: '#4a2662',
    deepHex: '#100c24',
    surfaceTint: 'rgba(46, 24, 66, 0.86)',
    glowRgba: 'rgba(168, 85, 247, 0.32)',
  },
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
 * Extracts dynamic album-art hues blended harmoniously with SONORA's deep navy-black glass surfaces.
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

          const weight = 0.35 + saturation * 2.1;
          rSum += r * weight;
          gSum += g * weight;
          bSum += b * weight;
          weightSum += weight;
        }

        if (weightSum <= 0.01) {
          finishWithFallback();
          return;
        }

        // Clamp luminance so luminous white typography ALWAYS retains crisp contrast
        let rAvg = rSum / weightSum;
        let gAvg = gSum / weightSum;
        let bAvg = bSum / weightSum;
        const luma = 0.299 * rAvg + 0.587 * gAvg + 0.114 * bAvg;
        if (luma > 128) {
          const scale = 128 / luma;
          rAvg *= scale;
          gAvg *= scale;
          bAvg *= scale;
        } else if (luma < 44) {
          const boost = 44 / Math.max(1, luma);
          rAvg = Math.min(140, rAvg * boost);
          gAvg = Math.min(140, gAvg * boost);
          bAvg = Math.min(140, bAvg * boost);
        }

        const rGlow = Math.min(255, Math.round(rAvg * 1.35 + 16));
        const gGlow = Math.min(255, Math.round(gAvg * 1.2 + 8));
        const bGlow = Math.min(255, Math.round(bAvg * 1.35 + 24));

        const palette: AmbientPalette = {
          primaryHex: rgbToHex(rAvg * 0.84, gAvg * 0.84, bAvg * 0.84),
          deepHex: rgbToHex(rAvg * 0.22 + 5, gAvg * 0.22 + 8, bAvg * 0.28 + 18),
          surfaceTint: `rgba(${Math.round(rAvg * 0.42 + 12)}, ${Math.round(gAvg * 0.42 + 14)}, ${Math.round(bAvg * 0.48 + 30)}, 0.86)`,
          glowRgba: `rgba(${rGlow}, ${gGlow}, ${bGlow}, 0.34)`,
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
