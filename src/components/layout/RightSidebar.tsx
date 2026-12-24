import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Disc3,
  Heart,
  ListOrdered,
  MicVocal,
  PlaySquare,
  Trash2,
  X,
} from 'lucide-react';
import { Artwork } from '@/components/media/MediaPrimitives';
import { Button, EmptyState } from '@/components/ui';
import { tauriClient } from '@/services/tauriClient';
import { useLayoutStore } from '@/stores/layoutStore';
import { useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import type { LyricLineIpc, LyricsRecordIpc } from '@/types/ipc';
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
    positionMs,
    queue,
    queueIndex,
    toggleCurrentTrackLike,
    setQueue,
    removeFromQueue,
    clearQueue,
    seek,
  } = usePlayerStore();

  const { artists, toggleFollowArtist } = useLibraryStore();
  const navigate = useNavigationStore((s) => s.navigate);
  const [resizing, setResizing] = useState(false);

  const [lyricsRecord, setLyricsRecord] = useState<LyricsRecordIpc | null>(null);
  const [syncedLines, setSyncedLines] = useState<LyricLineIpc[]>([]);
  const activeLyricRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setLyricsRecord(null);
    setSyncedLines([]);
    if (!currentTrack || rightSidebarTab !== 'lyrics' || !tauriClient.isDesktop()) return;
    void tauriClient.lyricsGet(currentTrack.id).then(async (res) => {
      if (res.ok && res.data) {
        setLyricsRecord(res.data);
        if (res.data.syncedLrc) {
          const parsed = await tauriClient.lyricsParseLrc(res.data.syncedLrc);
          if (parsed.ok) setSyncedLines(parsed.data);
        }
      }
    });
  }, [currentTrack, rightSidebarTab]);

  const activeLineIdx = useMemo(() => {
    if (syncedLines.length === 0) return -1;
    let active = 0;
    for (let i = 0; i < syncedLines.length; i++) {
      if ((syncedLines[i]?.timeMs ?? 0) <= positionMs) active = i;
      else break;
    }
    return active;
  }, [syncedLines, positionMs]);

  useEffect(() => {
    activeLyricRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [activeLineIdx]);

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
  const matchedArtist = currentTrack
    ? artists.find((a) => a.id === currentTrack.artistId || a.name === currentTrack.artistName) ?? null
    : null;

  const panelTitle =
    rightSidebarTab === 'lyrics'
      ? 'Lyrics'
      : rightSidebarTab === 'queue'
        ? 'Queue'
        : currentTrack?.albumTitle || 'Now Playing';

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
        <span className="sn-right-sidebar__title">{panelTitle}</span>

        <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Now Playing tab"
            onClick={() => setRightSidebarTab('now-playing')}
            style={{
              width: 28,
              height: 28,
              color: rightSidebarTab === 'now-playing' ? 'var(--accent-primary)' : undefined,
            }}
          >
            <PlaySquare size={15} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Lyrics tab"
            onClick={() => setRightSidebarTab('lyrics')}
            style={{
              width: 28,
              height: 28,
              color: rightSidebarTab === 'lyrics' ? 'var(--accent-primary)' : undefined,
            }}
          >
            <MicVocal size={15} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Queue tab"
            onClick={() => setRightSidebarTab('queue')}
            style={{
              width: 28,
              height: 28,
              color: rightSidebarTab === 'queue' ? 'var(--accent-primary)' : undefined,
            }}
          >
            <ListOrdered size={15} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close right panel"
            onClick={() => setRightSidebarOpen(false)}
            style={{ width: 28, height: 28 }}
          >
            <X size={16} />
          </Button>
        </div>
      </div>

      <div className="sn-right-sidebar__body">
        {rightSidebarTab === 'now-playing' && (
          <>
            {currentTrack ? (
              <>
                <Artwork
                  src={currentTrack.artworkPath}
                  alt={currentTrack.albumTitle}
                  style={{ borderRadius: 'var(--radius-md)' }}
                />

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                  <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <button
                      type="button"
                      className="sn-link-btn"
                      style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-primary)' }}
                      onClick={() => navigate('track-detail', { entityId: currentTrack.id })}
                    >
                      {currentTrack.title}
                    </button>
                    <button
                      type="button"
                      className="sn-link-btn"
                      style={{ fontSize: 14, color: 'var(--text-secondary)' }}
                      onClick={() =>
                        navigate('artist-detail', {
                          entityId: currentTrack.artistId ?? currentTrack.artistName,
                        })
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
                      size={18}
                      fill={currentTrack.liked ? 'var(--accent-primary)' : 'none'}
                      style={{ color: currentTrack.liked ? 'var(--accent-primary)' : undefined }}
                    />
                  </Button>
                </div>

                {/* About the artist block */}
                <div className="sn-np-info-card">
                  <div className="sn-np-info-card__heading">
                    <span>About the artist</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                    <button
                      type="button"
                      className="sn-link-btn"
                      style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}
                      onClick={() =>
                        navigate('artist-detail', {
                          entityId: currentTrack.artistId ?? currentTrack.artistName,
                        })
                      }
                    >
                      {currentTrack.artistName}
                    </button>
                    {matchedArtist && (
                      <Button
                        variant="secondary"
                        size="sm"
                        style={{ height: 28, padding: '0 12px', fontSize: 12 }}
                        onClick={() => void toggleFollowArtist(matchedArtist.id)}
                      >
                        {matchedArtist.followed ? 'Following' : 'Follow'}
                      </Button>
                    )}
                  </div>
                  <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    {matchedArtist?.biography ||
                      (matchedArtist
                        ? `${matchedArtist.albumCount} releases · ${matchedArtist.trackCount} tracks in your library.`
                        : `Album: ${currentTrack.albumTitle}`)}
                  </p>
                </div>

                {/* Track Info / Credits */}
                <div className="sn-np-info-card">
                  <div className="sn-np-info-card__heading">
                    <span>Credits &amp; Audio</span>
                    <button
                      type="button"
                      className="sn-shelf__action"
                      style={{ fontSize: 12 }}
                      onClick={() => navigate('track-detail', { entityId: currentTrack.id })}
                    >
                      Show all
                    </button>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <span style={{ color: 'var(--text-secondary)' }}>Album</span>
                      <button
                        type="button"
                        className="sn-link-btn"
                        style={{ fontWeight: 500, maxWidth: '65%', textAlign: 'right' }}
                        onClick={() =>
                          navigate('album-detail', {
                            entityId: currentTrack.albumId ?? currentTrack.albumTitle,
                          })
                        }
                      >
                        {currentTrack.albumTitle}
                      </button>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <span style={{ color: 'var(--text-secondary)' }}>Duration</span>
                      <span className="tabular-nums">{formatDuration(currentTrack.durationMs)}</span>
                    </div>
                    {(currentTrack.codec || currentTrack.sampleRate) && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <span style={{ color: 'var(--text-secondary)' }}>Format</span>
                        <span>
                          {[
                            currentTrack.codec?.toUpperCase(),
                            currentTrack.sampleRate ? `${(currentTrack.sampleRate / 1000).toFixed(1)} kHz` : null,
                            currentTrack.bitDepth ? `${currentTrack.bitDepth}-bit` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Next in queue preview */}
                {upNext.length > 0 && upNext[0] && (
                  <div className="sn-np-info-card">
                    <div className="sn-np-info-card__heading">
                      <span>Next in queue</span>
                      <button
                        type="button"
                        className="sn-shelf__action"
                        style={{ fontSize: 12 }}
                        onClick={() => setRightSidebarTab('queue')}
                      >
                        Open queue
                      </button>
                    </div>
                    <button
                      type="button"
                      className="sn-lib-row"
                      style={{ padding: 4 }}
                      onClick={() => setQueue(queue, queueIndex >= 0 ? queueIndex + 1 : 0, true)}
                    >
                      <Artwork src={upNext[0].artworkPath} alt={upNext[0].title} size={42} sharp />
                      <div className="sn-lib-row__meta">
                        <span className="sn-lib-row__title">{upNext[0].title}</span>
                        <span className="sn-lib-row__sub">{upNext[0].artistName}</span>
                      </div>
                    </button>
                  </div>
                )}
              </>
            ) : (
              <EmptyState
                icon={<Disc3 size={28} />}
                title="Nothing playing"
                description="Choose a song from your library to view artwork, artist details, and what's up next."
                action={
                  <Button variant="secondary" size="sm" onClick={() => navigate('local-files')}>
                    Add local music
                  </Button>
                }
              />
            )}
          </>
        )}

        {rightSidebarTab === 'lyrics' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                {currentTrack ? currentTrack.title : 'No active track'}
              </span>
              <button
                type="button"
                className="sn-shelf__action"
                style={{ fontSize: 12 }}
                onClick={() => navigate('lyrics')}
              >
                Full view
              </button>
            </div>

            {!currentTrack ? (
              <EmptyState
                icon={<MicVocal size={26} />}
                title="No track active"
                description="Play a track to see synchronized or plain lyrics."
              />
            ) : syncedLines.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {syncedLines.map((line, idx) => {
                  const isActive = idx === activeLineIdx;
                  return (
                    <button
                      key={`${line.timeMs}-${idx}`}
                      ref={isActive ? activeLyricRef : undefined}
                      type="button"
                      onClick={() => seek(line.timeMs)}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        textAlign: 'left',
                        padding: '3px 0',
                        fontSize: isActive ? 17 : 15,
                        fontWeight: isActive ? 700 : 500,
                        color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                        opacity: isActive ? 1 : 0.7,
                        lineHeight: 1.45,
                      }}
                    >
                      {line.text || '♪'}
                    </button>
                  );
                })}
              </div>
            ) : lyricsRecord?.plainLyrics ? (
              <pre
                style={{
                  whiteSpace: 'pre-wrap',
                  fontFamily: 'var(--font-sans)',
                  fontSize: 14,
                  lineHeight: 1.7,
                  color: 'var(--text-secondary)',
                }}
              >
                {lyricsRecord.plainLyrics}
              </pre>
            ) : (
              <EmptyState
                icon={<MicVocal size={26} />}
                title="No local lyrics"
                description="Open the Lyrics view to look up authorized lyrics via LRCLIB or read embedded tags."
                action={
                  <Button variant="secondary" size="sm" onClick={() => navigate('lyrics')}>
                    Open Lyrics
                  </Button>
                }
              />
            )}
          </div>
        )}

        {rightSidebarTab === 'queue' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {currentTrack && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-secondary)' }}>
                  Now playing
                </span>
                <div className="sn-lib-row" style={{ padding: '6px 4px' }}>
                  <Artwork src={currentTrack.artworkPath} alt={currentTrack.title} size={42} sharp />
                  <div className="sn-lib-row__meta">
                    <span className="sn-lib-row__title" style={{ color: 'var(--accent-primary)' }}>
                      {currentTrack.title}
                    </span>
                    <span className="sn-lib-row__sub">{currentTrack.artistName}</span>
                  </div>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-secondary)' }}>
                Next up ({upNext.length})
              </span>
              <div style={{ display: 'flex', gap: 10 }}>
                <button
                  type="button"
                  className="sn-shelf__action"
                  style={{ fontSize: 12 }}
                  onClick={() => navigate('queue')}
                >
                  Manage
                </button>
                {queue.length > 0 && (
                  <button
                    type="button"
                    className="sn-shelf__action"
                    style={{ fontSize: 12 }}
                    onClick={clearQueue}
                  >
                    Clear queue
                  </button>
                )}
              </div>
            </div>

            {upNext.length === 0 ? (
              <EmptyState
                icon={<ListOrdered size={26} />}
                title="Queue is empty"
                description="Add songs from your library, albums, or playlists."
              />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {upNext.map((track, offset) => {
                  const realIndex = queueIndex >= 0 ? queueIndex + 1 + offset : offset;
                  return (
                    <div
                      key={`${track.id}-${realIndex}`}
                      className="sn-lib-row"
                      style={{ padding: '6px 6px' }}
                    >
                      <button
                        type="button"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          flex: 1,
                          minWidth: 0,
                          border: 'none',
                          background: 'transparent',
                          textAlign: 'left',
                          padding: 0,
                        }}
                        onClick={() => setQueue(queue, realIndex, true)}
                      >
                        <Artwork src={track.artworkPath} alt={track.title} size={40} sharp />
                        <div className="sn-lib-row__meta">
                          <span className="sn-lib-row__title">{track.title}</span>
                          <span className="sn-lib-row__sub">{track.artistName}</span>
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
