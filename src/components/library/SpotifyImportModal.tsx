import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, FileSpreadsheet, Link2, Loader2, Music2, Upload, X } from 'lucide-react';
import { Artwork } from '@/components/media/MediaPrimitives';
import { SegmentedControl, TactileButton } from '@/components/settings/SettingsPrimitives';
import { androidBridge } from '@/services/androidBridge';
import {
  normalizeSpotifyLink,
  parseSpotifyCsvOrText,
  WEB_IMPORTED_TRACKS_PREFIX,
  WEB_PLAYLISTS_KEY,
  type SpotifyImportPreview,
} from '@/services/spotifyImport';
import { useLibraryStore } from '@/stores/libraryStore';
import { useUiStore } from '@/stores/uiStore';
import { BACK_PRIORITY, useBackHandler } from '@/utils/backHandler';
import { formatDuration } from '@/utils/format';

export interface SpotifyImportModalProps {
  open: boolean;
  onClose: () => void;
  onImported?: (result: { destination: 'playlist' | 'liked'; playlistId?: string | null; count: number; name: string }) => void;
}

type ImportMode = 'link' | 'csv';
type ImportDestination = 'playlist' | 'liked';

export const SpotifyImportModal: React.FC<SpotifyImportModalProps> = ({
  open,
  onClose,
  onImported,
}) => {
  const pushToast = useUiStore((s) => s.pushToast);
  const hydrateLikedSongs = useLibraryStore((s) => s.hydrateLikedSongs);
  const refreshPlaylists = useLibraryStore((s) => s.refreshPlaylists);
  const toggleLikeTrackRecord = useLibraryStore((s) => s.toggleLikeTrackRecord);

  const [mode, setMode] = useState<ImportMode>('link');
  const [linkInput, setLinkInput] = useState('');
  const [csvName, setCsvName] = useState('');
  const [rawText, setRawText] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveProgress, setSaveProgress] = useState<{ saved: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<SpotifyImportPreview | null>(null);
  const [playlistName, setPlaylistName] = useState('');
  const [destination, setDestination] = useState<ImportDestination>('playlist');

  const activeReqRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useBackHandler(BACK_PRIORITY.MODAL, open, () => {
    if (!saving) onClose();
    return true;
  });

  useEffect(() => {
    if (!open) {
      setError(null);
      setLoading(false);
      setSaving(false);
      setSaveProgress(null);
      return;
    }

    const onPreview = (evt: Event) => {
      const d = (evt as CustomEvent<SpotifyImportPreview & { requestId?: string }>).detail;
      if (!d || (activeReqRef.current && d.requestId && d.requestId !== activeReqRef.current)) return;
      activeReqRef.current = null;
      setLoading(false);
      if (d.cancelled) return;
      if (!d.ok || !Array.isArray(d.tracks) || d.tracks.length === 0) {
        setError(d.error ?? 'Could not find any tracks. Make sure the playlist is public or use CSV Import.');
        return;
      }
      setError(null);
      setPreview(d);
      setPlaylistName(d.name || 'Imported Playlist');
    };

    const onSaveProgress = (evt: Event) => {
      const d = (evt as CustomEvent<{ requestId?: string; saved?: number; total?: number }>).detail;
      if (!d || (activeReqRef.current && d.requestId && d.requestId !== activeReqRef.current)) return;
      setSaveProgress({ saved: Number(d.saved ?? 0), total: Number(d.total ?? 0) });
    };

    const onSaveResult = (evt: Event) => {
      const d = (evt as CustomEvent<{
        requestId?: string;
        ok?: boolean;
        destination?: 'playlist' | 'liked';
        playlistId?: string | null;
        savedCount?: number;
        name?: string;
        error?: string;
      }>).detail;
      if (!d || (activeReqRef.current && d.requestId && d.requestId !== activeReqRef.current)) return;
      activeReqRef.current = null;
      setSaving(false);
      setSaveProgress(null);
      if (!d.ok) {
        setError(d.error ?? 'Failed to save imported tracks.');
        return;
      }
      const count = Number(d.savedCount ?? 0);
      const dest = d.destination === 'liked' ? 'liked' : 'playlist';
      const finalName = d.name || playlistName || 'Imported Playlist';
      if (dest === 'liked') hydrateLikedSongs();
      else void refreshPlaylists();
      androidBridge.triggerHaptic('confirm');
      pushToast({
        tone: 'success',
        iconKind: dest === 'liked' ? 'like' : 'queue',
        title: dest === 'liked' ? `Added ${count} songs to Liked Songs` : `Imported "${finalName}"`,
        description: `${count} tracks saved · audio resolves on demand in 48 kHz Opus.`,
      });
      onImported?.({ destination: dest, playlistId: d.playlistId ?? null, count, name: finalName });
      setPreview(null);
      setLinkInput('');
      setRawText('');
      onClose();
    };

    window.addEventListener('sonora:android-spotify-preview', onPreview);
    window.addEventListener('sonora:android-spotify-save-progress', onSaveProgress);
    window.addEventListener('sonora:android-spotify-save-result', onSaveResult);
    return () => {
      window.removeEventListener('sonora:android-spotify-preview', onPreview);
      window.removeEventListener('sonora:android-spotify-save-progress', onSaveProgress);
      window.removeEventListener('sonora:android-spotify-save-result', onSaveResult);
    };
  }, [open, onClose, onImported, playlistName, hydrateLikedSongs, refreshPlaylists, pushToast]);

  const handleFetchLink = () => {
    const trimmed = linkInput.trim();
    const check = normalizeSpotifyLink(trimmed);
    if (!check.valid) {
      androidBridge.triggerHaptic('reject');
      setError('Paste a valid Spotify playlist, album, or track link (or spotify.link / spotify: URI).');
      return;
    }
    setError(null);
    setLoading(true);
    if (androidBridge.isAndroid()) {
      const reqId = `sp-link-${Date.now()}`;
      activeReqRef.current = reqId;
      const called = androidBridge.importSpotifyLink(reqId, trimmed);
      if (!called) {
        setLoading(false);
        setError('Spotify link fetching requires the Android app. Use CSV / Text import in web preview.');
      }
      return;
    }
    setLoading(false);
    setError('Direct Spotify link extraction runs natively on Android. Use CSV / Text import here.');
  };

  const handlePickCsv = () => {
    setError(null);
    if (androidBridge.isAndroid()) {
      const reqId = `sp-csv-${Date.now()}`;
      activeReqRef.current = reqId;
      setLoading(true);
      const called = androidBridge.pickSpotifyCsvFile(reqId);
      if (!called) {
        setLoading(false);
        fileInputRef.current?.click();
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const handleWebFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      setCsvName(file.name);
      const parsed = parseSpotifyCsvOrText(text, file.name);
      if (!parsed.ok) {
        setError(parsed.error ?? 'Could not parse file.');
        return;
      }
      setError(null);
      setPreview(parsed);
      setPlaylistName(parsed.name || 'Imported Playlist');
    } catch {
      setError('Could not read the selected file.');
    }
  };

  const handleParseText = () => {
    if (!rawText.trim()) {
      androidBridge.triggerHaptic('reject');
      setError('Paste CSV contents or one "Artist - Track Title" per line.');
      return;
    }
    setError(null);
    const suggested = csvName.trim() || 'Imported Playlist';
    if (androidBridge.isAndroid()) {
      const reqId = `sp-txt-${Date.now()}`;
      activeReqRef.current = reqId;
      setLoading(true);
      const called = androidBridge.parseSpotifyCsvText(reqId, suggested, rawText);
      if (called) return;
      setLoading(false);
    }
    const parsed = parseSpotifyCsvOrText(rawText, suggested);
    if (!parsed.ok) {
      setError(parsed.error ?? 'No tracks recognized.');
      return;
    }
    setPreview(parsed);
    setPlaylistName(parsed.name || suggested);
  };

  const handleConfirmImport = async () => {
    if (!preview || preview.tracks.length === 0 || saving) return;
    const finalName = playlistName.trim() || preview.name || 'Imported Playlist';
    setError(null);
    setSaving(true);
    setSaveProgress({ saved: 0, total: preview.tracks.length });

    if (androidBridge.isAndroid()) {
      const reqId = `sp-save-${Date.now()}`;
      activeReqRef.current = reqId;
      const called = androidBridge.saveSpotifyImport(reqId, {
        destination,
        name: finalName,
        artworkUrl: preview.artworkUrl ?? null,
        sourceUrl: preview.sourceUrl ?? '',
        tracks: preview.tracks,
      });
      if (called) return;
    }

    // Web / desktop preview fallback
    try {
      const now = Date.now();
      if (destination === 'liked') {
        for (let i = 0; i < preview.tracks.length; i += 1) {
          const t = preview.tracks[i]!;
          await toggleLikeTrackRecord({
            id: t.canonicalId,
            providerId: 'spotify_import',
            externalId: t.spotifyTrackId ?? null,
            albumId: null,
            artistId: null,
            title: t.title,
            artistName: t.artist,
            albumTitle: t.album,
            trackNumber: i + 1,
            discNumber: 1,
            durationMs: t.durationMs,
            releaseYear: null,
            genre: null,
            sampleRate: null,
            bitDepth: null,
            bitrateKbps: null,
            codec: null,
            artworkPath: t.artworkUrl ?? preview.artworkUrl ?? null,
            sourceUri: `sonora://pending/${t.canonicalId}`,
            liked: true,
            playCount: 0,
            dateAdded: new Date(now).toISOString(),
          });
          setSaveProgress({ saved: i + 1, total: preview.tracks.length });
        }
      } else {
        const playlistId = `pl-sp-${now}`;
        const existingRaw = window.localStorage.getItem(WEB_PLAYLISTS_KEY);
        const existing = existingRaw ? (JSON.parse(existingRaw) as Array<Record<string, unknown>>) : [];
        const newPl = {
          id: playlistId,
          name: finalName,
          description: `Imported from Spotify (${preview.tracks.length} tracks)`,
          artworkPath: preview.artworkUrl ?? null,
          isPublic: false,
          isCollaborative: false,
          isSmart: false,
          smartMatchAll: true,
          trackCount: preview.tracks.length,
          totalDurationMs: preview.tracks.reduce((a, t) => a + (t.durationMs || 0), 0),
          createdAt: new Date(now).toISOString(),
          updatedAt: new Date(now).toISOString(),
        };
        window.localStorage.setItem(WEB_PLAYLISTS_KEY, JSON.stringify([newPl, ...existing]));
        window.localStorage.setItem(
          `${WEB_IMPORTED_TRACKS_PREFIX}${playlistId}`,
          JSON.stringify(
            preview.tracks.map((t, idx) => ({
              id: t.canonicalId,
              title: t.title,
              artistName: t.artist,
              albumTitle: t.album,
              artworkPath: t.artworkUrl ?? preview.artworkUrl ?? null,
              durationMs: t.durationMs,
              position: idx,
              sourceUri: `sonora://pending/${t.canonicalId}`,
              providerId: 'spotify_import',
              dateAdded: new Date(now).toISOString(),
              playCount: 0,
              liked: false,
              codec: 'pending',
              bitrateKbps: null,
              sampleRateHz: null,
              bitDepth: null,
            })),
          ),
        );
        void refreshPlaylists();
        onImported?.({ destination: 'playlist', playlistId, count: preview.tracks.length, name: finalName });
      }
      pushToast({
        tone: 'success',
        title: destination === 'liked'
          ? `Added ${preview.tracks.length} songs to Liked Songs`
          : `Imported "${finalName}"`,
        description: `${preview.tracks.length} tracks saved.`,
      });
      setPreview(null);
      setLinkInput('');
      setRawText('');
      onClose();
    } catch {
      setError('Failed to save imported tracks.');
    } finally {
      setSaving(false);
      setSaveProgress(null);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Import from Spotify"
          data-spotify-import-modal="true"
          className="sn-home-ctx-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => {
            if (!saving) onClose();
          }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 120,
            backgroundColor: 'rgba(0, 0, 0, 0.76)',
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'center',
            padding: 12,
          }}
        >
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 18 }}
            transition={{ duration: 0.22 }}
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 480,
              maxHeight: '86vh',
              overflowY: 'auto',
              borderRadius: 16,
              backgroundColor: '#161618',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              padding: 18,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div style={{ minWidth: 0 }}>
                <h2 style={{ fontSize: 18, fontWeight: 700, color: '#FFFFFF', margin: 0 }}>
                  Import from Spotify
                </h2>
                <p style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.62)', margin: '2px 0 0' }}>
                  No API key needed · plays on demand in 48 kHz Opus
                </p>
              </div>
              <button
                type="button"
                aria-label="Close Import from Spotify"
                onClick={() => {
                  if (!saving) onClose();
                }}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 10,
                  border: '1px solid rgba(255,255,255,0.12)',
                  backgroundColor: '#1C1C1E',
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  cursor: 'pointer',
                }}
              >
                <X size={16} />
              </button>
            </div>

            {!preview ? (
              <>
                <SegmentedControl<ImportMode>
                  ariaLabel="Import source"
                  value={mode}
                  onChange={(m) => {
                    setMode(m);
                    setError(null);
                  }}
                  options={[
                    { value: 'link', label: 'Spotify Link' },
                    { value: 'csv', label: 'CSV / Text' },
                  ]}
                />

                {mode === 'link' ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <label style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.72)', fontWeight: 600 }}>
                      Public playlist, album, or track URL
                    </label>
                    <input
                      type="url"
                      value={linkInput}
                      onChange={(e) => setLinkInput(e.target.value)}
                      placeholder="https://open.spotify.com/playlist/..."
                      style={{
                        width: '100%',
                        padding: '11px 12px',
                        borderRadius: 10,
                        border: '1px solid rgba(255,255,255,0.14)',
                        backgroundColor: '#0C0C0E',
                        color: '#FFFFFF',
                        fontSize: 14,
                        boxSizing: 'border-box',
                      }}
                    />
                    <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)' }}>
                      Supports open.spotify.com links (incl. /intl-xx/ &amp; ?si=), spotify.link, spoti.fi, and spotify: URIs.
                    </span>
                    <TactileButton
                      variant="primary"
                      loading={loading}
                      leftIcon={<Link2 size={15} />}
                      onClick={handleFetchLink}
                    >
                      Fetch Tracks
                    </TactileButton>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".csv,.txt,text/csv,text/plain"
                      style={{ display: 'none' }}
                      onChange={(e) => void handleWebFileSelected(e)}
                    />
                    <TactileButton
                      variant="glass"
                      loading={loading}
                      leftIcon={<Upload size={15} />}
                      onClick={handlePickCsv}
                    >
                      Pick .csv or .txt File
                    </TactileButton>
                    <input
                      type="text"
                      value={csvName}
                      onChange={(e) => setCsvName(e.target.value)}
                      placeholder="Playlist name (optional)"
                      style={{
                        width: '100%',
                        padding: '10px 12px',
                        borderRadius: 10,
                        border: '1px solid rgba(255,255,255,0.12)',
                        backgroundColor: '#0C0C0E',
                        color: '#FFFFFF',
                        fontSize: 13.5,
                        boxSizing: 'border-box',
                      }}
                    />
                    <textarea
                      value={rawText}
                      onChange={(e) => setRawText(e.target.value)}
                      rows={5}
                      placeholder={'Paste Exportify CSV or one track per line:\nArtist - Track Title'}
                      style={{
                        width: '100%',
                        padding: '10px 12px',
                        borderRadius: 10,
                        border: '1px solid rgba(255,255,255,0.12)',
                        backgroundColor: '#0C0C0E',
                        color: '#FFFFFF',
                        fontSize: 13,
                        fontFamily: 'inherit',
                        resize: 'vertical',
                        boxSizing: 'border-box',
                      }}
                    />
                    <TactileButton
                      variant="primary"
                      loading={loading}
                      leftIcon={<FileSpreadsheet size={15} />}
                      onClick={handleParseText}
                    >
                      Parse Tracks
                    </TactileButton>
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 8,
                      padding: '10px 12px',
                      borderRadius: 10,
                      backgroundColor: 'rgba(255, 69, 58, 0.14)',
                      border: '1px solid rgba(255, 69, 58, 0.35)',
                      color: '#FFB3AE',
                      fontSize: 12.5,
                    }}
                  >
                    <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                    <span>{error}</span>
                  </div>
                )}
              </>
            ) : (
              <>
                {/* Preview Step */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <Artwork
                    src={preview.artworkUrl}
                    alt={playlistName || preview.name}
                    size={58}
                    fallbackIcon={<Music2 size={24} />}
                  />
                  <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <input
                      type="text"
                      aria-label="Playlist Name"
                      value={playlistName}
                      onChange={(e) => setPlaylistName(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: 10,
                        border: '1px solid rgba(255,255,255,0.14)',
                        backgroundColor: '#0C0C0E',
                        color: '#FFFFFF',
                        fontSize: 15,
                        fontWeight: 600,
                        boxSizing: 'border-box',
                      }}
                    />
                    <span className="sn-tabular" style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.65)' }}>
                      {preview.tracks.length} {preview.tracks.length === 1 ? 'track' : 'tracks'} ready to import
                    </span>
                  </div>
                </div>

                {preview.truncatedAt100 && (
                  <div
                    data-spotify-100-notice="true"
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 8,
                      padding: '10px 12px',
                      borderRadius: 10,
                      backgroundColor: 'rgba(10, 132, 255, 0.14)',
                      border: '1px solid rgba(10, 132, 255, 0.35)',
                      color: '#CCE6FF',
                      fontSize: 12.5,
                    }}
                  >
                    <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                    <span>
                      Spotify links include up to 100 tracks. For larger playlists or Liked Songs, use CSV Import.
                    </span>
                  </div>
                )}

                <SegmentedControl<ImportDestination>
                  ariaLabel="Import destination"
                  value={destination}
                  onChange={setDestination}
                  options={[
                    { value: 'playlist', label: 'Save as New Playlist' },
                    { value: 'liked', label: 'Add to Liked Songs' },
                  ]}
                />

                <div
                  style={{
                    maxHeight: 210,
                    overflowY: 'auto',
                    borderRadius: 12,
                    backgroundColor: '#1C1C1E',
                    border: '1px solid rgba(255,255,255,0.08)',
                    padding: '4px 0',
                  }}
                >
                  {preview.tracks.slice(0, 60).map((t, idx) => (
                    <div
                      key={`${t.canonicalId}-${idx}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: '8px 12px',
                        borderBottom:
                          idx < Math.min(preview.tracks.length, 60) - 1
                            ? '0.5px solid rgba(255,255,255,0.08)'
                            : 'none',
                      }}
                    >
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: 13.5,
                            fontWeight: 600,
                            color: '#FFFFFF',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {t.title}
                        </div>
                        <div
                          style={{
                            fontSize: 12,
                            color: 'rgba(255,255,255,0.58)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {t.artist}
                        </div>
                      </div>
                      {t.durationMs > 0 && (
                        <span
                          className="sn-tabular"
                          style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.48)', flexShrink: 0 }}
                        >
                          {formatDuration(t.durationMs)}
                        </span>
                      )}
                    </div>
                  ))}
                  {preview.tracks.length > 60 && (
                    <div
                      className="sn-tabular"
                      style={{
                        padding: '8px 12px',
                        fontSize: 12,
                        color: 'rgba(255,255,255,0.52)',
                        textAlign: 'center',
                      }}
                    >
                      + {preview.tracks.length - 60} more tracks
                    </div>
                  )}
                </div>

                {saveProgress && saveProgress.total > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div
                      style={{
                        width: '100%',
                        height: 6,
                        borderRadius: 6,
                        backgroundColor: 'rgba(255,255,255,0.14)',
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          width: '100%',
                          height: '100%',
                          backgroundColor: '#0A84FF',
                          transformOrigin: 'left center',
                          transform: `scaleX(${Math.min(1, saveProgress.saved / saveProgress.total)})`,
                          transition: 'transform 160ms linear',
                        }}
                      />
                    </div>
                    <span className="sn-tabular" style={{ fontSize: 12, color: 'rgba(255,255,255,0.65)' }}>
                      Saving {saveProgress.saved} / {saveProgress.total}…
                    </span>
                  </div>
                )}

                {error && (
                  <div role="alert" style={{ color: '#FFB3AE', fontSize: 12.5 }}>
                    {error}
                  </div>
                )}

                <div style={{ display: 'flex', gap: 8 }}>
                  <TactileButton
                    variant="ghost"
                    disabled={saving}
                    onClick={() => {
                      setPreview(null);
                      setError(null);
                    }}
                  >
                    Back
                  </TactileButton>
                  <TactileButton
                    variant="primary"
                    loading={saving}
                    style={{ flex: 1 }}
                    leftIcon={saving ? <Loader2 size={14} className="sn-spin" /> : <CheckCircle2 size={15} />}
                    onClick={() => void handleConfirmImport()}
                  >
                    {destination === 'liked' ? `Add ${preview.tracks.length} Liked` : `Import ${preview.tracks.length} Tracks`}
                  </TactileButton>
                </div>
              </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
