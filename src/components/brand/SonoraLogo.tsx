import React from 'react';

interface SonoraLogoProps {
  size?: number;
  showWordmark?: boolean;
}

/**
 * Original SONORA emblem and restrained wordmark.
 */
export const SonoraLogo: React.FC<SonoraLogoProps> = ({
  size = 28,
  showWordmark = true,
}) => {
  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 9,
        userSelect: 'none',
      }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
      >
        <circle cx="32" cy="32" r="30" fill="var(--accent-primary)" />
        <path
          d="M19 37C19 29.8203 24.8203 24 32 24C39.1797 24 45 29.8203 45 37"
          stroke="#000000"
          strokeWidth="4.2"
          strokeLinecap="round"
        />
        <path
          d="M24.5 37C24.5 32.8579 27.8579 29.5 32 29.5C36.1421 29.5 39.5 32.8579 39.5 37"
          stroke="#000000"
          strokeWidth="4.2"
          strokeLinecap="round"
        />
        <circle cx="32" cy="39.5" r="4" fill="#000000" />
      </svg>

      {showWordmark && (
        <span
          style={{
            fontFamily: 'var(--font-display)',
            fontWeight: 800,
            fontSize: Math.round(size * 0.62),
            letterSpacing: '-0.02em',
            color: 'var(--text-primary)',
            lineHeight: 1,
          }}
        >
          SONORA
        </span>
      )}
    </div>
  );
};
