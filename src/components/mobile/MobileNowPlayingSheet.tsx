import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, animate, motion, useMotionValue, useTransform } from 'framer-motion';
import {
  CheckCircle2,
  ChevronDown,
  Disc3,
  Download,
  FastForward,
  GripVertical,
  Languages,
  ListMusic,
  Moon,
  MoreHorizontal,
  Quote,
  RefreshCw,
  Repeat,
  Repeat1,
  Rewind,
  Save,
  Share2,
  Shuffle,
  Sliders,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { ExpandingScrubber } from '@/components/media/ExpandingScrubber';
import { FluidMeshBackground } from '@/components/media/FluidMeshBackground';
import {
  IlluminatedLyricLine,
  type IlluminatedLyricLineHandle,
} from '@/components/media/IlluminatedLyricLine';
import { formatSyncOffsetSec, LyricsSyncBar, LyricsView } from '@/components/media/LyricsView';
import { Artwork } from '@/components/media/MediaPrimitives';
import { AnimatedLikeButton, AnimatedPlayIcon } from '@/components/media/MotionControls';
import { ProgressiveHeroArtwork } from '@/components/media/ProgressiveHeroArtwork';
import { Badge, Button, MarqueeText, Switch } from '@/components/ui';
import { useGyroTilt } from '@/hooks/useGyroTilt';
import { useLivePlaybackClock } from '@/hooks/useLivePlaybackClock';
import { androidBridge } from '@/services/androidBridge';
import { computeLineWordTimings } from '@/services/lyricsService';
import { LYRICS_LANGUAGES } from '@/services/lyricsTranslationService';
import { useLibraryStore } from '@/stores/libraryStore';
import { useLyricsStore } from '@/stores/lyricsStore';
import { useNewYearStore } from '@/stores/newYearStore';
import { useOfflineCacheStore } from '@/stores/offlineCacheStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import { type AmbientPalette, DEFAULT_SONORA_PALETTE } from '@/utils/colorExtract';
import { SONORA_SPRING, SONORA_SPRING_SHEET, useMotionSafe } from '@/utils/motion';

interface MobileNowPlayingSheetProps {
  open: boolean;
  palette: AmbientPalette;
  onClose: () => void;
}

type StageMode = 'artwork' | 'lyrics';
type QueueTab = 'up_next' | 'recent';

const SPEED_OPTIONS = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0];
const EQ_10_LABELS = ['32 Hz', '64 Hz', '125 Hz', '250 Hz', '500 Hz', '1 kHz', '2 kHz', '4 kHz', '8 kHz', '16 kHz'];
const EQ_10_SHORT = ['32', '64', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];

const EQ_10_PRESETS: { name: string; bands: number[]; bass: number; treble: number }[] = [
  { name: 'Flat', bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], bass: 0, treble: 0 },
  { name: 'Acoustic', bands: [2, 2, 1, 0, 1, 1, 2, 3, 2, 1], bass: 1, treble: 1 },
  { name: 'Bass Punch', bands: [5, 4, 3, 1, 0, 0, 1, 1, 1, 0], bass: 4, treble: 0 },
  { name: 'Vocal Clarity', bands: [-2, -1, 0, 1, 3, 4, 3, 2, 0, -1], bass: 0, treble: 1 },
  { name: 'Late Night', bands: [2, 2, 1, 0, 0, 1, 1, 0, -2, -3], bass: 2, treble: -1 },
  { name: 'Electronic', bands: [4, 4, 2, 0, -1, 1, 2, 3, 4, 3], bass: 3, treble: 2 },
];

