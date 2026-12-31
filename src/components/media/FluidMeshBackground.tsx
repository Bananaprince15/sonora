import React, { useEffect, useRef, useState } from 'react';
import { useUiStore } from '@/stores/uiStore';
import { isAppForeground, subscribeAppVisibility } from '@/utils/appVisibility';
import type { AmbientPalette } from '@/utils/colorExtract';
import { useMotionSafe } from '@/utils/motion';

export interface FluidMeshBackgroundProps {
  palette: AmbientPalette;
  isPlaying: boolean;
  bassEnergy?: number | null;
  intensity?: 'player' | 'lyrics';
  className?: string;
  /** Pause canvas loop immediately when hidden or closed. */
  active?: boolean;
}

const CROSSFADE_MS = 700;
const CANVAS_W = 64;
const CANVAS_H = 112;
/** ~30fps cap: soft blobs are visually identical at half the GPU/CPU cost. */
const FRAME_GAP_MS = 33;
const TWO_PI = Math.PI * 2;

const NOISE_SVG_DATA_URI =
  "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 128 128' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.82' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='1'/%3E%3C/svg%3E\")";

// 4 large overlapping radial gradient blobs drifting on slow organic 14s–22s sine/cosine orbits.
const BLOB_SPECS = [
  { colorIdx: 0, cx: 0.28, cy: 0.22, ax: 0.26, ay: 0.16, px: TWO_PI / 14, py: TWO_PI / 16.5, phase: 0.4, rad: 0.92, alpha: 0.92 },
  { colorIdx: 3, cx: 0.76, cy: 0.30, ax: 0.24, ay: 0.20, px: TWO_PI / 17, py: TWO_PI / 15.2, phase: 2.1, rad: 0.88, alpha: 0.88 },
  { colorIdx: 6, cx: 0.32, cy: 0.68, ax: 0.25, ay: 0.18, px: TWO_PI / 19, py: TWO_PI / 20.5, phase: 4.0, rad: 0.94, alpha: 0.84 },
  { colorIdx: 9, cx: 0.72, cy: 0.74, ax: 0.22, ay: 0.16, px: TWO_PI / 22, py: TWO_PI / 18.4, phase: 5.2, rad: 0.90, alpha: 0.86 },
] as const;

function writePaletteToBuffer(palette: AmbientPalette, buf: Float32Array): void {
  for (let i = 0; i < 5; i++) {
    const rgb = palette.meshRgb[i] ?? [0.06, 0.12, 0.22];
    buf[i * 3] = rgb[0];
    buf[i * 3 + 1] = rgb[1];
    buf[i * 3 + 2] = rgb[2];
  }
}

function easeOutCubic(t: number): number {
  const inv = 1 - Math.max(0, Math.min(1, t));
  return 1 - inv * inv * inv;
}

function toByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v * 255)));
}

/**
 * Full-bleed Apple Music-style Live Fluid Mesh Canvas:
 * - Renders 4 large overlapping radial gradient blobs on a lightweight 64×112 2D canvas,
 *   CSS-scaled cleanly to 100% with hardware bilinear smoothing (zero WebGL context-loss risk).
 * - Organic 14s–22s sine/cosine orbits when playing; eases smoothly to calm drift when paused;
 *   pauses immediately when Now Playing closes or the app backgrounds (`document.hidden`).
 * - Smooth 700ms RGB palette crossfade on track changes.
 * - Static 2% monochrome anti-banding grain + soft bottom readability scrim for crisp white typography.
 */
