import { useEffect, useState } from 'react';
import { usePlayerStore } from '@/stores/playerStore';
import { playbackTimeStore } from '@/stores/playbackTimeStore';
import { useLivePlaybackClock } from '@/hooks/useLivePlaybackClock';

/** Interpolated live position read on demand (event handlers, bookmarks, jam sync). Never subscribes. */
export function getLivePositionNow(): number {
  const p = usePlayerStore.getState();
  const t = playbackTimeStore.getState();
  const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
  const perf = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const raw =
    p.status === 'playing' && !isJsdom
      ? t.positionMs + (perf - t.syncPerfMs) * (p.playbackSpeed || 1)
      : t.positionMs;
  const dur = p.durationMs || t.durationMs || 0;
  return Math.max(0, dur > 0 ? Math.min(dur, raw) : raw);
}

/**
 * React state mirror of the live position for desktop/secondary surfaces that need a number in render.
 * Throttled (default 4fps) and scoped to the component that calls it; do NOT use in app-wide shells.
 */
export function usePlaybackPositionMs(maxFps = 4): number {
  const [pos, setPos] = useState(() => Math.round(getLivePositionNow() / 250) * 250);
  useLivePlaybackClock({
    active: true,
    maxFps,
    onFrame: (ms) => {
      const q = Math.round(ms / 250) * 250;
      setPos((prev) => (prev === q ? prev : q));
    },
  });
  useEffect(() => {
    setPos(Math.round(getLivePositionNow() / 250) * 250);
  }, []);
  return pos;
}
