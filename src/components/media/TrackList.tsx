import React, { useMemo, useRef, useState } from 'react';
import { Clock3, GripVertical, Heart, MoreHorizontal, Pause, Play } from 'lucide-react';
import { ActiveLevelBars } from '@/components/media/ActiveLevelBars';
import { Artwork } from '@/components/media/MediaPrimitives';
import { SwipeableTrackRow } from '@/components/media/SwipeableTrackRow';
import { Button } from '@/components/ui';
import { ContextMenu } from '@/components/ui/ContextMenu';
import { startSongRadio } from '@/services/songRadioService';
import { tauriClient } from '@/services/tauriClient';
import { useContextPreviewStore } from '@/stores/contextPreviewStore';
import { toDomainTrack, useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore, type ContextMenuEntry } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import type { TrackRecordIpc } from '@/types/ipc';
import { formatDuration } from '@/utils/format';

interface TrackListProps {
  tracks: TrackRecordIpc[];
  draggable?: boolean;
  showHeader?: boolean;
  showAlbum?: boolean;
  showArtwork?: boolean;
  onReorder?: (fromIndex: number, toIndex: number) => void;
  onRemoveAt?: (index: number) => void;
  onPlayTrack?: (track: TrackRecordIpc, index: number) => void;
  emptyFallback?: React.ReactNode;
}

const ROW_HEIGHT = 54;
const OVERSCAN = 8;

/**
 * Virtualized Spotify-style TrackList supporting tens of thousands of tracks,
 * drag-and-drop reordering, double-click/button playback, and right-click context menus.
 */
