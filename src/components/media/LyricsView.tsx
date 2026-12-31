import { getLivePositionNow } from '@/hooks/usePlaybackPosition';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { FileUp, Languages, MicVocal, PenLine, RefreshCw } from 'lucide-react';
import {
  IlluminatedLyricLine,
  type IlluminatedLyricLineHandle,
} from '@/components/media/IlluminatedLyricLine';
import { Button, Skeleton } from '@/components/ui';
import { useLivePlaybackClock } from '@/hooks/useLivePlaybackClock';
import { androidBridge } from '@/services/androidBridge';
import { computeLineWordTimings } from '@/services/lyricsService';
import {
  isDuplicateLyricSubline,
  LYRICS_LANGUAGES,
  requestLyricsTranslation,
  type LyricsTranslationResult,
} from '@/services/lyricsTranslationService';
import { useLyricsStore } from '@/stores/lyricsStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import { formatDuration } from '@/utils/format';
import { transliterateLyricLine } from '@/utils/lyricsTransliterate';
import { SONORA_SPRING, useMotionSafe } from '@/utils/motion';

export function formatSyncOffsetSec(offsetMs: number): string {
  const sec = offsetMs / 1000;
  return `${sec >= 0 ? '+' : ''}${sec.toFixed(1)}s`;
}

export const LyricsSyncBar: React.FC<{
  syncOffsetMs: number;
  onAdjust: (deltaMs: number) => void;
  onReset: () => void;
}> = ({ syncOffsetMs, onAdjust, onReset }) => (
  <div
    className="sn-lyrics-sync-bar"
    data-lyrics-sync-bar="true"
    role="group"
    aria-label="Lyrics sync offset adjuster"
  >
    <button
      type="button"
      className="sn-lyrics-sync-btn sn-tabular"
      aria-label="Shift lyrics earlier by 0.2 seconds"
      onClick={() => {
        androidBridge.haptic();
        onAdjust(-200);
      }}
    >
      -0.2s
    </button>
    <button
      type="button"
      className="sn-lyrics-sync-btn sn-lyrics-sync-btn--reset sn-tabular"
      aria-label="Reset lyrics sync offset"
      title="Tap to reset sync offset"
      onClick={() => {
        androidBridge.haptic();
        onReset();
      }}
    >
      {formatSyncOffsetSec(syncOffsetMs)}
    </button>
    <button
      type="button"
      className="sn-lyrics-sync-btn sn-tabular"
      aria-label="Shift lyrics later by 0.2 seconds"
      onClick={() => {
        androidBridge.haptic();
        onAdjust(200);
      }}
    >
      +0.2s
    </button>
  </div>
);

interface LyricsViewProps {
  compact?: boolean;
  cinematic?: boolean;
  hideToolbar?: boolean;
  visible?: boolean;
  accentGlowRgba?: string;
  externalTranslation?: boolean;
  externalPronunciation?: boolean;
  externalTargetLang?: string;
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
 * - Automatically loads LRCLIB (cleaned title/artist/album + full duration + search fallback) on track start.
 * - Cached locally in Android Room DB / SQLite / localStorage for offline playback.
 * - Zero-lag 60fps local clock interpolation drives Apple Music-style word-by-word light-up glow.
 * - Supports line-by-line 8-language translation & pronunciation via Room-cached native GTX translator.
 * - Per-track frosted-glass `Sync` offset adjuster (-5.0s..+5.0s) persisted in Room `lyrics_offsets`.
 */
export const LyricsView: React.FC<LyricsViewProps> = ({
  compact = false,
  cinematic = false,
  hideToolbar = false,
  visible = true,
  accentGlowRgba = 'rgba(255, 255, 255, 0.34)',
  externalTranslation,
  externalPronunciation,
  externalTargetLang,
  onSeekLine,
}) => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const durationMs = usePlayerStore((s) => s.durationMs);
  const seek = usePlayerStore((s) => s.seek);
  const animationsEnabled = useUiStore((s) => s.animationsEnabled);
  const romaniseLyrics = useUiStore((s) => s.romaniseLyrics);
  const lyricsTranslateEnabled = useUiStore((s) => s.lyricsTranslateEnabled);
  const lyricsPronunciationEnabled = useUiStore((s) => s.lyricsPronunciationEnabled);
  const lyricsTargetLang = useUiStore((s) => s.lyricsTargetLang);
  const updateUiPrefs = useUiStore((s) => s.updateUiPrefs);
  const pushToast = useUiStore((s) => s.pushToast);
  const motionSafe = useMotionSafe();

