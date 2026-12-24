import { create } from 'zustand';

export type ToastTone = 'info' | 'success' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
  durationMs: number;
}

interface UiState {
  toasts: ToastItem[];
  animationsEnabled: boolean;
  pushToast: (toast: Omit<ToastItem, 'id' | 'durationMs'> & { durationMs?: number }) => string;
  dismissToast: (id: string) => void;
  setAnimationsEnabled: (enabled: boolean) => void;
}

let toastCounter = 0;

export const useUiStore = create<UiState>((set, get) => ({
  toasts: [],
  animationsEnabled: true,
  pushToast: ({ title, description, tone, durationMs = 3800 }) => {
    const id = `sonora-toast-${++toastCounter}`;
    set((state) => ({
      toasts: [...state.toasts.slice(-3), { id, title, description, tone, durationMs }],
    }));

    if (durationMs > 0) {
      window.setTimeout(() => {
        get().dismissToast(id);
      }, durationMs);
    }
    return id;
  },
  dismissToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),
  setAnimationsEnabled: (enabled) => set({ animationsEnabled: enabled }),
}));
