import React, { useEffect, useRef, useState } from 'react';
import { useLivePlaybackClock } from '@/hooks/useLivePlaybackClock';
import { androidBridge } from '@/services/androidBridge';
import { formatDuration } from '@/utils/format';

export interface ExpandingScrubberProps {
  /** Optional explicit position (used by static previews/tests). When omitted, driven imperatively via playbackTimeStore with 0 React re-renders. */
  positionMs?: number;
  durationMs: number;
  onSeek: (positionMs: number) => void;
  disabled?: boolean;
  centerSlot?: React.ReactNode;
}

/**
 * Apple Music-style expanding playback scrubber:
 * - At rest: crisp 5px translucent track with white elapsed fill (no bulky knob).
 * - On pointerdown / drag: expands smoothly to 9px with soft white glow, 60fps tabular scrub time,
 *   timestamps shift down 3px with spring easing, and light haptic ticks fire on start/edges/release.
 */
export const ExpandingScrubber: React.FC<ExpandingScrubberProps> = ({
  positionMs,
  durationMs,
  onSeek,
  disabled = false,
  centerSlot,
}) => {
  const isControlledPos = typeof positionMs === 'number';
  const trackRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const rangeRef = useRef<HTMLInputElement | null>(null);
  const elapsedRef = useRef<HTMLSpanElement | null>(null);
  const remainRef = useRef<HTMLSpanElement | null>(null);
  const edgeHapticRef = useRef<'none' | 'start' | 'end'>('none');
  const scrubbingRef = useRef(false);
  const scrubMsRef = useRef(0);
  const [isScrubbing, setIsScrubbing] = useState(false);

  const safeDuration = Math.max(0, durationMs);

  // Imperative paint: 0 React renders per frame while playing or scrubbing.
  const paint = (ms: number) => {
    const clamped = safeDuration > 0 ? Math.max(0, Math.min(safeDuration, ms)) : Math.max(0, ms);
    const ratio = safeDuration > 0 ? clamped / safeDuration : 0;
    if (fillRef.current) fillRef.current.style.transform = `scaleX(${ratio})`;
    if (rangeRef.current) rangeRef.current.value = String(Math.round(clamped));
    if (elapsedRef.current) elapsedRef.current.textContent = formatDuration(clamped);
    if (remainRef.current) remainRef.current.textContent = `-${formatDuration(Math.max(0, safeDuration - clamped))}`;
  };

  useLivePlaybackClock({
    active: !isControlledPos,
    maxFps: 15,
    onFrame: (ms) => {
      if (scrubbingRef.current || isControlledPos) return;
      paint(ms);
    },
  });

  useEffect(() => {
    if (!isControlledPos || scrubbingRef.current) return;
    paint(positionMs ?? 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isControlledPos, positionMs, safeDuration]);

  const computeMsFromClientX = (clientX: number): number => {
    const el = trackRef.current;
    if (!el || safeDuration <= 0) return 0;
    const rect = el.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / width));
    if (ratio <= 0.002 && edgeHapticRef.current !== 'start') {
      edgeHapticRef.current = 'start';
      androidBridge.triggerHaptic('tick');
    } else if (ratio >= 0.998 && edgeHapticRef.current !== 'end') {
      edgeHapticRef.current = 'end';
      androidBridge.triggerHaptic('tick');
    } else if (ratio > 0.02 && ratio < 0.98) {
      edgeHapticRef.current = 'none';
    }
    return Math.round(ratio * safeDuration);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || safeDuration <= 0) return;
    edgeHapticRef.current = 'none';
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // safe in synthetic/jsdom events
    }
    const nextMs = computeMsFromClientX(e.clientX);
    scrubMsRef.current = nextMs;
    scrubbingRef.current = true;
    paint(nextMs);
    setIsScrubbing(true);
    androidBridge.triggerHaptic('tick');
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbing || disabled) return;
    const ms = computeMsFromClientX(e.clientX);
    scrubMsRef.current = ms;
    paint(ms);
  };

  const commitScrub = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    if (!isScrubbing) return;
    const finalMs = cancelled ? scrubMsRef.current : computeMsFromClientX(e.clientX);
    scrubbingRef.current = false;
    setIsScrubbing(false);
    if (!cancelled) {
      onSeek(finalMs);
      androidBridge.triggerHaptic('tick');
    }
    edgeHapticRef.current = 'none';
  };

  return (
    <div
      className={`sn-exp-scrub ${isScrubbing ? 'sn-exp-scrub--active' : ''}`.trim()}
      data-scrubbing={isScrubbing ? 'true' : 'false'}
    >
      <div
        ref={trackRef}
        className="sn-exp-scrub__hit"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => commitScrub(e, false)}
        onPointerCancel={(e) => commitScrub(e, true)}
      >
        <div className="sn-exp-scrub__track">
          <div
            ref={fillRef}
            className="sn-exp-scrub__fill"
            style={{
              width: '100%',
              transformOrigin: 'left center',
              transform: `scaleX(${safeDuration > 0 && isControlledPos ? Math.max(0, Math.min(1, (positionMs ?? 0) / safeDuration)) : 0})`,
              willChange: 'transform',
            }}
          />
        </div>
        <input
          ref={rangeRef}
          type="range"
          className="sn-exp-scrub__range"
          aria-label="Seek track position"
          min={0}
          max={Math.max(1, safeDuration)}
          defaultValue={isControlledPos ? Math.round(Math.max(0, Math.min(safeDuration || (positionMs ?? 0), positionMs ?? 0))) : 0}
          disabled={disabled || safeDuration <= 0}
          onChange={(e) => {
            const val = Number(e.target.value);
            if (!scrubbingRef.current) onSeek(val);
          }}
        />
      </div>

      <div className="sn-exp-scrub__times">
        <span ref={elapsedRef} className="sn-exp-scrub__time sn-tabular">
          {isControlledPos ? formatDuration(Math.max(0, Math.min(safeDuration || (positionMs ?? 0), positionMs ?? 0))) : '0:00'}
        </span>
        <div className="sn-exp-scrub__center">{centerSlot}</div>
        <span ref={remainRef} className="sn-exp-scrub__time sn-exp-scrub__time--right sn-tabular">
          -{formatDuration(Math.max(0, safeDuration - (isControlledPos ? Math.max(0, Math.min(safeDuration, positionMs ?? 0)) : 0)))}
        </span>
      </div>
    </div>
  );
};
