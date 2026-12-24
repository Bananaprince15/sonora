import React, { useState } from 'react';
import {
  Heart,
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
} from 'lucide-react';
import { SonoraLogo } from '@/components/brand/SonoraLogo';
import { Badge, Button, Card } from '@/components/ui';
import { useLayoutStore } from '@/stores/layoutStore';
import { usePlayerStore } from '@/stores/playerStore';
import { formatDuration } from '@/utils/format';

export const FullscreenPlayerLayout: React.FC = () => {
  const setPlayerViewMode = useLayoutStore((s) => s.setPlayerViewMode);
  const {
    currentTrack,
    status,
    positionMs,
    durationMs,
    shuffle,
    repeatMode,
    togglePlayPause,
    nextTrack,
    previousTrack,
    seek,
    toggleShuffle,
    cycleRepeat,
    toggleCurrentTrackLike,
  } = usePlayerStore();

  const [showLyricsPane, setShowLyricsPane] = useState(true);
  const isPlaying = status === 'playing';
  const pct = durationMs > 0 ? (positionMs / durationMs) * 100 : 0;

  return (
    <div className="sn-fullscreen-player" role="region" aria-label="SONORA Full-screen Player">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <SonoraLogo size={30} />
        <div style={{ display: 'flex', gap: 10 }}>
          <Button
            variant={showLyricsPane ? 'secondary' : 'ghost'}
            size="sm"
            leftIcon={<MicVocal size={14} />}
            onClick={() => setShowLyricsPane((v) => !v)}
          >
            Lyrics
          </Button>
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<Minimize2 size={14} />}
            onClick={() => setPlayerViewMode('normal')}
          >
            Exit Full-Screen (Esc)
          </Button>
        </div>
      </div>

      <div className="sn-fullscreen-player__stage">
        <div className="sn-fullscreen-artwork">
          {currentTrack?.artworkPath ? (
            <img src={currentTrack.artworkPath} alt={currentTrack.albumTitle} />
          ) : (
            <Music2 size={72} style={{ color: 'var(--text-tertiary)' }} />
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Badge tone="accent">SONORA STUDIO PLAYBACK</Badge>
            {currentTrack?.codec && <Badge tone="neutral">{currentTrack.codec.toUpperCase()}</Badge>}
            {currentTrack?.sampleRate && (
              <Badge tone="neutral">{(currentTrack.sampleRate / 1000).toFixed(1)} kHz</Badge>
            )}
          </div>

          <h1 style={{ fontSize: 38, fontWeight: 800, lineHeight: 1.1 }}>
            {currentTrack?.title ?? 'Ready to Play'}
          </h1>
          <p style={{ fontSize: 18, color: 'var(--text-secondary)' }}>
            {currentTrack
              ? `${currentTrack.artistName} · ${currentTrack.albumTitle}`
              : 'Choose a track from your library to enter immersive full-screen playback.'}
          </p>

          {showLyricsPane && (
            <Card elevated style={{ maxHeight: 220, overflowY: 'auto' }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-tertiary)', marginBottom: 8 }}>
                SYNCHRONIZED LYRICS
              </div>
              <p style={{ color: 'var(--text-secondary)', fontSize: 15, lineHeight: 1.8 }}>
                {currentTrack
                  ? 'Lyrics load automatically from embedded track tags, .lrc sidecar files, or opt-in LRCLIB in Phase 6.'
                  : 'No active track selected.'}
              </p>
            </Card>
          )}
        </div>
      </div>

      <div style={{ maxWidth: 820, width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="sn-progress-row" style={{ maxWidth: '100%' }}>
          <span className="sn-time-label">{formatDuration(positionMs)}</span>
          <input
            type="range"
            aria-label="Full-screen playback seek"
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

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 16 }}>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Shuffle"
            onClick={toggleShuffle}
            style={{ color: shuffle ? 'var(--accent-primary)' : undefined }}
          >
            <Shuffle size={18} />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Previous" onClick={previousTrack}>
            <SkipBack size={22} />
          </Button>
          <Button
            variant="primary"
            size="icon"
            aria-label={isPlaying ? 'Pause' : 'Play'}
            onClick={togglePlayPause}
            style={{ width: 54, height: 54 }}
          >
            {isPlaying ? <Pause size={24} /> : <Play size={24} style={{ marginLeft: 3 }} />}
          </Button>
          <Button variant="ghost" size="icon" aria-label="Next" onClick={nextTrack}>
            <SkipForward size={22} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Repeat"
            onClick={cycleRepeat}
            style={{ color: repeatMode !== 'off' ? 'var(--accent-primary)' : undefined }}
          >
            {repeatMode === 'one' ? <Repeat1 size={18} /> : <Repeat size={18} />}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Like"
            disabled={!currentTrack}
            onClick={toggleCurrentTrackLike}
          >
            <Heart
              size={18}
              fill={currentTrack?.liked ? 'var(--accent-primary)' : 'none'}
              style={{ color: currentTrack?.liked ? 'var(--accent-primary)' : undefined }}
            />
          </Button>
        </div>
      </div>
    </div>
  );
};