export const FluidMeshBackground: React.FC<FluidMeshBackgroundProps> = ({
  palette,
  isPlaying,
  bassEnergy = null,
  intensity = 'player',
  className = '',
  active = true,
}) => {
  const liteMode = useUiStore((s) => s.liteMode);
  const motionSafe = useMotionSafe();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [rendererMode, setRendererMode] = useState<'2d' | 'lite'>(liteMode ? 'lite' : '2d');

  // Interpolation refs survive palette updates without resetting orbits
  const fromRgbRef = useRef<Float32Array>(new Float32Array(15));
  const currRgbRef = useRef<Float32Array>(new Float32Array(15));
  const targetRgbRef = useRef<Float32Array>(new Float32Array(15));
  const fadeStartRef = useRef<number>(0);
  const initializedRef = useRef<boolean>(false);
  const playingRef = useRef<boolean>(isPlaying);
  const bassEnergyRef = useRef<number | null>(bassEnergy);
  const motionSafeRef = useRef<boolean>(motionSafe);
  const intensityRef = useRef<'player' | 'lyrics'>(intensity);
  const activePropRef = useRef<boolean>(active);
  const wakeRenderRef = useRef<(() => void) | null>(null);
  const stopRenderRef = useRef<(() => void) | null>(null);

  playingRef.current = isPlaying;
  bassEnergyRef.current = bassEnergy;
  motionSafeRef.current = motionSafe;
  intensityRef.current = intensity;
  activePropRef.current = active;

  useEffect(() => {
    if (!initializedRef.current) {
      writePaletteToBuffer(palette, fromRgbRef.current);
      writePaletteToBuffer(palette, currRgbRef.current);
      writePaletteToBuffer(palette, targetRgbRef.current);
      initializedRef.current = true;
      fadeStartRef.current = performance.now() - CROSSFADE_MS;
      wakeRenderRef.current?.();
      return;
    }
    fromRgbRef.current.set(currRgbRef.current);
    writePaletteToBuffer(palette, targetRgbRef.current);
    fadeStartRef.current = performance.now();
    wakeRenderRef.current?.();
  }, [palette]);

  useEffect(() => {
    if (!active) stopRenderRef.current?.();
    else wakeRenderRef.current?.();
  }, [isPlaying, motionSafe, intensity, active]);

  useEffect(() => {
    if (liteMode) {
      setRendererMode('lite');
      return;
    }
    setRendererMode('2d');
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
      return;
    }

    let ctx2d: CanvasRenderingContext2D | null = null;
    try {
      ctx2d = canvas.getContext('2d', { alpha: false });
    } catch {
      ctx2d = null;
    }
    if (!ctx2d) return;

    canvas.width = CANVAS_W;
    canvas.height = CANVAS_H;

    let rafId = 0;
    let lastNow = performance.now();
    let orbitSec = 2.6;
    let speed = playingRef.current ? 1.0 : 0.08;
    let active = true;
    let loopRunning = true;

    let lastPaintAt = 0;
    const renderFrame = (now: number) => {
      if (!active || !activePropRef.current) { loopRunning = false; return; }
      if (now - lastPaintAt < FRAME_GAP_MS - 2) {
        rafId = window.requestAnimationFrame(renderFrame);
        return;
      }
      lastPaintAt = now;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;

      let targetSpeed = 0;
      if (motionSafeRef.current) {
        if (!playingRef.current) {
          targetSpeed = 0.08;
        } else if (typeof bassEnergyRef.current === 'number') {
          const clampedBass = Math.max(0, Math.min(1, bassEnergyRef.current));
          targetSpeed = 1.0 + clampedBass * 0.28;
        } else {
          targetSpeed = 1.0;
        }
      }
      speed += (targetSpeed - speed) * Math.min(1, dt * 3.0);
      orbitSec += dt * speed;

      // Smooth 700ms RGB crossfade between track palettes
      const fadeT = easeOutCubic((now - fadeStartRef.current) / CROSSFADE_MS);
      const from = fromRgbRef.current;
      const target = targetRgbRef.current;
      const curr = currRgbRef.current;
      for (let i = 0; i < 15; i++) {
        curr[i] = (from[i] ?? 0) + ((target[i] ?? 0) - (from[i] ?? 0)) * fadeT;
      }

      const bright = intensityRef.current === 'lyrics' ? 0.94 : 1.06;

      // Deep luminous base anchored in artwork hue (never flat gray)
      ctx2d.globalCompositeOperation = 'source-over';
      ctx2d.fillStyle = `rgb(${toByte((curr[12] ?? 0.05) * 1.15)}, ${toByte((curr[13] ?? 0.07) * 1.15)}, ${toByte((curr[14] ?? 0.11) * 1.15)})`;
      ctx2d.fillRect(0, 0, CANVAS_W, CANVAS_H);

      const maxDim = Math.max(CANVAS_W, CANVAS_H);
      for (let i = 0; i < BLOB_SPECS.length; i++) {
        const b = BLOB_SPECS[i]!;
        const cx = (b.cx + b.ax * Math.sin(orbitSec * b.px + b.phase)) * CANVAS_W;
        const cy = (b.cy + b.ay * Math.cos(orbitSec * b.py + b.phase * 0.7)) * CANVAS_H;
        const rad = maxDim * b.rad;
        const r = toByte((curr[b.colorIdx] ?? 0.16) * bright);
        const g = toByte((curr[b.colorIdx + 1] ?? 0.2) * bright);
        const bl = toByte((curr[b.colorIdx + 2] ?? 0.3) * bright);

        ctx2d.globalCompositeOperation = i === 0 ? 'source-over' : 'screen';
        const grad = ctx2d.createRadialGradient(cx, cy, 0, cx, cy, rad);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${bl}, ${b.alpha})`);
        grad.addColorStop(0.46, `rgba(${r}, ${g}, ${bl}, ${(b.alpha * 0.52).toFixed(2)})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${bl}, 0)`);
        ctx2d.fillStyle = grad;
        ctx2d.fillRect(0, 0, CANVAS_W, CANVAS_H);
      }
      ctx2d.globalCompositeOperation = 'source-over';

      if (isAppForeground() && activePropRef.current && ((motionSafeRef.current && playingRef.current) || fadeT < 1)) {
        loopRunning = true;
        rafId = window.requestAnimationFrame(renderFrame);
      } else {
        loopRunning = false;
      }
    };

    stopRenderRef.current = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      loopRunning = false;
    };

    wakeRenderRef.current = () => {
      if (!active || !activePropRef.current || !isAppForeground() || loopRunning) return;
      loopRunning = true;
      lastNow = performance.now();
      rafId = window.requestAnimationFrame(renderFrame);
    };

    if (isAppForeground() && activePropRef.current) {
      rafId = window.requestAnimationFrame(renderFrame);
    } else {
      loopRunning = false;
    }

    const unsubVis = subscribeAppVisibility((visible) => {
      if (!visible) {
        stopRenderRef.current?.();
      } else if (active && activePropRef.current) {
        loopRunning = true;
        lastNow = performance.now();
        window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(renderFrame);
      }
    });

    return () => {
      active = false;
      stopRenderRef.current = null;
      wakeRenderRef.current = null;
      window.cancelAnimationFrame(rafId);
      unsubVis();
    };
  }, [liteMode]);

  const scrimGradient =
    intensity === 'lyrics'
      ? 'linear-gradient(to bottom, rgba(0,0,0,0.22) 0%, rgba(0,0,0,0.34) 55%, rgba(0,0,0,0.72) 100%)'
      : 'linear-gradient(to bottom, rgba(0,0,0,0.12) 0%, rgba(0,0,0,0.28) 55%, rgba(0,0,0,0.68) 100%)';

  return (
    <div
      className={`sn-fluid-mesh ${className}`.trim()}
      data-renderer-mode={rendererMode}
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        overflow: 'hidden',
        pointerEvents: 'none',
        zIndex: 0,
        backgroundColor: palette.deepHex || '#09090B',
      }}
    >
      {!liteMode && (
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          data-fluid-mesh="true"
          style={{
            width: '100%',
            height: '100%',
            display: 'block',
            transform: 'scale(1.06)',
            willChange: 'transform',
          }}
        />
      )}

      {/* Subtle static 2% monochrome noise grain to eliminate OLED color banding */}
      <div
        data-film-grain="true"
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage: NOISE_SVG_DATA_URI,
          backgroundSize: '128px 128px',
          opacity: 0.02,
          mixBlendMode: 'overlay',
          pointerEvents: 'none',
        }}
      />

      {/* Soft readability scrim preserving luminous mesh colors while keeping text crisp */}
      <div
        data-mesh-scrim="true"
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage: scrimGradient,
          pointerEvents: 'none',
        }}
      />
    </div>
  );
};
