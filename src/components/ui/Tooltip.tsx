import React, { useState } from 'react';

export interface TooltipProps {
  content: string;
  placement?: 'top' | 'bottom';
  children: React.ReactElement;
}

export const Tooltip: React.FC<TooltipProps> = ({
  content,
  placement = 'top',
  children,
}) => {
  const [visible, setVisible] = useState(false);

  return (
    <span
      className="sn-tooltip-anchor"
      onMouseEnter={() => setVisible(true)}
      onMouseLeave={() => setVisible(false)}
      onFocus={() => setVisible(true)}
      onBlur={() => setVisible(false)}
    >
      {children}
      {visible && (
        <span
          className={`sn-tooltip ${placement === 'bottom' ? 'sn-tooltip--bottom' : ''}`.trim()}
          role="tooltip"
        >
          {content}
        </span>
      )}
    </span>
  );
};
