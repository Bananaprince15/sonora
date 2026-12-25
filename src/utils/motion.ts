import { useEffect, useState } from 'react';
import { useUiStore } from '@/stores/uiStore';

/**
 * Shared 60fps GPU-composited spring physics presets for SONORA.
 * Only animate `transform` and `opacity` to sustain 60fps on mid-range Android devices.
 */
export const SONORA_SPRING = {
  type: 'spring' as const,
  stiffness: 360,
  damping: 32,
  mass: 0.9,
};

export const SONORA_SPRING_SNAPPY = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 30,
  mass: 0.8,
};

export const SONORA_SPRING_SHEET = {
  type: 'spring' as const,
  stiffness: 340,
  damping: 34,
  mass: 0.95,
};

export const PAGE_TRANSITION_VARIANTS = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -8 },
};

export const STAGGER_CONTAINER = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: {
      staggerChildren: 0.04,
      delayChildren: 0.02,
    },
  },
};

export const STAGGER_ITEM = {
  hidden: { opacity: 0, y: 14, scale: 0.97 },
  show: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: SONORA_SPRING,
  },
};

export function prefersReducedMotionSystem(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/**
 * Returns true when rich spring animations are allowed (both user setting enabled
 * AND OS `prefers-reduced-motion` is NOT set to `reduce`).
 */
export function useMotionSafe(): boolean {
  const animationsEnabled = useUiStore((s) => s.animationsEnabled);
  const [osReduced, setOsReduced] = useState<boolean>(prefersReducedMotionSystem);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setOsReduced(e.matches);
    setOsReduced(mql.matches);
    mql.addEventListener?.('change', onChange);
    return () => mql.removeEventListener?.('change', onChange);
  }, []);

  return animationsEnabled && !osReduced;
}
