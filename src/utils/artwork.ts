import { convertFileSrc } from '@tauri-apps/api/core';
import { tauriClient } from '@/services/tauriClient';

export type ArtworkSizeHint = 'thumb' | 'card' | 'full';

/**
 * Downsizes remote CDN artwork URLs (Apple mzstatic, Hearthis.at, Audius) for list rows
 * and grid cards so covers load 5-6x faster on mobile networks, while keeping full
 * high-resolution artwork for the Full-Screen Now Playing stage.
 */
function optimizeRemoteArtworkUrl(url: string, sizeHint: ArtworkSizeHint): string {
  if (sizeHint === 'full') {
    if (url.includes('img.hearthis.at')) {
      return url.replace('w200_h200', 'w500_h500');
    }
    return url;
  }
  if (url.includes('mzstatic.com') && /\d+x\d+bb/.test(url)) {
    const dim = sizeHint === 'thumb' ? '160x160bb' : '240x240bb';
    return url.replace(/\d+x\d+bb/, dim);
  }
  if (sizeHint === 'thumb' && url.includes('img.hearthis.at')) {
    return url.replace('w500_h500', 'w200_h200');
  }
  if (sizeHint === 'thumb' && url.includes('/1000x1000.')) {
    return url.replace('/1000x1000.', '/150x150.');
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
