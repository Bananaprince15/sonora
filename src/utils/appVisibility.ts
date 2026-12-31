let nativeForeground: boolean | null = null;
let listenersBound = false;
const subscribers = new Set<(visible: boolean) => void>();

export function isAppForeground(): boolean {
  if (typeof document !== 'undefined' && document.hidden) return false;
  if (nativeForeground === false) return false;
  return true;
}

function notifyAll(): void {
  const visible = isAppForeground();
  for (const cb of subscribers) {
    try {
      cb(visible);
    } catch {
      // keep remaining subscribers unaffected
    }
  }
}

function ensureListeners(): void {
  if (listenersBound || typeof window === 'undefined') return;
  listenersBound = true;
  document.addEventListener('visibilitychange', () => {
    notifyAll();
  });
  window.addEventListener('sonora:app-visibility', (evt: Event) => {
    const detail = (evt as CustomEvent<{ visible?: boolean }>).detail;
    if (detail && typeof detail.visible === 'boolean') {
      nativeForeground = detail.visible;
      notifyAll();
    }
  });
}

export function subscribeAppVisibility(cb: (visible: boolean) => void): () => void {
  ensureListeners();
  subscribers.add(cb);
  return () => {
    subscribers.delete(cb);
  };
}

/** Test helper to reset module-level foreground flag between specs. */
export function __resetAppVisibilityForTests(visible: boolean | null = null): void {
  nativeForeground = visible;
}
