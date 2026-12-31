import { useShallow } from 'zustand/react/shallow';
import React, { useState } from 'react';
import {
  GripVertical,
  ListOrdered,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import { LyricsView } from '@/components/media/LyricsView';
import { Artwork } from '@/components/media/MediaPrimitives';
import { Button, EmptyState, Input, Slider, Switch } from '@/components/ui';
import { tauriClient } from '@/services/tauriClient';
import { useLibraryStore } from '@/stores/libraryStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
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
  const { queue, queueIndex, currentTrack, setQueue, removeFromQueue, reorderQueue, clearQueue } = usePlayerStore(
    useShallow((s) => ({ queue: s.queue, queueIndex: s.queueIndex, currentTrack: s.currentTrack, setQueue: s.setQueue, removeFromQueue: s.removeFromQueue, reorderQueue: s.reorderQueue, clearQueue: s.clearQueue }))
  );
  const { createPlaylist, addTrackToPlaylist } = useLibraryStore();
  const pushToast = useUiStore((s) => s.pushToast);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  const handleSaveAsPlaylist = async () => {
    if (queue.length === 0) return;
    const pl = await createPlaylist({
      name: `Queue Session (${new Date().toLocaleDateString()})`,
      description: `Saved from playback queue (${queue.length} tracks)`,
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
        <h1 style={{ fontSize: 28, fontWeight: 700 }}>Queue</h1>
        {queue.length > 0 && (
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="secondary" size="sm" leftIcon={<Save size={14} />} onClick={() => void handleSaveAsPlaylist()}>
              Save as Playlist
            </Button>
            <Button variant="ghost" size="sm" onClick={clearQueue}>
              Clear queue
            </Button>
          </div>
        )}
      </div>

      {queue.length === 0 ? (
        <EmptyState
          icon={<ListOrdered size={30} />}
          title="No tracks in queue"
          description="Play any album, playlist, or song to start your queue."
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {currentTrack && queueIndex >= 0 && (
            <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <h2 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-secondary)' }}>Now playing</h2>
              <div className="sn-track-row">
                <span className="sn-track-row__num sn-track-row__num--active" style={{ textAlign: 'center' }}>
                  1
                </span>
                <div className="sn-track-row__title-cell">
                  <Artwork src={currentTrack.artworkPath} alt={currentTrack.title} size={40} sharp />
                  <div className="sn-track-row__titles">
                    <span className="sn-track-row__name sn-track-row__name--active">{currentTrack.title}</span>
                    <span className="sn-track-row__artist">{currentTrack.artistName}</span>
                  </div>
                </div>
                <span className="sn-track-row__album">{currentTrack.albumTitle}</span>
                <div className="sn-track-row__actions">
                  <span className="sn-track-row__duration">{formatDuration(currentTrack.durationMs)}</span>
                </div>
              </div>
            </section>
          )}

          <section style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <h2 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 4 }}>
              Next in queue
            </h2>
            {queue.map((track, idx) => {
              const isCurrent = idx === queueIndex;
              return (
                <div
                  key={`${track.id}-${idx}`}
                  draggable
                  className="sn-track-row"
                  onDragStart={() => setDragIdx(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragIdx !== null && dragIdx !== idx) {
                      reorderQueue(dragIdx, idx);
                    }
                    setDragIdx(null);
                  }}
                >
                  <div className="sn-track-row__index-cell">
                    <GripVertical size={15} style={{ color: 'var(--text-tertiary)', cursor: 'grab' }} />
                  </div>
                  <button
                    type="button"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      minWidth: 0,
                      border: 'none',
                      background: 'transparent',
                      textAlign: 'left',
                      padding: 0,
                    }}
                    onClick={() => setQueue(queue, idx, true)}
                  >
                    <Artwork src={track.artworkPath} alt={track.title} size={40} sharp />
                    <div className="sn-track-row__titles">
                      <span className={`sn-track-row__name ${isCurrent ? 'sn-track-row__name--active' : ''}`.trim()}>
                        {track.title}
                      </span>
                      <span className="sn-track-row__artist">{track.artistName}</span>
                    </div>
                  </button>
                  <span className="sn-track-row__album">{track.albumTitle}</span>
                  <div className="sn-track-row__actions">
                    <span className="sn-track-row__duration">{formatDuration(track.durationMs)}</span>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${track.title}`}
                      className="sn-track-row__hover-action"
                      style={{ width: 28, height: 28 }}
                      onClick={() => removeFromQueue(idx)}
                    >
                      <Trash2 size={14} />
                    </Button>
                  </div>
                </div>
              );
            })}
          </section>
        </div>
      )}
    </div>
  );
};

export const LyricsPage: React.FC = () => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);

  return (
    <div className="sn-page-container">
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 30, fontWeight: 700 }}>Lyrics</h1>
          {currentTrack && (
            <p style={{ color: 'var(--text-secondary)', fontSize: 14.5, marginTop: 2 }}>
              {currentTrack.title} · {currentTrack.artistName}
            </p>
          )}
        </div>
      </div>

      <LyricsView />
    </div>
  );
};

export const EqualizerPage: React.FC = () => {
  const { eqEnabled, eqPresetName, eqBandsDb, eqPreampDb, bassBoostDb, trebleBoostDb, crossfadeMs, gaplessEnabled, normalizationEnabled, monoAudio, balance, setEqState, setCrossfadeMs, setGaplessEnabled, setNormalizationEnabled, setMonoAudio, setBalance } = usePlayerStore(
    useShallow((s) => ({ eqEnabled: s.eqEnabled, eqPresetName: s.eqPresetName, eqBandsDb: s.eqBandsDb, eqPreampDb: s.eqPreampDb, bassBoostDb: s.bassBoostDb, trebleBoostDb: s.trebleBoostDb, crossfadeMs: s.crossfadeMs, gaplessEnabled: s.gaplessEnabled, normalizationEnabled: s.normalizationEnabled, monoAudio: s.monoAudio, balance: s.balance, setEqState: s.setEqState, setCrossfadeMs: s.setCrossfadeMs, setGaplessEnabled: s.setGaplessEnabled, setNormalizationEnabled: s.setNormalizationEnabled, setMonoAudio: s.setMonoAudio, setBalance: s.setBalance }))
  );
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
      pushToast({ tone: 'success', title: `Saved EQ preset "${res.data.name}"` });
    } else {
      pushToast({ tone: 'warning', title: 'Preset saved for session', description: res.error.message });
    }
  };

  return (
    <div className="sn-page-container">
      <div className="sn-settings-col">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <h1 style={{ fontSize: 28, fontWeight: 700 }}>Equalizer</h1>
          <Button
            variant="ghost"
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
            Reset flat
          </Button>
        </div>

        <section className="sn-settings-section">
          <Switch
            label="Equalizer"
            description="Apply 10-band stereo biquad filtering directly in the audio pipeline."
            checked={eqEnabled}
            onChange={(v) => setEqState({ eqEnabled: v })}
          />

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {Object.keys(EQ_PRESETS).map((name) => (
              <button
                key={name}
                type="button"
                className={`sn-chip ${eqPresetName === name ? 'sn-chip--active' : ''}`.trim()}
                onClick={() => applyPreset(name)}
              >
                {name}
              </button>
            ))}
            {eqPresets
              .filter((p) => !p.isBuiltin && !EQ_PRESETS[p.name])
              .map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`sn-chip ${eqPresetName === p.name ? 'sn-chip--active' : ''}`.trim()}
                  onClick={() => applyPreset(p.name, p.bandsDb)}
                >
                  {p.name}
                </button>
              ))}
          </div>

          <div className="sn-grid-2" style={{ marginTop: 8 }}>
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

          <div className="sn-grid-3" style={{ marginTop: 8 }}>
            <Slider
              label="Preamp"
              min={-12}
              max={12}
              step={0.5}
              value={eqPreampDb}
              formatValue={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`}
              onChange={(v) => setEqState({ eqPreampDb: v })}
            />
            <Slider
              label="Bass Boost"
              min={-12}
              max={12}
              step={0.5}
              value={bassBoostDb}
              formatValue={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`}
              onChange={(v) => setEqState({ bassBoostDb: v, eqEnabled: true })}
            />
            <Slider
              label="Treble"
              min={-12}
              max={12}
              step={0.5}
              value={trebleBoostDb}
              formatValue={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`}
              onChange={(v) => setEqState({ trebleBoostDb: v, eqEnabled: true })}
            />
          </div>

          <form onSubmit={(e) => void handleSaveCustom(e)} style={{ display: 'flex', gap: 10, alignItems: 'flex-end', marginTop: 8 }}>
            <div style={{ flex: 1 }}>
              <Input
                label="Save custom preset"
                placeholder="e.g. Studio Headphones"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
              />
            </div>
            <Button type="submit" variant="secondary" size="md" leftIcon={<Save size={14} />}>
              Save
            </Button>
          </form>
        </section>

        <section className="sn-settings-section">
          <h2 className="sn-settings-section__title">Playback &amp; Output DSP</h2>
          <Slider
            label="Crossfade"
            min={0}
            max={12}
            step={1}
            value={Math.round(crossfadeMs / 1000)}
            formatValue={(v) => (v === 0 ? 'Off' : `${v}s`)}
            onChange={(v) => setCrossfadeMs(v * 1000)}
          />
          <Slider
            label="Balance"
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
        </section>
      </div>
    </div>
  );
};
