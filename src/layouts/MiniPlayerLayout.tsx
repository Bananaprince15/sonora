import { usePlaybackPositionMs } from '@/hooks/usePlaybackPosition';
import { useShallow } from 'zustand/react/shallow';
import React from 'react';
import {
  Heart,
  Maximize2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { SonoraLogo } from '@/components/brand/SonoraLogo';
import { Artwork } from '@/components/media/MediaPrimitives';
import { Button } from '@/components/ui';
import { useLayoutStore } from '@/stores/layoutStore';
import { usePlayerStore } from '@/stores/playerStore';
import { formatDuration } from '@/utils/format';

export const MiniPlayerLayout: React.FC = () => {
  const setPlayerViewMode = useLayoutStore((s) => s.setPlayerViewMode);
  const { currentTrack, status, durationMs, volume, muted, togglePlayPause, nextTrack, previousTrack, seek, setVolume, toggleMute, toggleCurrentTrackLike } = usePlayerStore(
    useShallow((s) => ({ currentTrack: s.currentTrack, status: s.status, durationMs: s.durationMs, volume: s.volume, muted: s.muted, togglePlayPause: s.togglePlayPause, nextTrack: s.nextTrack, previousTrack: s.previousTrack, seek: s.seek, setVolume: s.setVolume, toggleMute: s.toggleMute, toggleCurrentTrackLike: s.toggleCurrentTrackLike }))
  );

  const isPlaying = status === 'playing';
  const effectiveVolume = muted ? 0 : Math.round(volume * 100);
  const positionMs = usePlaybackPositionMs();
  const pct = durationMs > 0 ? Math.min(100, (positionMs / durationMs) * 100) : 0;

  return (
    <div className="sn-mini-player">
      <div className="sn-mini-card" role="region" aria-label="SONORA Mini-player">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <SonoraLogo size={22} />
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<Maximize2 size={13} />}
            onClick={() => setPlayerViewMode('normal')}
          >
            Restore Window
          </Button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Artwork
            src={currentTrack?.artworkPath}
            alt={currentTrack?.albumTitle ?? 'No track'}
            size={60}
            sharp
          />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: 15, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {currentTrack?.title ?? 'Nothing playing'}
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {currentTrack?.artistName ?? 'Select music from your library'}
            </div>
          </div>
          <button
            type="button"
            className="sn-transport-icon"
            aria-label="Toggle like"
            disabled={!currentTrack}
            onClick={toggleCurrentTrackLike}
            style={{ color: currentTrack?.liked ? 'var(--accent-primary)' : undefined }}
          >
            <Heart size={17} fill={currentTrack?.liked ? 'var(--accent-primary)' : 'none'} />
          </button>
        </div>

        <div className="sn-progress-row">
          <span className="sn-time-label" style={{ textAlign: 'right' }}>
            {formatDuration(positionMs)}
          </span>
          <input
            type="range"
            aria-label="Mini-player seek"
            className="sn-slider"
            min={0}
            max={Math.max(1, durationMs)}
            value={Math.min(positionMs, Math.max(1, durationMs))}
            disabled={!currentTrack}
            style={{ '--slider-pct': `${pct}%` } as React.CSSProperties}
            onChange={(e) => seek(Number(e.target.value))}
          />
          <span className="sn-time-label">{formatDuration(durationMs)}</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button type="button" className="sn-transport-icon" aria-label="Previous" onClick={previousTrack}>
              <SkipBack size={18} fill="currentColor" strokeWidth={0} />
            </button>
            <button
              type="button"
              className="sn-transport-play"
              aria-label={isPlaying ? 'Pause' : 'Play'}
              onClick={togglePlayPause}
              style={{ width: 36, height: 36 }}
            >
              {isPlaying ? (
                <Pause size={16} fill="currentColor" strokeWidth={0} />
              ) : (
                <Play size={16} fill="currentColor" strokeWidth={0} style={{ marginLeft: 2 }} />
              )}
            </button>
            <button type="button" className="sn-transport-icon" aria-label="Next" onClick={nextTrack}>
              <SkipForward size={18} fill="currentColor" strokeWidth={0} />
            </button>
          </div>

          <div className="sn-volume-cluster">
            <button type="button" className="sn-transport-icon" aria-label="Mute" onClick={toggleMute} style={{ width: 28, height: 28 }}>
              {muted || effectiveVolume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </button>
            <input
              type="range"
              aria-label="Mini-player volume"
              className="sn-slider"
              min={0}
              max={100}
              value={effectiveVolume}
              style={{ '--slider-pct': `${effectiveVolume}%` } as React.CSSProperties}
              onChange={(e) => setVolume(Number(e.target.value) / 100)}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
