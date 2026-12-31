import React, { useEffect, useRef, useState } from 'react';
import { androidBridge } from '@/services/androidBridge';
import { usePlayerStore } from '@/stores/playerStore';
import { isAppForeground, subscribeAppVisibility } from '@/utils/appVisibility';
import { useMotionSafe } from '@/utils/motion';

export type VisualizerMode = 'spectrum' | 'waveform' | 'orbital';

const MODE_ORDER: VisualizerMode[] = ['spectrum', 'waveform', 'orbital'];
const MODE_LABELS: Record<VisualizerMode, string> = {
  spectrum: 'Spectrum',
  waveform: 'Waveform',
  orbital: 'Orbital',
};

interface AudioVisualizerProps {
  height?: number;
  bars?: number;
  defaultMode?: VisualizerMode;
  className?: string;
}

/**
 * Minimalist precision 60fps Canvas 2D audio-reactive graphics engine.
 * Tap to cycle between 3 monochrome studio graphic modes:
 * 1. Spectrum — 48-band analyzer with gravity-falling peak-hold dots.
 * 2. Waveform — Dual-layer smooth harmonic oscilloscope curves.
 * 3. Orbital — Concentric rotating radial frequency geometry.
 * Zero gradients, zero neon glows; driven by real Web Audio FFT on CORS streams
 * and smooth harmonic motion on native/YouTube sources.
 */
