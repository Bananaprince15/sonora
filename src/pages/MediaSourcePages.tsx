import React, { useEffect, useState } from 'react';
import { open as openNativeDialog } from '@tauri-apps/plugin-dialog';
import {
  Bookmark,
  BookOpen,
  Download,
  FolderOpen,
  FolderPlus,
  Mic2,
  Moon,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Trash2,
} from 'lucide-react';
import { TrackList } from '@/components/media/TrackList';
import { Badge, Button, Card, EmptyState, Input, Tabs } from '@/components/ui';
import { tauriClient } from '@/services/tauriClient';
import { useLibraryStore } from '@/stores/libraryStore';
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

  const localTracks = tracks.filter((t) => {
    if (t.providerId !== 'local') return false;
    if (filter === 'duplicates') return t.isDuplicate;
    if (filter === 'missing') return t.isMissing;
    return true;
  });

  const handleBrowseFolder = async () => {
    if (!tauriClient.isDesktop()) {
      pushToast({
        tone: 'warning',
        title: 'Desktop Runtime Required',
        description: 'Native Explorer folder picker is available when running the desktop application.',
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
          title: res.ok ? 'Folder Scanned' : 'Scan Notice',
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
    pushToast({ tone: res.ok ? 'success' : 'warning', title: res.ok ? 'Folder Scanned' : 'Scan Notice', description: res.message });
    if (res.ok) setFolderPath('');
  };

  const handleRescanAll = async () => {
    setScanning(true);
    const msg = await rescanAllFolders();
    setScanning(false);
    pushToast({ tone: 'info', title: 'Library Rescan Complete', description: msg });
  };

  return (
    <div className="sn-page-container">
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800 }}>Local Music Library</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: 13.5 }}>
            Watched folders for FLAC, MP3, WAV, OGG, and M4A with Lofty tag/artwork extraction, duplicate detection, and missing-file checks.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Badge tone="accent">Never uploaded without consent</Badge>
          <Button variant="secondary" size="sm" leftIcon={<RefreshCw size={14} />} loading={scanning} onClick={() => void handleRescanAll()}>
            Rescan All
          </Button>
        </div>
      </div>

      <Card>
        <form onSubmit={(e) => void handleAddFolder(e)} style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 220 }}>
            <Input
              label="Add Watched Music Folder Path"
              placeholder="C:\Users\YourName\Music or /home/user/Music"
              value={folderPath}
              onChange={(e) => setFolderPath(e.target.value)}
            />
          </div>
          <Button type="button" variant="secondary" size="md" leftIcon={<FolderOpen size={15} />} onClick={() => void handleBrowseFolder()}>
            Browse Folder…
          </Button>
          <Button type="submit" variant="primary" size="md" leftIcon={<FolderPlus size={15} />} loading={scanning}>
            Add &amp; Scan
          </Button>
        </form>

        {folders.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 14 }}>
            {folders.map((f) => (
              <div
                key={f.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 12px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-surface-elevated)',
                }}
              >
                <div>
                  <div className="font-mono" style={{ fontSize: 12.5 }}>{f.path}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
                    {f.trackCount} tracks · {f.autoScan ? 'Auto-watching changes' : 'Manual scan'}
                  </div>
                </div>
                <Button variant="ghost" size="icon" aria-label={`Remove folder ${f.path}`} onClick={() => void removeLocalFolder(f.id)}>
                  <Trash2 size={14} />
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Tabs<'all' | 'duplicates' | 'missing'>
        layoutId="local-files-filter"
        value={filter}
        onChange={setFilter}
        options={[
          { id: 'all', label: `All Local (${tracks.filter((t) => t.providerId === 'local').length})` },
          { id: 'duplicates', label: `Duplicates (${tracks.filter((t) => t.isDuplicate).length})` },
          { id: 'missing', label: `Missing (${tracks.filter((t) => t.isMissing).length})` },
        ]}
      />

      <TrackList
        tracks={localTracks}
        emptyFallback={
          <EmptyState
            icon={<FolderOpen size={22} />}
            title="No Matching Local Audio Files"
            description="Enter any directory containing MP3, FLAC, WAV, OGG, or M4A audio files above to scan and play locally."
          />
        }
      />
    </div>
  );
};

