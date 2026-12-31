import { usePlaybackPositionMs } from '@/hooks/usePlaybackPosition';
import { useShallow } from 'zustand/react/shallow';
import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Heart,
  MicVocal,
  Minimize2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { SonoraLogo } from '@/components/brand/SonoraLogo';
import { LyricsView } from '@/components/media/LyricsView';
import { Artwork } from '@/components/media/MediaPrimitives';
import { Button } from '@/components/ui';
import { useLayoutStore } from '@/stores/layoutStore';
import { usePlayerStore } from '@/stores/playerStore';
import {
  DEFAULT_SONORA_PALETTE,
  extractArtworkPalette,
  type AmbientPalette,
} from '@/utils/colorExtract';
import { formatDuration } from '@/utils/format';
import { SONORA_SPRING, useMotionSafe } from '@/utils/motion';

export const FullscreenPlayerLayout: React.FC = () => {
  const setPlayerViewMode = useLayoutStore((s) => s.setPlayerViewMode);
  const { currentTrack, status, durationMs, shuffle, repeatMode, togglePlayPause, nextTrack, previousTrack, seek, toggleShuffle, cycleRepeat, toggleCurrentTrackLike } = usePlayerStore(
    useShallow((s) => ({ currentTrack: s.currentTrack, status: s.status, durationMs: s.durationMs, shuffle: s.shuffle, repeatMode: s.repeatMode, togglePlayPause: s.togglePlayPause, nextTrack: s.nextTrack, previousTrack: s.previousTrack, seek: s.seek, toggleShuffle: s.toggleShuffle, cycleRepeat: s.cycleRepeat, toggleCurrentTrackLike: s.toggleCurrentTrackLike }))
  );

  const [showLyricsPane, setShowLyricsPane] = useState(false);
  const [palette, setPalette] = useState<AmbientPalette>(DEFAULT_SONORA_PALETTE);
  const motionSafe = useMotionSafe();

  useEffect(() => {
    if (!currentTrack) {
      setPalette(DEFAULT_SONORA_PALETTE);
      return;
    }
    let active = true;
    void extractArtworkPalette(
      currentTrack.artworkPath,
      `${currentTrack.albumTitle}-${currentTrack.artistName}`
    ).then((p) => {
      if (active) setPalette(p);
    });
    return () => {
      active = false;
    };
  }, [currentTrack]);

  const isPlaying = status === 'playing';
  const positionMs = usePlaybackPositionMs();
  const pct = durationMs > 0 ? Math.min(100, (positionMs / durationMs) * 100) : 0;

  return (
    <div
      className="sn-fullscreen-player"
      role="region"
      aria-label="SONORA Full-screen Player"
      style={{ '--ambient-glow': palette.glowRgba } as React.CSSProperties}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <SonoraLogo size={28} />
        <div style={{ display: 'flex', gap: 10 }}>
          <Button
            variant={showLyricsPane ? 'primary' : 'secondary'}
            size="sm"
            leftIcon={<MicVocal size={15} />}
            onClick={() => setShowLyricsPane((v) => !v)}
          >
            Lyrics
          </Button>
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<Minimize2 size={15} />}
            onClick={() => setPlayerViewMode('normal')}
          >
            Exit Full-Screen
          </Button>
        </div>
      </div>

      <div className="sn-fullscreen-player__stage">
        <motion.div
          className="sn-fullscreen-artwork"
          animate={motionSafe ? { scale: isPlaying ? 1 : 0.94 } : undefined}
          transition={SONORA_SPRING}
        >
          <Artwork
            src={currentTrack?.artworkPath}
            alt={currentTrack?.albumTitle ?? 'Album artwork'}
            style={{ borderRadius: 'var(--radius-lg)' }}
          />
        </motion.div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
          <h1 style={{ fontSize: 'clamp(30px, 3.8vw, 48px)', fontWeight: 800, lineHeight: 1.1 }}>
            {currentTrack?.title ?? 'Nothing Playing'}
          </h1>
          <p style={{ fontSize: 19, color: 'var(--text-secondary)' }}>
            {currentTrack
              ? `${currentTrack.artistName} · ${currentTrack.albumTitle}`
              : 'Choose a track from your library.'}
          </p>

          {showLyricsPane && (
            <div style={{ maxHeight: 280, overflowY: 'auto', paddingRight: 6 }}>
              <LyricsView compact />
            </div>
          )}
        </div>
      </div>

      <div style={{ maxWidth: 800, width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="sn-progress-row" style={{ maxWidth: '100%' }}>
          <span className="sn-time-label" style={{ textAlign: 'right' }}>
            {formatDuration(positionMs)}
          </span>
          <input
            type="range"
            aria-label="Full-screen playback seek"
            className="sn-slider sn-slider--always-thumb"
            min={0}
            max={Math.max(1, durationMs)}
            value={Math.min(positionMs, Math.max(1, durationMs))}
            disabled={!currentTrack}
            style={{ '--slider-pct': `${pct}%` } as React.CSSProperties}
            onChange={(e) => seek(Number(e.target.value))}
          />
          <span className="sn-time-label">{formatDuration(durationMs)}</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 18 }}>
          <button
            type="button"
            className={`sn-transport-icon ${shuffle ? 'sn-transport-icon--active' : ''}`.trim()}
            aria-label="Shuffle"
            onClick={toggleShuffle}
          >
            <Shuffle size={20} />
          </button>
          <button type="button" className="sn-transport-icon" aria-label="Previous" onClick={previousTrack}>
            <SkipBack size={24} fill="currentColor" strokeWidth={0} />
          </button>
          <motion.button
            type="button"
            whileTap={motionSafe ? { scale: 0.92 } : undefined}
            className="sn-transport-play"
            aria-label={isPlaying ? 'Pause' : 'Play'}
            onClick={togglePlayPause}
            style={{ width: 58, height: 58 }}
          >
            {isPlaying ? (
              <Pause size={24} fill="currentColor" strokeWidth={0} />
            ) : (
              <Play size={24} fill="currentColor" strokeWidth={0} style={{ marginLeft: 3 }} />
            )}
          </motion.button>
          <button type="button" className="sn-transport-icon" aria-label="Next" onClick={nextTrack}>
            <SkipForward size={24} fill="currentColor" strokeWidth={0} />
          </button>
          <button
            type="button"
            className={`sn-transport-icon ${repeatMode !== 'off' ? 'sn-transport-icon--active' : ''}`.trim()}
            aria-label="Repeat"
            onClick={cycleRepeat}
          >
            {repeatMode === 'one' ? <Repeat1 size={20} /> : <Repeat size={20} />}
          </button>
          <motion.button
            type="button"
            whileTap={motionSafe ? { scale: 1.28 } : undefined}
            className="sn-transport-icon"
            aria-label="Like"
            disabled={!currentTrack}
            onClick={toggleCurrentTrackLike}
            style={{ color: currentTrack?.liked ? 'var(--accent-coral)' : undefined }}
          >
            <Heart size={20} fill={currentTrack?.liked ? 'var(--accent-coral)' : 'none'} />
          </motion.button>
        </div>
      </div>
    </div>
  );
};
