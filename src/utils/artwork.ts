import { convertFileSrc } from '@tauri-apps/api/core';
import { tauriClient } from '@/services/tauriClient';

/**
 * Resolves a local file path or URL into a safe `<img>` src for both Tauri desktop
 * and web preview environments.
 */
export function resolveArtworkSrc(path?: string | null): string | null {
  if (!path) return null;
  const trimmed = path.trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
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
