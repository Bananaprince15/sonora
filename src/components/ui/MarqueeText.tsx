import React, { useEffect, useRef, useState } from 'react';
import { useMotionSafe } from '@/utils/motion';

export interface MarqueeTextProps {
  text: string;
  className?: string;
  style?: React.CSSProperties;
  speedPxPerSec?: number;
  pauseSec?: number;
  as?: 'span' | 'h1' | 'h2' | 'p' | 'div';
}

const FEATHER_MASK =
  'linear-gradient(90deg, transparent 0%, #000000 10px, #000000 calc(100% - 10px), transparent 100%)';

/**
 * Feathered overflow marquee text:
 * - Only activates when text genuinely overflows its container.
 * - Pauses 2.2s, smoothly glides left, pauses, and loops cleanly with soft edge masks.
 * - Falls back to clean ellipsis when fitting or when reduced motion is enabled.
 */
export const MarqueeText: React.FC<MarqueeTextProps> = ({
  text,
  className = '',
  style,
  speedPxPerSec = 36,
  pauseSec = 2.2,
  as: Tag = 'span',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const measureRef = useRef<HTMLSpanElement | null>(null);
  const motionSafe = useMotionSafe();
  const [overflowPx, setOverflowPx] = useState(0);

  useEffect(() => {
    const measure = () => {
      const container = containerRef.current;
      const inner = measureRef.current;
      if (!container || !inner) return;
      const diff = Math.ceil(inner.scrollWidth - container.clientWidth);
      setOverflowPx(diff > 2 ? diff + 8 : 0);
    };

    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      if (containerRef.current) ro.observe(containerRef.current);
      if (measureRef.current) ro.observe(measureRef.current);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [text]);

  const shouldAnimate = overflowPx > 0 && motionSafe;
  const glideSec = Math.max(1.8, overflowPx / Math.max(16, speedPxPerSec));
  const totalSec = Number((pauseSec + glideSec + 1.4).toFixed(2));

  return (
    <div
      ref={containerRef}
      className={`sn-marquee ${shouldAnimate ? 'sn-marquee--active' : ''} ${className}`.trim()}
      data-marquee-active={shouldAnimate ? 'true' : 'false'}
      style={{
        position: 'relative',
        overflow: 'hidden',
        whiteSpace: 'nowrap',
        minWidth: 0,
        ...(shouldAnimate
          ? {
              maskImage: FEATHER_MASK,
              WebkitMaskImage: FEATHER_MASK,
            }
          : undefined),
        ...style,
      }}
    >
      <Tag
        className="sn-marquee__inner"
        style={
          shouldAnimate
            ? ({
                display: 'inline-block',
                willChange: 'transform',
                '--marquee-shift': `-${overflowPx}px`,
                '--marquee-dur': `${totalSec}s`,
              } as React.CSSProperties)
            : {
                display: 'block',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }
        }
      >
        <span ref={measureRef} style={{ display: 'inline-block', whiteSpace: 'nowrap' }}>
          {text}
        </span>
      </Tag>
    </div>
  );
};
