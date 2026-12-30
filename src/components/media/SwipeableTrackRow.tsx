import React, { useRef, useState } from 'react';
import { ListPlus, ListStart } from 'lucide-react';
import { androidBridge } from '@/services/androidBridge';

interface SwipeableTrackRowProps {
  onPlayNext: () => void;
  onAddToQueue: () => void;
  children: React.ReactNode;
  className?: string;
  disabled?: boolean;
}

const SWIPE_THRESHOLD = 62;
const MAX_OFFSET = 104;

export const SwipeableTrackRow: React.FC<SwipeableTrackRowProps> = ({
  onPlayNext,
  onAddToQueue,
  children,
  className = '',
  disabled = false,
}) => {
  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startRef = useRef<{ x: number; y: number; locked: 'x' | 'y' | null; ticked: boolean } | null>(null);

  const handleStart = (x: number, y: number) => {
    if (disabled) return;
    startRef.current = { x, y, locked: null, ticked: false };
    setDragging(true);
  };

  const handleMove = (x: number, y: number) => {
    const s = startRef.current;
    if (!s || disabled) return;
    const dx = x - s.x;
    const dy = y - s.y;
    if (!s.locked) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        s.locked = 'y';
        setOffsetX(0);
        return;
      }
      if (Math.abs(dx) > 10) {
        s.locked = 'x';
      } else {
        return;
      }
    }
    if (s.locked !== 'x') return;
    const clamped = Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, dx));
    if (!s.ticked && Math.abs(clamped) >= SWIPE_THRESHOLD) {
      s.ticked = true;
      androidBridge.haptic();
    }
    setOffsetX(clamped);
  };

  const handleEnd = () => {
    const s = startRef.current;
    startRef.current = null;
    setDragging(false);
    if (!s || s.locked !== 'x') {
      setOffsetX(0);
      return;
    }
    if (offsetX >= SWIPE_THRESHOLD) {
      onPlayNext();
    } else if (offsetX <= -SWIPE_THRESHOLD) {
      onAddToQueue();
    }
    setOffsetX(0);
  };

  return (
    <div
      className={`sn-swipe-row ${className}`.trim()}
      data-swipe-row="true"
      onTouchStart={(e) => {
        const t = e.touches[0];
        if (t) handleStart(t.clientX, t.clientY);
      }}
      onTouchMove={(e) => {
        const t = e.touches[0];
        if (t) handleMove(t.clientX, t.clientY);
      }}
      onTouchEnd={handleEnd}
      onTouchCancel={handleEnd}
    >
      {offsetX > 4 && (
        <div
          className="sn-swipe-row__bg sn-swipe-row__bg--next"
          aria-hidden="true"
          style={{ opacity: Math.min(1, offsetX / SWIPE_THRESHOLD) }}
        >
          <ListStart size={16} />
          <span>Play Next</span>
        </div>
      )}
      {offsetX < -4 && (
        <div
          className="sn-swipe-row__bg sn-swipe-row__bg--queue"
          aria-hidden="true"
          style={{ opacity: Math.min(1, Math.abs(offsetX) / SWIPE_THRESHOLD) }}
        >
          <span>Add to Queue</span>
          <ListPlus size={16} />
        </div>
      )}
      <div
        className="sn-swipe-row__fg"
        style={{
          transform: offsetX !== 0 ? `translate3d(${offsetX}px, 0, 0)` : undefined,
          transition: dragging ? 'none' : 'transform 220ms cubic-bezier(0.32, 1.18, 0.4, 1)',
        }}
      >
        {children}
      </div>
    </div>
  );
};
