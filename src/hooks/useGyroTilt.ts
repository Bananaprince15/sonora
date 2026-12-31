import { useEffect, useState } from 'react';
import { androidBridge } from '@/services/androidBridge';
import { useUiStore } from '@/stores/uiStore';
import { isAppForeground, subscribeAppVisibility } from '@/utils/appVisibility';
import { useMotionSafe } from '@/utils/motion';

export interface GyroTiltState {
  rotateX: number;
  rotateY: number;
  sheenX: number;
  sheenY: number;
  active: boolean;
}

const NEUTRAL: GyroTiltState = {
  rotateX: 0,
  rotateY: 0,
  sheenX: 50,
  sheenY: 32,
  active: false,
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Throttled 3D tilt & specular sheen controller driven by native Android
 * TYPE_ROTATION_VECTOR (`sonora:android-gyro`) or DeviceOrientationEvent fallback.
 * Smooths via lerp(0.12) clamped to ±5deg and pauses automatically when hidden,
 * in Lite Mode, or when prefers-reduced-motion is enabled.
 */
export function useGyroTilt(enabled = true, maxDeg = 5): GyroTiltState {
  const liteMode = useUiStore((s) => s.liteMode);
  const gyroTiltEnabled = useUiStore((s) => s.gyroTiltEnabled);
  const motionSafe = useMotionSafe();
  const [tilt, setTilt] = useState<GyroTiltState>(NEUTRAL);

  useEffect(() => {
    const shouldRun =
      enabled &&
      gyroTiltEnabled &&
      !liteMode &&
      motionSafe &&
      typeof window !== 'undefined' &&
      !(typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent));

    if (!shouldRun) {
      setTilt(NEUTRAL);
      return;
    }

    let targetX = 0; // tilt degrees (-maxDeg..maxDeg)
    let targetY = 0;
    let curX = 0;
    let curY = 0;
    let rafId = 0;
    let hasReading = false;
    let lastEmit = 0;
    let orientationAttached = false;
    const useWebFallback = !androidBridge.isAndroid();

    const startLoop = () => {
      if (rafId || !isAppForeground()) return;
      const tick = (now: number) => {
        if (!isAppForeground()) {
          rafId = 0;
          return;
        }
        curX += (targetX - curX) * 0.12;
        curY += (targetY - curY) * 0.12;
        const moving = Math.abs(targetX - curX) > 0.02 || Math.abs(targetY - curY) > 0.02;
        if (now - lastEmit >= 30 || !moving) {
          lastEmit = now;
          const rx = Number(clamp(curX, -maxDeg, maxDeg).toFixed(2));
          const ry = Number(clamp(curY, -maxDeg, maxDeg).toFixed(2));
          setTilt({
            rotateX: rx,
            rotateY: ry,
            sheenX: Number((50 + (ry / maxDeg) * 28).toFixed(1)),
            sheenY: Number((34 - (rx / maxDeg) * 24).toFixed(1)),
            active: hasReading,
          });
        }
        if (moving) {
          rafId = window.requestAnimationFrame(tick);
        } else {
          rafId = 0;
        }
      };
      rafId = window.requestAnimationFrame(tick);
    };

    const onAndroidGyro = (evt: Event) => {
      const detail = (evt as CustomEvent<{ x?: number; y?: number; pitch?: number; roll?: number }>).detail;
      if (!detail || !isAppForeground()) return;
      const rawRoll = typeof detail.x === 'number' ? detail.x : (detail.roll ?? 0) / 18;
      const rawPitch = typeof detail.y === 'number' ? detail.y : (detail.pitch ?? 0) / 18;
      hasReading = true;
      targetY = clamp(rawRoll * maxDeg, -maxDeg, maxDeg);
      targetX = clamp(-rawPitch * maxDeg, -maxDeg, maxDeg);
      startLoop();
    };

    const onDeviceOrientation = (evt: DeviceOrientationEvent) => {
      if (!isAppForeground()) return;
      if (evt.gamma === null && evt.beta === null) return;
      hasReading = true;
      const gamma = evt.gamma ?? 0; // left/right tilt -90..90
      const beta = (evt.beta ?? 35) - 35; // center around comfortable phone angle
      targetY = clamp((gamma / 22) * maxDeg, -maxDeg, maxDeg);
      targetX = clamp(-(beta / 22) * maxDeg, -maxDeg, maxDeg);
      startLoop();
    };

    const attachOrientation = () => {
      if (useWebFallback && !orientationAttached) {
        window.addEventListener('deviceorientation', onDeviceOrientation, { passive: true });
        orientationAttached = true;
      }
    };

    const detachOrientation = () => {
      if (useWebFallback && orientationAttached) {
        window.removeEventListener('deviceorientation', onDeviceOrientation);
        orientationAttached = false;
      }
    };

    if (isAppForeground()) {
      androidBridge.setGyroEnabled(true);
      attachOrientation();
    } else {
      androidBridge.setGyroEnabled(false);
    }

    window.addEventListener('sonora:android-gyro', onAndroidGyro);
    const unsubVis = subscribeAppVisibility((visible) => {
      if (!visible) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
        detachOrientation();
        androidBridge.setGyroEnabled(false);
      } else {
        attachOrientation();
        androidBridge.setGyroEnabled(true);
      }
    });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      detachOrientation();
      androidBridge.setGyroEnabled(false);
      window.removeEventListener('sonora:android-gyro', onAndroidGyro);
      unsubVis();
    };
  }, [enabled, gyroTiltEnabled, liteMode, motionSafe, maxDeg]);

  return tilt;
}
