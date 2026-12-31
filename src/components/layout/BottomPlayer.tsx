import { usePlaybackPositionMs } from '@/hooks/usePlaybackPosition';
import { useShallow } from 'zustand/react/shallow';
import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Check,
  ListOrdered,
  Maximize2,
  MicVocal,
  PictureInPicture2,
  PlaySquare,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Speaker,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Artwork } from '@/components/media/MediaPrimitives';
import { AnimatedLikeButton, AnimatedPlayIcon } from '@/components/media/MotionControls';
import { Tooltip } from '@/components/ui';
import { useLayoutStore } from '@/stores/layoutStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import { formatDuration } from '@/utils/format';
import { useMotionSafe } from '@/utils/motion';

const SPEED_STEPS = [0.75, 1.0, 1.25, 1.5, 2.0];

export const BottomPlayer: React.FC = () => {
  const { currentTrack, status, durationMs, volume, muted, shuffle, repeatMode, playbackSpeed, outputDevices, selectedDeviceId, togglePlayPause, nextTrack, previousTrack, seek, setVolume, toggleMute, toggleShuffle, cycleRepeat, setPlaybackSpeed, setSelectedDeviceId, toggleCurrentTrackLike } = usePlayerStore(
    useShallow((s) => ({ currentTrack: s.currentTrack, status: s.status, durationMs: s.durationMs, volume: s.volume, muted: s.muted, shuffle: s.shuffle, repeatMode: s.repeatMode, playbackSpeed: s.playbackSpeed, outputDevices: s.outputDevices, selectedDeviceId: s.selectedDeviceId, togglePlayPause: s.togglePlayPause, nextTrack: s.nextTrack, previousTrack: s.previousTrack, seek: s.seek, setVolume: s.setVolume, toggleMute: s.toggleMute, toggleShuffle: s.toggleShuffle, cycleRepeat: s.cycleRepeat, setPlaybackSpeed: s.setPlaybackSpeed, setSelectedDeviceId: s.setSelectedDeviceId, toggleCurrentTrackLike: s.toggleCurrentTrackLike }))
  );

  const { rightSidebarOpen, rightSidebarTab, toggleRightSidebar, setPlayerViewMode } = useLayoutStore();
  const navigate = useNavigationStore((s) => s.navigate);
  const motionSafe = useMotionSafe();
  const [devicesOpen, setDevicesOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!devicesOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setDevicesOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDevicesOpen(false);
    };
    window.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [devicesOpen]);

  const isPlaying = status === 'playing';
  const effectiveVolume = muted ? 0 : Math.round(volume * 100);
  const positionMs = usePlaybackPositionMs();
  const progressPct = durationMs > 0 ? Math.min(100, (positionMs / durationMs) * 100) : 0;

  const VolumeIcon =
    muted || effectiveVolume === 0 ? VolumeX : effectiveVolume < 50 ? Volume1 : Volume2;

  return (
    <footer className="sn-player-bar" aria-label="Music playback controls">
      {/* Left: Track Artwork, Title, Artist & Like */}
      <div className="sn-player-bar__track">
        <div className="sn-artwork-thumb">
          <Artwork
            src={currentTrack?.artworkPath}
            alt={currentTrack?.albumTitle ?? 'No track'}
            size={60}
            sharp
          />
        </div>

        <div className="sn-player-bar__meta">
          {currentTrack ? (
            <>
              <button
                type="button"
                className="sn-link-btn"
                style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}
                onClick={() => navigate('track-detail', { entityId: currentTrack.id })}
              >
                {currentTrack.title}
              </button>
              <button
                type="button"
                className="sn-link-btn"
                style={{ fontSize: 13, color: 'var(--text-secondary)' }}
                onClick={() =>
                  navigate('artist-detail', {
                    entityId: currentTrack.artistId ?? currentTrack.artistName,
                  })
                }
              >
                {currentTrack.artistName}
              </button>
            </>
          ) : (
            <>
              <span style={{ fontSize: 14.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                Nothing playing
              </span>
              <span style={{ fontSize: 12.5, color: 'var(--text-tertiary)' }}>
                Select a track to play
              </span>
            </>
          )}
        </div>

        <AnimatedLikeButton
          liked={Boolean(currentTrack?.liked)}
          disabled={!currentTrack}
          size={19}
          ariaLabel={currentTrack?.liked ? 'Unlike current track' : 'Like current track'}
          onClick={toggleCurrentTrackLike}
        />
      </div>

      {/* Center: Transport Controls + Scrubber */}
      <div className="sn-player-bar__controls">
        <div className="sn-transport-row">
          <Tooltip content={shuffle ? 'Disable shuffle' : 'Enable shuffle'}>
            <button
              type="button"
              className={`sn-transport-icon ${shuffle ? 'sn-transport-icon--active' : ''}`.trim()}
              aria-label="Toggle shuffle"
              aria-pressed={shuffle}
              onClick={toggleShuffle}
            >
              <Shuffle size={18} />
            </button>
          </Tooltip>

          <Tooltip content="Previous">
            <button
              type="button"
              className="sn-transport-icon"
              aria-label="Previous track"
              onClick={previousTrack}
            >
              <SkipBack size={20} fill="currentColor" strokeWidth={0} />
            </button>
          </Tooltip>

          <motion.button
            type="button"
            className="sn-transport-play"
            aria-label={isPlaying ? 'Pause' : 'Play'}
            whileTap={motionSafe ? { scale: 0.9 } : undefined}
            onClick={togglePlayPause}
          >
            <AnimatedPlayIcon isPlaying={isPlaying} size={19} />
          </motion.button>

          <Tooltip content="Next">
            <button
              type="button"
              className="sn-transport-icon"
              aria-label="Next track"
              onClick={nextTrack}
            >
              <SkipForward size={20} fill="currentColor" strokeWidth={0} />
            </button>
          </Tooltip>

          <Tooltip content={`Repeat: ${repeatMode}`}>
            <button
              type="button"
              className={`sn-transport-icon ${repeatMode !== 'off' ? 'sn-transport-icon--active' : ''}`.trim()}
              aria-label={`Repeat mode: ${repeatMode}`}
              onClick={cycleRepeat}
            >
              {repeatMode === 'one' ? <Repeat1 size={18} /> : <Repeat size={18} />}
            </button>
          </Tooltip>
        </div>

        <div className="sn-progress-row">
          <span className="sn-time-label" style={{ textAlign: 'right' }}>
            {formatDuration(positionMs)}
          </span>
          <input
            type="range"
            aria-label="Playback position"
            className="sn-slider"
            min={0}
            max={Math.max(1, durationMs)}
            value={Math.min(positionMs, Math.max(1, durationMs))}
            disabled={!currentTrack}
            style={{ '--slider-pct': `${progressPct}%` } as React.CSSProperties}
            onChange={(e) => seek(Number(e.target.value))}
          />
          <span className="sn-time-label">{formatDuration(durationMs)}</span>
        </div>
      </div>

      {/* Right: Now Playing, Lyrics, Queue, Devices/Speed, Volume, Mini & Fullscreen */}
      <div className="sn-player-bar__right" ref={popoverRef}>
        <Tooltip content="Now Playing view">
          <button
            type="button"
            className={`sn-transport-icon ${
              rightSidebarOpen && rightSidebarTab === 'now-playing' ? 'sn-transport-icon--active' : ''
            }`.trim()}
            aria-label="Toggle Now Playing view"
            onClick={() => toggleRightSidebar('now-playing')}
          >
            <PlaySquare size={16} />
          </button>
        </Tooltip>

        <Tooltip content="Lyrics">
          <button
            type="button"
            className={`sn-transport-icon ${
              rightSidebarOpen && rightSidebarTab === 'lyrics' ? 'sn-transport-icon--active' : ''
            }`.trim()}
            aria-label="Toggle lyrics panel"
            onClick={() => toggleRightSidebar('lyrics')}
          >
            <MicVocal size={16} />
          </button>
        </Tooltip>

        <Tooltip content="Queue">
          <button
            type="button"
            className={`sn-transport-icon ${
              rightSidebarOpen && rightSidebarTab === 'queue' ? 'sn-transport-icon--active' : ''
            }`.trim()}
            aria-label="Toggle queue panel"
            onClick={() => toggleRightSidebar('queue')}
          >
            <ListOrdered size={16} />
          </button>
        </Tooltip>

        <Tooltip content="Output device & speed">
          <button
            type="button"
            className={`sn-transport-icon ${devicesOpen ? 'sn-transport-icon--active' : ''}`.trim()}
            aria-label="Select audio output device"
            onClick={() => setDevicesOpen((v) => !v)}
          >
            <Speaker size={16} />
          </button>
        </Tooltip>

        {devicesOpen && (
          <div className="sn-popover" role="menu" aria-label="Audio output devices">
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', padding: '6px 10px 4px' }}>
              Audio Output
            </div>
            {outputDevices.map((dev) => {
              const selected = selectedDeviceId === dev.id;
              return (
                <button
                  key={dev.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  className="sn-context-menu__item"
                  style={{ color: selected ? 'var(--accent-primary)' : undefined }}
                  onClick={() => {
                    setSelectedDeviceId(dev.id);
                    setDevicesOpen(false);
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {dev.name}
                  </span>
                  {selected && <Check size={14} />}
                </button>
              );
            })}

            <div className="sn-context-menu__sep" />
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', padding: '4px 10px 6px' }}>
              Playback Speed
            </div>
            <div style={{ display: 'flex', gap: 4, padding: '0 8px 6px' }}>
              {SPEED_STEPS.map((step) => (
                <button
                  key={step}
                  type="button"
                  className={`sn-chip ${playbackSpeed === step ? 'sn-chip--active' : ''}`.trim()}
                  style={{ height: 26, padding: '0 8px', fontSize: 11.5 }}
                  onClick={() => setPlaybackSpeed(step)}
                >
                  {step}x
                </button>
              ))}
            </div>

            <div className="sn-context-menu__sep" />
            <button
              type="button"
              role="menuitem"
              className="sn-context-menu__item"
              onClick={() => {
                navigate('equalizer');
                setDevicesOpen(false);
              }}
            >
              <span>Open Equalizer</span>
              <Sliders size={14} style={{ color: 'var(--text-secondary)' }} />
            </button>
          </div>
        )}

        <div className="sn-volume-cluster">
          <button
            type="button"
            className="sn-transport-icon"
            aria-label={muted ? 'Unmute' : 'Mute'}
            onClick={toggleMute}
            style={{ width: 28, height: 28 }}
          >
            <VolumeIcon size={16} />
          </button>
          <input
            type="range"
            aria-label="Volume"
            className="sn-slider"
            min={0}
            max={100}
            value={effectiveVolume}
            style={{ '--slider-pct': `${effectiveVolume}%` } as React.CSSProperties}
            onChange={(e) => setVolume(Number(e.target.value) / 100)}
          />
        </div>

        <Tooltip content="Mini-player">
          <button
            type="button"
            className="sn-transport-icon"
            aria-label="Switch to mini-player"
            onClick={() => setPlayerViewMode('mini')}
            style={{ width: 28, height: 28 }}
          >
            <PictureInPicture2 size={15} />
          </button>
        </Tooltip>

        <Tooltip content="Full screen">
          <button
            type="button"
            className="sn-transport-icon"
            aria-label="Switch to full-screen player"
            onClick={() => setPlayerViewMode('fullscreen')}
            style={{ width: 28, height: 28 }}
          >
            <Maximize2 size={15} />
          </button>
        </Tooltip>
      </div>
    </footer>
  );
};
