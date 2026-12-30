import { useCallback, useEffect, useRef } from 'react';
import { usePlayerStore } from '@/stores/playerStore';

export interface LivePlaybackClockOptions {
  active: boolean;
  syncOffsetMs?: number;
  onFrame?: (livePositionMs: number, anchor: { isPlaying: boolean; durationMs: number }) => void;
}

function nowPerf(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

/**
 * Zero-lag 60fps local clock interpolation driven by `requestAnimationFrame`.
 * Re-anchors cleanly on every native playback push, seek, pause, or speed change,
 * and stops immediately when the lyrics/player view is hidden or app is backgrounded.
 */
export function useLivePlaybackClock({
  active,
  syncOffsetMs = 0,
  onFrame,
}: LivePlaybackClockOptions): { getLivePositionMs: () => number } {
  const onFrameRef = useRef(onFrame);
  onFrameRef.current = onFrame;

  const offsetRef = useRef(syncOffsetMs);
  offsetRef.current = syncOffsetMs;

  const anchorRef = useRef({
    lastPositionMs: usePlayerStore.getState().positionMs,
    lastSyncPerfMs: usePlayerStore.getState().positionSyncPerfMs || nowPerf(),
    isPlaying: usePlayerStore.getState().status === 'playing',
    playbackSpeed: usePlayerStore.getState().playbackSpeed || 1,
    durationMs: usePlayerStore.getState().durationMs || 0,
  });

  const computeLiveMs = (): number => {
    const a = anchorRef.current;
    const raw = a.isPlaying
      ? a.lastPositionMs + (nowPerf() - a.lastSyncPerfMs) * a.playbackSpeed + offsetRef.current
      : a.lastPositionMs + offsetRef.current;
    if (a.durationMs > 0) {
      return Math.max(0, Math.min(a.durationMs, raw));
    }
    return Math.max(0, raw);
  };

  const getLivePositionMsRef = useRef(computeLiveMs);
  getLivePositionMsRef.current = computeLiveMs;

  const getLivePositionMs = useCallback(() => getLivePositionMsRef.current(), []);

  useEffect(() => {
    const syncAnchorFromStore = () => {
      const s = usePlayerStore.getState();
      const prev = anchorRef.current;
      const changed =
        s.positionMs !== prev.lastPositionMs ||
        (s.status === 'playing') !== prev.isPlaying ||
        (s.playbackSpeed || 1) !== prev.playbackSpeed ||
        (s.durationMs || 0) !== prev.durationMs ||
        (s.positionSyncPerfMs > 0 && s.positionSyncPerfMs !== prev.lastSyncPerfMs);
      if (changed) {
        anchorRef.current = {
          lastPositionMs: s.positionMs,
          lastSyncPerfMs: s.positionSyncPerfMs > 0 ? s.positionSyncPerfMs : nowPerf(),
          isPlaying: s.status === 'playing',
          playbackSpeed: s.playbackSpeed || 1,
          durationMs: s.durationMs || 0,
        };
      }
      if (active) {
        onFrameRef.current?.(computeLiveMs(), {
          isPlaying: anchorRef.current.isPlaying,
          durationMs: anchorRef.current.durationMs,
        });
      }
    };

    syncAnchorFromStore();
    const unsub = usePlayerStore.subscribe(syncAnchorFromStore);

    let rafId: number | null = null;
    const stopLoop = () => {
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
      rafId = null;
    };

    const tick = () => {
      rafId = null;
      if (!active || (typeof document !== 'undefined' && document.hidden)) return;
      onFrameRef.current?.(computeLiveMs(), {
        isPlaying: anchorRef.current.isPlaying,
        durationMs: anchorRef.current.durationMs,
      });
      if (anchorRef.current.isPlaying && typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(tick);
      }
    };

    const startIfNeeded = () => {
      if (!active || (typeof document !== 'undefined' && document.hidden)) {
        stopLoop();
        return;
      }
      onFrameRef.current?.(computeLiveMs(), {
        isPlaying: anchorRef.current.isPlaying,
        durationMs: anchorRef.current.durationMs,
      });
      if (
        anchorRef.current.isPlaying &&
        rafId === null &&
        typeof requestAnimationFrame === 'function'
      ) {
        rafId = requestAnimationFrame(tick);
      }
    };

    startIfNeeded();
    const unsubLoop = usePlayerStore.subscribe(() => {
      if (anchorRef.current.isPlaying) startIfNeeded();
      else stopLoop();
    });

    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.hidden) stopLoop();
      else startIfNeeded();
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }

    return () => {
      stopLoop();
      unsub();
      unsubLoop();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }, [active, syncOffsetMs]);

  return { getLivePositionMs };
}
