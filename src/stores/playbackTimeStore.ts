import { createStore } from 'zustand/vanilla';

/**
 * High-frequency playback time state, intentionally isolated from `playerStore`.
 * Nothing in React should subscribe to this with a selector; leaf components read it
 * imperatively (see `useLivePlaybackClock`) so a ticking song causes zero virtual-DOM diffs.
 */
export interface PlaybackTimeState {
  positionMs: number;
  bufferedPositionMs: number;
  /** performance.now() stamp of when `positionMs` was observed natively. */
  syncPerfMs: number;
  durationMs: number;
  isBuffering: boolean;
}

function nowPerf(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export const playbackTimeStore = createStore<PlaybackTimeState>(() => ({
  positionMs: 0,
  bufferedPositionMs: 0,
  syncPerfMs: nowPerf(),
  durationMs: 0,
  isBuffering: false,
}));

export interface NativeTick {
  p?: number;
  t?: number;
  b?: number;
  buf?: boolean;
}

/** Apply a tiny `{ p, t, b, buf }` tick without touching the main player store. */
export function applyPlaybackTick(tick: NativeTick): void {
  const patch: Partial<PlaybackTimeState> = { syncPerfMs: nowPerf() };
  if (typeof tick.p === 'number' && Number.isFinite(tick.p)) patch.positionMs = Math.max(0, tick.p);
  if (typeof tick.t === 'number' && tick.t > 0) patch.durationMs = tick.t;
  if (typeof tick.b === 'number' && Number.isFinite(tick.b)) patch.bufferedPositionMs = Math.max(0, tick.b);
  if (typeof tick.buf === 'boolean') patch.isBuffering = tick.buf;
  playbackTimeStore.setState(patch);
}

export function setPlaybackPosition(positionMs: number, bufferedPositionMs?: number): void {
  playbackTimeStore.setState({
    positionMs: Math.max(0, positionMs),
    syncPerfMs: nowPerf(),
    ...(typeof bufferedPositionMs === 'number' ? { bufferedPositionMs } : {}),
  });
}
