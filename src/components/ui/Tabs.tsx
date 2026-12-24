import React from 'react';
import { motion } from 'framer-motion';

export interface TabOption<T extends string> {
  id: T;
  label: string;
  icon?: React.ReactNode;
}

export interface TabsProps<T extends string> {
  options: TabOption<T>[];
  value: T;
  onChange: (value: T) => void;
  layoutId?: string;
  ariaLabel?: string;
}

export function Tabs<T extends string>({
  options,
  value,
  onChange,
  layoutId = 'sonora-tab-pill',
  ariaLabel = 'View sections',
}: TabsProps<T>): React.ReactElement {
  return (
    <div className="sn-tabs" role="tablist" aria-label={ariaLabel}>
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={active}
            className={`sn-tab ${active ? 'sn-tab--active' : ''}`.trim()}
            onClick={() => onChange(opt.id)}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                className="sn-tab__pill"
                transition={{ type: 'spring', stiffness: 460, damping: 36 }}
              />
            )}
            <span className="sn-tab__label">
              {opt.icon}
              {opt.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
