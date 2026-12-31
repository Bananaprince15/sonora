import React, { useEffect, useState } from 'react';
import { useUiStore } from '@/stores/uiStore';
import { isAppForeground, subscribeAppVisibility } from '@/utils/appVisibility';
import { useMotionSafe } from '@/utils/motion';

const SNOW_PARTICLES = [
  { left: '8%', size: 4, dur: '16s', delay: '-2s', opacity: 0.42 },
  { left: '18%', size: 5.5, dur: '21s', delay: '-9s', opacity: 0.34 },
  { left: '29%', size: 3.5, dur: '18s', delay: '-5s', opacity: 0.5 },
  { left: '41%', size: 5, dur: '23s', delay: '-14s', opacity: 0.32 },
  { left: '53%', size: 4, dur: '17s', delay: '-7s', opacity: 0.45 },
  { left: '64%', size: 6, dur: '24s', delay: '-11s', opacity: 0.28 },
  { left: '75%', size: 3.5, dur: '15s', delay: '-3s', opacity: 0.48 },
  { left: '86%', size: 5, dur: '20s', delay: '-16s', opacity: 0.36 },
  { left: '93%', size: 4, dur: '19s', delay: '-8s', opacity: 0.4 },
];

/**
 * GPU-composited soft snow/bokeh drift overlay controlled by Settings -> Appearance -> Christmas look.
 */
export const SnowBokehOverlay: React.FC = () => {
  const christmasSnow = useUiStore((s) => s.christmasSnow);
  const liteMode = useUiStore((s) => s.liteMode);
  const motionSafe = useMotionSafe();
  const [foreground, setForeground] = useState<boolean>(() => isAppForeground());

  useEffect(() => {
    setForeground(isAppForeground());
    return subscribeAppVisibility(setForeground);
  }, []);

  if (!christmasSnow || liteMode || !motionSafe || !foreground) return null;

  return (
    <div className="sn-snow-overlay" aria-hidden="true">
      {SNOW_PARTICLES.map((p, idx) => (
        <span
          key={idx}
          className="sn-snow-mote"
          style={{
            left: p.left,
            width: p.size,
            height: p.size,
            opacity: p.opacity,
            animationDuration: p.dur,
            animationDelay: p.delay,
          }}
        />
      ))}
    </div>
  );
};
