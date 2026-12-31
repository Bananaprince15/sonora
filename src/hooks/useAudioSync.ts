import { useEffect, useRef } from 'react';
import { listen } from '@tauri-apps/api/event';
import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification';
import {
  androidBridge,
  type AndroidPlaybackSnapshot,
  type AndroidScanResultEvent,
} from '@/services/androidBridge';
import { fetchAutoplaySimilarTracks } from '@/services/autoplayService';
import { tauriClient } from '@/services/tauriClient';
import { youtubePlayer } from '@/services/youtubePlayer';
import { useLibraryOrgStore } from '@/stores/libraryOrgStore';
import { useLibraryStore } from '@/stores/libraryStore';
import { useListeningStatsStore } from '@/stores/listeningStatsStore';
import { useLyricsStore } from '@/stores/lyricsStore';
import { useOfflineCacheStore } from '@/stores/offlineCacheStore';
import { isYouTubeTrack, usePlayerStore } from '@/stores/playerStore';
import { applyPlaybackTick, setPlaybackPosition, type NativeTick } from '@/stores/playbackTimeStore';
import { useUiStore } from '@/stores/uiStore';
import { subscribeAppVisibility } from '@/utils/appVisibility';

/**
 * Synchronizes the React playerStore, lyricsStore, & libraryStore with:
 * - Automatic LRCLIB/local lyrics loading whenever a song starts.
 * - Official YouTube IFrame Player API (visible ToS-compliant video stage with fallback to 30s Preview Only on rightsholder embed restrictions).
 * - Android: Native Media3 SonoraPlaybackService (lock-screen, notification, Bluetooth, AudioFocus, Room DB stats, Palette)
 *   and SonoraLocalMusicScanner (MediaStore + Storage Access Framework imports into SQLite).
 * - Desktop: Native Rust Symphonia/CPAL AudioEngine, Windows 11 SMTC / Linux MPRIS, hardware media keys,
 *   and exclusive CORS/plain network streams (Audius, Jamendo, Internet Radio, Podcast RSS, OpenSubsonic).
 */
