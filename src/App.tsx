import React, { useEffect } from 'react';
import { MotionConfig } from 'framer-motion';
import { MainLayout } from '@/layouts/MainLayout';
import { useThemeStore } from '@/stores/themeStore';
import { useMotionSafe } from '@/utils/motion';

export const App: React.FC = () => {
  const hydrateTheme = useThemeStore((s) => s.hydrate);
  const motionSafe = useMotionSafe();

  useEffect(() => {
    hydrateTheme();
  }, [hydrateTheme]);

  return (
    <MotionConfig reducedMotion={motionSafe ? 'user' : 'always'}>
      <MainLayout />
    </MotionConfig>
  );
};
