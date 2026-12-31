import React, { useEffect, useRef, useState } from 'react';
import { ListPlus, ListStart } from 'lucide-react';
import { androidBridge } from '@/services/androidBridge';

interface SwipeableTrackRowProps {
  onPlayNext: () => void;
  onAddToQueue: () => void;
  onLongPress?: (rect: DOMRect) => void;
  children: React.ReactNode;
  className?: string;
  disabled?: boolean;
}

const SHORT_THRESHOLD = 56;
const DEEP_THRESHOLD = 115;
const MAX_RIGHT_OFFSET = 156;
const LEFT_THRESHOLD = 62;
const MAX_LEFT_OFFSET = 104;
const LONG_PRESS_MS = 420;

export const SwipeableTrackRow: React.FC<SwipeableTrackRowProps> = ({
  onPlayNext,
  onAddToQueue,
  onLongPress,
  children,
  className = '',
  disabled = false,
}) => {
  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const rowRef = useRef<HTMLDivElement | null>(null);
  const offsetRef = useRef(0);
  const longPressTimerRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const startRef = useRef<{
    x: number;
    y: number;
    locked: 'x' | 'y' | null;
    stage: 0 | 1 | 2;
    leftTicked: boolean;
    longPressed: boolean;
  } | null>(null);

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => clearLongPressTimer, []);

  const handleStart = (x: number, y: number) => {
    if (disabled) return;
    clearLongPressTimer();
    suppressClickRef.current = false;
    startRef.current = {
      x,
      y,
      locked: null,
      stage: 0,
      leftTicked: false,
      longPressed: false,
    };
    setDragging(true);

    if (onLongPress) {
      longPressTimerRef.current = window.setTimeout(() => {
        const s = startRef.current;
        if (!s || s.locked !== null) return;
        s.longPressed = true;
        suppressClickRef.current = true;
        androidBridge.triggerHaptic('heavy');
        const rect =
          rowRef.current?.getBoundingClientRect() ??
          new DOMRect(x, y, 0, 0);
        onLongPress(rect);
      }, LONG_PRESS_MS);
    }
  };

  const handleMove = (x: number, y: number) => {
    const s = startRef.current;
    if (!s || disabled || s.longPressed) return;
    const dx = x - s.x;
    const dy = y - s.y;

    if (Math.hypot(dx, dy) > 8) {
      clearLongPressTimer();
    }

    if (!s.locked) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        s.locked = 'y';
        offsetRef.current = 0;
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

    let nextOffset = 0;
    if (dx >= 0) {
      if (dx <= DEEP_THRESHOLD) {
        nextOffset = dx;
      } else {
        // Rubber-band damping beyond the deep threshold
        const extra = dx - DEEP_THRESHOLD;
        nextOffset = Math.min(MAX_RIGHT_OFFSET, DEEP_THRESHOLD + extra * 0.42);
      }

      const nextStage: 0 | 1 | 2 =
        nextOffset > DEEP_THRESHOLD
          ? 2
          : nextOffset >= SHORT_THRESHOLD
            ? 1
            : 0;
      if (nextStage === 1 && s.stage < 1) {
        androidBridge.triggerHaptic('tick');
      } else if (nextStage === 2 && s.stage < 2) {
        androidBridge.triggerHaptic('heavy');
      }
      s.stage = nextStage;
    } else {
      nextOffset = Math.max(-MAX_LEFT_OFFSET, dx);
      if (!s.leftTicked && Math.abs(nextOffset) >= LEFT_THRESHOLD) {
        s.leftTicked = true;
        androidBridge.triggerHaptic('tick');
      }
      s.stage = 0;
    }

    offsetRef.current = nextOffset;
    setOffsetX(nextOffset);
  };

  const handleEnd = () => {
    clearLongPressTimer();
    const s = startRef.current;
    const finalOffset = offsetRef.current;
    startRef.current = null;
    offsetRef.current = 0;
    setDragging(false);

    if (!s || s.longPressed || s.locked !== 'x') {
      setOffsetX(0);
      return;
    }

    if (finalOffset > DEEP_THRESHOLD) {
      suppressClickRef.current = true;
      androidBridge.triggerHaptic('confirm');
      onAddToQueue();
    } else if (finalOffset >= SHORT_THRESHOLD) {
      suppressClickRef.current = true;
      androidBridge.triggerHaptic('confirm');
      onPlayNext();
    } else if (finalOffset <= -LEFT_THRESHOLD) {
      suppressClickRef.current = true;
      androidBridge.triggerHaptic('confirm');
      onAddToQueue();
    }
    setOffsetX(0);
  };

  const isDeepRight = offsetX > DEEP_THRESHOLD;
  const swipeStageAttr =
    isDeepRight ? 'queue' : offsetX >= SHORT_THRESHOLD ? 'next' : 'idle';

  return (
    <div
      ref={rowRef}
      className={`sn-swipe-row ${className}`.trim()}
      data-swipe-row="true"
      data-swipe-stage={swipeStageAttr}
      onClickCapture={(e) => {
        if (suppressClickRef.current) {
          suppressClickRef.current = false;
          e.preventDefault();
          e.stopPropagation();
        }
      }}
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
          className={`sn-swipe-row__bg ${isDeepRight ? 'sn-swipe-row__bg--deep-queue' : 'sn-swipe-row__bg--next'}`}
          aria-hidden="true"
          style={{
            opacity: Math.min(1, offsetX / SHORT_THRESHOLD),
            backgroundColor: isDeepRight ? '#30d158' : '#0a84ff',
          }}
        >
          {isDeepRight ? <ListPlus size={16} /> : <ListStart size={16} />}
          <span>{isDeepRight ? 'Add to Queue' : 'Play Next'}</span>
        </div>
      )}
      {offsetX < -4 && (
        <div
          className="sn-swipe-row__bg sn-swipe-row__bg--queue"
          aria-hidden="true"
          style={{ opacity: Math.min(1, Math.abs(offsetX) / LEFT_THRESHOLD) }}
        >
          <span>Add to Queue</span>
          <ListPlus size={16} />
        </div>
      )}
      <div
        className="sn-swipe-row__fg"
        style={{
          transform: offsetX !== 0 ? `translate3d(${offsetX}px, 0, 0)` : undefined,
          transition: dragging ? 'none' : 'transform 240ms cubic-bezier(0.32, 1.18, 0.4, 1)',
        }}
      >
        {children}
      </div>
    </div>
  );
};
