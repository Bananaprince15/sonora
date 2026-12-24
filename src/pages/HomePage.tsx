import React from 'react';
import {
  Clock,
  Disc3,
  FolderOpen,
  Heart,
  ListMusic,
  Mic2,
  Play,
  RefreshCw,
  Sliders,
  Sparkles,
} from 'lucide-react';
import { TrackList } from '@/components/media/TrackList';
import { Badge, Button, Card, EmptyState } from '@/components/ui';
import { toDomainTrack, useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import { getTimeGreeting } from '@/utils/format';

export const HomePage: React.FC = () => {
  const navigate = useNavigationStore((s) => s.navigate);
  const { history, setQueue } = usePlayerStore();
  const {
    tracks,
    playlists,
    recentlyPlayed,
    recommendations,
    refreshRecommendations,
  } = useLibraryStore();

  const greeting = getTimeGreeting();
  const likedCount = tracks.filter((t) => t.liked).length;
  const recentList = recentlyPlayed.length > 0 ? recentlyPlayed : [];

  return (
    <div className="sn-page-container">
      <section style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16 }}>
        <div>
          <h1 style={{ fontSize: 30, fontWeight: 800 }}>{greeting}</h1>
          <p style={{ color: 'var(--text-secondary)', marginTop: 4 }}>
            Personalized recommendations computed from your actual listening history and catalog metadata.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button variant="ghost" size="sm" leftIcon={<RefreshCw size={14} />} onClick={() => void refreshRecommendations()}>
            Refresh Mixes
          </Button>
          <Button variant="primary" size="sm" leftIcon={<FolderOpen size={14} />} onClick={() => navigate('local-files')}>
            Add Music Folder
          </Button>
          <Button variant="secondary" size="sm" leftIcon={<Sliders size={14} />} onClick={() => navigate('equalizer')}>
            Equalizer
          </Button>
        </div>
      </section>

      <section className="sn-stat-grid" aria-label="Quick navigation shortcuts">
        {[
          { label: 'Liked Songs', sub: `${likedCount} saved tracks`, icon: <Heart size={18} />, route: 'liked-songs' as const },
          { label: 'Recently Played', sub: `${Math.max(recentList.length, history.length)} tracks`, icon: <Clock size={18} />, route: 'recently-played' as const },
          { label: 'Local Files', sub: `${tracks.length} indexed tracks`, icon: <FolderOpen size={18} />, route: 'local-files' as const },
          { label: 'Playlists', sub: `${playlists.length} playlists`, icon: <ListMusic size={18} />, route: 'playlists' as const },
        ].map((item) => (
          <Card
            key={item.route}
            interactive
            onClick={() => navigate(item.route)}
            style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 14, padding: 16 }}
          >
            <div
              style={{
                width: 42,
                height: 42,
                borderRadius: 'var(--radius-sm)',
                background: 'var(--accent-soft)',
                color: 'var(--accent-primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              {item.icon}
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 14 }}>{item.label}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{item.sub}</div>
            </div>
          </Card>
        ))}
      </section>

      {recommendations && recommendations.dailyMixes.length > 0 && (
        <section>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <Sparkles size={17} style={{ color: 'var(--accent-primary)' }} />
            <h2 style={{ fontSize: 18, fontWeight: 700 }}>Made For You · Daily Mixes</h2>
            <Badge tone="accent">History-Driven</Badge>
          </div>
          <div className="sn-card-grid">
            {recommendations.dailyMixes.map((mix) => (
              <Card key={mix.id} elevated interactive style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontWeight: 700, fontSize: 15 }}>{mix.title}</span>
                  <Button
                    variant="primary"
                    size="icon"
                    aria-label={`Play ${mix.title}`}
                    style={{ width: 32, height: 32 }}
                    onClick={() => setQueue(mix.tracks.map(toDomainTrack), 0, true)}
                  >
                    <Play size={14} style={{ marginLeft: 2 }} />
                  </Button>
                </div>
                <p style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{mix.subtitle}</p>
                <Badge tone="neutral">{mix.tracks.length} tracks</Badge>
              </Card>
            ))}
          </div>
        </section>
      )}

      {recommendations && recommendations.frequentlyPlayed.length > 0 && (
        <section>
          <h2 style={{ fontSize: 18, fontWeight: 700, marginBottom: 12 }}>Frequently Played</h2>
          <TrackList tracks={recommendations.frequentlyPlayed.slice(0, 8)} />
        </section>
      )}

      {recommendations && recommendations.discoverTracks.length > 0 && (
        <section>
          <h2 style={{ fontSize: 18, fontWeight: 700, marginBottom: 12 }}>Discover From Your Catalog</h2>
          <TrackList tracks={recommendations.discoverTracks.slice(0, 8)} />
        </section>
      )}

      {recommendations && recommendations.moodMixes.length > 0 && (
        <section>
          <h2 style={{ fontSize: 18, fontWeight: 700, marginBottom: 12 }}>Mood Mixes</h2>
          <div className="sn-card-grid">
            {recommendations.moodMixes.map((mix) => (
              <Card
                key={mix.id}
                interactive
                onClick={() => setQueue(mix.tracks.map(toDomainTrack), 0, true)}
                style={{ cursor: 'pointer', padding: 16 }}
              >
                <div style={{ fontWeight: 700, fontSize: 14.5 }}>{mix.title}</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>{mix.subtitle}</div>
              </Card>
            ))}
          </div>
        </section>
      )}

      {tracks.length === 0 && (
        <EmptyState
          icon={<Disc3 size={22} />}
          title="Your SONORA Library Is Ready"
          description="Add a local music folder (FLAC, MP3, WAV, OGG, M4A) or subscribe to RSS podcasts to populate Recently Played, Daily Mixes, Discover Weekly, and Mood Mixes from real listening activity."
          action={
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
              <Button variant="primary" size="sm" onClick={() => navigate('local-files')}>
                Scan Local Folder
              </Button>
              <Button variant="secondary" size="sm" leftIcon={<Mic2 size={14} />} onClick={() => navigate('podcasts')}>
                Open Podcasts
              </Button>
            </div>
          }
        />
      )}
    </div>
  );
};
