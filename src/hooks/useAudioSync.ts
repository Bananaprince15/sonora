import { useEffect, useRef } from 'react';
import { listen } from '@tauri-apps/api/event';
import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification';
import {
  androidBridge,
  type AndroidPlaybackSnapshot,
  type AndroidScanResultEvent,
} from '@/services/androidBridge';
import { tauriClient } from '@/services/tauriClient';
import { useLibraryStore } from '@/stores/libraryStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';

/**
 * Synchronizes the React playerStore & libraryStore with:
 * - Android: Native Media3 SonoraPlaybackService (lock-screen, notification, Bluetooth, AudioFocus)
 *   and SonoraLocalMusicScanner (MediaStore + Storage Access Framework imports into SQLite).
 * - Desktop: Native Rust Symphonia/CPAL AudioEngine, Windows 11 SMTC / Linux MPRIS, hardware media keys,
 *   and exclusive desktop network streams (Internet Radio / Podcast RSS / OpenSubsonic).
 */
export function useAudioSync(): void {
  const lastEndedSeqRef = useRef<number>(0);
  const lastNotifiedTrackIdRef = useRef<string | null>(null);
  const lastAndroidTrackIdRef = useRef<string | null>(null);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const status = usePlayerStore((s) => s.status);

  // Android: Listen for Media3 Foreground Service playback snapshots & MediaStore/SAF scan completions
  useEffect(() => {
    const onAndroidPlayback = (evt: Event) => {
      const detail = (evt as CustomEvent<AndroidPlaybackSnapshot>).detail;
      if (!detail) return;
      usePlayerStore.getState().syncFromBackend({
        status: detail.status,
        positionMs: detail.positionMs,
        durationMs: detail.durationMs || usePlayerStore.getState().durationMs,
        volume: detail.volume,
        muted: detail.muted,
        playbackSpeed: detail.playbackSpeed,
        shuffle: detail.shuffle,
        repeatMode: detail.repeatMode,
        trackId: detail.trackId,
        queueIndex: detail.queueIndex,
      });

      // Record listening history in SQLite when Android transitions to a new local track
      if (
        detail.status === 'playing' &&
        detail.trackId &&
        detail.trackId !== lastAndroidTrackIdRef.current &&
        !detail.trackId.startsWith('radio:') &&
        !detail.trackId.startsWith('subsonic:') &&
        tauriClient.isDesktop()
      ) {
        lastAndroidTrackIdRef.current = detail.trackId;
        void tauriClient.playbackRecordEvent({
          trackId: detail.trackId,
          listenedMs: 0,
          completed: false,
          skipped: false,
        });
      }
    };

    const onAndroidScan = (evt: Event) => {
      const detail = (evt as CustomEvent<AndroidScanResultEvent>).detail;
      if (!detail) return;
      const pushToast = useUiStore.getState().pushToast;
      if (!detail.ok) {
        pushToast({
          tone: 'warning',
          title: 'Music Scan Notice',
          description: detail.error ?? 'Could not scan device storage.',
        });
        return;
      }

      const tracks = detail.tracks ?? [];
      if (tracks.length === 0) {
        pushToast({
          tone: 'info',
          title: 'No audio files found',
          description: 'Place MP3, FLAC, WAV, M4A, or OGG tracks on your device or pick another folder.',
        });
        return;
      }

      void tauriClient
        .libraryImportExternalTracks({
          folderLabel: detail.folderLabel ?? 'Android Device Music',
          tracks,
          authoritativeUriPrefix: detail.authoritativePrefix ?? null,
        })
        .then(async (res) => {
          await useLibraryStore.getState().hydrateAll();
          if (res.ok) {
            pushToast({
              tone: 'success',
              title: `Indexed ${res.data[1].indexedTracks} tracks`,
              description: detail.folderLabel,
            });
          }
        });
    };

    window.addEventListener('sonora:android-playback', onAndroidPlayback);
    window.addEventListener('sonora:android-scan-result', onAndroidScan);
    return () => {
      window.removeEventListener('sonora:android-playback', onAndroidPlayback);
      window.removeEventListener('sonora:android-scan-result', onAndroidScan);
    };
  }, []);

  // Desktop: Sync Windows 11 SMTC / MPRIS metadata & send native OS toast on track changes
  useEffect(() => {
    if (androidBridge.isAndroid() || !tauriClient.isDesktop() || !currentTrack) return;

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

  // Desktop: Listen for Windows 11 SMTC, System Tray, and hardware media key actions
  useEffect(() => {
    if (androidBridge.isAndroid() || !tauriClient.isDesktop()) return;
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

  // Poll CPAL device list (desktop), playback clock, and sleep timer (both Desktop & Android)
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
          if (!androidBridge.isAndroid() && tauriClient.isDesktop()) {
            void tauriClient.audioPause();
          }
        }
      }

      // On Android, SonoraPlaybackService pushes live snapshots via sonora:android-playback
      if (androidBridge.isAndroid()) return;

      // On Desktop, if an HTTP/HTTPS stream (Internet Radio / Podcast / OpenSubsonic) is playing:
      if (androidBridge.isDesktopStreamActive()) {
        const netSnap = androidBridge.getDesktopStreamSnapshot();
        if (netSnap) {
          player.syncFromBackend({
            positionMs: netSnap.positionMs,
            durationMs: netSnap.durationMs || player.durationMs,
            status: netSnap.playing ? 'playing' : player.status === 'stopped' ? 'stopped' : 'paused',
          });
          if (netSnap.ended) {
            player.nextTrack();
          }
        }
        return;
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
