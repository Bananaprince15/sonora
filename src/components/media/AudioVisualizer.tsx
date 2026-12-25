import React, { useEffect, useRef, useState } from 'react';
import { androidBridge } from '@/services/androidBridge';
import { usePlayerStore } from '@/stores/playerStore';
import { useMotionSafe } from '@/utils/motion';

interface AudioVisualizerProps {
  height?: number;
  bars?: number;
  className?: string;
}

/**
 * Minimalist flat canvas audio visualizer.
 * Uses real Web Audio API `AnalyserNode` FFT on CORS streams (Audius/Jamendo),
 * or a clean subtle rhythm wave on native/YouTube sources. Zero gradients or glow.
 */
export const AudioVisualizer: React.FC<AudioVisualizerProps> = ({
  height = 36,
  bars = 28,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const status = usePlayerStore((s) => s.status);
  const trackId = usePlayerStore((s) => s.currentTrack?.id ?? '');
  const motionSafe = useMotionSafe();
  const [fftLive, setFftLive] = useState(false);

  const isPlaying = status === 'playing';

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
    const cssWidth = canvas.clientWidth || 280;
    const cssHeight = height;
    canvas.width = Math.max(1, Math.floor(cssWidth * dpr));
    canvas.height = Math.max(1, Math.floor(cssHeight * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const smoothed = new Float32Array(bars);
    const fftBuf = new Uint8Array(128);
    let rafId = 0;
    let frame = 0;
    let lastLiveFlag = false;

    const drawFrame = (now: number) => {
      if (!ctx) return;
      ctx.clearRect(0, 0, cssWidth, cssHeight);

      const hasFft = isPlaying ? androidBridge.getLiveFrequencyData(fftBuf) : false;
      const liveNow = Boolean(hasFft && fftBuf.some((v) => v > 2));
      if (liveNow !== lastLiveFlag) {
        lastLiveFlag = liveNow;
        setFftLive(liveNow);
      }

      const gap = 4;
      const barWidth = Math.max(2, (cssWidth - gap * (bars - 1)) / bars);
      const t = now * 0.003;

      ctx.fillStyle = isPlaying ? 'rgba(255, 255, 255, 0.82)' : 'rgba(255, 255, 255, 0.25)';

      for (let i = 0; i < bars; i++) {
        let target = 0.1;
        if (!isPlaying) {
          target = 0.1;
        } else if (liveNow) {
          const binIdx = Math.min(fftBuf.length - 1, Math.floor((i / bars) * (fftBuf.length * 0.65)));
          const val = (fftBuf[binIdx] ?? 0) / 255;
          target = Math.max(0.1, Math.min(1, val * 1.1));
        } else if (!motionSafe) {
          target = 0.25 + 0.28 * Math.abs(Math.sin(i * 0.55));
        } else {
          const env = 0.5 + 0.4 * Math.sin(t * 1.2 + i * 0.28);
          const bass = 0.3 * Math.sin(t * 2.5 - Math.abs(i - bars / 2) * 0.3);
          target = Math.max(0.1, Math.min(0.88, 0.22 + env * 0.34 + bass * 0.24));
        }

        const prev = smoothed[i] ?? 0.1;
        const next = prev + (target - prev) * (motionSafe ? 0.24 : 0.6);
        smoothed[i] = next;

        const barH = Math.max(3, next * (cssHeight - 4));
        const x = i * (barWidth + gap);
        const y = (cssHeight - barH) / 2;
        const r = Math.min(barWidth / 2, barH / 2);

        ctx.beginPath();
        ctx.roundRect?.(x, y, barWidth, barH, r);
        if (!ctx.roundRect) {
          ctx.rect(x, y, barWidth, barH);
        }
        ctx.fill();
      }

      frame += 1;
      if (isPlaying && motionSafe && !document.hidden) {
        rafId = window.requestAnimationFrame(drawFrame);
      } else if (frame < 2) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    rafId = window.requestAnimationFrame(drawFrame);

    const onVis = () => {
      if (!document.hidden && isPlaying && motionSafe) {
        window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [isPlaying, trackId, height, bars, motionSafe]);

  return (
    <div
      className={`sn-visualizer ${className}`.trim()}
      aria-label={fftLive ? 'Live audio spectrum visualizer' : 'Ambient audio wave visualizer'}
      data-visualizer-mode={fftLive ? 'fft' : 'ambient'}
    >
      <canvas ref={canvasRef} style={{ width: '100%', height, display: 'block' }} />
    </div>
  );
};
