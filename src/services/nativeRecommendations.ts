import { androidBridge } from '@/services/androidBridge';
import type { ChartAlbum, ChartSong } from '@/services/homeCharts';

export interface RelatedTrackResult {
  id: string;
  videoId: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  artworkUrl: string | null;
  releaseDate?: string;
  genre?: string | null;
  source?: string;
}

let reqCounter = 0;

function nextReqId(prefix: string): string {
  return `${prefix}-${Date.now()}-${++reqCounter}`;
}

export async function requestNativeRelatedTracks(
  videoIdOrTrack: string | { id: string; title: string; artistName?: string; artist?: string; durationMs?: number; matchedRemoteId?: string | null },
  limit = 12,
  timeoutMs = 14_000,
): Promise<RelatedTrackResult[]> {
  if (!androidBridge.isAndroid()) return [];
  const payload =
    typeof videoIdOrTrack === 'string'
      ? videoIdOrTrack
      : JSON.stringify({
          id: videoIdOrTrack.id,
          title: videoIdOrTrack.title,
          artist: videoIdOrTrack.artistName ?? videoIdOrTrack.artist ?? '',
          durationMs: videoIdOrTrack.durationMs ?? 0,
          matchedRemoteId: videoIdOrTrack.matchedRemoteId ?? null,
        });
  const requestId = nextReqId('rel');

  return new Promise<RelatedTrackResult[]>((resolve) => {
    let settled = false;
    const cleanup = () => {
      window.removeEventListener('sonora:android-related-tracks', onEvent);
      window.clearTimeout(timer);
    };
    const onEvent = (evt: Event) => {
      const detail = (
        evt as CustomEvent<{
          requestId?: string;
          ok?: boolean;
          tracks?: RelatedTrackResult[];
        }>
      ).detail;
      if (!detail || detail.requestId !== requestId || settled) return;
      settled = true;
      cleanup();
      resolve(Array.isArray(detail.tracks) ? detail.tracks : []);
    };
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        resolve([]);
      }
    }, timeoutMs);
    window.addEventListener('sonora:android-related-tracks', onEvent);
    const dispatched = androidBridge.getRelatedTracks(requestId, payload, limit);
    if (!dispatched) {
      settled = true;
      cleanup();
      resolve([]);
    }
  });
}

export async function requestNativeYouTubeTrending(
  queries: string[],
  limit = 20,
  timeoutMs = 15_000,
): Promise<RelatedTrackResult[]> {
  if (!androidBridge.isAndroid() || queries.length === 0) return [];
  const requestId = nextReqId('yttrend');

  return new Promise<RelatedTrackResult[]>((resolve) => {
    let settled = false;
    const cleanup = () => {
      window.removeEventListener('sonora:android-yt-trending', onEvent);
      window.clearTimeout(timer);
    };
    const onEvent = (evt: Event) => {
      const detail = (
        evt as CustomEvent<{
          requestId?: string;
          ok?: boolean;
          tracks?: RelatedTrackResult[];
        }>
      ).detail;
      if (!detail || detail.requestId !== requestId || settled) return;
      settled = true;
      cleanup();
      resolve(Array.isArray(detail.tracks) ? detail.tracks : []);
    };
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        resolve([]);
      }
    }, timeoutMs);
    window.addEventListener('sonora:android-yt-trending', onEvent);
    const dispatched = androidBridge.searchTrendingYouTubeMusic(
      requestId,
      JSON.stringify(queries),
      limit,
    );
    if (!dispatched) {
      settled = true;
      cleanup();
      resolve([]);
    }
  });
}

export async function requestGlobalDeezerCharts(
  timeoutMs = 12_000,
): Promise<{ ok: boolean; source: string; albums: ChartAlbum[]; songs: ChartSong[] } | null> {
  if (!androidBridge.isAndroid()) return null;
  const requestId = nextReqId('dzchart');

  return new Promise((resolve) => {
    let settled = false;
    const cleanup = () => {
      window.removeEventListener('sonora:android-deezer-charts', onEvent);
      window.clearTimeout(timer);
    };
    const onEvent = (evt: Event) => {
      const detail = (
        evt as CustomEvent<{
          requestId?: string;
          ok?: boolean;
          source?: string;
          albums?: ChartAlbum[];
          songs?: ChartSong[];
        }>
      ).detail;
      if (!detail || detail.requestId !== requestId || settled) return;
      settled = true;
      cleanup();
      resolve({
        ok: Boolean(detail.ok),
        source: detail.source ?? 'deezer-global-chart',
        albums: Array.isArray(detail.albums) ? detail.albums : [],
        songs: Array.isArray(detail.songs) ? detail.songs : [],
      });
    };
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        resolve(null);
      }
    }, timeoutMs);
    window.addEventListener('sonora:android-deezer-charts', onEvent);
    const dispatched = androidBridge.fetchGlobalDeezerCharts(requestId);
    if (!dispatched) {
      settled = true;
      cleanup();
      resolve(null);
    }
  });
}
