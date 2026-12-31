import React, { useCallback, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { androidBridge, type SonoraHapticType } from '@/services/androidBridge';

export function triggerHaptic(type: SonoraHapticType = 'tick'): void {
  androidBridge.triggerHaptic(type);
}

export function triggerLightHaptic(): void {
  triggerHaptic('tick');
}

export function usePressState(disabled = false) {
  const [pressed, setPressed] = useState(false);

  const onPointerDown = useCallback(() => {
    if (!disabled) setPressed(true);
  }, [disabled]);

  const release = useCallback(() => {
    setPressed(false);
  }, []);

  return {
    pressed,
    pressProps: {
      onPointerDown,
      onPointerUp: release,
      onPointerLeave: release,
      onPointerCancel: release,
    },
  };
}

export type TactileButtonVariant =
  | 'primary'
  | 'glass'
  | 'ghost'
  | 'success'
  | 'success-soft'
  | 'error-soft'
  | 'testing';

export interface TactileButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: TactileButtonVariant;
  size?: 'sm' | 'md';
  loading?: boolean;
  shake?: boolean;
  leftIcon?: React.ReactNode;
}

export const TactileButton: React.FC<TactileButtonProps> = ({
  variant = 'glass',
  size = 'sm',
  loading = false,
  shake = false,
  leftIcon,
  className = '',
  disabled,
  onClick,
  children,
  type = 'button',
  ...rest
}) => {
  const { pressed, pressProps } = usePressState(Boolean(disabled || loading));

  const classes = [
    'sn-tactile-btn',
    `sn-tactile-btn--${variant}`,
    size === 'sm' ? 'sn-tactile-btn--sm' : '',
    shake ? 'sn-shake' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type={type}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-pressed={pressed ? 'true' : undefined}
      {...pressProps}
      onClick={(e) => {
        if (!disabled && !loading) triggerLightHaptic();
        onClick?.(e);
      }}
      {...rest}
    >
      {loading ? <Loader2 size={14} className="sn-spin" aria-hidden="true" /> : leftIcon}
      {children}
    </button>
  );
};

export interface TactileSettingRowProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  children: React.ReactNode;
}

export const TactileSettingRow: React.FC<TactileSettingRowProps> = ({
  className = '',
  onClick,
  disabled,
  children,
  type = 'button',
  ...rest
}) => {
  const { pressed, pressProps } = usePressState(Boolean(disabled));

  return (
    <button
      type={type}
      disabled={disabled}
      className={`sn-ios-row sn-ios-row--btn sn-tactile-row ${className}`.trim()}
      data-pressed={pressed ? 'true' : undefined}
      {...pressProps}
      onClick={(e) => {
        if (!disabled) triggerLightHaptic();
        onClick?.(e);
      }}
      {...rest}
    >
      {children}
    </button>
  );
};

export const AnimatedCheckSvg: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg
    className="sn-check-svg"
    width={size}
    height={size}
    viewBox="0 0 16 16"
    fill="none"
    aria-hidden="true"
  >
    <path
      d="M3 8.5L6.5 12L13 4.5"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

export interface SegmentedControlProps<T extends string> {
  ariaLabel: string;
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  tone?: 'accent' | 'neutral';
}

export function SegmentedControl<T extends string>({
  ariaLabel,
  options,
  value,
  onChange,
  tone = 'accent',
}: SegmentedControlProps<T>) {
  const activeIdx = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );
  const count = Math.max(1, options.length);
  const widthPct = `calc((100% - 6px) / ${count})`;

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`sn-seg ${tone === 'neutral' ? 'sn-seg--neutral' : ''}`.trim()}
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
    >
      <span
        className="sn-seg__thumb"
        aria-hidden="true"
        style={{
          width: widthPct,
          transform: `translateX(${activeIdx * 100}%)`,
        }}
      />
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            className={`sn-seg__btn ${active ? 'sn-seg__btn--active' : ''}`.trim()}
            onClick={() => {
              if (!active) {
                triggerLightHaptic();
                onChange(opt.value);
              }
            }}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export const CollapsibleSection: React.FC<{ open: boolean; children: React.ReactNode }> = ({
  open,
  children,
}) => (
  <div className={`sn-collapse ${open ? 'sn-collapse--open' : ''}`.trim()} aria-hidden={!open}>
    <div className="sn-collapse__inner">{children}</div>
  </div>
);
