import React from 'react';

interface SonoraLogoProps {
  size?: number;
  showWordmark?: boolean;
  mutedWordmark?: boolean;
}

/**
 * Boutique SONORA musical-note glyph & lowercase wordmark (`s sonora`).
 */
export const SonoraLogo: React.FC<SonoraLogoProps> = ({
  size = 24,
  showWordmark = true,
  mutedWordmark = false,
}) => {
  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: Math.max(7, Math.round(size * 0.34)),
        userSelect: 'none',
      }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
      >
        {/* Clean vertical musical stem + S-arch + warm note-head dot */}
        <path
          d="M9 5.5V22.5"
          stroke="#FFFFFF"
          strokeWidth="3.1"
          strokeLinecap="round"
        />
        <path
          d="M9 15.5C9 12.1863 11.6863 9.5 15 9.5C18.3137 9.5 21 12.1863 21 15.5V22.5"
          stroke="#FFFFFF"
          strokeWidth="3.1"
          strokeLinecap="round"
        />
        <circle cx="21.5" cy="23.5" r="3.6" fill="var(--accent-primary)" />
      </svg>

      {showWordmark && (
        <span
          style={{
            fontFamily: 'var(--font-display)',
            fontWeight: 700,
            fontSize: Math.round(size * 0.78),
            letterSpacing: '-0.03em',
            color: mutedWordmark ? 'rgba(255, 255, 255, 0.56)' : 'var(--text-primary)',
            lineHeight: 1,
          }}
        >
          sonora
        </span>
      )}
    </div>
  );
};
