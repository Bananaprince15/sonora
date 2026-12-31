import { useCallback, useEffect, useRef } from 'react';
import { usePlayerStore } from '@/stores/playerStore';
import { playbackTimeStore } from '@/stores/playbackTimeStore';
import { isAppForeground, subscribeAppVisibility } from '@/utils/appVisibility';

export interface LivePlaybackClockOptions {
  active: boolean;
  syncOffsetMs?: number;
  /** Cap per-frame callbacks (e.g. 4 for progress bars/timestamps). 0 = every animation frame. */
  maxFps?: number;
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
  maxFps = 0,
  onFrame,
}: LivePlaybackClockOptions): { getLivePositionMs: () => number } {
  const onFrameRef = useRef(onFrame);
  onFrameRef.current = onFrame;

  const offsetRef = useRef(syncOffsetMs);
  offsetRef.current = syncOffsetMs;

  const anchorRef = useRef({
    lastPositionMs: playbackTimeStore.getState().positionMs,
    lastSyncPerfMs: playbackTimeStore.getState().syncPerfMs || nowPerf(),
    isPlaying: usePlayerStore.getState().status === 'playing',
    playbackSpeed: usePlayerStore.getState().playbackSpeed || 1,
    durationMs: usePlayerStore.getState().durationMs || playbackTimeStore.getState().durationMs || 0,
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
      const t = playbackTimeStore.getState();
      const prev = anchorRef.current;
      const dur = s.durationMs || t.durationMs || 0;
      const changed =
        t.positionMs !== prev.lastPositionMs ||
        (s.status === 'playing') !== prev.isPlaying ||
        (s.playbackSpeed || 1) !== prev.playbackSpeed ||
        dur !== prev.durationMs ||
        (t.syncPerfMs > 0 && t.syncPerfMs !== prev.lastSyncPerfMs);
      if (changed) {
        anchorRef.current = {
          lastPositionMs: t.positionMs,
          lastSyncPerfMs: t.syncPerfMs > 0 ? t.syncPerfMs : nowPerf(),
          isPlaying: s.status === 'playing',
          playbackSpeed: s.playbackSpeed || 1,
          durationMs: dur,
        };
      }
      if (active && isAppForeground()) {
        onFrameRef.current?.(computeLiveMs(), {
          isPlaying: anchorRef.current.isPlaying,
          durationMs: anchorRef.current.durationMs,
        });
      }
    };

    syncAnchorFromStore();
    const unsub = usePlayerStore.subscribe(syncAnchorFromStore);
    const unsubTime = playbackTimeStore.subscribe(syncAnchorFromStore);

    let rafId: number | null = null;
    const stopLoop = () => {
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
      rafId = null;
    };

    let lastFrameAt = 0;
    const minFrameGap = maxFps > 0 ? 1000 / maxFps : 0;
    const tick = () => {
      rafId = null;
      if (!active || !isAppForeground()) return;
      const t0 = nowPerf();
      if (minFrameGap > 0 && t0 - lastFrameAt < minFrameGap) {
        if (anchorRef.current.isPlaying && typeof requestAnimationFrame === 'function') {
          rafId = requestAnimationFrame(tick);
        }
        return;
      }
      lastFrameAt = t0;
      onFrameRef.current?.(computeLiveMs(), {
        isPlaying: anchorRef.current.isPlaying,
        durationMs: anchorRef.current.durationMs,
      });
      if (anchorRef.current.isPlaying && typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(tick);
      }
    };

    const startIfNeeded = () => {
      if (!active || !isAppForeground()) {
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
    const onAnchorChange = () => {
      if (anchorRef.current.isPlaying) startIfNeeded();
      else stopLoop();
    };
    const unsubLoop = usePlayerStore.subscribe(onAnchorChange);

    const unsubVis = subscribeAppVisibility((visible) => {
      if (!visible) stopLoop();
      else startIfNeeded();
    });

    return () => {
      stopLoop();
      unsub();
      unsubTime();
      unsubLoop();
      unsubVis();
    };
  }, [active, syncOffsetMs, maxFps]);

  return { getLivePositionMs };
}
