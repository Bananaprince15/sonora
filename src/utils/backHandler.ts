import { useEffect, useRef } from 'react';
import { androidBridge } from '@/services/androidBridge';
import { useNavigationStore } from '@/stores/navigationStore';

export const BACK_PRIORITY = {
  MODAL: 100,
  LYRICS: 80,
  QUEUE: 70,
  NOW_PLAYING: 60,
  SUBSCREEN: 50,
} as const;

interface BackEntry {
  id: number;
  priority: number;
  handler: () => boolean | void;
}

let nextId = 1;
const stack: BackEntry[] = [];

export function registerBackHandler(
  priority: number,
  handler: () => boolean | void,
): () => void {
  const id = nextId++;
  stack.push({ id, priority, handler });
  return () => {
    const idx = stack.findIndex((e) => e.id === id);
    if (idx !== -1) stack.splice(idx, 1);
  };
}

export function handleSonoraBackPress(): boolean {
  // Highest priority first; ties break by most-recently registered (LIFO).
  const ordered = [...stack].sort((a, b) =>
    b.priority !== a.priority ? b.priority - a.priority : b.id - a.id,
  );
  for (const entry of ordered) {
    const handled = entry.handler();
    if (handled !== false) {
      androidBridge.haptic();
      return true;
    }
  }

  const nav = useNavigationStore.getState();
  if (nav.canGoBack()) {
    nav.goBack();
    androidBridge.haptic();
    return true;
  }
  if (nav.current.route !== 'home') {
    nav.navigate('home');
    androidBridge.haptic();
    return true;
  }
  return false;
}

export function installGlobalBackHandler(): () => void {
  if (typeof window === 'undefined') return () => {};
  window.__sonoraHandleBack = handleSonoraBackPress;
  return () => {
    if (window.__sonoraHandleBack === handleSonoraBackPress) {
      delete window.__sonoraHandleBack;
    }
  };
}

export function useBackHandler(
  priority: number,
  enabled: boolean,
  onBack: () => boolean | void,
): void {
  const cbRef = useRef(onBack);
  cbRef.current = onBack;

  useEffect(() => {
    if (!enabled) return;
    return registerBackHandler(priority, () => cbRef.current());
  }, [priority, enabled]);
}
