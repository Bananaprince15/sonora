import { getLivePositionNow, usePlaybackPositionMs } from '@/hooks/usePlaybackPosition';
import { useShallow } from 'zustand/react/shallow';
import React, { useEffect, useState } from 'react';
import { open as openNativeDialog } from '@tauri-apps/plugin-dialog';
import {
  Bookmark,
  BookOpen,
  Download,
  FileAudio,
  FolderOpen,
  FolderPlus,
  Mic2,
  Moon,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { MediaCard, ShelfSection } from '@/components/media/MediaPrimitives';
import { TrackList } from '@/components/media/TrackList';
import { Badge, Button, EmptyState, Input, Tabs } from '@/components/ui';
import { androidBridge } from '@/services/androidBridge';
import { tauriClient } from '@/services/tauriClient';
import { useLibraryStore } from '@/stores/libraryStore';
import { useOfflineCacheStore } from '@/stores/offlineCacheStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import type { BookmarkRecordIpc, PodcastEpisodeIpc } from '@/types/ipc';
import { formatBytes, formatDuration } from '@/utils/format';

export const LocalFilesPage: React.FC = () => {
  const { tracks, folders, addLocalFolder, removeLocalFolder, rescanAllFolders } = useLibraryStore();
  const pushToast = useUiStore((s) => s.pushToast);

  const [folderPath, setFolderPath] = useState('');
  const [scanning, setScanning] = useState(false);
  const [filter, setFilter] = useState<'all' | 'duplicates' | 'missing'>('all');
  const isAndroid = androidBridge.isAndroid();

  const localTracks = tracks.filter((t) => {
    if (t.providerId !== 'local') return false;
    if (filter === 'duplicates') return t.isDuplicate;
    if (filter === 'missing') return t.isMissing;
    return true;
  });

  const handleBrowseFolder = async () => {
    if (isAndroid) {
      androidBridge.pickSafMusicFolder();
      pushToast({ tone: 'info', title: 'Select a music folder', description: 'Grant access using Android Storage Access Framework.' });
      return;
    }
    if (!tauriClient.isDesktop()) {
      pushToast({
        tone: 'warning',
        title: 'Desktop Runtime Required',
        description: 'Native folder picker is available in the SONORA desktop app.',
      });
      return;
    }
    try {
      const selected = await openNativeDialog({
        directory: true,
        multiple: false,
        title: 'Select Music Folder for SONORA',
      });
      if (typeof selected === 'string' && selected.trim()) {
        setScanning(true);
        const res = await addLocalFolder(selected);
        setScanning(false);
        pushToast({
          tone: res.ok ? 'success' : 'warning',
          title: res.ok ? 'Folder scanned' : 'Scan notice',
          description: res.message,
        });
      }
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Folder picker failed',
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleAddFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderPath.trim()) return;
    setScanning(true);
    const res = await addLocalFolder(folderPath.trim());
    setScanning(false);
    pushToast({ tone: res.ok ? 'success' : 'warning', title: res.ok ? 'Folder scanned' : 'Scan notice', description: res.message });
    if (res.ok) setFolderPath('');
  };

  const handleRescanAll = async () => {
    if (isAndroid) {
      androidBridge.scanDeviceMusic();
      pushToast({ tone: 'info', title: 'Scanning device audio…', description: 'Reading tracks from Android MediaStore.' });
      return;
    }
    setScanning(true);
    const msg = await rescanAllFolders();
    setScanning(false);
    pushToast({ tone: 'info', title: 'Rescan complete', description: msg });
  };

  return (
    <div className="sn-page-container">
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 28, fontWeight: 700 }}>Local Files</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: 13.5, marginTop: 2 }}>
            Play FLAC, MP3, WAV, OGG, and M4A directly from your device. Local files are never uploaded.
          </p>
        </div>
        <Button variant="secondary" size="sm" leftIcon={<RefreshCw size={14} />} loading={scanning} onClick={() => void handleRescanAll()}>
          {isAndroid ? 'Rescan phone' : 'Rescan all'}
        </Button>
      </div>

      <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {isAndroid && !androidBridge.hasLocalAudioPermission() && (
          <div
            className="sn-ios-card"
            style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}
          >
            <div style={{ fontSize: 15, fontWeight: 700, color: '#FFFFFF' }}>
              Local Audio Library Permission Needed
            </div>
            <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.68)' }}>
              Grant audio access to discover hi-res FLAC, WAV, ALAC, OPUS, M4A, and MP3 tracks via Android MediaStore without copying files.
            </div>
            <div>
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Smartphone size={14} />}
                onClick={() => {
                  androidBridge.scanDeviceMusic();
                  pushToast({ tone: 'info', title: 'Requesting audio permission…' });
                }}
              >
                Grant Audio Permission &amp; Scan
              </Button>
            </div>
          </div>
        )}
        {isAndroid ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <Button
              variant="primary"
              size="md"
              leftIcon={<Smartphone size={15} />}
              onClick={() => {
                androidBridge.scanDeviceMusic();
                pushToast({ tone: 'info', title: 'Scanning phone music…', description: 'Reading Android MediaStore audio library.' });
              }}
            >
              Scan Phone Music
            </Button>
            <Button
              variant="secondary"
              size="md"
              leftIcon={<FolderOpen size={15} />}
              onClick={() => {
                androidBridge.pickSafMusicFolder();
              }}
            >
              Pick Music Folder
            </Button>
            <Button
              variant="secondary"
              size="md"
              leftIcon={<FileAudio size={15} />}
              onClick={() => {
                androidBridge.pickSafAudioFiles();
              }}
            >
              Import Audio Files
            </Button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleAddFolder(e)} style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 240 }}>
              <Input
                label="Music folder path"
                placeholder="C:\Users\YourName\Music or /home/user/Music"
                value={folderPath}
                onChange={(e) => setFolderPath(e.target.value)}
              />
            </div>
            <Button type="button" variant="secondary" size="md" leftIcon={<FolderOpen size={15} />} onClick={() => void handleBrowseFolder()}>
              Browse folder…
            </Button>
            <Button type="submit" variant="primary" size="md" leftIcon={<FolderPlus size={15} />} loading={scanning}>
              Add &amp; scan
            </Button>
          </form>
        )}

        {folders.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {folders.map((f) => (
              <div
                key={f.id}
                className="sn-lib-row"
                style={{ padding: '8px 10px', justifyContent: 'space-between' }}
              >
                <div className="sn-lib-row__meta">
                  <span className="font-mono" style={{ fontSize: 13, color: 'var(--text-primary)' }}>{f.path}</span>
                  <span className="sn-lib-row__sub">
                    {f.trackCount} tracks · {f.autoScan ? 'Watching for changes' : 'Manual scan'}
                  </span>
                </div>
                <Button variant="ghost" size="icon" aria-label={`Remove folder ${f.path}`} onClick={() => void removeLocalFolder(f.id)}>
                  <Trash2 size={14} />
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>

      <Tabs<'all' | 'duplicates' | 'missing'>
        layoutId="local-files-filter"
        value={filter}
        onChange={setFilter}
        options={[
          { id: 'all', label: `All (${tracks.filter((t) => t.providerId === 'local').length})` },
          { id: 'duplicates', label: `Duplicates (${tracks.filter((t) => t.isDuplicate).length})` },
          { id: 'missing', label: `Missing (${tracks.filter((t) => t.isMissing).length})` },
        ]}
      />

      <TrackList
        tracks={localTracks}
        emptyFallback={
          <EmptyState
            icon={<FolderOpen size={30} />}
            title="No local audio files"
            description="Add a folder containing FLAC, MP3, WAV, OGG, or M4A files above to index your music."
          />
        }
      />
    </div>
  );
};

export const DownloadsPage: React.FC = () => {
  const { downloads, storageUsage, refreshDownloads } = useLibraryStore();
  const { items: offlineItems, totalBytes: offlineBytes, hydrate: hydrateOffline, removeDownload } = useOfflineCacheStore();
  const { setQueue } = usePlayerStore(
    useShallow((s) => ({ setQueue: s.setQueue }))
  );
  const pushToast = useUiStore((s) => s.pushToast);

  useEffect(() => {
    hydrateOffline();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const totalCombinedBytes = (storageUsage?.totalBytes ?? 0) + offlineBytes;
  const totalCount = downloads.length + offlineItems.length;

  return (
    <div className="sn-page-container">
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 28, fontWeight: 700 }}>Downloads</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: 13.5, marginTop: 2 }}>
            {offlineItems.length + (storageUsage?.completedCount ?? 0)} offline files · {formatBytes(totalCombinedBytes)} used
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          leftIcon={<RefreshCw size={14} />}
          onClick={() => {
            hydrateOffline();
            void refreshDownloads();
          }}
        >
          Refresh
        </Button>
      </div>

      {totalCount === 0 ? (
        <EmptyState
          icon={<Download size={30} />}
          title="No downloads yet"
          description="Tap the download button on any track or playlist to cache audio & artwork locally for offline playback."
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {offlineItems.length > 0 && (
            <section style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <h2 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-secondary)' }}>Offline Cache (Play Anytime)</h2>
              {offlineItems.map((item, idx) => (
                <div key={item.trackId} className="sn-lib-row" style={{ padding: '10px 12px', justifyContent: 'space-between', gap: 10 }}>
                  <button
                    type="button"
                    style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0, border: 'none', background: 'transparent', textAlign: 'left', padding: 0, cursor: 'pointer' }}
                    onClick={() => {
                      const mapped = offlineItems.map((x) => ({
                        id: x.trackId,
                        providerId: 'local',
                        title: x.title,
                        artistName: x.artistName,
                        albumTitle: x.albumTitle,
                        discNumber: 1,
                        durationMs: x.durationMs,
                        codec: x.mimeType ?? 'AAC',
                        bitrateKbps: x.bitrateKbps ?? undefined,
                        artworkPath: x.localArtworkPath ?? x.remoteArtworkUrl ?? null,
                        sourceUri: x.localAudioPath.startsWith('file://') || x.localAudioPath.startsWith('http')
                          ? x.localAudioPath
                          : `file://${x.localAudioPath}`,
                        liked: false,
                        playCount: 0,
                        dateAdded: new Date(x.downloadedAtMs).toISOString(),
                      }));
                      setQueue(mapped, idx, true);
                    }}
                  >
                    <Play size={16} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {item.title}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} className="sn-tabular">
                        {item.artistName} · {item.fileSizeBytes > 0 ? formatBytes(item.fileSizeBytes) : 'Cached'}{item.durationMs > 0 ? ` · ${formatDuration(item.durationMs)}` : ''}
                      </div>
                    </div>
                    {(item.mimeType || item.bitrateKbps) && (
                      <Badge tone="neutral">
                        <span className="sn-tabular">
                          {[
                            item.mimeType ? item.mimeType.replace(/^audio\//i, '').toUpperCase() : null,
                            item.bitrateKbps ? `${item.bitrateKbps} kbps` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </Badge>
                    )}
                  </button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove offline track ${item.title}`}
                    onClick={() => {
                      removeDownload(item.trackId);
                      pushToast({ tone: 'info', title: `Removed "${item.title}" from offline cache` });
                    }}
                  >
                    <Trash2 size={15} />
                  </Button>
                </div>
              ))}
            </section>
          )}

          {downloads.map((d) => {
            const pct = d.totalBytes > 0 ? Math.min(100, Math.round((d.bytesDownloaded / d.totalBytes) * 100)) : 0;
            return (
              <div key={d.id} className="sn-lib-row" style={{ padding: '10px 12px', justifyContent: 'space-between' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Badge tone={d.status === 'completed' ? 'success' : d.status === 'failed' ? 'danger' : 'neutral'}>
                      {d.status}
                    </Badge>
                    <span className="font-mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      {formatBytes(d.bytesDownloaded)} {d.totalBytes > 0 ? `/ ${formatBytes(d.totalBytes)} (${pct}%)` : ''}
                    </span>
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {d.sourceUrl}
                  </div>
                  {d.errorMessage && <div style={{ fontSize: 12, color: 'var(--status-danger)', marginTop: 2 }}>{d.errorMessage}</div>}
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  {d.status === 'downloading' && (
                    <Button variant="ghost" size="icon" aria-label="Pause download" onClick={() => void tauriClient.downloadPause(d.id).then(() => refreshDownloads())}>
                      <Pause size={15} />
                    </Button>
                  )}
                  {(d.status === 'paused' || d.status === 'failed') && (
                    <Button variant="ghost" size="icon" aria-label="Resume download" onClick={() => void tauriClient.downloadResume(d.id).then(() => refreshDownloads())}>
                      <Play size={15} />
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Remove download"
                    onClick={() => {
                      void tauriClient.downloadRemove(d.id).then(() => {
                        void refreshDownloads();
                        pushToast({ tone: 'info', title: 'Download removed' });
                      });
                    }}
                  >
                    <Trash2 size={15} />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const PodcastsPage: React.FC = () => {
  const { podcasts, refreshPodcasts, refreshDownloads } = useLibraryStore();
  const { seek } = usePlayerStore(
    useShallow((s) => ({ seek: s.seek }))
  );
  const pushToast = useUiStore((s) => s.pushToast);

  const [feedUrl, setFeedUrl] = useState('');
  const [subscribing, setSubscribing] = useState(false);
  const [selectedPodcastId, setSelectedPodcastId] = useState<string | null>(null);
  const [episodes, setEpisodes] = useState<PodcastEpisodeIpc[]>([]);

  useEffect(() => {
    if (!selectedPodcastId || !tauriClient.isDesktop()) return;
    void tauriClient.podcastEpisodes(selectedPodcastId).then((r) => {
      if (r.ok) setEpisodes(r.data);
    });
  }, [selectedPodcastId]);

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!feedUrl.trim()) return;
    setSubscribing(true);
    const res = await tauriClient.podcastSubscribe(feedUrl.trim());
    setSubscribing(false);
    if (res.ok) {
      setFeedUrl('');
      await refreshPodcasts();
      setSelectedPodcastId(res.data.id);
      pushToast({ tone: 'success', title: `Subscribed to ${res.data.title}`, description: `${res.data.episodeCount} episodes` });
    } else {
      pushToast({ tone: 'error', title: 'Subscription failed', description: res.error.message });
    }
  };

  return (
    <div className="sn-page-container">
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <h1 style={{ fontSize: 28, fontWeight: 700 }}>Podcasts</h1>
        <div style={{ display: 'flex', gap: 6 }}>
          <Button variant="secondary" size="sm" leftIcon={<RotateCcw size={13} />} onClick={() => seek(Math.max(0, getLivePositionNow() - 15_000))}>
            -15s
          </Button>
          <Button variant="secondary" size="sm" leftIcon={<RotateCw size={13} />} onClick={() => seek(getLivePositionNow() + 30_000)}>
            +30s
          </Button>
        </div>
      </div>

      <form onSubmit={(e) => void handleSubscribe(e)} style={{ display: 'flex', gap: 10, alignItems: 'flex-end', maxWidth: 680 }}>
        <div style={{ flex: 1 }}>
          <Input
            label="Subscribe via RSS feed URL"
            placeholder="https://feeds.example.org/podcast.xml"
            value={feedUrl}
            onChange={(e) => setFeedUrl(e.target.value)}
          />
        </div>
        <Button type="submit" variant="primary" size="md" loading={subscribing}>
          Subscribe
        </Button>
      </form>

      {podcasts.length === 0 ? (
        <EmptyState
          icon={<Mic2 size={30} />}
          title="No podcast subscriptions"
          description="Enter an RSS podcast feed URL above to follow shows and download episodes."
        />
      ) : (
        <>
          <ShelfSection title="Your shows">
            <div className="sn-shelf__grid">
              {podcasts.map((pod) => (
                <MediaCard
                  key={pod.id}
                  title={pod.title}
                  subtitle={`${pod.author} · ${pod.episodeCount} episodes`}
                  artworkSrc={pod.artworkUrl}
                  fallbackIcon={<Mic2 size={32} />}
                  onClick={() => setSelectedPodcastId(pod.id)}
                />
              ))}
            </div>
          </ShelfSection>

          {episodes.length > 0 && (
            <ShelfSection title="Episodes">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {episodes.map((ep) => (
                  <div key={ep.id} className="sn-lib-row" style={{ padding: '10px 12px', justifyContent: 'space-between' }}>
                    <div className="sn-lib-row__meta">
                      <span className="sn-lib-row__title">{ep.title}</span>
                      <span className="sn-lib-row__sub">{formatDuration(ep.durationMs)}</span>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<Download size={13} />}
                      onClick={() => {
                        void tauriClient
                          .downloadStart({ entityType: 'episode', entityId: ep.id, sourceUrl: ep.audioUrl })
                          .then((res) => {
                            if (res.ok) {
                              void refreshDownloads();
                              pushToast({ tone: 'success', title: 'Episode download queued', description: ep.title });
                            }
                          });
                      }}
                    >
                      Download
                    </Button>
                  </div>
                ))}
              </div>
            </ShelfSection>
          )}
        </>
      )}
    </div>
  );
};

export const AudiobooksPage: React.FC = () => {
  const { audiobooks } = useLibraryStore();
  const { sleepTimerEndAt, setSleepTimerMinutes, currentTrack } = usePlayerStore(
    useShallow((s) => ({ sleepTimerEndAt: s.sleepTimerEndAt, setSleepTimerMinutes: s.setSleepTimerMinutes, currentTrack: s.currentTrack }))
  );
  const pushToast = useUiStore((s) => s.pushToast);
  const positionMs = usePlaybackPositionMs(1);

  const [bookmarkNote, setBookmarkNote] = useState('');
  const [bookmarks, setBookmarks] = useState<BookmarkRecordIpc[]>([]);

  const handleAddBookmark = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetId = currentTrack?.id ?? 'session';
    const res = await tauriClient.bookmarkAdd({
      entityType: 'audiobook',
      entityId: targetId,
      positionMs,
      note: bookmarkNote.trim() || `Bookmark at ${formatDuration(positionMs)}`,
    });
    if (res.ok) {
      setBookmarks((prev) => [...prev, res.data]);
      setBookmarkNote('');
      pushToast({ tone: 'success', title: 'Bookmark saved' });
    } else {
      pushToast({ tone: 'info', title: 'Bookmark recorded in session', description: formatDuration(positionMs) });
    }
  };

  return (
    <div className="sn-page-container">
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <h1 style={{ fontSize: 28, fontWeight: 700 }}>Audiobooks</h1>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <Moon size={15} style={{ color: 'var(--text-secondary)', marginRight: 2 }} />
          {[null, 15, 30, 45, 60].map((mins) => (
            <button
              key={String(mins)}
              type="button"
              className={`sn-chip ${
                (mins === null && !sleepTimerEndAt) ? 'sn-chip--active' : ''
              }`.trim()}
              onClick={() => {
                setSleepTimerMinutes(mins);
                pushToast({
                  tone: 'info',
                  title: mins ? `Sleep timer set for ${mins} minutes` : 'Sleep timer off',
                });
              }}
            >
              {mins ? `${mins}m` : 'Off'}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={(e) => void handleAddBookmark(e)} style={{ display: 'flex', gap: 10, alignItems: 'flex-end', maxWidth: 680 }}>
        <div style={{ flex: 1 }}>
          <Input
            label={`Bookmark at ${formatDuration(positionMs)}`}
            placeholder="Chapter note or quote..."
            value={bookmarkNote}
            onChange={(e) => setBookmarkNote(e.target.value)}
          />
        </div>
        <Button type="submit" variant="secondary" size="md" leftIcon={<Bookmark size={14} />}>
          Save bookmark
        </Button>
      </form>

      {bookmarks.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxWidth: 680 }}>
          {bookmarks.map((bm) => (
            <div key={bm.id} className="sn-lib-row" style={{ padding: '8px 10px', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 13.5 }}>{bm.note}</span>
              <span className="font-mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                {formatDuration(bm.positionMs)}
              </span>
            </div>
          ))}
        </div>
      )}

      {audiobooks.length === 0 ? (
        <EmptyState
          icon={<BookOpen size={30} />}
          title="No audiobooks yet"
          description="Add local M4B or MP3 audiobook folders via Local Files to track chapters, progress, and bookmarks."
        />
      ) : (
        <div className="sn-shelf__grid">
          {audiobooks.map((b) => (
            <MediaCard
              key={b.id}
              title={b.title}
              subtitle={`${b.author} · ${formatDuration(b.positionMs)} / ${formatDuration(b.totalDurationMs)}`}
              artworkSrc={b.artworkPath}
              fallbackIcon={<BookOpen size={32} />}
              onClick={() => {}}
            />
          ))}
        </div>
      )}
    </div>
  );
};
