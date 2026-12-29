import React, { useEffect, useRef, useState } from 'react';
import {
  Clock,
  Cloud,
  Download,
  Globe,
  Link2,
  Play,
  Plus,
  RefreshCw,
  Search as SearchIcon,
  User,
  X,
} from 'lucide-react';
import {
  Artwork,
  MediaCard,
  PlayFab,
  ShelfSection,
} from '@/components/media/MediaPrimitives';
import { TrackList } from '@/components/media/TrackList';
import { Button, EmptyState, Skeleton, Tabs } from '@/components/ui';
import { androidBridge } from '@/services/androidBridge';
import { onlineTrackToDomain, searchGlobalCatalog } from '@/services/globalMusic';
import { importPlaylistOrStreamFromLink } from '@/services/personalCloud';
import {
  getConfiguredServerUrl,
  remoteTrackToDomain,
  resolveRemoteApiStream,
  searchRemoteApiTracks,
  type RemoteApiTrack,
} from '@/services/remoteApi';
import { tauriClient } from '@/services/tauriClient';
import { toDomainTrack, useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import type { AppRoute } from '@/types/domain';
import type { OnlineTrackIpc } from '@/types/ipc';
import { formatDuration } from '@/utils/format';

type SearchFilter = 'all' | 'online' | 'tracks' | 'artists' | 'albums' | 'playlists';

const BROWSE_CATEGORIES: {
  label: string;
  bgHex: string;
  pattern: 'rings' | 'arc' | 'bars';
  route?: AppRoute;
  query?: string;
}[] = [
  { label: 'Chill', bgHex: '#23498D', pattern: 'rings', query: 'chill lofi' },
  { label: 'Commute', bgHex: '#8C7A2B', pattern: 'arc', query: 'pop upbeat' },
  { label: 'Workout', bgHex: '#8E6D24', pattern: 'bars', query: 'workout electronic' },
  { label: 'Party', bgHex: '#1F7A2E', pattern: 'bars', query: 'dance club' },
  { label: 'Sinhala & South Asian', bgHex: '#7F1D3A', pattern: 'rings', query: 'sinhala' },
  { label: 'Hindi Hits', bgHex: '#8A3B1E', pattern: 'arc', query: 'hindi' },
  { label: 'Hip-Hop', bgHex: '#4C2882', pattern: 'rings', query: 'hip hop' },
  { label: 'Focus', bgHex: '#1D5B6B', pattern: 'arc', query: 'ambient piano' },
  { label: 'Rock & Indie', bgHex: '#7A2424', pattern: 'bars', query: 'indie rock' },
  { label: 'On this phone', bgHex: '#27364B', pattern: 'rings', route: 'local-files' },
];

function isDirectUrl(raw: string): boolean {
  return /^https?:\/\/\S+$/i.test(raw.trim());
}

export const SearchPage: React.FC = () => {
  const query = useNavigationStore((s) => s.current.query ?? '');
  const navigate = useNavigationStore((s) => s.navigate);
  const {
    searchResults,
    searchHistory,
    runSearch,
    clearSearchHistory,
    removeSearchHistoryItem,
  } = useLibraryStore();
  const { setQueue, addToQueue, currentTrack, status } = usePlayerStore();
  const pushToast = useUiStore((s) => s.pushToast);

  const [inputValue, setInputValue] = useState(query);
  const lastDispatchedRef = useRef(query);

  const [filter, setFilter] = useState<SearchFilter>('all');
  const [onlineTracks, setOnlineTracks] = useState<OnlineTrackIpc[]>([]);
  const [searchingOnline, setSearchingOnline] = useState(false);

  const [remoteTracks, setRemoteTracks] = useState<RemoteApiTrack[]>([]);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [resolvingTrackId, setResolvingTrackId] = useState<string | null>(null);
  const [retryCounter, setRetryCounter] = useState(0);

  const configuredServerUrl = getConfiguredServerUrl();

  useEffect(() => {
    if (query !== lastDispatchedRef.current) {
      lastDispatchedRef.current = query;
      setInputValue(query);
    }
  }, [query]);

  useEffect(() => {
    if (inputValue === lastDispatchedRef.current) return;
    const timer = window.setTimeout(() => {
      lastDispatchedRef.current = inputValue;
      navigate('search', { query: inputValue, replace: true });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [inputValue, navigate]);

  const activeQuery = inputValue.trim();

  useEffect(() => {
    const controller = new AbortController();
    if (!activeQuery || isDirectUrl(activeQuery)) {
      void runSearch('');
      setOnlineTracks([]);
      setSearchingOnline(false);
      setRemoteTracks([]);
      setRemoteLoading(false);
      setRemoteError(null);
      return () => controller.abort();
    }

    setSearchingOnline(true);
    const hasServer = Boolean(getConfiguredServerUrl());
    if (hasServer) {
      setRemoteLoading(true);
      setRemoteError(null);
    } else {
      setRemoteTracks([]);
      setRemoteLoading(false);
      setRemoteError(null);
    }

    const timer = window.setTimeout(() => {
      void runSearch(activeQuery);

      if (hasServer) {
        void searchRemoteApiTracks(activeQuery, controller.signal).then((res) => {
          if (controller.signal.aborted) return;
          setRemoteLoading(false);
          if (res.ok) {
            setRemoteTracks(res.tracks);
            setRemoteError(null);
          } else {
            setRemoteTracks([]);
            setRemoteError(res.error ?? 'Failed to search your configured server.');
          }
        });
      }

      void searchGlobalCatalog(
        activeQuery,
        24,
        (preliminary) => {
          if (!controller.signal.aborted && preliminary.length > 0) {
            setOnlineTracks(preliminary);
            setSearchingOnline(false);
          }
        },
        controller.signal
      )
        .then((items) => {
          if (!controller.signal.aborted) {
            setOnlineTracks(items);
            setSearchingOnline(false);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setSearchingOnline(false);
          }
        });
    }, 110);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [activeQuery, runSearch, retryCounter]);

  const playRemoteTrack = async (track: RemoteApiTrack) => {
    androidBridge.haptic();
    setResolvingTrackId(track.id);
    const res = await resolveRemoteApiStream(track.id);
    setResolvingTrackId(null);
    if (!res.ok || !res.stream) {
      pushToast({
        tone: 'warning',
        title: 'Stream unavailable',
        description: res.error ?? 'Could not resolve a direct audio stream for this track.',
      });
      return;
    }
    const domainTrack = remoteTrackToDomain(track, res.stream);
    setQueue([domainTrack], 0, true);
  };

  const applyInstantQuery = (nextQuery: string) => {
    androidBridge.haptic();
    lastDispatchedRef.current = nextQuery;
    setInputValue(nextQuery);
    navigate('search', { query: nextQuery, replace: true });
  };

  const handleImportLink = async (url: string) => {
    androidBridge.haptic();
    const res = await importPlaylistOrStreamFromLink(url);
    if (res.ok && res.tracks.length > 0) {
      setQueue(res.tracks.map(onlineTrackToDomain), 0, true);
      pushToast({ tone: 'success', title: res.message });
    } else {
      pushToast({ tone: 'warning', title: 'Could not import link', description: res.message });
    }
  };

  const playOnlineIndex = (idx: number) => {
    androidBridge.haptic();
    setQueue(onlineTracks.map(onlineTrackToDomain), idx, true);
  };

  const localHits = searchResults
    ? searchResults.tracks.length +
      searchResults.albums.length +
      searchResults.artists.length +
      searchResults.playlists.length
    : 0;
  const totalHits = localHits + onlineTracks.length;
  const topTrack = searchResults?.tracks[0] ?? null;
  const topOnline = onlineTracks[0] ?? null;

  return (
    <div className="sn-oled-page">
      {/* Large Search Title + Profile Avatar (Screenshot 4) */}
      <div className="sn-oled-hero-header">
        <h1 className="sn-oled-display-title">Search</h1>
        <button
          type="button"
          className="sn-oled-avatar-btn"
          aria-label="Open Settings"
          onClick={() => {
            androidBridge.haptic();
            navigate('settings-general');
          }}
        >
          <User size={19} />
        </button>
      </div>

      {/* Rounded Dark #1C1C1E Search Input (Screenshot 4) */}
      <form
        className="sn-oled-search-box"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          applyInstantQuery(inputValue);
        }}
      >
        <SearchIcon size={18} className="sn-oled-search-box__icon" />
        <input
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          aria-label="Search any song, artist, or album"
          placeholder="Songs, artists, albums"
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          className="sn-oled-search-box__input"
        />
        {inputValue && (
          <button
            type="button"
            className="sn-oled-search-box__clear"
            aria-label="Clear search"
            onClick={() => applyInstantQuery('')}
          >
            <X size={16} />
          </button>
        )}
      </form>

      {/* Clean prompt directing user to Settings when no Server URL is configured */}
      {!configuredServerUrl && (
        <section className="sn-oled-banner-card" aria-label="Configure Server URL">
          <div className="sn-oled-banner-card__top">
            <span className="sn-oled-banner-card__badge" aria-hidden="true">
              <span className="sn-oled-banner-card__badge-inner">
                <Cloud size={14} />
              </span>
            </span>
            <div className="sn-oled-banner-card__text">
              <div className="sn-oled-banner-card__title">No API Server URL set</div>
              <div className="sn-oled-banner-card__desc">
                Add your REST API Server URL in Settings to search tracks and stream highest-bitrate audio directly in the background.
              </div>
            </div>
          </div>
          <div className="sn-oled-banner-card__actions">
            <button
              type="button"
              className="sn-oled-white-pill"
              onClick={() => navigate('settings-general')}
            >
              Open Settings
            </button>
          </div>
        </section>
      )}

      {/* Remote Server API Results (with loading, error, empty & Retry button) */}
      {activeQuery && !isDirectUrl(activeQuery) && configuredServerUrl && (
        <section className="sn-oled-section" aria-label="Server API results">
          <div className="sn-oled-section__row">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Cloud size={16} style={{ color: 'var(--accent-primary)' }} />
              <h2 className="sn-oled-section__title">Server API Results</h2>
            </div>
            <button
              type="button"
              className="sn-oled-clear-link"
              onClick={() => setRetryCounter((n) => n + 1)}
            >
              <RefreshCw size={14} style={{ marginRight: 4, verticalAlign: 'middle' }} />
              Retry
            </button>
          </div>

          {!remoteLoading && remoteError && (
            <div
              role="alert"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                padding: '10px 14px',
                borderRadius: 12,
                backgroundColor: 'var(--status-danger-soft)',
                border: '1px solid var(--status-danger)',
                color: '#FFFFFF',
                fontSize: 13.5,
              }}
            >
              <span style={{ flex: 1, minWidth: 0, wordBreak: 'break-word' }}>{remoteError}</span>
              <Button variant="primary" size="sm" onClick={() => setRetryCounter((n) => n + 1)}>
                Retry
              </Button>
            </div>
          )}

          {remoteLoading ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <Skeleton width={52} height={52} />
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <Skeleton width="58%" height={15} />
                    <Skeleton width="34%" height={12} />
                  </div>
                </div>
              ))}
            </div>
          ) : remoteError ? (
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <Button variant="secondary" size="sm" onClick={() => navigate('settings-general')}>
                Edit Server URL in Settings
              </Button>
            </div>
          ) : remoteTracks.length === 0 ? (
            <EmptyState
              icon={<SearchIcon size={24} />}
              title={`No server tracks for "${activeQuery}"`}
              description="Try another search query or retry against your server."
              action={
                <Button variant="secondary" size="sm" onClick={() => setRetryCounter((n) => n + 1)}>
                  Retry
                </Button>
              }
            />
          ) : (
            <div className="sn-oled-track-list">
              {remoteTracks.map((item) => {
                const active = currentTrack?.id === `remote:${item.id}`;
                const busy = resolvingTrackId === item.id;
                return (
                  <div
                    key={item.id}
                    className={`sn-song-mix-row ${active ? 'sn-song-mix-row--active' : ''}`.trim()}
                  >
                    <button
                      type="button"
                      className="sn-song-mix-row__main"
                      disabled={busy}
                      onClick={() => void playRemoteTrack(item)}
                    >
                      <Artwork src={item.artworkUrl} alt={item.title} size={52} />
                      <div className="sn-song-mix-row__meta">
                        <span className="sn-song-mix-row__title">{item.title}</span>
                        <span className="sn-song-mix-row__artist">
                          {busy ? 'Resolving highest-bitrate stream…' : `${item.artist}${item.durationMs > 0 ? ` · ${formatDuration(item.durationMs)}` : ''}`}
                        </span>
                      </div>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Direct Audio Stream / M3U Playlist Link Quick Action */}
      {isDirectUrl(activeQuery) && (
        <div className="sn-direct-stream-card">
          <div className="sn-apple-import-card__icon">
            <Link2 size={20} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
              Play or Import Stream / Playlist Link
            </div>
            <div
              style={{
                fontSize: 12.5,
                color: 'var(--text-secondary)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {activeQuery}
            </div>
          </div>
          <Button variant="primary" size="sm" leftIcon={<Play size={14} />} onClick={() => void handleImportLink(activeQuery)}>
            Play Link
          </Button>
        </div>
      )}

      {!activeQuery ? (
        <>
          {/* Vertical Recent Searches List with Clock Icon & Individual X (Screenshot 4) */}
          {searchHistory.length > 0 && (
            <section className="sn-oled-section">
              <div className="sn-oled-section__row">
                <h2 className="sn-oled-section__title">Recent searches</h2>
                <button
                  type="button"
                  className="sn-oled-clear-link"
                  onClick={() => void clearSearchHistory()}
                >
                  Clear
                </button>
              </div>

              <div className="sn-recent-list">
                {searchHistory.slice(0, 6).map((term) => (
                  <div key={term} className="sn-recent-row">
                    <button
                      type="button"
                      className="sn-recent-row__main"
                      onClick={() => applyInstantQuery(term)}
                    >
                      <Clock size={18} className="sn-recent-row__clock" />
                      <span className="sn-recent-row__term">{term}</span>
                    </button>
                    <button
                      type="button"
                      className="sn-recent-row__remove"
                      aria-label={`Remove ${term} from recent searches`}
                      onClick={() => removeSearchHistoryItem(term)}
                    >
                      <X size={17} />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Browse categories 2-Column Colored Tiles with Geometric Line-Art Watermarks (Screenshot 4) */}
          <section className="sn-oled-section">
            <h2 className="sn-oled-section__title">Browse categories</h2>
            <div className="sn-cat-cards-grid">
              {BROWSE_CATEGORIES.map((cat) => (
                <button
                  key={cat.label}
                  type="button"
                  className="sn-cat-card"
                  style={{ backgroundColor: cat.bgHex }}
                  onClick={() => {
                    androidBridge.haptic();
                    if (cat.route) navigate(cat.route);
                    else if (cat.query) applyInstantQuery(cat.query);
                  }}
                >
                  <svg
                    className="sn-cat-card__watermark"
                    viewBox="0 0 100 100"
                    fill="none"
                    aria-hidden="true"
                  >
                    {cat.pattern === 'rings' ? (
                      <>
                        <circle cx="84" cy="18" r="22" stroke="rgba(255,255,255,0.24)" strokeWidth="2.5" />
                        <circle cx="84" cy="18" r="34" stroke="rgba(255,255,255,0.2)" strokeWidth="2.5" />
                        <circle cx="84" cy="18" r="46" stroke="rgba(255,255,255,0.16)" strokeWidth="2.5" />
                      </>
                    ) : cat.pattern === 'arc' ? (
                      <circle cx="96" cy="24" r="38" stroke="rgba(255,255,255,0.24)" strokeWidth="2.5" />
                    ) : (
                      <>
                        <rect x="52" y="10" width="7" height="28" rx="3.5" stroke="rgba(255,255,255,0.24)" strokeWidth="2" />
                        <rect x="64" y="10" width="7" height="38" rx="3.5" stroke="rgba(255,255,255,0.24)" strokeWidth="2" />
                        <rect x="76" y="10" width="7" height="34" rx="3.5" stroke="rgba(255,255,255,0.24)" strokeWidth="2" />
                        <rect x="88" y="10" width="7" height="26" rx="3.5" stroke="rgba(255,255,255,0.24)" strokeWidth="2" />
                      </>
                    )}
                  </svg>
                  <span className="sn-cat-card__label">{cat.label}</span>
                </button>
              ))}
            </div>
          </section>
        </>
      ) : !isDirectUrl(activeQuery) ? (
        <>
          <Tabs<SearchFilter>
            layoutId="search-filter-tabs"
            value={filter}
            onChange={setFilter}
            ariaLabel="Search result categories"
            options={[
              { id: 'all', label: 'All' },
              { id: 'online', label: `Full Songs (${onlineTracks.length})` },
              { id: 'tracks', label: `On Phone (${searchResults?.tracks.length ?? 0})` },
              { id: 'artists', label: 'Artists' },
              { id: 'albums', label: 'Albums' },
            ]}
          />

          {searchingOnline && totalHits === 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} aria-label="Searching global music">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '6px 4px' }}>
                  <Skeleton width={52} height={52} />
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <Skeleton width="48%" height={16} />
                    <Skeleton width="30%" height={13} />
                  </div>
                </div>
              ))}
            </div>
          ) : totalHits === 0 && !searchingOnline ? (
            <EmptyState
              icon={<SearchIcon size={28} />}
              title={`No songs matched "${activeQuery}"`}
              description="Try another artist or song name, connect your Personal Cloud in Settings, or import audio files stored on this phone."
              action={
                <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
                  <Button variant="primary" size="sm" onClick={() => navigate('settings-general')}>
                    Personal Cloud &amp; Links
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      if (androidBridge.isAndroid()) androidBridge.pickSafAudioFiles();
                      else navigate('local-files');
                    }}
                  >
                    On this phone
                  </Button>
                </div>
              }
            />
          ) : (
            <>
              {filter === 'all' && (topTrack || topOnline) && (
                <section className="sn-oled-section">
                  <h2 className="sn-oled-section__title">Top result</h2>
                  {topTrack ? (
                    <div
                      role="button"
                      tabIndex={0}
                      className="sn-top-match-card"
                      onClick={() => setQueue([toDomainTrack(topTrack)], 0, true)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setQueue([toDomainTrack(topTrack)], 0, true);
                        }
                      }}
                    >
                      <Artwork src={topTrack.artworkPath} alt={topTrack.title} size={76} />
                      <div className="sn-top-match-card__meta">
                        <span className="sn-eyebrow-mono">ON THIS PHONE · LOSSLESS</span>
                        <div className="sn-top-match-card__title">{topTrack.title}</div>
                        <div className="sn-top-match-card__sub">
                          {topTrack.artistName} · {formatDuration(topTrack.durationMs)}
                        </div>
                      </div>
                      <PlayFab
                        size="md"
                        aria-label={`Play ${topTrack.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setQueue([toDomainTrack(topTrack)], 0, true);
                        }}
                      />
                    </div>
                  ) : (
                    topOnline && (
                      <div
                        role="button"
                        tabIndex={0}
                        className="sn-top-match-card"
                        onClick={() => playOnlineIndex(0)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            playOnlineIndex(0);
                          }
                        }}
                      >
                        <Artwork src={topOnline.artworkUrl} alt={topOnline.title} size={76} />
                        <div className="sn-top-match-card__meta">
                          <span className="sn-eyebrow-mono">
                            FULL SONG · {topOnline.providerName.toUpperCase()}
                          </span>
                          <div className="sn-top-match-card__title">{topOnline.title}</div>
                          <div className="sn-top-match-card__sub">
                            {topOnline.artistName}
                            {topOnline.durationMs > 0 ? ` · ${formatDuration(topOnline.durationMs)}` : ''}
                          </div>
                        </div>
                        <PlayFab
                          size="md"
                          aria-label={`Play ${topOnline.title}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            playOnlineIndex(0);
                          }}
                        />
                      </div>
                    )
                  )}
                </section>
              )}

              {(filter === 'all' || filter === 'online') && onlineTracks.length > 0 && (
                <section className="sn-oled-section">
                  <div className="sn-oled-section__row">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Globe size={16} style={{ color: 'var(--accent-primary)' }} />
                      <h2 className="sn-oled-section__title">Songs</h2>
                    </div>
                    <button
                      type="button"
                      className="sn-oled-clear-link"
                      onClick={() => playOnlineIndex(0)}
                    >
                      Play all
                    </button>
                  </div>

                  <div className="sn-oled-track-list">
                    {onlineTracks.map((item, idx) => {
                      const active = currentTrack?.id === item.id;
                      const playingThis = active && status === 'playing';
                      return (
                        <div
                          key={item.id}
                          className={`sn-song-mix-row ${active ? 'sn-song-mix-row--active' : ''}`.trim()}
                        >
                          <button
                            type="button"
                            className="sn-song-mix-row__main"
                            onClick={() => playOnlineIndex(idx)}
                          >
                            <Artwork src={item.artworkUrl} alt={item.title} size={52} />
                            <div className="sn-song-mix-row__meta">
                              <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                                {playingThis && (
                                  <span className="sn-eq-bars" aria-hidden="true">
                                    <span />
                                    <span />
                                    <span />
                                    <span />
                                  </span>
                                )}
                                <span className="sn-song-mix-row__title">{item.title}</span>
                              </div>
                              <span className="sn-song-mix-row__artist">
                                {item.artistName} · {item.providerName}
                                {item.durationMs > 0 ? ` · ${formatDuration(item.durationMs)}` : ''}
                              </span>
                            </div>
                          </button>

                          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <button
                              type="button"
                              className="sn-more-pill"
                              aria-label={`Add ${item.title} to queue`}
                              onClick={() => {
                                androidBridge.haptic();
                                addToQueue(onlineTrackToDomain(item));
                                pushToast({ tone: 'info', title: 'Added to queue', description: item.title });
                              }}
                            >
                              <Plus size={15} />
                            </button>
                            {item.downloadable && (
                              <button
                                type="button"
                                className="sn-more-pill"
                                aria-label={`Download ${item.title}`}
                                onClick={() => {
                                  void tauriClient
                                    .downloadStart({
                                      entityType: 'track',
                                      entityId: item.id,
                                      sourceUrl: item.streamUrl,
                                    })
                                    .then((r) => {
                                      if (r.ok) {
                                        pushToast({
                                          tone: 'success',
                                          title: 'Saved to Downloads',
                                          description: item.title,
                                        });
                                      }
                                    });
                                }}
                              >
                                <Download size={14} />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {(filter === 'all' || filter === 'tracks') &&
                searchResults &&
                searchResults.tracks.length > 0 && (
                  <ShelfSection title="On this phone">
                    <TrackList tracks={searchResults.tracks} showAlbum={false} />
                  </ShelfSection>
                )}

              {(filter === 'all' || filter === 'artists') &&
                searchResults &&
                searchResults.artists.length > 0 && (
                  <ShelfSection title="Artists">
                    <div className="sn-shelf__grid">
                      {searchResults.artists.map((ar) => (
                        <MediaCard
                          key={ar.id}
                          title={ar.name}
                          subtitle="Artist"
                          artworkSrc={ar.artworkPath}
                          circle
                          fallbackKind="artist"
                          onClick={() => navigate('artist-detail', { entityId: ar.id })}
                        />
                      ))}
                    </div>
                  </ShelfSection>
                )}

              {(filter === 'all' || filter === 'albums') &&
                searchResults &&
                searchResults.albums.length > 0 && (
                  <ShelfSection title="Albums">
                    <div className="sn-shelf__grid">
                      {searchResults.albums.map((al) => (
                        <MediaCard
                          key={al.id}
                          title={al.title}
                          subtitle={al.artistName}
                          artworkSrc={al.artworkPath}
                          fallbackKind="album"
                          onClick={() => navigate('album-detail', { entityId: al.id })}
                        />
                      ))}
                    </div>
                  </ShelfSection>
                )}
            </>
          )}
        </>
      ) : null}
    </div>
  );
};
