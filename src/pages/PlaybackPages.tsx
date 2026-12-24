import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  GripVertical,
  ListOrdered,
  MicVocal,
  RotateCcw,
  Save,
  Search,
  Sliders,
  Trash2,
} from 'lucide-react';
import { Badge, Button, Card, EmptyState, Input, Slider, Switch } from '@/components/ui';
import { tauriClient } from '@/services/tauriClient';
import { useLibraryStore } from '@/stores/libraryStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import type { LyricLineIpc, LyricsRecordIpc } from '@/types/ipc';
import { formatDuration } from '@/utils/format';

export const EQ_BAND_LABELS = ['31 Hz', '62 Hz', '125 Hz', '250 Hz', '500 Hz', '1 kHz', '2 kHz', '4 kHz', '8 kHz', '16 kHz'];

export const EQ_PRESETS: Record<string, number[]> = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  'Bass Booster': [6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
  'Bass Reducer': [-5, -4, -3, -1, 0, 0, 0, 0, 0, 0],
  'Treble Booster': [0, 0, 0, 0, 0, 1, 2, 4, 5, 6],
  'Treble Reducer': [0, 0, 0, 0, 0, -1, -2, -3, -4, -5],
  Vocal: [-2, -1, 0, 2, 4, 4, 2, 0, -1, -2],
  Acoustic: [3, 2, 1, 1, 2, 1, 2, 3, 2, 1],
  Classical: [4, 3, 2, 0, -1, -1, 0, 2, 3, 4],
  Dance: [5, 4, 2, 0, 1, 2, 3, 3, 2, 1],
  Electronic: [5, 4, 1, 0, -1, 1, 2, 4, 5, 4],
  'Hip-Hop': [5, 4, 2, 1, -1, 0, 1, 1, 2, 3],
  Jazz: [3, 2, 1, 2, -1, -1, 0, 1, 2, 3],
  Rock: [4, 3, 1, -1, -1, 1, 3, 4, 4, 3],
  Custom: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
};

