import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Download, Share2, X } from 'lucide-react';
import { androidBridge } from '@/services/androidBridge';
import { useUiStore } from '@/stores/uiStore';
import type { Track } from '@/types/domain';
import { resolveArtworkSrc } from '@/utils/artwork';
import { BACK_PRIORITY, useBackHandler } from '@/utils/backHandler';
import type { AmbientPalette } from '@/utils/colorExtract';
import { SONORA_SPRING_SHEET, useMotionSafe } from '@/utils/motion';

interface LyricShareCardModalProps {
  open: boolean;
  track: Track;
  lines: string[];
  initialIndex: number;
  palette: AmbientPalette;
  onClose: () => void;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let line = '';
  for (const w of words) {
    const candidate = line ? `${line} ${w}` : w;
    if (ctx.measureText(candidate).width > maxWidth && line) {
      out.push(line);
      line = w;
    } else {
      line = candidate;
    }
  }
  if (line) out.push(line);
  return out;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export async function renderLyricShareCardPng(opts: {
  title: string;
  artist: string;
  artworkUrl?: string | null;
  selectedLines: string[];
  dominantHex?: string;
  vibrantHex?: string;
}): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const dom = opts.dominantHex || '#1C2434';
  const vib = opts.vibrantHex || '#0A84FF';

  // Deep obsidian + palette glow backdrop
  const bg = ctx.createLinearGradient(0, 0, 1080, 1350);
  bg.addColorStop(0, dom);
  bg.addColorStop(0.55, '#0D0E12');
  bg.addColorStop(1, '#050507');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1080, 1350);

  const glow = ctx.createRadialGradient(840, 260, 40, 840, 260, 620);
  glow.addColorStop(0, `${vib}55`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1080, 1350);

  // Subtle card frame
  drawRoundedRect(ctx, 56, 56, 968, 1238, 44);
  ctx.fillStyle = 'rgba(18, 18, 22, 0.56)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Header: Artwork + Song Info
  const artX = 112;
  const artY = 122;
  const artSize = 148;
  drawRoundedRect(ctx, artX, artY, artSize, artSize, 24);
  ctx.save();
  ctx.clip();
  ctx.fillStyle = '#1C1C1E';
  ctx.fillRect(artX, artY, artSize, artSize);

  const resolvedArt = resolveArtworkSrc(opts.artworkUrl, 'card');
  if (resolvedArt) {
    await new Promise<void>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          ctx.drawImage(img, artX, artY, artSize, artSize);
        } catch {
          // ignore tainted canvas draw
        }
        resolve();
      };
      img.onerror = () => resolve();
      img.src = resolvedArt;
      window.setTimeout(resolve, 1800);
    });
  }
  ctx.restore();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 42px -apple-system, BlinkMacSystemFont, "SF Pro Display", Inter, sans-serif';
  const titleLines = wrapLines(ctx, opts.title || 'Untitled', 660).slice(0, 2);
  titleLines.forEach((l, i) => ctx.fillText(l, 290, 180 + i * 50));

  ctx.fillStyle = 'rgba(235, 235, 245, 0.68)';
  ctx.font = '500 32px -apple-system, BlinkMacSystemFont, "SF Pro Display", Inter, sans-serif';
  ctx.fillText((opts.artist || 'Unknown Artist').slice(0, 42), 290, 180 + titleLines.length * 50 + 6);

  // Lyrics Body
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 58px -apple-system, BlinkMacSystemFont, "SF Pro Display", Inter, sans-serif';
  let y = 410;
  for (const rawLine of opts.selectedLines.slice(0, 4)) {
    const wrapped = wrapLines(ctx, rawLine, 848);
    for (const row of wrapped) {
      if (y > 1100) break;
      ctx.fillText(row, 112, y);
      y += 76;
    }
    y += 22;
  }

  // Footer SONORA wordmark
  ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
  ctx.font = '700 26px -apple-system, BlinkMacSystemFont, "SF Pro Display", Inter, sans-serif';
  ctx.fillText('SONORA', 112, 1226);

  try {
    return canvas.toDataURL('image/png');
  } catch {
    return '';
  }
}

