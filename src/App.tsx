import React, { useEffect } from 'react';
import { MainLayout } from '@/layouts/MainLayout';
import { useThemeStore } from '@/stores/themeStore';

export const App: React.FC = () => {
  const hydrateTheme = useThemeStore((s) => s.hydrate);

  useEffect(() => {
    hydrateTheme();
  }, [hydrateTheme]);

  return <MainLayout />;
};