export const QueuePage: React.FC = () => {
  const {
    queue,
    queueIndex,
    currentTrack,
    setQueue,
    removeFromQueue,
    reorderQueue,
    clearQueue,
  } = usePlayerStore();
  const { createPlaylist, addTrackToPlaylist } = useLibraryStore();
  const pushToast = useUiStore((s) => s.pushToast);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  const handleSaveAsPlaylist = async () => {
    if (queue.length === 0) return;
    const pl = await createPlaylist({
      name: `Queue Session (${new Date().toLocaleDateString()})`,
      description: `Saved from active playback queue (${queue.length} tracks)`,
    });
    if (pl) {
      for (const t of queue) {
        await addTrackToPlaylist(pl.id, t.id);
      }
      pushToast({ tone: 'success', title: `Saved queue as "${pl.name}"` });
    }
  };

  return (
    <div className="sn-page-container">
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800 }}>Playback Queue</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: 13.5 }}>
            Drag tracks to reorder upcoming playback, remove entries, or save your queue as a playlist.
          </p>
        </div>
        {queue.length > 0 && (
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="secondary" size="sm" leftIcon={<Save size={14} />} onClick={() => void handleSaveAsPlaylist()}>
              Save as Playlist
            </Button>
            <Button variant="danger" size="sm" leftIcon={<Trash2 size={14} />} onClick={clearQueue}>
              Clear Queue
            </Button>
          </div>
        )}
      </div>

      {queue.length === 0 ? (
        <EmptyState
          icon={<ListOrdered size={22} />}
          title="No Tracks in Queue"
          description="Play any album, playlist, or local track to populate your playback queue."
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {queue.map((track, idx) => (
            <Card
              key={`${track.id}-${idx}`}
              elevated={idx === queueIndex}
              draggable
              onDragStart={() => setDragIdx(idx)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (dragIdx !== null && dragIdx !== idx) {
                  reorderQueue(dragIdx, idx);
                }
                setDragIdx(null);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '10px 14px',
                borderColor: idx === queueIndex ? 'var(--accent-primary)' : undefined,
              }}
            >
              <GripVertical size={15} style={{ color: 'var(--text-tertiary)', cursor: 'grab' }} />
              <button
                type="button"
                className="sn-link-btn"
                style={{ flex: 1, minWidth: 0 }}
                onClick={() => setQueue(queue, idx, true)}
              >
                <div style={{ fontWeight: 600 }}>
                  {idx + 1}. {track.title}{' '}
                  {currentTrack?.id === track.id && idx === queueIndex && (
                    <Badge tone="accent" style={{ marginLeft: 8 }}>Now Playing</Badge>
                  )}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {track.artistName} · {track.albumTitle}
                </div>
              </button>
              <span className="font-mono tabular-nums" style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>
                {formatDuration(track.durationMs)}
              </span>
              <Button variant="ghost" size="icon" aria-label={`Remove ${track.title}`} onClick={() => removeFromQueue(idx)}>
                <Trash2 size={14} />
              </Button>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};

export const LyricsPage: React.FC = () => {
  const { currentTrack, positionMs, seek } = usePlayerStore();
  const pushToast = useUiStore((s) => s.pushToast);

  const [record, setRecord] = useState<LyricsRecordIpc | null>(null);
  const [syncedLines, setSyncedLines] = useState<LyricLineIpc[]>([]);
  const [fetching, setFetching] = useState(false);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setRecord(null);
    setSyncedLines([]);
    if (!currentTrack || !tauriClient.isDesktop()) return;

    void tauriClient.lyricsGet(currentTrack.id).then(async (res) => {
      if (res.ok && res.data) {
        setRecord(res.data);
        if (res.data.syncedLrc) {
          const parsed = await tauriClient.lyricsParseLrc(res.data.syncedLrc);
          if (parsed.ok) setSyncedLines(parsed.data);
        }
      }
    });
  }, [currentTrack]);

  const activeLineIdx = useMemo(() => {
    if (syncedLines.length === 0) return -1;
    let active = 0;
    for (let i = 0; i < syncedLines.length; i++) {
      if ((syncedLines[i]?.timeMs ?? 0) <= positionMs) active = i;
      else break;
    }
    return active;
  }, [syncedLines, positionMs]);

  useEffect(() => {
    activeLineRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [activeLineIdx]);

  const handleFetchLrclib = async () => {
    if (!currentTrack) return;
    setFetching(true);
    const res = await tauriClient.lyricsFetchOnline({
      trackId: currentTrack.id,
      title: currentTrack.title,
      artist: currentTrack.artistName,
      album: currentTrack.albumTitle,
      durationSecs: Math.round(currentTrack.durationMs / 1000),
    });
    setFetching(false);
    if (res.ok && res.data) {
      setRecord(res.data);
      if (res.data.syncedLrc) {
        const parsed = await tauriClient.lyricsParseLrc(res.data.syncedLrc);
        if (parsed.ok) setSyncedLines(parsed.data);
      }
      pushToast({ tone: 'success', title: 'Lyrics loaded from LRCLIB' });
    } else if (res.ok) {
      pushToast({ tone: 'info', title: 'No authorized lyrics found on LRCLIB for this track' });
    } else {
      pushToast({ tone: 'warning', title: 'Lyrics lookup unavailable', description: res.error.message });
    }
  };

  return (
    <div className="sn-page-container">
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800 }}>Lyrics</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: 13.5 }}>
            Embedded tags, sidecar `.lrc` synced lines with click-to-seek, and opt-in LRCLIB lookup.
          </p>
        </div>
        {currentTrack && (
          <Button variant="secondary" size="sm" leftIcon={<Search size={14} />} loading={fetching} onClick={() => void handleFetchLrclib()}>
            Lookup via LRCLIB
          </Button>
        )}
      </div>

      {!currentTrack ? (
        <EmptyState
          icon={<MicVocal size={22} />}
          title="No Track Active"
          description="Start playing a track to view embedded, sidecar .lrc, or LRCLIB synchronized lyrics."
        />
      ) : record?.isInstrumental ? (
        <EmptyState
          icon={<MicVocal size={22} />}
          title="Instrumental Track"
          description={`"${currentTrack.title}" is marked as an instrumental recording.`}
        />
      ) : syncedLines.length > 0 ? (
        <Card elevated style={{ maxHeight: 540, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <Badge tone="accent" style={{ alignSelf: 'flex-start' }}>Synchronized · {record?.source}</Badge>
          {syncedLines.map((line, idx) => {
            const isActive = idx === activeLineIdx;
            return (
              <button
                key={`${line.timeMs}-${idx}`}
                ref={isActive ? activeLineRef : undefined}
                type="button"
                onClick={() => seek(line.timeMs)}
                style={{
                  background: 'none',
                  border: 'none',
                  textAlign: 'left',
                  cursor: 'pointer',
                  padding: '6px 8px',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: isActive ? 22 : 17,
                  fontWeight: isActive ? 800 : 500,
                  color: isActive ? 'var(--accent-primary)' : 'var(--text-secondary)',
                  transition: 'all 180ms ease',
                }}
              >
                {line.text || '♪'}
              </button>
            );
          })}
        </Card>
      ) : record?.plainLyrics ? (
        <Card elevated>
          <Badge tone="neutral" style={{ marginBottom: 12 }}>Plain Lyrics · {record.source}</Badge>
          <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'var(--font-sans)', fontSize: 15, lineHeight: 1.8 }}>
            {record.plainLyrics}
          </pre>
        </Card>
      ) : (
        <EmptyState
          icon={<MicVocal size={22} />}
          title={`No Local Lyrics for "${currentTrack.title}"`}
          description="Place a matching .lrc file alongside your audio file or click 'Lookup via LRCLIB' to fetch authorized synchronized lyrics."
          action={
            <Button variant="primary" size="sm" loading={fetching} onClick={() => void handleFetchLrclib()}>
              Lookup via LRCLIB
            </Button>
          }
        />
      )}
    </div>
  );
};

