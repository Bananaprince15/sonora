import { useShallow } from 'zustand/react/shallow';
import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Download, Play, Clock, X } from 'lucide-react';
import { FluidMeshBackground } from '@/components/media/FluidMeshBackground';
import { Artwork } from '@/components/media/MediaPrimitives';
import { RollingNumber } from '@/components/ui/RollingNumber';
import { useGyroTilt } from '@/hooks/useGyroTilt';
import { androidBridge } from '@/services/androidBridge';
import { useLibraryStore } from '@/stores/libraryStore';
import { useListeningStatsStore } from '@/stores/listeningStatsStore';
import { useNewYearStore } from '@/stores/newYearStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import { DEFAULT_SONORA_PALETTE, type AmbientPalette } from '@/utils/colorExtract';
import { SONORA_SPRING_SNAPPY, useMotionSafe } from '@/utils/motion';

const REPLAY_PALETTE: AmbientPalette = {
  ...DEFAULT_SONORA_PALETTE,
  dominantHex: '#2C2214',
  darkVibrantHex: '#18140E',
  mutedHex: '#141720',
  vibrantHex: '#F5D08A',
  deepAccentHex: '#0A84FF',
  glowRgba: 'rgba(245, 208, 138, 0.34)',
  meshRgb: [
    [0.96, 0.81, 0.54],
    [0.04, 0.52, 1.0],
    [0.14, 0.14, 0.19],
    [0.24, 0.19, 0.12],
    [0.04, 0.04, 0.05],
  ],
};

function renderShareCardPngDataUrl(summary: {
  totalMinutes: number;
  totalPlays: number;
  likedCount: number;
  topTrackTitle: string;
  topTrackArtist: string;
  topArtists: string[];
}): string | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1920;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createLinearGradient(0, 0, 1080, 1920);
  grad.addColorStop(0, '#09090B');
  grad.addColorStop(0.45, '#17151C');
  grad.addColorStop(1, '#09090B');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1080, 1920);

  const glow = ctx.createRadialGradient(540, 420, 40, 540, 420, 620);
  glow.addColorStop(0, 'rgba(245, 208, 138, 0.28)');
  glow.addColorStop(1, 'rgba(245, 208, 138, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1080, 1200);

  const blueGlow = ctx.createRadialGradient(840, 1460, 40, 840, 1460, 540);
  blueGlow.addColorStop(0, 'rgba(10, 132, 255, 0.24)');
  blueGlow.addColorStop(1, 'rgba(10, 132, 255, 0)');
  ctx.fillStyle = blueGlow;
  ctx.fillRect(0, 800, 1080, 1120);

  // Outer card frame
  ctx.strokeStyle = 'rgba(245, 208, 138, 0.35)';
  ctx.lineWidth = 3;
  ctx.strokeRect(72, 96, 936, 1728);

  ctx.fillStyle = '#F5D08A';
  ctx.font = '700 32px system-ui, -apple-system, sans-serif';
  ctx.fillText('SONORA · 2026 REPLAY', 120, 210);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 84px system-ui, -apple-system, sans-serif';
  ctx.fillText('2026 → 2027', 120, 326);

  ctx.fillStyle = 'rgba(232,236,242,0.72)';
  ctx.font = '500 38px system-ui, -apple-system, sans-serif';
  ctx.fillText('A year built from your real listening history', 120, 398);

  // Primary stat boxes
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  ctx.fillRect(120, 500, 840, 230);
  ctx.fillStyle = '#F5D08A';
  ctx.font = '800 96px system-ui, -apple-system, sans-serif';
  ctx.fillText(`${summary.totalMinutes.toLocaleString()} min`, 164, 622);
  ctx.fillStyle = 'rgba(255,255,255,0.68)';
  ctx.font = '600 34px system-ui, -apple-system, sans-serif';
  ctx.fillText(`${summary.totalPlays.toLocaleString()} plays  ·  ${summary.likedCount.toLocaleString()} liked songs`, 164, 688);

  // Top track
  ctx.fillStyle = 'rgba(255,255,255,0.58)';
  ctx.font = '700 28px system-ui, -apple-system, sans-serif';
  ctx.fillText('#1 TRACK OF 2026', 120, 860);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 58px system-ui, -apple-system, sans-serif';
  ctx.fillText(summary.topTrackTitle.slice(0, 28), 120, 938);
  ctx.fillStyle = '#0A84FF';
  ctx.font = '600 40px system-ui, -apple-system, sans-serif';
  ctx.fillText(summary.topTrackArtist.slice(0, 36), 120, 1002);

  // Top artists
  ctx.fillStyle = 'rgba(255,255,255,0.58)';
  ctx.font = '700 28px system-ui, -apple-system, sans-serif';
  ctx.fillText('TOP ARTISTS', 120, 1140);
  const artists = summary.topArtists.length > 0 ? summary.topArtists : ['Start listening to unlock rankings'];
  artists.slice(0, 5).forEach((name, idx) => {
    ctx.fillStyle = idx === 0 ? '#F5D08A' : '#FFFFFF';
    ctx.font = '700 46px system-ui, -apple-system, sans-serif';
    ctx.fillText(`${idx + 1}. ${name.slice(0, 28)}`, 120, 1226 + idx * 78);
  });

  ctx.fillStyle = 'rgba(232,236,242,0.56)';
  ctx.font = '600 30px system-ui, -apple-system, sans-serif';
  ctx.fillText('SONORA · Ready for Midnight 2027', 120, 1744);

  return canvas.toDataURL('image/png');
}