export const TrackList: React.FC<TrackListProps> = React.memo(({
  tracks,
  draggable = false,
  showHeader = true,
  showAlbum = true,
  showArtwork = true,
  onReorder,
  onRemoveAt,
  onPlayTrack,
  emptyFallback,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [menuState, setMenuState] = useState<{ x: number; y: number; index: number } | null>(null);

  const currentTrackId = usePlayerStore((s) => s.currentTrack?.id);
  const status = usePlayerStore((s) => s.status);
  const togglePlayPause = usePlayerStore((s) => s.togglePlayPause);
  const setQueue = usePlayerStore((s) => s.setQueue);
  const addToQueue = usePlayerStore((s) => s.addToQueue);
  const playNextInQueue = usePlayerStore((s) => s.playNextInQueue);
  const { toggleLikeTrack, playlists, addTrackToPlaylist } = useLibraryStore();
  const navigate = useNavigationStore((s) => s.navigate);
  const pushToast = useUiStore((s) => s.pushToast);

  const shouldVirtualize = tracks.length > 80;
  const viewportHeight = 540;

  const { startIdx, endIdx, offsetY } = useMemo(() => {
    if (!shouldVirtualize) {
      return { startIdx: 0, endIdx: tracks.length, offsetY: 0 };
    }
    const start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
    const visibleCount = Math.ceil(viewportHeight / ROW_HEIGHT) + OVERSCAN * 2;
    const end = Math.min(tracks.length, start + visibleCount);
    return { startIdx: start, endIdx: end, offsetY: start * ROW_HEIGHT };
  }, [shouldVirtualize, scrollTop, tracks.length]);

  if (tracks.length === 0) {
    return <>{emptyFallback ?? null}</>;
  }

  const playAt = (index: number) => {
    const chosen = tracks[index];
    if (chosen && String(chosen.id) === String(currentTrackId)) {
      togglePlayPause();
      return;
    }
    if (chosen && onPlayTrack) {
      onPlayTrack(chosen, index);
      return;
    }
    const domainTracks = tracks.map(toDomainTrack);
    setQueue(domainTracks, index, true);
    if (chosen && tauriClient.isDesktop()) {
      void tauriClient.playbackRecordEvent({
        trackId: chosen.id,
        listenedMs: 0,
        completed: false,
        skipped: false,
      });
    }
  };

  const buildMenuItems = (index: number): ContextMenuEntry[] => {
    const track = tracks[index];
    if (!track) return [];
    const domain = toDomainTrack(track);
    const items: ContextMenuEntry[] = [
      { id: 'play', label: 'Play', onSelect: () => playAt(index) },
      {
        id: 'next',
        label: 'Play next',
        onSelect: () => {
          playNextInQueue(domain);
          pushToast({
            tone: 'info',
            iconKind: 'next',
            artworkUrl: track.artworkPath,
            title: 'Playing next',
            description: track.title,
          });
        },
      },
      {
        id: 'queue',
        label: 'Add to queue',
        onSelect: () => {
          addToQueue(domain);
          pushToast({
            tone: 'info',
            iconKind: 'queue',
            artworkUrl: track.artworkPath,
            title: 'Added to queue',
            description: track.title,
          });
        },
      },
      {
        id: 'radio',
        label: 'Start Song Radio',
        onSelect: () => {
          void startSongRadio(domain);
        },
      },
      {
        id: 'like',
        label: track.liked ? 'Remove from your Liked Songs' : 'Save to your Liked Songs',
        onSelect: () => void toggleLikeTrack(track.id),
      },
      {
        id: 'artist',
        label: 'Go to artist',
        onSelect: () => navigate('artist-detail', { entityId: track.artistId ?? track.artistName }),
      },
      {
        id: 'album',
        label: 'Go to album',
        onSelect: () => navigate('album-detail', { entityId: track.albumId ?? track.albumTitle }),
      },
      {
        id: 'details',
        label: 'Track info & edit tags',
        onSelect: () => navigate('track-detail', { entityId: track.id }),
      },
      {
        id: 'copy',
        label: 'Copy track info',
        onSelect: () => {
          void navigator.clipboard?.writeText(`${track.artistName} — ${track.title} (${track.albumTitle})`);
          pushToast({ tone: 'success', title: 'Copied track info to clipboard' });
        },
      },
    ];

    const manualPlaylists = playlists.filter((p) => !p.isSmart).slice(0, 4);
    for (const pl of manualPlaylists) {
      items.push({
        id: `pl-${pl.id}`,
        label: `Add to "${pl.name}"`,
        onSelect: () => {
          void addTrackToPlaylist(pl.id, track.id);
          pushToast({ tone: 'success', title: `Added to ${pl.name}`, description: track.title });
        },
      });
    }

    if (onRemoveAt) {
      items.push({
        id: 'remove',
        label: 'Remove from this playlist',
        danger: true,
        onSelect: () => onRemoveAt(index),
      });
    }
    return items;
  };

  const slice = tracks.slice(startIdx, endIdx);

  return (
    <div className="sn-track-table">
      {showHeader && (
        <div
          className={`sn-track-table__head ${!showAlbum ? 'sn-track-table__head--compact' : ''}`.trim()}
          aria-hidden="true"
        >
          <span style={{ textAlign: 'center' }}>#</span>
          <span>Title</span>
          {showAlbum && <span>Album</span>}
          <span style={{ display: 'flex', justifyContent: 'flex-end', paddingRight: 32 }}>
            <Clock3 size={15} />
          </span>
        </div>
      )}

      <div
        ref={containerRef}
        onScroll={(e) => {
          if (shouldVirtualize) setScrollTop(e.currentTarget.scrollTop);
        }}
        style={{
          maxHeight: shouldVirtualize ? viewportHeight : undefined,
          overflowY: shouldVirtualize ? 'auto' : undefined,
        }}
      >
        <div style={{ height: shouldVirtualize ? tracks.length * ROW_HEIGHT : undefined, position: 'relative' }}>
          <div style={{ transform: shouldVirtualize ? `translateY(${offsetY}px)` : undefined }}>
            {slice.map((track, relIdx) => {
              const idx = startIdx + relIdx;
              const active = currentTrackId === track.id;
              const isPlaying = active && status === 'playing';
              const domainTrack = toDomainTrack(track);
              return (
                <SwipeableTrackRow
                  key={`${track.id}-${idx}`}
                  onPlayNext={() => {
                    playNextInQueue(domainTrack);
                    pushToast({
                      tone: 'info',
                      iconKind: 'next',
                      artworkUrl: track.artworkPath,
                      title: 'Playing next',
                      description: track.title,
                    });
                  }}
                  onAddToQueue={() => {
                    addToQueue(domainTrack);
                    pushToast({
                      tone: 'info',
                      iconKind: 'queue',
                      artworkUrl: track.artworkPath,
                      title: 'Added to queue',
                      description: track.title,
                    });
                  }}
                  onLongPress={(rect) => {
                    useContextPreviewStore.getState().openPreview({
                      kind: 'song',
                      id: track.id,
                      title: track.title,
                      subtitle: track.artistName,
                      artworkUrl: track.artworkPath,
                      track: domainTrack,
                      anchorRect: rect,
                    });
                  }}
                >
                <div
                  draggable={draggable}
                  className={`sn-track-row ${!showAlbum ? 'sn-track-row--compact' : ''}`.trim()}
                  onDoubleClick={() => playAt(idx)}
                  onDragStart={() => setDragIndex(idx)}
                  onDragOver={(e) => {
                    if (draggable) e.preventDefault();
                  }}
                  onDrop={() => {
                    if (draggable && dragIndex !== null && dragIndex !== idx) {
                      onReorder?.(dragIndex, idx);
                    }
                    setDragIndex(null);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setMenuState({ x: e.clientX, y: e.clientY, index: idx });
                  }}
                >
                  <div className="sn-track-row__index-cell">
                    {draggable ? (
                      <GripVertical size={14} style={{ color: 'var(--text-tertiary)', cursor: 'grab' }} />
                    ) : active ? (
                      <ActiveLevelBars playing={isPlaying} />
                    ) : (
                      <span className={`sn-track-row__num ${active ? 'sn-track-row__num--active' : ''}`.trim()}>
                        {idx + 1}
                      </span>
                    )}
                    <button
                      type="button"
                      className="sn-track-row__play-btn"
                      aria-label={`Play ${track.title}`}
                      onClick={() => playAt(idx)}
                    >
                      {isPlaying ? (
                        <Pause size={14} fill="currentColor" strokeWidth={0} />
                      ) : (
                        <Play size={14} fill="currentColor" strokeWidth={0} style={{ marginLeft: 1 }} />
                      )}
                    </button>
                  </div>

                  <div className="sn-track-row__title-cell">
                    {showArtwork && (
                      <div className="sn-track-row__thumb">
                        <Artwork src={track.artworkPath} alt={track.albumTitle} size={40} sharp />
                      </div>
                    )}
                    <div className="sn-track-row__titles">
                      <button
                        type="button"
                        className={`sn-link-btn sn-track-row__name ${active ? 'sn-track-row__name--active' : ''}`.trim()}
                        onClick={() => navigate('track-detail', { entityId: track.id })}
                      >
                        {track.title}
                        {track.isMissing && (
                          <span style={{ color: 'var(--status-danger)', fontSize: 11, marginLeft: 8 }}>
                            (Missing)
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        className="sn-link-btn sn-track-row__artist"
                        onClick={() =>
                          navigate('artist-detail', { entityId: track.artistId ?? track.artistName })
                        }
                      >
                        {track.artistName}
                      </button>
                    </div>
                  </div>

                  {showAlbum && (
                    <button
                      type="button"
                      className="sn-link-btn sn-track-row__album"
                      onClick={() =>
                        navigate('album-detail', { entityId: track.albumId ?? track.albumTitle })
                      }
                    >
                      {track.albumTitle}
                    </button>
                  )}

                  <div className="sn-track-row__actions">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={track.liked ? `Unlike ${track.title}` : `Like ${track.title}`}
                      className={`sn-track-row__hover-action ${track.liked ? 'sn-track-row__hover-action--visible' : ''}`.trim()}
                      style={{ width: 28, height: 28 }}
                      onClick={() => void toggleLikeTrack(track.id)}
                    >
                      <Heart
                        size={15}
                        fill={track.liked ? 'var(--accent-primary)' : 'none'}
                        style={{ color: track.liked ? 'var(--accent-primary)' : undefined }}
                      />
                    </Button>

                    <span className="sn-track-row__duration">{formatDuration(track.durationMs)}</span>

                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Actions for ${track.title}`}
                      className="sn-track-row__hover-action"
                      style={{ width: 28, height: 28 }}
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        setMenuState({ x: rect.left - 170, y: rect.bottom + 4, index: idx });
                      }}
                    >
                      <MoreHorizontal size={16} />
                    </Button>
                  </div>
                </div>
                </SwipeableTrackRow>
              );
            })}
          </div>
        </div>
      </div>

      {menuState && (
        <ContextMenu
          x={menuState.x}
          y={menuState.y}
          items={buildMenuItems(menuState.index)}
          onClose={() => setMenuState(null)}
        />
      )}
    </div>
  );
});
TrackList.displayName = 'TrackList';
