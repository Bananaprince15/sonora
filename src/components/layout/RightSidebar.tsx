import React, { useCallback, useState } from 'react';
import {
  Disc3,
  Heart,
  ListOrdered,
  MicVocal,
  Music2,
  Trash2,
  X,
} from 'lucide-react';
import { Badge, Button, Card, EmptyState, Tabs } from '@/components/ui';
import { useLayoutStore, type RightSidebarTab } from '@/stores/layoutStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import { formatDuration } from '@/utils/format';

export const RightSidebar: React.FC = () => {
  const {
    rightSidebarWidth,
    rightSidebarOpen,
    rightSidebarTab,
    setRightSidebarWidth,
    setRightSidebarOpen,
    setRightSidebarTab,
  } = useLayoutStore();

  const {
    currentTrack,
    queue,
    queueIndex,
    toggleCurrentTrackLike,
    setQueue,
    removeFromQueue,
    clearQueue,
  } = usePlayerStore();

  const navigate = useNavigationStore((s) => s.navigate);
  const [resizing, setResizing] = useState(false);

  const startResize = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      setResizing(true);
      const startX = e.clientX;
      const startWidth = rightSidebarWidth;

      const onMove = (moveEvent: MouseEvent) => {
        setRightSidebarWidth(startWidth - (moveEvent.clientX - startX));
      };
      const onUp = () => {
        setResizing(false);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [rightSidebarWidth, setRightSidebarWidth]
  );

  if (!rightSidebarOpen) return null;

  const upNext = queueIndex >= 0 ? queue.slice(queueIndex + 1) : queue;

  return (
    <aside
      aria-label="Track details, lyrics, and queue"
      className="sn-right-sidebar"
      style={{ width: rightSidebarWidth }}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize right panel"
        className={`sn-resize-handle sn-resize-handle--left ${
          resizing ? 'sn-resize-handle--active' : ''
        }`.trim()}
        onMouseDown={startResize}
      />

      <div className="sn-right-sidebar__header">
        <Tabs<RightSidebarTab>
          layoutId="right-sidebar-tabs"
          value={rightSidebarTab}
          onChange={setRightSidebarTab}
          ariaLabel="Context panel tabs"
          options={[
            { id: 'now-playing', label: 'Playing', icon: <Disc3 size={13} /> },
            { id: 'lyrics', label: 'Lyrics', icon: <MicVocal size={13} /> },
            { id: 'queue', label: 'Queue', icon: <ListOrdered size={13} /> },
          ]}
        />
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close right panel"
          onClick={() => setRightSidebarOpen(false)}
          style={{ width: 28, height: 28 }}
        >
          <X size={15} />
        </Button>
      </div>

      <div className="sn-right-sidebar__body">
        {rightSidebarTab === 'now-playing' && (
          <>
            {currentTrack ? (
              <>
                <div
                  style={{
                    width: '100%',
                    aspectRatio: '1 / 1',
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--bg-surface-elevated)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden',
                  }}
                >
                  {currentTrack.artworkPath ? (
                    <img
                      src={currentTrack.artworkPath}
                      alt={currentTrack.albumTitle}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  ) : (
                    <Music2 size={44} style={{ color: 'var(--text-tertiary)' }} />
                  )}
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                  <div style={{ minWidth: 0 }}>
                    <button
                      type="button"
                      className="sn-link-btn"
                      style={{ fontSize: 17, fontWeight: 700, width: '100%' }}
                      onClick={() => navigate('track-detail', { entityId: currentTrack.id })}
                    >
                      {currentTrack.title}
                    </button>
                    <button
                      type="button"
                      className="sn-link-btn"
                      style={{ fontSize: 13.5, color: 'var(--text-secondary)', width: '100%' }}
                      onClick={() =>
                        navigate('artist-detail', { entityId: currentTrack.artistId ?? currentTrack.artistName })
                      }
                    >
                      {currentTrack.artistName}
                    </button>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={currentTrack.liked ? 'Unlike track' : 'Like track'}
                    onClick={toggleCurrentTrackLike}
                  >
                    <Heart
                      size={17}
                      fill={currentTrack.liked ? 'var(--accent-primary)' : 'none'}
                      style={{ color: currentTrack.liked ? 'var(--accent-primary)' : undefined }}
                    />
                  </Button>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {currentTrack.codec && <Badge tone="accent">{currentTrack.codec.toUpperCase()}</Badge>}
                  {currentTrack.sampleRate && (
                    <Badge tone="neutral">{(currentTrack.sampleRate / 1000).toFixed(1)} kHz</Badge>
                  )}
                  {currentTrack.bitDepth && <Badge tone="neutral">{currentTrack.bitDepth}-bit</Badge>}
                </div>

                <Card elevated style={{ padding: 14 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-tertiary)', marginBottom: 6 }}>
                    ALBUM &amp; ARTIST
                  </div>
                  <div style={{ fontSize: 13.5, fontWeight: 600 }}>{currentTrack.albumTitle}</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 4 }}>
                    Duration: {formatDuration(currentTrack.durationMs)} · Provider: {currentTrack.providerId}
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        navigate('album-detail', { entityId: currentTrack.albumId ?? currentTrack.albumTitle })
                      }
                    >
                      View Album
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => navigate('lyrics')}
                    >
                      Full Lyrics
                    </Button>
                  </div>
                </Card>
              </>
            ) : (
              <EmptyState
                icon={<Disc3 size={20} />}
                title="Nothing Playing"
                description="Select any local track, podcast episode, or audiobook chapter to inspect artwork, signal specs, and artist context here."
                action={
                  <Button variant="primary" size="sm" onClick={() => navigate('local-files')}>
                    Browse Local Files
                  </Button>
                }
              />
            )}
          </>
        )}

        {rightSidebarTab === 'lyrics' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 700, fontSize: 14 }}>Synchronized Lyrics</span>
              <Button variant="ghost" size="sm" onClick={() => navigate('lyrics')}>
                Expand
              </Button>
            </div>
            <EmptyState
              icon={<MicVocal size={20} />}
              title={currentTrack ? `Lyrics for ${currentTrack.title}` : 'No Active Track'}
              description="Embedded USLT/SYLT tags, local .lrc files, and opt-in LRCLIB synced lyrics appear here and scroll automatically with playback."
              action={
                <Button variant="secondary" size="sm" onClick={() => navigate('lyrics')}>
                  Open Lyrics View
                </Button>
              }
            />
          </div>
        )}

        {rightSidebarTab === 'queue' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 700, fontSize: 14 }}>
                Up Next ({upNext.length})
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <Button variant="ghost" size="sm" onClick={() => navigate('queue')}>
                  Manage
                </Button>
                {queue.length > 0 && (
                  <Button variant="ghost" size="sm" onClick={clearQueue}>
                    Clear
                  </Button>
                )}
              </div>
            </div>

            {upNext.length === 0 ? (
              <EmptyState
                icon={<ListOrdered size={20} />}
                title="Queue is Empty"
                description="Add tracks from your library, albums, or playlists to build your listening session."
              />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {upNext.map((track, offset) => {
                  const realIndex = queueIndex >= 0 ? queueIndex + 1 + offset : offset;
                  return (
                    <div
                      key={`${track.id}-${realIndex}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '8px 10px',
                        borderRadius: 'var(--radius-sm)',
                        background: 'var(--bg-surface-elevated)',
                      }}
                    >
                      <button
                        type="button"
                        className="sn-link-btn"
                        style={{ flex: 1, minWidth: 0 }}
                        onClick={() => setQueue(queue, realIndex, true)}
                      >
                        <div style={{ fontSize: 13, fontWeight: 600 }}>{track.title}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                          {track.artistName}
                        </div>
                      </button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove ${track.title} from queue`}
                        style={{ width: 26, height: 26 }}
                        onClick={() => removeFromQueue(realIndex)}
                      >
                        <Trash2 size={13} />
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
