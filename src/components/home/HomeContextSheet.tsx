import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Disc3, ListEnd, ListPlus, Pin, X } from 'lucide-react';
import { Artwork } from '@/components/media/MediaPrimitives';
import { triggerLightHaptic } from '@/components/settings/SettingsPrimitives';
import type { ChartAlbum } from '@/services/homeCharts';
import { useLibraryOrgStore } from '@/stores/libraryOrgStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import type { Track } from '@/types/domain';
import { BACK_PRIORITY, useBackHandler } from '@/utils/backHandler';
import { SONORA_SPRING_SHEET, useMotionSafe } from '@/utils/motion';

export interface HomeContextTarget {
  kind: 'album' | 'song';
  id: string;
  title: string;
  subtitle: string;
  artworkUrl?: string | null;
  album?: ChartAlbum | null;
  track?: Track | null;
}

export interface HomeContextSheetProps {
  target: HomeContextTarget | null;
  onClose: () => void;
  onOpenAlbum: (album: ChartAlbum) => void;
}

export const HomeContextSheet: React.FC<HomeContextSheetProps> = ({
  target,
  onClose,
  onOpenAlbum,
}) => {
  const { playNextInQueue, addToQueue } = usePlayerStore();
  const { isPinned, togglePin } = useLibraryOrgStore();
  const pushToast = useUiStore((s) => s.pushToast);
  const motionSafe = useMotionSafe();

  useBackHandler(BACK_PRIORITY.MODAL, Boolean(target), onClose);

  const albumForPin = target?.album ?? null;
  const pinId = albumForPin?.collectionId ?? target?.id ?? '';
  const pinned = Boolean(albumForPin && isPinned(pinId, 'album'));

  const buildQueueTrack = (): Track | null => {
    if (!target) return null;
    if (target.track) return target.track;
    return {
      id: target.id,
      providerId: 'remote_api',
      title: target.title,
      artistName: target.subtitle,
      albumTitle: target.album?.title ?? target.title,
      discNumber: 1,
      durationMs: 0,
      artworkPath: target.artworkUrl ?? null,
      sourceUri: target.id,
      liked: false,
      playCount: 0,
      dateAdded: new Date().toISOString(),
    };
  };

  return (
    <AnimatePresence>
      {target && (
        <motion.div
          key="home-ctx-backdrop"
          className="sn-home-ctx-backdrop"
          initial={motionSafe ? { opacity: 0 } : undefined}
          animate={{ opacity: 1 }}
          exit={motionSafe ? { opacity: 0 } : undefined}
          transition={{ duration: 0.16 }}
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-label="Track and album actions"
            className="sn-home-ctx-sheet"
            initial={motionSafe ? { y: '100%' } : undefined}
            animate={{ y: 0 }}
            exit={motionSafe ? { y: '100%' } : undefined}
            transition={SONORA_SPRING_SHEET}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sn-drawer__grabber" />

            <div className="sn-home-ctx-header">
              <Artwork
                src={target.artworkUrl}
                alt={target.title}
                size={48}
                fallbackKind={target.kind === 'album' ? 'album' : 'track'}
              />
              <div className="sn-home-ctx-header__meta">
                <span className="sn-home-ctx-header__title">{target.title}</span>
                <span className="sn-home-ctx-header__sub">{target.subtitle}</span>
              </div>
              <button
                type="button"
                className="sn-home-ctx-close"
                aria-label="Close actions"
                onClick={onClose}
              >
                <X size={16} />
              </button>
            </div>

            <div className="sn-home-ctx-actions">
              <button
                type="button"
                className="sn-home-ctx-row"
                onClick={() => {
                  const t = buildQueueTrack();
                  if (!t) return;
                  triggerLightHaptic();
                  playNextInQueue(t);
                  pushToast({
                    tone: 'info',
                    iconKind: 'next',
                    artworkUrl: target.artworkUrl,
                    title: 'Playing next',
                    description: target.title,
                  });
                  onClose();
                }}
              >
                <span className="sn-home-ctx-icon">
                  <ListEnd size={17} />
                </span>
                <span>Play Next</span>
              </button>

              <button
                type="button"
                className="sn-home-ctx-row"
                onClick={() => {
                  const t = buildQueueTrack();
                  if (!t) return;
                  triggerLightHaptic();
                  addToQueue(t);
                  pushToast({
                    tone: 'info',
                    iconKind: 'queue',
                    artworkUrl: target.artworkUrl,
                    title: 'Added to Queue',
                    description: target.title,
                  });
                  onClose();
                }}
              >
                <span className="sn-home-ctx-icon">
                  <ListPlus size={17} />
                </span>
                <span>Add to Queue</span>
              </button>

              <button
                type="button"
                className="sn-home-ctx-row"
                onClick={() => {
                  triggerLightHaptic();
                  const pinAlbum = target.album;
                  const res = togglePin({
                    id: pinAlbum?.collectionId ?? target.id,
                    kind: pinAlbum ? 'album' : 'playlist',
                    title: target.title,
                    subtitle: target.subtitle,
                    artworkPath: target.artworkUrl ?? null,
                    collectionId: pinAlbum?.collectionId ?? null,
                  });
                  pushToast({
                    tone: res.ok ? 'success' : 'warning',
                    iconKind: 'pin',
                    artworkUrl: target.artworkUrl,
                    title: res.ok
                      ? res.pinned
                        ? `Pinned "${target.title}"`
                        : `Unpinned "${target.title}"`
                      : (res.message ?? 'Cannot pin'),
                  });
                  onClose();
                }}
              >
                <span className="sn-home-ctx-icon">
                  <Pin size={17} fill={pinned ? 'currentColor' : 'none'} />
                </span>
                <span>{pinned ? 'Unpin from Library' : 'Pin to Library'}</span>
              </button>

              {target.album && (
                <button
                  type="button"
                  className="sn-home-ctx-row"
                  onClick={() => {
                    triggerLightHaptic();
                    const album = target.album!;
                    onClose();
                    onOpenAlbum(album);
                  }}
                >
                  <span className="sn-home-ctx-icon">
                    <Disc3 size={17} />
                  </span>
                  <span>Go to Album</span>
                </button>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
