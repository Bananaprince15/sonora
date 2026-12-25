import React from 'react';

interface SonoraLogoProps {
  size?: number;
  showWordmark?: boolean;
}

/**
 * Clean, flat minimalist SONORA emblem and wordmark (zero gradients, zero glow).
 */
export const SonoraLogo: React.FC<SonoraLogoProps> = ({
  size = 26,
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
        <rect x="4" y="4" width="56" height="56" rx="14" fill="var(--text-primary)" />
        <path
          d="M19 38C19 30.8203 24.8203 25 32 25C39.1797 25 45 30.8203 45 38"
          stroke="var(--text-inverse)"
          strokeWidth="4.2"
          strokeLinecap="round"
        />
        <path
          d="M25 38C25 34.134 28.134 31 32 31C35.866 31 39 34.134 39 38"
          stroke="var(--text-inverse)"
          strokeWidth="4.2"
          strokeLinecap="round"
        />
        <circle cx="32" cy="40.5" r="3.8" fill="var(--text-inverse)" />
      </svg>

      {showWordmark && (
        <span
          style={{
            fontFamily: 'var(--font-display)',
            fontWeight: 700,
            fontSize: Math.round(size * 0.66),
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