export const DownloadsPage: React.FC = () => {
  const { downloads, storageUsage, refreshDownloads } = useLibraryStore();
  const pushToast = useUiStore((s) => s.pushToast);

  return (
    <div className="sn-page-container">
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800 }}>Downloads &amp; Offline Library</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: 13.5 }}>
            Resumable downloads strictly for permitted podcast enclosures, public-domain audiobooks, and authorized servers.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {storageUsage && (
            <Badge tone="accent">
              {storageUsage.completedCount} offline · {formatBytes(storageUsage.totalBytes)}
            </Badge>
          )}
          <Button variant="secondary" size="sm" leftIcon={<RefreshCw size={14} />} onClick={() => void refreshDownloads()}>
            Refresh
          </Button>
        </div>
      </div>

      {downloads.length === 0 ? (
        <EmptyState
          icon={<Download size={22} />}
          title="No Active or Completed Downloads"
          description="Download eligible podcast episodes or authorized tracks to play offline. SONORA never bypasses DRM."
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {downloads.map((d) => {
            const pct = d.totalBytes > 0 ? Math.min(100, Math.round((d.bytesDownloaded / d.totalBytes) * 100)) : 0;
            return (
              <Card key={d.id} elevated style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, padding: 14 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Badge tone={d.status === 'completed' ? 'success' : d.status === 'failed' ? 'danger' : 'accent'}>
                      {d.status}
                    </Badge>
                    <span className="font-mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      {formatBytes(d.bytesDownloaded)} {d.totalBytes > 0 ? `/ ${formatBytes(d.totalBytes)} (${pct}%)` : ''}
                    </span>
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-tertiary)', marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {d.sourceUrl}
                  </div>
                  {d.errorMessage && <div style={{ fontSize: 12, color: 'var(--status-danger)', marginTop: 2 }}>{d.errorMessage}</div>}
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {d.status === 'downloading' && (
                    <Button
                      variant="secondary"
                      size="icon"
                      aria-label="Pause download"
                      onClick={() => void tauriClient.downloadPause(d.id).then(() => refreshDownloads())}
                    >
                      <Pause size={14} />
                    </Button>
                  )}
                  {(d.status === 'paused' || d.status === 'failed') && (
                    <Button
                      variant="primary"
                      size="icon"
                      aria-label="Resume download"
                      onClick={() => void tauriClient.downloadResume(d.id).then(() => refreshDownloads())}
                    >
                      <Play size={14} />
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
                    <Trash2 size={14} />
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const PodcastsPage: React.FC = () => {
  const { podcasts, refreshPodcasts, refreshDownloads } = useLibraryStore();
  const { positionMs, seek } = usePlayerStore();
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
      pushToast({ tone: 'success', title: `Subscribed to ${res.data.title}`, description: `${res.data.episodeCount} episodes indexed` });
    } else {
      pushToast({ tone: 'error', title: 'Subscription Failed', description: res.error.message });
    }
  };

  return (
    <div className="sn-page-container">
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800 }}>Podcasts</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: 13.5 }}>
            Standard RSS/Atom podcast subscriptions with ±15s / ±30s skip, playback speed, progress resume, and episode downloads.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <Button variant="secondary" size="sm" leftIcon={<RotateCcw size={13} />} onClick={() => seek(Math.max(0, positionMs - 15_000))}>
            -15s
          </Button>
          <Button variant="secondary" size="sm" leftIcon={<RotateCw size={13} />} onClick={() => seek(positionMs + 30_000)}>
            +30s
          </Button>
        </div>
      </div>

      <Card>
        <form onSubmit={(e) => void handleSubscribe(e)} style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
          <div style={{ flex: 1 }}>
            <Input
              label="Subscribe via Podcast RSS Feed URL"
              placeholder="https://feeds.example.org/podcast.xml"
              value={feedUrl}
              onChange={(e) => setFeedUrl(e.target.value)}
            />
          </div>
          <Button type="submit" variant="primary" size="md" loading={subscribing}>
            Subscribe
          </Button>
        </form>
      </Card>

      {podcasts.length === 0 ? (
        <EmptyState
          icon={<Mic2 size={22} />}
          title="No Podcast Subscriptions Yet"
          description="Enter any standard RSS 2.0 podcast feed URL above to subscribe, browse episodes, and download audio enclosures."
        />
      ) : (
        <div className="sn-grid-2">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {podcasts.map((pod) => (
              <Card
                key={pod.id}
                interactive
                elevated={selectedPodcastId === pod.id}
                onClick={() => setSelectedPodcastId(pod.id)}
                style={{ cursor: 'pointer', padding: 14 }}
              >
                <div style={{ fontWeight: 700, fontSize: 15 }}>{pod.title}</div>
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{pod.author} · {pod.episodeCount} episodes</div>
              </Card>
            ))}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {episodes.map((ep) => (
              <Card key={ep.id} style={{ padding: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>{ep.title}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{formatDuration(ep.durationMs)}</div>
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
              </Card>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export const AudiobooksPage: React.FC = () => {
  const { audiobooks } = useLibraryStore();
  const { sleepTimerEndAt, setSleepTimerMinutes, positionMs, currentTrack } = usePlayerStore();
  const pushToast = useUiStore((s) => s.pushToast);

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
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800 }}>Audiobooks</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: 13.5 }}>
            Chaptered local M4B/MP3 audiobooks with bookmarks, variable speed, resume, and sleep timer.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <Moon size={15} style={{ color: 'var(--accent-primary)' }} />
          {[null, 15, 30, 45, 60].map((mins) => (
            <Button
              key={String(mins)}
              variant={
                (mins === null && !sleepTimerEndAt) || (mins !== null && sleepTimerEndAt !== null)
                  ? 'secondary'
                  : 'ghost'
              }
              size="sm"
              onClick={() => {
                setSleepTimerMinutes(mins);
                pushToast({
                  tone: 'info',
                  title: mins ? `Sleep timer set for ${mins} minutes` : 'Sleep timer turned off',
                });
              }}
            >
              {mins ? `${mins}m` : 'Off'}
            </Button>
          ))}
        </div>
      </div>

      <Card>
        <form onSubmit={(e) => void handleAddBookmark(e)} style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
          <div style={{ flex: 1 }}>
            <Input
              label={`Add Bookmark at ${formatDuration(positionMs)}`}
              placeholder="Chapter note or memorable quote..."
              value={bookmarkNote}
              onChange={(e) => setBookmarkNote(e.target.value)}
            />
          </div>
          <Button type="submit" variant="primary" size="md" leftIcon={<Bookmark size={14} />}>
            Save Bookmark
          </Button>
        </form>
        {bookmarks.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 12 }}>
            {bookmarks.map((bm) => (
              <div key={bm.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, padding: '6px 10px', background: 'var(--bg-surface-elevated)', borderRadius: 'var(--radius-sm)' }}>
                <span>{bm.note}</span>
                <span className="font-mono">{formatDuration(bm.positionMs)}</span>
              </div>
            ))}
          </div>
        )}
      </Card>

      {audiobooks.length === 0 ? (
        <EmptyState
          icon={<BookOpen size={22} />}
          title="No Audiobooks Added Yet"
          description="Drop local M4B or MP3 audiobook folders into Local Files to browse chapters, save bookmarks, and track reading progress."
        />
      ) : (
        <div className="sn-card-grid">
          {audiobooks.map((b) => (
            <Card key={b.id} elevated style={{ padding: 14 }}>
              <div style={{ fontWeight: 700 }}>{b.title}</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{b.author}</div>
              <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)', marginTop: 4 }}>
                {formatDuration(b.positionMs)} / {formatDuration(b.totalDurationMs)}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};
