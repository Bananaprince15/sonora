import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Artwork } from '@/components/media/MediaPrimitives';
import { HapticTouchMenuPanel } from '@/components/ui/HapticTouchPreview';
import { androidBridge } from '@/services/androidBridge';
import type { ChartAlbum } from '@/services/homeCharts';
import type { Track } from '@/types/domain';
import { BACK_PRIORITY, useBackHandler } from '@/utils/backHandler';
import { useMotionSafe } from '@/utils/motion';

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
  const motionSafe = useMotionSafe();

  useBackHandler(BACK_PRIORITY.CONTEXT_PREVIEW, Boolean(target), onClose);

  useEffect(() => {
    if (target) {
      androidBridge.triggerHaptic('heavy');
    }
  }, [target]);

  return (
    <AnimatePresence>
      {target && (
        <motion.div
          key="home-ctx-backdrop"
          className="sn-haptic-preview-backdrop sn-home-ctx-backdrop"
          data-haptic-preview="true"
          initial={motionSafe ? { opacity: 0 } : undefined}
          animate={{ opacity: 1 }}
          exit={motionSafe ? { opacity: 0 } : undefined}
          transition={{ duration: 0.16 }}
          onClick={onClose}
        >
          <div
            role="dialog"
            aria-label="Track and album actions"
            className="sn-haptic-preview-stack"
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
              initial={motionSafe ? { opacity: 0, y: -8, scale: 0.94 } : undefined}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={motionSafe ? { opacity: 0, scale: 0.95 } : undefined}
              transition={{ type: 'spring', stiffness: 440, damping: 30 }}
            >
              <HapticTouchMenuPanel
                target={{
                  kind: target.kind,
                  id: target.id,
                  title: target.title,
                  subtitle: target.subtitle,
                  artworkUrl: target.artworkUrl,
                  album: target.album,
                  track: target.track,
                }}
                onClose={onClose}
                onOpenAlbum={onOpenAlbum}
              />
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
