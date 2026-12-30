import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useMotionSafe } from '@/utils/motion';

interface RollingNumberProps {
  value: number | string;
  className?: string;
  'aria-label'?: string;
}

/**
 * Odometer-style rolling numeric readout using GPU-only translateY transitions
 * and tabular numerals so digits never jitter horizontally.
 */
export const RollingNumber: React.FC<RollingNumberProps> = ({
  value,
  className = '',
  'aria-label': ariaLabel,
}) => {
  const motionSafe = useMotionSafe();
  const str = String(value);

  if (!motionSafe) {
    return (
      <span className={`sn-rolling-number sn-tabular ${className}`.trim()} aria-label={ariaLabel ?? str}>
        {str}
      </span>
    );
  }

  return (
    <span
      className={`sn-rolling-number sn-tabular ${className}`.trim()}
      aria-label={ariaLabel ?? str}
      data-rolling-number="true"
    >
      {str.split('').map((ch, idx) => {
        const isDigit = ch >= '0' && ch <= '9';
        if (!isDigit) {
          return (
            <span key={`sep-${idx}`} className="sn-rolling-number__sep" aria-hidden="true">
              {ch}
            </span>
          );
        }
        return (
          <span key={`slot-${str.length - idx}`} className="sn-rolling-number__slot" aria-hidden="true">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={ch}
                className="sn-rolling-number__digit"
                initial={{ y: '65%', opacity: 0 }}
                animate={{ y: '0%', opacity: 1 }}
                exit={{ y: '-65%', opacity: 0 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              >
                {ch}
              </motion.span>
            </AnimatePresence>
          </span>
        );
      })}
    </span>
  );
};
