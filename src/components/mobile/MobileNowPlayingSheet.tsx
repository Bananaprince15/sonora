import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ChevronDown,
  Heart,
  ListOrdered,
  MicVocal,
  Moon,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Trash2,
} from 'lucide-react';
import { Artwork } from '@/components/media/MediaPrimitives';
import { Button } from '@/components/ui';
import { androidBridge } from '@/services/androidBridge';
import { tauriClient } from '@/services/tauriClient';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import type { LyricLineIpc, LyricsRecordIpc } from '@/types/ipc';
import type { AmbientPalette } from '@/utils/colorExtract';
import { formatDuration } from '@/utils/format';

interface MobileNowPlayingSheetProps {
  open: boolean;
  palette: AmbientPalette;
  onClose: () => void;
}

const SPEED_OPTIONS = [0.75, 1.0, 1.25, 1.5, 2.0];

export const MobileNowPlayingSheet: React.FC<MobileNowPlayingSheetProps> = ({
  open,
  palette,
  onClose,
}) => {
  const {
    currentTrack,
    status,
    positionMs,
    durationMs,
    shuffle,
    repeatMode,
    playbackSpeed,
    queue,
    queueIndex,
    sleepTimerEndAt,
    togglePlayPause,
    nextTrack,
    previousTrack,
    seek,
    toggleShuffle,
    cycleRepeat,
    setPlaybackSpeed,
    toggleCurrentTrackLike,
    setQueue,
    removeFromQueue,
    setSleepTimerMinutes,
  } = usePlayerStore();

  const navigate = useNavigationStore((s) => s.navigate);
  const animationsEnabled = useUiStore((s) => s.animationsEnabled);
  const pushToast = useUiStore((s) => s.pushToast);

  const [subView, setSubView] = useState<'player' | 'queue' | 'lyrics'>('player');
  const [lyricsRecord, setLyricsRecord] = useState<LyricsRecordIpc | null>(null);
  const [syncedLines, setSyncedLines] = useState<LyricLineIpc[]>([]);
  const [fetchingLyrics, setFetchingLyrics] = useState(false);
  const activeLyricRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) {
      setSubView('player');
      androidBridge.setSystemBars('#000000', '#000000');
      return;
    }
    androidBridge.setSystemBars(palette.primaryHex, '#0b0b0b');
  }, [open, palette.primaryHex]);

  useEffect(() => {
    setLyricsRecord(null);
    setSyncedLines([]);
    if (!open || !currentTrack || !tauriClient.isDesktop()) return;
    if (currentTrack.id.startsWith('radio:')) return;

    void tauriClient.lyricsGet(currentTrack.id).then(async (res) => {
      if (res.ok && res.data) {
        setLyricsRecord(res.data);
        if (res.data.syncedLrc) {
          const parsed = await tauriClient.lyricsParseLrc(res.data.syncedLrc);
          if (parsed.ok) setSyncedLines(parsed.data);
        }
      }
    });
  }, [open, currentTrack]);

  const activeLineIdx = useMemo(() => {
    if (syncedLines.length === 0) return -1;
    let active = 0;
    for (let i = 0; i < syncedLines.length; i++) {
      if ((syncedLines[i]?.timeMs ?? 0) <= positionMs) active = i;
      else break;
    }
    return active;
  }, [syncedLines, positionMs]);

  useEffect(() => {
    if (subView === 'lyrics') {
      activeLyricRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeLineIdx, subView]);

  const handleLookupLyrics = async () => {
    if (!currentTrack) return;
    setFetchingLyrics(true);
    const res = await tauriClient.lyricsFetchOnline({
      trackId: currentTrack.id,
      title: currentTrack.title,
      artist: currentTrack.artistName,
      album: currentTrack.albumTitle,
      durationSecs: Math.max(1, Math.round(currentTrack.durationMs / 1000)),
    });
    setFetchingLyrics(false);
    if (res.ok && res.data) {
      setLyricsRecord(res.data);
      if (res.data.syncedLrc) {
        const parsed = await tauriClient.lyricsParseLrc(res.data.syncedLrc);
        if (parsed.ok) setSyncedLines(parsed.data);
      }
    } else {
      pushToast({ tone: 'info', title: 'No synced lyrics found for this track' });
    }
  };

  const handleShare = async () => {
    if (!currentTrack) return;
    const text = `${currentTrack.title} — ${currentTrack.artistName} (${currentTrack.albumTitle})`;
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: currentTrack.title, text });
        return;
      }
    } catch {
      // Fall back to clipboard
    }
    await navigator.clipboard?.writeText(text);
    pushToast({ tone: 'success', title: 'Track info copied to clipboard' });
  };

  const cycleSpeed = () => {
    const idx = SPEED_OPTIONS.indexOf(playbackSpeed);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length] ?? 1.0;
    setPlaybackSpeed(next);
    androidBridge.haptic();
  };

  const isPlaying = status === 'playing';
  const isLiveStream = Boolean(currentTrack && durationMs === 0 && currentTrack.sourceUri.startsWith('http'));
  const pct = durationMs > 0 ? Math.min(100, (positionMs / durationMs) * 100) : 0;
  const upNext = queueIndex >= 0 ? queue.slice(queueIndex + 1) : queue;

  return (
    <AnimatePresence>
      {open && currentTrack && (
        <motion.div
          role="dialog"
          aria-label="Full-screen Now Playing"
          className="sn-np-sheet"
          style={
            {
              '--np-primary': palette.primaryHex,
              '--np-deep': palette.deepHex,
            } as React.CSSProperties
          }
          initial={animationsEnabled ? { y: '100%' } : { opacity: 1 }}
          animate={animationsEnabled ? { y: 0 } : { opacity: 1 }}
          exit={animationsEnabled ? { y: '100%' } : { opacity: 0 }}
          transition={{ type: 'spring', stiffness: 360, damping: 36 }}
          drag={animationsEnabled && subView === 'player' ? 'y' : false}
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0, bottom: 0.35 }}
          onDragEnd={(_, info) => {
            if (info.offset.y > 120 || info.velocity.y > 650) {
              onClose();
            }
          }}
        >
          {/* Top Bar */}
          <div className="sn-np-sheet__topbar">
            <button
              type="button"
              className="sn-transport-icon"
              aria-label="Collapse Now Playing"
              onClick={onClose}
              style={{ color: '#FFFFFF', width: 38, height: 38 }}
            >
              <ChevronDown size={26} />
            </button>

            <div className="sn-np-sheet__context">
              <span className="sn-np-sheet__eyebrow">
                {isLiveStream ? 'LIVE STREAM' : 'PLAYING FROM ALBUM'}
              </span>
              <span className="sn-np-sheet__album">{currentTrack.albumTitle}</span>
            </div>

            <button
              type="button"
              className="sn-transport-icon"
              aria-label="Share track"
              onClick={() => void handleShare()}
              style={{ color: '#FFFFFF', width: 38, height: 38 }}
            >
              <Share2 size={19} />
            </button>
          </div>

          {subView === 'player' && (
            <>
              {/* Large Album Artwork with subtle play/pause breathing scale */}
              <div className="sn-np-sheet__art-stage">
                <motion.div
                  className="sn-np-sheet__art-card"
                  animate={
                    animationsEnabled
                      ? { scale: isPlaying ? 1 : 0.93 }
                      : undefined
                  }
                  transition={{ type: 'spring', stiffness: 280, damping: 26 }}
                >
                  <Artwork
                    src={currentTrack.artworkPath}
                    alt={currentTrack.albumTitle}
                    style={{ width: '100%', height: '100%', borderRadius: 10 }}
                  />
                </motion.div>
              </div>

              {/* Title, Artist, Animated EQ Indicator & Like Button */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {isPlaying && animationsEnabled && (
                      <span className="sn-eq-bars" aria-hidden="true">
                        <span />
                        <span />
                        <span />
                        <span />
                      </span>
                    )}
                    <h2
                      style={{
                        fontSize: 22,
                        fontWeight: 700,
                        color: '#FFFFFF',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {currentTrack.title}
                    </h2>
                  </div>
                  <button
                    type="button"
                    className="sn-link-btn"
                    style={{ fontSize: 15, color: 'rgba(255,255,255,0.75)', marginTop: 2 }}
                    onClick={() => {
                      onClose();
                      navigate('artist-detail', {
                        entityId: currentTrack.artistId ?? currentTrack.artistName,
                      });
                    }}
                  >
                    {currentTrack.artistName}
                  </button>
                </div>

                <motion.button
                  type="button"
                  whileTap={animationsEnabled ? { scale: 1.28 } : undefined}
                  className="sn-transport-icon"
                  aria-label={currentTrack.liked ? 'Unlike track' : 'Like track'}
                  onClick={toggleCurrentTrackLike}
                  style={{
                    width: 42,
                    height: 42,
                    color: currentTrack.liked ? 'var(--accent-primary)' : '#FFFFFF',
                  }}
                >
                  <Heart
                    size={24}
                    fill={currentTrack.liked ? 'var(--accent-primary)' : 'none'}
                  />
                </motion.button>
              </div>

              {/* Seek Scrubber */}
              <div style={{ marginTop: 18, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <input
                  type="range"
                  aria-label="Seek position"
                  className="sn-slider sn-slider--always-thumb"
                  min={0}
                  max={Math.max(1, durationMs)}
                  value={Math.min(positionMs, Math.max(1, durationMs))}
                  disabled={isLiveStream}
                  style={{ '--slider-pct': `${isLiveStream ? 100 : pct}%` } as React.CSSProperties}
                  onChange={(e) => seek(Number(e.target.value))}
                />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'rgba(255,255,255,0.7)' }} className="tabular-nums">
                  <span>{formatDuration(positionMs)}</span>
                  <span>{isLiveStream ? 'LIVE' : formatDuration(durationMs)}</span>
                </div>
              </div>

              {/* Main Transport Controls */}
              <div className="sn-np-sheet__transport">
                <button
                  type="button"
                  className={`sn-transport-icon ${shuffle ? 'sn-transport-icon--active' : ''}`.trim()}
                  aria-label="Toggle shuffle"
                  onClick={() => {
                    androidBridge.haptic();
                    toggleShuffle();
                  }}
                  style={{ width: 42, height: 42, color: shuffle ? 'var(--accent-primary)' : '#FFFFFF' }}
                >
                  <Shuffle size={21} />
                </button>

                <button
                  type="button"
                  className="sn-transport-icon"
                  aria-label="Previous track"
                  onClick={() => {
                    androidBridge.haptic();
                    previousTrack();
                  }}
                  style={{ width: 48, height: 48, color: '#FFFFFF' }}
                >
                  <SkipBack size={28} fill="currentColor" strokeWidth={0} />
                </button>

                <button
                  type="button"
                  className="sn-np-play-circle"
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  onClick={() => {
                    androidBridge.haptic();
                    togglePlayPause();
                  }}
                >
                  {isPlaying ? (
                    <Pause size={28} fill="currentColor" strokeWidth={0} />
                  ) : (
                    <Play size={28} fill="currentColor" strokeWidth={0} style={{ marginLeft: 3 }} />
                  )}
                </button>

                <button
                  type="button"
                  className="sn-transport-icon"
                  aria-label="Next track"
                  onClick={() => {
                    androidBridge.haptic();
                    nextTrack();
                  }}
                  style={{ width: 48, height: 48, color: '#FFFFFF' }}
                >
                  <SkipForward size={28} fill="currentColor" strokeWidth={0} />
                </button>

                <button
                  type="button"
                  className={`sn-transport-icon ${repeatMode !== 'off' ? 'sn-transport-icon--active' : ''}`.trim()}
                  aria-label={`Repeat mode: ${repeatMode}`}
                  onClick={() => {
                    androidBridge.haptic();
                    cycleRepeat();
                  }}
                  style={{ width: 42, height: 42, color: repeatMode !== 'off' ? 'var(--accent-primary)' : '#FFFFFF' }}
                >
                  {repeatMode === 'one' ? <Repeat1 size={21} /> : <Repeat size={21} />}
                </button>
              </div>

              {/* Bottom Utility Bar: Speed, Equalizer, Sleep Timer, Lyrics, Queue */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: 4 }}>
                <button
                  type="button"
                  className="sn-chip"
                  style={{ height: 28, fontSize: 12, background: 'rgba(255,255,255,0.14)', color: '#FFFFFF' }}
                  onClick={cycleSpeed}
                >
                  {playbackSpeed}x
                </button>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <button
                    type="button"
                    className="sn-transport-icon"
                    aria-label="Sleep timer"
                    onClick={() => {
                      const nextMins = sleepTimerEndAt ? null : 30;
                      setSleepTimerMinutes(nextMins);
                      pushToast({
                        tone: 'info',
                        title: nextMins ? 'Sleep timer set for 30 minutes' : 'Sleep timer turned off',
                      });
                    }}
                    style={{ color: sleepTimerEndAt ? 'var(--accent-primary)' : 'rgba(255,255,255,0.82)' }}
                  >
                    <Moon size={19} />
                  </button>

                  <button
                    type="button"
                    className="sn-transport-icon"
                    aria-label="Open Equalizer"
                    onClick={() => {
                      onClose();
                      navigate('equalizer');
                    }}
                    style={{ color: 'rgba(255,255,255,0.82)' }}
                  >
                    <Sliders size={19} />
                  </button>

                  <button
                    type="button"
                    className="sn-transport-icon"
                    aria-label="Full-screen Lyrics"
                    onClick={() => setSubView('lyrics')}
                    style={{ color: 'rgba(255,255,255,0.82)' }}
                  >
                    <MicVocal size={19} />
                  </button>

                  <button
                    type="button"
                    className="sn-transport-icon"
                    aria-label="Open Queue"
                    onClick={() => setSubView('queue')}
                    style={{ color: 'rgba(255,255,255,0.82)' }}
                  >
                    <ListOrdered size={20} />
                  </button>
                </div>
              </div>

              {/* Spotify-style Inline Synchronized Lyrics Preview Card */}
              {!isLiveStream && (
                <div className="sn-np-lyrics-card">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: 13.5, fontWeight: 700 }}>Lyrics</span>
                    <button
                      type="button"
                      className="sn-chip"
                      style={{ height: 26, fontSize: 11.5, background: 'rgba(255,255,255,0.14)', color: '#FFFFFF' }}
                      onClick={() => setSubView('lyrics')}
                    >
                      Expand
                    </button>
                  </div>
                  {syncedLines.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {syncedLines
                        .slice(Math.max(0, activeLineIdx - 1), Math.max(3, activeLineIdx + 3))
                        .map((line, idx) => {
                          const realIdx = Math.max(0, activeLineIdx - 1) + idx;
                          const active = realIdx === activeLineIdx;
                          return (
                            <div
                              key={`${line.timeMs}-${realIdx}`}
                              style={{
                                fontSize: active ? 17 : 14.5,
                                fontWeight: 700,
                                color: active ? '#FFFFFF' : 'rgba(255,255,255,0.52)',
                              }}
                            >
                              {line.text || '♪'}
                            </div>
                          );
                        })}
                    </div>
                  ) : lyricsRecord?.plainLyrics ? (
                    <p style={{ fontSize: 14, color: 'rgba(255,255,255,0.8)', maxHeight: 84, overflow: 'hidden' }}>
                      {lyricsRecord.plainLyrics}
                    </p>
                  ) : (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <span style={{ fontSize: 13, color: 'rgba(255,255,255,0.68)' }}>
                        Fetch synchronized lyrics from LRCLIB
                      </span>
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={fetchingLyrics}
                        onClick={() => void handleLookupLyrics()}
                      >
                        Load Lyrics
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* Full-Screen Synced Lyrics Sub-View */}
          {subView === 'lyrics' && (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 14, marginTop: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 16, fontWeight: 700 }}>Lyrics</span>
                <div style={{ display: 'flex', gap: 8 }}>
                  {syncedLines.length === 0 && (
                    <Button variant="secondary" size="sm" loading={fetchingLyrics} onClick={() => void handleLookupLyrics()}>
                      Lookup LRCLIB
                    </Button>
                  )}
                  <Button variant="secondary" size="sm" onClick={() => setSubView('player')}>
                    Back to Player
                  </Button>
                </div>
              </div>

              <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14, padding: '8px 0 24px' }}>
                {syncedLines.length > 0 ? (
                  syncedLines.map((line, idx) => {
                    const active = idx === activeLineIdx;
                    return (
                      <button
                        key={`${line.timeMs}-${idx}`}
                        ref={active ? activeLyricRef : undefined}
                        type="button"
                        onClick={() => seek(line.timeMs)}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          textAlign: 'left',
                          fontSize: active ? 23 : 19,
                          fontWeight: 700,
                          lineHeight: 1.35,
                          color: active ? '#FFFFFF' : 'rgba(255,255,255,0.48)',
                        }}
                      >
                        {line.text || '♪'}
                      </button>
                    );
                  })
                ) : lyricsRecord?.plainLyrics ? (
                  <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'var(--font-sans)', fontSize: 17, fontWeight: 600, lineHeight: 1.7, color: '#FFFFFF' }}>
                    {lyricsRecord.plainLyrics}
                  </pre>
                ) : (
                  <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: 14.5 }}>
                    No lyrics stored yet for &ldquo;{currentTrack.title}&rdquo;. Tap Lookup LRCLIB above to search authorized synced lyrics.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Queue Management Sub-View */}
          {subView === 'queue' && (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 12, marginTop: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 16, fontWeight: 700 }}>Queue ({upNext.length} upcoming)</span>
                <Button variant="secondary" size="sm" onClick={() => setSubView('player')}>
                  Done
                </Button>
              </div>

              <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                {upNext.length === 0 ? (
                  <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: 14, paddingTop: 16 }}>
                    No upcoming tracks in queue.
                  </p>
                ) : (
                  upNext.map((t, offset) => {
                    const realIndex = queueIndex >= 0 ? queueIndex + 1 + offset : offset;
                    return (
                      <div
                        key={`${t.id}-${realIndex}`}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          padding: '8px 4px',
                        }}
                      >
                        <button
                          type="button"
                          style={{
                            flex: 1,
                            minWidth: 0,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 10,
                            border: 'none',
                            background: 'transparent',
                            color: '#FFFFFF',
                            textAlign: 'left',
                          }}
                          onClick={() => setQueue(queue, realIndex, true)}
                        >
                          <Artwork src={t.artworkPath} alt={t.title} size={42} sharp />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {t.title}
                            </div>
                            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.7)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {t.artistName}
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          className="sn-transport-icon"
                          aria-label={`Remove ${t.title} from queue`}
                          onClick={() => removeFromQueue(realIndex)}
                          style={{ color: 'rgba(255,255,255,0.72)' }}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