const SHEET_SPRING = { type: 'spring' as const, stiffness: 320, damping: 30 };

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
    isLossless,
    isHiRes,
    limiterActive,
    usbBitPerfectActive,
    bassEnergy,
    playbackError,
    shuffle,
    repeatMode,
    playbackSpeed,
    queue,
    queueIndex,
    history,
    sleepTimerEndAt,
    sleepTimerMode,
    eqEnabled,
    eqPresetName,
    eqBandsDb,
    bassBoostDb,
    normalizationEnabled,
    togglePlayPause,
    nextTrack,
    previousTrack,
    seek,
    toggleShuffle,
    cycleRepeat,
    setPlaybackSpeed,
    toggleCurrentTrackLike,
    retryCurrentTrack,
    setQueue,
    removeFromQueue,
    reorderQueue,
    clearQueue,
    setSleepTimerMinutes,
    setSleepTimerEndOfTrack,
    setEqState,
    setNormalizationEnabled,
  } = usePlayerStore();

  const { createPlaylist, addTrackToPlaylist } = useLibraryStore();
  const { downloadTrack, isDownloaded } = useOfflineCacheStore();
  const {
    coloursFromCover,
    romaniseLyrics,
    lyricsTranslateEnabled,
    lyricsPronunciationEnabled,
    lyricsTargetLang,
    updateUiPrefs,
    pushToast,
  } = useUiStore();
  const motionSafe = useMotionSafe();

  const [stageMode, setStageMode] = useState<StageMode>('artwork');
  const [queueOpen, setQueueOpen] = useState(false);
  const [queueTab, setQueueTab] = useState<QueueTab>('up_next');
  const [dragQueueIdx, setDragQueueIdx] = useState<number | null>(null);
  const [soundSheetOpen, setSoundSheetOpen] = useState(false);
  const [optionsMenuOpen, setOptionsMenuOpen] = useState(false);
  const [langPickerOpen, setLangPickerOpen] = useState(false);
  const [syncBarOpen, setSyncBarOpen] = useState(false);
  const [errorExpanded, setErrorExpanded] = useState(false);
  const [swipeDir, setSwipeDir] = useState<number>(1);
  const [quickSeekFlash, setQuickSeekFlash] = useState<{ dir: 'back' | 'fwd'; seq: number } | null>(null);
  const lastHeroTapRef = React.useRef<{ time: number; side: 'back' | 'fwd' } | null>(null);
  const quickSeekTimerRef = React.useRef<number | null>(null);
  const inlineLyricRef = React.useRef<IlluminatedLyricLineHandle | null>(null);
  const lastInlineIdxRef = React.useRef<number>(-99);

  const lyricsTranslation = lyricsTranslateEnabled || romaniseLyrics;
  const lyricsPronunciation = lyricsPronunciationEnabled;
  const targetLang = lyricsTargetLang || 'en';

  const gyroTilt = useGyroTilt(
    open && stageMode === 'artwork' && !queueOpen && !soundSheetOpen && !optionsMenuOpen,
    5
  );

  const {
    syncedLines,
    record: lyricsRecord,
    syncOffsetMs,
    adjustSyncOffsetMs,
    resetSyncOffsetMs,
  } = useLyricsStore();

  const sheetY = useMotionValue(0);
  const sheetRadius = useTransform(sheetY, [0, 220], [0, 28]);
  const sheetScale = useTransform(sheetY, [0, 280], [1, 0.94]);
  const backdropOpacity = useTransform(sheetY, [0, 260], [1, 0.2]);

  useEffect(() => {
    androidBridge.setSystemBars('#09090B', '#09090B');
    sheetY.set(0);
    if (!open) {
      setQueueOpen(false);
      setSoundSheetOpen(false);
      setOptionsMenuOpen(false);
      setLangPickerOpen(false);
      setSyncBarOpen(false);
      setStageMode('artwork');
    }
  }, [open, sheetY]);

  useEffect(() => {
    return () => {
      if (quickSeekTimerRef.current !== null) {
        window.clearTimeout(quickSeekTimerRef.current);
      }
    };
  }, []);

  const computedInlineLines = useMemo(
    () => computeLineWordTimings(syncedLines, durationMs || currentTrack?.durationMs || 0),
    [syncedLines, durationMs, currentTrack?.durationMs]
  );

  const resolveInlineIdx = (ms: number): number => {
    if (syncedLines.length === 0) return -1;
    let active = 0;
    for (let i = 0; i < syncedLines.length; i++) {
      if ((syncedLines[i]?.timeMs ?? 0) <= ms) active = i;
      else break;
    }
    return active;
  };

  const [inlineActiveIdx, setInlineActiveIdx] = useState<number>(() =>
    resolveInlineIdx(Math.max(0, positionMs + syncOffsetMs))
  );

  const { getLivePositionMs: getInlineLiveMs } = useLivePlaybackClock({
    active: open && stageMode === 'artwork' && !queueOpen && syncedLines.length > 0,
    syncOffsetMs,
    onFrame: (livePosMs) => {
      const nextIdx = resolveInlineIdx(livePosMs);
      if (nextIdx !== lastInlineIdxRef.current) {
        lastInlineIdxRef.current = nextIdx;
        setInlineActiveIdx(nextIdx);
      }
      inlineLyricRef.current?.updateProgress(livePosMs);
    },
  });

  useEffect(() => {
    const idx = resolveInlineIdx(getInlineLiveMs());
    lastInlineIdxRef.current = idx;
    setInlineActiveIdx(idx);
    inlineLyricRef.current?.updateProgress(getInlineLiveMs());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncedLines, syncOffsetMs]);

  useEffect(() => {
    inlineLyricRef.current?.updateProgress(getInlineLiveMs());
  }, [inlineActiveIdx, computedInlineLines, getInlineLiveMs]);

  const activeComputedInlineLine =
    computedInlineLines.length > 0 && inlineActiveIdx >= 0
      ? computedInlineLines[inlineActiveIdx] ?? null
      : null;

  const activeLyricText = useMemo(() => {
    if (activeComputedInlineLine) {
      return activeComputedInlineLine.text;
    }
    if (lyricsRecord?.plainLyrics) {
      const firstLine = lyricsRecord.plainLyrics
        .split('\n')
        .map((s) => s.trim())
        .find((s) => s.length > 0);
      return firstLine ?? '';
    }
    return '';
  }, [activeComputedInlineLine, lyricsRecord]);

  const [nowTickMs, setNowTickMs] = useState(() => Date.now());

  useEffect(() => {
    if (!open || !sleepTimerEndAt) return;
    setNowTickMs(Date.now());
    const id = window.setInterval(() => setNowTickMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [open, sleepTimerEndAt]);

  const bands10 = useMemo(() => {
    if (eqBandsDb.length === 10) return eqBandsDb;
    if (eqBandsDb.length === 5) {
      const [b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0] = eqBandsDb;
      return [b0, b0, (b0 + b1) / 2, b1, (b1 + b2) / 2, b2, (b2 + b3) / 2, b3, (b3 + b4) / 2, b4];
    }
    return [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }, [eqBandsDb]);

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

  const handleSaveQueueAsPlaylist = async () => {
    if (queue.length === 0) return;
    const pl = await createPlaylist({
      name: `Queue (${new Date().toLocaleDateString()})`,
      description: `${queue.length} tracks saved from queue`,
    });
    if (pl) {
      for (const t of queue) {
        await addTrackToPlaylist(pl.id, t.id);
      }
      pushToast({ tone: 'success', title: `Saved as "${pl.name}"` });
    } else {
      pushToast({
        tone: 'info',
        title: 'Queue saved in memory',
        description: 'Open desktop/local library to persist playlists.',
      });
    }
  };

  const handleSwipeSkip = (offsetX: number, velocityX: number) => {
    if (offsetX < -60 || velocityX < -460) {
      setSwipeDir(1);
      androidBridge.haptic();
      nextTrack();
    } else if (offsetX > 60 || velocityX > 460) {
      setSwipeDir(-1);
      androidBridge.haptic();
      previousTrack();
    }
  };

  const isPlaying = status === 'playing';
  const safeDuration = Math.max(0, durationMs);
  const upNext = queueIndex >= 0 ? queue.slice(queueIndex + 1) : queue;
  const isCurrentCached = currentTrack ? isDownloaded(currentTrack.id) : false;

  // Real-only audio spec badge: show ONLY when ExoPlayer reports actual format or track is local with real codec.
  const verifiedAudioSpec = useMemo<string | null>(() => {
    if (audioQualityLabel && audioQualityLabel.trim().length > 0) return audioQualityLabel.trim();
    if (!currentTrack) return null;
    if (currentTrack.providerId === 'local' && currentTrack.codec) {
      const rawCodec = currentTrack.codec.toUpperCase();
      if (rawCodec === 'STREAM') return null;
      const khz = currentTrack.sampleRate ? `${(currentTrack.sampleRate / 1000).toFixed(1)} kHz` : '';
      const kbps = currentTrack.bitrateKbps ? `${currentTrack.bitrateKbps} kbps` : '';
      if (rawCodec === 'FLAC' || rawCodec === 'WAV' || rawCodec === 'ALAC') {
        return [rawCodec, 'Lossless', khz].filter(Boolean).join(' · ');
      }
      return [rawCodec, kbps, khz].filter(Boolean).join(' · ');
    }
    return null;
  }, [audioQualityLabel, currentTrack]);

  const effectiveHiRes = useMemo(() => {
    if (isHiRes) return true;
    const rawCodec = (currentTrack?.codec ?? '').toUpperCase();
    const isLosslessCodec = rawCodec === 'FLAC' || rawCodec === 'WAV' || rawCodec === 'ALAC';
    return Boolean(isLosslessCodec && (currentTrack?.sampleRate ?? 0) > 48_000);
  }, [isHiRes, currentTrack]);

  const effectiveLossless = useMemo(() => {
    if (isLossless || effectiveHiRes) return true;
    const rawCodec = (currentTrack?.codec ?? '').toUpperCase();
    return rawCodec === 'FLAC' || rawCodec === 'WAV' || rawCodec === 'ALAC';
  }, [isLossless, effectiveHiRes, currentTrack]);

  const sleepStatusLabel = useMemo(() => {
    if (sleepTimerMode === 'end_of_track') return 'End of Track';
    if (!sleepTimerEndAt) return 'Off';
    const remSec = Math.max(0, Math.ceil((sleepTimerEndAt - nowTickMs) / 1000));
    const mins = Math.floor(remSec / 60);
    const secs = remSec % 60;
    return `${mins}:${String(secs).padStart(2, '0')}`;
  }, [sleepTimerMode, sleepTimerEndAt, nowTickMs]);

  const meshPalette = useMemo(
    () => (coloursFromCover ? palette : DEFAULT_SONORA_PALETTE),
    [coloursFromCover, palette]
  );
  const accentColor = coloursFromCover ? palette.vibrantHex : '#0A84FF';
  const bassScale =
    isPlaying && typeof bassEnergy === 'number'
      ? 1 + (Math.max(0, Math.min(1, bassEnergy)) * 2 - 1) * 0.08
      : 1;
  const artShadow = isPlaying
    ? `0 ${Math.round(26 * bassScale)}px ${Math.round(60 * bassScale)}px -12px ${meshPalette.glowRgba}, 0 14px 30px rgba(0, 0, 0, 0.58)`
    : '0 12px 26px -8px rgba(0, 0, 0, 0.48)';

  const handleHeroEdgeTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!currentTrack || stageMode !== 'artwork') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const width = rect.width || (typeof window !== 'undefined' ? window.innerWidth : 360);
    const relX = (e.clientX - rect.left) / Math.max(1, width);
    const side: 'back' | 'fwd' | null = relX < 0.34 ? 'back' : relX > 0.66 ? 'fwd' : null;
    if (!side) {
      lastHeroTapRef.current = null;
      return;
    }
    const now = Date.now();
    const prev = lastHeroTapRef.current;
    if (prev && prev.side === side && now - prev.time < 320) {
      lastHeroTapRef.current = null;
      const delta = side === 'fwd' ? 10_000 : -10_000;
      seek(Math.max(0, Math.min(safeDuration || positionMs + 10_000, positionMs + delta)));
      androidBridge.hapticPattern('double');
      setQuickSeekFlash({ dir: side, seq: now });
      if (quickSeekTimerRef.current !== null) {
        window.clearTimeout(quickSeekTimerRef.current);
      }
      quickSeekTimerRef.current = window.setTimeout(() => {
        setQuickSeekFlash(null);
        quickSeekTimerRef.current = null;
      }, 650);
    } else {
      lastHeroTapRef.current = { time: now, side };
    }
  };

  const canVerticalDrag =
    motionSafe && !queueOpen && !soundSheetOpen && !optionsMenuOpen && stageMode !== 'lyrics';

  return (
    <AnimatePresence>
      {open && currentTrack && (
        <React.Fragment key="sonora-np-fragment">
          <motion.div
            className="sn-np-oled-backdrop"
            aria-hidden="true"
            style={motionSafe ? { opacity: backdropOpacity } : undefined}
            initial={motionSafe ? { opacity: 0 } : undefined}
            animate={motionSafe ? { opacity: 1 } : undefined}
            exit={motionSafe ? { opacity: 0 } : undefined}
            transition={{ duration: 0.25 }}
          />
          <motion.div
            role="dialog"
            aria-label="Full-screen Now Playing"
            className="sn-np-oled sn-np-oled--mesh"
            style={
              {
                '--np-accent': accentColor,
                ...(motionSafe
                  ? {
                      y: sheetY,
                      scale: sheetScale,
                      borderTopLeftRadius: sheetRadius,
                      borderTopRightRadius: sheetRadius,
                    }
                  : undefined),
              } as React.CSSProperties
            }
            initial={motionSafe ? { opacity: 0, y: 56 } : { opacity: 1 }}
            animate={motionSafe ? { opacity: 1, y: 0 } : { opacity: 1 }}
            exit={motionSafe ? { opacity: 0, y: 72 } : { opacity: 0 }}
            transition={SHEET_SPRING}
            drag={canVerticalDrag ? 'y' : false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.42 }}
            dragTransition={{ bounceStiffness: 320, bounceDamping: 30 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 110 || info.velocity.y > 520) {
                onClose();
              } else if (motionSafe) {
                animate(sheetY, 0, SHEET_SPRING);
              }
            }}
          >
            {/* Live Artwork-Driven Fluid Mesh Background (Zero waves, rings, or purple-pink gradients) */}
            <FluidMeshBackground
              palette={meshPalette}
              isPlaying={isPlaying}
              bassEnergy={bassEnergy}
              intensity={stageMode === 'lyrics' ? 'lyrics' : 'player'}
            />

            {/* Top Floating Pull Grabber */}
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
              <div className="sn-np-oled__subpanel">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <h3 style={{ fontSize: 20, fontWeight: 700, color: '#FFFFFF', letterSpacing: '-0.02em' }}>
                    Queue
                  </h3>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {queue.length > 0 && queueTab === 'up_next' && (
                      <>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label="Save queue as playlist"
                          onClick={() => void handleSaveQueueAsPlaylist()}
                        >
                          <Save size={14} />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            clearQueue();
                            setQueueOpen(false);
                          }}
                        >
                          Clear
                        </Button>
                      </>
                    )}
                    <Button variant="secondary" size="sm" onClick={() => setQueueOpen(false)}>
                      Done
                    </Button>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className={`sn-chip ${queueTab === 'up_next' ? 'sn-chip--active' : ''}`.trim()}
                    onClick={() => setQueueTab('up_next')}
                  >
                    Up Next (<span className="sn-tabular">{upNext.length}</span>)
                  </button>
                  <button
                    type="button"
                    className={`sn-chip ${queueTab === 'recent' ? 'sn-chip--active' : ''}`.trim()}
                    onClick={() => setQueueTab('recent')}
                  >
                    Recently Played (<span className="sn-tabular">{history.length}</span>)
                  </button>
                </div>

                {queueTab === 'up_next' ? (
                  upNext.length === 0 ? (
                    <p style={{ color: 'rgba(255,255,255,0.68)', fontSize: 14 }}>
                      No upcoming tracks in queue.
                    </p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, overflowY: 'auto' }}>
                      {upNext.map((t, offset) => {
                        const actualIdx = queueIndex + 1 + offset;
                        return (
                          <motion.div
                            key={`${t.id}-${actualIdx}`}
                            draggable
                            onDragStart={() => setDragQueueIdx(actualIdx)}
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={() => {
                              if (dragQueueIdx !== null && dragQueueIdx !== actualIdx) {
                                reorderQueue(dragQueueIdx, actualIdx);
                              }
                              setDragQueueIdx(null);
                            }}
                            drag={motionSafe ? 'x' : false}
                            dragConstraints={{ left: -120, right: 0 }}
                            dragElastic={0.18}
                            onDragEnd={(_, info) => {
                              if (info.offset.x < -72) {
                                androidBridge.haptic();
                                removeFromQueue(actualIdx);
                              }
                            }}
                            className="sn-np-queue-row"
                          >
                            <span style={{ color: 'rgba(255,255,255,0.45)', paddingLeft: 4, cursor: 'grab' }}>
                              <GripVertical size={16} />
                            </span>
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
                                <span className="sn-lib-row__sub" style={{ color: 'rgba(255,255,255,0.64)' }}>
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
                          </motion.div>
                        );
                      })}
                    </div>
                  )
                ) : history.length === 0 ? (
                  <p style={{ color: 'rgba(255,255,255,0.68)', fontSize: 14 }}>
                    Your recently played tracks will appear here.
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, overflowY: 'auto' }}>
                    {history.map((t, i) => (
                      <div key={`${t.id}-hist-${i}`} className="sn-np-queue-row">
                        <button
                          type="button"
                          className="sn-np-queue-row__main"
                          onClick={() => setQueue([t, ...queue], 0, true)}
                        >
                          <Artwork src={t.artworkPath} alt={t.title} size={46} />
                          <div className="sn-lib-row__meta">
                            <span className="sn-lib-row__title" style={{ color: '#FFFFFF' }}>
                              {t.title}
                            </span>
                            <span className="sn-lib-row__sub" style={{ color: 'rgba(255,255,255,0.64)' }}>
                              {t.artistName}
                            </span>
                          </div>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : stageMode === 'lyrics' ? (
              /* Cinema-Grade Kinetic Synced Lyrics over Live Fluid Mesh */
              <div className="sn-np-oled__subpanel">
                <div className="sn-np-lyrics-mini-header">
                  <div className="sn-np-lyrics-mini-header__art">
                    <Artwork src={currentTrack.artworkPath} alt={currentTrack.title} size={44} />
                  </div>
                  <div className="sn-np-lyrics-mini-header__meta">
                    <MarqueeText
                      text={currentTrack.title}
                      className="sn-np-lyrics-mini-header__title"
                    />
                    <MarqueeText
                      text={currentTrack.artistName}
                      className="sn-np-lyrics-mini-header__artist"
                    />
                  </div>
                  <div className="sn-np-lyrics-mini-header__actions" style={{ position: 'relative' }}>
                    <div className="sn-lyrics-tr-cluster" role="group" aria-label="Lyrics translation controls">
                      <button
                        type="button"
                        className={`sn-lyrics-tr-btn ${lyricsTranslation ? 'sn-lyrics-tr-btn--active' : ''}`.trim()}
                        aria-label="Toggle translation"
                        aria-pressed={lyricsTranslation}
                        onClick={() => {
                          androidBridge.haptic();
                          const next = !lyricsTranslation;
                          updateUiPrefs({ lyricsTranslateEnabled: next, romaniseLyrics: next });
                        }}
                      >
                        <Languages size={14} />
                      </button>
                      <button
                        type="button"
                        className={`sn-lyrics-tr-btn sn-lyrics-tr-btn--compact ${lyricsPronunciation ? 'sn-lyrics-tr-btn--active' : ''}`.trim()}
                        aria-label="Toggle pronunciation"
                        aria-pressed={lyricsPronunciation}
                        onClick={() => {
                          androidBridge.haptic();
                          updateUiPrefs({ lyricsPronunciationEnabled: !lyricsPronunciation });
                        }}
                      >
                        Aa
                      </button>
                      <button
                        type="button"
                        className="sn-lyrics-tr-btn sn-lyrics-tr-btn--compact"
                        aria-haspopup="listbox"
                        aria-expanded={langPickerOpen}
                        aria-label="Select translation language"
                        onClick={() => {
                          androidBridge.haptic();
                          setLangPickerOpen((v) => !v);
                        }}
                      >
                        <span className="sn-tabular">{targetLang.toUpperCase()}</span>
                      </button>
                    </div>
                    {langPickerOpen && (
                      <div className="sn-lyrics-lang-popover" role="listbox" aria-label="Translation languages">
                        {LYRICS_LANGUAGES.map((lang) => {
                          const selected = lang.code === targetLang;
                          return (
                            <button
                              key={lang.code}
                              type="button"
                              role="option"
                              aria-selected={selected}
                              className={`sn-lyrics-lang-option ${selected ? 'sn-lyrics-lang-option--active' : ''}`.trim()}
                              onClick={() => {
                                androidBridge.haptic();
                                updateUiPrefs({
                                  lyricsTargetLang: lang.code,
                                  lyricsTranslateEnabled: true,
                                  romaniseLyrics: true,
                                });
                                setLangPickerOpen(false);
                              }}
                            >
                              <span>{lang.label}</span>
                              <span className="sn-lyrics-lang-option__native">{lang.nativeLabel}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <button
                      type="button"
                      className="sn-np-glass-circle"
                      aria-label={isPlaying ? 'Pause' : 'Play'}
                      onClick={() => {
                        androidBridge.haptic();
                        togglePlayPause();
                      }}
                    >
                      <AnimatedPlayIcon isPlaying={isPlaying} size={18} />
                    </button>
                    <button
                      type="button"
                      className="sn-np-glass-circle"
                      aria-label="Back to Artwork"
                      onClick={() => {
                        androidBridge.haptic();
                        setLangPickerOpen(false);
                        setStageMode('artwork');
                      }}
                    >
                      <ChevronDown size={20} />
                    </button>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingLeft: 4, flexWrap: 'wrap' }}>
                  {lyricsRecord ? (
                    <span className="sn-np-spec-badge">
                      {lyricsRecord.isSynced ? 'Synced' : 'Plain'} · {lyricsRecord.source.toUpperCase()}
                    </span>
                  ) : (
                    <span />
                  )}
                  <button
                    type="button"
                    className={`sn-lyrics-sync-toggle ${syncBarOpen || syncOffsetMs !== 0 ? 'sn-lyrics-sync-toggle--active' : ''}`.trim()}
                    aria-pressed={syncBarOpen}
                    aria-label="Toggle lyrics sync offset adjuster"
                    onClick={() => {
                      androidBridge.haptic();
                      setSyncBarOpen((v) => !v);
                    }}
                  >
                    <span>Sync</span>
                    {syncOffsetMs !== 0 && (
                      <span className="sn-tabular">{formatSyncOffsetSec(syncOffsetMs)}</span>
                    )}
                  </button>
                </div>
                {syncBarOpen && (
                  <div style={{ display: 'flex', justifyContent: 'flex-end', paddingRight: 2 }}>
                    <LyricsSyncBar
                      syncOffsetMs={syncOffsetMs}
                      onAdjust={adjustSyncOffsetMs}
                      onReset={resetSyncOffsetMs}
                    />
                  </div>
                )}
                <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
                  <LyricsView
                    cinematic
                    hideToolbar
                    visible={open && stageMode === 'lyrics'}
                    accentGlowRgba={meshPalette.glowRgba}
                    externalTranslation={lyricsTranslation}
                    externalPronunciation={lyricsPronunciation}
                    externalTargetLang={targetLang}
                  />
                </div>
              </div>
            ) : (
              /* Signature Breathing 18px Rounded-Rect Hero Artwork Stage with Gyro 3D Tilt & Edge Double-Tap Seek */
              <div
                className="sn-np-hero-stage"
                data-hero-stage="true"
                onClick={handleHeroEdgeTap}
                style={{ position: 'relative' }}
              >
                <AnimatePresence>
                  {quickSeekFlash && (
                    <motion.div
                      key={quickSeekFlash.seq}
                      data-quick-seek-badge="true"
                      className={`sn-quick-seek-badge ${quickSeekFlash.dir === 'back' ? 'sn-quick-seek-badge--left' : 'sn-quick-seek-badge--right'}`}
                      initial={motionSafe ? { opacity: 0, scale: 0.9 } : { opacity: 1 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={motionSafe ? { opacity: 0, scale: 0.92 } : { opacity: 0 }}
                      transition={{ duration: 0.16 }}
                    >
                      {quickSeekFlash.dir === 'back' ? (
                        <>
                          <Rewind size={14} fill="#FFFFFF" strokeWidth={0} />
                          <span className="sn-tabular">-10s</span>
                        </>
                      ) : (
                        <>
                          <span className="sn-tabular">+10s</span>
                          <FastForward size={14} fill="#FFFFFF" strokeWidth={0} />
                        </>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>

                <motion.div
                  layoutId={motionSafe ? 'sonora-active-artwork' : undefined}
                  transition={SHEET_SPRING}
                  className={`sn-np-hero-frame ${!isPlaying ? 'sn-np-hero-frame--paused' : ''}`.trim()}
                  data-playing={isPlaying ? 'true' : 'false'}
                  style={{ boxShadow: artShadow }}
                  drag={motionSafe ? 'x' : false}
                  dragConstraints={{ left: 0, right: 0 }}
                  dragElastic={0.28}
                  onDragEnd={(_, info) => handleSwipeSkip(info.offset.x, info.velocity.x)}
                >
                  <div
                    style={{
                      width: '100%',
                      height: '100%',
                      position: 'relative',
                      transform:
                        motionSafe && (gyroTilt.rotateX !== 0 || gyroTilt.rotateY !== 0)
                          ? `perspective(900px) rotateX(${gyroTilt.rotateX}deg) rotateY(${gyroTilt.rotateY}deg)`
                          : undefined,
                      transformStyle: 'preserve-3d',
                      transition: gyroTilt.active ? 'transform 80ms linear' : 'transform 260ms ease-out',
                    }}
                  >
                    <AnimatePresence mode="popLayout" initial={false}>
                      <motion.div
                        key={currentTrack.id}
                        initial={motionSafe ? { opacity: 0, x: swipeDir * 42, scale: 0.94 } : { opacity: 1 }}
                        animate={{ opacity: 1, x: 0, scale: 1 }}
                        exit={motionSafe ? { opacity: 0, x: swipeDir * -42, scale: 0.94 } : { opacity: 0 }}
                        transition={SHEET_SPRING}
                        style={{ width: '100%', height: '100%' }}
                      >
                        <ProgressiveHeroArtwork
                          src={currentTrack.artworkPath}
                          sourceUri={currentTrack.sourceUri}
                          canonicalId={currentTrack.id}
                          title={currentTrack.title}
                          artist={currentTrack.artistName}
                          alt={currentTrack.albumTitle}
                          className="sn-np-hero-frame__img"
                          fallback={
                            <div className="sn-np-hero-frame__fallback">
                              <Disc3 size={78} />
                            </div>
                          }
                        />
                      </motion.div>
                    </AnimatePresence>
                    <div aria-hidden="true" className="sn-hero-specular-edge" />
                    <div
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        inset: 0,
                        pointerEvents: 'none',
                        opacity: gyroTilt.active ? 0.14 : 0.08,
                        backgroundImage: `radial-gradient(circle at ${gyroTilt.sheenX}% ${gyroTilt.sheenY}%, rgba(255,255,255,0.68) 0%, rgba(255,255,255,0) 62%)`,
                      }}
                    />
                  </div>
                </motion.div>
              </div>
            )}

            {/* Lower Interactive Liquid Glass Controls Dock */}
            {!queueOpen && stageMode !== 'lyrics' && (
              <div className="sn-np-oled__controls">
                {/* Frosted Glass Track Title Card — Horizontally Swipeable to Skip */}
                <motion.div
                  className="sn-np-title-glass"
                  initial={motionSafe ? { opacity: 0, y: 14 } : undefined}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...SONORA_SPRING, delay: 0.04 }}
                  drag={motionSafe ? 'x' : false}
                  dragConstraints={{ left: 0, right: 0 }}
                  dragElastic={0.22}
                  onDragEnd={(_, info) => handleSwipeSkip(info.offset.x, info.velocity.x)}
                >
                  <div className="sn-np-title-glass__meta">
                    <MarqueeText
                      as="h2"
                      text={currentTrack.title}
                      className="sn-np-title-glass__title"
                    />
                    <MarqueeText
                      as="p"
                      text={currentTrack.artistName}
                      className="sn-np-title-glass__artist"
                    />
                  </div>
                  <div className="sn-np-title-glass__actions">
                    <AnimatedLikeButton
                      liked={currentTrack.liked}
                      size={19}
                      accentColor={accentColor}
                      ariaLabel={currentTrack.liked ? 'Unlike track' : 'Like track'}
                      className={`sn-np-glass-circle ${currentTrack.liked ? 'sn-np-glass-circle--liked' : ''}`.trim()}
                      onClick={() => {
                        androidBridge.haptic();
                        toggleCurrentTrackLike();
                      }}
                    />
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
                </motion.div>

                {/* Inline Active Synced Lyric Line Preview */}
                <motion.div
                  className="sn-np-lyric-strip"
                  initial={motionSafe ? { opacity: 0, y: 12 } : undefined}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...SONORA_SPRING, delay: 0.08 }}
                >
                  <button
                    type="button"
                    className="sn-np-lyric-strip__btn"
                    onClick={() => {
                      androidBridge.haptic();
                      setStageMode('lyrics');
                    }}
                  >
                    {activeComputedInlineLine ? (
                      <AnimatePresence mode="wait" initial={false}>
                        <motion.span
                          key={`${activeComputedInlineLine.timeMs}-${inlineActiveIdx}`}
                          initial={motionSafe ? { opacity: 0, y: 6 } : { opacity: 1 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={motionSafe ? { opacity: 0, y: -5 } : { opacity: 0 }}
                          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                          style={{ display: 'block', minWidth: 0, overflow: 'hidden' }}
                        >
                          <IlluminatedLyricLine
                            ref={inlineLyricRef}
                            line={activeComputedInlineLine}
                            active
                            compact
                            accentGlowRgba={meshPalette.glowRgba}
                            initialPositionMs={Math.max(0, positionMs + syncOffsetMs)}
                            motionSafe={motionSafe}
                          />
                        </motion.span>
                      </AnimatePresence>
                    ) : (
                      activeLyricText || (isPlaying ? 'Tap for synced lyrics' : currentTrack.albumTitle)
                    )}
                  </button>
                </motion.div>

                {playbackError && (
                  <div
                    role="alert"
                    className="sn-np-error-banner"
                    style={{
                      margin: 0,
                      color: '#FFFFFF',
                      fontSize: 12.5,
                      alignItems: errorExpanded ? 'flex-start' : 'center',
                    }}
                  >
                    <button
                      type="button"
                      aria-expanded={errorExpanded}
                      onClick={() => {
                        androidBridge.haptic();
                        setErrorExpanded((v) => !v);
                      }}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        padding: 0,
                        border: 'none',
                        background: 'transparent',
                        color: '#FFFFFF',
                        fontSize: 12.5,
                        lineHeight: 1.38,
                        textAlign: 'left',
                        cursor: 'pointer',
                        overflow: errorExpanded ? 'visible' : 'hidden',
                        textOverflow: errorExpanded ? 'clip' : 'ellipsis',
                        whiteSpace: errorExpanded ? 'normal' : 'nowrap',
                        wordBreak: errorExpanded ? 'break-word' : 'normal',
                      }}
                    >
                      {playbackError}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        androidBridge.haptic();
                        void retryCurrentTrack();
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        padding: '5px 10px',
                        borderRadius: 10,
                        backgroundColor: '#0A84FF',
                        border: 'none',
                        color: '#FFFFFF',
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                        flexShrink: 0,
                      }}
                    >
                      <RefreshCw size={12} />
                      <span>Retry</span>
                    </button>
                  </div>
                )}

                {/* Expanding Scrubber + Real-Only Audio Spec Badge */}
                <motion.div
                  className="sn-np-seek-block"
                  initial={motionSafe ? { opacity: 0, y: 12 } : undefined}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...SONORA_SPRING, delay: 0.12 }}
                >
                  <ExpandingScrubber
                    positionMs={positionMs}
                    durationMs={safeDuration}
                    onSeek={seek}
                  />

                  <div className="sn-np-telemetry-pills" style={{ minHeight: 26, marginTop: 2, flexWrap: 'wrap' }}>
                    <AnimatePresence>
                      {verifiedAudioSpec && (
                        <motion.span
                          key={verifiedAudioSpec}
                          data-audio-spec-badge="true"
                          className="sn-np-spec-badge sn-tabular"
                          initial={motionSafe ? { opacity: 0, scale: 0.94 } : undefined}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={motionSafe ? { opacity: 0, scale: 0.94 } : undefined}
                          transition={{ duration: 0.22 }}
                        >
                          {verifiedAudioSpec}
                        </motion.span>
                      )}
                    </AnimatePresence>
                    {effectiveHiRes ? (
                      <span
                        data-hires-badge="true"
                        style={{
                          fontSize: 10,
                          fontWeight: 700,
                          letterSpacing: '0.04em',
                          color: '#F5D08A',
                          backgroundColor: 'rgba(245, 208, 138, 0.14)',
                          border: '1px solid rgba(245, 208, 138, 0.34)',
                          borderRadius: 8,
                          padding: '2px 7px',
                        }}
                      >
                        HI-RES
                      </span>
                    ) : effectiveLossless ? (
                      <span
                        data-lossless-badge="true"
                        style={{
                          fontSize: 10,
                          fontWeight: 700,
                          letterSpacing: '0.04em',
                          color: '#64D2FF',
                          backgroundColor: 'rgba(10, 132, 255, 0.16)',
                          border: '1px solid rgba(10, 132, 255, 0.34)',
                          borderRadius: 8,
                          padding: '2px 7px',
                        }}
                      >
                        LOSSLESS
                      </span>
                    ) : null}
                    {usbBitPerfectActive && (
                      <span
                        data-usb-dac-badge="true"
                        style={{
                          fontSize: 10,
                          fontWeight: 700,
                          letterSpacing: '0.03em',
                          color: '#F5D08A',
                          backgroundColor: 'rgba(245, 208, 138, 0.12)',
                          border: '1px solid rgba(245, 208, 138, 0.28)',
                          borderRadius: 8,
                          padding: '2px 7px',
                        }}
                      >
                        USB DAC
                      </span>
                    )}
                    <button
                      type="button"
                      className="sn-np-best-pill"
                      onClick={() => {
                        androidBridge.haptic();
                        setSoundSheetOpen(true);
                      }}
                    >
                      <Sparkles size={11} />
                      <span>EQ</span>
                    </button>
                    <button
                      type="button"
                      className="sn-np-best-pill sn-tabular"
                      aria-label="Sleep timer"
                      onClick={() => {
                        androidBridge.haptic();
                        setOptionsMenuOpen(true);
                      }}
                      style={
                        sleepTimerMode !== 'off'
                          ? { color: '#64D2FF', borderColor: 'rgba(10, 132, 255, 0.38)' }
                          : undefined
                      }
                    >
                      <Moon size={11} />
                      <span>{sleepTimerMode !== 'off' ? sleepStatusLabel : 'Timer'}</span>
                    </button>
                  </div>
                </motion.div>

                {/* Tactile Transport Controls */}
                <motion.div
                  className="sn-np-transport-row"
                  initial={motionSafe ? { opacity: 0, y: 12 } : undefined}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...SONORA_SPRING, delay: 0.16 }}
                >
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
                    whileTap={motionSafe ? { scale: 0.88 } : undefined}
                    transition={SONORA_SPRING}
                    className="sn-np-circle-btn sn-np-circle-btn--skip sn-np-circle-btn--tactile"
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
                    whileTap={motionSafe ? { scale: 0.88 } : undefined}
                    transition={SONORA_SPRING}
                    className="sn-np-circle-btn sn-np-circle-btn--play sn-np-circle-btn--tactile"
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    onClick={() => {
                      androidBridge.haptic();
                      togglePlayPause();
                    }}
                  >
                    <AnimatedPlayIcon isPlaying={isPlaying} size={32} />
                  </motion.button>

                  <motion.button
                    type="button"
                    whileTap={motionSafe ? { scale: 0.88 } : undefined}
                    transition={SONORA_SPRING}
                    className="sn-np-circle-btn sn-np-circle-btn--skip sn-np-circle-btn--tactile"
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
                </motion.div>

                {/* Liquid Glass Action Capsule */}
                <motion.div
                  className="sn-np-action-capsule"
                  role="toolbar"
                  aria-label="Player tools"
                  initial={motionSafe ? { opacity: 0, y: 12 } : undefined}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...SONORA_SPRING, delay: 0.2 }}
                >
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
                    aria-label="Toggle 10-Band EQ & Sound Sheet"
                    onClick={() => {
                      androidBridge.haptic();
                      setSoundSheetOpen((v) => !v);
                    }}
                  >
                    <Sliders size={19} />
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
                </motion.div>
              </div>
            )}

            {/* Track Options Sheet */}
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
                      <span style={{ fontSize: 16, fontWeight: 700, color: '#FFFFFF' }}>
                        Now Playing Options
                      </span>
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

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, color: 'rgba(255,255,255,0.78)' }}>
                        <span>Playback Speed</span>
                        <span className="sn-tabular">{playbackSpeed.toFixed(2).replace(/\.00$/, '.0')}x</span>
                      </div>
                      <input
                        type="range"
                        aria-label="Playback speed"
                        min={0.5}
                        max={2.0}
                        step={0.05}
                        value={playbackSpeed}
                        onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
                        style={{ width: '100%', accentColor: 'var(--np-accent, #0A84FF)' }}
                      />
                      <div className="sn-chip-rail">
                        {SPEED_OPTIONS.map((sp) => (
                          <button
                            key={sp}
                            type="button"
                            className={`sn-chip ${Math.abs(playbackSpeed - sp) < 0.02 ? 'sn-chip--active' : ''}`.trim()}
                            onClick={() => {
                              androidBridge.haptic();
                              setPlaybackSpeed(sp);
                            }}
                          >
                            {sp}x
                          </button>
                        ))}
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, color: 'rgba(255,255,255,0.78)' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <Moon size={14} /> Sleep Timer
                        </span>
                        <span className="sn-tabular">{sleepStatusLabel}</span>
                      </div>
                      <div className="sn-chip-rail" role="group" aria-label="Sleep timer options">
                        <button
                          type="button"
                          className={`sn-chip ${sleepTimerMode === 'off' ? 'sn-chip--active' : ''}`.trim()}
                          onClick={() => {
                            setSleepTimerMinutes(null);
                            pushToast({ tone: 'info', title: 'Sleep timer off' });
                          }}
                        >
                          Off
                        </button>
                        {[15, 30, 45, 60].map((m) => (
                          <button
                            key={m}
                            type="button"
                            className="sn-chip"
                            onClick={() => {
                              setSleepTimerMinutes(m);
                              pushToast({
                                tone: 'info',
                                title: `Sleep timer: ${m === 60 ? '1 hour' : `${m} min`}`,
                              });
                            }}
                          >
                            {m === 60 ? '1h' : `${m}m`}
                          </button>
                        ))}
                        <button
                          type="button"
                          className={`sn-chip ${sleepTimerMode === 'end_of_track' ? 'sn-chip--active' : ''}`.trim()}
                          onClick={() => {
                            const next = sleepTimerMode !== 'end_of_track';
                            setSleepTimerEndOfTrack(next);
                            pushToast({
                              tone: 'info',
                              title: next ? 'Pauses at end of current track' : 'Sleep timer cleared',
                            });
                          }}
                        >
                          End of Track
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="sn-drawer__item"
                      onClick={() => {
                        void downloadTrack(currentTrack).then((res) => {
                          pushToast({ tone: res.ok ? 'success' : 'warning', title: res.message });
                        });
                        setOptionsMenuOpen(false);
                      }}
                    >
                      {isCurrentCached ? (
                        <CheckCircle2 size={20} style={{ color: 'var(--status-success)' }} />
                      ) : (
                        <Download size={20} />
                      )}
                      <span>{isCurrentCached ? 'Saved for offline playback' : 'Download for offline'}</span>
                    </button>

                    <button
                      type="button"
                      className="sn-drawer__item"
                      onClick={() => {
                        androidBridge.haptic();
                        setOptionsMenuOpen(false);
                        useNewYearStore.getState().openDropSheet(currentTrack);
                      }}
                    >
                      <Sparkles size={20} style={{ color: '#F5D08A' }} />
                      <span>Sync for Midnight 2027 Drop</span>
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

            {/* Built-in 10-Band DynamicsProcessing Equalizer Modal */}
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
                    aria-label="10-Band Equalizer and Sound Controls"
                    className="sn-sound-sheet sn-sound-sheet--modal"
                    initial={motionSafe ? { opacity: 0, y: 80 } : undefined}
                    animate={{ opacity: 1, y: 0 }}
                    exit={motionSafe ? { opacity: 0, y: 80 } : undefined}
                    transition={SONORA_SPRING_SHEET}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="sn-drawer__grabber" />

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <Sliders size={17} style={{ color: 'var(--np-accent, #0A84FF)' }} />
                        <span style={{ fontSize: 16, fontWeight: 700, color: '#FFFFFF' }}>
                          10-Band Equalizer
                        </span>
                        {(eqEnabled || limiterActive || bassBoostDb > 0) && (
                          <span
                            data-limiter-badge="true"
                            style={{
                              fontSize: 10,
                              fontWeight: 600,
                              letterSpacing: '0.02em',
                              color: '#64D2FF',
                              backgroundColor: 'rgba(10, 132, 255, 0.14)',
                              border: '1px solid rgba(10, 132, 255, 0.3)',
                              borderRadius: 8,
                              padding: '2px 7px',
                            }}
                          >
                            Limiter Active
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        {verifiedAudioSpec && <Badge tone="accent">{verifiedAudioSpec}</Badge>}
                        <button
                          type="button"
                          className="sn-transport-icon"
                          aria-label="Close Equalizer sheet"
                          onClick={() => setSoundSheetOpen(false)}
                          style={{ minWidth: 40, minHeight: 40, color: '#FFFFFF' }}
                        >
                          <X size={19} />
                        </button>
                      </div>
                    </div>

                    <div className="sn-chip-rail" role="group" aria-label="EQ Presets">
                      {EQ_10_PRESETS.map((preset) => {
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

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <span className="sn-tabular" style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.78)' }}>
                          BASS BOOST · {bassBoostDb > 0 ? `+${bassBoostDb.toFixed(1)} dB` : `${bassBoostDb.toFixed(1)} dB`}
                        </span>
                        <input
                          type="range"
                          aria-label="Bass boost dB"
                          min={0}
                          max={6}
                          step={0.5}
                          value={Math.min(6, Math.max(0, bassBoostDb))}
                          onChange={(e) =>
                            setEqState({
                              eqEnabled: true,
                              eqPresetName: 'Custom',
                              bassBoostDb: Number(e.target.value),
                            })
                          }
                          style={{ width: '100%', accentColor: 'var(--np-accent, #0A84FF)' }}
                        />
                      </label>

                      <Switch
                        label="Volume Normalization (-14 LUFS)"
                        description="Negative-only gain protection; never boosts above 0 dBFS"
                        checked={normalizationEnabled}
                        onChange={setNormalizationEnabled}
                      />
                    </div>

                    <div
                      className="sn-sound-sheet__bands"
                      aria-label="10-band studio equalizer"
                    >
                      {EQ_10_LABELS.map((freq, idx) => {
                        const val = Math.min(8, Math.max(-8, bands10[idx] ?? 0));
                        return (
                          <div key={freq} className="sn-sound-sheet__band">
                            <span className="sn-sound-sheet__db sn-tabular">
                              {val > 0 ? `+${val}` : val}
                            </span>
                            <input
                              type="range"
                              aria-label={`${freq} band`}
                              min={-8}
                              max={8}
                              step={0.5}
                              value={val}
                              onChange={(e) => {
                                const next = [...bands10];
                                next[idx] = Number(e.target.value);
                                setEqState({ eqEnabled: true, eqPresetName: 'Custom', eqBandsDb: next });
                              }}
                            />
                            <span>{EQ_10_SHORT[idx]}</span>
                          </div>
                        );
                      })}
                    </div>
                  </motion.section>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </React.Fragment>
      )}
    </AnimatePresence>
  );
};
