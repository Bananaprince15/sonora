import { useShallow } from 'zustand/react/shallow';
import React, { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Infinity as InfinityIcon,
  ListEnd,
  Loader2,
  Plus,
  Repeat,
  Repeat1,
  Save,
  Shuffle,
  Trash2,
} from 'lucide-react';
import { Artwork } from '@/components/media/MediaPrimitives';
import { AnimatedPlayIcon } from '@/components/media/MotionControls';
import { SegmentedControl, TactileButton } from '@/components/settings/SettingsPrimitives';
import { MarqueeText } from '@/components/ui';
import { androidBridge } from '@/services/androidBridge';
import { useLibraryStore } from '@/stores/libraryStore';
import { useListeningStatsStore } from '@/stores/listeningStatsStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import type { Track } from '@/types/domain';
import { formatDuration } from '@/utils/format';
import { useMotionSafe } from '@/utils/motion';

type QueueTab = 'up_next' | 'history';

const QUEUE_TABS: readonly { value: QueueTab; label: string }[] = [
  { value: 'up_next', label: 'Up Next' },
  { value: 'history', label: 'History' },
];

const ROW_HEIGHT_EST = 68;

export interface QueueSheetProps {
  open: boolean;
  verifiedAudioSpec: string | null;
  onClose: () => void;
}

const QueueRow = React.memo<{
  track: import('@/types/domain').Track;
  onPlay: () => void;
  onAdd: () => void;
}>(({ track, onPlay, onAdd }) => (
  <div className="sn-queue-row">
    <button
      type="button"
      className="sn-np-queue-row__main"
      onClick={onPlay}
    >
      <Artwork src={track.artworkPath} alt={track.title} size={46} />
      <div className="sn-lib-row__meta">
        <span className="sn-lib-row__title" style={{ color: '#FFFFFF' }}>
          {track.title}
        </span>
        <span className="sn-lib-row__sub" style={{ color: 'rgba(255,255,255,0.62)' }}>
          {track.artistName}
        </span>
      </div>
    </button>
    <button
      type="button"
      className="sn-queue-requeue-btn"
      aria-label={`Queue ${track.title}`}
      onClick={onAdd}
    >
      <Plus size={16} />
    </button>
  </div>
));
QueueRow.displayName = 'QueueRow';

