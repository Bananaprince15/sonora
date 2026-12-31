import React from 'react';
import { androidBridge } from '@/services/androidBridge';

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
  id?: string;
}

export const Switch: React.FC<SwitchProps> = ({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  id,
}) => {
  const generatedId = React.useId();
  const switchId = id ?? generatedId;
  const [pressed, setPressed] = React.useState(false);

  const handleToggle = () => {
    if (disabled) return;
    try {
      androidBridge.triggerHaptic('tick');
    } catch {
      // ignore haptic failure
    }
    onChange(!checked);
  };

  return (
    <div className="sn-switch-row">
      {(label || description) && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {label && (
            <label
              htmlFor={switchId}
              style={{ fontSize: 14, fontWeight: 500, color: 'var(--text-primary)', cursor: 'pointer' }}
            >
              {label}
            </label>
          )}
          {description && (
            <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{description}</span>
          )}
        </div>
      )}
      <button
        id={switchId}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        data-pressed={pressed ? 'true' : undefined}
        className="sn-switch"
        onPointerDown={() => {
          if (!disabled) setPressed(true);
        }}
        onPointerUp={() => setPressed(false)}
        onPointerLeave={() => setPressed(false)}
        onPointerCancel={() => setPressed(false)}
        onClick={handleToggle}
      >
        <span className="sn-switch__thumb" />
      </button>
    </div>
  );
};
