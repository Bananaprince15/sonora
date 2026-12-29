import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ChevronDown,
  Disc3,
  FastForward,
  Heart,
  ListMusic,
  Moon,
  MoreHorizontal,
  Pause,
  Play,
  Quote,
  Radio,
  Repeat,
  Repeat1,
  Rewind,
  Share2,
  Shuffle,
  Sliders,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { AudioVisualizer } from '@/components/media/AudioVisualizer';
import { RetroCassetteDeck, VinylTurntable } from '@/components/media/HiFiDecks';
import { LyricsView } from '@/components/media/LyricsView';
import { Artwork } from '@/components/media/MediaPrimitives';
import { Badge, Button } from '@/components/ui';
import { androidBridge } from '@/services/androidBridge';
import { useLyricsStore } from '@/stores/lyricsStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import { resolveArtworkSrc } from '@/utils/artwork';
import type { AmbientPalette } from '@/utils/colorExtract';
import { formatDuration } from '@/utils/format';
import { SONORA_SPRING, SONORA_SPRING_SHEET, useMotionSafe } from '@/utils/motion';

interface MobileNowPlayingSheetProps {
  open: boolean;
  palette: AmbientPalette;
  onClose: () => void;
}

type StageMode = 'artwork' | 'vinyl' | 'cassette' | 'lyrics';

const SPEED_OPTIONS = [0.75, 1.0, 1.25, 1.5, 2.0];
const EQ_FREQ_LABELS = ['32', '64', '125', '250', '500', '1K', '2K', '4K', '8K', '16K'];

