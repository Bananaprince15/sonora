import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { FileUp, Languages, MicVocal, PenLine, RefreshCw } from 'lucide-react';
import { Button, Skeleton } from '@/components/ui';
import { androidBridge } from '@/services/androidBridge';
import { useLyricsStore } from '@/stores/lyricsStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import { formatDuration } from '@/utils/format';
import { containsNonLatinScript, transliterateLyricLine } from '@/utils/lyricsTransliterate';
import { SONORA_SPRING, useMotionSafe } from '@/utils/motion';

interface LyricsViewProps {
  compact?: boolean;
  cinematic?: boolean;
  hideToolbar?: boolean;
  externalTranslation?: boolean;
  onSeekLine?: () => void;
}

const INTRO_INTERLUDE_MIN_MS = 5000;
const MID_INTERLUDE_MIN_GAP_MS = 5500;

const InterludeDots: React.FC<{ label?: string }> = ({ label = 'Instrumental interlude' }) => (
  <div
    className="sn-lyric-interlude"
    data-interlude-dots="true"
    role="status"
    aria-label={label}
  >
    <span className="sn-lyric-interlude__dot" />
    <span className="sn-lyric-interlude__dot" />
    <span className="sn-lyric-interlude__dot" />
  </div>
);

/**
 * Shared auto-loading synced & plain lyrics experience:
 * - Automatically loads LRCLIB (cleaned title/artist + full duration + search fallback) on track start.
 * - Cached locally in Android Room DB / SQLite / localStorage for offline playback.
 * - Cinematic mode adds Apple Music-style depth-of-field blur/dim, elastic upper-third scroll,
 *   manual-scroll focus clearing, tap-to-seek haptics, and subtle `• • •` interlude dots.
 * - When unavailable, displays "No lyrics found" and lets the user paste text/LRC or import a `.lrc` file.
 */
