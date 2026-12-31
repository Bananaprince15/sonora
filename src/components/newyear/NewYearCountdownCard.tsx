import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Play, Clock, Timer, X } from 'lucide-react';
import { RollingNumber } from '@/components/ui/RollingNumber';
import { useGyroTilt } from '@/hooks/useGyroTilt';
import { androidBridge } from '@/services/androidBridge';
import {
  hasReached2027,
  isNewYearThemeActive,
  NEW_YEAR_2027_MS,
  useNewYearStore,
} from '@/stores/newYearStore';
import { useUiStore } from '@/stores/uiStore';
import { isAppForeground, subscribeAppVisibility } from '@/utils/appVisibility';
import { SONORA_SPRING_SNAPPY, useMotionSafe } from '@/utils/motion';

function splitRemaining(ms: number) {
  const safe = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(safe / 86_400);
  const hours = Math.floor((safe % 86_400) / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return {
    days: String(days).padStart(2, '0'),
    hours: String(hours).padStart(2, '0'),
    minutes: String(minutes).padStart(2, '0'),
    seconds: String(seconds).padStart(2, '0'),
  };
}

interface EmberParticle {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  alpha: number;
  gold: boolean;
}

/**
 * Dismissible Obsidian + Champagne Gold (#F5D08A) & Starlight Silver (#E8ECF2)
 * Liquid Glass Countdown Bento Card for New Year 2027.
 */
export const NewYearCountdownCard: React.FC = () => {
  const newYearOverride = useUiStore((s) => s.newYear2027Enabled);
  const liteMode = useUiStore((s) => s.liteMode);
  const motionSafe = useMotionSafe();
  const {
    dismissedCard2027,
    armedDrop,
    openDropSheet,
    openReplayDeck,
    dismissCard,
  } = useNewYearStore();

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const cardRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isVisibleRef = useRef<boolean>(true);

  const active = isNewYearThemeActive(newYearOverride, new Date(nowMs)) && !dismissedCard2027;
  const gyro = useGyroTilt(active && motionSafe && !liteMode, 4);

  useEffect(() => {
    if (!active) return;
    let id: number | null = null;
    const stop = () => {
      if (id !== null) {
        window.clearInterval(id);
        id = null;
      }
    };
    const start = () => {
      if (!isAppForeground() || id !== null) return;
      setNowMs(Date.now());
      id = window.setInterval(() => {
        if (!isAppForeground()) {
          stop();
          return;
        }
        setNowMs(Date.now());
      }, 1000);
    };
    start();
    const unsubVis = subscribeAppVisibility((visible) => {
      if (!visible) stop();
      else start();
    });
    return () => {
      stop();
      unsubVis();
    };
  }, [active]);

  // 12 subtle warm gold/silver bokeh embers pausing on hidden/offscreen/lite/reduced-motion
  useEffect(() => {
    if (!active || liteMode || !motionSafe) return;
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return;
    const canvas = canvasRef.current;
    const card = cardRef.current;
    if (!canvas || !card) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      const w = card.clientWidth || 340;
      const h = card.clientHeight || 160;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const particles: EmberParticle[] = Array.from({ length: 12 }, (_, i) => ({
      x: Math.random() * (card.clientWidth || 340),
      y: Math.random() * (card.clientHeight || 160),
      r: 1.4 + (i % 4) * 0.9,
      vy: -(0.14 + Math.random() * 0.24),
      vx: (Math.random() - 0.5) * 0.14,
      alpha: 0.18 + Math.random() * 0.42,
      gold: i % 3 !== 0,
    }));

    let rafId = 0;
    let running = true;
    let lastDrawAt = 0;

    const stopLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const tick = (now = 0) => {
      if (!running || !isAppForeground() || !isVisibleRef.current) {
        rafId = 0;
        return;
      }
      if (now && now - lastDrawAt < 33) {
        rafId = window.requestAnimationFrame(tick);
        return;
      }
      lastDrawAt = now;
      const w = card.clientWidth || 340;
      const h = card.clientHeight || 160;
      ctx.clearRect(0, 0, w, h);
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        if (p.y < -8) {
          p.y = h + 6;
          p.x = Math.random() * w;
        }
        if (p.x < -8) p.x = w + 6;
        if (p.x > w + 8) p.x = -6;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = p.gold
          ? `rgba(245, 208, 138, ${p.alpha.toFixed(2)})`
          : `rgba(232, 236, 242, ${(p.alpha * 0.85).toFixed(2)})`;
        ctx.fill();
      }
      rafId = window.requestAnimationFrame(tick);
    };

    const maybeStart = () => {
      if (running && !rafId && isAppForeground() && isVisibleRef.current) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver(
        (entries) => {
          isVisibleRef.current = entries.some((e) => e.isIntersecting);
          if (isVisibleRef.current) maybeStart();
          else stopLoop();
        },
        { threshold: 0.05 }
      );
      io.observe(card);
    }

    const unsubVis = subscribeAppVisibility((visible) => {
      if (!visible) stopLoop();
      else maybeStart();
    });
    window.addEventListener('resize', resize);
    maybeStart();

    return () => {
      running = false;
      stopLoop();
      io?.disconnect();
      unsubVis();
      window.removeEventListener('resize', resize);
    };
  }, [active, liteMode, motionSafe]);

  const reached = hasReached2027(new Date(nowMs));
  const rem = useMemo(() => splitRemaining(NEW_YEAR_2027_MS - nowMs), [nowMs]);

  if (!active) return null;

  return (
    <motion.section
      ref={cardRef}
      data-ny-countdown-card="true"
      aria-label="New Year 2027 Countdown"
      className="sn-ny-card"
      initial={motionSafe ? { opacity: 0, y: 12, scale: 0.985 } : undefined}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={SONORA_SPRING_SNAPPY}
    >
      <canvas
        ref={canvasRef}
        data-ny-bokeh="true"
        className="sn-ny-card__canvas"
        aria-hidden="true"
      />
      <div
        aria-hidden="true"
        className="sn-ny-card__sheen"
        style={{
          opacity: gyro.active ? 0.1 : 0.04,
          backgroundImage: `radial-gradient(circle at ${gyro.sheenX}% ${gyro.sheenY}%, rgba(245,208,138,0.55) 0%, rgba(245,208,138,0) 64%)`,
        }}
      />

      <div className="sn-ny-card__header">
        <div className="sn-ny-card__eyebrow">
          <Clock size={13} style={{ color: '#F5D08A' }} />
          <span>{reached ? 'NEW YEAR 2027' : 'COUNTDOWN TO 2027'}</span>
        </div>
        <button
          type="button"
          className="sn-ny-card__dismiss"
          aria-label="Dismiss New Year 2027 card"
          onClick={() => {
            androidBridge.haptic();
            dismissCard();
          }}
        >
          <X size={15} />
        </button>
      </div>

      {reached ? (
        <div className="sn-ny-card__headline" data-ny-reached="true">
          HAPPY NEW YEAR · 2027
        </div>
      ) : (
        <div className="sn-ny-clock" role="timer" aria-live="off">
          <div className="sn-ny-clock__unit">
            <span className="sn-ny-clock__val"><RollingNumber value={rem.days} /></span>
            <span className="sn-ny-clock__lbl">DD</span>
          </div>
          <span className="sn-ny-clock__sep" aria-hidden="true">·</span>
          <div className="sn-ny-clock__unit">
            <span className="sn-ny-clock__val"><RollingNumber value={rem.hours} /></span>
            <span className="sn-ny-clock__lbl">HH</span>
          </div>
          <span className="sn-ny-clock__sep" aria-hidden="true">·</span>
          <div className="sn-ny-clock__unit">
            <span className="sn-ny-clock__val"><RollingNumber value={rem.minutes} /></span>
            <span className="sn-ny-clock__lbl">MM</span>
          </div>
          <span className="sn-ny-clock__sep" aria-hidden="true">·</span>
          <div className="sn-ny-clock__unit">
            <span className="sn-ny-clock__val"><RollingNumber value={rem.seconds} /></span>
            <span className="sn-ny-clock__lbl">SS</span>
          </div>
        </div>
      )}

      {armedDrop && (
        <div className="sn-ny-card__armed">
          <Timer size={13} style={{ color: '#F5D08A' }} />
          <span>
            Armed: <strong style={{ color: '#FFFFFF' }}>{armedDrop.track.title}</strong>
          </span>
        </div>
      )}

      <div className="sn-ny-card__actions">
        <button
          type="button"
          className="sn-ny-btn sn-ny-btn--gold"
          onClick={() => {
            androidBridge.haptic();
            openDropSheet();
          }}
        >
          <Timer size={14} />
          <span>Midnight Drop</span>
        </button>
        <button
          type="button"
          className="sn-ny-btn sn-ny-btn--silver"
          onClick={() => {
            androidBridge.haptic();
            openReplayDeck();
          }}
        >
          <Play size={14} fill="currentColor" strokeWidth={0} />
          <span>2026 Replay</span>
        </button>
      </div>
    </motion.section>
  );
};
