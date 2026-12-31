import React, { useRef, useState } from 'react';
import { androidBridge } from '@/services/androidBridge';
import { formatDuration } from '@/utils/format';

export interface ExpandingScrubberProps {
  positionMs: number;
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
  const trackRef = useRef<HTMLDivElement | null>(null);
  const edgeHapticRef = useRef<'none' | 'start' | 'end'>('none');
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubMs, setScrubMs] = useState(0);

  const safeDuration = Math.max(0, durationMs);
  const displayPos = isScrubbing ? scrubMs : Math.min(positionMs, safeDuration || positionMs);
  const pct = safeDuration > 0 ? Math.max(0, Math.min(100, (displayPos / safeDuration) * 100)) : 0;
  const remainingMs = Math.max(0, safeDuration - displayPos);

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
    setScrubMs(nextMs);
    setIsScrubbing(true);
    androidBridge.triggerHaptic('tick');
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbing || disabled) return;
    setScrubMs(computeMsFromClientX(e.clientX));
  };

  const commitScrub = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    if (!isScrubbing) return;
    const finalMs = cancelled ? scrubMs : computeMsFromClientX(e.clientX);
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
          <div className="sn-exp-scrub__fill" style={{ width: `${pct}%` }} />
        </div>
        <input
          type="range"
          className="sn-exp-scrub__range"
          aria-label="Seek track position"
          min={0}
          max={Math.max(1, safeDuration)}
          value={Math.min(displayPos, Math.max(1, safeDuration))}
          disabled={disabled || safeDuration <= 0}
          onChange={(e) => {
            const val = Number(e.target.value);
            if (!isScrubbing) onSeek(val);
            else setScrubMs(val);
          }}
        />
      </div>

      <div className="sn-exp-scrub__times">
        <span className="sn-exp-scrub__time sn-tabular">{formatDuration(displayPos)}</span>
        <div className="sn-exp-scrub__center">{centerSlot}</div>
        <span className="sn-exp-scrub__time sn-exp-scrub__time--right sn-tabular">
          -{formatDuration(remainingMs)}
        </span>
      </div>
    </div>
  );
};