export const EqualizerPage: React.FC = () => {
  const {
    eqEnabled,
    eqPresetName,
    eqBandsDb,
    eqPreampDb,
    bassBoostDb,
    trebleBoostDb,
    crossfadeMs,
    gaplessEnabled,
    normalizationEnabled,
    monoAudio,
    balance,
    setEqState,
    setCrossfadeMs,
    setGaplessEnabled,
    setNormalizationEnabled,
    setMonoAudio,
    setBalance,
  } = usePlayerStore();
  const { eqPresets, hydrateAll } = useLibraryStore();
  const pushToast = useUiStore((s) => s.pushToast);

  const [customName, setCustomName] = useState('');

  const applyPreset = (name: string, bands?: number[]) => {
    const nextBands = bands ?? EQ_PRESETS[name] ?? [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    setEqState({ eqEnabled: true, eqPresetName: name, eqBandsDb: [...nextBands] });
  };

  const updateBand = (index: number, db: number) => {
    const next = eqBandsDb.map((v, i) => (i === index ? db : v));
    setEqState({ eqEnabled: true, eqPresetName: 'Custom', eqBandsDb: next });
  };

  const handleSaveCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customName.trim()) return;
    const res = await tauriClient.eqSaveCustomPreset({
      name: customName.trim(),
      bandsDb: eqBandsDb,
      preampDb: eqPreampDb,
      bassBoostDb,
      trebleBoostDb,
    });
    if (res.ok) {
      setCustomName('');
      await hydrateAll();
      pushToast({ tone: 'success', title: `Saved custom EQ preset "${res.data.name}"` });
    } else {
      pushToast({ tone: 'warning', title: 'Preset saved for session', description: res.error.message });
    }
  };

  return (
    <div className="sn-page-container">
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800 }}>10-Band Equalizer &amp; Live DSP</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: 13.5 }}>
            Real-time stereo biquad filter bank applied directly inside the native Rust audio output pipeline.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Badge tone={eqEnabled ? 'accent' : 'neutral'}>{eqEnabled ? eqPresetName : 'Bypassed'}</Badge>
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<RotateCcw size={14} />}
            onClick={() =>
              setEqState({
                eqPresetName: 'Flat',
                eqBandsDb: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
                eqPreampDb: 0,
                bassBoostDb: 0,
                trebleBoostDb: 0,
              })
            }
          >
            Reset Flat
          </Button>
        </div>
      </div>

      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sliders size={17} style={{ color: 'var(--accent-primary)' }} />
            <h2 style={{ fontSize: 16, fontWeight: 700 }}>Presets (14 Built-in + Custom)</h2>
          </div>
          <Switch label="EQ Active" checked={eqEnabled} onChange={(v) => setEqState({ eqEnabled: v })} />
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 20 }}>
          {Object.keys(EQ_PRESETS).map((name) => (
            <Button key={name} variant={eqPresetName === name ? 'primary' : 'secondary'} size="sm" onClick={() => applyPreset(name)}>
              {name}
            </Button>
          ))}
          {eqPresets
            .filter((p) => !p.isBuiltin && !EQ_PRESETS[p.name])
            .map((p) => (
              <Button key={p.id} variant={eqPresetName === p.name ? 'primary' : 'secondary'} size="sm" onClick={() => applyPreset(p.name, p.bandsDb)}>
                {p.name}
              </Button>
            ))}
        </div>

        <div className="sn-grid-2">
          {EQ_BAND_LABELS.map((label, idx) => (
            <Slider
              key={label}
              label={label}
              min={-12}
              max={12}
              step={0.5}
              value={eqBandsDb[idx] ?? 0}
              formatValue={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`}
              onChange={(v) => updateBand(idx, v)}
            />
          ))}
        </div>

        <div className="sn-grid-3" style={{ marginTop: 18 }}>
          <Slider
            label="Preamp Gain"
            min={-12}
            max={12}
            step={0.5}
            value={eqPreampDb}
            formatValue={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`}
            onChange={(v) => setEqState({ eqPreampDb: v })}
          />
          <Slider
            label="Bass Boost Shelf"
            min={-12}
            max={12}
            step={0.5}
            value={bassBoostDb}
            formatValue={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`}
            onChange={(v) => setEqState({ bassBoostDb: v, eqEnabled: true })}
          />
          <Slider
            label="Treble Shelf"
            min={-12}
            max={12}
            step={0.5}
            value={trebleBoostDb}
            formatValue={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`}
            onChange={(v) => setEqState({ trebleBoostDb: v, eqEnabled: true })}
          />
        </div>

        <form onSubmit={(e) => void handleSaveCustom(e)} style={{ display: 'flex', gap: 10, marginTop: 18, alignItems: 'flex-end' }}>
          <div style={{ flex: 1 }}>
            <Input
              label="Save Custom EQ Profile"
              placeholder="e.g. Studio Headphones Reference"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
            />
          </div>
          <Button type="submit" variant="primary" size="md" leftIcon={<Save size={14} />}>
            Save Profile
          </Button>
        </form>
      </Card>

      <Card>
        <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 14 }}>Output, Normalization &amp; Transitions</h2>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Slider
            label="Crossfade Duration"
            min={0}
            max={12}
            step={1}
            value={Math.round(crossfadeMs / 1000)}
            formatValue={(v) => (v === 0 ? 'Off' : `${v}s`)}
            onChange={(v) => setCrossfadeMs(v * 1000)}
          />
          <Slider
            label="Stereo Balance"
            min={-1}
            max={1}
            step={0.05}
            value={balance}
            formatValue={(v) => (v === 0 ? 'Center' : v < 0 ? `L ${Math.round(Math.abs(v) * 100)}%` : `R ${Math.round(v * 100)}%`)}
            onChange={setBalance}
          />
          <Switch label="Gapless Playback" checked={gaplessEnabled} onChange={setGaplessEnabled} />
          <Switch label="ReplayGain / Volume Normalization" checked={normalizationEnabled} onChange={setNormalizationEnabled} />
          <Switch label="Mono Audio Downmix" checked={monoAudio} onChange={setMonoAudio} />
        </div>
      </Card>
    </div>
  );
};
