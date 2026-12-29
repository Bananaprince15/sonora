import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { FileUp, Languages, MicVocal, PenLine, RefreshCw } from 'lucide-react';
import { Button, Skeleton } from '@/components/ui';
import { useLyricsStore } from '@/stores/lyricsStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import { formatDuration } from '@/utils/format';
import { containsNonLatinScript, transliterateLyricLine } from '@/utils/lyricsTransliterate';

interface LyricsViewProps {
  compact?: boolean;
  onSeekLine?: () => void;
}

/**
 * Shared auto-loading synced & plain lyrics experience:
 * - Automatically loads LRCLIB (cleaned title/artist + full duration + search fallback) on track start.
 * - Cached locally in Android Room DB / SQLite / localStorage for offline playback.
 * - Highlights active synced line and auto-scrolls smoothly; tap any line to seek immediately.
 * - Includes Translate / Romanise toggle showing transliterated lines below foreign-language lyrics.
 * - When unavailable, displays "No lyrics found" and lets the user paste text/LRC or import a `.lrc` file.
 */
export const LyricsView: React.FC<LyricsViewProps> = ({ compact = false, onSeekLine }) => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const positionMs = usePlayerStore((s) => s.positionMs);
  const seek = usePlayerStore((s) => s.seek);
  const animationsEnabled = useUiStore((s) => s.animationsEnabled);
  const romaniseLyrics = useUiStore((s) => s.romaniseLyrics);
  const updateUiPrefs = useUiStore((s) => s.updateUiPrefs);
  const pushToast = useUiStore((s) => s.pushToast);

  const { trackId, status, record, syncedLines, loadForTrack, saveCustomLyrics } = useLyricsStore();

  const [editorOpen, setEditorOpen] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [saving, setSaving] = useState(false);
  const [showTranslation, setShowTranslation] = useState<boolean>(romaniseLyrics);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const userScrolledAtRef = useRef<number>(0);

  useEffect(() => {
    setShowTranslation(romaniseLyrics);
  }, [romaniseLyrics]);

  // Ensure lyrics are loaded whenever this view mounts or track changes
  useEffect(() => {
    setEditorOpen(false);
    setDraftText('');
    if (currentTrack && trackId !== currentTrack.id) {
      void loadForTrack(currentTrack);
    }
  }, [currentTrack, trackId, loadForTrack]);

  const activeLineIdx = useMemo(() => {
    if (syncedLines.length === 0) return -1;
    let active = 0;
    for (let i = 0; i < syncedLines.length; i++) {
      if ((syncedLines[i]?.timeMs ?? 0) <= positionMs) active = i;
      else break;
    }
    return active;
  }, [syncedLines, positionMs]);

  const hasForeignLyrics = useMemo(() => {
    if (syncedLines.some((l) => containsNonLatinScript(l.text))) return true;
    return record?.plainLyrics ? containsNonLatinScript(record.plainLyrics) : false;
  }, [syncedLines, record]);

  useEffect(() => {
    if (activeLineIdx < 0) return;
    // Pause auto-scroll briefly if user manually scrolled within last 3.5s
    if (Date.now() - userScrolledAtRef.current < 3500) return;
    const el = activeLineRef.current;
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({
        behavior: animationsEnabled ? 'smooth' : 'auto',
        block: 'center',
      });
    }
  }, [activeLineIdx, animationsEnabled]);

  const handleSaveDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentTrack || !draftText.trim()) return;
    setSaving(true);
    const ok = await saveCustomLyrics(currentTrack.id, draftText, 'pasted');
    setSaving(false);
    if (ok) {
      setEditorOpen(false);
      setDraftText('');
      pushToast({ tone: 'success', title: 'Lyrics saved for this song' });
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !currentTrack) return;
    try {
      const content = await file.text();
      if (!content.trim()) {
        pushToast({ tone: 'warning', title: 'Selected file is empty' });
        return;
      }
      const ok = await saveCustomLyrics(currentTrack.id, content, 'lrc_import');
      if (ok) {
        setEditorOpen(false);
        pushToast({ tone: 'success', title: `Imported ${file.name}` });
      }
    } catch {
      pushToast({ tone: 'error', title: 'Could not read .lrc file' });
    }
  };

  if (!currentTrack) {
    return (
      <div className="sn-empty-state" style={{ padding: compact ? '28px 14px' : '48px 24px' }}>
        <div className="sn-empty-state__icon">
          <MicVocal size={28} />
        </div>
        <h3 style={{ fontSize: 18, fontWeight: 700 }}>No track playing</h3>
        <p style={{ color: 'var(--text-secondary)', fontSize: 14, maxWidth: 360 }}>
          Start playing any song and SONORA will automatically load synchronized lyrics.
        </p>
      </div>
    );
  }

  return (
    <div
      className={`sn-lyrics-view ${compact ? 'sn-lyrics-view--compact' : ''}`.trim()}
      onWheel={() => {
        userScrolledAtRef.current = Date.now();
      }}
      onTouchMove={() => {
        userScrolledAtRef.current = Date.now();
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".lrc,.txt,text/plain"
        aria-label="Import LRC lyrics file"
        style={{ display: 'none' }}
        onChange={(e) => void handleFileChange(e)}
      />

      {/* Action Bar */}
      <div className="sn-lyrics-view__toolbar">
        <span style={{ fontSize: 12.5, color: 'var(--text-secondary)', fontWeight: 600 }}>
          {status === 'loading'
            ? 'Searching LRCLIB…'
            : record?.isSynced
              ? `Synced · ${record.source.toUpperCase()} · Tap any line to seek`
              : record
                ? `Plain lyrics · ${record.source.toUpperCase()}`
                : 'Lyrics'}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <Button
            variant={showTranslation ? 'primary' : 'ghost'}
            size="sm"
            aria-pressed={showTranslation}
            aria-label="Toggle transliteration and translation"
            leftIcon={<Languages size={14} />}
            onClick={() => {
              const next = !showTranslation;
              setShowTranslation(next);
              updateUiPrefs({ romaniseLyrics: next });
              if (next && !hasForeignLyrics) {
                pushToast({
                  tone: 'info',
                  title: 'Latin script detected',
                  description: 'Transliterated lines appear automatically beneath foreign-language lyrics.',
                });
              }
            }}
          >
            {showTranslation ? 'Translit On' : 'Translate'}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<RefreshCw size={14} />}
            loading={status === 'loading'}
            onClick={() => void loadForTrack(currentTrack, true)}
          >
            Refresh
          </Button>
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<PenLine size={14} />}
            onClick={() => {
              setDraftText(record?.syncedLrc ?? record?.plainLyrics ?? '');
              setEditorOpen((v) => !v);
            }}
          >
            {editorOpen ? 'Close editor' : 'Paste lyrics'}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<FileUp size={14} />}
            onClick={() => fileInputRef.current?.click()}
          >
            Import .lrc
          </Button>
        </div>
      </div>

      {/* Paste / Edit Lyrics Form */}
      {editorOpen && (
        <form onSubmit={(e) => void handleSaveDraft(e)} className="sn-lyrics-editor">
          <label
            htmlFor="sonora-lyrics-paste-input"
            style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}
          >
            Paste plain lyrics or synced LRC timestamps (e.g. [00:15.20] First line)
          </label>
          <textarea
            id="sonora-lyrics-paste-input"
            rows={compact ? 6 : 9}
            className="sn-lyrics-editor__textarea"
            placeholder="[00:12.50] Paste synced .lrc or plain lyrics here…"
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditorOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" loading={saving}>
              Save lyrics
            </Button>
          </div>
        </form>
      )}

      {/* Loading Skeleton */}
      {status === 'loading' && !record && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: '18px 4px' }}>
          <Skeleton height={26} width="76%" />
          <Skeleton height={26} width="62%" />
          <Skeleton height={26} width="84%" />
          <Skeleton height={26} width="54%" />
          <Skeleton height={26} width="72%" />
        </div>
      )}

      {/* Instrumental */}
      {record?.isInstrumental && syncedLines.length === 0 && !record.plainLyrics && (
        <div className="sn-empty-state" style={{ padding: '32px 16px' }}>
          <div className="sn-empty-state__icon">
            <MicVocal size={26} />
          </div>
          <h3 style={{ fontSize: 18, fontWeight: 700 }}>Instrumental track</h3>
          <p style={{ color: 'var(--text-secondary)', fontSize: 14 }}>
            This recording is marked as instrumental.
          </p>
        </div>
      )}

      {/* Synced Lyrics (Tap any line to seek) */}
      {syncedLines.length > 0 && (
        <div className="sn-lyrics-lines" role="list" aria-label="Synchronized lyrics">
          {syncedLines.map((line, idx) => {
            const isActive = idx === activeLineIdx;
            const isPast = idx < activeLineIdx;
            const romanLine = showTranslation ? transliterateLyricLine(line.text) : null;
            return (
              <motion.button
                key={`${line.timeMs}-${idx}`}
                ref={isActive ? activeLineRef : null}
                type="button"
                role="listitem"
                aria-current={isActive ? 'true' : undefined}
                whileTap={animationsEnabled ? { scale: 0.985 } : undefined}
                className={[
                  'sn-lyric-line',
                  isActive ? 'sn-lyric-line--active' : '',
                  isPast ? 'sn-lyric-line--past' : '',
                  compact ? 'sn-lyric-line--compact' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => {
                  userScrolledAtRef.current = 0;
                  seek(line.timeMs);
                  onSeekLine?.();
                }}
              >
                <span style={{ display: 'flex', flexDirection: 'column', gap: 3, alignItems: 'flex-start', textAlign: 'left', flex: 1 }}>
                  <span className="sn-lyric-line__text">{line.text || '♪'}</span>
                  {romanLine && (
                    <span
                      style={{
                        fontSize: compact ? 13 : 14.5,
                        fontWeight: 500,
                        color: isActive ? 'rgba(255,255,255,0.84)' : 'var(--text-secondary)',
                        letterSpacing: '0.01em',
                      }}
                    >
                      {romanLine}
                    </span>
                  )}
                </span>
                <span className="sn-lyric-line__time tabular-nums">{formatDuration(line.timeMs)}</span>
              </motion.button>
            );
          })}
        </div>
      )}

      {/* Plain Lyrics Fallback */}
      {syncedLines.length === 0 && record?.plainLyrics && (
        <div className={`sn-lyrics-plain ${compact ? 'sn-lyrics-plain--compact' : ''}`.trim()}>
          {showTranslation
            ? record.plainLyrics.split(/\r?\n/).map((plainLine, i) => {
                const tr = transliterateLyricLine(plainLine);
                return (
                  <div key={i} style={{ marginBottom: tr ? 10 : 4 }}>
                    <div>{plainLine || '\u00A0'}</div>
                    {tr && (
                      <div style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 1 }}>
                        {tr}
                      </div>
                    )}
                  </div>
                );
              })
            : record.plainLyrics}
        </div>
      )}

      {/* Honest "No lyrics found" State with Paste & Import .lrc */}
      {status === 'not_found' && !record && !editorOpen && (
        <div className="sn-empty-state" style={{ padding: compact ? '26px 12px' : '44px 20px' }}>
          <div className="sn-empty-state__icon">
            <MicVocal size={28} />
          </div>
          <h3 style={{ fontSize: 19, fontWeight: 700 }}>No lyrics found</h3>
          <p style={{ color: 'var(--text-secondary)', fontSize: 14, maxWidth: 380 }}>
            We searched LRCLIB for &ldquo;{currentTrack.title}&rdquo; by {currentTrack.artistName}, but no lyrics matched. You can paste lyrics or import an .lrc file below.
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', marginTop: 8 }}>
            <Button
              variant="primary"
              size="md"
              leftIcon={<PenLine size={16} />}
              onClick={() => setEditorOpen(true)}
            >
              Paste lyrics text
            </Button>
            <Button
              variant="secondary"
              size="md"
              leftIcon={<FileUp size={16} />}
              onClick={() => fileInputRef.current?.click()}
            >
              Import .lrc file
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};