const QUICK_EQ_PRESETS: { name: string; bands: number[]; bass: number; treble: number }[] = [
  { name: 'Flat', bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], bass: 0, treble: 0 },
  { name: 'Bass Boost', bands: [6, 5, 4, 2, 0, 0, 0, 0, 1, 1], bass: 6, treble: 0 },
  { name: 'Vocal', bands: [-2, -1, 0, 2, 4, 4, 3, 1, 0, -1], bass: 0, treble: 1 },
  { name: 'Electronic', bands: [5, 4, 2, 0, -1, 1, 2, 3, 4, 5], bass: 4, treble: 3 },
  { name: 'Rock', bands: [4, 3, 2, 0, -1, 0, 2, 3, 4, 3], bass: 3, treble: 2 },
  { name: 'Jazz', bands: [2, 2, 1, 2, -1, -1, 0, 1, 2, 3], bass: 1, treble: 2 },
  { name: 'Studio Warmth', bands: [3, 2, 1, 1, 0, 0, -1, 1, 2, 2], bass: 2, treble: 1 },
];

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
    audioQualityLabel,
    shuffle,
    repeatMode,
    playbackSpeed,
    queue,
    queueIndex,
    sleepTimerEndAt,
    eqEnabled,
    eqPresetName,
    eqBandsDb,
    bassBoostDb,
    trebleBoostDb,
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
    setEqState,
  } = usePlayerStore();

  const { coloursFromCover, liteMode, pushToast } = useUiStore();
  const motionSafe = useMotionSafe();

  const [stageMode, setStageMode] = useState<StageMode>('artwork');
  const [queueOpen, setQueueOpen] = useState(false);
  const [soundSheetOpen, setSoundSheetOpen] = useState(false);
  const [optionsMenuOpen, setOptionsMenuOpen] = useState(false);

  const { syncedLines, record: lyricsRecord } = useLyricsStore();

  useEffect(() => {
    androidBridge.setSystemBars('#000000', '#000000');
    if (!open) {
      setQueueOpen(false);
      setSoundSheetOpen(false);
      setOptionsMenuOpen(false);
      setStageMode('artwork');
    }
  }, [open]);

  const activeLineIdx = useMemo(() => {
    if (syncedLines.length === 0) return -1;
    let active = 0;
    for (let i = 0; i < syncedLines.length; i++) {
      if ((syncedLines[i]?.timeMs ?? 0) <= positionMs) active = i;
      else break;
    }
    return active;
  }, [syncedLines, positionMs]);

  const activeLyricText = useMemo(() => {
    if (syncedLines.length > 0 && activeLineIdx >= 0) {
      return syncedLines[activeLineIdx]?.text ?? '';
    }
    if (lyricsRecord?.plainLyrics) {
      const firstLine = lyricsRecord.plainLyrics
        .split('\n')
        .map((s) => s.trim())
        .find((s) => s.length > 0);
      return firstLine ?? '';
    }
    return '';
  }, [syncedLines, activeLineIdx, lyricsRecord]);

  const handleShare = async () => {
    if (!currentTrack) return;
    const text = `${currentTrack.title} — ${currentTrack.artistName}`;
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({ title: currentTrack.title, text });
        return;
      }
      await navigator.clipboard?.writeText(text);
      pushToast({ tone: 'success', title: 'Track info copied' });
    } catch {
      // dismissed
    }
  };

  const cycleSpeed = () => {
    const idx = SPEED_OPTIONS.indexOf(playbackSpeed);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length] ?? 1.0;
    setPlaybackSpeed(next);
    androidBridge.haptic();
    pushToast({ tone: 'info', title: `Playback speed: ${next}x` });
  };

  const isPlaying = status === 'playing';
  const safeDuration = Math.max(0, durationMs);
  const pct = safeDuration > 0 ? Math.min(100, (positionMs / safeDuration) * 100) : 0;
  const remainingMs = Math.max(0, safeDuration - positionMs);
  const upNext = queueIndex >= 0 ? queue.slice(queueIndex + 1) : queue;

  // Live hardware Media3 format telemetry (from Player.Listener.onTracksChanged) with clean fallback
  const liveCodecSpec = useMemo(() => {
    if (audioQualityLabel) return audioQualityLabel;
    if (!currentTrack) return 'AAC · 320 kbps · 44.1 kHz';
    const rawCodec = (currentTrack.codec ?? 'mp3').toUpperCase();
    const codec = rawCodec === 'STREAM' ? 'AAC' : rawCodec;
    const kbps = currentTrack.bitrateKbps ?? 320;
    const khz = currentTrack.sampleRate ? `${(currentTrack.sampleRate / 1000).toFixed(1)} kHz` : '44.1 kHz';
    if (codec === 'FLAC' || codec === 'WAV' || codec === 'ALAC') {
      return `${codec} · Lossless · ${khz}`;
    }
    return `${codec} · ${kbps} kbps · ${khz}`;
  }, [audioQualityLabel, currentTrack]);

  const warmthOn = trebleBoostDb >= 2 && bassBoostDb >= 2;
  const fullArtUrl = resolveArtworkSrc(currentTrack?.artworkPath, 'full');
  const bgTop = coloursFromCover && !liteMode ? palette.primaryHex : '#1C1C1E';
  const bgDeep = coloursFromCover && !liteMode ? palette.deepHex : '#09090B';

  return (
    <AnimatePresence>
      {open && currentTrack && (
        <motion.div
          role="dialog"
          aria-label="Full-screen Now Playing"
          className="sn-np-oled"
          style={{
            backgroundColor: bgDeep,
            backgroundImage: liteMode
              ? undefined
              : `linear-gradient(180deg, ${bgTop} 0%, ${bgDeep} 62%, #0A0808 100%)`,
          }}
          initial={motionSafe ? { opacity: 0, y: 42 } : { opacity: 1 }}
          animate={motionSafe ? { opacity: 1, y: 0 } : { opacity: 1 }}
          exit={motionSafe ? { opacity: 0, y: 52 } : { opacity: 0 }}
          transition={SONORA_SPRING_SHEET}
          drag={motionSafe && !queueOpen && !soundSheetOpen && !optionsMenuOpen && stageMode !== 'lyrics' ? 'y' : false}
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0, bottom: 0.35 }}
          onDragEnd={(_, info) => {
            if (info.offset.y > 110 || info.velocity.y > 600) {
              onClose();
            }
          }}
        >
          {/* Full-Bleed Edge-to-Edge Artwork Dissolving into Dynamic Palette Background (Screenshot 11) */}
          {!queueOpen && stageMode === 'artwork' && (
            <div className="sn-np-oled__bleed-stage">
              <motion.div
                layoutId={motionSafe ? 'sonora-active-artwork' : undefined}
                transition={SONORA_SPRING_SHEET}
                className="sn-np-oled__bleed-art"
                drag={motionSafe ? 'x' : false}
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={0.3}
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
                {fullArtUrl ? (
                  <img src={fullArtUrl} alt={currentTrack.albumTitle} decoding="async" />
                ) : (
                  <div className="sn-np-oled__bleed-fallback">
                    <Disc3 size={78} />
                  </div>
                )}
              </motion.div>
              {/* Seamless bottom dissolve into dominant extracted color */}
              <div
                className="sn-np-oled__bleed-fade"
                aria-hidden="true"
                style={{
                  backgroundImage: `linear-gradient(180deg, rgba(0,0,0,0.18) 0%, rgba(0,0,0,0) 24%, rgba(0,0,0,0) 56%, ${bgDeep} 97%, ${bgDeep} 100%)`,
                }}
              />
            </div>
          )}

          {/* Top Floating Pull Grabber / Collapse Control */}
          <div className="sn-np-oled__top-handle">
            <button
              type="button"
              className="sn-np-oled__grabber-btn"
              aria-label="Collapse Now Playing"
              onClick={onClose}
            >
              <span className="sn-np-oled__grabber-bar" />
            </button>
          </div>

          {queueOpen ? (
            /* Up Next Queue Panel */
            <div className="sn-np-oled__subpanel">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <h3 style={{ fontSize: 20, fontWeight: 700, color: '#FFFFFF' }}>Up Next ({upNext.length})</h3>
                <Button variant="secondary" size="sm" onClick={() => setQueueOpen(false)}>
                  Done
                </Button>
              </div>
              {upNext.length === 0 ? (
                <p style={{ color: 'rgba(255,255,255,0.68)', fontSize: 14 }}>No upcoming tracks in queue.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, overflowY: 'auto' }}>
                  {upNext.map((t, offset) => {
                    const actualIdx = queueIndex + 1 + offset;
                    return (
                      <div key={`${t.id}-${actualIdx}`} className="sn-np-queue-row">
                        <button
                          type="button"
                          className="sn-np-queue-row__main"
                          onClick={() => setQueue(queue, actualIdx, true)}
                        >
                          <Artwork src={t.artworkPath} alt={t.title} size={46} />
                          <div className="sn-lib-row__meta">
                            <span className="sn-lib-row__title" style={{ color: '#FFFFFF' }}>
                              {t.title}
                            </span>
                            <span className="sn-lib-row__sub" style={{ color: 'rgba(255,255,255,0.68)' }}>
                              {t.artistName}
                            </span>
                          </div>
                        </button>
                        <button
                          type="button"
                          className="sn-transport-icon"
                          aria-label={`Remove ${t.title}`}
                          onClick={() => removeFromQueue(actualIdx)}
                          style={{ minWidth: 44, minHeight: 44, color: 'rgba(255,255,255,0.72)' }}
                        >
                          <Trash2 size={17} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : stageMode === 'lyrics' ? (
            /* Full-Screen Synced LRCLIB Lyrics */
            <div className="sn-np-oled__subpanel">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: '#FFFFFF' }}>{currentTrack.title}</div>
                  <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.68)' }}>{currentTrack.artistName}</div>
                </div>
                <button
                  type="button"
                  className="sn-np-glass-circle"
                  aria-label="Back to Artwork"
                  onClick={() => setStageMode('artwork')}
                >
                  <ChevronDown size={20} />
                </button>
              </div>
              <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
                <LyricsView compact />
              </div>
            </div>
          ) : (
            /* Optional Hi-Fi Vinyl / Cassette Deck Stage when switched from bottom bar */
            stageMode !== 'artwork' && (
              <div className="sn-np-oled__deck-wrap">
                {stageMode === 'vinyl' ? (
                  <VinylTurntable
                    title={currentTrack.title}
                    artist={currentTrack.artistName}
                    album={currentTrack.albumTitle}
                    artworkSrc={currentTrack.artworkPath}
                    codecLabel={liveCodecSpec}
                    isPlaying={isPlaying}
                    progressPct={pct}
                  />
                ) : (
                  <RetroCassetteDeck
                    title={currentTrack.title}
                    artist={currentTrack.artistName}
                    album={currentTrack.albumTitle}
                    artworkSrc={currentTrack.artworkPath}
                    codecLabel={liveCodecSpec}
                    isPlaying={isPlaying}
                    progressPct={pct}
                  />
                )}
              </div>
            )
          )}

          {/* Lower Interactive Controls Dock (Always Crisp, Exactly Matching Screenshot 11) */}
          {!queueOpen && stageMode !== 'lyrics' && (
            <div className="sn-np-oled__controls">
              {/* Frosted Glass Track Title Capsule with Heart & ••• Buttons */}
              <div className="sn-np-title-glass">
                <div className="sn-np-title-glass__meta">
                  <h2 className="sn-np-title-glass__title">{currentTrack.title}</h2>
                  <p className="sn-np-title-glass__artist">{currentTrack.artistName}</p>
                </div>
                <div className="sn-np-title-glass__actions">
                  <button
                    type="button"
                    className={`sn-np-glass-circle ${currentTrack.liked ? 'sn-np-glass-circle--liked' : ''}`.trim()}
                    aria-label={currentTrack.liked ? 'Unlike track' : 'Like track'}
                    aria-pressed={currentTrack.liked}
                    onClick={() => {
                      androidBridge.haptic();
                      toggleCurrentTrackLike();
                    }}
                  >
                    <Heart
                      size={19}
                      fill={currentTrack.liked ? '#FFFFFF' : 'none'}
                      strokeWidth={2}
                    />
                  </button>
                  <button
                    type="button"
                    className="sn-np-glass-circle"
                    aria-label="More track options"
                    onClick={() => {
                      androidBridge.haptic();
                      setOptionsMenuOpen(true);
                    }}
                  >
                    <MoreHorizontal size={19} />
                  </button>
                </div>
              </div>

              {/* Active Synced Lyric Line Preview (Tap to open Full Lyrics) + Subtle Audio Reactive Bar */}
              <div className="sn-np-lyric-strip">
                <button
                  type="button"
                  className="sn-np-lyric-strip__btn"
                  onClick={() => {
                    androidBridge.haptic();
                    setStageMode('lyrics');
                  }}
                >
                  {activeLyricText || (isPlaying ? 'Tap for synced lyrics' : currentTrack.albumTitle)}
                </button>
                <div className="sn-np-lyric-strip__viz">
                  <AudioVisualizer height={24} bars={18} />
                </div>
              </div>

              {/* Precision Seek Bar + Elapsed / Live Media3 Codec Pill + Best Pill / Remaining Countdown */}
              <div className="sn-np-seek-block">
                <div className="sn-np-seek">
                  <div className="sn-np-seek__track">
                    <div className="sn-np-seek__fill" style={{ width: `${pct}%` }} />
                    <div className="sn-np-seek__thumb" style={{ left: `${pct}%` }} />
                  </div>
                  <input
                    type="range"
                    className="sn-np-seek__input"
                    aria-label="Seek track position"
                    min={0}
                    max={Math.max(1, safeDuration)}
                    value={Math.min(positionMs, Math.max(1, safeDuration))}
                    onChange={(e) => seek(Number(e.target.value))}
                  />
                </div>

                <div className="sn-np-telemetry-row">
                  <span className="sn-np-time">{formatDuration(positionMs)}</span>

                  <div className="sn-np-telemetry-pills">
                    <span className="sn-np-codec-pill">{liveCodecSpec}</span>
                    <button
                      type="button"
                      className="sn-np-best-pill"
                      onClick={() => {
                        androidBridge.haptic();
                        setSoundSheetOpen(true);
                      }}
                    >
                      <Sparkles size={11} />
                      <span>Best</span>
                    </button>
                  </div>

                  <span className="sn-np-time">-{formatDuration(remainingMs)}</span>
                </div>
              </div>

              {/* Large Translucent Circular Transport Controls Row (Screenshot 11) */}
              <div className="sn-np-transport-row">
                <button
                  type="button"
                  className={`sn-np-transport-edge ${shuffle ? 'sn-np-transport-edge--active' : ''}`.trim()}
                  aria-label="Toggle shuffle"
                  onClick={() => {
                    androidBridge.haptic();
                    toggleShuffle();
                  }}
                >
                  <Shuffle size={22} />
                </button>

                <motion.button
                  type="button"
                  whileTap={motionSafe ? { scale: 0.92 } : undefined}
                  transition={SONORA_SPRING}
                  className="sn-np-circle-btn sn-np-circle-btn--skip"
                  aria-label="Previous track"
                  onClick={() => {
                    androidBridge.haptic();
                    previousTrack();
                  }}
                >
                  <Rewind size={26} fill="#FFFFFF" strokeWidth={0} />
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={motionSafe ? { scale: 0.92 } : undefined}
                  transition={SONORA_SPRING}
                  className="sn-np-circle-btn sn-np-circle-btn--play"
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  onClick={() => {
                    androidBridge.haptic();
                    togglePlayPause();
                  }}
                >
                  {isPlaying ? (
                    <Pause size={32} fill="#FFFFFF" strokeWidth={0} />
                  ) : (
                    <Play size={32} fill="#FFFFFF" strokeWidth={0} style={{ marginLeft: 3 }} />
                  )}
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={motionSafe ? { scale: 0.92 } : undefined}
                  transition={SONORA_SPRING}
                  className="sn-np-circle-btn sn-np-circle-btn--skip"
                  aria-label="Next track"
                  onClick={() => {
                    androidBridge.haptic();
                    nextTrack();
                  }}
                >
                  <FastForward size={26} fill="#FFFFFF" strokeWidth={0} />
                </motion.button>

                <button
                  type="button"
                  className={`sn-np-transport-edge ${repeatMode !== 'off' ? 'sn-np-transport-edge--active' : ''}`.trim()}
                  aria-label={`Repeat mode: ${repeatMode}`}
                  onClick={() => {
                    androidBridge.haptic();
                    cycleRepeat();
                  }}
                >
                  {repeatMode === 'one' ? <Repeat1 size={22} /> : <Repeat size={22} />}
                </button>
              </div>

              {/* Floating Centered Liquid Glass 4-Icon Action Capsule (Screenshot 11 Bottom) */}
              <div className="sn-np-action-capsule" role="toolbar" aria-label="Player tools">
                <button
                  type="button"
                  className="sn-np-action-capsule__btn"
                  aria-label="Open Lyrics"
                  onClick={() => {
                    androidBridge.haptic();
                    setStageMode('lyrics');
                  }}
                >
                  <Quote size={19} fill="currentColor" strokeWidth={0} />
                </button>

                <button
                  type="button"
                  className={`sn-np-action-capsule__btn ${soundSheetOpen || eqEnabled ? 'sn-np-action-capsule__btn--active' : ''}`.trim()}
                  aria-label="Toggle Studio EQ & Sound Sheet"
                  onClick={() => {
                    androidBridge.haptic();
                    setSoundSheetOpen((v) => !v);
                  }}
                >
                  <Sliders size={19} />
                </button>

                <button
                  type="button"
                  className={`sn-np-action-capsule__btn ${stageMode !== 'artwork' ? 'sn-np-action-capsule__btn--active' : ''}`.trim()}
                  aria-label="Cycle Full Cover, Vinyl, and Cassette Deck"
                  onClick={() => {
                    androidBridge.haptic();
                    setStageMode((m) => (m === 'artwork' ? 'vinyl' : m === 'vinyl' ? 'cassette' : 'artwork'));
                  }}
                >
                  <Radio size={19} />
                </button>

                <button
                  type="button"
                  className={`sn-np-action-capsule__btn ${queueOpen ? 'sn-np-action-capsule__btn--active' : ''}`.trim()}
                  aria-label="Open Queue"
                  onClick={() => {
                    androidBridge.haptic();
                    setQueueOpen(true);
                  }}
                >
                  <ListMusic size={19} />
                </button>
              </div>
            </div>
          )}

          {/* Track Options Bottom Sheet (Deck Style, Speed, Sleep Timer, Share) */}
          <AnimatePresence>
            {optionsMenuOpen && (
              <motion.div
                className="sn-sound-modal-backdrop"
                initial={motionSafe ? { opacity: 0 } : undefined}
                animate={{ opacity: 1 }}
                exit={motionSafe ? { opacity: 0 } : undefined}
                onClick={() => setOptionsMenuOpen(false)}
              >
                <motion.div
                  role="dialog"
                  aria-label="Track options"
                  className="sn-sound-sheet sn-sound-sheet--modal"
                  initial={motionSafe ? { opacity: 0, y: 70 } : undefined}
                  animate={{ opacity: 1, y: 0 }}
                  exit={motionSafe ? { opacity: 0, y: 70 } : undefined}
                  transition={SONORA_SPRING_SHEET}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="sn-drawer__grabber" />
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: 16, fontWeight: 700, color: '#FFFFFF' }}>Now Playing Options</span>
                    <button
                      type="button"
                      className="sn-transport-icon"
                      aria-label="Close options"
                      onClick={() => setOptionsMenuOpen(false)}
                      style={{ minWidth: 40, minHeight: 40, color: '#FFFFFF' }}
                    >
                      <X size={19} />
                    </button>
                  </div>

                  <div className="sn-chip-rail">
                    {(['artwork', 'vinyl', 'cassette'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        className={`sn-chip ${stageMode === mode ? 'sn-chip--active' : ''}`.trim()}
                        onClick={() => {
                          setStageMode(mode);
                          setOptionsMenuOpen(false);
                        }}
                      >
                        {mode === 'artwork' ? 'Full Cover' : mode === 'vinyl' ? 'Vinyl Turntable' : 'Cassette Deck'}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    className="sn-drawer__item"
                    onClick={() => {
                      cycleSpeed();
                      setOptionsMenuOpen(false);
                    }}
                  >
                    <Sparkles size={20} style={{ color: 'var(--accent-primary)' }} />
                    <span>Playback speed ({playbackSpeed}x)</span>
                  </button>

                  <button
                    type="button"
                    className="sn-drawer__item"
                    onClick={() => {
                      const nextMin = sleepTimerEndAt ? null : 30;
                      setSleepTimerMinutes(nextMin);
                      pushToast({
                        tone: 'info',
                        title: nextMin ? 'Sleep timer set for 30 min' : 'Sleep timer cleared',
                      });
                      setOptionsMenuOpen(false);
                    }}
                  >
                    <Moon size={20} style={{ color: sleepTimerEndAt ? 'var(--accent-primary)' : '#FFFFFF' }} />
                    <span>{sleepTimerEndAt ? 'Clear sleep timer' : 'Sleep timer (30 min)'}</span>
                  </button>

                  <button
                    type="button"
                    className="sn-drawer__item"
                    onClick={() => {
                      void handleShare();
                      setOptionsMenuOpen(false);
                    }}
                  >
                    <Share2 size={20} />
                    <span>Share song info</span>
                  </button>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Slide-Up Modal Studio Sound & 10-Band EQ Bottom Sheet */}
          <AnimatePresence>
            {soundSheetOpen && (
              <motion.div
                className="sn-sound-modal-backdrop"
                initial={motionSafe ? { opacity: 0 } : undefined}
                animate={{ opacity: 1 }}
                exit={motionSafe ? { opacity: 0 } : undefined}
                onClick={() => setSoundSheetOpen(false)}
              >
                <motion.section
                  role="dialog"
                  aria-label="Studio EQ and Sound Controls"
                  className="sn-sound-sheet sn-sound-sheet--modal"
                  initial={motionSafe ? { opacity: 0, y: 80 } : undefined}
                  animate={{ opacity: 1, y: 0 }}
                  exit={motionSafe ? { opacity: 0, y: 80 } : undefined}
                  transition={SONORA_SPRING_SHEET}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="sn-drawer__grabber" />

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Sliders size={17} style={{ color: 'var(--accent-primary)' }} />
                      <span style={{ fontSize: 16, fontWeight: 700, color: '#FFFFFF' }}>
                        Sound Effects &amp; 10-Band EQ
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Badge tone="accent">{liveCodecSpec}</Badge>
                      <button
                        type="button"
                        className="sn-transport-icon"
                        aria-label="Close Studio Sound sheet"
                        onClick={() => setSoundSheetOpen(false)}
                        style={{ minWidth: 40, minHeight: 40, color: '#FFFFFF' }}
                      >
                        <X size={19} />
                      </button>
                    </div>
                  </div>

                  <div className="sn-chip-rail" role="group" aria-label="EQ Presets">
                    {QUICK_EQ_PRESETS.map((preset) => {
                      const active =
                        (preset.name === 'Flat' && !eqEnabled) ||
                        (eqEnabled && eqPresetName === preset.name);
                      return (
                        <button
                          key={preset.name}
                          type="button"
                          className={`sn-chip ${active ? 'sn-chip--active' : ''}`.trim()}
                          onClick={() => {
                            androidBridge.haptic();
                            setEqState({
                              eqEnabled: preset.name !== 'Flat',
                              eqPresetName: preset.name,
                              eqBandsDb: [...preset.bands],
                              bassBoostDb: preset.bass,
                              trebleBoostDb: preset.treble,
                            });
                          }}
                        >
                          {preset.name}
                        </button>
                      );
                    })}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <label style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <span style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.78)', fontFamily: 'var(--font-mono)' }}>
                        BASS BOOST · {bassBoostDb > 0 ? `+${bassBoostDb} dB` : `${bassBoostDb} dB`}
                      </span>
                      <input
                        type="range"
                        aria-label="Bass boost dB"
                        min={0}
                        max={12}
                        step={1}
                        value={bassBoostDb}
                        onChange={(e) =>
                          setEqState({
                            eqEnabled: true,
                            eqPresetName: 'Custom',
                            bassBoostDb: Number(e.target.value),
                          })
                        }
                        style={{ width: '100%', accentColor: 'var(--accent-primary)' }}
                      />
                    </label>

                    <button
                      type="button"
                      className={`sn-chip ${warmthOn ? 'sn-chip--active' : ''}`.trim()}
                      onClick={() => {
                        androidBridge.haptic();
                        setEqState({
                          eqEnabled: !warmthOn,
                          eqPresetName: warmthOn ? 'Flat' : 'Studio Warmth',
                          bassBoostDb: warmthOn ? 0 : 3,
                          trebleBoostDb: warmthOn ? 0 : 2,
                        });
                      }}
                    >
                      <Sparkles size={14} />
                      <span>Warmth</span>
                    </button>
                  </div>

                  <div className="sn-sound-sheet__bands" aria-label="10-band studio equalizer">
                    {EQ_FREQ_LABELS.map((freq, idx) => (
                      <div key={freq} className="sn-sound-sheet__band">
                        <span className="sn-sound-sheet__db">
                          {(eqBandsDb[idx] ?? 0) > 0 ? `+${eqBandsDb[idx]}` : eqBandsDb[idx] ?? 0}
                        </span>
                        <input
                          type="range"
                          aria-label={`${freq} Hz band`}
                          min={-12}
                          max={12}
                          step={1}
                          value={eqBandsDb[idx] ?? 0}
                          onChange={(e) => {
                            const next = [...eqBandsDb];
                            next[idx] = Number(e.target.value);
                            setEqState({ eqEnabled: true, eqPresetName: 'Custom', eqBandsDb: next });
                          }}
                        />
                        <span>{freq}</span>
                      </div>
                    ))}
                  </div>
                </motion.section>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
