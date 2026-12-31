import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Cloud,
  Download,
  Globe,
  Heart,
  Link2,
  ListPlus,
  ListStart,
  Loader2,
  Play,
  Radio,
  RefreshCw,
  Search as SearchIcon,
  User,
  WifiOff,
  X,
} from 'lucide-react';
import { ActiveLevelBars } from '@/components/media/ActiveLevelBars';
import {
  Artwork,
  MediaCard,
  PlayFab,
  ShelfSection,
} from '@/components/media/MediaPrimitives';
import { SwipeableTrackRow } from '@/components/media/SwipeableTrackRow';
import { TrackList } from '@/components/media/TrackList';
import { Button, EmptyState, Skeleton, Tabs } from '@/components/ui';
import { androidBridge } from '@/services/androidBridge';
import { onlineTrackToDomain } from '@/services/globalMusic';
import {
  searchOfficialItunesCatalog,
  type OfficialCatalogTrack,
} from '@/services/itunesCatalog';
import { importPlaylistOrStreamFromLink } from '@/services/personalCloud';
import {
  getAllConfiguredServerUrls,
  matchAndResolveOfficialTrack,
  officialTrackToDomain,
} from '@/services/remoteApi';
import { startSongRadio } from '@/services/songRadioService';
import { useContextPreviewStore } from '@/stores/contextPreviewStore';
import { toDomainTrack, useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { useOfflineCacheStore } from '@/stores/offlineCacheStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import type { AppRoute, Track } from '@/types/domain';
import { formatDuration } from '@/utils/format';

type SearchFilter = 'all' | 'catalog' | 'tracks' | 'artists' | 'albums';

const BROWSE_CATEGORIES: {
  label: string;
  bgHex: string;
  pattern: 'rings' | 'arc' | 'bars';
  route?: AppRoute;
  query?: string;
}[] = [
  { label: 'Chill', bgHex: '#23498D', pattern: 'rings', query: 'chill acoustic' },
  { label: 'Commute', bgHex: '#8C7A2B', pattern: 'arc', query: 'pop hits' },
  { label: 'Workout', bgHex: '#8E6D24', pattern: 'bars', query: 'workout electronic' },
  { label: 'Party', bgHex: '#1F7A2E', pattern: 'bars', query: 'dance club' },
  { label: 'Sinhala & South Asian', bgHex: '#7F1D3A', pattern: 'rings', query: 'sinhala' },
  { label: 'Hindi Hits', bgHex: '#8A3B1E', pattern: 'arc', query: 'hindi' },
  { label: 'Hip-Hop', bgHex: '#2F3640', pattern: 'rings', query: 'hip hop' },
  { label: 'Focus', bgHex: '#1D5B6B', pattern: 'arc', query: 'ambient piano' },
  { label: 'Rock & Indie', bgHex: '#7A2424', pattern: 'bars', query: 'indie rock' },
  { label: 'On this phone', bgHex: '#27364B', pattern: 'rings', route: 'local-files' },
];

function isDirectUrl(raw: string): boolean {
  return /^https?:\/\/\S+$/i.test(raw.trim());
}

function catalogPreviewTrack(item: OfficialCatalogTrack): Track {
  return {
    id: item.id,
    providerId: 'remote_api',
    title: item.title,
    artistName: item.artist,
    albumTitle: item.album,
    discNumber: 1,
    durationMs: item.durationMs,
    fullDurationMs: item.durationMs,
    releaseYear: item.releaseYear,
    genre: item.genre,
    artworkPath: item.artworkUrl,
    sourceUri: item.id,
    previewFallbackUri: item.previewUrl,
    liked: false,
    playCount: 0,
    dateAdded: new Date().toISOString(),
  };
}

export const SearchPage: React.FC = () => {
  const query = useNavigationStore((s) => s.current.query ?? '');
  const navigate = useNavigationStore((s) => s.navigate);
  const {
    searchResults,
    searchHistory,
    likedSongs,
    tracks: libraryTracks,
    isTrackLiked,
    toggleLikeTrackRecord,
    runSearch,
    clearSearchHistory,
    removeSearchHistoryItem,
  } = useLibraryStore();
  const { setQueue, addToQueue, playNextInQueue, currentTrack, status } = usePlayerStore();
  const { downloadTrack, isDownloaded, progressById, items: offlineItems } = useOfflineCacheStore();
  const pushToast = useUiStore((s) => s.pushToast);
  const offlineMode = useUiStore((s) => s.offlineMode);

  const [inputValue, setInputValue] = useState(query);
  const lastDispatchedRef = useRef(query);

  const [filter, setFilter] = useState<SearchFilter>('all');
  const [catalogTracks, setCatalogTracks] = useState<OfficialCatalogTrack[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [retryCounter, setRetryCounter] = useState(0);

  const configuredServers = getAllConfiguredServerUrls();
  const hasServer = configuredServers.length > 0;

  useEffect(() => {
    if (query !== lastDispatchedRef.current) {
      lastDispatchedRef.current = query;
      setInputValue(query);
    }
  }, [query]);

  const activeQuery = inputValue.trim();

  // Instant (<15ms) local library match (Liked Songs, Downloads, Local files) before network returns
  const instantLibraryTracks = useMemo(() => {
    const q = activeQuery.toLowerCase();
    if (!q || isDirectUrl(activeQuery)) return [];
    const seen = new Set<string>();
    const matches: Track[] = [];
    const pushIfMatch = (track: Track) => {
      if (seen.has(track.id)) return;
      const hay = `${track.title} ${track.artistName} ${track.albumTitle}`.toLowerCase();
      if (hay.includes(q)) {
        seen.add(track.id);
        matches.push(track);
      }
    };
    for (const liked of likedSongs) pushIfMatch(toDomainTrack(liked));
    for (const dl of offlineItems) {
      const hay = `${dl.title} ${dl.artistName} ${dl.albumTitle}`.toLowerCase();
      if (hay.includes(q) && !seen.has(dl.trackId)) {
        seen.add(dl.trackId);
        matches.push({
          id: dl.trackId,
          providerId: 'local',
          title: dl.title,
          artistName: dl.artistName,
          albumTitle: dl.albumTitle || 'Offline Download',
          discNumber: 1,
          durationMs: dl.durationMs ?? 0,
          artworkPath: dl.localArtworkPath ?? dl.remoteArtworkUrl ?? null,
          sourceUri: dl.localAudioPath || dl.trackId,
          liked: isTrackLiked(dl.trackId),
          playCount: 0,
          dateAdded: new Date(dl.downloadedAtMs || Date.now()).toISOString(),
        });
      }
    }
    for (const local of libraryTracks) pushIfMatch(toDomainTrack(local));
    return matches.slice(0, 6);
  }, [activeQuery, likedSongs, offlineItems, libraryTracks, isTrackLiked]);

  const liveSuggestions = useMemo(() => {
    const q = activeQuery.toLowerCase();
    if (q.length < 2 || isDirectUrl(activeQuery)) return [];
    const seen = new Set<string>([q]);
    const list: Array<{ label: string; kind: 'history' | 'artist' | 'song' }> = [];

    for (const term of searchHistory) {
      const low = term.toLowerCase();
      if (low.includes(q) && !seen.has(low)) {
        seen.add(low);
        list.push({ label: term, kind: 'history' });
      }
      if (list.length >= 6) return list;
    }

    for (const t of catalogTracks) {
      const art = t.artist?.trim();
      if (art && !seen.has(art.toLowerCase())) {
        seen.add(art.toLowerCase());
        list.push({ label: art, kind: 'artist' });
      }
      if (list.length >= 6) return list;
    }

    for (const t of likedSongs) {
      const title = t.title?.trim();
      if (title && title.toLowerCase().includes(q) && !seen.has(title.toLowerCase())) {
        seen.add(title.toLowerCase());
        list.push({ label: title, kind: 'song' });
      }
      if (list.length >= 6) return list;
    }
    return list;
  }, [activeQuery, searchHistory, catalogTracks, likedSongs]);

  // Official iTunes Search API catalog lookup with single 280ms debounce + AbortController
  useEffect(() => {
    const controller = new AbortController();
    if (!activeQuery || isDirectUrl(activeQuery)) {
      void runSearch('');
      setCatalogTracks([]);
      setCatalogLoading(false);
      setCatalogError(null);
      setStreamError(null);
      return () => controller.abort();
    }

    if (offlineMode) {
      void runSearch(activeQuery);
      setCatalogTracks([]);
      setCatalogLoading(false);
      setCatalogError(null);
      setStreamError(null);
      return () => controller.abort();
    }

    setCatalogLoading(true);
    setCatalogError(null);
    setStreamError(null);

    const timer = window.setTimeout(() => {
      if (inputValue !== lastDispatchedRef.current) {
        lastDispatchedRef.current = inputValue;
        navigate('search', { query: inputValue, replace: true });
      }
      void runSearch(activeQuery);

      void (async () => {
        try {
          const res = await searchOfficialItunesCatalog(activeQuery, 25, controller.signal);
          if (controller.signal.aborted) return;
          if (res.ok) {
            setCatalogTracks(res.tracks);
            setCatalogError(null);
          } else {
            setCatalogTracks([]);
            setCatalogError(res.error ?? 'Failed to load official catalog.');
          }
        } catch (err) {
          if (!controller.signal.aborted) {
            setCatalogTracks([]);
            setCatalogError(err instanceof Error ? err.message : 'Catalog search failed.');
          }
        } finally {
          if (!controller.signal.aborted) {
            setCatalogLoading(false);
          }
        }
      })();
    }, 280);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [activeQuery, inputValue, navigate, offlineMode, runSearch, retryCounter]);

  const resolveAndPlayOfficial = async (
    item: OfficialCatalogTrack,
    mode: 'play' | 'next' | 'queue' = 'play'
  ) => {
    androidBridge.haptic();
    if (mode === 'next' || mode === 'queue') {
      const queuedTrack = catalogPreviewTrack(item);
      if (mode === 'next') {
        playNextInQueue(queuedTrack);
        pushToast({
          tone: 'success',
          title: 'Playing Next',
          description: item.title,
          artworkUrl: item.artworkUrl,
          iconKind: 'next',
        });
      } else {
        addToQueue(queuedTrack);
        pushToast({
          tone: 'info',
          title: 'Added to Queue',
          description: item.title,
          artworkUrl: item.artworkUrl,
          iconKind: 'queue',
        });
      }
      return;
    }

    setStreamError(null);
    setResolvingId(item.id);
    try {
      const res = await matchAndResolveOfficialTrack(item);
      if (!res.ok || !res.stream) {
        const msg = res.error ?? 'Could not match an official audio stream for this track.';
        setStreamError(`${item.title}: ${msg}`);
        usePlayerStore.getState().showFailedTrack(
          officialTrackToDomain(item, { url: '', mimeType: null, bitrateKbps: null, codec: null }),
          msg
        );
        pushToast({
          tone: res.errorCode === 'no_server_url' ? 'warning' : 'error',
          title: res.errorCode === 'no_server_url' ? 'Server URL required' : 'Stream unavailable',
          description: msg,
        });
        return;
      }

      const domainTrack = officialTrackToDomain(item, res.stream, res.matchedTrackId, res.fallbackStreams);
      setQueue([domainTrack], 0, true);
      if (res.matchedChannel && res.matchedChannel !== 'Offline Cache') {
        pushToast({
          tone: 'success',
          title: item.title,
          description: `Matched ${res.matchedChannel}${res.stream.bitrateKbps ? ` · ${res.stream.bitrateKbps} kbps` : ''}`,
          artworkUrl: item.artworkUrl,
          iconKind: 'success',
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected playback error.';
      setStreamError(`${item.title}: ${msg}`);
      if (mode === 'play') {
        usePlayerStore.getState().showFailedTrack(
          officialTrackToDomain(item, { url: '', mimeType: null, bitrateKbps: null, codec: null }),
          msg
        );
      }
    } finally {
      setResolvingId(null);
    }
  };

  const handleDownloadOfficial = async (item: OfficialCatalogTrack) => {
    androidBridge.haptic();
    const res = await downloadTrack(catalogPreviewTrack(item));
    pushToast({
      tone: res.ok ? 'info' : 'warning',
      title: res.ok ? 'Offline download started' : 'Download unavailable',
      description: res.message,
    });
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

  const localHits = searchResults
    ? searchResults.tracks.length +
      searchResults.albums.length +
      searchResults.artists.length
    : 0;
  const totalHits = localHits + catalogTracks.length + instantLibraryTracks.length;
  const topTrack = searchResults?.tracks[0] ?? null;
  const topCatalog = catalogTracks[0] ?? null;

  return (
    <div className="sn-oled-page">
      {/* Large Search Title + Profile Avatar */}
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

      {/* Rounded Dark Frosted Search Input */}
      <form
        className="sn-oled-search-box"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (!inputValue.trim()) {
            androidBridge.triggerHaptic('reject');
            return;
          }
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
      {!hasServer && (
        <section className="sn-oled-banner-card" aria-label="Configure Server URL">
          <div className="sn-oled-banner-card__top">
            <span className="sn-oled-banner-card__badge" aria-hidden="true">
              <span className="sn-oled-banner-card__badge-inner">
                <Cloud size={14} />
              </span>
            </span>
            <div className="sn-oled-banner-card__text">
              <div className="sn-oled-banner-card__title">Add a Server URL for full audio</div>
              <div className="sn-oled-banner-card__desc">
                Catalog search works immediately. Add your primary (and optional backup) Server URL in Settings so tapping any song matches official studio audio.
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
                {searchHistory.slice(0, 8).map((term) => (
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
          {offlineMode && (
            <div className="sn-offline-banner" role="status" data-offline-banner="true">
              <WifiOff size={15} />
              <span>Offline Mode · Showing matching local &amp; downloaded tracks only</span>
            </div>
          )}

          {liveSuggestions.length > 0 && (
            <div
              className="sn-chip-rail sn-search-suggestions"
              role="listbox"
              aria-label="Search suggestions"
              data-search-suggestions="true"
            >
              {liveSuggestions.map((sug) => (
                <button
                  key={`${sug.kind}-${sug.label}`}
                  type="button"
                  role="option"
                  aria-selected={false}
                  className="sn-chip"
                  onClick={() => applyInstantQuery(sug.label)}
                >
                  {sug.kind === 'history' ? (
                    <Clock size={12} />
                  ) : sug.kind === 'artist' ? (
                    <User size={12} />
                  ) : (
                    <SearchIcon size={12} />
                  )}
                  <span>{sug.label}</span>
                </button>
              ))}
            </div>
          )}

          <Tabs<SearchFilter>
            layoutId="search-filter-tabs"
            value={filter}
            onChange={setFilter}
            ariaLabel="Search result categories"
            options={[
              { id: 'all', label: 'All' },
              { id: 'catalog', label: `Songs (${catalogTracks.length})` },
              { id: 'tracks', label: `On Phone (${searchResults?.tracks.length ?? 0})` },
              { id: 'artists', label: 'Artists' },
              { id: 'albums', label: 'Albums' },
            ]}
          />

          {/* Clear Stream Resolution / Failover Error Alert */}
          {streamError && (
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
              <span style={{ flex: 1, minWidth: 0, wordBreak: 'break-word' }}>{streamError}</span>
              <Button variant="secondary" size="sm" onClick={() => setStreamError(null)}>
                Dismiss
              </Button>
            </div>
          )}

          {/* Catalog Error Banner */}
          {!catalogLoading && catalogError && (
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
              <span style={{ flex: 1, minWidth: 0 }}>{catalogError}</span>
              <Button variant="primary" size="sm" leftIcon={<RefreshCw size={13} />} onClick={() => setRetryCounter((n) => n + 1)}>
                Retry
              </Button>
            </div>
          )}

          {instantLibraryTracks.length > 0 && (filter === 'all' || filter === 'tracks') && (
            <section
              className="sn-oled-section sn-instant-library-block sn-fade-in-180"
              aria-label="In Your Library"
              data-instant-library-results="true"
            >
              <div className="sn-oled-section__row">
                <h2 className="sn-oled-section__title">In Your Library</h2>
              </div>
              <div className="sn-oled-track-list">
                {instantLibraryTracks.map((track) => {
                  const active = currentTrack?.id === track.id;
                  const playingThis = active && status === 'playing';
                  return (
                    <SwipeableTrackRow
                      key={`instant-${track.id}`}
                      onPlayNext={() => {
                        playNextInQueue(track);
                        pushToast({
                          tone: 'info',
                          iconKind: 'next',
                          artworkUrl: track.artworkPath,
                          title: 'Playing Next',
                          description: track.title,
                        });
                      }}
                      onAddToQueue={() => {
                        addToQueue(track);
                        pushToast({
                          tone: 'info',
                          iconKind: 'queue',
                          artworkUrl: track.artworkPath,
                          title: 'Added to Queue',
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
                          track,
                          anchorRect: rect,
                        });
                      }}
                    >
                      <div className={`sn-song-mix-row ${active ? 'sn-song-mix-row--active' : ''}`.trim()}>
                        <button
                          type="button"
                          className="sn-song-mix-row__main"
                          onClick={() => {
                            androidBridge.triggerHaptic('tick');
                            setQueue([track], 0, true);
                          }}
                        >
                          <Artwork src={track.artworkPath} alt={track.title} size={44} />
                          <div className="sn-song-mix-row__meta">
                            <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                              {active && <ActiveLevelBars playing={playingThis} />}
                              <span className="sn-song-mix-row__title">{track.title}</span>
                            </div>
                            <span className="sn-song-mix-row__artist">
                              {track.artistName} · {track.albumTitle}
                            </span>
                          </div>
                        </button>
                      </div>
                    </SwipeableTrackRow>
                  );
                })}
              </div>
            </section>
          )}

          {catalogLoading && totalHits === 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} aria-label="Searching official music catalog">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '6px 4px' }}>
                  <Skeleton width={56} height={56} />
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <Skeleton width="52%" height={16} />
                    <Skeleton width="34%" height={13} />
                  </div>
                </div>
              ))}
            </div>
          ) : totalHits === 0 && !catalogLoading && !catalogError ? (
            <EmptyState
              icon={<SearchIcon size={28} />}
              title={`No songs matched "${activeQuery}"`}
              description="Try another artist or track name, or scan audio files stored on this phone."
              action={
                <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
                  <Button variant="secondary" size="sm" onClick={() => setRetryCounter((n) => n + 1)}>
                    Retry
                  </Button>
                  <Button
                    variant="primary"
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
              {filter === 'all' && (topTrack || topCatalog) && (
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
                    topCatalog && (
                      <div
                        role="button"
                        tabIndex={0}
                        className="sn-top-match-card"
                        onClick={() => void resolveAndPlayOfficial(topCatalog, 'play')}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            void resolveAndPlayOfficial(topCatalog, 'play');
                          }
                        }}
                      >
                        <Artwork src={topCatalog.artworkUrl} alt={topCatalog.title} size={76} />
                        <div className="sn-top-match-card__meta">
                          <div className="sn-top-match-card__title">{topCatalog.title}</div>
                          <div className="sn-top-match-card__sub">
                            {topCatalog.artist} · {topCatalog.album}
                            {topCatalog.durationMs > 0 ? ` · ${formatDuration(topCatalog.durationMs)}` : ''}
                          </div>
                        </div>
                        <PlayFab
                          size="md"
                          aria-label={`Play ${topCatalog.title}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            void resolveAndPlayOfficial(topCatalog, 'play');
                          }}
                        />
                      </div>
                    )
                  )}
                </section>
              )}

              {(filter === 'all' || filter === 'catalog') && catalogTracks.length > 0 && (
                <section className="sn-oled-section" aria-label="Official catalog results">
                  <div className="sn-oled-section__row">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Globe size={16} style={{ color: 'var(--accent-primary)' }} />
                      <h2 className="sn-oled-section__title">Songs</h2>
                    </div>
                    <button
                      type="button"
                      className="sn-oled-clear-link"
                      onClick={() => setRetryCounter((n) => n + 1)}
                    >
                      Refresh
                    </button>
                  </div>

                  <div className="sn-oled-track-list sn-fade-in-180">
                    {catalogTracks.map((item) => {
                      const active = currentTrack?.id === item.id;
                      const playingThis = active && status === 'playing';
                      const busy = resolvingId === item.id;
                      const cached = isDownloaded(item.id);
                      const dlProgress = progressById[item.id];
                      const dlBusy = dlProgress?.status === 'resolving' || dlProgress?.status === 'downloading';

                      return (
                        <SwipeableTrackRow
                          key={item.id}
                          onPlayNext={() => void resolveAndPlayOfficial(item, 'next')}
                          onAddToQueue={() => void resolveAndPlayOfficial(item, 'queue')}
                          onLongPress={(rect) => {
                            useContextPreviewStore.getState().openPreview({
                              kind: 'song',
                              id: item.id,
                              title: item.title,
                              subtitle: item.artist,
                              artworkUrl: item.artworkUrl,
                              track: catalogPreviewTrack(item),
                              anchorRect: rect,
                            });
                          }}
                        >
                        <div
                          className={`sn-song-mix-row ${active ? 'sn-song-mix-row--active' : ''}`.trim()}
                        >
                          <button
                            type="button"
                            className="sn-song-mix-row__main"
                            disabled={busy}
                            onClick={() => void resolveAndPlayOfficial(item, 'play')}
                          >
                            <Artwork src={item.artworkUrl} alt={item.title} size={56} />
                            <div className="sn-song-mix-row__meta">
                              <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                                {active && <ActiveLevelBars playing={playingThis} />}
                                <span className="sn-song-mix-row__title">{item.title}</span>
                              </div>
                              <span className="sn-song-mix-row__artist">
                                {busy
                                  ? 'Matching official studio audio…'
                                  : `${item.artist} · ${item.album}${item.durationMs > 0 ? ` · ${formatDuration(item.durationMs)}` : ''}`}
                              </span>
                            </div>
                          </button>

                          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            {busy ? (
                              <Loader2 size={16} className="sn-spin" style={{ color: 'var(--accent-primary)', marginRight: 6 }} />
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className="sn-more-pill"
                                  aria-label={likedSongs && isTrackLiked(item.id) ? `Unlike ${item.title}` : `Like ${item.title}`}
                                  title={isTrackLiked(item.id) ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
                                  onClick={() => {
                                    androidBridge.haptic();
                                    void toggleLikeTrackRecord(
                                      officialTrackToDomain(item, { url: '', mimeType: null, bitrateKbps: null, codec: null })
                                    );
                                  }}
                                  style={isTrackLiked(item.id) ? { color: '#0A84FF' } : undefined}
                                >
                                  <Heart
                                    size={14}
                                    fill={isTrackLiked(item.id) ? '#0A84FF' : 'none'}
                                  />
                                </button>
                                <button
                                  type="button"
                                  className="sn-more-pill"
                                  aria-label={`Play ${item.title} next`}
                                  title="Play Next"
                                  onClick={() => void resolveAndPlayOfficial(item, 'next')}
                                >
                                  <ListStart size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="sn-more-pill"
                                  aria-label={`Add ${item.title} to queue`}
                                  title="Add to Queue"
                                  onClick={() => void resolveAndPlayOfficial(item, 'queue')}
                                >
                                  <ListPlus size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="sn-more-pill"
                                  aria-label={`Start radio for ${item.title}`}
                                  title="Start Song Radio"
                                  onClick={() => {
                                    androidBridge.haptic();
                                    void startSongRadio(catalogPreviewTrack(item));
                                  }}
                                >
                                  <Radio size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="sn-more-pill"
                                  aria-label={cached ? `${item.title} saved offline` : `Download ${item.title}`}
                                  title={cached ? 'Saved Offline' : 'Download Offline'}
                                  onClick={() => void handleDownloadOfficial(item)}
                                >
                                  {cached ? (
                                    <CheckCircle2 size={14} style={{ color: 'var(--status-success)' }} />
                                  ) : dlBusy ? (
                                    <Loader2 size={14} className="sn-spin" />
                                  ) : (
                                    <Download size={14} />
                                  )}
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                        </SwipeableTrackRow>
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

              {filter === 'tracks' && (!searchResults || searchResults.tracks.length === 0) && (
                <section
                  className="sn-ios-card"
                  style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}
                >
                  <div style={{ fontSize: 15, fontWeight: 700, color: '#FFFFFF' }}>
                    {androidBridge.isAndroid() && !androidBridge.hasLocalAudioPermission()
                      ? 'Allow audio access to search phone files'
                      : 'No matching tracks on this phone'}
                  </div>
                  <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.68)' }}>
                    Scan FLAC, WAV, ALAC, OPUS, M4A, and MP3 files stored directly on your device.
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        androidBridge.haptic();
                        if (androidBridge.isAndroid()) androidBridge.scanDeviceMusic();
                        else navigate('local-files');
                      }}
                    >
                      {androidBridge.isAndroid() && !androidBridge.hasLocalAudioPermission()
                        ? 'Grant Permission & Scan'
                        : 'Scan Phone Music'}
                    </Button>
                    {androidBridge.isAndroid() && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          androidBridge.haptic();
                          androidBridge.pickSafMusicFolder();
                        }}
                      >
                        Pick Folder
                      </Button>
                    )}
                  </div>
                </section>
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
