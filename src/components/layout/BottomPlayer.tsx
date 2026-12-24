import React, { useState } from 'react';
import {
  Heart,
  ListOrdered,
  Maximize2,
  MicVocal,
  Minimize2,
  Music2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Speaker,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Button } from '@/components/ui';
import { useLayoutStore } from '@/stores/layoutStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import { formatDuration } from '@/utils/format';

const SPEED_STEPS = [0.75, 1.0, 1.25, 1.5, 2.0];

export const BottomPlayer: React.FC = () => {
  const {
    currentTrack,
    status,
    positionMs,
    durationMs,
    volume,
    muted,
    shuffle,
    repeatMode,
    playbackSpeed,
    outputDevices,
    selectedDeviceId,
    togglePlayPause,
    nextTrack,
    previousTrack,
    seek,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
    setPlaybackSpeed,
    setSelectedDeviceId,
    toggleCurrentTrackLike,
  } = usePlayerStore();

  const { toggleRightSidebar, setPlayerViewMode } = useLayoutStore();
  const navigate = useNavigationStore((s) => s.navigate);
  const [devicesOpen, setDevicesOpen] = useState(false);

  const isPlaying = status === 'playing';
  const effectiveVolume = muted ? 0 : Math.round(volume * 100);
  const progressPct = durationMs > 0 ? (positionMs / durationMs) * 100 : 0;

  const cycleSpeed = () => {
    const idx = SPEED_STEPS.indexOf(playbackSpeed);
    const next = SPEED_STEPS[(idx + 1) % SPEED_STEPS.length] ?? 1.0;
    setPlaybackSpeed(next);
  };

  return (
    <footer className="sn-player-bar" aria-label="Music playback controls">
      {/* Left: Track identity */}
      <div className="sn-player-bar__track">
        <div className="sn-artwork-thumb">
          {currentTrack?.artworkPath ? (
            <img src={currentTrack.artworkPath} alt={currentTrack.albumTitle} />
          ) : (
            <Music2 size={20} />
          )}
        </div>

        <div className="sn-player-bar__meta">
          {currentTrack ? (
            <>
              <button
                type="button"
                className="sn-link-btn"
                style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)' }}
                onClick={() => navigate('track-detail', { entityId: currentTrack.id })}
              >
                {currentTrack.title}
              </button>
              <button
                type="button"
                className="sn-link-btn"
                style={{ fontSize: 12, color: 'var(--text-secondary)' }}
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
              <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                No track loaded
              </span>
              <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>
                Ready for playback
              </span>
            </>
          )}
        </div>

        <Button
          variant="ghost"
          size="icon"
          aria-label={currentTrack?.liked ? 'Unlike current track' : 'Like current track'}
          disabled={!currentTrack}
          onClick={toggleCurrentTrackLike}
          style={{ width: 32, height: 32 }}
        >
          <Heart
            size={16}
            fill={currentTrack?.liked ? 'var(--accent-primary)' : 'none'}
            style={{ color: currentTrack?.liked ? 'var(--accent-primary)' : undefined }}
          />
        </Button>
      </div>

      {/* Center: Transport + Progress */}
      <div className="sn-player-bar__controls">
        <div className="sn-transport-row">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Toggle shuffle"
            aria-pressed={shuffle}
            onClick={toggleShuffle}
            style={{
              width: 32,
              height: 32,
              color: shuffle ? 'var(--accent-primary)' : undefined,
            }}
          >
            <Shuffle size={15} />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            aria-label="Previous track"
            onClick={previousTrack}
            style={{ width: 34, height: 34 }}
          >
            <SkipBack size={17} />
          </Button>

          <Button
            variant="primary"
            size="icon"
            aria-label={isPlaying ? 'Pause' : 'Play'}
            onClick={togglePlayPause}
            style={{ width: 40, height: 40 }}
          >
            {isPlaying ? <Pause size={18} /> : <Play size={18} style={{ marginLeft: 2 }} />}
          </Button>

          <Button
            variant="ghost"
            size="icon"
            aria-label="Next track"
            onClick={nextTrack}
            style={{ width: 34, height: 34 }}
          >
            <SkipForward size={17} />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            aria-label={`Repeat mode: ${repeatMode}`}
            onClick={cycleRepeat}
            style={{
              width: 32,
              height: 32,
              color: repeatMode !== 'off' ? 'var(--accent-primary)' : undefined,
            }}
          >
            {repeatMode === 'one' ? <Repeat1 size={15} /> : <Repeat size={15} />}
          </Button>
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
            style={{
              background: `linear-gradient(to right, var(--accent-primary) ${progressPct}%, var(--bg-surface-active) ${progressPct}%)`,
            }}
            onChange={(e) => seek(Number(e.target.value))}
          />
          <span className="sn-time-label">{formatDuration(durationMs)}</span>
        </div>
      </div>

      {/* Right: Speed, Lyrics, Queue, Output Device, Volume, Mini & Fullscreen */}
      <div className="sn-player-bar__right">
        <Button
          variant="ghost"
          size="sm"
          aria-label="Cycle playback speed"
          onClick={cycleSpeed}
          style={{ padding: '0 8px', height: 28, fontSize: 11.5 }}
          className="font-mono"
        >
          {playbackSpeed.toFixed(2).replace(/\.00$/, '')}x
        </Button>

        <Button
          variant="ghost"
          size="icon"
          aria-label="Toggle lyrics panel"
          onClick={() => toggleRightSidebar('lyrics')}
          style={{ width: 32, height: 32 }}
        >
          <MicVocal size={15} />
        </Button>

        <Button
          variant="ghost"
          size="icon"
          aria-label="Toggle queue panel"
          onClick={() => toggleRightSidebar('queue')}
          style={{ width: 32, height: 32 }}
        >
          <ListOrdered size={15} />
        </Button>

        <Button
          variant="ghost"
          size="icon"
          aria-label="Open equalizer"
          onClick={() => navigate('equalizer')}
          style={{ width: 32, height: 32 }}
        >
          <Sliders size={15} />
        </Button>

        <Button
          variant="ghost"
          size="icon"
          aria-label="Select audio output device"
          onClick={() => setDevicesOpen((v) => !v)}
          style={{ width: 32, height: 32 }}
        >
          <Speaker size={15} />
        </Button>

        {devicesOpen && (
          <div className="sn-popover" role="menu" aria-label="Audio output devices">
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-tertiary)', padding: '4px 8px 6px' }}>
              AUDIO OUTPUT DEVICE
            </div>
            {outputDevices.map((dev) => (
              <button
                key={dev.id}
                type="button"
                role="menuitemradio"
                aria-checked={selectedDeviceId === dev.id}
                className="sn-context-menu__item"
                style={{
                  color: selectedDeviceId === dev.id ? 'var(--accent-primary)' : undefined,
                  fontWeight: selectedDeviceId === dev.id ? 600 : 400,
                }}
                onClick={() => {
                  setSelectedDeviceId(dev.id);
                  setDevicesOpen(false);
                }}
              >
                <span>{dev.name}</span>
                {dev.isDefault && (
                  <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>Default</span>
                )}
              </button>
            ))}
          </div>
        )}

        <div className="sn-volume-cluster">
          <Button
            variant="ghost"
            size="icon"
            aria-label={muted ? 'Unmute' : 'Mute'}
            onClick={toggleMute}
            style={{ width: 30, height: 30 }}
          >
            {muted || effectiveVolume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </Button>
          <input
            type="range"
            aria-label="Volume"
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

        <Button
          variant="ghost"
          size="icon"
          aria-label="Switch to mini-player"
          onClick={() => setPlayerViewMode('mini')}
          style={{ width: 30, height: 30 }}
        >
          <Minimize2 size={14} />
        </Button>

        <Button
          variant="ghost"
          size="icon"
          aria-label="Switch to full-screen player"
          onClick={() => setPlayerViewMode('fullscreen')}
          style={{ width: 30, height: 30 }}
        >
          <Maximize2 size={14} />
        </Button>
      </div>
    </footer>
  );
};
