import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';
import { useUiStore, type ToastTone } from '@/stores/uiStore';
import { Button } from './Button';

const TONE_ICON: Record<ToastTone, React.ReactNode> = {
  info: <Info size={16} style={{ color: 'var(--status-info)' }} />,
  success: <CheckCircle2 size={16} style={{ color: 'var(--status-success)' }} />,
  warning: <TriangleAlert size={16} style={{ color: 'var(--status-warning)' }} />,
  error: <AlertCircle size={16} style={{ color: 'var(--status-danger)' }} />,
};

export const ToastViewport: React.FC = () => {
  const toasts = useUiStore((s) => s.toasts);
  const dismissToast = useUiStore((s) => s.dismissToast);

  return (
    <div className="sn-toast-viewport" aria-live="polite" aria-relevant="additions">
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            layout
            initial={{ opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ duration: 0.18 }}
            className="sn-toast"
            role="status"
          >
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <span style={{ marginTop: 2, flexShrink: 0 }}>{TONE_ICON[toast.tone]}</span>
              <div>
                <div className="sn-toast__title">{toast.title}</div>
                {toast.description && (
                  <div className="sn-toast__desc">{toast.description}</div>
                )}
              </div>
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Dismiss notification"
              style={{ width: 26, height: 26 }}
              onClick={() => dismissToast(toast.id)}
            >
              <X size={14} />
            </Button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
};