export function useAudioSync(): void {
  const lastEndedSeqRef = useRef<number>(0);
  const lastNotifiedTrackIdRef = useRef<string | null>(null);
  const lastAndroidTrackIdRef = useRef<string | null>(null);
  const lastErrorKeyRef = useRef<string | null>(null);
  const lastAutoplaySeedRef = useRef<string | null>(null);
  const webTrackStartRef = useRef<{ trackId: string; startedAtMs: number } | null>(null);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const status = usePlayerStore((s) => s.status);
  const queueIndex = usePlayerStore((s) => s.queueIndex);
  const queueLen = usePlayerStore((s) => s.queue.length);
  const repeatMode = usePlayerStore((s) => s.repeatMode);
  const autoplaySimilar = useUiStore((s) => s.autoplaySimilar);
  const hideDjRemixes = useUiStore((s) => s.hideDjRemixes);

  // Hydrate Room DB / local offline downloads, listening stats, Liked Songs & pinned items once on startup
  useEffect(() => {
    useOfflineCacheStore.getState().hydrate();
    useListeningStatsStore.getState().hydrate();
    useLibraryStore.getState().hydrateLikedSongs();
    useLibraryOrgStore.getState().hydratePinned?.();
  }, []);

  // Automatically load synced or plain lyrics whenever a song starts
  useEffect(() => {
    void useLyricsStore.getState().loadForTrack(currentTrack);
  }, [currentTrack?.id]);

  // Autoplay ∞: when reaching the final queued track, append up to 5 related tracks IN PLACE
  useEffect(() => {
    if (!autoplaySimilar || repeatMode !== 'off' || status !== 'playing' || !currentTrack) return;
    if (queueIndex < 0 || queueIndex !== queueLen - 1) return;
    if (currentTrack.providerId === 'internet_radio' || currentTrack.id.startsWith('radio:')) return;
    if (lastAutoplaySeedRef.current === currentTrack.id) return;

    lastAutoplaySeedRef.current = currentTrack.id;
    let active = true;
    const player = usePlayerStore.getState();
    const twoHoursAgo = Date.now() - 2 * 60 * 60 * 1000;
    const recentIds = useListeningStatsStore
      .getState()
      .recentEvents.filter((e) => (e.playedAtMs || 0) >= twoHoursAgo)
      .map((e) => e.trackId);
    const exclude = new Set<string>([
      ...player.queue.map((t) => t.id),
      ...player.history.slice(0, 20).map((t) => t.id),
      ...recentIds,
    ]);
    const extraSeeds = player.history.filter((t) => t.id !== currentTrack.id).slice(0, 2);
    player.setAutoplayLoading(true);
    void fetchAutoplaySimilarTracks(currentTrack, exclude, hideDjRemixes, 5, extraSeeds)
      .then((similar) => {
        if (!active || similar.length === 0) return;
        const latest = usePlayerStore.getState();
        if (latest.currentTrack?.id !== currentTrack.id) return;
        latest.appendAutoplayTracks(similar);
      })
      .finally(() => {
        usePlayerStore.getState().setAutoplayLoading(false);
      });
    return () => {
      active = false;
    };
  }, [currentTrack?.id, queueIndex, queueLen, status, autoplaySimilar, repeatMode, hideDjRemixes]);

  // Track listening stats on Desktop / Web (Android records directly inside SonoraPlaybackService into Room DB)
  useEffect(() => {
    if (androidBridge.isAndroid()) return;
    if (status === 'playing' && currentTrack) {
      if (webTrackStartRef.current?.trackId !== currentTrack.id) {
        if (webTrackStartRef.current) {
          const prevId = webTrackStartRef.current.trackId;
          const prevMs = Math.max(0, Date.now() - webTrackStartRef.current.startedAtMs);
          if (prevMs >= 10_000) {
            const hist = usePlayerStore.getState().history.find((t) => t.id === prevId);
            if (hist) {
              useListeningStatsStore.getState().recordEvent({
                trackId: hist.id,
                title: hist.title,
                artistName: hist.artistName,
                albumTitle: hist.albumTitle,
                artworkUrl: hist.artworkPath ?? null,
                durationListenedMs: prevMs,
              });
            }
          }
        }
        webTrackStartRef.current = { trackId: currentTrack.id, startedAtMs: Date.now() };
      }
    }
  }, [currentTrack, status]);

  // Official YouTube IFrame Player event callbacks
  useEffect(() => {
    youtubePlayer.registerCallbacks({
      onProgress: (positionMs, durationMs) => {
        const player = usePlayerStore.getState();
        if (!isYouTubeTrack(player.currentTrack)) return;
        player.syncFromBackend({
          positionMs,
          durationMs: durationMs > 0 ? durationMs : player.durationMs,
        });
      },
      onStateChange: (ytStatus) => {
        const player = usePlayerStore.getState();
        if (!isYouTubeTrack(player.currentTrack)) return;
        if (ytStatus === 'ended') {
          if (player.sleepTimerMode === 'end_of_track') {
            player.setSleepTimerEndOfTrack(false);
            player.stop();
            return;
          }
          player.nextTrack();
          return;
        }
        player.syncFromBackend({ status: ytStatus });
      },
      onEmbedRestricted: (_failedVideoId, code) => {
        const player = usePlayerStore.getState();
        const pushToast = useUiStore.getState().pushToast;
        const fellBack = player.fallbackCurrentTrackToPreview();
        if (fellBack) {
          pushToast({
            tone: 'warning',
            title: '30s Preview Only',
            description: `Rightsholder disabled YouTube embedding (code ${code}) — playing official 30s preview.`,
          });
        } else {
          pushToast({
            tone: 'warning',
            title: 'YouTube embed restricted',
            description: `This video does not allow embedded playback (code ${code}).`,
          });
        }
      },
    });
  }, []);

  // Android: Listen for Media3 Foreground Service playback snapshots, download progress & MediaStore/SAF scans
  useEffect(() => {
    const onAndroidPlayback = (evt: Event) => {
      const detail = (evt as CustomEvent<AndroidPlaybackSnapshot>).detail;
      if (!detail) return;
      // Ignore Media3 idle snapshots while the official YouTube IFrame Player owns active playback
      if (isYouTubeTrack(usePlayerStore.getState().currentTrack)) return;

      const effectiveStatus =
        detail.status ??
        (typeof detail.isPlaying === 'boolean'
          ? detail.isPlaying
            ? 'playing'
            : 'paused'
          : undefined);

      if (typeof detail.positionMs === 'number') {
        setPlaybackPosition(detail.positionMs, detail.bufferedPositionMs ?? 0);
      }
      const prevState = usePlayerStore.getState();
      const coarseTimeChanged =
        (detail.trackId !== undefined && detail.trackId !== prevState.currentTrack?.id) ||
        (effectiveStatus !== undefined && effectiveStatus !== prevState.status);
      usePlayerStore.getState().syncFromBackend({
        status: effectiveStatus,
        ...(coarseTimeChanged
          ? { positionMs: detail.positionMs, bufferedPositionMs: detail.bufferedPositionMs ?? 0 }
          : {}),
        durationMs: detail.durationMs || usePlayerStore.getState().durationMs,
        audioQualityLabel: detail.audioQualityLabel ?? null,
        isLossless: Boolean(detail.isLossless),
        isHiRes: Boolean(detail.isHiRes),
        limiterActive: Boolean(detail.limiterActive),
        skipSilenceEnabled:
          typeof detail.skipSilenceEnabled === 'boolean'
            ? detail.skipSilenceEnabled
            : usePlayerStore.getState().skipSilenceEnabled,
        usbBitPerfectActive: Boolean(detail.usbBitPerfectActive),
        activeSourceTag: detail.activeSourceTag ?? null,
        nativePalette: detail.palette ?? null,
        bassEnergy: typeof detail.bassEnergy === 'number' ? detail.bassEnergy : null,
        sleepTimerEndOfTrack: detail.sleepTimerEndOfTrack,
        sleepTimerEndAtMs: detail.sleepTimerEndAtMs ?? null,
        volume: detail.volume,
        muted: detail.muted,
        playbackSpeed: detail.playbackSpeed,
        shuffle: detail.shuffle,
        repeatMode: detail.repeatMode,
        trackId: detail.trackId,
        queueIndex: detail.queueIndex,
      });

      if (detail.error) {
        usePlayerStore.getState().setPlaybackError(detail.error);
        if (detail.trackId && lastErrorKeyRef.current !== `${detail.trackId}:${detail.error}`) {
          lastErrorKeyRef.current = `${detail.trackId}:${detail.error}`;
          useUiStore.getState().pushToast({
            tone: 'warning',
            title: 'Stream unavailable',
            description: detail.error,
          });
        }
      } else if (detail.status === 'playing') {
        usePlayerStore.getState().setPlaybackError(null);
      }

      if (
        detail.status === 'playing' &&
        detail.trackId &&
        detail.trackId !== lastAndroidTrackIdRef.current &&
        !detail.trackId.startsWith('radio:') &&
        !detail.trackId.startsWith('subsonic:') &&
        !detail.trackId.startsWith('audius:') &&
        !detail.trackId.startsWith('jamendo:') &&
        !detail.trackId.startsWith('catalog:') &&
        !detail.trackId.startsWith('itunes:') &&
        !detail.trackId.startsWith('remote:') &&
        !detail.trackId.startsWith('youtube:') &&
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

    const onAndroidDownloadProgress = (evt: Event) => {
      const detail = (evt as CustomEvent<import('@/services/androidBridge').AndroidDownloadProgressEvent>).detail;
      if (!detail) return;
      useOfflineCacheStore.getState().handleAndroidProgress(detail);
      if (detail.status === 'completed') {
        useUiStore.getState().pushToast({
          tone: 'success',
          title: 'Saved offline',
          description: 'Track is cached locally and ready for offline playback.',
        });
      } else if (detail.status === 'failed' && detail.error) {
        useUiStore.getState().pushToast({
          tone: 'error',
          title: 'Offline download failed',
          description: detail.error,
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

    const onAndroidLikedSongs = (evt: Event) => {
      const detail = (
        evt as CustomEvent<{
          ok?: boolean;
          error?: string;
          items?: Parameters<ReturnType<typeof useLibraryStore.getState>['applyNativeLikedSongs']>[0];
        }>
      ).detail;
      if (!detail) return;
      if (detail.ok && Array.isArray(detail.items)) {
        useLibraryStore.getState().applyNativeLikedSongs(detail.items);
      } else if (!detail.ok && detail.error) {
        useUiStore.getState().pushToast({
          tone: 'error',
          title: 'Could not update Liked Songs',
          description: detail.error,
        });
      }
    };

    const onAndroidPinnedItems = (evt: Event) => {
      const detail = (
        evt as CustomEvent<{
          ok?: boolean;
          items?: import('@/services/androidBridge').AndroidPinnedItemPayload[];
        }>
      ).detail;
      if (detail?.ok && Array.isArray(detail.items)) {
        useLibraryOrgStore.getState().applyNativePinnedItems?.(detail.items);
      }
    };

    const onAndroidRestore = (evt: Event) => {
      const detail = (
        evt as CustomEvent<{
          ok?: boolean;
          cancelled?: boolean;
          likedCount?: number;
          playlistCount?: number;
          pinnedCount?: number;
          historyCount?: number;
          frontendState?: Record<string, unknown>;
          error?: string;
        }>
      ).detail;
      if (!detail || detail.cancelled) return;
      if (!detail.ok) {
        useUiStore.getState().pushToast({
          tone: 'error',
          title: 'Backup restore failed',
          description: detail.error ?? 'Could not read backup JSON.',
        });
        return;
      }
      const fe = detail.frontendState ?? {};
      if (fe.eq && typeof fe.eq === 'object') {
        const eqObj = fe.eq as Record<string, unknown>;
        usePlayerStore.getState().setEqState({
          eqEnabled: Boolean(eqObj.eqEnabled),
          eqPresetName: typeof eqObj.eqPresetName === 'string' ? eqObj.eqPresetName : 'Custom',
          eqBandsDb: Array.isArray(eqObj.eqBandsDb) ? eqObj.eqBandsDb.map((v) => Number(v) || 0) : undefined,
          bassBoostDb: typeof eqObj.bassBoostDb === 'number' ? eqObj.bassBoostDb : undefined,
        });
      }
      if (typeof fe.chartRegion === 'string' || typeof fe.lyricsTargetLang === 'string') {
        useUiStore.getState().updateUiPrefs({
          ...(typeof fe.chartRegion === 'string' ? { chartRegion: fe.chartRegion as import('@/stores/uiStore').ChartRegion } : {}),
          ...(typeof fe.lyricsTargetLang === 'string' ? { lyricsTargetLang: fe.lyricsTargetLang } : {}),
        });
      }
      useLibraryStore.getState().hydrateLikedSongs();
      useLibraryOrgStore.getState().hydratePinned?.();
      useListeningStatsStore.getState().hydrate();
      useUiStore.getState().pushToast({
        tone: 'success',
        title: `Restored ${detail.likedCount ?? 0} liked songs, ${detail.playlistCount ?? 0} playlists`,
        description: `${detail.pinnedCount ?? 0} pinned · ${detail.historyCount ?? 0} plays merged safely.`,
      });
    };

    const onAndroidFullSnapshot = (evt: Event) => {
      const detail = (evt as CustomEvent<import('@/services/androidBridge').AndroidFullPlaybackSnapshot>).detail;
      if (!detail) return;
      if (isYouTubeTrack(usePlayerStore.getState().currentTrack)) return;
      usePlayerStore.getState().hydrateFromNativeSnapshot(detail);
    };

    // Tiny 1s `{ p, t, b, buf }` ticks: write ONLY to the isolated time store (zero React re-renders).
    const onAndroidTick = (evt: Event) => {
      const detail = (evt as CustomEvent<NativeTick>).detail;
      if (!detail) return;
      applyPlaybackTick(detail);
    };

    const onAndroidListeningStats = (evt: Event) => {
      const detail = (evt as CustomEvent<{
        windowDays?: number;
        totalPlays?: number;
        totalListenedMs?: number;
        streakDays?: number;
        topTracks?: import('@/stores/listeningStatsStore').StatTrackRow[];
        topArtists?: import('@/stores/listeningStatsStore').StatArtistRow[];
        recentEvents?: import('@/stores/listeningStatsStore').StatRecentEvent[];
        jumpBackIn?: import('@/stores/listeningStatsStore').StatRecentEvent[];
      }>).detail;
      if (!detail || typeof detail.totalPlays !== 'number') return;
      const curWin = useListeningStatsStore.getState().windowDays;
      if (typeof detail.windowDays === 'number' && detail.windowDays !== curWin) return;
      useListeningStatsStore.setState({
        totalPlays: detail.totalPlays,
        totalListenedMs: detail.totalListenedMs ?? 0,
        streakDays: detail.streakDays ?? useListeningStatsStore.getState().streakDays,
        topTracks: Array.isArray(detail.topTracks) ? detail.topTracks : [],
        topArtists: Array.isArray(detail.topArtists) ? detail.topArtists : [],
        recentEvents: Array.isArray(detail.recentEvents) ? detail.recentEvents : [],
        jumpBackIn: Array.isArray(detail.jumpBackIn)
          ? detail.jumpBackIn
          : Array.isArray(detail.recentEvents)
            ? detail.recentEvents.slice(0, 12)
            : [],
      });
    };

    window.addEventListener('sonora:android-tick', onAndroidTick);
    window.addEventListener('sonora:android-playback', onAndroidPlayback);
    window.addEventListener('sonora:android-listening-stats', onAndroidListeningStats);
    window.addEventListener('sonora:android-full-snapshot', onAndroidFullSnapshot);
    window.addEventListener('sonora:android-download-progress', onAndroidDownloadProgress);
    window.addEventListener('sonora:android-scan-result', onAndroidScan);
    const onAndroidPlaylists = (evt: Event) => {
      const detail = (evt as CustomEvent<{ items?: Array<Record<string, unknown>> }>).detail;
      if (!detail || !Array.isArray(detail.items)) return;
      useLibraryStore.getState().applyNativePlaylists(
        detail.items.map((p) => ({
          id: String(p.id ?? ''),
          name: String(p.name ?? 'Playlist'),
          description: typeof p.description === 'string' ? p.description : '',
          artworkPath: typeof p.artworkPath === 'string' ? p.artworkPath : null,
          trackCount: Number(p.trackCount ?? 0),
          totalDurationMs: Number(p.totalDurationMs ?? 0),
          createdAt: typeof p.createdAt === 'number' ? p.createdAt : undefined,
          updatedAt: typeof p.updatedAt === 'number' ? p.updatedAt : undefined,
        }))
      );
    };

    window.addEventListener('sonora:android-liked-songs', onAndroidLikedSongs);
    window.addEventListener('sonora:android-playlists', onAndroidPlaylists);
    window.addEventListener('sonora:android-pinned-items', onAndroidPinnedItems);
    window.addEventListener('sonora:android-restore-result', onAndroidRestore);

    let unsubVis: (() => void) | undefined;
    if (androidBridge.isAndroid()) {
      const hydrateNow = () => {
        const snap = androidBridge.getFullPlaybackSnapshot();
        if (snap && !isYouTubeTrack(usePlayerStore.getState().currentTrack)) {
          usePlayerStore.getState().hydrateFromNativeSnapshot(snap);
        }
      };
      hydrateNow();
      unsubVis = subscribeAppVisibility((visible) => {
        if (visible) hydrateNow();
      });
    }

    return () => {
      unsubVis?.();
      window.removeEventListener('sonora:android-tick', onAndroidTick);
      window.removeEventListener('sonora:android-playback', onAndroidPlayback);
      window.removeEventListener('sonora:android-listening-stats', onAndroidListeningStats);
      window.removeEventListener('sonora:android-full-snapshot', onAndroidFullSnapshot);
      window.removeEventListener('sonora:android-download-progress', onAndroidDownloadProgress);
      window.removeEventListener('sonora:android-scan-result', onAndroidScan);
      window.removeEventListener('sonora:android-liked-songs', onAndroidLikedSongs);
      window.removeEventListener('sonora:android-playlists', onAndroidPlaylists);
      window.removeEventListener('sonora:android-pinned-items', onAndroidPinnedItems);
      window.removeEventListener('sonora:android-restore-result', onAndroidRestore);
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

  // Poll CPAL device list (desktop), playback clock, and sleep timer (Desktop & Web only; Android pushes natively)
  useEffect(() => {
    if (androidBridge.isAndroid()) return;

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
          if (tauriClient.isDesktop() && !isYouTubeTrack(player.currentTrack)) {
            void tauriClient.audioPause();
          }
        }
      }

      // YouTube IFrame Player emits its own 250ms progress snapshots
      if (isYouTubeTrack(player.currentTrack)) return;

      // On Desktop / Web, if an HTTP/HTTPS stream (Audius / Jamendo / Radio / Podcast / Preview) is playing:
      if (androidBridge.isDesktopStreamActive()) {
        const netSnap = androidBridge.getDesktopStreamSnapshot();
        if (netSnap) {
          player.syncFromBackend({
            positionMs: netSnap.positionMs,
            durationMs: netSnap.durationMs || player.durationMs,
            status: netSnap.playing ? 'playing' : player.status === 'stopped' ? 'stopped' : 'paused',
          });
          if (netSnap.ended) {
            if (player.sleepTimerMode === 'end_of_track') {
              player.setSleepTimerEndOfTrack(false);
              player.stop();
            } else {
              player.nextTrack();
            }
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
          const p = usePlayerStore.getState();
          if (p.sleepTimerMode === 'end_of_track') {
            p.setSleepTimerEndOfTrack(false);
            p.stop();
          } else {
            p.nextTrack();
          }
        }
      });
    }, 350);

    return () => window.clearInterval(interval);
  }, []);
}
