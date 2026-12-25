import React from 'react';
import { motion } from 'framer-motion';
import { Disc3 } from 'lucide-react';
import { resolveArtworkSrc } from '@/utils/artwork';
import { SONORA_SPRING, useMotionSafe } from '@/utils/motion';

interface HiFiDeckProps {
  title: string;
  artist: string;
  album: string;
  artworkSrc?: string | null;
  codecLabel?: string;
  isPlaying: boolean;
  progressPct: number;
}

/**
 * Precision Animated Vinyl Turntable with concentric matte grooves,
 * album-artwork center label, and pivoting tonearm synced to playback state.
 */
export const VinylTurntable: React.FC<HiFiDeckProps> = ({
  title,
  artworkSrc,
  isPlaying,
}) => {
  const motionSafe = useMotionSafe();
  const artUrl = resolveArtworkSrc(artworkSrc, 'card');

  return (
    <div className="sn-turntable" aria-label={`Vinyl turntable playing ${title}`}>
      <div className="sn-turntable__plinth">
        <div
          className={`sn-turntable__record ${isPlaying && motionSafe ? 'sn-vinyl-disc--spinning' : ''}`.trim()}
        >
          <div className="sn-turntable__label">
            {artUrl ? (
              <img src={artUrl} alt={title} decoding="async" />
            ) : (
              <Disc3 size={28} />
            )}
            <span className="sn-turntable__spindle" aria-hidden="true" />
          </div>
        </div>

        {/* Pivoting Tonearm */}
        <motion.div
          className="sn-turntable__arm-pivot"
          animate={motionSafe ? { rotate: isPlaying ? 17 : 3 } : { rotate: isPlaying ? 17 : 3 }}
          transition={SONORA_SPRING}
          aria-hidden="true"
        >
          <div className="sn-turntable__arm-rod" />
          <div className="sn-turntable__arm-head" />
        </motion.div>

        <div className="sn-turntable__led" data-playing={isPlaying ? 'true' : 'false'} aria-hidden="true" />
      </div>
    </div>
  );
};

/**
 * Tactile Retro Hi-Fi Chrome Cassette Deck with dual rotating reels,
 * tape progress indicator, and album metadata label.
 */
export const RetroCassetteDeck: React.FC<HiFiDeckProps> = ({
  title,
  artist,
  codecLabel = 'HI-FI · 320K',
  isPlaying,
  progressPct,
}) => {
  const motionSafe = useMotionSafe();
  const clamped = Math.max(0, Math.min(100, progressPct));

  return (
    <div className="sn-cassette" aria-label={`Retro cassette deck playing ${title}`}>
      <div className="sn-cassette__shell">
        <div className="sn-cassette__screws" aria-hidden="true">
          <span />
          <span />
        </div>

        {/* Top Label Strip */}
        <div className="sn-cassette__label">
          <div className="sn-cassette__label-top">
            <span className="sn-cassette__side">SIDE A</span>
            <span className="sn-cassette__spec">{codecLabel}</span>
          </div>
          <div className="sn-cassette__title">{title}</div>
          <div className="sn-cassette__artist">{artist}</div>
        </div>

        {/* Mechanical Tape Window with Dual Rotating Reels */}
        <div className="sn-cassette__window">
          <div className={`sn-cassette__reel ${isPlaying && motionSafe ? 'sn-cassette__reel--spin' : ''}`.trim()}>
            <span className="sn-cassette__hub" />
          </div>

          <div className="sn-cassette__tape-bridge">
            <div className="sn-cassette__tape-meter">
              <div className="sn-cassette__tape-fill" style={{ width: `${clamped}%` }} />
            </div>
            <span className="sn-cassette__tape-text">SONORA TYPE II</span>
          </div>

          <div className={`sn-cassette__reel ${isPlaying && motionSafe ? 'sn-cassette__reel--spin' : ''}`.trim()}>
            <span className="sn-cassette__hub" />
          </div>
        </div>

        {/* Bottom Trap Door */}
        <div className="sn-cassette__footer" aria-hidden="true">
          <span className="sn-cassette__pin" />
          <span className="sn-cassette__brand">SONORA HI-FI STUDIO</span>
          <span className="sn-cassette__pin" />
        </div>
      </div>
    </div>
  );
};
