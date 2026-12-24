import { useCallback, useEffect, useState } from 'react';
import { tauriClient } from '@/services/tauriClient';
import type {
  AppInfo,
  ProviderDescriptor,
  SonoraIpcError,
  SystemHealth,
} from '@/types/ipc';

export interface SystemDiagnosticsState {
  isDesktop: boolean;
  loading: boolean;
  appInfo: AppInfo | null;
  health: SystemHealth | null;
  providers: ProviderDescriptor[];
  error: SonoraIpcError | null;
  refresh: () => Promise<void>;
}

export function useSystemDiagnostics(): SystemDiagnosticsState {
  const isDesktop = tauriClient.isDesktop();
  const [loading, setLoading] = useState<boolean>(isDesktop);
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [providers, setProviders] = useState<ProviderDescriptor[]>([]);
  const [error, setError] = useState<SonoraIpcError | null>(null);

  const refresh = useCallback(async () => {
    if (!tauriClient.isDesktop()) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    const [infoRes, healthRes, providersRes] = await Promise.all([
      tauriClient.getAppInfo(),
      tauriClient.getSystemHealth(),
      tauriClient.getProviderRegistry(),
    ]);

    if (infoRes.ok) {
      setAppInfo(infoRes.data);
    } else {
      setError(infoRes.error);
    }

    if (healthRes.ok) {
      setHealth(healthRes.data);
    } else if (!error) {
      setError(healthRes.error);
    }

    if (providersRes.ok) {
      setProviders(providersRes.data);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return {
    isDesktop,
    loading,
    appInfo,
    health,
    providers,
    error,
    refresh,
  };
}