export const LyricShareCardModal: React.FC<LyricShareCardModalProps> = ({
  open,
  track,
  lines,
  initialIndex,
  palette,
  onClose,
}) => {
  const motionSafe = useMotionSafe();
  const pushToast = useUiStore((s) => s.pushToast);
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);

  useBackHandler(BACK_PRIORITY.MODAL, open, onClose);

  useEffect(() => {
    if (!open) return;
    const base = Math.max(0, Math.min(initialIndex, Math.max(0, lines.length - 1)));
    const next: number[] = [];
    for (let i = base; i < Math.min(lines.length, base + 3); i++) {
      if (lines[i]?.trim()) next.push(i);
    }
    setSelectedIndices(next.length > 0 ? next : lines.length > 0 ? [0] : []);
  }, [open, initialIndex, lines]);

  const selectedTexts = useMemo(
    () =>
      [...selectedIndices]
        .sort((a, b) => a - b)
        .map((i) => lines[i])
        .filter((s): s is string => Boolean(s && s.trim())),
    [selectedIndices, lines],
  );

  const toggleIndex = (idx: number) => {
    androidBridge.haptic();
    setSelectedIndices((prev) => {
      if (prev.includes(idx)) {
        return prev.length > 1 ? prev.filter((i) => i !== idx) : prev;
      }
      if (prev.length >= 4) {
        pushToast({ tone: 'info', title: 'Select up to 4 lyric lines' });
        return prev;
      }
      return [...prev, idx].sort((a, b) => a - b);
    });
  };

  const handleShare = async (mode: 'share' | 'save') => {
    if (selectedTexts.length === 0 || busy) return;
    androidBridge.haptic();
    setBusy(true);
    try {
      const pngDataUrl = await renderLyricShareCardPng({
        title: track.title,
        artist: track.artistName,
        artworkUrl: track.artworkPath,
        selectedLines: selectedTexts,
        dominantHex: palette.dominantHex,
        vibrantHex: palette.vibrantHex,
      });
      if (!pngDataUrl) {
        pushToast({ tone: 'error', title: 'Could not render lyric card' });
        return;
      }

      const caption = `${track.title} — ${track.artistName}`;
      if (mode === 'share' && androidBridge.isAndroid()) {
        const reqId = `lyric-share-${Date.now()}`;
        const ok = androidBridge.shareImageBase64(reqId, pngDataUrl, caption);
        if (ok) {
          pushToast({ tone: 'success', title: 'Opening Share Sheet' });
          onClose();
          return;
        }
      }

      if (mode === 'save' && androidBridge.isAndroid()) {
        const reqId = `lyric-save-${Date.now()}`;
        const safeName = `sonora_lyric_${track.title.replace(/[^a-z0-9]/gi, '_').slice(0, 24)}.png`;
        androidBridge.saveReplayCardPng(reqId, pngDataUrl, safeName);
        pushToast({ tone: 'success', title: 'Saved lyric card to Pictures/Sonora' });
        onClose();
        return;
      }

      // Web / desktop fallback download
      const a = document.createElement('a');
      a.href = pngDataUrl;
      a.download = `sonora-lyrics-${track.title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.png`;
      a.click();
      pushToast({ tone: 'success', title: 'Lyric card downloaded' });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="sn-sound-modal-backdrop"
          initial={motionSafe ? { opacity: 0 } : undefined}
          animate={{ opacity: 1 }}
          exit={motionSafe ? { opacity: 0 } : undefined}
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-label="Share lyric card"
            data-lyric-share-modal="true"
            className="sn-sound-sheet sn-sound-sheet--modal sn-lyric-share-sheet"
            initial={motionSafe ? { opacity: 0, y: 70 } : undefined}
            animate={{ opacity: 1, y: 0 }}
            exit={motionSafe ? { opacity: 0, y: 70 } : undefined}
            transition={SONORA_SPRING_SHEET}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sn-drawer__grabber" />
            <div className="sn-lyric-share__header">
              <div>
                <h3 style={{ fontSize: 17, fontWeight: 700, color: '#FFFFFF' }}>Share Lyrics</h3>
                <p style={{ fontSize: 12.5, color: 'rgba(235,235,245,0.58)' }}>
                  Select 1–4 lines ({selectedIndices.length}/4)
                </p>
              </div>
              <button
                type="button"
                className="sn-icon-btn"
                aria-label="Close lyric share"
                onClick={onClose}
              >
                <X size={18} />
              </button>
            </div>

            {/* Live Card Preview */}
            <div
              className="sn-lyric-share__preview"
              style={{
                backgroundColor: palette.dominantHex || '#161618',
              }}
            >
              <div className="sn-lyric-share__preview-meta">
                {track.artworkPath && (
                  <img
                    src={resolveArtworkSrc(track.artworkPath, 'thumb') ?? undefined}
                    alt={track.title}
                    className="sn-lyric-share__preview-art"
                  />
                )}
                <div style={{ minWidth: 0 }}>
                  <div className="sn-lyric-share__preview-title">{track.title}</div>
                  <div className="sn-lyric-share__preview-artist">{track.artistName}</div>
                </div>
              </div>
              <div className="sn-lyric-share__preview-lines">
                {selectedTexts.map((line, i) => (
                  <p key={`${i}-${line}`}>{line}</p>
                ))}
              </div>
              <div className="sn-lyric-share__preview-brand">SONORA</div>
            </div>

            {/* Line Picker */}
            <div className="sn-lyric-share__list" ref={listRef}>
              {lines.map((text, idx) => {
                if (!text.trim()) return null;
                const active = selectedIndices.includes(idx);
                return (
                  <button
                    key={`${idx}-${text.slice(0, 12)}`}
                    type="button"
                    className={`sn-lyric-share__line ${active ? 'sn-lyric-share__line--active' : ''}`}
                    aria-pressed={active}
                    onClick={() => toggleIndex(idx)}
                  >
                    <span className="sn-lyric-share__check">
                      {active ? <Check size={13} /> : null}
                    </span>
                    <span className="sn-lyric-share__line-text">{text}</span>
                  </button>
                );
              })}
            </div>

            <div className="sn-lyric-share__actions">
              <button
                type="button"
                className="sn-lyric-share__btn sn-lyric-share__btn--primary"
                disabled={busy || selectedTexts.length === 0}
                onClick={() => void handleShare('share')}
              >
                <Share2 size={15} />
                <span>{busy ? 'Rendering…' : 'Share Card'}</span>
              </button>
              <button
                type="button"
                className="sn-lyric-share__btn"
                disabled={busy || selectedTexts.length === 0}
                onClick={() => void handleShare('save')}
              >
                <Download size={15} />
                <span>Save PNG</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