export const QueueSheet: React.FC<QueueSheetProps> = React.memo(({
  open,
  verifiedAudioSpec,
  onClose,
}) => {
  const { currentTrack, status, queue, queueIndex, autoplayTrackIds, autoplayLoading, history, shuffle, repeatMode, togglePlayPause, toggleShuffle, cycleRepeat, setQueue, addToQueue, removeFromQueue, reorderQueue, promoteToPlayNext, clearUpcomingQueue, restoreUpcomingQueue } = usePlayerStore(
    useShallow((s) => ({ currentTrack: s.currentTrack, status: s.status, queue: s.queue, queueIndex: s.queueIndex, autoplayTrackIds: s.autoplayTrackIds, autoplayLoading: s.autoplayLoading, history: s.history, shuffle: s.shuffle, repeatMode: s.repeatMode, togglePlayPause: s.togglePlayPause, toggleShuffle: s.toggleShuffle, cycleRepeat: s.cycleRepeat, setQueue: s.setQueue, addToQueue: s.addToQueue, removeFromQueue: s.removeFromQueue, reorderQueue: s.reorderQueue, promoteToPlayNext: s.promoteToPlayNext, clearUpcomingQueue: s.clearUpcomingQueue, restoreUpcomingQueue: s.restoreUpcomingQueue }))
  );
  const { createPlaylist, addTrackToPlaylist, likedSongs } = useLibraryStore(
    useShallow((s) => ({
      createPlaylist: s.createPlaylist,
      addTrackToPlaylist: s.addTrackToPlaylist,
      likedSongs: s.likedSongs,
    }))
  );
  const recentEvents = useListeningStatsStore((s) => s.recentEvents);
  const { autoplaySimilar, updateUiPrefs, pushToast } = useUiStore(
    useShallow((s) => ({
      autoplaySimilar: s.autoplaySimilar,
      updateUiPrefs: s.updateUiPrefs,
      pushToast: s.pushToast,
    }))
  );
  const motionSafe = useMotionSafe();

  const [queueTab, setQueueTab] = useState<QueueTab>('up_next');
  const [saveOpen, setSaveOpen] = useState(false);
  const [playlistName, setPlaylistName] = useState('');
  const [savingPlaylist, setSavingPlaylist] = useState(false);

  // Pointer drag-to-reorder state (zero-stutter GPU translateY displacement)
  const [dragState, setDragState] = useState<{
    fromOffset: number;
    hoverOffset: number;
    deltaY: number;
  } | null>(null);
  const dragStartYRef = useRef<number>(0);
  const htmlDragIdxRef = useRef<number | null>(null);

  // Track horizontal swipe offset label feedback
  const [swipeHint, setSwipeHint] = useState<Record<number, 'left' | 'right' | null>>({});

  const isPlaying = status === 'playing';
  const upNext = useMemo(
    () => (queueIndex >= 0 ? queue.slice(queueIndex + 1) : queue),
    [queue, queueIndex]
  );

  const autoplayIdSet = useMemo(() => new Set(autoplayTrackIds), [autoplayTrackIds]);
  const firstAutoplayOffset = useMemo(
    () => upNext.findIndex((t) => autoplayIdSet.has(t.id)),
    [upNext, autoplayIdSet]
  );

  const remainingDurationMs = useMemo(
    () => upNext.reduce((sum, t) => sum + Math.max(0, t.durationMs || 0), 0),
    [upNext]
  );
  const remainingMins = Math.max(0, Math.round(remainingDurationMs / 60_000));

  const mergedHistory = useMemo<Track[]>(() => {
    const out: Track[] = [];
    const seen = new Set<string>();
    for (const t of history) {
      if (!t.id || seen.has(t.id)) continue;
      seen.add(t.id);
      out.push(t);
    }
    for (const ev of recentEvents) {
      if (!ev.trackId || seen.has(ev.trackId)) continue;
      seen.add(ev.trackId);
      out.push({
        id: ev.trackId,
        providerId: ev.trackId.startsWith('content://') || ev.trackId.startsWith('local:') ? 'local' : 'remote_api',
        title: ev.title,
        artistName: ev.artistName,
        albumTitle: ev.albumTitle || 'Single',
        discNumber: 1,
        durationMs: ev.durationListenedMs || 0,
        artworkPath: ev.artworkUrl ?? null,
        sourceUri: ev.trackId,
        liked: false,
        playCount: 1,
        dateAdded: new Date(ev.playedAtMs || Date.now()).toISOString(),
      });
    }
    return out.slice(0, 60);
  }, [history, recentEvents]);

  const handleClearUpcoming = () => {
    if (upNext.length === 0) return;
    androidBridge.triggerHaptic('confirm');
    const removed = clearUpcomingQueue();
    if (removed.length > 0) {
      pushToast({
        tone: 'info',
        iconKind: 'queue',
        title: 'Cleared Queue',
        description: `${removed.length} upcoming track${removed.length === 1 ? '' : 's'} removed`,
        durationMs: 4000,
        actionLabel: 'Undo',
        onAction: () => {
          restoreUpcomingQueue(removed);
        },
      });
    }
  };

  const handleShuffleLikedSongs = () => {
    if (likedSongs.length === 0) {
      androidBridge.triggerHaptic('reject');
      pushToast({ tone: 'info', title: 'No Liked Songs yet', description: 'Tap the heart on songs you love first.' });
      return;
    }
    androidBridge.triggerHaptic('confirm');
    const existing = new Set(queue.map((t) => t.id));
    const candidates = likedSongs.filter((t) => !existing.has(t.id));
    const pool = [...(candidates.length > 0 ? candidates : likedSongs)];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = pool[i]!;
      pool[i] = pool[j]!;
      pool[j] = tmp;
    }
    let added = 0;
    for (const item of pool.slice(0, 15)) {
      addToQueue({
        id: item.id,
        providerId: item.providerId || 'remote_api',
        title: item.title,
        artistName: item.artistName,
        albumTitle: item.albumTitle || 'Single',
        discNumber: item.discNumber ?? 1,
        durationMs: item.durationMs || 0,
        artworkPath: item.artworkPath ?? null,
        sourceUri: item.sourceUri || item.id,
        liked: true,
        playCount: item.playCount ?? 0,
        dateAdded: item.dateAdded || new Date().toISOString(),
      });
      added += 1;
    }
    pushToast({
      tone: 'success',
      iconKind: 'queue',
      title: `Added ${added} Liked Song${added === 1 ? '' : 's'}`,
      description: 'Playing seamlessly after current track',
    });
  };

  const handleSaveQueue = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = playlistName.trim() || `Queue (${new Date().toLocaleDateString()})`;
    if (queue.length === 0) return;
    setSavingPlaylist(true);
    try {
      const pl = await createPlaylist({
        name,
        description: `${queue.length} tracks saved from queue`,
      });
      if (pl) {
        for (const t of queue) {
          await addTrackToPlaylist(pl.id, t.id);
        }
        setSaveOpen(false);
        setPlaylistName('');
        pushToast({
          tone: 'success',
          iconKind: 'queue',
          title: `Saved "${pl.name}"`,
          description: `${queue.length} tracks added to Library`,
        });
      }
    } finally {
      setSavingPlaylist(false);
    }
  };

  const handlePointerHandleDown = (e: React.PointerEvent<HTMLButtonElement>, offset: number) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragStartYRef.current = e.clientY;
    androidBridge.triggerHaptic('heavy');
    setDragState({ fromOffset: offset, hoverOffset: offset, deltaY: 0 });
  };

  const handlePointerHandleMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragState) return;
    const dy = e.clientY - dragStartYRef.current;
    const rawShift = Math.round(dy / ROW_HEIGHT_EST);
    const nextHover = Math.max(0, Math.min(upNext.length - 1, dragState.fromOffset + rawShift));
    if (nextHover !== dragState.hoverOffset) {
      androidBridge.haptic();
    }
    setDragState({ fromOffset: dragState.fromOffset, hoverOffset: nextHover, deltaY: dy });
  };

  const handlePointerHandleUp = () => {
    if (!dragState) return;
    const baseIdx = queueIndex >= 0 ? queueIndex + 1 : 0;
    if (dragState.fromOffset !== dragState.hoverOffset) {
      reorderQueue(baseIdx + dragState.fromOffset, baseIdx + dragState.hoverOffset);
    }
    setDragState(null);
  };

  const computeRowShiftY = (offset: number): number => {
    if (!dragState) return 0;
    const { fromOffset, hoverOffset, deltaY } = dragState;
    if (offset === fromOffset) return deltaY;
    if (fromOffset < hoverOffset && offset > fromOffset && offset <= hoverOffset) {
      return -ROW_HEIGHT_EST;
    }
    if (fromOffset > hoverOffset && offset >= hoverOffset && offset < fromOffset) {
      return ROW_HEIGHT_EST;
    }
    return 0;
  };

  const repeatLabel = repeatMode === 'one' ? 'One' : repeatMode === 'all' ? 'All' : 'Off';

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="sonora-queue-overlay"
          role="dialog"
          aria-label="Playback Queue"
          className="sn-queue-sheet"
          initial={motionSafe ? { opacity: 0, y: '100%' } : { opacity: 1 }}
          animate={motionSafe ? { opacity: 1, y: 0 } : { opacity: 1 }}
          exit={motionSafe ? { opacity: 0, y: '100%' } : { opacity: 0 }}
          transition={
            motionSafe
              ? { duration: 0.34, ease: [0.32, 1.12, 0.36, 1] }
              : { duration: 0.1 }
          }
          drag={motionSafe && !dragState ? 'y' : false}
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0, bottom: 0.38 }}
          onDragEnd={(_, info) => {
            if (info.offset.y > 90 || info.velocity.y > 460) {
              onClose();
            }
          }}
        >
          {/* Top Drag Handle */}
          <div className="sn-queue-sheet__grabber-wrap">
            <button
              type="button"
              className="sn-np-oled__grabber-btn"
              aria-label="Close Queue"
              onClick={onClose}
            >
              <span className="sn-np-oled__grabber-bar" />
            </button>
          </div>

          {/* Sticky Now Playing Header */}
          {currentTrack && (
            <div className="sn-queue-np-card" data-queue-now-playing="true">
              <div className="sn-queue-np-card__art">
                <Artwork src={currentTrack.artworkPath} alt={currentTrack.title} size={48} />
              </div>
              <div className="sn-queue-np-card__meta">
                <MarqueeText text={currentTrack.title} className="sn-queue-np-card__title" />
                <div className="sn-queue-np-card__sub-row">
                  <span className="sn-queue-np-card__artist">{currentTrack.artistName}</span>
                  {verifiedAudioSpec && (
                    <span className="sn-queue-codec-tag sn-tabular">{verifiedAudioSpec}</span>
                  )}
                </div>
              </div>
              <button
                type="button"
                className="sn-queue-np-play-btn"
                aria-label={isPlaying ? 'Pause' : 'Play'}
                onClick={() => {
                  androidBridge.haptic();
                  togglePlayPause();
                }}
              >
                <AnimatedPlayIcon isPlaying={isPlaying} size={18} />
              </button>
            </div>
          )}

          {/* Segmented Switcher + 4-Button Utility Bar */}
          <div className="sn-queue-controls">
            <SegmentedControl<QueueTab>
              ariaLabel="Queue view"
              options={QUEUE_TABS}
              value={queueTab}
              onChange={setQueueTab}
              tone="neutral"
            />

            <div className="sn-queue-util-bar" role="toolbar" aria-label="Queue controls">
              <button
                type="button"
                className={`sn-queue-util-btn ${shuffle ? 'sn-queue-util-btn--active' : ''}`.trim()}
                aria-pressed={shuffle}
                aria-label="Shuffle"
                onClick={() => {
                  androidBridge.haptic();
                  toggleShuffle();
                }}
              >
                <Shuffle size={15} />
                <span>Shuffle</span>
              </button>
              <button
                type="button"
                className={`sn-queue-util-btn ${repeatMode !== 'off' ? 'sn-queue-util-btn--active' : ''}`.trim()}
                aria-pressed={repeatMode !== 'off'}
                aria-label={`Repeat: ${repeatLabel}`}
                onClick={() => {
                  androidBridge.haptic();
                  cycleRepeat();
                }}
              >
                {repeatMode === 'one' ? <Repeat1 size={15} /> : <Repeat size={15} />}
                <span>{repeatLabel}</span>
              </button>
              <button
                type="button"
                className={`sn-queue-util-btn ${autoplaySimilar ? 'sn-queue-util-btn--active' : ''}`.trim()}
                aria-pressed={autoplaySimilar}
                aria-label="Autoplay similar tracks"
                onClick={() => {
                  androidBridge.haptic();
                  updateUiPrefs({ autoplaySimilar: !autoplaySimilar });
                }}
              >
                <InfinityIcon size={16} />
                <span>Autoplay</span>
              </button>
              <button
                type="button"
                className="sn-queue-util-btn"
                aria-label="Clear upcoming queue"
                disabled={upNext.length === 0}
                onClick={handleClearUpcoming}
              >
                <Trash2 size={15} />
                <span>Clear</span>
              </button>
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="sn-queue-scroll">
            {queueTab === 'up_next' ? (
              <>
                <div className="sn-queue-summary-row sn-tabular">
                  <span>
                    {upNext.length} {upNext.length === 1 ? 'song' : 'songs'}
                    {remainingMins > 0 ? ` · ${remainingMins} min left` : ''}
                  </span>
                  {autoplayLoading && (
                    <span className="sn-queue-loading-tag">
                      <Loader2 size={12} className="sn-spin" />
                      Finding similar…
                    </span>
                  )}
                </div>

                {upNext.length === 0 ? (
                  <div className="sn-queue-empty-card" data-queue-empty="true">
                    <div className="sn-queue-empty-card__title">Nothing queued next</div>
                    <div className="sn-queue-empty-card__desc">
                      Keep the music flowing automatically or queue your saved favorites in place.
                    </div>
                    <div className="sn-queue-empty-card__actions">
                      <TactileButton
                        variant={autoplaySimilar ? 'glass' : 'primary'}
                        size="sm"
                        leftIcon={<InfinityIcon size={15} />}
                        onClick={() => {
                          updateUiPrefs({ autoplaySimilar: !autoplaySimilar });
                          pushToast({
                            tone: 'info',
                            title: !autoplaySimilar ? 'Autoplay ∞ turned on' : 'Autoplay ∞ paused',
                          });
                        }}
                      >
                        {autoplaySimilar ? 'Autoplay ∞ Active' : 'Turn On Autoplay ∞'}
                      </TactileButton>
                      <TactileButton
                        variant="glass"
                        size="sm"
                        leftIcon={<Shuffle size={14} />}
                        onClick={handleShuffleLikedSongs}
                      >
                        Shuffle Liked Songs
                      </TactileButton>
                    </div>
                  </div>
                ) : (
                  <div className="sn-queue-list">
                    {upNext.map((t, offset) => {
                      const baseIdx = queueIndex >= 0 ? queueIndex + 1 : 0;
                      const actualIdx = baseIdx + offset;
                      const isDraggingThis = dragState?.fromOffset === offset;
                      const shiftY = computeRowShiftY(offset);
                      const hint = swipeHint[actualIdx];
                      const showAutoplayDivider = firstAutoplayOffset === offset;

                      return (
                        <React.Fragment key={`${t.id}-${actualIdx}`}>
                          {showAutoplayDivider && (
                            <div className="sn-queue-autoplay-divider" data-autoplay-divider="true">
                              <InfinityIcon size={13} />
                              <span>Autoplay · Similar Tracks</span>
                            </div>
                          )}

                          <div
                            className="sn-queue-swipe-wrap"
                            data-queue-upcoming-row="true"
                            draggable={!dragState}
                            onDragStart={() => {
                              htmlDragIdxRef.current = actualIdx;
                            }}
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={() => {
                              if (htmlDragIdxRef.current !== null && htmlDragIdxRef.current !== actualIdx) {
                                reorderQueue(htmlDragIdxRef.current, actualIdx);
                              }
                              htmlDragIdxRef.current = null;
                            }}
                            style={{
                              transform: `translate3d(0, ${shiftY}px, 0) ${isDraggingThis ? 'scale(1.025)' : 'scale(1)'}`,
                              zIndex: isDraggingThis ? 20 : 1,
                              transition: isDraggingThis
                                ? 'box-shadow 140ms ease'
                                : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
                            }}
                          >
                            {/* Swipe Reveal Underlays */}
                            <div
                              className={`sn-queue-swipe-bg sn-queue-swipe-bg--left ${hint === 'right' ? 'sn-queue-swipe-bg--visible' : ''}`.trim()}
                              aria-hidden="true"
                            >
                              <ListEnd size={16} />
                              <span>Play Next</span>
                            </div>
                            <div
                              className={`sn-queue-swipe-bg sn-queue-swipe-bg--right ${hint === 'left' ? 'sn-queue-swipe-bg--visible' : ''}`.trim()}
                              aria-hidden="true"
                            >
                              <span>Remove</span>
                              <Trash2 size={16} />
                            </div>

                            <motion.div
                              className={`sn-queue-row ${isDraggingThis ? 'sn-queue-row--dragging' : ''}`.trim()}
                              drag={motionSafe && !dragState ? 'x' : false}
                              dragConstraints={{ left: -110, right: 110 }}
                              dragElastic={0.22}
                              onDrag={(_, info) => {
                                const nextHint: 'left' | 'right' | null =
                                  info.offset.x > 22 ? 'right' : info.offset.x < -22 ? 'left' : null;
                                if (swipeHint[actualIdx] !== nextHint) {
                                  setSwipeHint((prev) => ({ ...prev, [actualIdx]: nextHint }));
                                }
                              }}
                              onDragEnd={(_, info) => {
                                setSwipeHint((prev) => ({ ...prev, [actualIdx]: null }));
                                if (info.offset.x < -68) {
                                  androidBridge.haptic();
                                  removeFromQueue(actualIdx);
                                } else if (info.offset.x > 68) {
                                  androidBridge.haptic();
                                  promoteToPlayNext(actualIdx);
                                  pushToast({
                                    tone: 'info',
                                    iconKind: 'next',
                                    artworkUrl: t.artworkPath,
                                    title: 'Moved to Play Next',
                                    description: t.title,
                                  });
                                }
                              }}
                            >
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
                                  <span className="sn-lib-row__sub" style={{ color: 'rgba(255,255,255,0.62)' }}>
                                    {t.artistName}
                                  </span>
                                </div>
                              </button>
                              {t.durationMs > 0 && (
                                <span className="sn-queue-row__dur sn-tabular">
                                  {formatDuration(t.durationMs)}
                                </span>
                              )}
                              <button
                                type="button"
                                className="sn-queue-icon-action"
                                aria-label={`Remove ${t.title}`}
                                onClick={() => {
                                  androidBridge.haptic();
                                  removeFromQueue(actualIdx);
                                }}
                              >
                                <Trash2 size={15} />
                              </button>
                              <button
                                type="button"
                                className="sn-queue-drag-handle"
                                data-queue-drag-handle="true"
                                aria-label={`Reorder ${t.title}`}
                                onPointerDown={(e) => handlePointerHandleDown(e, offset)}
                                onPointerMove={handlePointerHandleMove}
                                onPointerUp={handlePointerHandleUp}
                                onPointerCancel={handlePointerHandleUp}
                              >
                                <span />
                                <span />
                              </button>
                            </motion.div>
                          </div>
                        </React.Fragment>
                      );
                    })}
                  </div>
                )}

                {/* Save Queue as Playlist */}
                {queue.length >= 2 && (
                  <div className="sn-queue-save-wrap">
                    {!saveOpen ? (
                      <TactileButton
                        variant="glass"
                        size="md"
                        style={{ width: '100%' }}
                        leftIcon={<Save size={15} />}
                        onClick={() => {
                          setPlaylistName(`Queue · ${new Date().toLocaleDateString()}`);
                          setSaveOpen(true);
                        }}
                      >
                        Save Queue as Playlist
                      </TactileButton>
                    ) : (
                      <form onSubmit={(e) => void handleSaveQueue(e)} className="sn-queue-save-form">
                        <input
                          type="text"
                          aria-label="Playlist name"
                          className="sn-queue-save-input"
                          placeholder="Playlist name"
                          value={playlistName}
                          onChange={(e) => setPlaylistName(e.target.value)}
                          autoFocus
                        />
                        <TactileButton
                          type="submit"
                          variant="primary"
                          size="sm"
                          loading={savingPlaylist}
                        >
                          Save
                        </TactileButton>
                        <TactileButton
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setSaveOpen(false)}
                        >
                          Cancel
                        </TactileButton>
                      </form>
                    )}
                  </div>
                )}
              </>
            ) : mergedHistory.length === 0 ? (
              <div className="sn-queue-empty-card">
                <div className="sn-queue-empty-card__title">No listening history yet</div>
                <div className="sn-queue-empty-card__desc">
                  Tracks you play will appear here for instant replay or re-queuing.
                </div>
              </div>
            ) : (
              <div className="sn-queue-list">
                {mergedHistory.map((t, i) => (
                  <QueueRow
                    key={`${t.id}-hist-${i}`}
                    track={t}
                    onPlay={() => setQueue([t, ...queue], 0, true)}
                    onAdd={() => {
                      androidBridge.haptic();
                      addToQueue(t);
                      pushToast({
                        tone: 'info',
                        iconKind: 'queue',
                        artworkUrl: t.artworkPath,
                        title: 'Added to Queue',
                        description: t.title,
                      });
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
});
QueueSheet.displayName = 'QueueSheet';