  const {
    trackId,
    status,
    record,
    syncedLines,
    syncOffsetMs,
    loadForTrack,
    saveCustomLyrics,
    adjustSyncOffsetMs,
    resetSyncOffsetMs,
  } = useLyricsStore();

  const [editorOpen, setEditorOpen] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [saving, setSaving] = useState(false);
  const [langPickerOpen, setLangPickerOpen] = useState(false);
  const [syncBarOpen, setSyncBarOpen] = useState(false);
  const [isUserScrolling, setIsUserScrolling] = useState(false);
  const [translationState, setTranslationState] = useState<{
    status: 'idle' | 'loading' | 'loaded' | 'error';
    key: string | null;
    result: LyricsTranslationResult | null;
    error: string | null;
  }>({ status: 'idle', key: null, result: null, error: null });
  const [translationRetrySeq, setTranslationRetrySeq] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const activeWordLineRef = useRef<IlluminatedLyricLineHandle | null>(null);
  const userScrolledAtRef = useRef<number>(0);
  const userScrollTimerRef = useRef<number | null>(null);
  const lastLiveIdxRef = useRef<number>(-99);

  const showTranslation = externalTranslation ?? (lyricsTranslateEnabled || romaniseLyrics);
  const showPronunciation = externalPronunciation ?? lyricsPronunciationEnabled;
  const targetLang = externalTargetLang ?? (lyricsTargetLang || 'en');

  const computedLines = useMemo(
    () => computeLineWordTimings(syncedLines, durationMs || currentTrack?.durationMs || 0),
    [syncedLines, durationMs, currentTrack?.durationMs]
  );

  const sourceLines = useMemo(() => {
    if (syncedLines.length > 0) return syncedLines.map((l) => l.text);
    if (record?.plainLyrics) return record.plainLyrics.split(/\r?\n/);
    return [];
  }, [syncedLines, record]);

  const translationKey = currentTrack ? `${currentTrack.id}:${targetLang}:${sourceLines.length}` : null;

