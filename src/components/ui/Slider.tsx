import React from 'react';

export interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  formatValue?: (value: number) => string;
  onChange: (value: number) => void;
  id?: string;
}

export const Slider: React.FC<SliderProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  formatValue,
  onChange,
  id,
}) => {
  const generatedId = React.useId();
  const sliderId = id ?? generatedId;
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
  const isBipolar = min < 0 && max > 0;
  const zeroPct = isBipolar ? ((0 - min) / (max - min)) * 100 : 0;
  const startPct = isBipolar ? Math.min(zeroPct, pct) : 0;
  const endPct = isBipolar ? Math.max(zeroPct, pct) : pct;

  return (
    <div className="sn-slider-wrap">
      <div className="sn-slider__header">
        <label htmlFor={sliderId} className="sn-slider__label">
          {label}
        </label>
        <span className="sn-slider__value">
          {formatValue ? formatValue(value) : String(value)}
        </span>
      </div>
      <input
        id={sliderId}
        type="range"
        className="sn-slider sn-slider--always-thumb"
        min={min}
        max={max}
        step={step}
        value={value}
        style={
          {
            '--slider-pct': `${pct}%`,
            '--slider-start': `${startPct}%`,
            '--slider-end': `${endPct}%`,
          } as React.CSSProperties
        }
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
};
