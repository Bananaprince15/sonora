import React, { useEffect, useMemo, useState } from 'react';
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
import { Artwork } from '@/components/media/MediaPrimitives';
import { Button } from '@/components/ui';
import { tauriClient } from '@/services/tauriClient';
import { useLayoutStore } from '@/stores/layoutStore';
import { usePlayerStore } from '@/stores/playerStore';
import type { LyricLineIpc, LyricsRecordIpc } from '@/types/ipc';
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

  const [showLyricsPane, setShowLyricsPane] = useState(false);
  const [lyricsRecord, setLyricsRecord] = useState<LyricsRecordIpc | null>(null);
  const [syncedLines, setSyncedLines] = useState<LyricLineIpc[]>([]);

  useEffect(() => {
    setLyricsRecord(null);
    setSyncedLines([]);
    if (!currentTrack || !showLyricsPane || !tauriClient.isDesktop()) return;
    void tauriClient.lyricsGet(currentTrack.id).then(async (res) => {
      if (res.ok && res.data) {
        setLyricsRecord(res.data);
        if (res.data.syncedLrc) {
          const parsed = await tauriClient.lyricsParseLrc(res.data.syncedLrc);
          if (parsed.ok) setSyncedLines(parsed.data);
        }
      }
    });
  }, [currentTrack, showLyricsPane]);

  const activeLineIdx = useMemo(() => {
    if (syncedLines.length === 0) return -1;
    let active = 0;
    for (let i = 0; i < syncedLines.length; i++) {
      if ((syncedLines[i]?.timeMs ?? 0) <= positionMs) active = i;
      else break;
    }
    return active;
  }, [syncedLines, positionMs]);

  const isPlaying = status === 'playing';
  const pct = durationMs > 0 ? Math.min(100, (positionMs / durationMs) * 100) : 0;

  return (
    <div className="sn-fullscreen-player" role="region" aria-label="SONORA Full-screen Player">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <SonoraLogo size={26} />
        <div style={{ display: 'flex', gap: 8 }}>
          <Button
            variant={showLyricsPane ? 'secondary' : 'ghost'}
            size="sm"
            leftIcon={<MicVocal size={14} />}
            onClick={() => setShowLyricsPane((v) => !v)}
          >
            Lyrics
          </Button>
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<Minimize2 size={14} />}
            onClick={() => setPlayerViewMode('normal')}
          >
            Exit Full-Screen
          </Button>
        </div>
      </div>

      <div className="sn-fullscreen-player__stage">
        <div className="sn-fullscreen-artwork">
          <Artwork
            src={currentTrack?.artworkPath}
            alt={currentTrack?.albumTitle ?? 'Album artwork'}
            style={{ borderRadius: 'var(--radius-md)' }}
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
          <h1 style={{ fontSize: 'clamp(28px, 3.6vw, 44px)', fontWeight: 700, lineHeight: 1.12 }}>
            {currentTrack?.title ?? 'Nothing Playing'}
          </h1>
          <p style={{ fontSize: 18, color: 'var(--text-secondary)' }}>
            {currentTrack
              ? `${currentTrack.artistName} · ${currentTrack.albumTitle}`
              : 'Choose a track from your library.'}
          </p>

          {showLyricsPane && (
            <div
              style={{
                marginTop: 12,
                maxHeight: 260,
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              {syncedLines.length > 0 ? (
                syncedLines.map((line, idx) => (
                  <button
                    key={`${line.timeMs}-${idx}`}
                    type="button"
                    onClick={() => seek(line.timeMs)}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      textAlign: 'left',
                      fontSize: idx === activeLineIdx ? 20 : 16,
                      fontWeight: idx === activeLineIdx ? 700 : 500,
                      color: idx === activeLineIdx ? 'var(--text-primary)' : 'var(--text-secondary)',
                      opacity: idx === activeLineIdx ? 1 : 0.65,
                    }}
                  >
                    {line.text || '♪'}
                  </button>
                ))
              ) : lyricsRecord?.plainLyrics ? (
                <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'var(--font-sans)', fontSize: 15, color: 'var(--text-secondary)', lineHeight: 1.7 }}>
                  {lyricsRecord.plainLyrics}
                </pre>
              ) : (
                <p style={{ color: 'var(--text-tertiary)', fontSize: 14 }}>
                  No lyrics loaded for this track.
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      <div style={{ maxWidth: 780, width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="sn-progress-row" style={{ maxWidth: '100%' }}>
          <span className="sn-time-label" style={{ textAlign: 'right' }}>
            {formatDuration(positionMs)}
          </span>
          <input
            type="range"
            aria-label="Full-screen playback seek"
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

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 18 }}>
          <button
            type="button"
            className={`sn-transport-icon ${shuffle ? 'sn-transport-icon--active' : ''}`.trim()}
            aria-label="Shuffle"
            onClick={toggleShuffle}
          >
            <Shuffle size={18} />
          </button>
          <button type="button" className="sn-transport-icon" aria-label="Previous" onClick={previousTrack}>
            <SkipBack size={22} fill="currentColor" strokeWidth={0} />
          </button>
          <button
            type="button"
            className="sn-transport-play"
            aria-label={isPlaying ? 'Pause' : 'Play'}
            onClick={togglePlayPause}
            style={{ width: 48, height: 48 }}
          >
            {isPlaying ? (
              <Pause size={22} fill="currentColor" strokeWidth={0} />
            ) : (
              <Play size={22} fill="currentColor" strokeWidth={0} style={{ marginLeft: 3 }} />
            )}
          </button>
          <button type="button" className="sn-transport-icon" aria-label="Next" onClick={nextTrack}>
            <SkipForward size={22} fill="currentColor" strokeWidth={0} />
          </button>
          <button
            type="button"
            className={`sn-transport-icon ${repeatMode !== 'off' ? 'sn-transport-icon--active' : ''}`.trim()}
            aria-label="Repeat"
            onClick={cycleRepeat}
          >
            {repeatMode === 'one' ? <Repeat1 size={18} /> : <Repeat size={18} />}
          </button>
          <button
            type="button"
            className="sn-transport-icon"
            aria-label="Like"
            disabled={!currentTrack}
            onClick={toggleCurrentTrackLike}
            style={{ color: currentTrack?.liked ? 'var(--accent-primary)' : undefined }}
          >
            <Heart size={18} fill={currentTrack?.liked ? 'var(--accent-primary)' : 'none'} />
          </button>
        </div>
      </div>
    </div>
  );
};
