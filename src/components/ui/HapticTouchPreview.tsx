import { useShallow } from 'zustand/react/shallow';
import React, { useEffect, useMemo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Clock,
  Disc3,
  Download,
  Heart,
  ListEnd,
  ListPlus,
  Pin,
} from 'lucide-react';
import { Artwork } from '@/components/media/MediaPrimitives';
import { androidBridge } from '@/services/androidBridge';
import type { ChartAlbum } from '@/services/homeCharts';
import {
  type ContextPreviewTarget,
  useContextPreviewStore,
} from '@/stores/contextPreviewStore';
import { useLibraryOrgStore } from '@/stores/libraryOrgStore';
import { useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { isNewYearThemeActive, useNewYearStore } from '@/stores/newYearStore';
import { useOfflineCacheStore } from '@/stores/offlineCacheStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import type { Track } from '@/types/domain';
import { BACK_PRIORITY, useBackHandler } from '@/utils/backHandler';
import { useMotionSafe } from '@/utils/motion';

function buildTrackFromTarget(target: ContextPreviewTarget): Track {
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
}

export interface HapticMenuActionItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  active?: boolean;
  onSelect: () => void;
}

export const HapticTouchMenuPanel: React.FC<{
  target: ContextPreviewTarget;
  onClose: () => void;
  onOpenAlbum?: (album: ChartAlbum) => void;
  style?: React.CSSProperties;
}> = ({ target, onClose, onOpenAlbum, style }) => {
  const { playNextInQueue, addToQueue } = usePlayerStore(
    useShallow((s) => ({ playNextInQueue: s.playNextInQueue, addToQueue: s.addToQueue }))
  );
  const { isPinned, togglePin } = useLibraryOrgStore();
  const { tracks, toggleLikeTrackRecord } = useLibraryStore();
  const { downloadTrack, isDownloaded } = useOfflineCacheStore();
  const navigate = useNavigationStore((s) => s.navigate);
  const newYear2027Enabled = useUiStore((s) => s.newYear2027Enabled);
  const pushToast = useUiStore((s) => s.pushToast);

  const trackObj = useMemo(() => buildTrackFromTarget(target), [target]);
  const liveTrack = tracks.find((t) => t.id === trackObj.id);
  const liked = Boolean(liveTrack?.liked ?? trackObj.liked);
  const downloaded = Boolean(target.kind === 'song' && isDownloaded(trackObj.id));

  const pinId = target.pinMeta?.id ?? target.album?.collectionId ?? target.id;
  const pinKind = target.pinMeta?.kind ?? (target.album ? 'album' : 'playlist');
  const pinned = isPinned(pinId, pinKind);
  const newYearActive = isNewYearThemeActive(newYear2027Enabled);

  const actions = useMemo<HapticMenuActionItem[]>(() => {
    const items: HapticMenuActionItem[] = [
      {
        id: 'play-next',
        label: 'Play Next',
        icon: <ListEnd size={16} />,
        onSelect: () => {
          androidBridge.triggerHaptic('confirm');
          playNextInQueue(trackObj);
          pushToast({
            tone: 'info',
            iconKind: 'next',
            artworkUrl: target.artworkUrl,
            title: 'Playing Next',
            description: target.title,
          });
          onClose();
        },
      },
      {
        id: 'add-queue',
        label: 'Add to Queue',
        icon: <ListPlus size={16} />,
        onSelect: () => {
          androidBridge.triggerHaptic('confirm');
          addToQueue(trackObj);
          pushToast({
            tone: 'info',
            iconKind: 'queue',
            artworkUrl: target.artworkUrl,
            title: 'Added to Queue',
            description: target.title,
          });
          onClose();
        },
      },
      {
        id: 'like',
        label: liked ? 'Unlike' : 'Like',
        icon: <Heart size={16} fill={liked ? 'currentColor' : 'none'} />,
        active: liked,
        onSelect: () => {
          androidBridge.triggerHaptic(liked ? 'tick' : 'confirm');
          void toggleLikeTrackRecord(trackObj);
          pushToast({
            tone: 'info',
            iconKind: 'like',
            artworkUrl: target.artworkUrl,
            title: liked ? 'Removed from Liked Songs' : 'Added to Liked Songs',
            description: target.title,
          });
          onClose();
        },
      },
      {
        id: 'pin',
        label: pinned ? 'Unpin from Library' : 'Pin to Library',
        icon: <Pin size={16} fill={pinned ? 'currentColor' : 'none'} />,
        active: pinned,
        onSelect: () => {
          const res = togglePin({
            id: pinId,
            kind: pinKind,
            title: target.title,
            subtitle: target.subtitle,
            artworkPath: target.artworkUrl ?? null,
            collectionId: target.pinMeta?.collectionId ?? target.album?.collectionId ?? null,
          });
          androidBridge.triggerHaptic(res.ok ? 'confirm' : 'reject');
          pushToast({
            tone: res.ok ? 'success' : 'warning',
            iconKind: 'pin',
            artworkUrl: target.artworkUrl,
            title: res.ok
              ? res.pinned
                ? `Pinned "${target.title}"`
                : `Unpinned "${target.title}"`
              : (res.message ?? 'Cannot pin more than 6 items'),
          });
          onClose();
        },
      },
    ];

    if (target.kind === 'song' || target.track) {
      items.push({
        id: 'download',
        label: downloaded ? 'Downloaded Offline' : 'Download Offline',
        icon: <Download size={16} />,
        active: downloaded,
        onSelect: () => {
          androidBridge.triggerHaptic('confirm');
          downloadTrack(trackObj);
          pushToast({
            tone: 'info',
            iconKind: 'info',
            artworkUrl: target.artworkUrl,
            title: downloaded ? 'Already Downloaded' : 'Downloading Offline',
            description: target.title,
          });
          onClose();
        },
      });
    }

    const albumTarget = target.album;
    if (albumTarget || (target.track?.albumId && target.kind !== 'album')) {
      items.push({
        id: 'go-album',
        label: 'Go to Album',
        icon: <Disc3 size={16} />,
        onSelect: () => {
          androidBridge.triggerHaptic('tick');
          const handler = onOpenAlbum ?? target.onOpenAlbum;
          onClose();
          if (albumTarget && handler) {
            handler(albumTarget);
          } else if (target.track?.albumId) {
            navigate('album-detail', { entityId: target.track.albumId });
          }
        },
      });
    }

    if (newYearActive) {
      items.push({
        id: 'midnight-drop',
        label: 'Midnight Drop Sync',
        icon: <Clock size={16} style={{ color: '#F5D08A' }} />,
        onSelect: () => {
          androidBridge.triggerHaptic('confirm');
          onClose();
          useNewYearStore.getState().openDropSheet(trackObj);
        },
      });
    }

    return items;
  }, [
    addToQueue,
    downloadTrack,
    downloaded,
    liked,
    navigate,
    newYearActive,
    onClose,
    onOpenAlbum,
    pinId,
    pinKind,
    pinned,
    playNextInQueue,
    pushToast,
    target,
    toggleLikeTrackRecord,
    togglePin,
    trackObj,
  ]);

  return (
    <div
      className="sn-haptic-menu"
      role="menu"
      aria-label="Haptic Touch actions"
      style={style}
      onClick={(e) => e.stopPropagation()}
    >
      {actions.map((item, idx) => (
        <React.Fragment key={item.id}>
          {idx > 0 && <div className="sn-haptic-menu__divider" aria-hidden="true" />}
          <button
            type="button"
            role="menuitem"
            className={`sn-haptic-menu__item ${item.active ? 'sn-haptic-menu__item--active' : ''}`.trim()}
            onClick={item.onSelect}
          >
            <span className="sn-haptic-menu__label">{item.label}</span>
            <span className="sn-haptic-menu__icon" aria-hidden="true">
              {item.icon}
            </span>
          </button>
        </React.Fragment>
      ))}
    </div>
  );
};

