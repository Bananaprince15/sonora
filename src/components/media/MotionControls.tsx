import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Heart, Pause, Play } from 'lucide-react';
import { SONORA_SPRING_SNAPPY, useMotionSafe } from '@/utils/motion';

interface AnimatedPlayIconProps {
  isPlaying: boolean;
  size?: number;
}

/**
 * GPU-composited Play <-> Pause morphing icon using spring scale & rotation.
 */
export const AnimatedPlayIcon: React.FC<AnimatedPlayIconProps> = ({ isPlaying, size = 20 }) => {
  const motionSafe = useMotionSafe();

  if (!motionSafe) {
    return isPlaying ? (
      <Pause size={size} fill="currentColor" strokeWidth={0} />
    ) : (
      <Play size={size} fill="currentColor" strokeWidth={0} style={{ marginLeft: Math.max(2, Math.round(size * 0.1)) }} />
    );
  }

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span
        key={isPlaying ? 'pause' : 'play'}
        initial={{ scale: 0.6, opacity: 0, rotate: -18 }}
        animate={{ scale: 1, opacity: 1, rotate: 0 }}
        exit={{ scale: 0.6, opacity: 0, rotate: 18 }}
        transition={SONORA_SPRING_SNAPPY}
        style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
      >
        {isPlaying ? (
          <Pause size={size} fill="currentColor" strokeWidth={0} />
        ) : (
          <Play
            size={size}
            fill="currentColor"
            strokeWidth={0}
            style={{ marginLeft: Math.max(2, Math.round(size * 0.1)) }}
          />
        )}
      </motion.span>
    </AnimatePresence>
  );
};

interface AnimatedLikeButtonProps {
  liked: boolean;
  disabled?: boolean;
  size?: number;
  ariaLabel: string;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  className?: string;
  style?: React.CSSProperties;
  accentColor?: string;
}

const SPARK_ANGLES = [0, 60, 120, 180, 240, 300];

/**
 * Tactile spring Like button with scale pop (0.82 -> 1.26 -> 1.0)
 * and 6 crisp radiating SVG micro-spark lines (zero circular rings).
 */
export const AnimatedLikeButton: React.FC<AnimatedLikeButtonProps> = ({
  liked,
  disabled = false,
  size = 20,
  ariaLabel,
  onClick,
  className = 'sn-transport-icon',
  style,
  accentColor = '#0A84FF',
}) => {
  const motionSafe = useMotionSafe();
  const [burstSeq, setBurstSeq] = useState(0);
  const prevLikedRef = useRef(liked);

  useEffect(() => {
    if (liked && !prevLikedRef.current && motionSafe) {
      setBurstSeq((n) => n + 1);
    }
    prevLikedRef.current = liked;
  }, [liked, motionSafe]);

  return (
    <motion.button
      type="button"
      className={className}
      aria-label={ariaLabel}
      aria-pressed={liked}
      disabled={disabled}
      whileTap={motionSafe && !disabled ? { scale: 0.82 } : undefined}
      onClick={(e) => {
        if (!liked && motionSafe) {
          setBurstSeq((n) => n + 1);
        }
        onClick(e);
      }}
      style={{
        position: 'relative',
        overflow: 'visible',
        color: liked ? '#FFFFFF' : undefined,
        ...style,
      }}
    >
      <AnimatePresence>
        {burstSeq > 0 && motionSafe && (
          <motion.svg
            key={burstSeq}
            data-like-sparks="true"
            width={44}
            height={44}
            viewBox="-22 -22 44 44"
            aria-hidden="true"
            initial={{ opacity: 1 }}
            animate={{ opacity: 0 }}
            transition={{ duration: 0.42, ease: 'easeOut' }}
            style={{
              position: 'absolute',
              left: '50%',
              top: '50%',
              marginLeft: -22,
              marginTop: -22,
              pointerEvents: 'none',
            }}
          >
            {SPARK_ANGLES.map((deg) => {
              const rad = (deg * Math.PI) / 180;
              const dx = Math.cos(rad);
              const dy = Math.sin(rad);
              return (
                <motion.line
                  key={deg}
                  x1={dx * 7}
                  y1={dy * 7}
                  x2={dx * 10}
                  y2={dy * 10}
                  stroke={deg % 120 === 0 ? accentColor : '#FFFFFF'}
                  strokeWidth={2}
                  strokeLinecap="round"
                  initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
                  animate={{ x: dx * 14, y: dy * 14, opacity: 0, scale: 0.4 }}
                  transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
                />
              );
            })}
          </motion.svg>
        )}
      </AnimatePresence>
      <motion.span
        animate={
          motionSafe
            ? liked
              ? { scale: [0.82, 1.26, 1] }
              : { scale: 1 }
            : undefined
        }
        transition={SONORA_SPRING_SNAPPY}
        style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
      >
        <Heart
          size={size}
          fill={liked ? '#FFFFFF' : 'none'}
          stroke={liked ? '#FFFFFF' : 'currentColor'}
          strokeWidth={2}
        />
      </motion.span>
    </motion.button>
  );
};
