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
        className="sn-slider"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{
          background: `linear-gradient(to right, var(--accent-primary) ${pct}%, var(--bg-surface-active) ${pct}%)`,
        }}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
};
