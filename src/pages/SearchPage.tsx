import React, { useEffect, useMemo, useState } from 'react';
import { Download, Globe, Play, Plus, Search as SearchIcon, X } from 'lucide-react';
import {
  Artwork,
  MediaCard,
  PlayFab,
  ShelfSection,
} from '@/components/media/MediaPrimitives';
import { TrackList } from '@/components/media/TrackList';
import { Badge, Button, EmptyState, Skeleton, Tabs } from '@/components/ui';
import { onlineTrackToDomain, searchGlobalCatalog } from '@/services/globalMusic';
import { tauriClient } from '@/services/tauriClient';
import { toDomainTrack, useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import type { AppRoute } from '@/types/domain';
import type { OnlineTrackIpc } from '@/types/ipc';
import { formatDuration } from '@/utils/format';

type SearchFilter = 'all' | 'online' | 'tracks' | 'artists' | 'albums' | 'playlists';

const BROWSE_CATEGORIES: { label: string; color: string; route?: AppRoute; query?: string }[] = [
  { label: 'Top 100 Charts', color: '#C81E3A', route: 'discover' },
  { label: 'Pop', color: '#2B4C7E', query: 'pop' },
  { label: 'Hip-Hop', color: '#7B341E', query: 'hip hop' },
  { label: 'Electronic', color: '#285E61', query: 'electronic' },
  { label: 'Lo-Fi Beats', color: '#4A5568', query: 'lofi' },
  { label: 'R&B / Soul', color: '#6B3A5B', query: 'r&b' },
  { label: 'Rock', color: '#742A2A', query: 'rock' },
  { label: 'Jazz', color: '#5A4A2F', query: 'jazz' },
  { label: 'Local Files', color: '#276749', route: 'local-files' },
  { label: 'Podcasts', color: '#2C5282', route: 'podcasts' },
  { label: 'Liked Songs', color: '#22543D', route: 'liked-songs' },
  { label: 'Downloads', color: '#3B4A54', route: 'downloads' },
];

export const SearchPage: React.FC = () => {
  const query = useNavigationStore((s) => s.current.query ?? '');
  const navigate = useNavigationStore((s) => s.navigate);
  const { tracks, searchResults, searchHistory, runSearch, clearSearchHistory } = useLibraryStore();
  const { setQueue, addToQueue, currentTrack, status } = usePlayerStore();
  const pushToast = useUiStore((s) => s.pushToast);

  const [filter, setFilter] = useState<SearchFilter>('all');
  const [onlineTracks, setOnlineTracks] = useState<OnlineTrackIpc[]>([]);
  const [searchingOnline, setSearchingOnline] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const trimmedQuery = query.trim();
    const timer = window.setTimeout(() => {
      void runSearch(query);
      if (trimmedQuery) {
        setSearchingOnline(true);
        void searchGlobalCatalog(
          trimmedQuery,
          18,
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
      } else {
        setOnlineTracks([]);
        setSearchingOnline(false);
      }
    }, 130);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query, runSearch]);

  const genres = useMemo(() => {
    const set = new Set<string>();
    for (const t of tracks) {
      if (t.genre?.trim()) set.add(t.genre.trim());
    }
    return Array.from(set).slice(0, 6);
  }, [tracks]);

  const trimmed = query.trim();
  const localHits = searchResults
    ? searchResults.tracks.length +
      searchResults.albums.length +
      searchResults.artists.length +
      searchResults.playlists.length
    : 0;
  const totalHits = localHits + onlineTracks.length;

  const topTrack = searchResults?.tracks[0] ?? null;
  const topArtist = searchResults?.artists[0] ?? null;
  const topOnline = onlineTracks[0] ?? null;

  const playOnlineIndex = (idx: number) => {
    const queue = onlineTracks.map(onlineTrackToDomain);
    setQueue(queue, idx, true);
  };

  return (
    <div className="sn-page-container">
      {/* Inline Search Input (always accessible on mobile and quick focus on desktop) */}
      <div className="sn-search-inline-bar">
        <SearchIcon size={17} className="sn-search-inline-bar__icon" />
        <input
          type="search"
          aria-label="Search global songs, artists, albums, or local files"
          placeholder="Search any song, artist, genre, or local file…"
          value={query}
          onChange={(e) => navigate('search', { query: e.target.value })}
          className="sn-search-inline-bar__input"
        />
        {query && (
          <button
            type="button"
            className="sn-search-inline-bar__clear"
            aria-label="Clear search"
            onClick={() => navigate('search', { query: '' })}
          >
            <X size={16} />
          </button>
        )}
      </div>

      {!trimmed ? (
        <>
          {searchHistory.length > 0 && (
            <ShelfSection
              title="Recent searches"
              actionLabel="Clear"
              onAction={() => void clearSearchHistory()}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {searchHistory.map((term) => (
                  <button
                    key={term}
                    type="button"
                    className="sn-chip"
                    onClick={() => navigate('search', { query: term })}
                  >
                    {term}
                  </button>
                ))}
              </div>
            </ShelfSection>
          )}

          <ShelfSection title="Browse all">
            <div className="sn-category-grid">
              {BROWSE_CATEGORIES.map((cat) => (
                <button
                  key={cat.label}
                  type="button"
                  className="sn-category-tile"
                  style={{ backgroundColor: cat.color }}
                  onClick={() => {
                    if (cat.route) navigate(cat.route);
                    else if (cat.query) navigate('search', { query: cat.query });
                  }}
                >
                  {cat.label}
                </button>
              ))}
              {genres.map((genre, i) => {
                const palette = ['#4A5568', '#553C4E', '#3D5A45', '#5D4E37'];
                return (
                  <button
                    key={genre}
                    type="button"
                    className="sn-category-tile"
                    style={{ backgroundColor: palette[i % palette.length] }}
                    onClick={() => navigate('search', { query: genre })}
                  >
                    {genre}
                  </button>
                );
              })}
            </div>
          </ShelfSection>
        </>
      ) : (
        <>
          <Tabs<SearchFilter>
            layoutId="search-filter-tabs"
            value={filter}
            onChange={setFilter}
            ariaLabel="Search result categories"
            options={[
              { id: 'all', label: 'All' },
              { id: 'online', label: `Global (${onlineTracks.length})` },
              { id: 'tracks', label: 'Local Songs' },
              { id: 'artists', label: 'Artists' },
              { id: 'albums', label: 'Albums' },
              { id: 'playlists', label: 'Playlists' },
            ]}
          />

          {searchingOnline && totalHits === 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} aria-label="Searching global music">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '6px 8px' }}>
                  <Skeleton width={48} height={48} />
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <Skeleton width="42%" height={16} />
                    <Skeleton width="26%" height={13} />
                  </div>
                </div>
              ))}
            </div>
          ) : totalHits === 0 && !searchingOnline ? (
            <EmptyState
              icon={<SearchIcon size={28} />}
              title={`No results found for "${trimmed}"`}
              description="Try another song or artist name, browse Global Trending & Live Radio, or scan local music folders."
              action={
                <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
                  <Button variant="primary" size="sm" onClick={() => navigate('discover')}>
                    Open Discover
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => navigate('local-files')}>
                    Manage local folders
                  </Button>
                </div>
              }
            />
          ) : (
            <>
              {/* Top Result + Quick Songs */}
              {filter === 'all' && (topTrack || topArtist || topOnline) && (
                <div className="sn-grid-2" style={{ alignItems: 'start', gap: 24 }}>
                  <section className="sn-shelf">
                    <h2 className="sn-shelf__title">Top result</h2>
                    {topTrack ? (
                      <div
                        role="button"
                        tabIndex={0}
                        className="sn-card sn-card--interactive sn-media-card"
                        style={{ padding: 20, gap: 14, position: 'relative' }}
                        onClick={() => navigate('track-detail', { entityId: topTrack.id })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            navigate('track-detail', { entityId: topTrack.id });
                          }
                        }}
                      >
                        <Artwork src={topTrack.artworkPath} alt={topTrack.title} size={92} />
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <div style={{ fontSize: 26, fontWeight: 700, lineHeight: 1.15 }}>
                            {topTrack.title}
                          </div>
                          <div style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>
                            Local Song · <strong style={{ color: 'var(--text-primary)' }}>{topTrack.artistName}</strong>
                          </div>
                        </div>
                        <PlayFab
                          size="md"
                          className="sn-media-card__play"
                          style={{ right: 20, bottom: 20 }}
                          aria-label={`Play ${topTrack.title}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setQueue([toDomainTrack(topTrack)], 0, true);
                          }}
                        />
                      </div>
                    ) : topOnline ? (
                      <div
                        role="button"
                        tabIndex={0}
                        className="sn-card sn-card--interactive sn-media-card"
                        style={{ padding: 20, gap: 14, position: 'relative' }}
                        onClick={() => playOnlineIndex(0)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            playOnlineIndex(0);
                          }
                        }}
                      >
                        <Artwork src={topOnline.artworkUrl} alt={topOnline.title} size={92} />
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <div style={{ fontSize: 24, fontWeight: 700, lineHeight: 1.15 }}>
                            {topOnline.title}
                          </div>
                          <div style={{ fontSize: 13.5, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <strong style={{ color: 'var(--text-primary)' }}>{topOnline.artistName}</strong>
                            <Badge tone={topOnline.isPreview ? 'warning' : 'accent'}>
                              {topOnline.isPreview
                                ? '30s Preview Only'
                                : topOnline.youtubeVideoId
                                  ? 'YouTube Full'
                                  : `${topOnline.providerName} Full`}
                            </Badge>
                          </div>
                        </div>
                        <PlayFab
                          size="md"
                          className="sn-media-card__play"
                          style={{ right: 20, bottom: 20 }}
                          aria-label={`Play ${topOnline.title}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            playOnlineIndex(0);
                          }}
                        />
                      </div>
                    ) : (
                      topArtist && (
                        <div
                          role="button"
                          tabIndex={0}
                          className="sn-card sn-card--interactive sn-media-card"
                          style={{ padding: 20, gap: 14, position: 'relative' }}
                          onClick={() => navigate('artist-detail', { entityId: topArtist.id })}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              navigate('artist-detail', { entityId: topArtist.id });
                            }
                          }}
                        >
                          <Artwork src={topArtist.artworkPath} alt={topArtist.name} size={92} circle fallbackKind="artist" />
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <div style={{ fontSize: 26, fontWeight: 700, lineHeight: 1.15 }}>
                              {topArtist.name}
                            </div>
                            <div style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>Artist</div>
                          </div>
                        </div>
                      )
                    )}
                  </section>

                  {searchResults && searchResults.tracks.length > 0 && (
                    <section className="sn-shelf">
                      <h2 className="sn-shelf__title">Your Library Songs</h2>
                      <TrackList
                        tracks={searchResults.tracks.slice(0, 4)}
                        showHeader={false}
                        showAlbum={false}
                      />
                    </section>
                  )}
                </div>
              )}

              {/* Global Streaming Results (Audius Full Tracks + iTunes 30s Previews) */}
              {(filter === 'all' || filter === 'online') && (
                <section className="sn-shelf">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Globe size={16} style={{ color: 'var(--accent-primary)' }} />
                      <h2 className="sn-shelf__title">
                        {searchingOnline ? 'Searching global catalog…' : 'Global Streaming Results'}
                      </h2>
                    </div>
                    {onlineTracks.length > 0 && (
                      <Button variant="ghost" size="sm" onClick={() => playOnlineIndex(0)}>
                        Play all
                      </Button>
                    )}
                  </div>

                  {onlineTracks.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {onlineTracks.map((item, idx) => {
                        const active = currentTrack?.id === item.id;
                        return (
                          <div
                            key={item.id}
                            className={`sn-lib-row ${active ? 'sn-lib-row--active' : ''}`.trim()}
                            style={{ padding: '7px 10px', justifyContent: 'space-between' }}
                          >
                            <button
                              type="button"
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 12,
                                flex: 1,
                                minWidth: 0,
                                border: 'none',
                                background: 'transparent',
                                textAlign: 'left',
                                padding: 0,
                              }}
                              onClick={() => playOnlineIndex(idx)}
                            >
                              <Artwork src={item.artworkUrl} alt={item.title} size={46} sharp />
                              <div className="sn-lib-row__meta">
                                <span className="sn-lib-row__title">{item.title}</span>
                                <span className="sn-lib-row__sub" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {item.artistName}
                                  </span>
                                  <span style={{ opacity: 0.55 }}>·</span>
                                  <span
                                    style={{
                                      color: item.isPreview ? 'var(--status-warning)' : 'var(--accent-primary)',
                                      fontWeight: 600,
                                      flexShrink: 0,
                                    }}
                                  >
                                    {item.isPreview
                                      ? '30s Preview Only'
                                      : item.youtubeVideoId
                                        ? 'YouTube Full'
                                        : `${item.providerName} Full`}
                                  </span>
                                </span>
                              </div>
                            </button>

                            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                              <span className="sn-hide-mobile" style={{ fontSize: 12, color: 'var(--text-muted)', minWidth: 38, textAlign: 'right' }}>
                                {formatDuration(item.durationMs)}
                              </span>
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={`Add ${item.title} to queue`}
                                style={{ width: 32, height: 32 }}
                                onClick={() => {
                                  addToQueue(onlineTrackToDomain(item));
                                  pushToast({ tone: 'info', title: 'Added to queue', description: item.title });
                                }}
                              >
                                <Plus size={16} />
                              </Button>
                              {item.downloadable && (
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Download ${item.title}`}
                                  style={{ width: 32, height: 32 }}
                                  onClick={() => {
                                    void tauriClient
                                      .downloadStart({
                                        entityType: 'track',
                                        entityId: item.id,
                                        sourceUrl: item.streamUrl,
                                      })
                                      .then((r) => {
                                        if (r.ok) {
                                          pushToast({ tone: 'success', title: 'Download queued', description: item.title });
                                        }
                                      });
                                  }}
                                >
                                  <Download size={14} />
                                </Button>
                              )}
                              <Button
                                variant={active && status === 'playing' ? 'primary' : 'ghost'}
                                size="icon"
                                className="sn-hide-mobile"
                                aria-label={`Play ${item.title}`}
                                style={{ width: 30, height: 30 }}
                                onClick={() => playOnlineIndex(idx)}
                              >
                                <Play size={14} fill="currentColor" strokeWidth={0} style={{ marginLeft: 1 }} />
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {filter === 'tracks' && searchResults && searchResults.tracks.length > 0 && (
                <TrackList tracks={searchResults.tracks} />
              )}

              {(filter === 'all' || filter === 'artists') && searchResults && searchResults.artists.length > 0 && (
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

              {(filter === 'all' || filter === 'albums') && searchResults && searchResults.albums.length > 0 && (
                <ShelfSection title="Albums">
                  <div className="sn-shelf__grid">
                    {searchResults.albums.map((al) => (
                      <MediaCard
                        key={al.id}
                        title={al.title}
                        subtitle={`${al.releaseYear ? `${al.releaseYear} · ` : ''}${al.artistName}`}
                        artworkSrc={al.artworkPath}
                        fallbackKind="album"
                        onClick={() => navigate('album-detail', { entityId: al.id })}
                      />
                    ))}
                  </div>
                </ShelfSection>
              )}

              {(filter === 'all' || filter === 'playlists') && searchResults && searchResults.playlists.length > 0 && (
                <ShelfSection title="Playlists">
                  <div className="sn-shelf__grid">
                    {searchResults.playlists.map((pl) => (
                      <MediaCard
                        key={pl.id}
                        title={pl.name}
                        subtitle={`${pl.trackCount} songs`}
                        artworkSrc={pl.artworkPath}
                        fallbackKind="playlist"
                        onClick={() => navigate('playlist-detail', { entityId: pl.id })}
                      />
                    ))}
                  </div>
                </ShelfSection>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
};
