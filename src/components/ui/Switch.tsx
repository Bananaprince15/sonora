import React from 'react';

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

  return (
    <div className="sn-switch-row">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <label
          htmlFor={switchId}
          style={{ fontSize: 14, fontWeight: 500, color: 'var(--text-primary)', cursor: 'pointer' }}
        >
          {label}
        </label>
        {description && (
          <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{description}</span>
        )}
      </div>
      <button
        id={switchId}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        className="sn-switch"
        onClick={() => onChange(!checked)}
      >
        <span className="sn-switch__thumb" />
      </button>
    </div>
  );
};
