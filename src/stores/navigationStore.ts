import { create } from 'zustand';
import type { AppRoute } from '@/types/domain';

export interface RouteEntry {
  route: AppRoute;
  entityId?: string;
  query?: string;
}

interface NavigationState {
  history: RouteEntry[];
  index: number;
  current: RouteEntry;
  navigate: (route: AppRoute, params?: { entityId?: string; query?: string; replace?: boolean }) => void;
  goBack: () => void;
  goForward: () => void;
  canGoBack: () => boolean;
  canGoForward: () => boolean;
}

const INITIAL_ENTRY: RouteEntry = { route: 'home' };

export const useNavigationStore = create<NavigationState>((set, get) => ({
  history: [INITIAL_ENTRY],
  index: 0,
  current: INITIAL_ENTRY,
  navigate: (route, params) => {
    const next: RouteEntry = {
      route,
      entityId: params?.entityId,
      query: params?.query,
    };
    const { history, index, current } = get();
    if (
      current.route === next.route &&
      current.entityId === next.entityId &&
      current.query === next.query
    ) {
      return;
    }
    if (params?.replace || (current.route === 'search' && next.route === 'search')) {
      const copy = [...history];
      copy[index] = next;
      set({
        history: copy,
        current: next,
      });
      return;
    }
    const sliced = history.slice(0, index + 1);
    const updated = [...sliced, next].slice(-50);
    const nextIndex = updated.length - 1;
    set({
      history: updated,
      index: nextIndex,
      current: next,
    });
  },
  goBack: () => {
    const { history, index } = get();
    if (index <= 0) return;
    const nextIndex = index - 1;
    const entry = history[nextIndex];
    if (entry) {
      set({ index: nextIndex, current: entry });
    }
  },
  goForward: () => {
    const { history, index } = get();
    if (index >= history.length - 1) return;
    const nextIndex = index + 1;
    const entry = history[nextIndex];
    if (entry) {
      set({ index: nextIndex, current: entry });
    }
  },
  canGoBack: () => get().index > 0,
  canGoForward: () => get().index < get().history.length - 1,
}));
