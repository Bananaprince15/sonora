import { getLivePositionNow } from '@/hooks/usePlaybackPosition';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BottomPlayer } from '@/components/layout/BottomPlayer';
import { CreatePlaylistModal } from '@/components/layout/CreatePlaylistModal';
import { LeftSidebar } from '@/components/layout/LeftSidebar';
import { RightSidebar } from '@/components/layout/RightSidebar';
import { TopBar } from '@/components/layout/TopBar';
import { YouTubeStage } from '@/components/media/YouTubeStage';
import { MobileLayout } from '@/components/mobile/MobileLayout';
import { SonoraSplashScreen } from '@/components/mobile/SonoraSplashScreen';
import { ToastViewport } from '@/components/ui';
import { useAudioSync } from '@/hooks/useAudioSync';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { FullscreenPlayerLayout } from '@/layouts/FullscreenPlayerLayout';
import { MiniPlayerLayout } from '@/layouts/MiniPlayerLayout';
import { PageRouter } from '@/pages/PageRouter';
import { androidBridge } from '@/services/androidBridge';
import { tauriClient } from '@/services/tauriClient';
import { useLayoutStore } from '@/stores/layoutStore';
import { toDomainTrack, useLibraryStore } from '@/stores/libraryStore';
import { usePlayerStore } from '@/stores/playerStore';

function detectMobileMode(): boolean {
  if (androidBridge.isAndroid()) return true;
  return typeof window !== 'undefined' && window.innerWidth <= 820;
}

export const MainLayout: React.FC = () => {
  const playerViewMode = useLayoutStore((s) => s.playerViewMode);
  const hydrateAll = useLibraryStore((s) => s.hydrateAll);
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [isMobile, setIsMobile] = useState<boolean>(detectMobileMode);

  useEffect(() => {
    const onResize = () => setIsMobile(detectMobileMode());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const focusSearch = useCallback(() => {
    window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 20);
  }, []);

  useAudioSync();
  useKeyboardShortcuts(focusSearch);

  // Hydrate SQLite library, restore persisted queue & playback position on startup
  useEffect(() => {
    if (!tauriClient.isDesktop()) return;

    void (async () => {
      await hydrateAll();
      const [queueRes, stateRes] = await Promise.all([
        tauriClient.queueLoad(),
        tauriClient.playbackLoadState(),
      ]);

      const player = usePlayerStore.getState();
      if (queueRes.ok && queueRes.data.length > 0) {
        const domainQueue = queueRes.data.map(toDomainTrack);
        const targetId = stateRes.ok ? stateRes.data.currentTrackId : null;
        const startIdx = targetId ? Math.max(0, domainQueue.findIndex((t) => t.id === targetId)) : 0;
        player.setQueue(domainQueue, startIdx, false);
      }

      if (stateRes.ok) {
        const st = stateRes.data;
        player.setVolume(st.volume);
        if (st.muted) player.toggleMute();
        if (st.shuffle && !player.shuffle) player.toggleShuffle();
        player.setPlaybackSpeed(st.playbackSpeed);
        if (st.positionMs > 0) player.seek(st.positionMs);
      }
    })();

    const saveBeforeExit = () => {
      const p = usePlayerStore.getState();
      void tauriClient.playbackSaveState({
        currentTrackId: p.currentTrack?.id ?? null,
        positionMs: getLivePositionNow(),
        volume: p.volume,
        muted: p.muted,
        shuffle: p.shuffle,
        repeatMode: p.repeatMode,
        playbackSpeed: p.playbackSpeed,
      });
      void tauriClient.queueSave(p.queue.map((t) => t.id));
    };

    window.addEventListener('beforeunload', saveBeforeExit);
    const periodic = window.setInterval(saveBeforeExit, 15_000);
    return () => {
      window.removeEventListener('beforeunload', saveBeforeExit);
      window.clearInterval(periodic);
    };
  }, [hydrateAll]);

  return (
    <>
      {isMobile ? (
        <>
          <SonoraSplashScreen />
          <MobileLayout />
          <CreatePlaylistModal
            onCreate={async (payload) => {
              await createPlaylist(payload);
            }}
          />
        </>
      ) : playerViewMode === 'mini' ? (
        <MiniPlayerLayout />
      ) : playerViewMode === 'fullscreen' ? (
        <FullscreenPlayerLayout />
      ) : (
        <div className="sn-shell">
          <div className="sn-shell__body">
            <LeftSidebar />
            <div className="sn-center">
              <TopBar searchInputRef={searchInputRef} />
              <main className="sn-content-scroll" aria-label="Main content">
                <PageRouter />
              </main>
            </div>
            <RightSidebar />
          </div>
          <BottomPlayer />
          <CreatePlaylistModal
            onCreate={async (payload) => {
              await createPlaylist(payload);
            }}
          />
        </div>
      )}
      <YouTubeStage />
      <ToastViewport />
    </>
  );
};