/**
 * 4-slide swipeable/tappable 2026 Replay story deck powered ONLY by real local/Room stats.
 * Zero fabricated listening numbers.
 */
export const Replay2026Deck: React.FC = () => {
  const { replayDeckOpen, closeReplayDeck } = useNewYearStore();
  const { totalPlays, totalListenedMs, topTracks, topArtists, recentEvents, hydrate } = useListeningStatsStore();
  const { likedSongs } = useLibraryStore();
  const { history, setQueue } = usePlayerStore(
    useShallow((s) => ({ history: s.history, setQueue: s.setQueue }))
  );
  const pushToast = useUiStore((s) => s.pushToast);
  const motionSafe = useMotionSafe();
  const gyro = useGyroTilt(replayDeckOpen, 4);

  const [slideIdx, setSlideIdx] = useState(0);
  const [savingPng, setSavingPng] = useState(false);

  useEffect(() => {
    if (replayDeckOpen) {
      hydrate();
      setSlideIdx(0);
    }
  }, [replayDeckOpen, hydrate]);

  useEffect(() => {
    if (!replayDeckOpen) return;
    const onSaveResult = (evt: Event) => {
      const detail = (evt as CustomEvent<{ ok?: boolean; path?: string; error?: string }>).detail;
      setSavingPng(false);
      if (detail?.ok) {
        pushToast({
          tone: 'success',
          iconKind: 'midnight',
          title: 'Saved to Pictures/Sonora',
          description: 'Your 2026 Replay share card is ready.',
        });
      } else if (detail?.error) {
        pushToast({
          tone: 'error',
          title: 'Could not save share card',
          description: detail.error,
        });
      }
    };
    window.addEventListener('sonora:android-save-image', onSaveResult);
    return () => window.removeEventListener('sonora:android-save-image', onSaveResult);
  }, [replayDeckOpen, pushToast]);

  const realStats = useMemo(() => {
    const minutes = Math.round(totalListenedMs / 60_000);
    const topTrack = topTracks[0] ?? null;
    const artistRows = topArtists.slice(0, 5);
    const hasStats = totalPlays > 0 || topTracks.length > 0 || likedSongs.length > 0 || history.length > 0;
    return {
      minutes,
      totalPlays,
      likedCount: likedSongs.length,
      recentCount: recentEvents.length,
      topTrack,
      artistRows,
      hasStats,
    };
  }, [totalPlays, totalListenedMs, topTracks, topArtists, recentEvents.length, likedSongs.length, history.length]);

  const handleSaveCard = () => {
    androidBridge.haptic();
    const dataUrl = renderShareCardPngDataUrl({
      totalMinutes: realStats.minutes,
      totalPlays: realStats.totalPlays,
      likedCount: realStats.likedCount,
      topTrackTitle: realStats.topTrack?.title ?? 'No tracks played yet',
      topTrackArtist: realStats.topTrack?.artistName ?? 'Keep listening in SONORA',
      topArtists: realStats.artistRows.map((a) => a.artistName),
    });
    if (!dataUrl) {
      pushToast({ tone: 'warning', title: 'Export unavailable in this environment' });
      return;
    }
    const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
    const filename = `sonora-2026-replay-${Date.now()}.png`;
    if (androidBridge.isAndroid()) {
      setSavingPng(true);
      const sent = androidBridge.saveReplayCardPng(`replay-${Date.now()}`, base64, filename);
      if (!sent) {
        setSavingPng(false);
        pushToast({ tone: 'warning', title: 'Native export unavailable' });
      }
      return;
    }
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    pushToast({ tone: 'success', iconKind: 'midnight', title: 'Downloaded 2026 Replay card' });
  };

  const handlePlayTopTrack = () => {
    const t = realStats.topTrack;
    if (!t) return;
    androidBridge.haptic();
    const existing = history.find((h) => h.id === t.trackId) ?? likedSongs.find((l) => l.id === t.trackId);
    if (existing) {
      setQueue([existing as typeof history[number]], 0, true);
      pushToast({ tone: 'info', iconKind: 'midnight', artworkUrl: t.artworkUrl, title: `Playing ${t.title}` });
      return;
    }
    pushToast({ tone: 'info', iconKind: 'midnight', title: `${t.title}`, description: t.artistName });
  };

  return (
    <AnimatePresence>
      {replayDeckOpen && (
        <motion.div
          role="dialog"
          aria-label="2026 Replay Story Deck"
          data-replay-deck="true"
          className="sn-replay-deck"
          initial={motionSafe ? { opacity: 0 } : { opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={motionSafe ? { opacity: 0 } : { opacity: 0 }}
          transition={{ duration: 0.22 }}
        >
          <FluidMeshBackground palette={REPLAY_PALETTE} isPlaying={true} intensity="player" />

          {/* Story progress bar + Close */}
          <div className="sn-replay-deck__top">
            <div className="sn-replay-deck__bars" role="tablist" aria-label="Replay slides">
              {[0, 1, 2, 3].map((i) => (
                <button
                  key={i}
                  type="button"
                  role="tab"
                  aria-selected={slideIdx === i}
                  aria-label={`Slide ${i + 1}`}
                  className="sn-replay-deck__bar"
                  onClick={() => setSlideIdx(i)}
                >
                  <span
                    className={`sn-replay-deck__bar-fill ${i <= slideIdx ? 'sn-replay-deck__bar-fill--done' : ''}`.trim()}
                  />
                </button>
              ))}
            </div>
            <button
              type="button"
              className="sn-np-glass-circle"
              aria-label="Close 2026 Replay"
              onClick={closeReplayDeck}
            >
              <X size={20} />
            </button>
          </div>

          <div className="sn-replay-deck__stage">
            <AnimatePresence mode="wait">
              <motion.div
                key={slideIdx}
                className="sn-replay-slide"
                data-replay-slide={slideIdx}
                initial={motionSafe ? { opacity: 0, x: 28, scale: 0.97 } : { opacity: 1 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={motionSafe ? { opacity: 0, x: -28, scale: 0.97 } : { opacity: 0 }}
                transition={SONORA_SPRING_SNAPPY}
                style={{
                  transform:
                    slideIdx === 0 && motionSafe && (gyro.rotateX !== 0 || gyro.rotateY !== 0)
                      ? `perspective(900px) rotateX(${gyro.rotateX}deg) rotateY(${gyro.rotateY}deg)`
                      : undefined,
                }}
                drag={motionSafe ? 'x' : false}
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={0.2}
                onDragEnd={(_, info) => {
                  if (info.offset.x < -50 && slideIdx < 3) setSlideIdx((n) => n + 1);
                  else if (info.offset.x > 50 && slideIdx > 0) setSlideIdx((n) => n - 1);
                }}
              >
                {slideIdx === 0 && (
                  <>
                    <div className="sn-ny-card__eyebrow">
                      <Clock size={14} style={{ color: '#F5D08A' }} />
                      <span>2026 → 2027</span>
                    </div>
                    <h2 className="sn-replay-slide__headline">Your 2026 in Sound</h2>
                    <div className="sn-replay-stat-pair">
                      <div className="sn-replay-stat-box">
                        <span className="sn-replay-stat-box__val">
                          <RollingNumber value={realStats.minutes} />
                        </span>
                        <span className="sn-replay-stat-box__lbl">MINUTES TRACKED</span>
                      </div>
                      <div className="sn-replay-stat-box">
                        <span className="sn-replay-stat-box__val">
                          <RollingNumber value={realStats.totalPlays} />
                        </span>
                        <span className="sn-replay-stat-box__lbl">TOTAL PLAYS</span>
                      </div>
                    </div>
                    <p className="sn-replay-slide__sub">
                      {realStats.hasStats
                        ? `${realStats.likedCount} liked songs saved in your local SONORA library.`
                        : 'Play songs in SONORA to build your personal 2026 Replay — no placeholder numbers are ever shown.'}
                    </p>
                  </>
                )}

                {slideIdx === 1 && (
                  <>
                    <div className="sn-ny-card__eyebrow">
                      <span>#1 TRACK OF 2026</span>
                    </div>
                    {realStats.topTrack ? (
                      <>
                        <Artwork src={realStats.topTrack.artworkUrl} alt={realStats.topTrack.title} size={184} />
                        <h2 className="sn-replay-slide__title">{realStats.topTrack.title}</h2>
                        <p className="sn-replay-slide__artist">{realStats.topTrack.artistName}</p>
                        <div className="sn-replay-pill-row sn-tabular">
                          <span>{realStats.topTrack.playCount} plays</span>
                          <span>·</span>
                          <span>{Math.max(1, Math.round(realStats.topTrack.totalListenedMs / 60_000))} min</span>
                        </div>
                        <button
                          type="button"
                          className="sn-ny-btn sn-ny-btn--gold"
                          onClick={handlePlayTopTrack}
                        >
                          <Play size={14} fill="currentColor" strokeWidth={0} />
                          <span>Play Preview</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <h2 className="sn-replay-slide__headline">Waiting for your #1</h2>
                        <p className="sn-replay-slide__sub">
                          Your most played song from local Room listening history will appear right here.
                        </p>
                      </>
                    )}
                  </>
                )}

                {slideIdx === 2 && (
                  <>
                    <div className="sn-ny-card__eyebrow">
                      <span>TOP ARTISTS &amp; PULSE</span>
                    </div>
                    <h2 className="sn-replay-slide__headline">Artists who defined the year</h2>
                    {realStats.artistRows.length === 0 ? (
                      <p className="sn-replay-slide__sub">
                        No artist listening history recorded yet. Every track you play is tracked locally on device.
                      </p>
                    ) : (
                      <div className="sn-replay-artist-list">
                        {realStats.artistRows.map((a, idx) => (
                          <div key={a.artistName} className="sn-replay-artist-row">
                            <span className="sn-replay-artist-row__rank sn-tabular">{idx + 1}</span>
                            <Artwork src={a.artworkUrl} alt={a.artistName} size={42} circle fallbackKind="artist" />
                            <div className="sn-replay-artist-row__meta">
                              <span className="sn-replay-artist-row__name">{a.artistName}</span>
                              <span className="sn-replay-artist-row__sub sn-tabular">
                                {a.playCount} plays · {Math.max(1, Math.round(a.totalListenedMs / 60_000))} min
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}

                {slideIdx === 3 && (
                  <>
                    <div className="sn-ny-card__eyebrow">
                      <Clock size={14} style={{ color: '#F5D08A' }} />
                      <span>2026 → 2027 SUMMARY</span>
                    </div>
                    <h2 className="sn-replay-slide__headline">Share your year</h2>
                    <div className="sn-replay-summary-grid sn-tabular">
                      <div>
                        <strong>{realStats.minutes}</strong>
                        <span>Minutes</span>
                      </div>
                      <div>
                        <strong>{realStats.totalPlays}</strong>
                        <span>Plays</span>
                      </div>
                      <div>
                        <strong>{realStats.likedCount}</strong>
                        <span>Liked</span>
                      </div>
                      <div>
                        <strong>{realStats.artistRows.length}</strong>
                        <span>Top Artists</span>
                      </div>
                    </div>
                    <p className="sn-replay-slide__sub">
                      Export a crisp 1080×1920 PNG share card directly to your gallery.
                    </p>
                    <button
                      type="button"
                      className="sn-ny-btn sn-ny-btn--blue"
                      disabled={savingPng}
                      onClick={handleSaveCard}
                    >
                      <Download size={15} />
                      <span>{savingPng ? 'Saving…' : 'Save Share Card (PNG)'}</span>
                    </button>
                  </>
                )}
              </motion.div>
            </AnimatePresence>
          </div>

          <div className="sn-replay-deck__nav">
            <button
              type="button"
              className="sn-ny-btn sn-ny-btn--silver"
              disabled={slideIdx === 0}
              aria-label="Previous slide"
              onClick={() => setSlideIdx((n) => Math.max(0, n - 1))}
            >
              <ChevronLeft size={16} />
              <span>Back</span>
            </button>
            <span className="sn-tabular" style={{ fontSize: 13, color: 'rgba(255,255,255,0.68)' }}>
              {slideIdx + 1} / 4
            </span>
            <button
              type="button"
              className="sn-ny-btn sn-ny-btn--gold"
              aria-label={slideIdx === 3 ? 'Done' : 'Next slide'}
              onClick={() => {
                if (slideIdx < 3) setSlideIdx((n) => n + 1);
                else closeReplayDeck();
              }}
            >
              <span>{slideIdx === 3 ? 'Done' : 'Next'}</span>
              {slideIdx < 3 && <ChevronRight size={16} />}
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
