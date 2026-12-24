import React from 'react';

export interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  action,
}) => {
  return (
    <div className="sn-empty">
      <div className="sn-empty__icon">{icon}</div>
      <h3 className="sn-empty__title">{title}</h3>
      <p className="sn-empty__desc">{description}</p>
      {action && <div style={{ marginTop: 8 }}>{action}</div>}
    </div>
  );
};
