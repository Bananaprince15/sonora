import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { SonoraLogo } from '@/components/brand/SonoraLogo';
import { useUiStore } from '@/stores/uiStore';

const SPLASH_SESSION_KEY = 'sonora.splash.shown.v1';

/**
 * Subtle startup splash screen displaying the SONORA emblem and
 * required creator attribution ("Created by Banana Prince").
 */
export const SonoraSplashScreen: React.FC = () => {
  const animationsEnabled = useUiStore((s) => s.animationsEnabled);
  const [visible, setVisible] = useState<boolean>(() => {
    if (!animationsEnabled || typeof window === 'undefined') return false;
    try {
      if (window.sessionStorage.getItem(SPLASH_SESSION_KEY) === '1') return false;
      window.sessionStorage.setItem(SPLASH_SESSION_KEY, '1');
      return true;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!visible) return;
    const timer = window.setTimeout(() => setVisible(false), 1150);
    return () => window.clearTimeout(timer);
  }, [visible]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          className="sn-splash"
          role="status"
          aria-label="SONORA Starting"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.28, ease: 'easeOut' }}
          onClick={() => setVisible(false)}
        >
          <div aria-hidden="true" />
          <motion.div
            className="sn-splash__center"
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
          >
            <SonoraLogo size={56} showWordmark={false} />
            <span
              style={{
                fontFamily: 'var(--font-display)',
                fontWeight: 800,
                fontSize: 24,
                letterSpacing: '-0.02em',
                color: '#FFFFFF',
              }}
            >
              SONORA
            </span>
          </motion.div>
          <span className="sn-splash__attribution">Created by Banana Prince</span>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
