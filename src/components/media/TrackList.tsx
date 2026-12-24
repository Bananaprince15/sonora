import React, { useMemo, useRef, useState } from 'react';
import { GripVertical, Heart, MoreHorizontal, Play } from 'lucide-react';
import { Badge, Button } from '@/components/ui';
import { ContextMenu } from '@/components/ui/ContextMenu';
import { tauriClient } from '@/services/tauriClient';
import { toDomainTrack, useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore, type ContextMenuEntry } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import type { TrackRecordIpc } from '@/types/ipc';
import { formatDuration } from '@/utils/format';

interface TrackListProps {
  tracks: TrackRecordIpc[];
  draggable?: boolean;
  onReorder?: (fromIndex: number, toIndex: number) => void;
  onRemoveAt?: (index: number) => void;
  emptyFallback?: React.ReactNode;
}

const ROW_HEIGHT = 54;
const OVERSCAN = 8;

/**
 * High-performance virtualized TrackList supporting tens of thousands of tracks,
 * drag-and-drop reordering, keyboard play, and right-click context menus.
 */
export const TrackList: React.FC<TrackListProps> = ({
  tracks,
  draggable = false,
  onReorder,
  onRemoveAt,
  emptyFallback,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [menuState, setMenuState] = useState<{ x: number; y: number; index: number } | null>(null);

  const currentTrackId = usePlayerStore((s) => s.currentTrack?.id);
  const setQueue = usePlayerStore((s) => s.setQueue);
  const addToQueue = usePlayerStore((s) => s.addToQueue);
  const playNextInQueue = usePlayerStore((s) => s.playNextInQueue);
  const { toggleLikeTrack, playlists, addTrackToPlaylist } = useLibraryStore();
  const navigate = useNavigationStore((s) => s.navigate);
  const pushToast = useUiStore((s) => s.pushToast);

  const shouldVirtualize = tracks.length > 80;
  const viewportHeight = 520;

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
    const domainTracks = tracks.map(toDomainTrack);
    setQueue(domainTracks, index, true);
    const chosen = tracks[index];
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
      { id: 'play', label: 'Play Now', onSelect: () => playAt(index) },
      {
        id: 'next',
        label: 'Play Next',
        onSelect: () => {
          playNextInQueue(domain);
          pushToast({ tone: 'info', title: 'Queued to play next', description: track.title });
        },
      },
      {
        id: 'queue',
        label: 'Add to Queue',
        onSelect: () => {
          addToQueue(domain);
          pushToast({ tone: 'info', title: 'Added to queue', description: track.title });
        },
      },
      {
        id: 'like',
        label: track.liked ? 'Remove from Liked Songs' : 'Save to Liked Songs',
        onSelect: () => void toggleLikeTrack(track.id),
      },
      {
        id: 'details',
        label: 'Track Info & Edit Tags',
        onSelect: () => navigate('track-detail', { entityId: track.id }),
      },
      {
        id: 'copy',
        label: 'Copy Track Info',
        onSelect: () => {
          void navigator.clipboard?.writeText(`${track.artistName} — ${track.title} (${track.albumTitle})`);
          pushToast({ tone: 'success', title: 'Copied track info to clipboard' });
        },
      },
    ];

    const manualPlaylists = playlists.filter((p) => !p.isSmart).slice(0, 3);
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
        label: 'Remove from list',
        danger: true,
        onSelect: () => onRemoveAt(index),
      });
    }
    return items;
  };

  const slice = tracks.slice(startIdx, endIdx);

  return (
    <div
      ref={containerRef}
      onScroll={(e) => {
        if (shouldVirtualize) setScrollTop(e.currentTarget.scrollTop);
      }}
      style={{
        maxHeight: shouldVirtualize ? viewportHeight : undefined,
        overflowY: shouldVirtualize ? 'auto' : undefined,
        borderRadius: 'var(--radius-md)',
        border: '1px solid var(--border-subtle)',
        background: 'var(--bg-surface)',
      }}
    >
      <div style={{ height: shouldVirtualize ? tracks.length * ROW_HEIGHT : undefined, position: 'relative' }}>
        <div style={{ transform: shouldVirtualize ? `translateY(${offsetY}px)` : undefined }}>
          {slice.map((track, relIdx) => {
            const idx = startIdx + relIdx;
            const active = currentTrackId === track.id;
            return (
              <div
                key={`${track.id}-${idx}`}
                draggable={draggable}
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
                style={{
                  height: ROW_HEIGHT,
                  display: 'grid',
                  gridTemplateColumns: '38px minmax(180px, 2fr) minmax(120px, 1.2fr) 92px 76px 76px',
                  alignItems: 'center',
                  gap: 10,
                  padding: '0 14px',
                  borderBottom: '1px solid var(--border-subtle)',
                  background: active ? 'var(--accent-soft)' : 'transparent',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  {draggable && <GripVertical size={14} style={{ color: 'var(--text-tertiary)', cursor: 'grab' }} />}
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Play ${track.title}`}
                    onClick={() => playAt(idx)}
                    style={{ width: 28, height: 28, color: active ? 'var(--accent-primary)' : undefined }}
                  >
                    <Play size={13} />
                  </Button>
                </div>

                <div style={{ minWidth: 0 }}>
                  <button
                    type="button"
                    className="sn-link-btn"
                    style={{
                      fontWeight: 600,
                      fontSize: 13.5,
                      color: active ? 'var(--accent-primary)' : 'var(--text-primary)',
                      width: '100%',
                    }}
                    onClick={() => navigate('track-detail', { entityId: track.id })}
                  >
                    {track.title}
                  </button>
                  <button
                    type="button"
                    className="sn-link-btn"
                    style={{ fontSize: 12, color: 'var(--text-secondary)', width: '100%' }}
                    onClick={() =>
                      navigate('artist-detail', { entityId: track.artistId ?? track.artistName })
                    }
                  >
                    {track.artistName}
                  </button>
                </div>

                <button
                  type="button"
                  className="sn-link-btn"
                  style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}
                  onClick={() =>
                    navigate('album-detail', { entityId: track.albumId ?? track.albumTitle })
                  }
                >
                  {track.albumTitle}
                </button>

                <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                  {track.isMissing && <Badge tone="danger">Missing</Badge>}
                  {!track.isMissing && track.codec && (
                    <Badge tone="neutral">{track.codec.toUpperCase()}</Badge>
                  )}
                </div>

                <span
                  className="font-mono tabular-nums"
                  style={{ fontSize: 12, color: 'var(--text-tertiary)', textAlign: 'right' }}
                >
                  {formatDuration(track.durationMs)}
                </span>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 2 }}>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={track.liked ? `Unlike ${track.title}` : `Like ${track.title}`}
                    style={{ width: 28, height: 28 }}
                    onClick={() => void toggleLikeTrack(track.id)}
                  >
                    <Heart
                      size={14}
                      fill={track.liked ? 'var(--accent-primary)' : 'none'}
                      style={{ color: track.liked ? 'var(--accent-primary)' : undefined }}
                    />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Actions for ${track.title}`}
                    style={{ width: 28, height: 28 }}
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      setMenuState({ x: rect.left, y: rect.bottom + 4, index: idx });
                    }}
                  >
                    <MoreHorizontal size={14} />
                  </Button>
                </div>
              </div>
            );
          })}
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
};
