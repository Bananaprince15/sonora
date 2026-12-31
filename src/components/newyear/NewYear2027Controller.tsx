import React, { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Clock, X } from 'lucide-react';
import { MidnightCelebrationOverlay } from '@/components/newyear/MidnightCelebrationOverlay';
import { MidnightDropSheet } from '@/components/newyear/MidnightDropSheet';
import { Replay2026Deck } from '@/components/newyear/Replay2026Deck';
import { RollingNumber } from '@/components/ui/RollingNumber';
import { androidBridge } from '@/services/androidBridge';
import {
  hasReached2027,
  isNewYearThemeActive,
  NEW_YEAR_2027_MS,
  useNewYearStore,
} from '@/stores/newYearStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import { isAppForeground, subscribeAppVisibility } from '@/utils/appVisibility';
import { SONORA_SPRING_SNAPPY, useMotionSafe } from '@/utils/motion';

/**
 * Global New Year 2027 controller mounting the Drop Sheet, Replay Deck,
 * Celebration Overlay, live Test 10s Countdown HUD, and armed midnight scheduler.
 * Never pauses or interrupts active audio when midnight celebration fires.
 */
export const NewYear2027Controller: React.FC = () => {
  const newYearOverride = useUiStore((s) => s.newYear2027Enabled);
  const motionSafe = useMotionSafe();
  const {
    testCountdownSec,
    armedDrop,
    celebrated2027,
    setTestCountdownSec,
    cancelTestCountdown,
    triggerCelebration,
    disarmMidnightDrop,
  } = useNewYearStore();
  const firedDropRef = useRef<number | null>(null);

  // Live 10-second test countdown HUD (`10... 9... 8...` + final-5s haptics)
  useEffect(() => {
    if (testCountdownSec === null) return;
    if (testCountdownSec <= 5 && testCountdownSec > 0) {
      androidBridge.hapticPattern('countdown');
    }
    if (testCountdownSec <= 0) {
      const curTitle = usePlayerStore.getState().currentTrack?.title ?? null;
      triggerCelebration(curTitle, false);
      return;
    }
    const timer = window.setTimeout(() => {
      setTestCountdownSec(testCountdownSec - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [testCountdownSec, setTestCountdownSec, triggerCelebration]);

  // Armed Midnight Drop scheduler + once-per-device Jan 1, 2027 celebration
  useEffect(() => {
    const checkTick = () => {
      const now = Date.now();

      if (armedDrop) {
        const startAt = armedDrop.targetEpochMs - armedDrop.dropPointMs;
        if (
          now >= startAt &&
          now < armedDrop.targetEpochMs + 10_000 &&
          firedDropRef.current !== armedDrop.armedAtMs
        ) {
          firedDropRef.current = armedDrop.armedAtMs;
          const player = usePlayerStore.getState();
          if (player.currentTrack?.id !== armedDrop.track.id) {
            player.setTrack(armedDrop.track, true);
          } else if (player.status !== 'playing') {
            player.togglePlayPause();
          }
          useUiStore.getState().pushToast({
            tone: 'info',
            iconKind: 'midnight',
            artworkUrl: armedDrop.track.artworkPath,
            title: 'Midnight Drop Started',
            description: armedDrop.track.title,
          });
        }
        if (now >= armedDrop.targetEpochMs) {
          const title = armedDrop.track.title;
          disarmMidnightDrop();
          triggerCelebration(title, now >= NEW_YEAR_2027_MS);
          return;
        }
      }

      if (
        !celebrated2027 &&
        isNewYearThemeActive(newYearOverride, new Date(now)) &&
        hasReached2027(new Date(now))
      ) {
        const curTitle = usePlayerStore.getState().currentTrack?.title ?? null;
        triggerCelebration(curTitle, true);
      }
    };

    let interval: number | null = null;
    const stop = () => {
      if (interval !== null) {
        window.clearInterval(interval);
        interval = null;
      }
    };
    const start = () => {
      if (!armedDrop && !isAppForeground()) {
        stop();
        return;
      }
      if (interval !== null) return;
      interval = window.setInterval(checkTick, 500);
    };

    start();
    const unsubVis = subscribeAppVisibility((visible) => {
      if (!visible && !armedDrop) stop();
      else {
        checkTick();
        start();
      }
    });

    return () => {
      stop();
      unsubVis();
    };
  }, [armedDrop, celebrated2027, newYearOverride, disarmMidnightDrop, triggerCelebration]);

  return (
    <>
      <AnimatePresence>
        {testCountdownSec !== null && (
          <motion.div
            role="status"
            aria-live="assertive"
            data-ny-test-countdown="true"
            className="sn-ny-countdown-hud"
            initial={motionSafe ? { opacity: 0, y: -18, scale: 0.92 } : { opacity: 1 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={motionSafe ? { opacity: 0, y: -14, scale: 0.92 } : { opacity: 0 }}
            transition={SONORA_SPRING_SNAPPY}
          >
            <Clock size={16} style={{ color: '#F5D08A' }} />
            <span className="sn-ny-countdown-hud__lbl">MIDNIGHT DROP</span>
            <span className="sn-ny-countdown-hud__num">
              <RollingNumber value={testCountdownSec} />
            </span>
            <button
              type="button"
              className="sn-ny-card__dismiss"
              aria-label="Cancel countdown"
              onClick={cancelTestCountdown}
            >
              <X size={14} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <MidnightDropSheet />
      <Replay2026Deck />
      <MidnightCelebrationOverlay />
    </>
  );
};
