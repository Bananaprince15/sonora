import React from 'react';

export interface SkeletonProps {
  width?: number | string;
  height?: number | string;
  radius?: number | string;
}

export const Skeleton: React.FC<SkeletonProps> = ({
  width = '100%',
  height = 16,
  radius,
}) => {
  return (
    <div
      className="sn-skeleton"
      aria-hidden="true"
      style={{
        width,
        height,
        borderRadius: radius,
      }}
    />
  );
};