export const LyricsView: React.FC<LyricsViewProps> = ({
  compact = false,
  cinematic = false,
  hideToolbar = false,
  externalTranslation,
  onSeekLine,
}) => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const positionMs = usePlayerStore((s) => s.positionMs);
  const seek = usePlayerStore((s) => s.seek);
  const animationsEnabled = useUiStore((s) => s.animationsEnabled);
  const romaniseLyrics = useUiStore((s) => s.romaniseLyrics);
  const updateUiPrefs = useUiStore((s) => s.updateUiPrefs);
  const pushToast = useUiStore((s) => s.pushToast);
  const motionSafe = useMotionSafe();

  const { trackId, status, record, syncedLines, loadForTrack, saveCustomLyrics } = useLyricsStore();

  const [editorOpen, setEditorOpen] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [saving, setSaving] = useState(false);
  const [internalTranslation, setInternalTranslation] = useState<boolean>(romaniseLyrics);
  const [isUserScrolling, setIsUserScrolling] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const userScrolledAtRef = useRef<number>(0);
  const userScrollTimerRef = useRef<number | null>(null);

  const showTranslation = externalTranslation ?? internalTranslation;

  useEffect(() => {
    setInternalTranslation(romaniseLyrics);
  }, [romaniseLyrics]);

  useEffect(() => {
    return () => {
      if (userScrollTimerRef.current !== null) {
        window.clearTimeout(userScrollTimerRef.current);
      }
    };
  }, []);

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
    const firstMs = syncedLines[0]?.timeMs ?? 0;
    if (cinematic && firstMs >= INTRO_INTERLUDE_MIN_MS && positionMs < firstMs) {
      return -1;
    }
    let active = 0;
    for (let i = 0; i < syncedLines.length; i++) {
      if ((syncedLines[i]?.timeMs ?? 0) <= positionMs) active = i;
      else break;
    }
    return active;
  }, [syncedLines, positionMs, cinematic]);

  const showIntroDots = useMemo(() => {
    if (!cinematic || syncedLines.length === 0) return false;
    const firstMs = syncedLines[0]?.timeMs ?? 0;
    return firstMs >= INTRO_INTERLUDE_MIN_MS && positionMs < firstMs;
  }, [cinematic, syncedLines, positionMs]);

  const hasForeignLyrics = useMemo(() => {
    if (syncedLines.some((l) => containsNonLatinScript(l.text))) return true;
    return record?.plainLyrics ? containsNonLatinScript(record.plainLyrics) : false;
  }, [syncedLines, record]);

  const markUserScrolling = () => {
    userScrolledAtRef.current = Date.now();
    if (!isUserScrolling) setIsUserScrolling(true);
    if (userScrollTimerRef.current !== null) {
      window.clearTimeout(userScrollTimerRef.current);
    }
    userScrollTimerRef.current = window.setTimeout(() => {
      setIsUserScrolling(false);
      userScrollTimerRef.current = null;
    }, 3500);
  };

  useEffect(() => {
    if (activeLineIdx < 0) return;
    if (Date.now() - userScrolledAtRef.current < 3500) return;
    const el = activeLineRef.current;
    if (!el) return;

    if (cinematic) {
      const container = scrollContainerRef.current;
      if (container && typeof container.scrollTo === 'function' && container.clientHeight > 0) {
        const targetTop = Math.max(0, el.offsetTop - container.clientHeight * 0.3);
        container.scrollTo({
          top: targetTop,
          behavior: motionSafe ? 'smooth' : 'auto',
        });
        return;
      }
    }

    if (typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({
        behavior: animationsEnabled && motionSafe ? 'smooth' : 'auto',
        block: cinematic ? 'start' : 'center',
      });
    }
  }, [activeLineIdx, animationsEnabled, cinematic, motionSafe]);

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
      ref={scrollContainerRef}
      className={[
        'sn-lyrics-view',
        compact ? 'sn-lyrics-view--compact' : '',
        cinematic ? 'sn-lyrics-view--cinematic' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      data-user-scrolling={isUserScrolling ? 'true' : 'false'}
      onWheel={markUserScrolling}
      onTouchMove={markUserScrolling}
      onScroll={() => {
        if (cinematic && userScrolledAtRef.current > 0 && Date.now() - userScrolledAtRef.current < 3500) {
          markUserScrolling();
        }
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
      {!hideToolbar && (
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
                setInternalTranslation(next);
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
      )}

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
          {showIntroDots && <InterludeDots label="Instrumental intro" />}

          {syncedLines.map((line, idx) => {
            const isActive = idx === activeLineIdx;
            const isPast = activeLineIdx >= 0 && idx < activeLineIdx;
            const dist = activeLineIdx < 0 ? idx + 1 : Math.abs(idx - activeLineIdx);
            const romanLine = showTranslation ? transliterateLyricLine(line.text) : null;

            const nextLine = syncedLines[idx + 1];
            const showGapDots =
              cinematic &&
              nextLine !== undefined &&
              idx === activeLineIdx &&
              nextLine.timeMs - line.timeMs >= MID_INTERLUDE_MIN_GAP_MS &&
              positionMs >= line.timeMs + 1000 &&
              positionMs < nextLine.timeMs - 300;

            let cinematicStyle: React.CSSProperties | undefined;
            if (cinematic) {
              const baseOpacity = isActive ? 1 : dist === 1 ? 0.42 : dist === 2 ? 0.28 : 0.18;
              const blurPx = isActive || isUserScrolling || !motionSafe
                ? 0
                : dist === 1
                  ? 1
                  : dist === 2
                    ? 1.8
                    : 2.5;
              const scale = isActive || !motionSafe ? 1 : dist === 1 ? 0.985 : dist === 2 ? 0.975 : 0.968;
              cinematicStyle = {
                opacity: isUserScrolling && !isActive ? Math.max(0.62, baseOpacity) : baseOpacity,
                filter: `blur(${blurPx}px)`,
                transform: `scale(${scale})`,
                transformOrigin: 'left center',
                color: isActive ? '#FFFFFF' : 'rgba(255, 255, 255, 0.92)',
                textShadow: isActive ? '0 0 24px rgba(255, 255, 255, 0.28)' : 'none',
              };
            }

            return (
              <React.Fragment key={`${line.timeMs}-${idx}`}>
                <motion.button
                  ref={isActive ? activeLineRef : null}
                  type="button"
                  role="listitem"
                  aria-current={isActive ? 'true' : undefined}
                  data-distance={cinematic ? dist : undefined}
                  whileTap={motionSafe ? { scale: 0.97 } : undefined}
                  transition={SONORA_SPRING}
                  style={cinematicStyle}
                  className={[
                    'sn-lyric-line',
                    isActive ? 'sn-lyric-line--active' : '',
                    isPast ? 'sn-lyric-line--past' : '',
                    compact ? 'sn-lyric-line--compact' : '',
                    cinematic ? 'sn-lyric-line--cinematic' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  onClick={() => {
                    androidBridge.haptic();
                    userScrolledAtRef.current = 0;
                    setIsUserScrolling(false);
                    if (userScrollTimerRef.current !== null) {
                      window.clearTimeout(userScrollTimerRef.current);
                      userScrollTimerRef.current = null;
                    }
                    seek(line.timeMs);
                    onSeekLine?.();
                  }}
                >
                  <span style={{ display: 'flex', flexDirection: 'column', gap: 3, alignItems: 'flex-start', textAlign: 'left', flex: 1 }}>
                    <span className="sn-lyric-line__text">{line.text || '♪'}</span>
                    {romanLine && (
                      <span
                        style={{
                          fontSize: cinematic ? 15 : compact ? 13 : 14.5,
                          fontWeight: 500,
                          color: isActive ? 'rgba(255,255,255,0.84)' : 'rgba(255,255,255,0.62)',
                          letterSpacing: '0.01em',
                        }}
                      >
                        {romanLine}
                      </span>
                    )}
                  </span>
                  {!cinematic && (
                    <span className="sn-lyric-line__time tabular-nums">{formatDuration(line.timeMs)}</span>
                  )}
                </motion.button>
                {showGapDots && <InterludeDots />}
              </React.Fragment>
            );
          })}
        </div>
      )}

      {/* Plain Lyrics Fallback */}
      {syncedLines.length === 0 && record?.plainLyrics && (
        <div
          className={`sn-lyrics-plain ${compact ? 'sn-lyrics-plain--compact' : ''}`.trim()}
          style={cinematic ? { color: 'rgba(255,255,255,0.9)', fontSize: 21, lineHeight: 1.42, fontWeight: 600 } : undefined}
        >
          {showTranslation
            ? record.plainLyrics.split(/\r?\n/).map((plainLine, i) => {
                const tr = transliterateLyricLine(plainLine);
                return (
                  <div key={i} style={{ marginBottom: tr ? 10 : 4 }}>
                    <div>{plainLine || '\u00A0'}</div>
                    {tr && (
                      <div style={{ fontSize: 13.5, color: 'rgba(255,255,255,0.64)', marginTop: 1 }}>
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
