import React from 'react';

export interface ActiveLevelBarsProps {
  playing: boolean;
  color?: string;
}

export const ActiveLevelBars: React.FC<ActiveLevelBarsProps> = ({
  playing,
  color = '#0A84FF',
}) => (
  <span
    className={`sn-eq-bars-3 ${playing ? 'sn-eq-bars-3--playing' : ''}`.trim()}
    data-active-level-bars="true"
    data-playing={playing ? 'true' : 'false'}
    aria-hidden="true"
    style={{ width: 12, height: 12, color }}
  >
    <span style={{ backgroundColor: color }} />
    <span style={{ backgroundColor: color }} />
    <span style={{ backgroundColor: color }} />
  </span>
);
