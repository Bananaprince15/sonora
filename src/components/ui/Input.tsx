import React from 'react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string | null;
  leadingIcon?: React.ReactNode;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, leadingIcon, id, className = '', ...rest }, ref) => {
    const generatedId = React.useId();
    const inputId = id ?? generatedId;

    return (
      <div className="sn-field">
        {label && (
          <label htmlFor={inputId} className="sn-field__label">
            {label}
          </label>
        )}
        <div className={`sn-input-wrap ${error ? 'sn-input-wrap--error' : ''}`.trim()}>
          {leadingIcon && <span className="sn-input__icon">{leadingIcon}</span>}
          <input
            ref={ref}
            id={inputId}
            className={`sn-input ${className}`.trim()}
            aria-invalid={Boolean(error) || undefined}
            {...rest}
          />
        </div>
        {error && (
          <span className="sn-field__error" role="alert">
            {error}
          </span>
        )}
      </div>
    );
  }
);

Input.displayName = 'Input';
