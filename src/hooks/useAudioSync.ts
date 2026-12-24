import { useEffect, useRef } from 'react';
import { listen } from '@tauri-apps/api/event';
import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification';
import { tauriClient } from '@/services/tauriClient';
import { usePlayerStore } from '@/stores/playerStore';

/**
 * Synchronizes the React playerStore with the native Rust AudioEngine,
 * Windows 11 SMTC / Linux MPRIS media controls, hardware media keys,
 * native OS now-playing notifications, and sleep timer.
 */
export function useAudioSync(): void {
  const lastEndedSeqRef = useRef<number>(0);
  const lastNotifiedTrackIdRef = useRef<string | null>(null);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const status = usePlayerStore((s) => s.status);

  // Sync Windows 11 SMTC / MPRIS metadata & send native OS toast on track changes
  useEffect(() => {
    if (!tauriClient.isDesktop() || !currentTrack) return;

    void tauriClient.osMediaUpdateMetadata({
      title: currentTrack.title,
      artist: currentTrack.artistName,
      album: currentTrack.albumTitle,
      durationMs: currentTrack.durationMs,
      isPlaying: status === 'playing',
    });

    if (status === 'playing' && lastNotifiedTrackIdRef.current !== currentTrack.id) {
      lastNotifiedTrackIdRef.current = currentTrack.id;
      void (async () => {
        try {
          let granted = await isPermissionGranted();
          if (!granted) {
            const perm = await requestPermission();
            granted = perm === 'granted';
          }
          if (granted) {
            sendNotification({
              title: currentTrack.title,
              body: `${currentTrack.artistName} — ${currentTrack.albumTitle}`,
            });
          }
        } catch {
          // Notification service may be disabled in OS Do Not Disturb mode
        }
      })();
    }
  }, [currentTrack, status]);

  // Listen for Windows 11 SMTC, System Tray, and hardware media key actions
  useEffect(() => {
    if (!tauriClient.isDesktop()) return;
    let unlisten: (() => void) | undefined;

    void listen<string>('sonora://media-action', (event) => {
      const player = usePlayerStore.getState();
      switch (event.payload) {
        case 'play':
          if (player.status !== 'playing') player.togglePlayPause();
          break;
        case 'pause':
          if (player.status === 'playing') player.togglePlayPause();
          break;
        case 'toggle':
          player.togglePlayPause();
          break;
        case 'next':
          player.nextTrack();
          break;
        case 'previous':
          player.previousTrack();
          break;
        case 'stop':
          player.stop();
          break;
        default:
          break;
      }
    }).then((fn) => {
      unlisten = fn;
    });

    return () => {
      unlisten?.();
    };
  }, []);

  // Poll CPAL device list, engine playback position, and sleep timer
  useEffect(() => {
    if (tauriClient.isDesktop()) {
      void tauriClient.audioListDevices().then((res) => {
        if (res.ok && res.data.length > 0) {
          usePlayerStore.getState().setOutputDevices(res.data);
        }
      });
    }

    const interval = window.setInterval(() => {
      const player = usePlayerStore.getState();

      if (player.sleepTimerEndAt && Date.now() >= player.sleepTimerEndAt) {
        player.setSleepTimerMinutes(null);
        if (player.status === 'playing') {
          player.togglePlayPause();
          void tauriClient.audioPause();
        }
      }

      if (!tauriClient.isDesktop()) return;

      void tauriClient.audioGetState().then((res) => {
        if (!res.ok) return;
        const snap = res.data;
        usePlayerStore.getState().syncFromBackend({
          status: snap.status,
          positionMs: snap.positionMs,
          durationMs: snap.durationMs || player.durationMs,
          volume: snap.volume,
          muted: snap.muted,
          playbackSpeed: snap.playbackSpeed,
        });

        if (snap.trackEndedSeq > lastEndedSeqRef.current) {
          lastEndedSeqRef.current = snap.trackEndedSeq;
          usePlayerStore.getState().nextTrack();
        }
      });
    }, 350);

    return () => window.clearInterval(interval);
  }, []);
}
