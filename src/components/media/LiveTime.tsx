import React, { useRef } from 'react';
import { useLivePlaybackClock } from '@/hooks/useLivePlaybackClock';
import { formatDuration } from '@/utils/format';

/**
 * Isolated leaf components for high-frequency playback time. They update the DOM imperatively
 * (`style.transform`, `textContent`) from the live clock, so React does 0 virtual-DOM diffs while a
 * song plays. The clock only runs while the leaf is mounted, the app is foregrounded and playing.
 */

export const LiveProgressFill: React.FC<{ className?: string }> = ({ className }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  useLivePlaybackClock({
    active: true,
    maxFps: 8,
    onFrame: (ms, anchor) => {
      const el = ref.current;
      if (!el) return;
      const ratio = anchor.durationMs > 0 ? Math.max(0, Math.min(1, ms / anchor.durationMs)) : 0;
      el.style.transform = `scaleX(${ratio})`;
    },
  });
  return (
    <div
      ref={ref}
      className={className}
      style={{ width: '100%', transformOrigin: 'left center', transform: 'scaleX(0)', willChange: 'transform' }}
    />
  );
};

export const LiveTimeText: React.FC<{
  mode?: 'elapsed' | 'remaining';
  className?: string;
  offsetMs?: number;
}> = ({ mode = 'elapsed', className, offsetMs = 0 }) => {
  const ref = useRef<HTMLSpanElement | null>(null);
  const lastRef = useRef('');
  useLivePlaybackClock({
    active: true,
    maxFps: 4,
    syncOffsetMs: offsetMs,
    onFrame: (ms, anchor) => {
      const el = ref.current;
      if (!el) return;
      const text =
        mode === 'remaining'
          ? `-${formatDuration(Math.max(0, anchor.durationMs - ms))}`
          : formatDuration(ms);
      if (text !== lastRef.current) {
        lastRef.current = text;
        el.textContent = text;
      }
    },
  });
  return <span ref={ref} className={className} />;
};
