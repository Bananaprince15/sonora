import React, { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Clock } from 'lucide-react';
import { androidBridge } from '@/services/androidBridge';
import { useNewYearStore } from '@/stores/newYearStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import { isAppForeground, subscribeAppVisibility } from '@/utils/appVisibility';
import { SONORA_SPRING_SNAPPY, useMotionSafe } from '@/utils/motion';

interface FireworkSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

const FIREWORK_COLORS = ['#F5D08A', '#FFFFFF', '#0A84FF'];

/**
 * Full-screen Celebration Overlay with 60fps Champagne Gold / Starlight White / Apple Blue
 * physics fireworks. NEVER pauses, stops, or interrupts active audio playback.
 */
export const MidnightCelebrationOverlay: React.FC = () => {
  const { celebrationOpen, celebrationTrackTitle, closeCelebration } = useNewYearStore();
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const liteMode = useUiStore((s) => s.liteMode);
  const motionSafe = useMotionSafe();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const trackLabel = celebrationTrackTitle || currentTrack?.title || 'Your Soundtrack';

  useEffect(() => {
    if (!celebrationOpen) return;
    androidBridge.hapticPattern('midnight_fireworks');
  }, [celebrationOpen]);

  useEffect(() => {
    if (!celebrationOpen || liteMode || !motionSafe) return;
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      const w = window.innerWidth || 390;
      const h = window.innerHeight || 844;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const sparks: FireworkSpark[] = [];
    const spawnBurst = (cx: number, cy: number) => {
      const color = FIREWORK_COLORS[Math.floor(Math.random() * FIREWORK_COLORS.length)] ?? '#F5D08A';
      const count = 34;
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.14;
        const speed = 1.6 + Math.random() * 4.2;
        sparks.push({
          x: cx,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.8,
          life: 0,
          maxLife: 48 + Math.random() * 34,
          color: i % 5 === 0 ? '#FFFFFF' : color,
          size: 1.8 + Math.random() * 1.8,
        });
      }
    };

    const w0 = window.innerWidth || 390;
    const h0 = window.innerHeight || 844;
    spawnBurst(w0 * 0.28, h0 * 0.26);
    spawnBurst(w0 * 0.72, h0 * 0.22);

    let frame = 0;
    let rafId = 0;
    let running = true;

    const tick = () => {
      if (!running || !isAppForeground()) {
        rafId = 0;
        return;
      }
      const w = window.innerWidth || 390;
      const h = window.innerHeight || 844;
      ctx.fillStyle = 'rgba(9, 9, 11, 0.24)';
      ctx.fillRect(0, 0, w, h);

      frame += 1;
      if (frame % 38 === 0) {
        spawnBurst(w * (0.18 + Math.random() * 0.64), h * (0.14 + Math.random() * 0.36));
      }

      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        if (!s) continue;
        s.life += 1;
        if (s.life >= s.maxLife) {
          sparks.splice(i, 1);
          continue;
        }
        s.vx *= 0.975;
        s.vy = s.vy * 0.975 + 0.055;
        s.x += s.vx;
        s.y += s.vy;
        const alpha = Math.max(0, 1 - s.life / s.maxLife);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      rafId = window.requestAnimationFrame(tick);
    };

    const unsubVis = subscribeAppVisibility((visible) => {
      if (!visible && rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      } else if (visible && running && !rafId) {
        rafId = window.requestAnimationFrame(tick);
      }
    });

    window.addEventListener('resize', resize);
    if (isAppForeground()) {
      rafId = window.requestAnimationFrame(tick);
    }

    return () => {
      running = false;
      if (rafId) window.cancelAnimationFrame(rafId);
      unsubVis();
      window.removeEventListener('resize', resize);
    };
  }, [celebrationOpen, liteMode, motionSafe]);

  return (
    <AnimatePresence>
      {celebrationOpen && (
        <motion.div
          role="dialog"
          aria-label="Happy New Year 2027"
          data-ny-celebration="true"
          className="sn-ny-celebration"
          initial={motionSafe ? { opacity: 0 } : { opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={motionSafe ? { opacity: 0 } : { opacity: 0 }}
          transition={{ duration: 0.28 }}
        >
          <canvas
            ref={canvasRef}
            data-ny-fireworks="true"
            className="sn-ny-celebration__canvas"
            aria-hidden="true"
          />

          <motion.div
            className="sn-ny-celebration__card"
            initial={motionSafe ? { opacity: 0, scale: 0.9, y: 18 } : undefined}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={motionSafe ? { opacity: 0, scale: 0.94, y: 12 } : undefined}
            transition={SONORA_SPRING_SNAPPY}
          >
            <div className="sn-ny-card__eyebrow" style={{ justifyContent: 'center' }}>
              <Clock size={14} style={{ color: '#F5D08A' }} />
              <span>SONORA · MIDNIGHT</span>
            </div>
            <div className="sn-ny-celebration__year sn-tabular">2027</div>
            <h2 className="sn-ny-celebration__title">Happy New Year</h2>
            <p className="sn-ny-celebration__track">
              First track of 2027: <strong style={{ color: '#FFFFFF' }}>{trackLabel}</strong>
            </p>
            <button
              type="button"
              className="sn-ny-btn sn-ny-btn--gold"
              style={{ width: '100%', justifyContent: 'center', marginTop: 8 }}
              onClick={() => {
                androidBridge.haptic();
                closeCelebration();
              }}
            >
              Keep Listening
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
