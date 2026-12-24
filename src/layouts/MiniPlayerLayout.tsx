import React from 'react';
import {
  Heart,
  Maximize2,
  Music2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { SonoraLogo } from '@/components/brand/SonoraLogo';
import { Button } from '@/components/ui';
import { useLayoutStore } from '@/stores/layoutStore';
import { usePlayerStore } from '@/stores/playerStore';
import { formatDuration } from '@/utils/format';

export const MiniPlayerLayout: React.FC = () => {
  const setPlayerViewMode = useLayoutStore((s) => s.setPlayerViewMode);
  const {
    currentTrack,
    status,
    positionMs,
    durationMs,
    volume,
    muted,
    togglePlayPause,
    nextTrack,
    previousTrack,
    seek,
    setVolume,
    toggleMute,
    toggleCurrentTrackLike,
  } = usePlayerStore();

  const isPlaying = status === 'playing';
  const effectiveVolume = muted ? 0 : Math.round(volume * 100);
  const pct = durationMs > 0 ? (positionMs / durationMs) * 100 : 0;

  return (
    <div className="sn-mini-player">
      <div className="sn-mini-card" role="region" aria-label="SONORA Mini-player">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <SonoraLogo size={24} />
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<Maximize2 size={13} />}
            onClick={() => setPlayerViewMode('normal')}
          >
            Restore Window
          </Button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div className="sn-artwork-thumb" style={{ width: 64, height: 64 }}>
            {currentTrack?.artworkPath ? (
              <img src={currentTrack.artworkPath} alt={currentTrack.albumTitle} />
            ) : (
              <Music2 size={24} />
            )}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 15, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {currentTrack?.title ?? 'No track playing'}
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              {currentTrack?.artistName ?? 'Select music from your library'}
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Toggle like"
            disabled={!currentTrack}
            onClick={toggleCurrentTrackLike}
          >
            <Heart
              size={17}
              fill={currentTrack?.liked ? 'var(--accent-primary)' : 'none'}
              style={{ color: currentTrack?.liked ? 'var(--accent-primary)' : undefined }}
            />
          </Button>
        </div>

        <div className="sn-progress-row">
          <span className="sn-time-label">{formatDuration(positionMs)}</span>
          <input
            type="range"
            aria-label="Mini-player seek"
            className="sn-slider"
            min={0}
            max={Math.max(1, durationMs)}
            value={Math.min(positionMs, Math.max(1, durationMs))}
            disabled={!currentTrack}
            style={{
              background: `linear-gradient(to right, var(--accent-primary) ${pct}%, var(--bg-surface-active) ${pct}%)`,
            }}
            onChange={(e) => seek(Number(e.target.value))}
          />
          <span className="sn-time-label">{formatDuration(durationMs)}</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Button variant="ghost" size="icon" aria-label="Previous" onClick={previousTrack}>
              <SkipBack size={18} />
            </Button>
            <Button
              variant="primary"
              size="icon"
              aria-label={isPlaying ? 'Pause' : 'Play'}
              onClick={togglePlayPause}
            >
              {isPlaying ? <Pause size={18} /> : <Play size={18} style={{ marginLeft: 2 }} />}
            </Button>
            <Button variant="ghost" size="icon" aria-label="Next" onClick={nextTrack}>
              <SkipForward size={18} />
            </Button>
          </div>

          <div className="sn-volume-cluster">
            <Button variant="ghost" size="icon" aria-label="Mute" onClick={toggleMute}>
              {muted || effectiveVolume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </Button>
            <input
              type="range"
              aria-label="Mini-player volume"
              className="sn-slider"
              min={0}
              max={100}
              value={effectiveVolume}
              style={{
                background: `linear-gradient(to right, var(--accent-primary) ${effectiveVolume}%, var(--bg-surface-active) ${effectiveVolume}%)`,
              }}
              onChange={(e) => setVolume(Number(e.target.value) / 100)}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
