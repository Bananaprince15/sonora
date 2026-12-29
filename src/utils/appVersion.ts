import pkg from '../../package.json';
import { androidBridge } from '@/services/androidBridge';

/**
 * Resolves the live application version dynamically without hardcoding fake numbers:
 * 1) Android native `BuildConfig.VERSION_NAME` via WebView bridge
 * 2) Tauri desktop backend `appInfo.version`
 * 3) Build-time `package.json` version
 */
export function getDynamicAppVersion(tauriVersion?: string | null): string {
  try {
    if (androidBridge.isAndroid()) {
      const nativeVer = androidBridge.getDeviceInfo()?.versionName?.trim();
      if (nativeVer) return nativeVer;
    }
  } catch {
    // ignore bridge read failures
  }
  if (tauriVersion && tauriVersion.trim()) {
    return tauriVersion.trim();
  }
  return pkg.version;
}
