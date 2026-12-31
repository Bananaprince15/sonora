import { useShallow } from 'zustand/react/shallow';
import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Minus, Play, Plus, Clock, Timer, X } from 'lucide-react';
import { Artwork } from '@/components/media/MediaPrimitives';
import { androidBridge } from '@/services/androidBridge';
import { toDomainTrack, useLibraryStore } from '@/stores/libraryStore';
import { getNextMidnightTargetMs, useNewYearStore } from '@/stores/newYearStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import type { Track } from '@/types/domain';
import { formatDuration } from '@/utils/format';
import { SONORA_SPRING_SHEET, useMotionSafe } from '@/utils/motion';

function formatLocalClock(epochMs: number): string {
  try {
    return new Date(epochMs).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '--:--:--';
  }
}

export const MidnightDropSheet: React.FC = () => {
  const {
    dropSheetOpen,
    dropPreselectedTrack,
    armedDrop,
    closeDropSheet,
    armMidnightDrop,
    disarmMidnightDrop,
    startTest10sCountdown,
  } = useNewYearStore();
  const { currentTrack, queue, history, seek, setTrack } = usePlayerStore(
    useShallow((s) => ({ currentTrack: s.currentTrack, queue: s.queue, history: s.history, seek: s.seek, setTrack: s.setTrack }))
  );
  const likedSongs = useLibraryStore((s) => s.likedSongs);
  const pushToast = useUiStore((s) => s.pushToast);
  const motionSafe = useMotionSafe();

  const candidateTracks = useMemo<Track[]>(() => {
    const seen = new Set<string>();
    const out: Track[] = [];
    const pushUnique = (t?: Track | null) => {
      if (!t || seen.has(t.id)) return;
      seen.add(t.id);
      out.push(t);
    };
    pushUnique(dropPreselectedTrack);
    pushUnique(currentTrack);
    queue.forEach(pushUnique);
    likedSongs.slice(0, 12).forEach((t) => pushUnique(toDomainTrack(t)));
    history.slice(0, 8).forEach(pushUnique);
    return out;
  }, [dropPreselectedTrack, currentTrack, queue, likedSongs, history]);

  const [selectedId, setSelectedId] = useState<string>('');
  const [dropPointMs, setDropPointMs] = useState<number>(45_000);

  const selectedTrack =
    candidateTracks.find((t) => t.id === selectedId) ?? candidateTracks[0] ?? null;
  const maxDurMs = Math.max(30_000, selectedTrack?.durationMs || 180_000);

  useEffect(() => {
    if (!dropSheetOpen) return;
    const initial = dropPreselectedTrack ?? armedDrop?.track ?? currentTrack ?? candidateTracks[0] ?? null;
    if (initial) {
      setSelectedId(initial.id);
      if (armedDrop && armedDrop.track.id === initial.id) {
        setDropPointMs(armedDrop.dropPointMs);
      } else {
        setDropPointMs(Math.min(Math.max(10_000, Math.round((initial.durationMs || 180_000) * 0.25)), Math.max(10_000, (initial.durationMs || 180_000) - 5_000)));
      }
    }
  }, [dropSheetOpen, dropPreselectedTrack, armedDrop, currentTrack, candidateTracks]);

  const targetMidnightMs = getNextMidnightTargetMs();
  const startAtEpochMs = targetMidnightMs - dropPointMs;

  const handlePreviewDrop = () => {
    if (!selectedTrack) return;
    androidBridge.haptic();
    const previewPos = Math.max(0, dropPointMs - 5_000);
    if (currentTrack?.id !== selectedTrack.id) {
      setTrack(selectedTrack, true);
      window.setTimeout(() => seek(previewPos), 280);
    } else {
      seek(previewPos);
    }
    pushToast({
      tone: 'info',
      iconKind: 'midnight',
      artworkUrl: selectedTrack.artworkPath,
      title: 'Previewing beat drop',
      description: `Starting 5s before ${formatDuration(dropPointMs)}`,
    });
  };

  const handleArm = () => {
    if (!selectedTrack) return;
    androidBridge.haptic();
    armMidnightDrop(selectedTrack, dropPointMs, targetMidnightMs);
    pushToast({
      tone: 'success',
      iconKind: 'midnight',
      artworkUrl: selectedTrack.artworkPath,
      title: 'Midnight Drop Armed',
      description: `${selectedTrack.title} · Starts at ${formatLocalClock(startAtEpochMs)}`,
    });
  };

  return (
    <AnimatePresence>
      {dropSheetOpen && (
        <motion.div
          className="sn-sound-modal-backdrop"
          initial={motionSafe ? { opacity: 0 } : undefined}
          animate={{ opacity: 1 }}
          exit={motionSafe ? { opacity: 0 } : undefined}
          onClick={closeDropSheet}
        >
          <motion.section
            role="dialog"
            aria-label="Midnight 2027 Beat-Drop Sync"
            data-midnight-drop-sheet="true"
            className="sn-sound-sheet sn-sound-sheet--modal sn-ny-sheet"
            initial={motionSafe ? { opacity: 0, y: 76 } : undefined}
            animate={{ opacity: 1, y: 0 }}
            exit={motionSafe ? { opacity: 0, y: 76 } : undefined}
            transition={SONORA_SPRING_SHEET}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sn-drawer__grabber" />

            <div className="sn-ny-sheet__header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Clock size={18} style={{ color: '#F5D08A' }} />
                <h2 style={{ fontSize: 18, fontWeight: 700, color: '#FFFFFF', letterSpacing: '-0.02em' }}>
                  Midnight Drop Sync
                </h2>
              </div>
              <button
                type="button"
                className="sn-transport-icon"
                aria-label="Close Midnight Drop sheet"
                onClick={closeDropSheet}
                style={{ minWidth: 44, minHeight: 44, color: '#FFFFFF' }}
              >
                <X size={19} />
              </button>
            </div>

            {candidateTracks.length === 0 ? (
              <p style={{ fontSize: 13.5, color: 'rgba(255,255,255,0.68)' }}>
                Play or like a track first, then return to sync its drop to midnight. You can still test the 10-second celebration below.
              </p>
            ) : (
              <>
                <div className="sn-ny-sheet__track-list" role="listbox" aria-label="Choose drop track">
                  {candidateTracks.slice(0, 8).map((t) => {
                    const active = selectedTrack?.id === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        role="option"
                        aria-selected={active}
                        className={`sn-ny-track-row ${active ? 'sn-ny-track-row--active' : ''}`.trim()}
                        onClick={() => {
                          androidBridge.haptic();
                          setSelectedId(t.id);
                          setDropPointMs(Math.min(dropPointMs, Math.max(5_000, (t.durationMs || 180_000) - 5_000)));
                        }}
                      >
                        <Artwork src={t.artworkPath} alt={t.title} size={40} />
                        <div className="sn-ny-track-row__meta">
                          <span className="sn-ny-track-row__title">{t.title}</span>
                          <span className="sn-ny-track-row__sub">{t.artistName}</span>
                        </div>
                        <span className="sn-tabular" style={{ fontSize: 12, color: 'rgba(255,255,255,0.62)' }}>
                          {formatDuration(t.durationMs)}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="sn-ny-drop-control">
                  <div className="sn-ny-drop-control__top">
                    <span>Beat-drop timestamp</span>
                    <strong className="sn-tabular" style={{ color: '#F5D08A' }}>
                      {formatDuration(dropPointMs)}
                    </strong>
                  </div>
                  <input
                    type="range"
                    aria-label="Drop point timestamp"
                    min={0}
                    max={maxDurMs}
                    step={1000}
                    value={Math.min(dropPointMs, maxDurMs)}
                    onChange={(e) => setDropPointMs(Number(e.target.value))}
                    style={{ width: '100%', accentColor: '#F5D08A' }}
                  />
                  <div className="sn-ny-drop-nudges">
                    <button
                      type="button"
                      className="sn-ny-btn sn-ny-btn--silver"
                      onClick={() => setDropPointMs((v) => Math.max(0, v - 1000))}
                    >
                      <Minus size={14} />
                      <span>1s</span>
                    </button>
                    <button
                      type="button"
                      className="sn-ny-btn sn-ny-btn--silver"
                      onClick={handlePreviewDrop}
                    >
                      <Play size={14} fill="currentColor" strokeWidth={0} />
                      <span>Preview Drop</span>
                    </button>
                    <button
                      type="button"
                      className="sn-ny-btn sn-ny-btn--silver"
                      onClick={() => setDropPointMs((v) => Math.min(maxDurMs, v + 1000))}
                    >
                      <Plus size={14} />
                      <span>1s</span>
                    </button>
                  </div>
                  <div className="sn-ny-start-readout sn-tabular">
                    <Timer size={13} style={{ color: '#F5D08A' }} />
                    <span>Exact local start time: <strong>{formatLocalClock(startAtEpochMs)}</strong></span>
                  </div>
                </div>
              </>
            )}

            <div className="sn-ny-sheet__actions">
              {selectedTrack && (
                <button
                  type="button"
                  className="sn-ny-btn sn-ny-btn--blue"
                  onClick={handleArm}
                >
                  <Timer size={15} />
                  <span>Arm Midnight Drop</span>
                </button>
              )}
              {armedDrop && (
                <button
                  type="button"
                  className="sn-ny-btn sn-ny-btn--silver"
                  onClick={() => {
                    disarmMidnightDrop();
                    pushToast({ tone: 'info', iconKind: 'midnight', title: 'Midnight Drop disarmed' });
                  }}
                >
                  Disarm
                </button>
              )}
              <button
                type="button"
                className="sn-ny-btn sn-ny-btn--gold"
                onClick={() => {
                  androidBridge.haptic();
                  startTest10sCountdown(selectedTrack ?? currentTrack, dropPointMs);
                }}
              >
                <Clock size={15} />
                <span>Test 10s Countdown Now</span>
              </button>
            </div>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
