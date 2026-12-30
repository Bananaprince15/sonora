import React, { useCallback, useEffect, useRef } from 'react';
import { useMotionSafe } from '@/utils/motion';

interface DepthCarouselProps {
  children: React.ReactNode;
  className?: string;
  ariaLabel?: string;
}

/**
 * Horizontal snap carousel that gently scales visible cards (0.96 -> 1.0)
 * and softens peripheral opacity (0.84 -> 1.0) based on scroll proximity.
 * Uses direct GPU transform/opacity updates inside rAF with zero layout thrash.
 */
export const DepthCarousel: React.FC<DepthCarouselProps> = ({
  children,
  className = '',
  ariaLabel,
}) => {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const motionSafe = useMotionSafe();

  const updateCards = useCallback(() => {
    const el = scrollerRef.current;
    if (!el || !motionSafe) return;
    const width = el.clientWidth;
    if (width <= 0) return;
    const rect = el.getBoundingClientRect();
    const center = rect.left + width * 0.42;
    const items = el.children;
    for (let i = 0; i < items.length; i++) {
      const child = items[i] as HTMLElement | undefined;
      if (!child) continue;
      const cr = child.getBoundingClientRect();
      const childCenter = cr.left + cr.width * 0.5;
      const distRatio = Math.min(1, Math.abs(childCenter - center) / Math.max(180, width * 0.72));
      const scale = 1 - distRatio * 0.04;
      const opacity = 1 - distRatio * 0.16;
      child.style.transform = `scale(${scale.toFixed(3)})`;
      child.style.opacity = opacity.toFixed(3);
    }
  }, [motionSafe]);

  const scheduleUpdate = useCallback(() => {
    if (!motionSafe || rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      updateCards();
    });
  }, [motionSafe, updateCards]);

  useEffect(() => {
    if (!motionSafe) {
      const el = scrollerRef.current;
      if (el) {
        for (let i = 0; i < el.children.length; i++) {
          const child = el.children[i] as HTMLElement | undefined;
          if (child) {
            child.style.transform = '';
            child.style.opacity = '';
          }
        }
      }
      return;
    }
    updateCards();
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [motionSafe, updateCards, children]);

  return (
    <div
      ref={scrollerRef}
      className={`sn-depth-carousel ${className}`.trim()}
      data-depth-carousel="true"
      aria-label={ariaLabel}
      onScroll={scheduleUpdate}
    >
      {children}
    </div>
  );
};
