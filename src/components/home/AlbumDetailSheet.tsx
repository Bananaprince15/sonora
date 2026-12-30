import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Disc3, Download, Heart, Loader2, Pin, Play, Settings, X } from 'lucide-react';
import { ProgressiveHeroArtwork } from '@/components/media/ProgressiveHeroArtwork';
import { SwipeableTrackRow } from '@/components/media/SwipeableTrackRow';
import { TactileButton, triggerLightHaptic } from '@/components/settings/SettingsPrimitives';
import { MarqueeText } from '@/components/ui';
import { androidBridge } from '@/services/androidBridge';
import {
  fetchOfficialAlbumDetail,
  type AlbumDetailTrack,
  type ChartAlbum,
} from '@/services/homeCharts';
import {
  getAllConfiguredServerUrls,
  matchAndResolveOfficialTrack,
  officialTrackToDomain,
} from '@/services/remoteApi';
import { useLibraryOrgStore } from '@/stores/libraryOrgStore';
import { useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { useOfflineCacheStore } from '@/stores/offlineCacheStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import { BACK_PRIORITY, useBackHandler } from '@/utils/backHandler';
import {
  type AmbientPalette,
  DEFAULT_SONORA_PALETTE,
  extractArtworkPalette,
} from '@/utils/colorExtract';
import { formatDuration } from '@/utils/format';
import { SONORA_SPRING_SHEET, useMotionSafe } from '@/utils/motion';

export interface AlbumDetailSheetProps {
  album: ChartAlbum | null;
  onClose: () => void;
}

export const AlbumDetailSheet: React.FC<AlbumDetailSheetProps> = ({ album, onClose }) => {
  const navigate = useNavigationStore((s) => s.navigate);
  const { setQueue, currentTrack, playNextInQueue, addToQueue } = usePlayerStore();
  const { likedSongs, isTrackLiked, toggleLikeTrackRecord } = useLibraryStore();
  const { isPinned, togglePin } = useLibraryOrgStore();
  const { downloadTrack, isDownloaded, progressById } = useOfflineCacheStore();
  const pushToast = useUiStore((s) => s.pushToast);
  const motionSafe = useMotionSafe();

  useBackHandler(BACK_PRIORITY.MODAL, Boolean(album), onClose);

  const [downloadingAll, setDownloadingAll] = useState(false);

  const handleDownloadAll = async () => {
    const uncached = tracks.filter((t) => !isDownloaded(t.id));
    if (uncached.length === 0) {
      pushToast({ tone: 'info', title: 'All album tracks already saved offline' });
      return;
    }
    triggerLightHaptic();
    setDownloadingAll(true);
    try {
      let queued = 0;
      for (const t of uncached) {
        const domain = officialTrackToDomain(t, { url: '', mimeType: null, bitrateKbps: null, codec: null });
        const res = await downloadTrack(domain);
        if (res.ok) queued++;
      }
      pushToast({
        tone: queued > 0 ? 'success' : 'warning',
        title: queued > 0 ? `Downloading ${queued} track${queued === 1 ? '' : 's'} offline` : 'Could not queue album downloads',
      });
    } finally {
      setDownloadingAll(false);
    }
  };

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [meta, setMeta] = useState<ChartAlbum | null>(album);
  const [tracks, setTracks] = useState<AlbumDetailTrack[]>([]);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [palette, setPalette] = useState<AmbientPalette>(DEFAULT_SONORA_PALETTE);
  const [scrollTop, setScrollTop] = useState(0);
  const [pullZoom, setPullZoom] = useState(0);
  const touchStartYRef = React.useRef<number | null>(null);

  useEffect(() => {
    if (!album) {
      setTracks([]);
      setMeta(null);
      setError(null);
      setStreamError(null);
      setPalette(DEFAULT_SONORA_PALETTE);
      setScrollTop(0);
      setPullZoom(0);
      return;
    }
    let active = true;
    setMeta(album);
    setLoading(true);
    setError(null);
    setStreamError(null);
    setScrollTop(0);
    void extractArtworkPalette(album.artworkUrl, `${album.title}-${album.artist}`).then((p) => {
      if (active) setPalette(p);
    });
    void fetchOfficialAlbumDetail(album.collectionId, album)
      .then((res) => {
        if (!active) return;
        if (res.collection) setMeta(res.collection);
        if (res.ok) {
          setTracks(res.tracks);
        } else {
          setError(res.error ?? 'Could not load album tracklist.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [album]);

  const handlePlayTrack = async (track: AlbumDetailTrack) => {
    triggerLightHaptic();
    if (!androidBridge.isAndroid() && getAllConfiguredServerUrls().length === 0) {
      setStreamError(
        'No Server URL configured. Open Settings to connect your server for full-length playback.'
      );
      return;
    }
    setResolvingId(track.id);
    setStreamError(null);
    try {
      const res = await matchAndResolveOfficialTrack(track);
      if (res.ok && res.stream?.url) {
        const domain = officialTrackToDomain(track, res.stream, res.matchedTrackId, res.fallbackStreams);
        setQueue([domain], 0, true);
        pushToast({
          tone: 'success',
          title: `Playing ${track.title}`,
          description: res.matchedChannel ?? track.artist,
        });
      } else {
        const msg = res.error ?? 'Could not match an official audio stream.';
        setStreamError(msg);
        usePlayerStore
          .getState()
          .showFailedTrack(
            officialTrackToDomain(track, { url: '', mimeType: null, bitrateKbps: null, codec: null }),
            msg
          );
      }
    } catch (err) {
      setStreamError(err instanceof Error ? err.message : 'Playback failed.');
    } finally {
      setResolvingId(null);
    }
  };

  const yearLabel = meta?.releaseDate ? meta.releaseDate.slice(0, 4) : null;
  const stickyTitleOpacity = Math.max(0, Math.min(1, (scrollTop - 130) / 80));
  const artScale = motionSafe ? 1 + Math.min(0.18, pullZoom / 260) : 1;
  const artParallaxY = motionSafe ? Math.max(-28, -scrollTop * 0.22) : 0;
  const accentHex = palette.vibrantHex || '#0A84FF';

  return (
    <AnimatePresence>
      {album && (
        <motion.div
          key="album-sheet-backdrop"
          className="sn-album-sheet-backdrop"
          initial={motionSafe ? { opacity: 0 } : undefined}
          animate={motionSafe ? { opacity: 1 } : undefined}
          exit={motionSafe ? { opacity: 0 } : undefined}
          transition={{ duration: 0.18 }}
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-label={meta?.title ?? album.title}
            className="sn-album-sheet"
            style={{
              backgroundColor: '#09090B',
              backgroundImage: `linear-gradient(180deg, ${palette.darkVibrantHex} 0%, #09090B 44%, #09090B 100%)`,
            }}
            initial={motionSafe ? { y: '100%' } : undefined}
            animate={motionSafe ? { y: 0 } : undefined}
            exit={motionSafe ? { y: '100%' } : undefined}
            transition={SONORA_SPRING_SHEET}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Sticky Frosted Header with Scroll-Linked Title Crossfade */}
            <div
              className="sn-parallax-sticky-bar"
              style={{
                backgroundColor:
                  stickyTitleOpacity > 0.1
                    ? `rgba(9, 9, 11, ${(0.55 + stickyTitleOpacity * 0.28).toFixed(2)})`
                    : 'rgba(9, 9, 11, 0.34)',
                borderBottomColor: `rgba(255, 255, 255, ${(0.04 + stickyTitleOpacity * 0.08).toFixed(2)})`,
              }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                {stickyTitleOpacity > 0.15 ? (
                  <MarqueeText
                    text={meta?.title ?? album.title}
                    style={{
                      opacity: stickyTitleOpacity,
                      fontSize: 15,
                      fontWeight: 700,
                      color: '#FFFFFF',
                      letterSpacing: '-0.02em',
                    }}
                  />
                ) : (
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'rgba(255,255,255,0.64)' }}>
                    Album
                  </span>
                )}
              </div>
              <button
                type="button"
                aria-label="Close album details"
                onClick={onClose}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 10,
                  border: '1px solid rgba(255,255,255,0.12)',
                  backgroundColor: 'rgba(255,255,255,0.08)',
                  color: '#FFFFFF',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <X size={16} />
              </button>
            </div>

            <div
              className="sn-album-sheet__scroll"
              style={{ padding: '0 16px 20px' }}
              onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
              onTouchStart={(e) => {
                if (e.currentTarget.scrollTop <= 1) {
                  touchStartYRef.current = e.touches[0]?.clientY ?? null;
                } else {
                  touchStartYRef.current = null;
                }
              }}
              onTouchMove={(e) => {
                if (touchStartYRef.current === null || e.currentTarget.scrollTop > 1) return;
                const dy = (e.touches[0]?.clientY ?? touchStartYRef.current) - touchStartYRef.current;
                if (dy > 0) setPullZoom(Math.min(120, dy * 0.6));
              }}
              onTouchEnd={() => {
                touchStartYRef.current = null;
                setPullZoom(0);
              }}
            >
              {/* Parallax Full-Bleed Hero Artwork with Ambient Wash into #09090B */}
              <div className="sn-parallax-hero" style={{ marginTop: 12 }}>
                <div
                  className="sn-parallax-hero__art"
                  style={{
                    transform: `translate3d(0, ${artParallaxY}px, 0) scale(${artScale})`,
                    transition: pullZoom === 0 ? 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
                  }}
                >
                  <ProgressiveHeroArtwork
                    src={meta?.artworkUrl}
                    canonicalId={meta?.collectionId}
                    title={meta?.title}
                    artist={meta?.artist}
                    alt={meta?.title ?? album.title}
                    fallback={
                      <div
                        style={{
                          width: '100%',
                          height: '100%',
                          backgroundColor: '#141418',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Disc3 size={54} color="rgba(255,255,255,0.32)" />
                      </div>
                    }
                  />
                </div>
                <div
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    inset: 0,
                    backgroundImage:
                      'linear-gradient(180deg, rgba(9,9,11,0.06) 0%, rgba(9,9,11,0.32) 55%, #09090B 98%)',
                    pointerEvents: 'none',
                  }}
                />
                <div
                  className="sn-parallax-hero__content"
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    bottom: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                >
                  <MarqueeText
                    as="h2"
                    text={meta?.title ?? album.title}
                    style={{
                      fontSize: 24,
                      fontWeight: 800,
                      letterSpacing: '-0.03em',
                      color: '#FFFFFF',
                      lineHeight: 1.15,
                    }}
                  />
                  <div style={{ fontSize: 15, fontWeight: 600, color: accentHex }}>
                    {meta?.artist}
                  </div>
                  <div className="sn-tabular" style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.68)' }}>
                    {[meta?.genre, yearLabel, tracks.length > 0 ? `${tracks.length} tracks` : null]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                  <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <TactileButton
                      variant="primary"
                      size="sm"
                      disabled={tracks.length === 0 || resolvingId !== null}
                      loading={tracks.length > 0 && resolvingId === tracks[0]?.id}
                      leftIcon={<Play size={14} fill="#FFFFFF" strokeWidth={0} />}
                      style={{ backgroundColor: accentHex, borderColor: accentHex }}
                      onClick={() => {
                        if (tracks[0]) void handlePlayTrack(tracks[0]);
                      }}
                    >
                      Play Album
                    </TactileButton>
                    {meta && (
                      <TactileButton
                        variant="glass"
                        size="sm"
                        leftIcon={
                          <Pin
                            size={14}
                            fill={isPinned(meta.collectionId, 'album') ? 'currentColor' : 'none'}
                          />
                        }
                        onClick={() => {
                          const res = togglePin({
                            id: meta.collectionId,
                            kind: 'album',
                            title: meta.title,
                            subtitle: meta.artist,
                            artworkPath: meta.artworkUrl,
                            collectionId: meta.collectionId,
                          });
                          pushToast({
                            tone: res.ok ? 'success' : 'warning',
                            iconKind: 'pin',
                            artworkUrl: meta.artworkUrl,
                            title: res.ok
                              ? res.pinned
                                ? `Pinned "${meta.title}"`
                                : `Unpinned "${meta.title}"`
                              : (res.message ?? 'Cannot pin'),
                          });
                        }}
                      >
                        {isPinned(meta.collectionId, 'album') ? 'Pinned' : 'Pin to Library'}
                      </TactileButton>
                    )}
                    {tracks.length > 0 && (
                      <TactileButton
                        variant="glass"
                        size="sm"
                        loading={downloadingAll}
                        leftIcon={!downloadingAll ? <Download size={14} /> : undefined}
                        onClick={() => void handleDownloadAll()}
                      >
                        Download All
                      </TactileButton>
                    )}
                  </div>
                </div>
              </div>

              {streamError && (
                <div
                  role="alert"
                  style={{
                    marginBottom: 12,
                    padding: '10px 12px',
                    borderRadius: 12,
                    backgroundColor: 'rgba(255,69,58,0.12)',
                    border: '1px solid rgba(255,69,58,0.28)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    fontSize: 12.5,
                    color: '#FF6961',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <AlertCircle size={15} style={{ flexShrink: 0 }} />
                    <span>{streamError}</span>
                  </div>
                  {streamError.includes('Settings') && (
                    <TactileButton
                      variant="glass"
                      size="sm"
                      leftIcon={<Settings size={13} />}
                      onClick={() => {
                        onClose();
                        navigate('settings-general');
                      }}
                    >
                      Settings
                    </TactileButton>
                  )}
                </div>
              )}

              {loading ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {Array.from({ length: 6 }).map((_, idx) => (
                    <div key={idx} className="sn-shimmer-card" style={{ height: 48 }} />
                  ))}
                </div>
              ) : error ? (
                <div style={{ padding: '16px 0', color: 'var(--text-secondary)', fontSize: 13.5 }}>
                  {error}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  {tracks.map((t, idx) => {
                    const isBusy = resolvingId === t.id;
                    const isPlayingThis = currentTrack?.id === t.id;
                    const isLiked = Boolean(likedSongs) && isTrackLiked(t.id);
                    const domainForQueue = officialTrackToDomain(t, {
                      url: '',
                      mimeType: null,
                      bitrateKbps: null,
                      codec: null,
                    });
                    return (
                      <SwipeableTrackRow
                        key={t.id}
                        onPlayNext={() => {
                          playNextInQueue(domainForQueue);
                          pushToast({
                            tone: 'info',
                            iconKind: 'next',
                            artworkUrl: t.artworkUrl,
                            title: 'Playing next',
                            description: t.title,
                          });
                        }}
                        onAddToQueue={() => {
                          addToQueue(domainForQueue);
                          pushToast({
                            tone: 'info',
                            iconKind: 'queue',
                            artworkUrl: t.artworkUrl,
                            title: 'Added to queue',
                            description: t.title,
                          });
                        }}
                      >
                      <div
                        className="sn-tactile-row"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          minHeight: 50,
                          borderBottom: '0.5px solid rgba(255,255,255,0.08)',
                        }}
                      >
                        <button
                          type="button"
                          disabled={resolvingId !== null}
                          onClick={() => void handlePlayTrack(t)}
                          style={{
                            flex: 1,
                            minWidth: 0,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 12,
                            padding: '8px 6px',
                            border: 'none',
                            background: 'transparent',
                            textAlign: 'left',
                            cursor: 'pointer',
                            color: isPlayingThis ? accentHex : '#FFFFFF',
                          }}
                        >
                          <span
                            className="sn-tabular"
                            style={{
                              width: 24,
                              textAlign: 'center',
                              fontSize: 13,
                              color: isPlayingThis ? accentHex : 'var(--text-secondary)',
                              flexShrink: 0,
                            }}
                          >
                            {isBusy ? (
                              <Loader2 size={14} className="sn-spin" />
                            ) : (
                              t.trackNumber || idx + 1
                            )}
                          </span>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div
                              style={{
                                fontSize: 14.5,
                                fontWeight: 600,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {t.title}
                            </div>
                            <div
                              style={{
                                fontSize: 12.5,
                                color: 'rgba(255,255,255,0.64)',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {t.artist}
                            </div>
                          </div>
                          <span
                            className="sn-tabular"
                            style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.6)', flexShrink: 0 }}
                          >
                            {t.durationMs > 0 ? formatDuration(t.durationMs) : ''}
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-label={isLiked ? `Unlike ${t.title}` : `Like ${t.title}`}
                          onClick={() => {
                            triggerLightHaptic();
                            void toggleLikeTrackRecord(
                              officialTrackToDomain(t, { url: '', mimeType: null, bitrateKbps: null, codec: null })
                            );
                          }}
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: 10,
                            border: 'none',
                            background: 'transparent',
                            color: isLiked ? accentHex : 'rgba(255,255,255,0.55)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            flexShrink: 0,
                          }}
                        >
                          <Heart size={16} fill={isLiked ? accentHex : 'none'} />
                        </button>
                        {(() => {
                          const cached = isDownloaded(t.id);
                          const dlStatus = progressById[t.id]?.status;
                          const dlBusy = dlStatus === 'resolving' || dlStatus === 'downloading';
                          return (
                            <button
                              type="button"
                              aria-label={cached ? `${t.title} downloaded` : `Download ${t.title}`}
                              onClick={() => {
                                triggerLightHaptic();
                                void downloadTrack(
                                  officialTrackToDomain(t, { url: '', mimeType: null, bitrateKbps: null, codec: null })
                                ).then((res) => {
                                  pushToast({ tone: res.ok ? 'info' : 'warning', title: res.message });
                                });
                              }}
                              style={{
                                width: 34,
                                height: 34,
                                borderRadius: 10,
                                border: 'none',
                                background: 'transparent',
                                color: cached ? '#30D158' : 'rgba(255,255,255,0.55)',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                                flexShrink: 0,
                              }}
                            >
                              {cached ? (
                                <CheckCircle2 size={15} />
                              ) : dlBusy ? (
                                <Loader2 size={15} className="sn-spin" />
                              ) : (
                                <Download size={15} />
                              )}
                            </button>
                          );
                        })()}
                      </div>
                      </SwipeableTrackRow>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