export const HapticTouchPreview: React.FC = () => {
  const target = useContextPreviewStore((s) => s.target);
  const closePreview = useContextPreviewStore((s) => s.closePreview);
  const motionSafe = useMotionSafe();

  useBackHandler(BACK_PRIORITY.CONTEXT_PREVIEW, Boolean(target), closePreview);

  useEffect(() => {
    if (target) {
      androidBridge.triggerHaptic('heavy');
    }
  }, [target]);

  const placement = useMemo(() => {
    const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
    const anchorTop = target?.anchorRect?.top ?? vh * 0.34;
    const placeAbove = anchorTop > vh * 0.56;
    return { placeAbove };
  }, [target]);

  return (
    <AnimatePresence>
      {target && (
        <motion.div
          key="haptic-touch-backdrop"
          className="sn-haptic-preview-backdrop"
          data-haptic-preview="true"
          data-menu-placement={placement.placeAbove ? 'above' : 'below'}
          initial={motionSafe ? { opacity: 0 } : undefined}
          animate={{ opacity: 1 }}
          exit={motionSafe ? { opacity: 0 } : undefined}
          transition={{ duration: 0.18 }}
          onClick={closePreview}
        >
          <div
            className={`sn-haptic-preview-stack ${placement.placeAbove ? 'sn-haptic-preview-stack--above' : ''}`.trim()}
            onClick={(e) => e.stopPropagation()}
          >
            <motion.div
              className="sn-haptic-preview-card"
              initial={motionSafe ? { scale: 0.96, opacity: 0.7 } : undefined}
              animate={{ scale: 1.03, opacity: 1 }}
              exit={motionSafe ? { scale: 0.96, opacity: 0 } : undefined}
              transition={{ type: 'spring', stiffness: 420, damping: 28 }}
            >
              <Artwork
                src={target.artworkUrl}
                alt={target.title}
                size={target.kind === 'album' ? 68 : 54}
                fallbackKind={target.kind === 'album' ? 'album' : 'track'}
              />
              <div className="sn-haptic-preview-card__meta">
                <span className="sn-haptic-preview-card__title">{target.title}</span>
                <span className="sn-haptic-preview-card__sub">{target.subtitle}</span>
              </div>
            </motion.div>

            <motion.div
              initial={motionSafe ? { opacity: 0, y: placement.placeAbove ? 10 : -10, scale: 0.94 } : undefined}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={motionSafe ? { opacity: 0, scale: 0.95 } : undefined}
              transition={{ type: 'spring', stiffness: 440, damping: 30 }}
            >
              <HapticTouchMenuPanel target={target} onClose={closePreview} />
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
