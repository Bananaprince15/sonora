import React, { useCallback, useEffect, useState } from 'react';
import { Cloud, Compass, Globe, Play, Radio, Search, Server, Tv } from 'lucide-react';
import { Artwork, MediaCard, ShelfSection } from '@/components/media/MediaPrimitives';
import { Badge, Button, EmptyState, Input, Skeleton } from '@/components/ui';
import {
  fetchGlobalTrending,
  getStoredJamendoClientId,
  getStoredYouTubeApiKey,
  onlineTrackToDomain,
  searchJamendoCatalog,
  setStoredJamendoClientId,
  setStoredYouTubeApiKey,
} from '@/services/globalMusic';
import { tauriClient } from '@/services/tauriClient';
import { parseYouTubeVideoId } from '@/services/youtubePlayer';
import { toDomainTrack, useLibraryStore } from '@/stores/libraryStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import type { Track } from '@/types/domain';
import type { OnlineTrackIpc, RadioStationIpc, SubsonicTrackIpc } from '@/types/ipc';
import { formatDuration } from '@/utils/format';

const GLOBAL_GENRES = [
  'All',
  'Electronic',
  'Hip-Hop/Rap',
  'Pop',
  'R&B/Soul',
  'Rock',
  'Lo-Fi',
  'Jazz',
  'Ambient',
  'Indie',
];

const RADIO_GENRES = [
  { id: '', label: 'Top Global' },
  { id: 'pop', label: 'Pop' },
  { id: 'hiphop', label: 'Hip-Hop' },
  { id: 'electronic', label: 'Electronic' },
  { id: 'lofi', label: 'Lo-Fi' },
  { id: 'rock', label: 'Rock' },
  { id: 'jazz', label: 'Jazz' },
  { id: 'classical', label: 'Classical' },
  { id: 'ambient', label: 'Ambient' },
  { id: 'indie', label: 'Indie' },
];

const SUBSONIC_STORAGE_KEY = 'sonora.opensubsonic.v1';

function stationToTrack(st: RadioStationIpc): Track {
  return {
    id: `radio:${st.id}`,
    providerId: 'internet_radio',
    title: st.name,
    artistName: st.country ? `${st.country} · ${st.codec} ${st.bitrate || 128}kbps` : `Live Radio · ${st.codec}`,
    albumTitle: 'Global Internet Radio',
    discNumber: 1,
    durationMs: 0,
    codec: st.codec.toLowerCase(),
    bitrateKbps: st.bitrate || 128,
    artworkPath: st.favicon ?? null,
    sourceUri: st.streamUrl,
    liked: false,
    playCount: 0,
    dateAdded: new Date().toISOString(),
  };
}

function subsonicToTrack(item: SubsonicTrackIpc): Track {
  return {
    id: item.id,
    providerId: 'opensubsonic',
    title: item.title,
    artistName: item.artist,
    albumTitle: item.album,
    discNumber: 1,
    durationMs: item.durationMs,
    codec: item.suffix ?? 'stream',
    bitrateKbps: item.bitRate ?? null,
    artworkPath: item.coverArtUrl ?? null,
    sourceUri: item.streamUrl,
    liked: false,
    playCount: 0,
    dateAdded: new Date().toISOString(),
  };
}

