import React from 'react';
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
}

/**
 * Tactile spring Like button with a subtle GPU-composited coral-violet ring burst when liked.
 */
export const AnimatedLikeButton: React.FC<AnimatedLikeButtonProps> = ({
  liked,
  disabled = false,
  size = 20,
  ariaLabel,
  onClick,
  className = 'sn-transport-icon',
  style,
}) => {
  const motionSafe = useMotionSafe();

  return (
    <motion.button
      type="button"
      className={className}
      aria-label={ariaLabel}
      aria-pressed={liked}
      disabled={disabled}
      whileTap={motionSafe && !disabled ? { scale: 0.84 } : undefined}
      onClick={onClick}
      style={{
        position: 'relative',
        color: liked ? 'var(--accent-coral)' : undefined,
        ...style,
      }}
    >
      <motion.span
        animate={
          motionSafe
            ? liked
              ? { scale: [1, 1.32, 1] }
              : { scale: 1 }
            : undefined
        }
        transition={SONORA_SPRING_SNAPPY}
        style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
      >
        <Heart size={size} fill={liked ? 'var(--accent-coral)' : 'none'} />
      </motion.span>
    </motion.button>
  );
};
