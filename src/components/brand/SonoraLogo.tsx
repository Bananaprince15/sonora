import React from 'react';

interface SonoraLogoProps {
  size?: number;
  showWordmark?: boolean;
}

/**
 * Original SONORA acoustic resonance emblem and wordmark.
 */
export const SonoraLogo: React.FC<SonoraLogoProps> = ({
  size = 32,
  showWordmark = true,
}) => {
  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 10,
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
        <rect width="64" height="64" rx="16" fill="#0B0B0E" />
        <rect
          x="1.5"
          y="1.5"
          width="61"
          height="61"
          rx="14.5"
          stroke="#272732"
          strokeWidth="1.5"
        />
        <path
          d="M18 39.5C18 31.4919 24.4919 25 32.5 25C40.5081 25 47 31.4919 47 39.5"
          stroke="var(--accent-primary)"
          strokeWidth="3.2"
          strokeLinecap="round"
          opacity="0.38"
        />
        <path
          d="M23 39.5C23 34.2533 27.2533 30 32.5 30C37.7467 30 42 34.2533 42 39.5"
          stroke="var(--accent-primary)"
          strokeWidth="3.2"
          strokeLinecap="round"
          opacity="0.72"
        />
        <circle cx="32.5" cy="39.5" r="4.5" fill="var(--accent-hover)" />
        <path
          d="M16 45H49"
          stroke="var(--accent-primary)"
          strokeWidth="2.2"
          strokeLinecap="round"
          opacity="0.24"
        />
      </svg>

      {showWordmark && (
        <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.05 }}>
          <span
            style={{
              fontFamily: 'var(--font-display)',
              fontWeight: 800,
              fontSize: Math.round(size * 0.56),
              letterSpacing: '0.08em',
              color: 'var(--text-primary)',
            }}
          >
            SONORA
          </span>
          <span
            style={{
              fontSize: 10,
              fontWeight: 600,
              letterSpacing: '0.14em',
              textTransform: 'uppercase',
              color: 'var(--text-tertiary)',
            }}
          >
            Hi-Fi Audio Studio
          </span>
        </div>
      )}
    </div>
  );
};
