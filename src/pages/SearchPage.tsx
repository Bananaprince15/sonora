import React, { useEffect, useMemo, useState } from 'react';
import { Search as SearchIcon } from 'lucide-react';
import {
  Artwork,
  MediaCard,
  PlayFab,
  ShelfSection,
} from '@/components/media/MediaPrimitives';
import { TrackList } from '@/components/media/TrackList';
import { Button, EmptyState, Tabs } from '@/components/ui';
import { toDomainTrack, useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import type { AppRoute } from '@/types/domain';

type SearchFilter = 'all' | 'tracks' | 'artists' | 'albums' | 'playlists';

const BROWSE_CATEGORIES: { label: string; color: string; route?: AppRoute; query?: string }[] = [
  { label: 'Local Files', color: '#1E6B52', route: 'local-files' },
  { label: 'Liked Songs', color: '#276749', route: 'liked-songs' },
  { label: 'Podcasts', color: '#285E61', route: 'podcasts' },
  { label: 'Audiobooks', color: '#7B341E', route: 'audiobooks' },
  { label: 'Albums', color: '#2B4C7E', route: 'albums' },
  { label: 'Artists', color: '#6B3A5B', route: 'artists' },
  { label: 'Playlists', color: '#5A4A2F', route: 'playlists' },
  { label: 'Downloads', color: '#3B4A54', route: 'downloads' },
];

export const SearchPage: React.FC = () => {
  const query = useNavigationStore((s) => s.current.query ?? '');
  const navigate = useNavigationStore((s) => s.navigate);
  const { tracks, searchResults, searchHistory, runSearch, clearSearchHistory } = useLibraryStore();
  const setQueue = usePlayerStore((s) => s.setQueue);
  const [filter, setFilter] = useState<SearchFilter>('all');

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void runSearch(query);
    }, 100);
    return () => window.clearTimeout(timer);
  }, [query, runSearch]);

  const genres = useMemo(() => {
    const set = new Set<string>();
    for (const t of tracks) {
      if (t.genre?.trim()) set.add(t.genre.trim());
    }
    return Array.from(set).slice(0, 8);
  }, [tracks]);

  const trimmed = query.trim();
  const totalHits = searchResults
    ? searchResults.tracks.length +
      searchResults.albums.length +
      searchResults.artists.length +
      searchResults.playlists.length
    : 0;

  const topTrack = searchResults?.tracks[0] ?? null;
  const topArtist = searchResults?.artists[0] ?? null;

  return (
    <div className="sn-page-container">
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
              { id: 'tracks', label: 'Songs' },
              { id: 'artists', label: 'Artists' },
              { id: 'albums', label: 'Albums' },
              { id: 'playlists', label: 'Playlists' },
            ]}
          />

          {totalHits === 0 ? (
            <EmptyState
              icon={<SearchIcon size={28} />}
              title={`No results found for "${trimmed}"`}
              description="Check your spelling or scan additional local music folders."
              action={
                <Button variant="secondary" size="sm" onClick={() => navigate('local-files')}>
                  Manage local folders
                </Button>
              }
            />
          ) : (
            <>
              {/* Spotify "All" view: Top Result + Songs side by side */}
              {filter === 'all' && searchResults && (topTrack || topArtist) && (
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
                          <div style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.15 }}>
                            {topTrack.title}
                          </div>
                          <div style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>
                            Song · <strong style={{ color: 'var(--text-primary)' }}>{topTrack.artistName}</strong>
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
                            <div style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.15 }}>
                              {topArtist.name}
                            </div>
                            <div style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>Artist</div>
                          </div>
                        </div>
                      )
                    )}
                  </section>

                  {searchResults.tracks.length > 0 && (
                    <section className="sn-shelf">
                      <h2 className="sn-shelf__title">Songs</h2>
                      <TrackList
                        tracks={searchResults.tracks.slice(0, 4)}
                        showHeader={false}
                        showAlbum={false}
                      />
                    </section>
                  )}
                </div>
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
