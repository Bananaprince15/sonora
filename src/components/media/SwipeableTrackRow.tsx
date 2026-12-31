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

export const SwipeableTrackRow: React.FC<SwipeableTrackRowProps> = React.memo(({
  onPlayNext,
  onAddToQueue,
  onLongPress,
  children,
  className = '',
  disabled = false,
}) => {
  const [swipeStage, setSwipeStage] = useState<'idle' | 'next' | 'queue' | 'left'>('idle');
  const rowRef = useRef<HTMLDivElement | null>(null);
  const fgRef = useRef<HTMLDivElement | null>(null);
  const rightBgRef = useRef<HTMLDivElement | null>(null);
  const leftBgRef = useRef<HTMLDivElement | null>(null);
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

  const applyVisualOffset = (dx: number, draggingNow: boolean) => {
    const fg = fgRef.current;
    if (fg) {
      fg.style.transition = draggingNow ? 'none' : 'transform 240ms cubic-bezier(0.32, 1.18, 0.4, 1)';
      fg.style.transform = dx !== 0 ? `translate3d(${dx}px, 0, 0)` : '';
    }
    if (rightBgRef.current) {
      rightBgRef.current.style.opacity = dx > 4 ? String(Math.min(1, dx / SHORT_THRESHOLD)) : '0';
      rightBgRef.current.style.backgroundColor = dx > DEEP_THRESHOLD ? '#30d158' : '#0a84ff';
    }
    if (leftBgRef.current) {
      leftBgRef.current.style.opacity = dx < -4 ? String(Math.min(1, Math.abs(dx) / LEFT_THRESHOLD)) : '0';
    }
  };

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
    applyVisualOffset(0, true);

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
      if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
        s.locked = 'y';
        offsetRef.current = 0;
        applyVisualOffset(0, false);
        setSwipeStage((prev) => (prev === 'idle' ? prev : 'idle'));
        return;
      }
      if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.5) {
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
    applyVisualOffset(nextOffset, true);
    const nextVisualStage: 'idle' | 'next' | 'queue' | 'left' =
      nextOffset > DEEP_THRESHOLD
        ? 'queue'
        : nextOffset >= SHORT_THRESHOLD
          ? 'next'
          : nextOffset < -4
            ? 'left'
            : 'idle';
    setSwipeStage((prev) => (prev === nextVisualStage ? prev : nextVisualStage));
  };

  const handleEnd = () => {
    clearLongPressTimer();
    const s = startRef.current;
    const finalOffset = offsetRef.current;
    startRef.current = null;
    offsetRef.current = 0;

    if (!s || s.longPressed || s.locked !== 'x') {
      applyVisualOffset(0, false);
      setSwipeStage((prev) => (prev === 'idle' ? prev : 'idle'));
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
    applyVisualOffset(0, false);
    setSwipeStage((prev) => (prev === 'idle' ? prev : 'idle'));
  };

  const isDeepRight = swipeStage === 'queue';
  const swipeStageAttr = swipeStage === 'left' ? 'idle' : swipeStage;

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
      <div
        ref={rightBgRef}
        className={`sn-swipe-row__bg ${isDeepRight ? 'sn-swipe-row__bg--deep-queue' : 'sn-swipe-row__bg--next'}`}
        aria-hidden="true"
        style={{
          opacity: swipeStage === 'next' || swipeStage === 'queue' ? 1 : 0,
          backgroundColor: isDeepRight ? '#30d158' : '#0a84ff',
          pointerEvents: 'none',
        }}
      >
        {isDeepRight ? <ListPlus size={16} /> : <ListStart size={16} />}
        <span>{isDeepRight ? 'Add to Queue' : 'Play Next'}</span>
      </div>
      <div
        ref={leftBgRef}
        className="sn-swipe-row__bg sn-swipe-row__bg--queue"
        aria-hidden="true"
        style={{
          opacity: swipeStage === 'left' ? 1 : 0,
          pointerEvents: 'none',
        }}
      >
        <span>Add to Queue</span>
        <ListPlus size={16} />
      </div>
      <div
        ref={fgRef}
        className="sn-swipe-row__fg"
        style={{
          transition: 'transform 240ms cubic-bezier(0.32, 1.18, 0.4, 1)',
        }}
      >
        {children}
      </div>
    </div>
  );
});
SwipeableTrackRow.displayName = 'SwipeableTrackRow';
