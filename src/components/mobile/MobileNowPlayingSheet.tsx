import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ChevronDown,
  ListOrdered,
  MicVocal,
  Moon,
  Repeat,
  Repeat1,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Trash2,
} from 'lucide-react';
import { AudioVisualizer } from '@/components/media/AudioVisualizer';
import { LyricsView } from '@/components/media/LyricsView';
import { Artwork } from '@/components/media/MediaPrimitives';
import { AnimatedLikeButton, AnimatedPlayIcon } from '@/components/media/MotionControls';
import { Badge, Button } from '@/components/ui';
import { androidBridge } from '@/services/androidBridge';
import { youtubePlayer } from '@/services/youtubePlayer';
import { useLyricsStore } from '@/stores/lyricsStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { describeTrackSource, isYouTubeTrack, usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import type { AmbientPalette } from '@/utils/colorExtract';
import { formatDuration } from '@/utils/format';
import { SONORA_SPRING, SONORA_SPRING_SHEET, useMotionSafe } from '@/utils/motion';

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
  const pushToast = useUiStore((s) => s.pushToast);
  const motionSafe = useMotionSafe();
  const ytHostRef = useRef<HTMLDivElement | null>(null);

  const [subView, setSubView] = useState<'player' | 'queue' | 'lyrics'>('player');
  const { status: lyricsStatus, record: lyricsRecord, syncedLines } = useLyricsStore();
  const isYtActive = isYouTubeTrack(currentTrack);

  useEffect(() => {
    androidBridge.setSystemBars('#0D0E11', '#0D0E11');
    if (!open) {
      setSubView('player');
      // Per YouTube Terms of Service, keep playback visible: pause when sheet collapses
      if (isYtActive) {
        youtubePlayer.pause();
      }
    }
  }, [open, isYtActive]);

  useEffect(() => {
    if (open && isYtActive && subView === 'player' && ytHostRef.current) {
      youtubePlayer.attachHost(ytHostRef.current);
    }
  }, [open, isYtActive, subView, currentTrack?.id]);

  const activeLineIdx = useMemo(() => {
    if (syncedLines.length === 0) return -1;
    let active = 0;
    for (let i = 0; i < syncedLines.length; i++) {
      if ((syncedLines[i]?.timeMs ?? 0) <= positionMs) active = i;
      else break;
    }
    return active;
  }, [syncedLines, positionMs]);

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
  const sourceBadge = describeTrackSource(currentTrack);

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
              '--np-glow': palette.glowRgba,
              backgroundImage: `linear-gradient(180deg, ${palette.primaryHex} 0%, ${palette.deepHex} 54%, #0D0E11 100%)`,
            } as React.CSSProperties
          }
          initial={motionSafe ? { opacity: 0, y: 40 } : { opacity: 1 }}
          animate={motionSafe ? { opacity: 1, y: 0 } : { opacity: 1 }}
          exit={motionSafe ? { opacity: 0, y: 50 } : { opacity: 0 }}
          transition={SONORA_SPRING_SHEET}
          drag={motionSafe && subView === 'player' ? 'y' : false}
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0, bottom: 0.35 }}
          onDragEnd={(_, info) => {
            if (info.offset.y > 120 || info.velocity.y > 650) {
              onClose();
            }
          }}
        >
          {/* Top Bar (>= 48px touch targets) */}
          <div className="sn-np-sheet__topbar">
            <button
              type="button"
              className="sn-transport-icon"
              aria-label="Collapse Now Playing"
              onClick={onClose}
              style={{ color: '#FFFFFF', minWidth: 48, minHeight: 48 }}
            >
              <ChevronDown size={28} />
            </button>

            <div className="sn-np-sheet__context">
              <span className="sn-np-sheet__eyebrow">
                {isLiveStream ? 'LIVE STREAM' : sourceBadge.label}
              </span>
              <span className="sn-np-sheet__album">{currentTrack.albumTitle}</span>
            </div>

            <button
              type="button"
              className="sn-transport-icon"
              aria-label="Share track"
              onClick={() => void handleShare()}
              style={{ color: '#FFFFFF', minWidth: 48, minHeight: 48 }}
            >
              <Share2 size={21} />
            </button>
          </div>

          {subView === 'player' && (
            <>
              {/* Embedded YouTube Full-Track Stage OR Shared-Element Album Artwork */}
              {isYtActive ? (
                <div className="sn-np-yt-embed" aria-label="Embedded YouTube Full-Track Player">
                  <div ref={ytHostRef} className="sn-np-yt-embed__host" />
                </div>
              ) : (
                <div className="sn-np-sheet__art-stage">
                  <motion.div
                    aria-hidden="true"
                    className={`sn-vinyl-disc ${isPlaying && motionSafe ? 'sn-vinyl-disc--spinning' : ''}`.trim()}
                    animate={
                      motionSafe
                        ? { x: isPlaying ? 34 : 0, opacity: isPlaying ? 0.92 : 0.35 }
                        : { x: 0, opacity: 0 }
                    }
                    transition={SONORA_SPRING_SHEET}
                  >
                    <div className="sn-vinyl-disc__label" />
                  </motion.div>

                  <motion.div
                    layoutId={motionSafe ? 'sonora-active-artwork' : undefined}
                    className="sn-np-sheet__art-card"
                    animate={motionSafe ? { scale: isPlaying ? 1 : 0.94 } : undefined}
                    transition={SONORA_SPRING_SHEET}
                    drag={motionSafe ? 'x' : false}
                    dragConstraints={{ left: 0, right: 0 }}
                    dragElastic={0.36}
                    whileDrag={motionSafe ? { scale: 0.97 } : undefined}
                    onDragEnd={(_, info) => {
                      if (info.offset.x < -64 || info.velocity.x < -480) {
                        androidBridge.haptic();
                        nextTrack();
                      } else if (info.offset.x > 64 || info.velocity.x > 480) {
                        androidBridge.haptic();
                        previousTrack();
                      }
                    }}
                  >
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.div
                        key={currentTrack.id}
                        initial={motionSafe ? { opacity: 0, scale: 0.96 } : undefined}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={motionSafe ? { opacity: 0, scale: 1.03 } : undefined}
                        transition={SONORA_SPRING}
                        style={{ width: '100%', height: '100%' }}
                      >
                        <Artwork
                          src={currentTrack.artworkPath}
                          alt={currentTrack.albumTitle}
                          style={{ width: '100%', height: '100%', borderRadius: 14 }}
                        />
                      </motion.div>
                    </AnimatePresence>
                  </motion.div>
                </div>
              )}

              {/* Title, Artist, Badge & Animated Like Button */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={currentTrack.id}
                    initial={motionSafe ? { opacity: 0, y: 8 } : undefined}
                    animate={{ opacity: 1, y: 0 }}
                    exit={motionSafe ? { opacity: 0, y: -6 } : undefined}
                    transition={SONORA_SPRING}
                    style={{ minWidth: 0, flex: 1 }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {isPlaying && motionSafe && (
                        <span className="sn-eq-bars" aria-hidden="true">
                          <span />
                          <span />
                          <span />
                          <span />
                        </span>
                      )}
                      <h2
                        style={{
                          fontSize: 23,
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
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 3 }}>
                      <button
                        type="button"
                        className="sn-link-btn"
                        style={{ fontSize: 15.5, color: 'var(--text-secondary)' }}
                        onClick={() => {
                          onClose();
                          navigate('artist-detail', {
                            entityId: currentTrack.artistId ?? currentTrack.artistName,
                          });
                        }}
                      >
                        {currentTrack.artistName}
                      </button>
                      {sourceBadge.tone === 'warning' && <Badge tone="warning">{sourceBadge.label}</Badge>}
                    </div>
                  </motion.div>
                </AnimatePresence>

                <AnimatedLikeButton
                  liked={currentTrack.liked}
                  size={26}
                  ariaLabel={currentTrack.liked ? 'Unlike track' : 'Like track'}
                  onClick={toggleCurrentTrackLike}
                  style={{
                    minWidth: 48,
                    minHeight: 48,
                    color: currentTrack.liked ? 'var(--accent-coral)' : '#FFFFFF',
                  }}
                />
              </div>

              {/* Real Audio-Reactive Visualizer (Web Audio FFT on CORS streams + Ambient Wave fallback) */}
              <div style={{ marginTop: 14 }}>
                <AudioVisualizer height={50} bars={30} />
              </div>

              {/* Seek Scrubber */}
              <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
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
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, color: 'rgba(247,248,255,0.75)' }} className="tabular-nums">
                  <span>{formatDuration(positionMs)}</span>
                  <span>{isLiveStream ? 'LIVE' : formatDuration(durationMs)}</span>
                </div>
              </div>

              {/* Main Transport Controls (>= 48px touch targets) */}
              <div className="sn-np-sheet__transport">
                <button
                  type="button"
                  className={`sn-transport-icon ${shuffle ? 'sn-transport-icon--active' : ''}`.trim()}
                  aria-label="Toggle shuffle"
                  onClick={() => {
                    androidBridge.haptic();
                    toggleShuffle();
                  }}
                  style={{ minWidth: 48, minHeight: 48, color: shuffle ? 'var(--accent-coral)' : '#FFFFFF' }}
                >
                  <Shuffle size={23} />
                </button>

                <button
                  type="button"
                  className="sn-transport-icon"
                  aria-label="Previous track"
                  onClick={() => {
                    androidBridge.haptic();
                    previousTrack();
                  }}
                  style={{ minWidth: 52, minHeight: 52, color: '#FFFFFF' }}
                >
                  <SkipBack size={30} fill="currentColor" strokeWidth={0} />
                </button>

                <motion.button
                  type="button"
                  whileTap={motionSafe ? { scale: 0.9 } : undefined}
                  transition={SONORA_SPRING}
                  className="sn-np-play-circle"
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  onClick={() => {
                    androidBridge.haptic();
                    togglePlayPause();
                  }}
                >
                  <AnimatedPlayIcon isPlaying={isPlaying} size={30} />
                </motion.button>

                <button
                  type="button"
                  className="sn-transport-icon"
                  aria-label="Next track"
                  onClick={() => {
                    androidBridge.haptic();
                    nextTrack();
                  }}
                  style={{ minWidth: 52, minHeight: 52, color: '#FFFFFF' }}
                >
                  <SkipForward size={30} fill="currentColor" strokeWidth={0} />
                </button>

                <button
                  type="button"
                  className={`sn-transport-icon ${repeatMode !== 'off' ? 'sn-transport-icon--active' : ''}`.trim()}
                  aria-label={`Repeat mode: ${repeatMode}`}
                  onClick={() => {
                    androidBridge.haptic();
                    cycleRepeat();
                  }}
                  style={{ minWidth: 48, minHeight: 48, color: repeatMode !== 'off' ? 'var(--accent-coral)' : '#FFFFFF' }}
                >
                  {repeatMode === 'one' ? <Repeat1 size={23} /> : <Repeat size={23} />}
                </button>
              </div>

              {/* Bottom Utility Bar: Speed, Sleep Timer, Equalizer, Lyrics, Queue (>= 48px touch targets) */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: 4 }}>
                <button
                  type="button"
                  className="sn-chip"
                  style={{ minHeight: 48, padding: '0 16px', fontSize: 13.5, background: 'rgba(255,255,255,0.12)', color: '#FFFFFF' }}
                  onClick={cycleSpeed}
                >
                  {playbackSpeed}x
                </button>

                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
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
                    style={{ minWidth: 48, minHeight: 48, color: sleepTimerEndAt ? 'var(--accent-coral)' : 'rgba(255,255,255,0.88)' }}
                  >
                    <Moon size={22} />
                  </button>

                  <button
                    type="button"
                    className="sn-transport-icon"
                    aria-label="Open Equalizer"
                    onClick={() => {
                      onClose();
                      navigate('equalizer');
                    }}
                    style={{ minWidth: 48, minHeight: 48, color: 'rgba(255,255,255,0.88)' }}
                  >
                    <Sliders size={22} />
                  </button>

                  <button
                    type="button"
                    className="sn-transport-icon"
                    aria-label="Full-screen Lyrics"
                    onClick={() => setSubView('lyrics')}
                    style={{ minWidth: 48, minHeight: 48, color: 'rgba(255,255,255,0.88)' }}
                  >
                    <MicVocal size={22} />
                  </button>

                  <button
                    type="button"
                    className="sn-transport-icon"
                    aria-label="Open Queue"
                    onClick={() => setSubView('queue')}
                    style={{ minWidth: 48, minHeight: 48, color: 'rgba(255,255,255,0.88)' }}
                  >
                    <ListOrdered size={23} />
                  </button>
                </div>
              </div>

              {/* Auto-Loaded Synchronized Lyrics Preview Card */}
              {!isLiveStream && (
                <div className="sn-np-lyrics-card">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: 15.5, fontWeight: 700 }}>Lyrics</span>
                    <button
                      type="button"
                      className="sn-chip"
                      style={{ minHeight: 48, padding: '0 16px', fontSize: 13, background: 'rgba(255,255,255,0.14)', color: '#FFFFFF' }}
                      onClick={() => setSubView('lyrics')}
                    >
                      {syncedLines.length > 0 || lyricsRecord?.plainLyrics ? 'Expand' : 'Paste / .lrc'}
                    </button>
                  </div>
                  {lyricsStatus === 'loading' && !lyricsRecord ? (
                    <span style={{ fontSize: 14.5, color: 'rgba(247,248,255,0.75)' }}>
                      Searching LRCLIB automatically…
                    </span>
                  ) : syncedLines.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {syncedLines
                        .slice(Math.max(0, activeLineIdx - 1), Math.max(3, activeLineIdx + 3))
                        .map((line, idx) => {
                          const realIdx = Math.max(0, activeLineIdx - 1) + idx;
                          const active = realIdx === activeLineIdx;
                          return (
                            <button
                              key={`${line.timeMs}-${realIdx}`}
                              type="button"
                              onClick={() => seek(line.timeMs)}
                              style={{
                                border: 'none',
                                background: 'transparent',
                                textAlign: 'left',
                                minHeight: 40,
                                padding: '4px 0',
                                fontSize: active ? 19 : 15.5,
                                fontWeight: 700,
                                color: active ? '#FFFFFF' : 'rgba(247,248,255,0.52)',
                              }}
                            >
                              {line.text || '♪'}
                            </button>
                          );
                        })}
                    </div>
                  ) : lyricsRecord?.plainLyrics ? (
                    <p style={{ fontSize: 15, color: 'rgba(247,248,255,0.85)', maxHeight: 88, overflow: 'hidden' }}>
                      {lyricsRecord.plainLyrics}
                    </p>
                  ) : (
                    <span style={{ fontSize: 14.5, color: 'rgba(247,248,255,0.75)' }}>
                      No lyrics found — tap Paste / .lrc to add lyrics
                    </span>
                  )}
                </div>
              )}
            </>
          )}

          {/* Full-Screen Synced Lyrics Sub-View */}
          {subView === 'lyrics' && (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 14, marginTop: 12, minHeight: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 19, fontWeight: 800 }}>Lyrics</span>
                <Button variant="secondary" size="sm" onClick={() => setSubView('player')}>
                  Back to Player
                </Button>
              </div>

              <div style={{ flex: 1, overflowY: 'auto', paddingBottom: 24 }}>
                <LyricsView compact />
              </div>
            </div>
          )}

          {/* Queue Management Sub-View */}
          {subView === 'queue' && (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 12, marginTop: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 19, fontWeight: 800 }}>Queue ({upNext.length} upcoming)</span>
                <Button variant="secondary" size="sm" onClick={() => setSubView('player')}>
                  Done
                </Button>
              </div>

              <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                {upNext.length === 0 ? (
                  <p style={{ color: 'rgba(247,248,255,0.72)', fontSize: 15, paddingTop: 16 }}>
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
                          minHeight: 62,
                          padding: '6px 4px',
                        }}
                      >
                        <button
                          type="button"
                          style={{
                            flex: 1,
                            minWidth: 0,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 12,
                            border: 'none',
                            background: 'transparent',
                            color: '#FFFFFF',
                            textAlign: 'left',
                          }}
                          onClick={() => setQueue(queue, realIndex, true)}
                        >
                          <Artwork src={t.artworkPath} alt={t.title} size={46} sharp />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 15, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {t.title}
                            </div>
                            <div style={{ fontSize: 13, color: 'rgba(247,248,255,0.72)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {t.artistName}
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          className="sn-transport-icon"
                          aria-label={`Remove ${t.title} from queue`}
                          onClick={() => removeFromQueue(realIndex)}
                          style={{ minWidth: 48, minHeight: 48, color: 'rgba(247,248,255,0.76)' }}
                        >
                          <Trash2 size={18} />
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
