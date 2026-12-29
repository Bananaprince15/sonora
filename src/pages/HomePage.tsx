import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowUp, Disc3, MoreHorizontal, Play, User } from 'lucide-react';
import { SonoraLogo } from '@/components/brand/SonoraLogo';
import { Artwork } from '@/components/media/MediaPrimitives';
import { Skeleton } from '@/components/ui';
import { androidBridge } from '@/services/androidBridge';
import {
  fetchGlobalTrending,
  onlineTrackToDomain,
  searchGlobalCatalog,
} from '@/services/globalMusic';
import { getPersonalCloudConfig } from '@/services/personalCloud';
import { toDomainTrack, useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import type { Track } from '@/types/domain';
import { resolveArtworkSrc } from '@/utils/artwork';
import { getTimeGreeting } from '@/utils/format';
import { SONORA_SPRING_SNAPPY, useMotionSafe } from '@/utils/motion';

const EDITORIAL_2026_SETS = [
  { id: 'pop-2026', title: 'Pop Hits 2026', pill: 'POP HITS', query: 'pop 2026', borderHex: '#0EA5E9' },
  { id: 'sinhala-2026', title: 'Sinhala Hits 2026', pill: 'SINHALA HITS', query: 'sinhala', borderHex: '#F43F5E' },
  { id: 'hindi-2026', title: 'Hindi Hits 2026', pill: 'HINDI HITS', query: 'hindi', borderHex: '#EF4444' },
  { id: 'rnb-2026', title: 'R&B Hits 2026', pill: 'R&B HITS', query: 'rnb soul', borderHex: '#6366F1' },
  { id: 'club-2026', title: 'Club Hits 2026', pill: 'CLUB HITS', query: 'electronic house', borderHex: '#10B981' },
];

const ALL_HITS_COLLECTIONS = [
  { id: 'pop-gold', title: 'Pop Gold', topWord: 'POP', bottomWord: 'GOLD', query: 'pop vocal', bgHex: '#1E3A5F' },
  {
    id: 'hiphop-classics',
    title: 'Hip-Hop Classics',
    topWord: 'HIP HOP',
    bottomWord: 'CLASSICS',
    query: 'hip hop',
    bgHex: '#1D4ED8',
  },
  { id: 'lofi-gold', title: 'Midnight Lo-Fi', topWord: 'MIDNIGHT', bottomWord: 'LO-FI', query: 'lofi chill', bgHex: '#0F766E' },
  { id: 'rock-anthems', title: 'Rock Classics', topWord: 'ROCK', bottomWord: 'CLASSICS', query: 'indie rock', bgHex: '#B91C1C' },
];

export const HomePage: React.FC = () => {
  const navigate = useNavigationStore((s) => s.navigate);
  const { setQueue, addToQueue, currentTrack } = usePlayerStore();
  const pushToast = useUiStore((s) => s.pushToast);
  const { tracks } = useLibraryStore();

  const [fullTrending, setFullTrending] = useState<Track[]>([]);
  const [loadingTrending, setLoadingTrending] = useState(true);
  const [bannerHidden, setBannerHidden] = useState(false);
  const [loadingMixId, setLoadingMixId] = useState<string | null>(null);

  const motionSafe = useMotionSafe();
  const greeting = getTimeGreeting();
  const cloudCfg = getPersonalCloudConfig();

  useEffect(() => {
    let active = true;
    setLoadingTrending(true);
    void fetchGlobalTrending('', 28)
      .then((items) => {
        if (active) setFullTrending(items.map(onlineTrackToDomain));
      })
      .finally(() => {
        if (active) setLoadingTrending(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const allPlayablePool = useMemo(() => {
    const localDomain = tracks.map(toDomainTrack);
    return [...localDomain, ...fullTrending];
  }, [tracks, fullTrending]);

  // Build 4 Daily Mix cards with 2x2 mosaic album covers (Screenshot 1)
  const dailyMixCards = useMemo(() => {
    if (allPlayablePool.length === 0) return [];
    const cards: {
      id: string;
      title: string;
      eyebrow: string;
      artistsSummary: string;
      covers: (string | null | undefined)[];
      mixTracks: Track[];
    }[] = [];

    const chunkSize = Math.max(4, Math.ceil(allPlayablePool.length / 4));
    for (let m = 0; m < 4; m++) {
      const start = (m * 4) % allPlayablePool.length;
      const slice: Track[] = [];
      for (let k = 0; k < Math.min(10, Math.max(4, chunkSize)); k++) {
        const item = allPlayablePool[(start + k) % allPlayablePool.length];
        if (item) slice.push(item);
      }
      if (slice.length === 0) continue;
      const uniqueArtists = Array.from(new Set(slice.map((t) => t.artistName).filter(Boolean)));
      const artistsSummary =
        uniqueArtists.slice(0, 3).join(', ') + (uniqueArtists.length > 3 ? ' and more' : '');
      cards.push({
        id: `daily-mix-${m + 1}`,
        title: `Daily Mix ${m + 1}`,
        eyebrow: 'MADE FOR YOU',
        artistsSummary,
        covers: [
          slice[0]?.artworkPath,
          slice[1]?.artworkPath ?? slice[0]?.artworkPath,
          slice[2]?.artworkPath ?? slice[0]?.artworkPath,
          slice[3]?.artworkPath ?? slice[1]?.artworkPath,
        ],
        mixTracks: slice,
      });
    }
    return cards;
  }, [allPlayablePool]);

  // Group Song Mixes into horizontal columns of 4 stacked tracks each (Screenshot 2)
  const songMixColumns = useMemo(() => {
    const source = allPlayablePool.slice(0, 16);
    const cols: { tracks: Track[]; startIndex: number }[] = [];
    for (let i = 0; i < source.length; i += 4) {
      cols.push({ tracks: source.slice(i, i + 4), startIndex: i });
    }
    return cols;
  }, [allPlayablePool]);

  const freshDrops = useMemo(() => {
    if (fullTrending.length > 8) return fullTrending.slice(4, 14);
    return fullTrending.slice(0, 8);
  }, [fullTrending]);

  const newReleases = useMemo(() => {
    if (fullTrending.length > 14) return fullTrending.slice(10, 22);
    return fullTrending.slice(0, 10);
  }, [fullTrending]);

  const playCuratedQuery = async (id: string, title: string, query: string) => {
    androidBridge.haptic();
    setLoadingMixId(id);
    try {
      const results = await searchGlobalCatalog(query, 18);
      if (results.length > 0) {
        setQueue(results.map(onlineTrackToDomain), 0, true);
        pushToast({ tone: 'success', title: `Playing ${title}`, description: `${results.length} full-length songs` });
      } else if (allPlayablePool.length > 0) {
        setQueue(allPlayablePool, 0, true);
      }
    } finally {
      setLoadingMixId(null);
    }
  };

  const handleImportOrCloud = () => {
    androidBridge.haptic();
    if (androidBridge.isAndroid()) {
      androidBridge.pickSafAudioFiles();
    } else {
      navigate('settings-general');
    }
  };

  return (
    <div className="sn-oled-page">
      {/* Top Brand + Large Greeting + Circular Profile Avatar (Screenshot 1) */}
      <div className="sn-oled-hero-header">
        <div className="sn-oled-hero-header__left">
          <SonoraLogo size={18} mutedWordmark />
          <h1 className="sn-oled-display-title">{greeting}</h1>
        </div>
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

      {/* Dismissible Studio Release / Import & Cloud Card (Screenshot 1) */}
      {!bannerHidden && (
        <section className="sn-oled-banner-card" aria-label="Import your audio files">
          <div className="sn-oled-banner-card__top">
            <span className="sn-oled-banner-card__badge" aria-hidden="true">
              <span className="sn-oled-banner-card__badge-inner">
                <ArrowUp size={15} strokeWidth={2.6} />
              </span>
            </span>
            <div className="sn-oled-banner-card__text">
              <div className="sn-oled-banner-card__title">
                {cloudCfg.enabled
                  ? 'Personal Hi-Fi Cloud is connected'
                  : 'sonora 0.4.0 hi-fi studio is ready'}
              </div>
              <div className="sn-oled-banner-card__desc">
                {tracks.length > 0
                  ? `${tracks.length} songs indexed on device · Full-length 320kbps & FLAC background playback active.`
                  : 'Play full-length 320kbps streams, import songs on this phone, or connect your Personal Cloud.'}
              </div>
            </div>
          </div>

          <div className="sn-oled-banner-card__actions">
            <button
              type="button"
              className="sn-oled-white-pill"
              onClick={handleImportOrCloud}
            >
              {androidBridge.isAndroid() ? 'Import songs' : 'Music sources'}
            </button>
            <button
              type="button"
              className="sn-oled-hide-btn"
              onClick={() => setBannerHidden(true)}
            >
              Hide
            </button>
          </div>
        </section>
      )}

      {/* Top picks for you — 2x2 Mosaic Daily Mix Showcase Cards (Screenshot 1) */}
      <section className="sn-oled-section">
        <h2 className="sn-oled-section__title">Top picks for you</h2>

        {loadingTrending && dailyMixCards.length === 0 ? (
          <div className="sn-oled-rail">
            {Array.from({ length: 2 }).map((_, i) => (
              <div key={i} className="sn-daily-mix-card" style={{ pointerEvents: 'none' }}>
                <Skeleton height={316} />
              </div>
            ))}
          </div>
        ) : (
          <div className="sn-oled-rail">
            {dailyMixCards.map((card) => (
              <motion.button
                key={card.id}
                type="button"
                whileTap={motionSafe ? { scale: 0.975 } : undefined}
                transition={SONORA_SPRING_SNAPPY}
                className="sn-daily-mix-card"
                onClick={() => {
                  androidBridge.haptic();
                  setQueue(card.mixTracks, 0, true);
                }}
              >
                <div className="sn-daily-mix-card__mosaic">
                  {card.covers.map((src, idx) => {
                    const resolved = resolveArtworkSrc(src, 'card');
                    return (
                      <div key={idx} className="sn-daily-mix-card__quad">
                        {resolved ? (
                          <img src={resolved} alt="" decoding="async" />
                        ) : (
                          <div className="sn-daily-mix-card__fallback">
                            <Disc3 size={28} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                <div className="sn-daily-mix-card__footer">
                  <span className="sn-daily-mix-card__eyebrow">{card.eyebrow}</span>
                  <span className="sn-daily-mix-card__title">{card.title}</span>
                  <span className="sn-daily-mix-card__sub">{card.artistsSummary}</span>
                </div>
              </motion.button>
            ))}
          </div>
        )}
      </section>

      {/* Curated 2026 Hits Editorial Squares (Screenshot 2 Top) */}
      <section className="sn-oled-section">
        <div className="sn-oled-rail">
          {EDITORIAL_2026_SETS.map((ed, i) => {
            const cover = resolveArtworkSrc(fullTrending[i]?.artworkPath, 'card');
            const busy = loadingMixId === ed.id;
            return (
              <button
                key={ed.id}
                type="button"
                className="sn-hits2026-card"
                onClick={() => void playCuratedQuery(ed.id, ed.title, ed.query)}
              >
                <div
                  className="sn-hits2026-card__art"
                  style={{ borderColor: ed.borderHex }}
                >
                  <div className="sn-hits2026-card__year">
                    <span className="sn-hits2026-card__play-dot">
                      <Play size={9} fill="#000000" strokeWidth={0} />
                    </span>
                    <span>2026</span>
                  </div>
                  <div className="sn-hits2026-card__portrait">
                    {cover ? <img src={cover} alt={ed.title} decoding="async" /> : <Disc3 size={34} />}
                  </div>
                  <span className="sn-hits2026-card__pill">
                    {busy ? 'LOADING…' : ed.pill}
                  </span>
                </div>
                <span className="sn-oled-square-caption">{ed.title}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Song mixes — 4 Stacked Rows per Horizontal Snap Page with ••• Pill (Screenshot 2 Middle) */}
      {(loadingTrending || songMixColumns.length > 0) && (
        <section className="sn-oled-section">
          <h2 className="sn-oled-section__title">Song mixes</h2>

          {loadingTrending && songMixColumns.length === 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <Skeleton width={52} height={52} />
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <Skeleton width="62%" height={15} />
                    <Skeleton width="38%" height={13} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="sn-song-mix-rail">
              {songMixColumns.map((col, cIdx) => (
                <div key={cIdx} className="sn-song-mix-col">
                  {col.tracks.map((song, rIdx) => {
                    const globalIdx = col.startIndex + rIdx;
                    const active = currentTrack?.id === song.id;
                    return (
                      <div
                        key={song.id}
                        className={`sn-song-mix-row ${active ? 'sn-song-mix-row--active' : ''}`.trim()}
                      >
                        <button
                          type="button"
                          className="sn-song-mix-row__main"
                          onClick={() => {
                            androidBridge.haptic();
                            setQueue(allPlayablePool, globalIdx, true);
                          }}
                        >
                          <Artwork src={song.artworkPath} alt={song.title} size={52} />
                          <div className="sn-song-mix-row__meta">
                            <span className="sn-song-mix-row__title">{song.title}</span>
                            <span className="sn-song-mix-row__artist">{song.artistName}</span>
                          </div>
                        </button>
                        <button
                          type="button"
                          className="sn-more-pill"
                          aria-label={`Queue ${song.title}`}
                          onClick={() => {
                            androidBridge.haptic();
                            addToQueue(song);
                            pushToast({ tone: 'info', title: 'Added to queue', description: song.title });
                          }}
                        >
                          <MoreHorizontal size={15} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Fresh drops — LATEST HITS, SERVED HOT! (Screenshot 9) */}
      {freshDrops.length > 0 && (
        <section className="sn-oled-section">
          <div>
            <h2 className="sn-oled-section__title">Fresh drops</h2>
            <p className="sn-oled-section__eyebrow">LATEST HITS, SERVED HOT! 🔥</p>
          </div>
          <div className="sn-oled-rail">
            {freshDrops.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                className="sn-oled-square-card"
                onClick={() => {
                  androidBridge.haptic();
                  setQueue(freshDrops, idx, true);
                }}
              >
                <div className="sn-oled-square-card__art">
                  <Artwork src={item.artworkPath} alt={item.title} size={168} />
                </div>
                <span className="sn-oled-square-caption">{item.title}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* New releases (Screenshot 2 Bottom) */}
      {newReleases.length > 0 && (
        <section className="sn-oled-section">
          <h2 className="sn-oled-section__title">New releases</h2>
          <div className="sn-oled-rail">
            {newReleases.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                className="sn-oled-square-card"
                onClick={() => {
                  androidBridge.haptic();
                  setQueue(newReleases, idx, true);
                }}
              >
                <div className="sn-oled-square-card__art">
                  <Artwork src={item.artworkPath} alt={item.title} size={168} />
                </div>
                <span className="sn-oled-square-caption">{item.title}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* All hits — Graphic Editorial Classics (Screenshot 9 Bottom) */}
      <section className="sn-oled-section">
        <h2 className="sn-oled-section__title">All hits</h2>
        <div className="sn-oled-rail">
          {ALL_HITS_COLLECTIONS.map((col, idx) => {
            const art = resolveArtworkSrc(fullTrending[idx + 2]?.artworkPath, 'card');
            return (
              <button
                key={col.id}
                type="button"
                className="sn-oled-square-card"
                onClick={() => void playCuratedQuery(col.id, col.title, col.query)}
              >
                <div
                  className="sn-allhits-art"
                  style={{ backgroundColor: col.bgHex }}
                >
                  {art && <img src={art} alt={col.title} decoding="async" />}
                  <div className="sn-allhits-art__overlay">
                    <span>{col.topWord}</span>
                    <span>{col.bottomWord}</span>
                  </div>
                </div>
                <span className="sn-oled-square-caption">{col.title}</span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
