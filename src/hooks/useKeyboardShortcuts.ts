import { useEffect } from 'react';
import { useLayoutStore } from '@/stores/layoutStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return target.isContentEditable;
}

export interface KeyboardShortcutDescriptor {
  keys: string;
  action: string;
}

export const DEFAULT_SHORTCUTS: KeyboardShortcutDescriptor[] = [
  { keys: 'Space', action: 'Play / Pause' },
  { keys: 'Ctrl + Right', action: 'Next track' },
  { keys: 'Ctrl + Left', action: 'Previous track' },
  { keys: 'Ctrl + Up', action: 'Volume up' },
  { keys: 'Ctrl + Down', action: 'Volume down' },
  { keys: 'Ctrl + L', action: 'Like current track' },
  { keys: 'Ctrl + K', action: 'Focus global search' },
  { keys: 'Ctrl + N', action: 'New playlist' },
  { keys: 'Ctrl + Q', action: 'Toggle queue panel' },
  { keys: 'Ctrl + E', action: 'Open equalizer' },
  { keys: 'F11', action: 'Toggle full-screen player' },
  { keys: 'Escape', action: 'Close modal or exit full-screen' },
];

export function useKeyboardShortcuts(onFocusSearch: () => void): void {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const editable = isEditableElement(event.target);

      if (event.key === 'Escape') {
        const layout = useLayoutStore.getState();
        if (layout.createPlaylistModalOpen) {
          layout.setCreatePlaylistModalOpen(false);
          return;
        }
        if (layout.playerViewMode === 'fullscreen') {
          layout.setPlayerViewMode('normal');
          return;
        }
      }

      // Allow Ctrl+K even inside inputs to jump straight to search
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        useNavigationStore.getState().navigate('search');
        onFocusSearch();
        return;
      }

      if (editable) return;

      if (event.code === 'Space' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        usePlayerStore.getState().togglePlayPause();
        return;
      }

      if (event.key === 'F11') {
        event.preventDefault();
        const layout = useLayoutStore.getState();
        layout.setPlayerViewMode(layout.playerViewMode === 'fullscreen' ? 'normal' : 'fullscreen');
        return;
      }

      if (!(event.ctrlKey || event.metaKey)) return;

      switch (event.key.toLowerCase()) {
        case 'arrowright':
          event.preventDefault();
          usePlayerStore.getState().nextTrack();
          break;
        case 'arrowleft':
          event.preventDefault();
          usePlayerStore.getState().previousTrack();
          break;
        case 'arrowup':
          event.preventDefault();
          usePlayerStore.getState().adjustVolume(0.05);
          break;
        case 'arrowdown':
          event.preventDefault();
          usePlayerStore.getState().adjustVolume(-0.05);
          break;
        case 'l': {
          event.preventDefault();
          const player = usePlayerStore.getState();
          if (player.currentTrack) {
            player.toggleCurrentTrackLike();
            useUiStore.getState().pushToast({
              tone: 'info',
              title: player.currentTrack.liked ? 'Removed from Liked Songs' : 'Added to Liked Songs',
              description: player.currentTrack.title,
            });
          }
          break;
        }
        case 'n':
          event.preventDefault();
          useLayoutStore.getState().setCreatePlaylistModalOpen(true);
          break;
        case 'q':
          event.preventDefault();
          useLayoutStore.getState().toggleRightSidebar('queue');
          break;
        case 'e':
          event.preventDefault();
          useNavigationStore.getState().navigate('equalizer');
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onFocusSearch]);
}
