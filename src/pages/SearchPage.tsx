import React, { useEffect, useState } from 'react';
import { Clock, Disc3, ListMusic, Search as SearchIcon, Trash2, User } from 'lucide-react';
import { TrackList } from '@/components/media/TrackList';
import { Badge, Button, Card, EmptyState, Tabs } from '@/components/ui';
import { useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';

type SearchFilter = 'all' | 'tracks' | 'artists' | 'albums' | 'playlists';

export const SearchPage: React.FC = () => {
  const query = useNavigationStore((s) => s.current.query ?? '');
  const navigate = useNavigationStore((s) => s.navigate);
  const { searchResults, searchHistory, runSearch, clearSearchHistory } = useLibraryStore();
  const [filter, setFilter] = useState<SearchFilter>('all');

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void runSearch(query);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [query, runSearch]);

  const trimmed = query.trim();
  const totalHits = searchResults
    ? searchResults.tracks.length +
      searchResults.albums.length +
      searchResults.artists.length +
      searchResults.playlists.length
    : 0;

  return (
    <div className="sn-page-container">
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800 }}>Global Search</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: 13.5 }}>
            Instant exact, prefix, and typo-tolerant fuzzy search across local files, songs, artists, albums, and playlists.
          </p>
        </div>
        {trimmed && <Badge tone="accent">{totalHits} matches</Badge>}
      </div>

      <Tabs<SearchFilter>
        layoutId="search-filter-tabs"
        value={filter}
        onChange={setFilter}
        ariaLabel="Search result categories"
        options={[
          { id: 'all', label: 'All' },
          { id: 'tracks', label: `Songs (${searchResults?.tracks.length ?? 0})` },
          { id: 'artists', label: `Artists (${searchResults?.artists.length ?? 0})` },
          { id: 'albums', label: `Albums (${searchResults?.albums.length ?? 0})` },
          { id: 'playlists', label: `Playlists (${searchResults?.playlists.length ?? 0})` },
        ]}
      />

      {!trimmed ? (
        <Card>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Clock size={16} style={{ color: 'var(--accent-primary)' }} />
              <h2 style={{ fontSize: 15, fontWeight: 700 }}>Recent Searches</h2>
            </div>
            {searchHistory.length > 0 && (
              <Button variant="ghost" size="sm" leftIcon={<Trash2 size={13} />} onClick={() => void clearSearchHistory()}>
                Clear History
              </Button>
            )}
          </div>
          {searchHistory.length === 0 ? (
            <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              Type in the search bar above or press <code className="font-mono">Ctrl+K</code> from anywhere.
            </p>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {searchHistory.map((term) => (
                <Button key={term} variant="secondary" size="sm" onClick={() => navigate('search', { query: term })}>
                  {term}
                </Button>
              ))}
            </div>
          )}
        </Card>
      ) : totalHits === 0 ? (
        <EmptyState
          icon={<SearchIcon size={20} />}
          title={`No matches for "${trimmed}"`}
          description="Try a different spelling or scan additional local music folders."
          action={
            <Button variant="primary" size="sm" onClick={() => navigate('local-files')}>
              Manage Local Folders
            </Button>
          }
        />
      ) : (
        <>
          {(filter === 'all' || filter === 'tracks') && searchResults && searchResults.tracks.length > 0 && (
            <section>
              <h2 style={{ fontSize: 17, fontWeight: 700, marginBottom: 10 }}>Songs</h2>
              <TrackList tracks={searchResults.tracks} />
            </section>
          )}

          {(filter === 'all' || filter === 'artists') && searchResults && searchResults.artists.length > 0 && (
            <section>
              <h2 style={{ fontSize: 17, fontWeight: 700, marginBottom: 10 }}>Artists</h2>
              <div className="sn-card-grid">
                {searchResults.artists.map((ar) => (
                  <Card
                    key={ar.id}
                    interactive
                    onClick={() => navigate('artist-detail', { entityId: ar.id })}
                    style={{ cursor: 'pointer', padding: 14, display: 'flex', alignItems: 'center', gap: 12 }}
                  >
                    <User size={20} style={{ color: 'var(--accent-primary)' }} />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 14 }}>{ar.name}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{ar.trackCount} tracks</div>
                    </div>
                  </Card>
                ))}
              </div>
            </section>
          )}

          {(filter === 'all' || filter === 'albums') && searchResults && searchResults.albums.length > 0 && (
            <section>
              <h2 style={{ fontSize: 17, fontWeight: 700, marginBottom: 10 }}>Albums</h2>
              <div className="sn-card-grid">
                {searchResults.albums.map((al) => (
                  <Card
                    key={al.id}
                    interactive
                    onClick={() => navigate('album-detail', { entityId: al.id })}
                    style={{ cursor: 'pointer', padding: 14, display: 'flex', alignItems: 'center', gap: 12 }}
                  >
                    <Disc3 size={20} style={{ color: 'var(--accent-primary)' }} />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 14 }}>{al.title}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{al.artistName}</div>
                    </div>
                  </Card>
                ))}
              </div>
            </section>
          )}

          {(filter === 'all' || filter === 'playlists') && searchResults && searchResults.playlists.length > 0 && (
            <section>
              <h2 style={{ fontSize: 17, fontWeight: 700, marginBottom: 10 }}>Playlists</h2>
              <div className="sn-card-grid">
                {searchResults.playlists.map((pl) => (
                  <Card
                    key={pl.id}
                    interactive
                    onClick={() => navigate('playlist-detail', { entityId: pl.id })}
                    style={{ cursor: 'pointer', padding: 14, display: 'flex', alignItems: 'center', gap: 12 }}
                  >
                    <ListMusic size={20} style={{ color: 'var(--accent-primary)' }} />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 14 }}>{pl.name}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{pl.trackCount} tracks</div>
                    </div>
                  </Card>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
};
