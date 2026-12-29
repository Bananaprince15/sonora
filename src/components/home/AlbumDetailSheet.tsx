import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, Disc3, Heart, Loader2, Play, Settings, X } from 'lucide-react';
import { TactileButton, triggerLightHaptic } from '@/components/settings/SettingsPrimitives';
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
import { useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import { formatDuration } from '@/utils/format';
import { SONORA_SPRING_SHEET, useMotionSafe } from '@/utils/motion';

export interface AlbumDetailSheetProps {
  album: ChartAlbum | null;
  onClose: () => void;
}

export const AlbumDetailSheet: React.FC<AlbumDetailSheetProps> = ({ album, onClose }) => {
  const navigate = useNavigationStore((s) => s.navigate);
  const { setQueue, currentTrack } = usePlayerStore();
  const { likedSongs, isTrackLiked, toggleLikeTrackRecord } = useLibraryStore();
  const pushToast = useUiStore((s) => s.pushToast);
  const motionSafe = useMotionSafe();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [meta, setMeta] = useState<ChartAlbum | null>(album);
  const [tracks, setTracks] = useState<AlbumDetailTrack[]>([]);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);

  useEffect(() => {
    if (!album) {
      setTracks([]);
      setMeta(null);
      setError(null);
      setStreamError(null);
      return;
    }
    let active = true;
    setMeta(album);
    setLoading(true);
    setError(null);
    setStreamError(null);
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
    if (getAllConfiguredServerUrls().length === 0) {
      setStreamError('No Server URL configured. Open Settings to connect your server for full-length playback.');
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
        usePlayerStore.getState().showFailedTrack(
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
            initial={motionSafe ? { y: '100%' } : undefined}
            animate={motionSafe ? { y: 0 } : undefined}
            exit={motionSafe ? { y: '100%' } : undefined}
            transition={SONORA_SPRING_SHEET}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Bar */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 16px 8px',
                borderBottom: '1px solid rgba(255,255,255,0.08)',
              }}
            >
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>
                Album
              </span>
              <button
                type="button"
                aria-label="Close album details"
                onClick={onClose}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 10,
                  border: '1px solid rgba(255,255,255,0.1)',
                  backgroundColor: 'rgba(255,255,255,0.06)',
                  color: '#FFFFFF',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <X size={16} />
              </button>
            </div>

            <div className="sn-album-sheet__scroll">
              {/* Album Hero */}
              <div style={{ display: 'flex', gap: 14, alignItems: 'center', padding: '16px 0' }}>
                <div
                  style={{
                    width: 108,
                    height: 108,
                    borderRadius: 12,
                    overflow: 'hidden',
                    backgroundColor: '#1c1c22',
                    border: '1px solid rgba(255,255,255,0.1)',
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {meta?.artworkUrl ? (
                    <img
                      src={meta.artworkUrl}
                      alt={meta.title}
                      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                    />
                  ) : (
                    <Disc3 size={34} color="rgba(255,255,255,0.35)" />
                  )}
                </div>

                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div
                    style={{
                      fontSize: 18,
                      fontWeight: 700,
                      letterSpacing: '-0.3px',
                      color: '#FFFFFF',
                      lineHeight: 1.2,
                    }}
                  >
                    {meta?.title}
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 500, color: '#0A84FF' }}>
                    {meta?.artist}
                  </div>
                  <div
                    className="sn-tabular"
                    style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}
                  >
                    {[meta?.genre, yearLabel, tracks.length > 0 ? `${tracks.length} tracks` : null]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                  <div style={{ marginTop: 6 }}>
                    <TactileButton
                      variant="primary"
                      size="sm"
                      disabled={tracks.length === 0 || resolvingId !== null}
                      loading={tracks.length > 0 && resolvingId === tracks[0]?.id}
                      leftIcon={<Play size={14} fill="#FFFFFF" strokeWidth={0} />}
                      onClick={() => {
                        if (tracks[0]) void handlePlayTrack(tracks[0]);
                      }}
                    >
                      Play Album
                    </TactileButton>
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
                    return (
                      <div
                        key={t.id}
                        className="sn-tactile-row"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          minHeight: 50,
                          borderBottom: '1px solid rgba(255,255,255,0.08)',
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
                            color: isPlayingThis ? '#0A84FF' : '#FFFFFF',
                          }}
                        >
                          <span
                            className="sn-tabular"
                            style={{
                              width: 24,
                              textAlign: 'center',
                              fontSize: 13,
                              color: isPlayingThis ? '#0A84FF' : 'var(--text-secondary)',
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
                                color: 'var(--text-secondary)',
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
                            style={{ fontSize: 12.5, color: 'var(--text-secondary)', flexShrink: 0 }}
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
                            color: isLiked ? '#0A84FF' : 'rgba(255,255,255,0.55)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            flexShrink: 0,
                          }}
                        >
                          <Heart size={16} fill={isLiked ? '#0A84FF' : 'none'} />
                        </button>
                      </div>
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