  useEffect(() => {
    if (!currentTrack || (!showTranslation && !showPronunciation) || sourceLines.length === 0) {
      return;
    }
    const key = `${currentTrack.id}:${targetLang}:${sourceLines.length}`;
    if (
      translationRetrySeq === 0 &&
      translationState.key === key &&
      (translationState.status === 'loaded' || translationState.status === 'loading')
    ) {
      return;
    }
    let active = true;
    setTranslationState({ status: 'loading', key, result: null, error: null });
    void requestLyricsTranslation(
      currentTrack.id,
      targetLang,
      sourceLines,
      translationRetrySeq > 0
    ).then((res) => {
      if (!active) return;
      if (res.ok) {
        setTranslationState({ status: 'loaded', key, result: res, error: null });
      } else {
        setTranslationState({
          status: 'error',
          key,
          result: null,
          error: res.error ?? 'Translation unavailable',
        });
      }
    });
    return () => {
      active = false;
    };
  }, [currentTrack?.id, showTranslation, showPronunciation, targetLang, sourceLines, translationRetrySeq]);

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
    setLangPickerOpen(false);
    setSyncBarOpen(false);
    setTranslationRetrySeq(0);
    if (currentTrack && trackId !== currentTrack.id) {
      void loadForTrack(currentTrack);
    }
  }, [currentTrack, trackId, loadForTrack]);

  const resolveActiveIdxForMs = (ms: number): number => {
    if (syncedLines.length === 0) return -1;
    const firstMs = syncedLines[0]?.timeMs ?? 0;
    if (cinematic && firstMs >= INTRO_INTERLUDE_MIN_MS && ms < firstMs) {
      return -1;
    }
    let active = 0;
    for (let i = 0; i < syncedLines.length; i++) {
      if ((syncedLines[i]?.timeMs ?? 0) <= ms) active = i;
      else break;
    }
    return active;
  };

  const [liveActiveIdx, setLiveActiveIdx] = useState<number>(() =>
    resolveActiveIdxForMs(Math.max(0, getLivePositionNow() + syncOffsetMs))
  );
  const [introPositionBeforeFirst, setIntroPositionBeforeFirst] = useState<boolean>(true);

  // Snapshot at render time only (re-renders happen on active-line change, not per tick).
  const effectivePositionMs = Math.max(0, getLivePositionNow() + syncOffsetMs);
  const { getLivePositionMs } = useLivePlaybackClock({
    active: visible && syncedLines.length > 0,
    syncOffsetMs,
    onFrame: (livePosMs) => {
      const nextIdx = resolveActiveIdxForMs(livePosMs);
      const beforeFirst = livePosMs < (syncedLines[0]?.timeMs ?? 0);
      setIntroPositionBeforeFirst((prev) => (prev === beforeFirst ? prev : beforeFirst));
      if (nextIdx !== lastLiveIdxRef.current) {
        lastLiveIdxRef.current = nextIdx;
        setLiveActiveIdx(nextIdx);
      }
      activeWordLineRef.current?.updateProgress(livePosMs);
    },
  });

  useEffect(() => {
    const idx = resolveActiveIdxForMs(getLivePositionMs());
    lastLiveIdxRef.current = idx;
    setLiveActiveIdx(idx);
    activeWordLineRef.current?.updateProgress(getLivePositionMs());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncedLines, syncOffsetMs, cinematic]);

  const activeLineIdx = liveActiveIdx;

  useEffect(() => {
    activeWordLineRef.current?.updateProgress(getLivePositionMs());
  }, [activeLineIdx, computedLines, getLivePositionMs]);

  const showIntroDots = useMemo(() => {
    if (!cinematic || syncedLines.length === 0) return false;
    const firstMs = syncedLines[0]?.timeMs ?? 0;
    return firstMs >= INTRO_INTERLUDE_MIN_MS && introPositionBeforeFirst;
  }, [cinematic, syncedLines, introPositionBeforeFirst]);

  const currentTranslationResult =
    translationState.key === translationKey && translationState.status === 'loaded'
      ? translationState.result
      : null;

  const isTranslationLoading =
    (showTranslation || showPronunciation) &&
    translationState.key === translationKey &&
    translationState.status === 'loading';

  const isTranslationError =
    (showTranslation || showPronunciation) &&
    translationState.key === translationKey &&
    translationState.status === 'error';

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
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', position: 'relative' }}>
            <div className="sn-lyrics-tr-cluster" role="group" aria-label="Lyrics translation controls">
              <button
                type="button"
                className={`sn-lyrics-tr-btn ${showTranslation ? 'sn-lyrics-tr-btn--active' : ''} ${isTranslationLoading ? 'sn-lyrics-tr-btn--loading' : ''}`.trim()}
                aria-pressed={showTranslation}
                aria-label="Toggle transliteration and translation"
                onClick={() => {
                  androidBridge.haptic();
                  const next = !showTranslation;
                  updateUiPrefs({
                    lyricsTranslateEnabled: next,
                    lyricsPronunciationEnabled: next,
                    romaniseLyrics: next,
                  });
                }}
              >
                <Languages size={14} />
                <span>{isTranslationLoading ? 'Translating…' : 'Translate'}</span>
              </button>
              <button
                type="button"
                className={`sn-lyrics-tr-btn sn-lyrics-tr-btn--compact ${showPronunciation ? 'sn-lyrics-tr-btn--active' : ''}`.trim()}
                aria-pressed={showPronunciation}
                aria-label="Toggle pronunciation"
                onClick={() => {
                  androidBridge.haptic();
                  updateUiPrefs({ lyricsPronunciationEnabled: !showPronunciation });
                }}
              >
                Aa
              </button>
              <button
                type="button"
                className="sn-lyrics-tr-btn sn-lyrics-tr-btn--compact"
                aria-haspopup="listbox"
                aria-expanded={langPickerOpen}
                aria-label="Select translation language"
                onClick={() => {
                  androidBridge.haptic();
                  setLangPickerOpen((v) => !v);
                }}
              >
                <span className="sn-tabular">{targetLang.toUpperCase()}</span>
              </button>
            </div>
            {langPickerOpen && (
              <div className="sn-lyrics-lang-popover" role="listbox" aria-label="Translation languages">
                {LYRICS_LANGUAGES.map((lang) => {
                  const selected = lang.code === targetLang;
                  return (
                    <button
                      key={lang.code}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      className={`sn-lyrics-lang-option ${selected ? 'sn-lyrics-lang-option--active' : ''}`.trim()}
                      onClick={() => {
                        androidBridge.haptic();
                        setTranslationRetrySeq(0);
                        updateUiPrefs({
                          lyricsTargetLang: lang.code,
                          lyricsTranslateEnabled: true,
                          romaniseLyrics: true,
                        });
                        setLangPickerOpen(false);
                      }}
                    >
                      <span>{lang.label}</span>
                      <span className="sn-lyrics-lang-option__native">{lang.nativeLabel}</span>
                    </button>
                  );
                })}
              </div>
            )}
            <button
              type="button"
              className={`sn-lyrics-sync-toggle ${syncBarOpen || syncOffsetMs !== 0 ? 'sn-lyrics-sync-toggle--active' : ''}`.trim()}
              aria-pressed={syncBarOpen}
              aria-label="Toggle lyrics sync offset adjuster"
              onClick={() => {
                androidBridge.haptic();
                setSyncBarOpen((v) => !v);
              }}
            >
              <span>Sync</span>
              {syncOffsetMs !== 0 && (
                <span className="sn-tabular">{formatSyncOffsetSec(syncOffsetMs)}</span>
              )}
            </button>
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
          {syncBarOpen && (
            <div style={{ width: '100%', display: 'flex', justifyContent: 'flex-end', marginTop: 4 }}>
              <LyricsSyncBar
                syncOffsetMs={syncOffsetMs}
                onAdjust={adjustSyncOffsetMs}
                onReset={resetSyncOffsetMs}
              />
            </div>
          )}
        </div>
      )}

      {/* Inline Translation Error / Retry */}
      {isTranslationError && (
        <div className="sn-lyrics-tr-error" role="status">
          <button
            type="button"
            className="sn-lyrics-tr-retry-btn"
            onClick={() => {
              androidBridge.haptic();
              setTranslationRetrySeq((n) => n + 1);
            }}
          >
            <RefreshCw size={13} />
            <span>Translation unavailable · Retry</span>
          </button>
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
            const computed = computedLines[idx] ?? {
              timeMs: line.timeMs,
              endMs: line.timeMs + 2200,
              text: line.text,
              words: [{ text: line.text || '♪', startMs: line.timeMs, endMs: line.timeMs + 2200 }],
            };

            const rawTranslated = showTranslation ? currentTranslationResult?.translations[idx] : null;
            const translatedLine =
              rawTranslated && !isDuplicateLyricSubline(line.text, rawTranslated) ? rawTranslated : null;

            const nativePron = showPronunciation ? currentTranslationResult?.pronunciations[idx] : null;
            const fallbackPron = showPronunciation ? transliterateLyricLine(line.text) : null;
            const rawPron = (nativePron && nativePron.trim()) || fallbackPron || null;
            const pronunciationLine =
              rawPron &&
              !isDuplicateLyricSubline(line.text, rawPron) &&
              (!translatedLine || !isDuplicateLyricSubline(translatedLine, rawPron))
                ? rawPron
                : null;

            const nextLine = syncedLines[idx + 1];
            const showGapDots =
              cinematic &&
              nextLine !== undefined &&
              idx === activeLineIdx &&
              nextLine.timeMs - line.timeMs >= MID_INTERLUDE_MIN_GAP_MS &&
              effectivePositionMs >= line.timeMs + 1000 &&
              effectivePositionMs < nextLine.timeMs - 300;

            let cinematicStyle: React.CSSProperties | undefined;
            if (cinematic) {
              const baseOpacity = isActive ? 1 : dist === 1 ? 0.34 : dist === 2 ? 0.24 : 0.16;
              const scale = isActive || !motionSafe ? 1 : dist === 1 ? 0.985 : dist === 2 ? 0.975 : 0.968;
              cinematicStyle = {
                opacity: isUserScrolling && !isActive ? Math.max(0.62, baseOpacity) : baseOpacity,
                filter: 'none',
                transform: `scale(${scale})`,
                transformOrigin: 'left center',
                color: isActive ? '#FFFFFF' : 'rgba(255, 255, 255, 0.92)',
                textShadow: isActive ? '0 0 20px rgba(255, 255, 255, 0.34)' : 'none',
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
                    seek(Math.max(0, line.timeMs - syncOffsetMs));
                    onSeekLine?.();
                  }}
                >
                  <span style={{ display: 'flex', flexDirection: 'column', gap: 3, alignItems: 'flex-start', textAlign: 'left', flex: 1 }}>
                    <IlluminatedLyricLine
                      ref={isActive ? activeWordLineRef : null}
                      line={computed}
                      active={isActive}
                      accentGlowRgba={accentGlowRgba}
                      initialPositionMs={effectivePositionMs}
                      motionSafe={motionSafe}
                    />
                    {pronunciationLine && (
                      <span
                        data-lyric-pronunciation="true"
                        className="sn-lyric-line__pronunciation"
                        style={{
                          fontSize: cinematic ? 15 : 12.5,
                          fontWeight: 500,
                          color: isActive ? 'rgba(255,255,255,0.72)' : 'rgba(255,255,255,0.42)',
                          letterSpacing: '0.015em',
                        }}
                      >
                        {pronunciationLine}
                      </span>
                    )}
                    {translatedLine && (
                      <span
                        data-lyric-translation="true"
                        className="sn-lyric-line__translation"
                        style={{
                          fontSize: cinematic ? 15.5 : compact ? 13.5 : 15,
                          fontWeight: 500,
                          color: isActive ? 'rgba(255,255,255,0.72)' : 'rgba(255,255,255,0.42)',
                          letterSpacing: '0.005em',
                        }}
                      >
                        {translatedLine}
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
          {showTranslation || showPronunciation
            ? record.plainLyrics.split(/\r?\n/).map((plainLine, i) => {
                const rawTr = showTranslation ? currentTranslationResult?.translations[i] : null;
                const tr = rawTr && !isDuplicateLyricSubline(plainLine, rawTr) ? rawTr : null;
                const rawPr = showPronunciation
                  ? currentTranslationResult?.pronunciations[i] || transliterateLyricLine(plainLine)
                  : null;
                const pr =
                  rawPr &&
                  !isDuplicateLyricSubline(plainLine, rawPr) &&
                  (!tr || !isDuplicateLyricSubline(tr, rawPr))
                    ? rawPr
                    : null;
                return (
                  <div key={i} style={{ marginBottom: tr || pr ? 12 : 4 }}>
                    <div>{plainLine || '\u00A0'}</div>
                    {pr && (
                      <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.58)', marginTop: 2 }}>
                        {pr}
                      </div>
                    )}
                    {tr && (
                      <div style={{ fontSize: 15, color: 'rgba(255,255,255,0.72)', marginTop: 2 }}>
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