export const AudioVisualizer: React.FC<AudioVisualizerProps> = ({
  height = 56,
  bars = 36,
  defaultMode = 'spectrum',
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const status = usePlayerStore((s) => s.status);
  const trackId = usePlayerStore((s) => s.currentTrack?.id ?? '');
  const motionSafe = useMotionSafe();
  const [mode, setMode] = useState<VisualizerMode>(defaultMode);
  const [fftLive, setFftLive] = useState(false);

  const isPlaying = status === 'playing';

  const cycleMode = () => {
    setMode((curr) => {
      const idx = MODE_ORDER.indexOf(curr);
      return MODE_ORDER[(idx + 1) % MODE_ORDER.length] ?? 'spectrum';
    });
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssWidth = canvas.clientWidth || 300;
    const cssHeight = height;
    canvas.width = Math.max(1, Math.floor(cssWidth * dpr));
    canvas.height = Math.max(1, Math.floor(cssHeight * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const smoothed = new Float32Array(bars);
    const peaks = new Float32Array(bars);
    const fftBuf = new Uint8Array(128);
    let rafId = 0;
    let frame = 0;
    let lastLiveFlag = false;

    const sampleEnergy = (i: number, total: number, t: number, liveNow: boolean): number => {
      if (!isPlaying) return 0.08 + 0.03 * Math.sin(i * 0.4);
      if (liveNow) {
        const binIdx = Math.min(fftBuf.length - 1, Math.floor((i / total) * (fftBuf.length * 0.68)));
        return Math.max(0.08, Math.min(1, ((fftBuf[binIdx] ?? 0) / 255) * 1.15));
      }
      if (!motionSafe) return 0.25 + 0.28 * Math.abs(Math.sin(i * 0.52));
      const env = 0.5 + 0.42 * Math.sin(t * 1.35 + i * 0.26);
      const bass = 0.34 * Math.sin(t * 2.8 - Math.abs(i - total / 2) * 0.28);
      const hi = 0.18 * Math.cos(t * 4.4 + i * 0.7);
      return Math.max(0.09, Math.min(0.95, 0.22 + env * 0.36 + bass * 0.24 + hi * 0.16));
    };

    const drawFrame = (now: number) => {
      if (!ctx) return;
      ctx.clearRect(0, 0, cssWidth, cssHeight);

      const hasFft = isPlaying ? androidBridge.getLiveFrequencyData(fftBuf) : false;
      const liveNow = Boolean(hasFft && fftBuf.some((v) => v > 2));
      if (liveNow !== lastLiveFlag) {
        lastLiveFlag = liveNow;
        setFftLive(liveNow);
      }

      const t = now * 0.003;

      // Update smoothed values + gravity peak-hold
      for (let i = 0; i < bars; i++) {
        const target = sampleEnergy(i, bars, t, liveNow);
        const prev = smoothed[i] ?? 0.08;
        const next = prev + (target - prev) * (motionSafe ? 0.26 : 0.65);
        smoothed[i] = next;

        const prevPeak = peaks[i] ?? 0.08;
        peaks[i] = next > prevPeak ? next : Math.max(next, prevPeak - 0.012);
      }

      if (mode === 'spectrum') {
        const gap = 3;
        const barW = Math.max(2, (cssWidth - gap * (bars - 1)) / bars);
        const baseY = cssHeight - 4;
        const maxH = cssHeight - 12;

        // Subtle baseline hairline
        ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
        ctx.fillRect(0, baseY + 1, cssWidth, 1);

        for (let i = 0; i < bars; i++) {
          const val = smoothed[i] ?? 0.08;
          const peak = peaks[i] ?? val;
          const barH = Math.max(2, val * maxH);
          const x = i * (barW + gap);
          const y = baseY - barH;

          ctx.fillStyle = isPlaying ? 'rgba(245, 244, 240, 0.88)' : 'rgba(245, 244, 240, 0.24)';
          ctx.fillRect(x, y, barW, barH);

          // Precision vermilion peak-hold dot
          if (isPlaying) {
            const peakY = Math.max(2, baseY - peak * maxH - 3);
            ctx.fillStyle = '#fa2d48';
            ctx.fillRect(x, peakY, barW, 2.5);
          }
        }
      } else if (mode === 'waveform') {
        const midY = cssHeight / 2;
        const amp = (cssHeight - 10) * 0.45;

        // Secondary vermilion harmonic curve
        ctx.beginPath();
        ctx.strokeStyle = isPlaying ? 'rgba(250, 45, 72, 0.65)' : 'rgba(250, 45, 72, 0.24)';
        ctx.lineWidth = 1.5;
        for (let i = 0; i < bars; i++) {
          const x = (i / (bars - 1)) * cssWidth;
          const v = (smoothed[i] ?? 0.1) * Math.sin(t * 2.1 + i * 0.45);
          const y = midY - v * amp * 0.85;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();

        // Primary crisp alabaster oscilloscope wave
        ctx.beginPath();
        ctx.strokeStyle = isPlaying ? '#f5f4f0' : 'rgba(245, 244, 240, 0.32)';
        ctx.lineWidth = 2;
        for (let i = 0; i < bars; i++) {
          const x = (i / (bars - 1)) * cssWidth;
          const v = (smoothed[i] ?? 0.1) * Math.cos(t * 2.6 + i * 0.36);
          const y = midY + v * amp;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();

        // Center axis hairline
        ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
        ctx.fillRect(0, midY, cssWidth, 1);
      } else {
        // Orbital kinetic radar rings + radial frequency spokes
        const cx = cssWidth / 2;
        const cy = cssHeight / 2;
        const baseR = Math.max(10, Math.min(cx, cy) - 12);
        let avg = 0;
        for (let i = 0; i < bars; i++) avg += smoothed[i] ?? 0;
        avg /= bars;

        // Concentric reference rings
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(cx, cy, baseR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = isPlaying ? 'rgba(250, 45, 72, 0.45)' : 'rgba(255, 255, 255, 0.22)';
        ctx.beginPath();
        ctx.arc(cx, cy, baseR * (0.55 + avg * 0.45), 0, Math.PI * 2);
        ctx.stroke();

        // Rotating radial spokes reacting to frequency bins
        const spin = motionSafe && isPlaying ? t * 0.45 : 0;
        for (let i = 0; i < bars; i++) {
          const angle = (i / bars) * Math.PI * 2 + spin;
          const e = smoothed[i] ?? 0.1;
          const r0 = baseR * 0.52;
          const r1 = r0 + e * (baseR * 0.95);
          ctx.strokeStyle = i % 6 === 0 && isPlaying ? '#fa2d48' : 'rgba(245, 244, 240, 0.84)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(angle) * r0, cy + Math.sin(angle) * r0);
          ctx.lineTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
          ctx.stroke();
        }
      }

      frame += 1;
      if (isPlaying && motionSafe && isAppForeground()) {
        rafId = window.requestAnimationFrame(drawFrame);
      } else if (frame < 2 && isAppForeground()) {
        rafId = window.requestAnimationFrame(drawFrame);
      } else {
        rafId = 0;
      }
    };

    if (isAppForeground()) {
      rafId = window.requestAnimationFrame(drawFrame);
    }

    const unsubVis = subscribeAppVisibility((visible) => {
      if (!visible) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (isPlaying && motionSafe) {
        window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(drawFrame);
      }
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      unsubVis();
    };
  }, [isPlaying, trackId, height, bars, mode, motionSafe]);

  return (
    <button
      type="button"
      onClick={cycleMode}
      className={`sn-visualizer ${className}`.trim()}
      aria-label={
        fftLive
          ? `Live audio spectrum visualizer (${MODE_LABELS[mode]}, tap to switch mode)`
          : `Ambient audio wave visualizer (${MODE_LABELS[mode]}, tap to switch mode)`
      }
      data-visualizer-mode={fftLive ? 'fft' : 'ambient'}
      data-graphic-style={mode}
      style={{
        border: 'none',
        textAlign: 'left',
        cursor: 'pointer',
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
      }}
    >
      <canvas ref={canvasRef} style={{ width: '100%', height, display: 'block' }} />
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 10.5,
          letterSpacing: '0.06em',
          textTransform: 'uppercase',
          color: 'var(--text-tertiary)',
          fontFamily: 'var(--font-mono)',
        }}
      >
        <span>{MODE_LABELS[mode]}</span>
        <span>{fftLive ? 'LIVE FFT · TAP TO SWITCH' : 'TAP TO SWITCH'}</span>
      </div>
    </button>
  );
};
