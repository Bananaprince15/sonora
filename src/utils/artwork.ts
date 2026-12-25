import { convertFileSrc } from '@tauri-apps/api/core';
import { tauriClient } from '@/services/tauriClient';

export type ArtworkSizeHint = 'thumb' | 'card' | 'full';

/**
 * Downsizes remote CDN artwork URLs (e.g. Apple/iTunes 600x600bb -> 160x160bb or 240x240bb)
 * for list rows and grid cards so covers load 5-6x faster on mobile networks, while keeping
 * full 600x600 resolution for the Full-Screen Now Playing stage.
 */
function optimizeRemoteArtworkUrl(url: string, sizeHint: ArtworkSizeHint): string {
  if (sizeHint === 'full') return url;
  if (url.includes('mzstatic.com') && /\d+x\d+bb/.test(url)) {
    const dim = sizeHint === 'thumb' ? '160x160bb' : '240x240bb';
    return url.replace(/\d+x\d+bb/, dim);
  }
  return url;
}

/**
 * Resolves a local file path or URL into a safe, size-optimized `<img>` src for both
 * Tauri desktop/Android and web preview environments.
 */
export function resolveArtworkSrc(
  path?: string | null,
  sizeHint: ArtworkSizeHint = 'card'
): string | null {
  if (!path) return null;
  const trimmed = path.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return optimizeRemoteArtworkUrl(trimmed, sizeHint);
  }
  if (
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('asset:')
  ) {
    return trimmed;
  }
  if (tauriClient.isDesktop()) {
    try {
      return convertFileSrc(trimmed);
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}
