import React, { useEffect, useMemo, useState } from 'react';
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
  Sparkles,
  Trash2,
} from 'lucide-react';
import { AudioVisualizer } from '@/components/media/AudioVisualizer';
import { RetroCassetteDeck, VinylTurntable } from '@/components/media/HiFiDecks';
import { LyricsView } from '@/components/media/LyricsView';
import { Artwork } from '@/components/media/MediaPrimitives';
import { AnimatedLikeButton, AnimatedPlayIcon } from '@/components/media/MotionControls';
import { Badge, Button } from '@/components/ui';
import { androidBridge } from '@/services/androidBridge';
import { useLyricsStore } from '@/stores/lyricsStore';
import { describeTrackSource, usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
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

  const pushToast = useUiStore((s) => s.pushToast);
  const motionSafe = useMotionSafe();

  const [stageMode, setStageMode] = useState<StageMode>('artwork');
  const [queueOpen, setQueueOpen] = useState(false);
  const [soundSheetOpen, setSoundSheetOpen] = useState(false);
  const { status: lyricsStatus, record: lyricsRecord, syncedLines } = useLyricsStore();

  useEffect(() => {
    androidBridge.setSystemBars('#0D0E11', '#0D0E11');
    if (!open) {
      setQueueOpen(false);
      setSoundSheetOpen(false);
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

  const handleShare = async () => {
    if (!currentTrack) return;
    const text = `${currentTrack.title} — ${currentTrack.artistName} (${currentTrack.albumTitle})`;
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({ title: currentTrack.title, text });
        return;
      }
      await navigator.clipboard?.writeText(text);
      pushToast({ tone: 'success', title: 'Track info copied' });
    } catch {
      // User dismissed share sheet
    }
  };

  const cycleSpeed = () => {
    const idx = SPEED_OPTIONS.indexOf(playbackSpeed);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length] ?? 1.0;
    setPlaybackSpeed(next);
    androidBridge.haptic();
  };

  const isPlaying = status === 'playing';
  const pct = durationMs > 0 ? Math.min(100, (positionMs / durationMs) * 100) : 0;
  const upNext = queueIndex >= 0 ? queue.slice(queueIndex + 1) : queue;
  const sourceBadge = describeTrackSource(currentTrack);

  const codecSpec = useMemo(() => {
    if (!currentTrack) return 'HI-FI · 320 KBPS';
    const c = (currentTrack.codec ?? 'mp3').toUpperCase();
    if (c === 'FLAC' || c === 'WAV' || c === 'ALAC') return `${c} · LOSSLESS`;
    const kbps = currentTrack.bitrateKbps ?? 320;
    return `${c} · ${kbps} KBPS`;
  }, [currentTrack]);

  const warmthOn = trebleBoostDb >= 2 && bassBoostDb >= 2;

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
          drag={motionSafe && !queueOpen && stageMode !== 'lyrics' ? 'y' : false}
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
              style={{ color: '#FFFFFF', minWidth: 48, minHeight: 48 }}
            >
              <ChevronDown size={28} />
            </button>

            <div className="sn-np-sheet__context">
              <span className="sn-np-sheet__eyebrow">{sourceBadge.label}</span>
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

          {/* 4-Mode Top Pill Switcher: Artwork | Vinyl | Cassette | Lyrics */}
          {!queueOpen && (
            <div className="sn-np-mode-pills" role="tablist" aria-label="Now Playing visual mode">
              {(
                [
                  { id: 'artwork', label: 'Artwork' },
                  { id: 'vinyl', label: 'Vinyl' },
                  { id: 'cassette', label: 'Cassette' },
                  { id: 'lyrics', label: 'Lyrics' },
                ] as { id: StageMode; label: string }[]
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="tab"
                  aria-selected={stageMode === m.id}
                  className={`sn-np-mode-pill ${stageMode === m.id ? 'sn-np-mode-pill--active' : ''}`.trim()}
                  onClick={() => {
                    androidBridge.haptic();
                    setStageMode(m.id);
                  }}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}

          {queueOpen ? (
            /* Up Next Queue Drawer */
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, flex: 1, marginTop: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <h3 style={{ fontSize: 18, fontWeight: 700, color: '#FFFFFF' }}>Up Next ({upNext.length})</h3>
                <Button variant="secondary" size="sm" onClick={() => setQueueOpen(false)}>
                  Back to Player
                </Button>
              </div>

              {upNext.length === 0 ? (
                <p style={{ color: 'rgba(255,255,255,0.68)', fontSize: 14 }}>
                  No upcoming tracks in queue.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {upNext.map((t, offset) => {
                    const actualIdx = queueIndex + 1 + offset;
                    return (
                      <div
                        key={`${t.id}-${actualIdx}`}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 12,
                          padding: '8px 10px',
                          borderRadius: 12,
                          backgroundColor: 'rgba(13, 14, 17, 0.45)',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => setQueue(queue, actualIdx, true)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 12,
                            flex: 1,
                            minWidth: 0,
                            border: 'none',
                            background: 'transparent',
                            textAlign: 'left',
                            padding: 0,
                          }}
                        >
                          <Artwork src={t.artworkPath} alt={t.title} size={46} sharp />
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
            /* Full-Screen Synced Karaoke Lyrics */
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, flex: 1, marginTop: 6 }}>
              <LyricsView compact />
            </div>
          ) : (
            <>
              {/* Dynamic Stage: Artwork | Vinyl Turntable | Retro Cassette Deck */}
              <AnimatePresence mode="wait" initial={false}>
                {stageMode === 'vinyl' ? (
                  <motion.div
                    key="stage-vinyl"
                    initial={motionSafe ? { opacity: 0, scale: 0.94 } : undefined}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={motionSafe ? { opacity: 0, scale: 0.94 } : undefined}
                    transition={SONORA_SPRING}
                  >
                    <VinylTurntable
                      title={currentTrack.title}
                      artist={currentTrack.artistName}
                      album={currentTrack.albumTitle}
                      artworkSrc={currentTrack.artworkPath}
                      codecLabel={codecSpec}
                      isPlaying={isPlaying}
                      progressPct={pct}
                    />
                  </motion.div>
                ) : stageMode === 'cassette' ? (
                  <motion.div
                    key="stage-cassette"
                    initial={motionSafe ? { opacity: 0, scale: 0.94 } : undefined}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={motionSafe ? { opacity: 0, scale: 0.94 } : undefined}
                    transition={SONORA_SPRING}
                  >
                    <RetroCassetteDeck
                      title={currentTrack.title}
                      artist={currentTrack.artistName}
                      album={currentTrack.albumTitle}
                      artworkSrc={currentTrack.artworkPath}
                      codecLabel={codecSpec}
                      isPlaying={isPlaying}
                      progressPct={pct}
                    />
                  </motion.div>
                ) : (
                  <motion.div
                    key="stage-artwork"
                    className="sn-np-sheet__art-stage"
                    initial={motionSafe ? { opacity: 0, scale: 0.96 } : undefined}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={motionSafe ? { opacity: 0, scale: 0.96 } : undefined}
                    transition={SONORA_SPRING}
                  >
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
                      <Artwork
                        src={currentTrack.artworkPath}
                        alt={currentTrack.albumTitle}
                        style={{ width: '100%', height: '100%', borderRadius: 14 }}
                      />
                    </motion.div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Title, Artist, Codec Spec & Like Button */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <div style={{ minWidth: 0, flex: 1 }}>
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
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
                    <span
                      style={{
                        fontSize: 15,
                        color: 'rgba(255,255,255,0.78)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {currentTrack.artistName}
                    </span>
                    <Badge tone="neutral">{codecSpec}</Badge>
                  </div>
                </div>

                <AnimatedLikeButton
                  liked={currentTrack.liked}
                  size={25}
                  ariaLabel={currentTrack.liked ? 'Unlike track' : 'Like track'}
                  onClick={() => {
                    androidBridge.haptic();
                    toggleCurrentTrackLike();
                  }}
                  style={{
                    color: currentTrack.liked ? '#FA2D48' : '#FFFFFF',
                    minWidth: 48,
                    minHeight: 48,
                  }}
                />
              </div>

              {/* 60fps Live FFT Studio Visualizer (tap to switch Spectrum / Waveform / Orbital) */}
              <div style={{ margin: '12px 0 8px' }}>
                <AudioVisualizer height={44} bars={32} />
              </div>

              {/* Seek Bar */}
              <div style={{ margin: '8px 0 6px' }}>
                <div className="sn-slider">
                  <div className="sn-slider__track" style={{ height: 5, backgroundColor: 'rgba(255,255,255,0.22)' }}>
                    <div className="sn-slider__fill" style={{ width: `${pct}%`, backgroundColor: '#FFFFFF' }} />
                    <div
                      className="sn-slider__thumb"
                      style={{ left: `${pct}%`, opacity: 1, width: 14, height: 14, backgroundColor: '#FFFFFF' }}
                    />
                  </div>
                  <input
                    type="range"
                    className="sn-slider__input"
                    aria-label="Seek track position"
                    min={0}
                    max={Math.max(1, durationMs)}
                    value={Math.min(positionMs, Math.max(1, durationMs))}
                    onChange={(e) => seek(Number(e.target.value))}
                    style={{
                      position: 'absolute',
                      inset: 0,
                      width: '100%',
                      height: '100%',
                      opacity: 0,
                      margin: 0,
                      cursor: 'pointer',
                    }}
                  />
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 12,
                    color: 'rgba(255,255,255,0.7)',
                    fontVariantNumeric: 'tabular-nums',
                    marginTop: 6,
                  }}
                >
                  <span>{formatDuration(positionMs)}</span>
                  <span>{formatDuration(durationMs)}</span>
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
                  style={{ color: shuffle ? '#FA2D48' : 'rgba(255,255,255,0.8)', minWidth: 48, minHeight: 48 }}
                >
                  <Shuffle size={22} />
                </button>

                <button
                  type="button"
                  className="sn-transport-icon"
                  aria-label="Previous track"
                  onClick={() => {
                    androidBridge.haptic();
                    previousTrack();
                  }}
                  style={{ color: '#FFFFFF', minWidth: 52, minHeight: 52 }}
                >
                  <SkipBack size={30} fill="currentColor" strokeWidth={0} />
                </button>

                <motion.button
                  type="button"
                  whileTap={motionSafe ? { scale: 0.92 } : undefined}
                  transition={SONORA_SPRING}
                  className="sn-np-play-circle"
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  onClick={() => {
                    androidBridge.haptic();
                    togglePlayPause();
                  }}
                >
                  <AnimatedPlayIcon isPlaying={isPlaying} size={28} />
                </motion.button>

                <button
                  type="button"
                  className="sn-transport-icon"
                  aria-label="Next track"
                  onClick={() => {
                    androidBridge.haptic();
                    nextTrack();
                  }}
                  style={{ color: '#FFFFFF', minWidth: 52, minHeight: 52 }}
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
                  style={{ color: repeatMode !== 'off' ? '#FA2D48' : 'rgba(255,255,255,0.8)', minWidth: 48, minHeight: 48 }}
                >
                  {repeatMode === 'one' ? <Repeat1 size={22} /> : <Repeat size={22} />}
                </button>
              </div>

              {/* Secondary Utility Row: Speed | Sleep | Studio EQ Sheet | Lyrics | Queue */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
                <button
                  type="button"
                  className="sn-chip"
                  onClick={cycleSpeed}
                  style={{
                    minHeight: 40,
                    backgroundColor: 'rgba(255,255,255,0.12)',
                    color: '#FFFFFF',
                    borderColor: 'rgba(255,255,255,0.14)',
                  }}
                >
                  {playbackSpeed}x
                </button>

                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <button
                    type="button"
                    className="sn-transport-icon"
                    aria-label="Sleep timer"
                    onClick={() => {
                      const nextMin = sleepTimerEndAt ? null : 30;
                      setSleepTimerMinutes(nextMin);
                      pushToast({
                        tone: 'info',
                        title: nextMin ? 'Sleep timer set for 30 min' : 'Sleep timer cleared',
                      });
                    }}
                    style={{
                      color: sleepTimerEndAt ? '#FA2D48' : 'rgba(255,255,255,0.84)',
                      minWidth: 48,
                      minHeight: 48,
                    }}
                  >
                    <Moon size={20} />
                  </button>

                  <button
                    type="button"
                    className="sn-transport-icon"
                    aria-label="Toggle Studio EQ & Sound Sheet"
                    onClick={() => {
                      androidBridge.haptic();
                      setSoundSheetOpen((v) => !v);
                    }}
                    style={{
                      color: soundSheetOpen || eqEnabled ? '#FA2D48' : 'rgba(255,255,255,0.84)',
                      minWidth: 48,
                      minHeight: 48,
                    }}
                  >
                    <Sliders size={20} />
                  </button>

                  <button
                    type="button"
                    className="sn-transport-icon"
                    aria-label="Open Lyrics"
                    onClick={() => setStageMode('lyrics')}
                    style={{ color: 'rgba(255,255,255,0.84)', minWidth: 48, minHeight: 48 }}
                  >
                    <MicVocal size={20} />
                  </button>

                  <button
                    type="button"
                    className="sn-transport-icon"
                    aria-label="Open Queue"
                    onClick={() => setQueueOpen(true)}
                    style={{ color: 'rgba(255,255,255,0.84)', minWidth: 48, minHeight: 48 }}
                  >
                    <ListOrdered size={20} />
                  </button>
                </div>
              </div>

              {/* 1-Tap Studio EQ & Sound Sheet */}
              <AnimatePresence>
                {soundSheetOpen && (
                  <motion.section
                    className="sn-sound-sheet"
                    aria-label="Studio EQ and Sound Controls"
                    initial={motionSafe ? { opacity: 0, y: 12 } : undefined}
                    animate={{ opacity: 1, y: 0 }}
                    exit={motionSafe ? { opacity: 0, y: 10 } : undefined}
                    transition={SONORA_SPRING}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Sliders size={16} style={{ color: '#FA2D48' }} />
                        <span style={{ fontSize: 14, fontWeight: 700, color: '#FFFFFF' }}>Studio Sound &amp; EQ</span>
                      </div>
                      <Badge tone="accent">{codecSpec}</Badge>
                    </div>

                    {/* Preset Strip */}
                    <div className="sn-chip-rail" role="group" aria-label="EQ Presets">
                      {QUICK_EQ_PRESETS.map((preset) => {
                        const active = eqEnabled && eqPresetName === preset.name;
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

                    {/* Bass Boost + Spatial/Warmth Controls */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <label style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.75)', fontFamily: 'var(--font-mono)' }}>
                          BASS BOOST: {bassBoostDb > 0 ? `+${bassBoostDb} dB` : `${bassBoostDb} dB`}
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={12}
                          step={1}
                          value={bassBoostDb}
                          onChange={(e) =>
                            setEqState({ eqEnabled: true, eqPresetName: 'Custom', bassBoostDb: Number(e.target.value) })
                          }
                          style={{ width: '100%', accentColor: '#FA2D48' }}
                        />
                      </label>

                      <button
                        type="button"
                        className={`sn-chip ${warmthOn ? 'sn-chip--active' : ''}`.trim()}
                        onClick={() => {
                          androidBridge.haptic();
                          setEqState({
                            eqEnabled: true,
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

                    {/* 10-Band Interactive Equalizer */}
                    <div className="sn-sound-sheet__bands" aria-label="10-band studio equalizer">
                      {EQ_FREQ_LABELS.map((freq, idx) => (
                        <div key={freq} className="sn-sound-sheet__band">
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
                )}
              </AnimatePresence>

              {/* Inline Synced Lyrics Preview Card */}
              <div className="sn-np-lyrics-card">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: 14, fontWeight: 700, color: '#FFFFFF' }}>Lyrics</span>
                  <Button variant="secondary" size="sm" onClick={() => setStageMode('lyrics')}>
                    {syncedLines.length > 0 || lyricsRecord?.plainLyrics ? 'Full Screen' : 'Paste / .lrc'}
                  </Button>
                </div>

                {lyricsStatus === 'loading' ? (
                  <p style={{ fontSize: 13.5, color: 'rgba(255,255,255,0.68)' }}>Loading synchronized lyrics…</p>
                ) : syncedLines.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {syncedLines
                      .slice(Math.max(0, activeLineIdx - 1), Math.max(0, activeLineIdx - 1) + 4)
                      .map((line, i) => {
                        const actual = Math.max(0, activeLineIdx - 1) + i;
                        return (
                          <p
                            key={`${line.timeMs}-${i}`}
                            onClick={() => seek(line.timeMs)}
                            style={{
                              fontSize: actual === activeLineIdx ? 17 : 14.5,
                              fontWeight: actual === activeLineIdx ? 700 : 500,
                              color: actual === activeLineIdx ? '#FFFFFF' : 'rgba(255,255,255,0.52)',
                              cursor: 'pointer',
                            }}
                          >
                            {line.text}
                          </p>
                        );
                      })}
                  </div>
                ) : lyricsRecord?.plainLyrics ? (
                  <p
                    style={{
                      fontSize: 14,
                      color: 'rgba(255,255,255,0.82)',
                      whiteSpace: 'pre-line',
                      maxHeight: 100,
                      overflow: 'hidden',
                    }}
                  >
                    {lyricsRecord.plainLyrics}
                  </p>
                ) : (
                  <p style={{ fontSize: 13.5, color: 'rgba(255,255,255,0.62)' }}>
                    No lyrics found — tap Paste / .lrc to add lyrics
                  </p>
                )}
              </div>
            </>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
