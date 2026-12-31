import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { ComputedLyricLine } from '@/services/lyricsService';

export interface IlluminatedLyricLineHandle {
  updateProgress: (livePositionMs: number) => void;
}

export interface IlluminatedLyricLineProps {
  line: ComputedLyricLine;
  active: boolean;
  compact?: boolean;
  accentGlowRgba?: string;
  initialPositionMs?: number;
  motionSafe?: boolean;
}

function clamp01(v: number): number {
  if (v <= 0) return 0;
  if (v >= 1) return 1;
  return v;
}

/**
 * Apple Music-style left-to-right word light-up fill with micro-lift and luminous bloom.
 * Driven imperatively via ref in the 60fps `requestAnimationFrame` clock loop (zero React re-renders).
 * Note: inline `linear-gradient` stays strictly inside TSX so `src/styles/*.css` remains 100% gradient-free.
 */
export const IlluminatedLyricLine = forwardRef<
  IlluminatedLyricLineHandle,
  IlluminatedLyricLineProps
>(
  (
    {
      line,
      active,
      compact = false,
      accentGlowRgba = 'rgba(255, 255, 255, 0.34)',
      initialPositionMs = 0,
      motionSafe = true,
    },
    ref
  ) => {
    const wordRefs = useRef<(HTMLSpanElement | null)[]>([]);
    const prevPRef = useRef<number[]>([]);

    useEffect(() => {
      if (active) return;
      prevPRef.current = [];
      for (let i = 0; i < wordRefs.current.length; i++) {
        const el = wordRefs.current[i];
        if (!el) continue;
        el.style.removeProperty('--word-p');
        el.style.transform = '';
        el.style.textShadow = '';
      }
    }, [active]);

    const applyWordStyles = (liveMs: number) => {
      for (let i = 0; i < line.words.length; i++) {
        const el = wordRefs.current[i];
        const w = line.words[i];
        if (!el || !w) continue;
        if (!active) {
          el.style.removeProperty('--word-p');
          el.style.transform = '';
          el.style.textShadow = '';
          continue;
        }
        const dur = Math.max(40, w.endMs - w.startMs);
        const p = clamp01((liveMs - w.startMs) / dur);
        const pq = Math.round(p * 1000);
        if (prevPRef.current[i] === pq) continue;
        prevPRef.current[i] = pq;
        el.style.setProperty('--word-p', p.toFixed(4));

        if (!motionSafe) {
          el.style.transform = '';
          el.style.textShadow = p > 0.2 ? '0 0 12px rgba(255, 255, 255, 0.26)' : 'none';
          continue;
        }

        if (p > 0 && p < 1) {
          const arc = Math.sin(p * Math.PI);
          const liftY = -2 * arc;
          const sc = 1 + 0.02 * arc;
          el.style.transform = `translate3d(0, ${liftY.toFixed(2)}px, 0) scale(${sc.toFixed(4)})`;
          el.style.textShadow = `0 0 ${Math.round(14 + 6 * arc)}px rgba(255, 255, 255, ${(0.24 + 0.1 * arc).toFixed(2)}), 0 0 20px ${accentGlowRgba}`;
        } else if (p >= 1) {
          el.style.transform = 'translate3d(0, 0, 0) scale(1)';
          el.style.textShadow = compact
            ? '0 0 12px rgba(255, 255, 255, 0.24)'
            : '0 0 20px rgba(255, 255, 255, 0.34)';
        } else {
          el.style.transform = 'translate3d(0, 0, 0) scale(1)';
          el.style.textShadow = 'none';
        }
      }
    };

    useImperativeHandle(ref, () => ({
      updateProgress: applyWordStyles,
    }));

    return (
      <span className={compact ? 'sn-lyric-line__words-compact' : 'sn-lyric-line__text'}>
        <span className="sr-only">{line.text || '♪'}</span>
        <span
          className={compact ? 'sn-lyric-words sn-lyric-words--compact' : 'sn-lyric-words'}
          aria-hidden="true"
        >
          {line.words.map((word, idx) => {
            const pInit = active
              ? clamp01((initialPositionMs - word.startMs) / Math.max(40, word.endMs - word.startMs))
              : 0;
            const initialStyle: React.CSSProperties = active
              ? ({
                  '--word-p': pInit.toFixed(4),
                  backgroundImage:
                    'linear-gradient(90deg, #FFFFFF 0%, #FFFFFF calc(var(--word-p, 0) * 100%), rgba(255, 255, 255, 0.36) calc(var(--word-p, 0) * 100% + 16%), rgba(255, 255, 255, 0.36) 100%)',
                  WebkitBackgroundClip: 'text',
                  backgroundClip: 'text',
                  color: 'transparent',
                } as React.CSSProperties)
              : {
                  color: 'inherit',
                };
            return (
              <React.Fragment key={`${word.startMs}-${idx}`}>
                <span
                  ref={(el) => {
                    wordRefs.current[idx] = el;
                  }}
                  data-lyric-word="true"
                  className="sn-lyric-word"
                  style={initialStyle}
                >
                  {word.text}
                </span>
                {idx < line.words.length - 1 ? ' ' : ''}
              </React.Fragment>
            );
          })}
        </span>
      </span>
    );
  }
);

IlluminatedLyricLine.displayName = 'IlluminatedLyricLine';