export const DiscoverPage: React.FC = () => {
  const { recommendations } = useLibraryStore();
  const { currentTrack, status, setQueue, setTrack } = usePlayerStore();
  const pushToast = useUiStore((s) => s.pushToast);

  const [trendingGenre, setTrendingGenre] = useState('All');
  const [trendingTracks, setTrendingTracks] = useState<OnlineTrackIpc[]>([]);
  const [loadingTrending, setLoadingTrending] = useState(false);

  const [ytDirectInput, setYtDirectInput] = useState('');
  const [ytApiKey, setYtApiKey] = useState(getStoredYouTubeApiKey);
  const [jamendoClientId, setJamendoClientId] = useState(getStoredJamendoClientId);
  const [jamendoQuery, setJamendoQuery] = useState('');
  const [jamendoTracks, setJamendoTracks] = useState<OnlineTrackIpc[]>([]);
  const [searchingJamendo, setSearchingJamendo] = useState(false);

  const [selectedGenre, setSelectedGenre] = useState('');
  const [radioQuery, setRadioQuery] = useState('');
  const [stations, setStations] = useState<RadioStationIpc[]>([]);
  const [loadingRadio, setLoadingRadio] = useState(false);

  // OpenSubsonic / Navidrome / Jellyfin personal cloud streaming state
  const [cloudOpen, setCloudOpen] = useState(false);
  const [serverUrl, setServerUrl] = useState(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(SUBSONIC_STORAGE_KEY) ?? '{}') as Record<string, string>;
      return saved.serverUrl ?? '';
    } catch {
      return '';
    }
  });
  const [subUser, setSubUser] = useState(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(SUBSONIC_STORAGE_KEY) ?? '{}') as Record<string, string>;
      return saved.username ?? '';
    } catch {
      return '';
    }
  });
  const [subPass, setSubPass] = useState('');
  const [subQuery, setSubQuery] = useState('');
  const [subTracks, setSubTracks] = useState<SubsonicTrackIpc[]>([]);
  const [searchingCloud, setSearchingCloud] = useState(false);

  useEffect(() => {
    let active = true;
    setLoadingTrending(true);
    void fetchGlobalTrending(trendingGenre === 'All' ? '' : trendingGenre, 20).then((items) => {
      if (active) {
        setTrendingTracks(items);
        setLoadingTrending(false);
      }
    });
    return () => {
      active = false;
    };
  }, [trendingGenre]);

  const loadStations = useCallback(async (q: string, tag: string) => {
    setLoadingRadio(true);
    try {
      if (tauriClient.isDesktop()) {
        const res = await tauriClient.radioSearchStations({
          query: q.trim() || undefined,
          tag: tag || undefined,
          limit: 28,
        });
        if (res.ok) {
          setStations(res.data);
          setLoadingRadio(false);
          return;
        }
      } else if (typeof navigator === 'undefined' || !/jsdom/i.test(navigator.userAgent)) {
        const params = new URLSearchParams({
          hidebroken: 'true',
          order: 'votes',
          reverse: 'true',
          limit: '24',
        });
        if (q.trim()) params.set('name', q.trim());
        if (tag) params.set('tag', tag);
        const resp = await fetch(`https://de1.api.radio-browser.info/json/stations/search?${params.toString()}`);
        if (resp.ok) {
          const raw = (await resp.json()) as Array<Record<string, unknown>>;
          const mapped: RadioStationIpc[] = raw
            .filter((s) => typeof s.url_resolved === 'string' && String(s.url_resolved).startsWith('http'))
            .map((s) => ({
              id: String(s.stationuuid ?? ''),
              name: String(s.name ?? 'Station').trim(),
              streamUrl: String(s.url_resolved ?? s.url ?? ''),
              homepage: String(s.homepage ?? ''),
              favicon: typeof s.favicon === 'string' && s.favicon.startsWith('http') ? s.favicon : null,
              country: String(s.country ?? ''),
              tags: String(s.tags ?? ''),
              codec: String(s.codec ?? 'MP3'),
              bitrate: Number(s.bitrate ?? 128),
              votes: Number(s.votes ?? 0),
            }));
          setStations(mapped);
        }
      }
    } catch {
      // Offline mode graceful handling
    }
    setLoadingRadio(false);
  }, []);

  useEffect(() => {
    void loadStations(radioQuery, selectedGenre);
  }, [selectedGenre]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleRadioSearch = (e: React.FormEvent) => {
    e.preventDefault();
    void loadStations(radioQuery, selectedGenre);
  };

  const handleCloudSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serverUrl.trim() || !subUser.trim() || !subPass) {
      pushToast({ tone: 'warning', title: 'Enter server URL, username, and password' });
      return;
    }
    try {
      window.localStorage.setItem(
        SUBSONIC_STORAGE_KEY,
        JSON.stringify({ serverUrl: serverUrl.trim(), username: subUser.trim() })
      );
    } catch {
      // ignore storage errors
    }
    setSearchingCloud(true);
    const res = await tauriClient.opensubsonicSearch({
      serverUrl: serverUrl.trim(),
      username: subUser.trim(),
      password: subPass,
      query: subQuery.trim(),
    });
    setSearchingCloud(false);
    if (res.ok) {
      setSubTracks(res.data);
      pushToast({ tone: 'success', title: `Found ${res.data.length} cloud tracks` });
    } else {
      pushToast({ tone: 'error', title: 'OpenSubsonic search failed', description: res.error.message });
    }
  };

  return (
    <div className="sn-page-container">
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 28, fontWeight: 700 }}>Discover &amp; Global Streaming</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: 14, marginTop: 4 }}>
            Stream full-length tracks via Audius, Jamendo, and the official visible YouTube IFrame Player—or tune into live global radio.
          </p>
        </div>
        <Button
          variant={cloudOpen ? 'primary' : 'secondary'}
          size="sm"
          leftIcon={<Cloud size={15} />}
          onClick={() => setCloudOpen((v) => !v)}
        >
          {cloudOpen ? 'Hide Providers & Cloud' : 'Providers & Cloud'}
        </Button>
      </div>

      {/* Full-Length Global Trending Tracks (Audius Open Network) */}
      <section className="sn-shelf" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Globe size={18} style={{ color: 'var(--accent-primary)' }} />
            <h2 style={{ fontSize: 20, fontWeight: 700 }}>Trending Worldwide (Full Tracks)</h2>
          </div>
          {trendingTracks.length > 0 && (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Play size={13} fill="currentColor" strokeWidth={0} />}
              onClick={() => setQueue(trendingTracks.map(onlineTrackToDomain), 0, true)}
            >
              Play Top Chart
            </Button>
          )}
        </div>

        <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4, scrollbarWidth: 'none' }}>
          {GLOBAL_GENRES.map((g) => (
            <button
              key={g}
              type="button"
              className={`sn-chip ${trendingGenre === g ? 'sn-chip--active' : ''}`.trim()}
              onClick={() => setTrendingGenre(g)}
            >
              {g}
            </button>
          ))}
        </div>

        {trendingTracks.length > 0 ? (
          <div className="sn-shelf__grid">
            {trendingTracks.map((item, idx) => (
              <MediaCard
                key={item.id}
                title={item.title}
                subtitle={`${item.artistName} · ${formatDuration(item.durationMs)}`}
                artworkSrc={item.artworkUrl}
                fallbackKind="track"
                onClick={() => setQueue(trendingTracks.map(onlineTrackToDomain), idx, true)}
                onPlay={() => setQueue(trendingTracks.map(onlineTrackToDomain), idx, true)}
              />
            ))}
          </div>
        ) : loadingTrending ? (
          <p style={{ color: 'var(--text-secondary)', fontSize: 13 }}>Loading global trending tracks…</p>
        ) : null}
      </section>

      {/* Direct Official YouTube Video URL / ID Quick Play */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const vid = parseYouTubeVideoId(ytDirectInput);
          if (!vid) {
            pushToast({ tone: 'warning', title: 'Paste a valid YouTube URL or 11-character video ID' });
            return;
          }
          setTrack(
            {
              id: `youtube:${vid}`,
              providerId: 'youtube',
              title: `YouTube Official (${vid})`,
              artistName: 'YouTube IFrame Player',
              albumTitle: 'YouTube Official Video',
              discNumber: 1,
              durationMs: 0,
              artworkPath: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
              sourceUri: `youtube://${vid}`,
              youtubeVideoId: vid,
              youtubeCandidates: [vid],
              isPreview: false,
              youtubeTried: true,
              liked: false,
              playCount: 0,
              dateAdded: new Date().toISOString(),
            },
            true
          );
          setYtDirectInput('');
        }}
        className="sn-card"
        style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, padding: '14px 16px' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 220 }}>
          <Tv size={18} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
          <div>
            <div style={{ fontSize: 14.5, fontWeight: 700 }}>Official YouTube IFrame Player</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              Visible video stage · Full songs (pauses in background per YouTube terms)
            </div>
          </div>
        </div>
        <div style={{ flex: 1, minWidth: 220 }}>
          <Input
            aria-label="YouTube video URL or ID"
            placeholder="Paste YouTube watch URL, youtu.be link, or video ID…"
            value={ytDirectInput}
            onChange={(e) => setYtDirectInput(e.target.value)}
          />
        </div>
        <Button type="submit" variant="primary" size="md" leftIcon={<Play size={14} fill="currentColor" strokeWidth={0} />}>
          Play Full Video
        </Button>
      </form>

      {/* Optional Providers (Jamendo Free CC Full Tracks, YouTube Data API Key, OpenSubsonic) */}
      {cloudOpen && (
        <section className="sn-card" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2 style={{ fontSize: 16, fontWeight: 700 }}>Authorized Full-Song API Keys (Optional)</h2>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Audius full tracks, local files, live radio, and public YouTube oEmbed resolution work out of the box. Add an optional Jamendo Client ID for Creative Commons full tracks or a YouTube Data API v3 key for direct browser quota.
            </p>
            <div className="sn-grid-2">
              <Input
                label="Jamendo Client ID (Free CC Full Tracks)"
                placeholder="Paste Jamendo developer client_id"
                value={jamendoClientId}
                onChange={(e) => {
                  setJamendoClientId(e.target.value);
                  setStoredJamendoClientId(e.target.value);
                }}
              />
              <Input
                label="YouTube Data API v3 Key (Optional)"
                type="password"
                placeholder="AIza..."
                value={ytApiKey}
                onChange={(e) => {
                  setYtApiKey(e.target.value);
                  setStoredYouTubeApiKey(e.target.value);
                }}
              />
            </div>

            {jamendoClientId.trim() && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setSearchingJamendo(true);
                  void searchJamendoCatalog(jamendoQuery, 16).then((items) => {
                    setJamendoTracks(items);
                    setSearchingJamendo(false);
                  });
                }}
                style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}
              >
                <div style={{ flex: 1 }}>
                  <Input
                    label="Search Jamendo Full-Length Tracks"
                    placeholder="Genre, artist, or song…"
                    value={jamendoQuery}
                    onChange={(e) => setJamendoQuery(e.target.value)}
                  />
                </div>
                <Button type="submit" variant="secondary" size="md" loading={searchingJamendo}>
                  Search Jamendo
                </Button>
              </form>
            )}

            {jamendoTracks.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {jamendoTracks.map((jt, idx) => (
                  <div key={jt.id} className="sn-lib-row" style={{ padding: '8px 10px', justifyContent: 'space-between' }}>
                    <button
                      type="button"
                      style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 0, border: 'none', background: 'transparent', textAlign: 'left' }}
                      onClick={() => setQueue(jamendoTracks.map(onlineTrackToDomain), idx, true)}
                    >
                      <Artwork src={jt.artworkUrl} alt={jt.title} size={42} sharp />
                      <div className="sn-lib-row__meta">
                        <span className="sn-lib-row__title">{jt.title}</span>
                        <span className="sn-lib-row__sub">{jt.artistName} · Jamendo Full · {formatDuration(jt.durationMs)}</span>
                      </div>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingTop: 10, borderTop: '1px solid var(--border-subtle)' }}>
            <Server size={17} style={{ color: 'var(--accent-primary)' }} />
            <h2 style={{ fontSize: 16, fontWeight: 700 }}>OpenSubsonic / Navidrome / Jellyfin Streaming</h2>
          </div>
          <form onSubmit={(e) => void handleCloudSearch(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="sn-grid-3">
              <Input
                label="Server URL"
                placeholder="https://music.example.com"
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
              />
              <Input
                label="Username"
                placeholder="username"
                value={subUser}
                onChange={(e) => setSubUser(e.target.value)}
              />
              <Input
                label="Password / Token"
                type="password"
                placeholder="••••••••"
                value={subPass}
                onChange={(e) => setSubPass(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
              <div style={{ flex: 1 }}>
                <Input
                  label="Search your cloud catalog"
                  placeholder="Song, artist, or album (leave blank to browse)"
                  value={subQuery}
                  onChange={(e) => setSubQuery(e.target.value)}
                />
              </div>
              <Button type="submit" variant="primary" size="md" loading={searchingCloud} leftIcon={<Search size={15} />}>
                Search Server
              </Button>
            </div>
          </form>

          {subTracks.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 4 }}>
              {subTracks.map((item, idx) => (
                <div key={item.id} className="sn-lib-row" style={{ padding: '8px 10px', justifyContent: 'space-between' }}>
                  <button
                    type="button"
                    style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 0, border: 'none', background: 'transparent', textAlign: 'left' }}
                    onClick={() => setQueue(subTracks.map(subsonicToTrack), idx, true)}
                  >
                    <Artwork src={item.coverArtUrl} alt={item.title} size={42} sharp />
                    <div className="sn-lib-row__meta">
                      <span className="sn-lib-row__title">{item.title}</span>
                      <span className="sn-lib-row__sub">
                        {item.artist} · {item.album} · {formatDuration(item.durationMs)}
                      </span>
                    </div>
                  </button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      void tauriClient
                        .downloadStart({
                          entityType: 'track',
                          entityId: item.id,
                          sourceUrl: item.streamUrl,
                        })
                        .then((r) => {
                          if (r.ok) pushToast({ tone: 'success', title: 'Offline download started', description: item.title });
                        });
                    }}
                  >
                    Download
                  </Button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/*Personalized History Discovery Mixes when local library has tracks */}
      {recommendations && recommendations.dailyMixes.length > 0 && (
        <ShelfSection title="Personalized Daily Mixes">
          <div className="sn-shelf__grid">
            {recommendations.dailyMixes.map((mix) => (
              <MediaCard
                key={mix.id}
                title={mix.title}
                subtitle={mix.subtitle}
                artworkSrc={mix.tracks[0]?.artworkPath}
                fallbackKind="playlist"
                onClick={() => setQueue(mix.tracks.map(toDomainTrack), 0, true)}
                onPlay={() => setQueue(mix.tracks.map(toDomainTrack), 0, true)}
              />
            ))}
          </div>
        </ShelfSection>
      )}

      {/* Live Worldwide Internet Radio */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Radio size={19} style={{ color: 'var(--accent-primary)' }} />
            <h2 style={{ fontSize: 21, fontWeight: 700 }}>Live Global Music Radio</h2>
          </div>

          <form onSubmit={handleRadioSearch} style={{ display: 'flex', gap: 8, width: 'min(360px, 100%)' }}>
            <div style={{ flex: 1 }}>
              <Input
                aria-label="Search global radio stations"
                leadingIcon={<Search size={15} />}
                placeholder="Search stations, genres, countries…"
                value={radioQuery}
                onChange={(e) => setRadioQuery(e.target.value)}
              />
            </div>
            <Button type="submit" variant="secondary" size="md" loading={loadingRadio}>
              Find
            </Button>
          </form>
        </div>

        <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4, scrollbarWidth: 'none' }}>
          {RADIO_GENRES.map((g) => (
            <button
              key={g.label}
              type="button"
              className={`sn-chip ${selectedGenre === g.id ? 'sn-chip--active' : ''}`.trim()}
              onClick={() => setSelectedGenre(g.id)}
            >
              {g.label}
            </button>
          ))}
        </div>

        {loadingRadio && stations.length === 0 ? (
          <div className="sn-shelf__grid" aria-label="Loading live radio stations">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="sn-media-card" style={{ pointerEvents: 'none' }}>
                <Skeleton height={156} />
                <Skeleton height={16} width="72%" />
                <Skeleton height={13} width="50%" />
              </div>
            ))}
          </div>
        ) : stations.length === 0 ? (
          <EmptyState
            icon={<Compass size={30} />}
            title="No stations loaded"
            description="Connect to the internet to browse and stream thousands of live music stations worldwide with zero downloads required."
            action={
              <Button variant="secondary" size="sm" onClick={() => void loadStations(radioQuery, selectedGenre)}>
                Retry
              </Button>
            }
          />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {stations.map((st, idx) => {
              const active = currentTrack?.id === `radio:${st.id}`;
              return (
                <div
                  key={st.id}
                  className={`sn-lib-row ${active ? 'sn-lib-row--active' : ''}`.trim()}
                  style={{ padding: '8px 10px', justifyContent: 'space-between' }}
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
                    onClick={() => setQueue(stations.map(stationToTrack), idx, true)}
                  >
                    <Artwork
                      src={st.favicon}
                      alt={st.name}
                      size={44}
                      sharp
                      fallbackIcon={<Radio size={18} />}
                    />
                    <div className="sn-lib-row__meta">
                      <span className="sn-lib-row__title">{st.name}</span>
                      <span className="sn-lib-row__sub">
                        {[st.country, st.tags.split(',').slice(0, 3).join(', ')].filter(Boolean).join(' · ') || 'Live Stream'}
                      </span>
                    </div>
                  </button>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                    <Badge tone={active && status === 'playing' ? 'accent' : 'neutral'}>
                      {st.codec || 'MP3'} {st.bitrate ? `${st.bitrate}k` : ''}
                    </Badge>
                    <Button
                      variant={active && status === 'playing' ? 'primary' : 'ghost'}
                      size="icon"
                      aria-label={`Play ${st.name}`}
                      onClick={() => setQueue(stations.map(stationToTrack), idx, true)}
                      style={{ width: 32, height: 32 }}
                    >
                      <Play size={15} fill="currentColor" strokeWidth={0} style={{ marginLeft: 1 }} />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
