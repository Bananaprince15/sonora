import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  CheckCircle2,
  Heart,
  Info,
  ListEnd,
  ListPlus,
  Pin,
  Sparkles,
  TriangleAlert,
  X,
} from 'lucide-react';
import { androidBridge } from '@/services/androidBridge';
import { useUiStore, type ToastIconKind, type ToastTone } from '@/stores/uiStore';
import { resolveArtworkSrc } from '@/utils/artwork';
import { SONORA_SPRING_SNAPPY, useMotionSafe } from '@/utils/motion';

function renderBannerIcon(tone: ToastTone, iconKind?: ToastIconKind): React.ReactNode {
  switch (iconKind) {
    case 'queue':
      return <ListPlus size={15} style={{ color: '#0A84FF' }} />;
    case 'next':
      return <ListEnd size={15} style={{ color: '#0A84FF' }} />;
    case 'like':
      return <Heart size={15} fill="#0A84FF" strokeWidth={0} />;
    case 'pin':
      return <Pin size={15} style={{ color: '#0A84FF' }} />;
    case 'midnight':
      return <Sparkles size={15} style={{ color: '#F5D08A' }} />;
    default:
      break;
  }
  switch (tone) {
    case 'success':
      return <CheckCircle2 size={15} style={{ color: '#30D158' }} />;
    case 'warning':
      return <TriangleAlert size={15} style={{ color: '#FF9F0A' }} />;
    case 'error':
      return <AlertCircle size={15} style={{ color: '#FF453A' }} />;
    default:
      return <Info size={15} style={{ color: '#0A84FF' }} />;
  }
}

/**
 * Floating Top Liquid Glass Status Banner (replaces bulky bottom toast stack).
 * Rapid updates morph cleanly in place using a single banner slot with mini artwork,
 * animated icon, crisp title, optional action button (e.g. Undo), and swipe-up dismiss.
 */
export const ToastViewport: React.FC = () => {
  const toasts = useUiStore((s) => s.toasts);
  const dismissToast = useUiStore((s) => s.dismissToast);
  const motionSafe = useMotionSafe();

  const activeToast = toasts[toasts.length - 1] ?? null;
  const artSrc = activeToast?.artworkUrl ? resolveArtworkSrc(activeToast.artworkUrl, 'thumb') : null;

  return (
    <div
      className="sn-top-banner-viewport"
      data-top-banner-viewport="true"
      aria-live="polite"
      aria-relevant="additions text"
    >
      <AnimatePresence mode="popLayout" initial={false}>
        {activeToast && (
          <motion.div
            key={activeToast.id}
            layout
            drag={motionSafe ? 'y' : false}
            dragConstraints={{ top: -80, bottom: 0 }}
            dragElastic={0.22}
            onDragEnd={(_, info) => {
              if (info.offset.y < -28 || info.velocity.y < -260) {
                dismissToast(activeToast.id);
              }
            }}
            initial={motionSafe ? { opacity: 0, y: -22, scale: 0.94 } : { opacity: 1 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={motionSafe ? { opacity: 0, y: -20, scale: 0.94 } : { opacity: 0 }}
            transition={SONORA_SPRING_SNAPPY}
            className="sn-top-banner"
            data-top-banner="true"
            role="status"
          >
            {artSrc && (
              <img
                src={artSrc}
                alt=""
                className="sn-top-banner__art"
                aria-hidden="true"
              />
            )}
            <motion.span
              key={`${activeToast.id}-icon`}
              className="sn-top-banner__icon"
              initial={motionSafe ? { scale: 0.65, opacity: 0 } : undefined}
              animate={{ scale: 1, opacity: 1 }}
              transition={SONORA_SPRING_SNAPPY}
            >
              {renderBannerIcon(activeToast.tone, activeToast.iconKind)}
            </motion.span>
            <div className="sn-top-banner__copy">
              <div className="sn-top-banner__title">{activeToast.title}</div>
              {activeToast.description && (
                <div className="sn-top-banner__desc">{activeToast.description}</div>
              )}
            </div>
            {activeToast.actionLabel && activeToast.onAction && (
              <button
                type="button"
                className="sn-top-banner__action"
                onClick={() => {
                  androidBridge.haptic();
                  activeToast.onAction?.();
                  dismissToast(activeToast.id);
                }}
              >
                {activeToast.actionLabel}
              </button>
            )}
            <button
              type="button"
              className="sn-top-banner__dismiss"
              aria-label="Dismiss notification"
              onClick={() => dismissToast(activeToast.id)}
            >
              <X size={14} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
