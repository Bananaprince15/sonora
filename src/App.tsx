import React, { useEffect } from 'react';
import { MotionConfig } from 'framer-motion';
import { SnowBokehOverlay } from '@/components/mobile/SnowBokehOverlay';
import { MainLayout } from '@/layouts/MainLayout';
import { useThemeStore } from '@/stores/themeStore';
import { useUiStore } from '@/stores/uiStore';
import { useMotionSafe } from '@/utils/motion';

export const App: React.FC = () => {
  const hydrateTheme = useThemeStore((s) => s.hydrate);
  const hydrateAppearance = useUiStore((s) => s.hydrateAppearance);
  const motionSafe = useMotionSafe();

  useEffect(() => {
    hydrateTheme();
    hydrateAppearance();
  }, [hydrateTheme, hydrateAppearance]);

  return (
    <MotionConfig reducedMotion={motionSafe ? 'user' : 'always'}>
      <MainLayout />
      <SnowBokehOverlay />
    </MotionConfig>
  );
};
