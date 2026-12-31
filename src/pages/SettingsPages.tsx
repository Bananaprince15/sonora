import { useShallow } from 'zustand/react/shallow';
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  AudioLines,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Copy,
  Download,
  Globe,
  HardDrive,
  Headphones,
  Infinity as InfinityIcon,
  Languages,
  Link2,
  ListMusic,
  LogIn,
  LogOut,
  RefreshCw,
  Repeat,
  Shield,
  Sliders,
  Smartphone,
  Clock,
  Terminal,
  Timer,
  Trash2,
  Upload,
  Usb,
  User,
  UserPlus,
  Volume2,
  Wand2,
  WifiOff,
  X,
} from "lucide-react";
import { SpotifyImportModal } from "@/components/library/SpotifyImportModal";
import { BACK_PRIORITY, useBackHandler } from "@/utils/backHandler";
import { AboutSonoraCard } from "@/components/settings/AboutSonoraCard";
import {
  AnimatedCheckSvg,
  CollapsibleSection,
  SegmentedControl,
  TactileButton,
  TactileSettingRow,
  triggerLightHaptic,
} from "@/components/settings/SettingsPrimitives";
import { Badge, Button, Input, Slider, Switch } from "@/components/ui";
import { useSystemDiagnostics } from "@/hooks/useSystemDiagnostics";
import { androidBridge } from "@/services/androidBridge";
import { onlineTrackToDomain } from "@/services/globalMusic";
import {
  CHART_REGIONS,
  clearHomeChartsCache,
  getHomeChartsCacheBytes,
} from "@/services/homeCharts";
import { LYRICS_LANGUAGES } from "@/services/lyricsTranslationService";
import {
  getPersonalCloudConfig,
  importPlaylistOrStreamFromLink,
  savePersonalCloudConfig,
  testPersonalCloudConnection,
} from "@/services/personalCloud";
import {
  getBackupServerUrls,
  getConfiguredServerUrl,
  saveBackupServerUrls,
  saveConfiguredServerUrl,
  testRemoteServerConnection,
  type RemoteServerCheck,
} from "@/services/remoteApi";
import { tauriClient } from "@/services/tauriClient";
import { useLibraryOrgStore } from "@/stores/libraryOrgStore";
import { useLibraryStore } from "@/stores/libraryStore";
import { useNavigationStore } from "@/stores/navigationStore";
import { isNewYearThemeActive, useNewYearStore } from "@/stores/newYearStore";
import { useOfflineCacheStore } from "@/stores/offlineCacheStore";
import { usePlayerStore } from "@/stores/playerStore";
import { type ChartRegion, type LiquidGlassStyle, useUiStore } from "@/stores/uiStore";
import type { AppRoute } from "@/types/domain";
import { getDynamicAppVersion } from "@/utils/appVersion";
import { SONORA_SPRING_SHEET, useMotionSafe } from "@/utils/motion";

const SETTINGS_TABS: { route: AppRoute; label: string }[] = [
  { route: "settings-general", label: "General" },
  { route: "settings-audio", label: "Audio" },
  { route: "settings-privacy", label: "Privacy" },
  { route: "settings-account", label: "Account" },
];

const CODEC_PREF_OPTIONS: readonly { value: "opus" | "aac"; label: string }[] =
  [
    { value: "opus", label: "Opus 48 kHz" },
    { value: "aac", label: "AAC" },
  ];

const CACHE_CAP_OPTIONS: readonly {
  value: "500" | "1024" | "2048" | "4096";
  label: string;
}[] = [
  { value: "500", label: "500 MB" },
  { value: "1024", label: "1 GB" },
  { value: "2048", label: "2 GB" },
  { value: "4096", label: "4 GB" },
];

function formatBytesMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0.0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb < 0.1) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${mb.toFixed(1)} MB`;
}

const SettingsNavBar: React.FC<{ active: AppRoute }> = ({ active }) => {
  const navigate = useNavigationStore((s) => s.navigate);
  return (
    <div
      className="sn-settings-nav"
      role="navigation"
      aria-label="Settings sections"
    >
      {SETTINGS_TABS.map((t) => (
        <button
          key={t.route}
          type="button"
          className={`sn-chip ${active === t.route ? "sn-chip--active" : ""}`.trim()}
          onClick={() => {
            triggerLightHaptic();
            navigate(t.route);
          }}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
};

type SavePhase = "idle" | "saving" | "saved";
type TestPhase = "idle" | "testing" | "online" | "failed";
type ClearCachePhase = "idle" | "clearing" | "cleared";

export const GeneralSettingsPage: React.FC = () => {
  const navigate = useNavigationStore((s) => s.navigate);
  const motionSafe = useMotionSafe();
  const {
    chartRegion,
    hideDjRemixes,
    newYear2027Enabled,
    lyricsTargetLang,
    autoplaySimilar,
    gyroTiltEnabled,
    liteMode,
    offlineMode,
    autoDownloadLikedWifi,
    deviceEqAutoSwitch,
    liquidGlassStyle,
    updateUiPrefs,
    pushToast,
  } = useUiStore();
  const { normalizationEnabled, setNormalizationEnabled, gaplessEnabled, setGaplessEnabled, skipSilenceEnabled, setSkipSilenceEnabled, crossfadeMs, setCrossfadeMs, eqEnabled, eqPresetName, eqBandsDb, bassBoostDb, limiterActive, audioQualityLabel, setQueue } = usePlayerStore(
    useShallow((s) => ({ normalizationEnabled: s.normalizationEnabled, setNormalizationEnabled: s.setNormalizationEnabled, gaplessEnabled: s.gaplessEnabled, setGaplessEnabled: s.setGaplessEnabled, skipSilenceEnabled: s.skipSilenceEnabled, setSkipSilenceEnabled: s.setSkipSilenceEnabled, crossfadeMs: s.crossfadeMs, setCrossfadeMs: s.setCrossfadeMs, eqEnabled: s.eqEnabled, eqPresetName: s.eqPresetName, eqBandsDb: s.eqBandsDb, bassBoostDb: s.bassBoostDb, limiterActive: s.limiterActive, audioQualityLabel: s.audioQualityLabel, setQueue: s.setQueue }))
  );
  const { currentUser, playlists, likedSongs } = useLibraryStore();
  const folders = useLibraryOrgStore((s) => s.folders);
  const {
    items: offlineItems,
    totalBytes: offlineStoreBytes,
    hydrate: hydrateOffline,
  } = useOfflineCacheStore();

  const nativeAdv = androidBridge.isAndroid()
    ? androidBridge.getAudioAdvancedPrefs()
    : null;
  const nativeCloud = androidBridge.isAndroid()
    ? androidBridge.getOpenSubsonicConfig()
    : null;
  const initialCloud = getPersonalCloudConfig();
  const [codecPref, setCodecPref] = useState<"opus" | "aac">(
    () => nativeAdv?.codecPref ?? androidBridge.getAudioCodecPreference(),
  );
  const [usbBitPerfectEnabled, setUsbBitPerfectEnabled] = useState<boolean>(
    () => Boolean(nativeAdv?.usbBitPerfectEnabled),
  );
  const sdkInt =
    nativeAdv?.sdkInt ??
    (androidBridge.isAndroid()
      ? (androidBridge.getDeviceInfo()?.sdkInt ?? 0)
      : 0);

  const [apiServerUrl, setApiServerUrl] = useState(() =>
    getConfiguredServerUrl(),
  );
  const [savedServerUrl, setSavedServerUrl] = useState(() =>
    getConfiguredServerUrl(),
  );
  const [playbackMode, setPlaybackMode] = useState<"on_device" | "remote">(() =>
    androidBridge.getPlaybackMode(),
  );
  const [diagRunning, setDiagRunning] = useState(false);
  const [diagResult, setDiagResult] = useState<{
    ok: boolean;
    activeMode: string;
    newPipeStatus: string;
    topMimeType?: string | null;
    topBitrateKbps?: number | null;
    httpProbeStatus?: number | null;
    error?: string | null;
  } | null>(null);
  const [backupServers, setBackupServers] = useState<string[]>(() =>
    getBackupServerUrls(),
  );
  const [newBackupUrl, setNewBackupUrl] = useState("");

  const handleRunDiagnostics = () => {
    triggerLightHaptic();
    if (!androidBridge.isAndroid()) {
      setDiagResult({
        ok: false,
        activeMode: "Desktop / Web",
        newPipeStatus: "On-device NewPipeExtractor runs on Android only.",
        error: null,
      });
      return;
    }
    const requestId = `diag-${Date.now()}`;
    setDiagRunning(true);
    setDiagResult(null);
    const cleanup = () => {
      window.removeEventListener(
        "sonora:android-playback-diagnostics",
        onEvent,
      );
      window.clearTimeout(timer);
    };
    const onEvent = (evt: Event) => {
      const detail = (evt as CustomEvent<Record<string, unknown>>).detail;
      if (!detail || detail.requestId !== requestId) return;
      cleanup();
      setDiagRunning(false);
      setDiagResult({
        ok: Boolean(detail.ok),
        activeMode: String(detail.activeMode ?? "On-Device"),
        newPipeStatus: String(detail.newPipeStatus ?? "Unknown"),
        topMimeType:
          typeof detail.topMimeType === "string" ? detail.topMimeType : null,
        topBitrateKbps:
          typeof detail.topBitrateKbps === "number"
            ? detail.topBitrateKbps
            : null,
        httpProbeStatus:
          typeof detail.httpProbeStatus === "number"
            ? detail.httpProbeStatus
            : null,
        error: typeof detail.error === "string" ? detail.error : null,
      });
    };
    const timer = window.setTimeout(() => {
      cleanup();
      setDiagRunning(false);
      setDiagResult({
        ok: false,
        activeMode: playbackMode === "remote" ? "Remote Server" : "On-Device",
        newPipeStatus: "Timed out after 25s",
        error: "Timed out waiting for native self-test",
      });
    }, 25_000);
    window.addEventListener("sonora:android-playback-diagnostics", onEvent);
    const sent = androidBridge.runPlaybackDiagnostics(requestId);
    if (!sent) {
      cleanup();
      setDiagRunning(false);
      setDiagResult({
        ok: false,
        activeMode: playbackMode === "remote" ? "Remote Server" : "On-Device",
        newPipeStatus: "Bridge method unavailable",
        error: "runPlaybackDiagnostics missing on native bridge",
      });
    }
  };

  // Morphing button states
  const [savePhase, setSavePhase] = useState<SavePhase>("idle");
  const [testPhase, setTestPhase] = useState<TestPhase>("idle");
  const [testElapsedMs, setTestElapsedMs] = useState<number | null>(null);
  const [testShake, setTestShake] = useState(false);
  const [serverTestResult, setServerTestResult] = useState<{
    ok: boolean;
    message: string;
    checks?: RemoteServerCheck[];
  } | null>(null);

  const [cloudPanelOpen, setCloudPanelOpen] = useState(false);
  const [cloudUrl, setCloudUrl] = useState(
    nativeCloud?.serverUrl || initialCloud.serverUrl,
  );
  const [cloudUser, setCloudUser] = useState(
    nativeCloud?.username || initialCloud.username,
  );
  const [cloudPass, setCloudPass] = useState(
    nativeCloud?.password || initialCloud.passwordOrToken,
  );
  const [cloudEnabled, setCloudEnabled] = useState(
    Boolean(nativeCloud?.enabled || initialCloud.enabled),
  );
  const [cloudPreferFirst, setCloudPreferFirst] = useState<boolean>(
    nativeCloud?.preferCloudFirst ?? true,
  );
  const [testingCloud, setTestingCloud] = useState(false);
  const [cloudTestOnlyBusy, setCloudTestOnlyBusy] = useState(false);
  const [cloudTestMsg, setCloudTestMsg] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [remotePanelOpen, setRemotePanelOpen] = useState(false);
  const [langPanelOpen, setLangPanelOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [spotifyImportOpen, setSpotifyImportOpen] = useState(false);
  const [clearAllConfirmOpen, setClearAllConfirmOpen] = useState(false);

  useBackHandler(BACK_PRIORITY.MODAL, inspectorOpen, () => setInspectorOpen(false));
  useBackHandler(BACK_PRIORITY.MODAL, clearAllConfirmOpen, () => setClearAllConfirmOpen(false));
  useBackHandler(BACK_PRIORITY.SUBSCREEN, advancedOpen, () => setAdvancedOpen(false));
  const [inspectorLogs, setInspectorLogs] = useState<
    ReturnType<typeof androidBridge.getPlaybackLogs>
  >([]);

  const [linkPanelOpen, setLinkPanelOpen] = useState(false);
  const [playlistLink, setPlaylistLink] = useState("");
  const [importingLink, setImportingLink] = useState(false);

  const [clearCachePhase, setClearCachePhase] =
    useState<ClearCachePhase>("idle");
  const [clearStreamPhase, setClearStreamPhase] =
    useState<ClearCachePhase>("idle");
  const [exportPhase, setExportPhase] = useState<"idle" | "busy" | "done">(
    "idle",
  );
  const [importPhase, setImportPhase] = useState<"idle" | "busy" | "done">(
    "idle",
  );
  const [cacheBytes, setCacheBytes] = useState(0);
  const [streamCacheBytes, setStreamCacheBytes] = useState(0);
  const [offlineCacheBytes, setOfflineCacheBytes] = useState(0);
  const [lyricsCacheBytes, setLyricsCacheBytes] = useState(0);
  const [nativeOfflineCount, setNativeOfflineCount] = useState(0);
  const [cacheCapMb, setCacheCapMb] = useState<number>(() =>
    androidBridge.isAndroid() ? androidBridge.getAudioCacheCapMb() : 2048,
  );
  const importFileInputRef = useRef<HTMLInputElement | null>(null);

  const timersRef = useRef<number[]>([]);
  const schedule = (fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timersRef.current.push(id);
    return id;
  };

  useEffect(() => {
    return () => {
      timersRef.current.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  const refreshInspectorLogs = () => {
    setInspectorLogs(androidBridge.getPlaybackLogs());
  };

  useEffect(() => {
    if (inspectorOpen) refreshInspectorLogs();
  }, [inspectorOpen]);

  const refreshCacheUsage = () => {
    const chartBytes = getHomeChartsCacheBytes();
    const native = androidBridge.isAndroid()
      ? androidBridge.getCacheSummary()
      : null;
    if (native) {
      const total =
        native.streamCacheBytes +
        native.offlineBytes +
        native.lyricsBytes +
        chartBytes;
      setStreamCacheBytes(native.streamCacheBytes);
      setOfflineCacheBytes(native.offlineBytes);
      setLyricsCacheBytes(native.lyricsBytes + chartBytes);
      setNativeOfflineCount(native.offlineCount);
      setCacheBytes(total);
      setCacheCapMb(native.cacheCapMb > 0 ? native.cacheCapMb : 2048);
    } else {
      setStreamCacheBytes(0);
      setOfflineCacheBytes(offlineStoreBytes);
      setLyricsCacheBytes(chartBytes);
      setNativeOfflineCount(offlineItems.length);
      setCacheBytes(offlineStoreBytes + chartBytes);
    }
  };

  useEffect(() => {
    refreshCacheUsage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offlineStoreBytes, offlineItems.length]);

  const handleSaveServerUrl = () => {
    if (savePhase === "saving") return;
    setSavePhase("saving");
    const saved = saveConfiguredServerUrl(apiServerUrl);
    setApiServerUrl(saved);
    setSavedServerUrl(saved);
    setServerTestResult(null);
    setTestPhase("idle");
    setTestElapsedMs(null);
    schedule(() => {
      setSavePhase("saved");
      pushToast({
        tone: saved ? "success" : "info",
        title: saved ? "Primary Server URL saved" : "Server URL cleared",
        description:
          saved || "Enter a host or URL to enable official track streaming.",
      });
      schedule(() => setSavePhase("idle"), 1800);
    }, 240);
  };

  const handleAddBackupServer = () => {
    const trimmed = newBackupUrl.trim();
    if (!trimmed) return;
    const next = saveBackupServerUrls([...backupServers, trimmed]);
    setBackupServers(next);
    setNewBackupUrl("");
    setServerTestResult(null);
    pushToast({
      tone: "success",
      title: "Backup server added",
      description: next[next.length - 1],
    });
  };

  const handleRemoveBackupServer = (urlToRemove: string) => {
    const next = saveBackupServerUrls(
      backupServers.filter((u) => u !== urlToRemove),
    );
    setBackupServers(next);
    setServerTestResult(null);
  };

  const handleTestServerConnection = async () => {
    if (testPhase === "testing") return;
    setTestPhase("testing");
    setTestShake(false);
    setServerTestResult(null);
    const startMs =
      typeof performance !== "undefined" ? performance.now() : Date.now();
    try {
      const res = await testRemoteServerConnection();
      const elapsed =
        typeof res.elapsedMs === "number" && res.elapsedMs > 0
          ? Math.round(res.elapsedMs)
          : Math.max(
              1,
              Math.round(
                (typeof performance !== "undefined"
                  ? performance.now()
                  : Date.now()) - startMs,
              ),
            );
      setTestElapsedMs(elapsed);
      setServerTestResult(res);
      if (res.ok) {
        setTestPhase("online");
      } else {
        setTestPhase("failed");
        setTestShake(true);
        schedule(() => setTestShake(false), 400);
      }
    } catch (err) {
      setServerTestResult({
        ok: false,
        message: err instanceof Error ? err.message : "Connection test failed.",
      });
      setTestPhase("failed");
      setTestShake(true);
      schedule(() => setTestShake(false), 400);
    }
  };

  const runOpenSubsonicProbe = async (cfg: {
    serverUrl: string;
    username: string;
    password: string;
  }) => {
    if (androidBridge.isAndroid()) {
      return await new Promise<{ ok: boolean; message: string }>((resolve) => {
        const reqId = `os-${Date.now()}`;
        const cleanup = () => {
          window.removeEventListener("sonora:android-opensubsonic-test", onEvt);
          window.clearTimeout(timer);
        };
        const onEvt = (evt: Event) => {
          const d = (
            evt as CustomEvent<{
              requestId?: string;
              ok?: boolean;
              message?: string;
            }>
          ).detail;
          if (!d || d.requestId !== reqId) return;
          cleanup();
          resolve({
            ok: Boolean(d.ok),
            message: String(d.message ?? (d.ok ? "Connected" : "Failed")),
          });
        };
        const timer = window.setTimeout(() => {
          cleanup();
          resolve({ ok: false, message: "Timed out after 15s" });
        }, 15_000);
        window.addEventListener("sonora:android-opensubsonic-test", onEvt);
        const sent = androidBridge.testOpenSubsonicConnection(reqId, cfg);
        if (!sent) {
          cleanup();
          resolve({
            ok: false,
            message: "Native OpenSubsonic bridge unavailable",
          });
        }
      });
    }
    return await testPersonalCloudConnection({
      enabled: Boolean(cfg.serverUrl && cfg.username),
      serverUrl: cfg.serverUrl,
      username: cfg.username,
      passwordOrToken: cfg.password,
    });
  };

  const handleTestCloudOnly = async () => {
    if (!cloudUrl.trim()) return;
    setCloudTestOnlyBusy(true);
    setCloudTestMsg(null);
    try {
      const res = await runOpenSubsonicProbe({
        serverUrl: cloudUrl.trim(),
        username: cloudUser.trim(),
        password: cloudPass,
      });
      setCloudTestMsg({ ok: res.ok, text: res.message });
    } finally {
      setCloudTestOnlyBusy(false);
    }
  };

  const handleSaveCloud = async () => {
    setTestingCloud(true);
    setCloudTestMsg(null);
    try {
      const cleanUrl = cloudUrl.trim();
      const cleanUser = cloudUser.trim();
      const res = await runOpenSubsonicProbe({
        serverUrl: cleanUrl,
        username: cleanUser,
        password: cloudPass,
      });
      const ok = res.ok && Boolean(cleanUrl && cleanUser);
      setCloudEnabled(ok);
      setCloudTestMsg({ ok: res.ok, text: res.message });
      savePersonalCloudConfig({
        enabled: ok,
        serverUrl: cleanUrl,
        username: cleanUser,
        passwordOrToken: cloudPass,
      });
      if (androidBridge.isAndroid()) {
        androidBridge.saveOpenSubsonicConfig({
          serverUrl: cleanUrl,
          username: cleanUser,
          password: cloudPass,
          enabled: ok,
          preferCloudFirst: cloudPreferFirst,
        });
      }
      if (ok) {
        pushToast({
          tone: "success",
          title: "Personal Hi-Fi Cloud connected",
          description: cleanUrl,
        });
      } else {
        pushToast({
          tone: "warning",
          title: "Connection failed",
          description: res.message,
        });
      }
    } finally {
      setTestingCloud(false);
    }
  };

  const handleImportPlaylistLink = async () => {
    if (!playlistLink.trim()) return;
    setImportingLink(true);
    try {
      const res = await importPlaylistOrStreamFromLink(playlistLink);
      if (res.ok && res.tracks.length > 0) {
        setQueue(res.tracks.map(onlineTrackToDomain), 0, true);
        pushToast({ tone: "success", title: res.message });
        setPlaylistLink("");
        setLinkPanelOpen(false);
      } else {
        pushToast({
          tone: "warning",
          title: "Import failed",
          description: res.message,
        });
      }
    } finally {
      setImportingLink(false);
    }
  };

  const handleClearStreamCache = () => {
    if (clearStreamPhase === "clearing") return;
    setClearStreamPhase("clearing");
    if (androidBridge.isAndroid()) {
      androidBridge.clearAudioStreamCache();
    }
    schedule(() => {
      refreshCacheUsage();
      setClearStreamPhase("cleared");
      pushToast({ tone: "success", title: "Audio stream cache cleared" });
      schedule(() => setClearStreamPhase("idle"), 1800);
    }, 240);
  };

  const handleClearCache = () => {
    if (clearCachePhase === "clearing") return;
    setClearCachePhase("clearing");
    try {
      clearHomeChartsCache();
      window.sessionStorage.clear();
    } catch {
      // ignore
    }
    if (androidBridge.isAndroid()) {
      androidBridge.clearAppCache();
      hydrateOffline();
    }
    schedule(() => {
      refreshCacheUsage();
      setClearCachePhase("cleared");
      pushToast({ tone: "success", title: "Cache cleared" });
      schedule(() => setClearCachePhase("idle"), 1800);
    }, 260);
  };

  const handleExportLibraryBackup = () => {
    triggerLightHaptic();
    const frontendState = {
      playlists,
      folders,
      eq: {
        eqEnabled,
        eqPresetName,
        eqBandsDb,
        bassBoostDb,
      },
      chartRegion,
      lyricsTargetLang,
    };

    if (androidBridge.isAndroid()) {
      const reqId = `exp-${Date.now()}`;
      setExportPhase("busy");
      const cleanup = () => {
        window.removeEventListener("sonora:android-backup-result", onDone);
      };
      const onDone = (evt: Event) => {
        const d = (
          evt as CustomEvent<{
            requestId?: string;
            ok?: boolean;
            cancelled?: boolean;
            likedCount?: number;
            pinnedCount?: number;
            historyCount?: number;
            error?: string;
          }>
        ).detail;
        if (!d || d.requestId !== reqId) return;
        cleanup();
        if (d.cancelled) {
          setExportPhase("idle");
          return;
        }
        if (d.ok) {
          setExportPhase("done");
          pushToast({
            tone: "success",
            title: "Library backup exported",
            description: `${d.likedCount ?? 0} liked · ${d.pinnedCount ?? 0} pinned · ${d.historyCount ?? 0} plays`,
          });
          schedule(() => setExportPhase("idle"), 1800);
        } else {
          setExportPhase("idle");
          pushToast({
            tone: "error",
            title: "Export failed",
            description: d.error ?? "Could not save backup.",
          });
        }
      };
      window.addEventListener("sonora:android-backup-result", onDone);
      const sent = androidBridge.exportLibraryBackup(reqId, frontendState);
      if (!sent) {
        cleanup();
        setExportPhase("idle");
        pushToast({ tone: "warning", title: "Native backup unavailable" });
      }
      return;
    }

    try {
      const dateStr = new Date().toISOString().slice(0, 10);
      const payload = JSON.stringify(
        { schema: "sonora-backup-v1", exportedAt: Date.now(), frontendState },
        null,
        2,
      );
      const blob = new Blob([payload], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `sonora-backup-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setExportPhase("done");
      pushToast({
        tone: "success",
        title: `Exported sonora-backup-${dateStr}.json`,
      });
      schedule(() => setExportPhase("idle"), 1800);
    } catch {
      pushToast({ tone: "warning", title: "Export failed on this browser" });
    }
  };

  const handleImportLibraryBackup = () => {
    triggerLightHaptic();
    if (androidBridge.isAndroid()) {
      const reqId = `imp-${Date.now()}`;
      setImportPhase("busy");
      const onDone = (evt: Event) => {
        const d = (
          evt as CustomEvent<{
            requestId?: string;
            ok?: boolean;
            cancelled?: boolean;
          }>
        ).detail;
        if (!d || d.requestId !== reqId) return;
        window.removeEventListener("sonora:android-restore-result", onDone);
        if (d.ok) {
          setImportPhase("done");
          schedule(() => setImportPhase("idle"), 1800);
        } else {
          setImportPhase("idle");
        }
      };
      window.addEventListener("sonora:android-restore-result", onDone);
      const sent = androidBridge.importLibraryBackup(reqId);
      if (!sent) {
        window.removeEventListener("sonora:android-restore-result", onDone);
        setImportPhase("idle");
      }
      return;
    }
    importFileInputRef.current?.click();
  };

  const handleWebBackupFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as {
        frontendState?: Record<string, unknown>;
      };
      const fe = parsed.frontendState ?? {};
      if (fe.eq && typeof fe.eq === "object") {
        const eqObj = fe.eq as Record<string, unknown>;
        usePlayerStore.getState().setEqState({
          eqEnabled: Boolean(eqObj.eqEnabled),
          eqPresetName:
            typeof eqObj.eqPresetName === "string"
              ? eqObj.eqPresetName
              : "Custom",
          eqBandsDb: Array.isArray(eqObj.eqBandsDb)
            ? eqObj.eqBandsDb.map((v) => Number(v) || 0)
            : undefined,
          bassBoostDb:
            typeof eqObj.bassBoostDb === "number"
              ? eqObj.bassBoostDb
              : undefined,
        });
      }
      if (
        typeof fe.chartRegion === "string" ||
        typeof fe.lyricsTargetLang === "string"
      ) {
        updateUiPrefs({
          ...(typeof fe.chartRegion === "string"
            ? { chartRegion: fe.chartRegion as ChartRegion }
            : {}),
          ...(typeof fe.lyricsTargetLang === "string"
            ? { lyricsTargetLang: fe.lyricsTargetLang }
            : {}),
        });
      }
      setImportPhase("done");
      pushToast({ tone: "success", title: "Backup settings merged safely" });
      schedule(() => setImportPhase("idle"), 1800);
    } catch {
      pushToast({ tone: "error", title: "Invalid backup JSON file" });
    }
  };

  const sectionAnim = (index: number) =>
    motionSafe
      ? {
          initial: { opacity: 0, y: 12 },
          animate: { opacity: 1, y: 0 },
          transition: {
            duration: 0.28,
            delay: index * 0.035,
            ease: [0.22, 1, 0.36, 1] as const,
          },
        }
      : {};

  const statusDotClass =
    testPhase === "online"
      ? "sn-status-dot sn-status-dot--online"
      : testPhase === "testing"
        ? "sn-status-dot sn-status-dot--testing"
        : testPhase === "failed"
          ? "sn-status-dot sn-status-dot--failed"
          : savedServerUrl
            ? "sn-status-dot sn-status-dot--online"
            : "sn-status-dot";

  const capBytes = Math.max(500, cacheCapMb) * 1024 * 1024;
  const cacheCapLabel =
    cacheCapMb >= 1024 ? `${cacheCapMb / 1024} GB` : `${cacheCapMb} MB`;
  const audioSegPct =
    streamCacheBytes > 0 ? Math.max(3, (streamCacheBytes / capBytes) * 100) : 0;
  const offlineSegPct =
    offlineCacheBytes > 0
      ? Math.max(3, (offlineCacheBytes / capBytes) * 100)
      : 0;
  const lyricsSegPct =
    lyricsCacheBytes > 0 ? Math.max(2, (lyricsCacheBytes / capBytes) * 100) : 0;
  const summaryAudioLabel =
    audioQualityLabel && audioQualityLabel.trim()
      ? audioQualityLabel
          .split("·")
          .slice(0, 2)
          .map((s) => s.trim())
          .join(" · ")
      : codecPref === "opus"
        ? "Opus · 48 kHz"
        : "AAC · 44.1 kHz";
  const currentLangMeta =
    LYRICS_LANGUAGES.find((l) => l.code === (lyricsTargetLang || "en")) ??
    LYRICS_LANGUAGES[0];

  return (
    <div className="sn-oled-page">
      <div className="sn-settings-col" style={{ gap: 22 }}>
        <h1
          className="sn-oled-display-title"
          style={{ letterSpacing: "-0.03em" }}
        >
          Settings
        </h1>

        {/* Top Live Engine Summary Bento Card */}
        <motion.section
          className="sn-settings-bento"
          data-settings-summary-bento="true"
          aria-label="Live engine summary"
          {...sectionAnim(0)}
        >
          <div className="sn-settings-bento__cell">
            <span className="sn-settings-bento__label">Audio</span>
            <span className="sn-settings-bento__value sn-tabular">
              {summaryAudioLabel}
            </span>
          </div>
          <div className="sn-settings-bento__divider" aria-hidden="true" />
          <div className="sn-settings-bento__cell">
            <span className="sn-settings-bento__label">Cache</span>
            <span className="sn-settings-bento__value sn-tabular">
              {formatBytesMb(cacheBytes)} / {cacheCapLabel}
            </span>
          </div>
          <div className="sn-settings-bento__divider" aria-hidden="true" />
          <div className="sn-settings-bento__cell">
            <span className="sn-settings-bento__label">Library</span>
            <span className="sn-settings-bento__value sn-tabular">
              {likedSongs.length} Liked · {nativeOfflineCount} Offline
            </span>
          </div>
        </motion.section>

        {/* 1. AUDIO & PLAYBACK */}
        <motion.div className="sn-ios-group" {...sectionAnim(1)}>
          <span className="sn-ios-group__label sn-ios-group__label--eyebrow">
            AUDIO &amp; PLAYBACK
          </span>
          <section className="sn-ios-card sn-ios-card--glass">
            <div className="sn-ios-row sn-ios-row--col">
              <div
                style={{
                  width: "100%",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <span className="sn-settings-badge-blue sn-settings-badge--sm">
                    <AudioLines size={15} />
                  </span>
                  <span className="sn-ios-row__title">
                    Audio Codec Preference
                  </span>
                </div>
                <span className="sn-ios-row__desc sn-tabular">
                  {codecPref === "opus" ? "Opus 48 kHz" : "AAC"}
                </span>
              </div>
              <SegmentedControl<"opus" | "aac">
                ariaLabel="Audio codec preference"
                options={CODEC_PREF_OPTIONS}
                value={codecPref}
                onChange={(pref) => {
                  triggerLightHaptic();
                  setCodecPref(pref);
                  androidBridge.setAudioCodecPreference(pref);
                  pushToast({
                    tone: "info",
                    title:
                      pref === "opus"
                        ? "Opus 48 kHz preferred"
                        : "AAC compatibility preferred",
                  });
                }}
              />
            </div>

            <TactileSettingRow onClick={() => navigate("equalizer")}>
              <span className="sn-settings-badge-blue sn-settings-badge--sm">
                <Sliders size={15} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">
                  10-Band Equalizer &amp; Limiter
                </span>
                <span className="sn-ios-row__desc sn-tabular">
                  {eqPresetName} ·{" "}
                  {eqEnabled || limiterActive ? "Limiter On" : "Limiter Ready"}
                </span>
              </div>
              <ChevronRight size={17} className="sn-ios-row__chevron" />
            </TactileSettingRow>

            <div className="sn-ios-row sn-ios-row--col">
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  width: "100%",
                }}
              >
                <span className="sn-settings-badge-neutral sn-settings-badge--sm">
                  <Repeat size={15} />
                </span>
                <div className="sn-ios-row__body">
                  <span className="sn-ios-row__title">Crossfade / AutoMix</span>
                  <span className="sn-ios-row__desc">
                    Smooth equal-power transition between tracks.
                  </span>
                </div>
                <span
                  className="sn-ios-row__value sn-tabular"
                  style={{ color: "#0A84FF", fontWeight: 600 }}
                >
                  {crossfadeMs === 0
                    ? "Gapless"
                    : `${Math.round(crossfadeMs / 1000)}s`}
                </span>
              </div>
              <div style={{ paddingTop: 4, width: "100%" }}>
                <Slider
                  label="Crossfade / AutoMix"
                  min={0}
                  max={12000}
                  step={1000}
                  value={crossfadeMs}
                  formatValue={(v) =>
                    v === 0 ? "0s" : `${Math.round(v / 1000)}s`
                  }
                  onChange={(val) => {
                    if (val !== crossfadeMs) triggerLightHaptic();
                    setCrossfadeMs(val);
                  }}
                />
              </div>
            </div>

            <div className="sn-ios-row">
              <span className="sn-settings-badge-blue sn-settings-badge--sm">
                <Volume2 size={15} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Volume Normalization</span>
                <span className="sn-ios-row__desc">
                  Negative-only -14 LUFS leveling with zero clipping.
                </span>
              </div>
              <Switch
                label=""
                checked={normalizationEnabled}
                onChange={setNormalizationEnabled}
              />
            </div>

            <div className="sn-ios-row">
              <span className="sn-settings-badge-neutral sn-settings-badge--sm">
                <AudioLines size={15} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Gapless Playback</span>
                <span className="sn-ios-row__desc">
                  Seamless transitions on studio albums and live records.
                </span>
              </div>
              <Switch
                label=""
                checked={gaplessEnabled}
                onChange={setGaplessEnabled}
              />
            </div>

            <div className="sn-ios-row">
              <span className="sn-settings-badge-neutral sn-settings-badge--sm">
                <Timer size={15} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Trim Dead Silence</span>
                <span className="sn-ios-row__desc">
                  Skips digital silence on playlists &amp; podcasts.
                </span>
              </div>
              <Switch
                label=""
                checked={skipSilenceEnabled}
                onChange={setSkipSilenceEnabled}
              />
            </div>

            <div className="sn-ios-row">
              <span className="sn-settings-badge-blue sn-settings-badge--sm">
                <InfinityIcon size={15} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">
                  Autoplay Similar Tracks
                </span>
                <span className="sn-ios-row__desc">
                  Queues related songs automatically when Up Next ends.
                </span>
              </div>
              <Switch
                label=""
                checked={autoplaySimilar}
                onChange={(v) => updateUiPrefs({ autoplaySimilar: v })}
              />
            </div>

            {(sdkInt >= 34 || !androidBridge.isAndroid()) && (
              <div className="sn-ios-row">
                <span
                  className="sn-settings-badge-neutral sn-settings-badge--sm"
                  style={
                    sdkInt >= 34
                      ? {
                          backgroundColor: "rgba(245, 208, 138, 0.14)",
                          color: "#F5D08A",
                        }
                      : undefined
                  }
                >
                  <Usb size={15} />
                </span>
                <div className="sn-ios-row__body">
                  <span className="sn-ios-row__title">
                    USB-C Bit-Perfect Output
                  </span>
                  <span className="sn-ios-row__desc">
                    {sdkInt >= 34
                      ? "Direct lossless output to USB-C DACs."
                      : "Android 14+ with compatible USB-C DAC."}
                  </span>
                </div>
                <Switch
                  label=""
                  checked={usbBitPerfectEnabled}
                  disabled={
                    androidBridge.isAndroid() && sdkInt > 0 && sdkInt < 34
                  }
                  onChange={(v) => {
                    triggerLightHaptic();
                    setUsbBitPerfectEnabled(v);
                    androidBridge.setUsbBitPerfectEnabled(v);
                  }}
                />
              </div>
            )}
            <div className="sn-ios-row">
              <span className="sn-settings-badge-blue sn-settings-badge--sm">
                <Headphones size={15} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Auto-Switch EQ by Device</span>
                <span className="sn-ios-row__desc">
                  Applies saved 10-band profiles per Speaker, Bluetooth, Wired, or USB-C DAC.
                </span>
              </div>
              <Switch
                label=""
                checked={deviceEqAutoSwitch}
                onChange={(v) => {
                  triggerLightHaptic();
                  updateUiPrefs({ deviceEqAutoSwitch: v });
                  androidBridge.setDeviceEqAutoSwitch(v);
                }}
              />
            </div>
          </section>
        </motion.div>

        {/* 2. STORAGE & LIBRARY */}
        <motion.div className="sn-ios-group" {...sectionAnim(2)}>
          <span className="sn-ios-group__label sn-ios-group__label--eyebrow">
            STORAGE &amp; LIBRARY
          </span>
          <section className="sn-ios-card sn-ios-card--glass">
            <div className="sn-ios-row sn-ios-row--col">
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  width: "100%",
                }}
              >
                <span className="sn-settings-badge-blue sn-settings-badge--sm">
                  <HardDrive size={15} />
                </span>
                <div className="sn-ios-row__body">
                  <span className="sn-ios-row__title">Visual Storage</span>
                  <span className="sn-ios-row__desc sn-tabular">
                    {formatBytesMb(cacheBytes)} of {cacheCapLabel} used
                  </span>
                </div>
              </div>

              <div
                className="sn-storage-segmented"
                data-storage-segmented-bar="true"
                aria-label="Storage breakdown"
              >
                <span
                  className="sn-storage-seg sn-storage-seg--audio"
                  style={{ width: `${Math.min(100, audioSegPct)}%` }}
                />
                <span
                  className="sn-storage-seg sn-storage-seg--offline"
                  style={{
                    width: `${Math.min(100 - audioSegPct, offlineSegPct)}%`,
                  }}
                />
                <span
                  className="sn-storage-seg sn-storage-seg--lyrics"
                  style={{
                    width: `${Math.min(Math.max(0, 100 - audioSegPct - offlineSegPct), lyricsSegPct)}%`,
                  }}
                />
              </div>

              <div className="sn-storage-legend sn-tabular">
                <span>
                  <i className="sn-storage-dot sn-storage-dot--audio" />
                  Audio Cache · {formatBytesMb(streamCacheBytes)}
                </span>
                <span>
                  <i className="sn-storage-dot sn-storage-dot--offline" />
                  Offline · {formatBytesMb(offlineCacheBytes)}
                </span>
                <span>
                  <i className="sn-storage-dot sn-storage-dot--lyrics" />
                  Lyrics · {formatBytesMb(lyricsCacheBytes)}
                </span>
              </div>
            </div>

            <div className="sn-ios-row">
              <span className="sn-settings-badge-neutral sn-settings-badge--sm">
                <WifiOff size={15} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Offline Mode</span>
                <span className="sn-ios-row__desc">
                  Plays downloaded and cached tracks only without background network fetches.
                </span>
              </div>
              <Switch
                label=""
                checked={offlineMode}
                onChange={(v) => {
                  triggerLightHaptic();
                  updateUiPrefs({ offlineMode: v });
                  pushToast({
                    tone: "info",
                    title: v ? "Offline Mode enabled" : "Offline Mode disabled",
                    description: v
                      ? "Showing cached & downloaded music first"
                      : "Streaming and live charts restored",
                  });
                }}
              />
            </div>

            <div className="sn-ios-row">
              <span className="sn-settings-badge-blue sn-settings-badge--sm">
                <Download size={15} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Auto-Download Liked Songs (Wi-Fi)</span>
                <span className="sn-ios-row__desc">
                  Automatically caches newly liked tracks offline when connected to Wi-Fi.
                </span>
              </div>
              <Switch
                label=""
                checked={autoDownloadLikedWifi}
                onChange={(v) => {
                  triggerLightHaptic();
                  updateUiPrefs({ autoDownloadLikedWifi: v });
                  pushToast({
                    tone: "info",
                    title: v
                      ? "Auto-download on Wi-Fi enabled"
                      : "Auto-download on Wi-Fi disabled",
                  });
                }}
              />
            </div>

            <div className="sn-ios-row sn-ios-row--col">
              <div
                style={{
                  width: "100%",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <span className="sn-ios-row__title">Audio Cache Limit</span>
                <span className="sn-ios-row__desc sn-tabular">
                  {cacheCapLabel}
                </span>
              </div>
              <SegmentedControl<"500" | "1024" | "2048" | "4096">
                ariaLabel="Audio cache limit"
                options={CACHE_CAP_OPTIONS}
                value={String(cacheCapMb) as "500" | "1024" | "2048" | "4096"}
                onChange={(rawCap) => {
                  const cap = Number(rawCap);
                  triggerLightHaptic();
                  setCacheCapMb(cap);
                  androidBridge.setAudioCacheCapMb(cap);
                  pushToast({
                    tone: "info",
                    title: `Audio cache limit set to ${cap >= 1024 ? `${cap / 1024} GB` : `${cap} MB`}`,
                  });
                }}
              />
            </div>

            <div className="sn-ios-row">
              <span className="sn-settings-badge-neutral sn-settings-badge--sm">
                <Trash2 size={15} />
              </span>
              <div className="sn-ios-row__body">
                <span
                  className="sn-ios-row__title"
                  style={{
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  Clear Audio Cache
                </span>
                <span
                  className="sn-ios-row__desc sn-tabular"
                  style={{
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {formatBytesMb(streamCacheBytes)} stream buffer · keeps
                  downloads &amp; library
                </span>
              </div>
              <div style={{ flexShrink: 0 }}>
                <TactileButton
                  variant={clearStreamPhase === "cleared" ? "success" : "glass"}
                  loading={clearStreamPhase === "clearing"}
                  style={{ borderRadius: 10 }}
                  leftIcon={
                    clearStreamPhase === "cleared" ? (
                      <AnimatedCheckSvg size={13} />
                    ) : undefined
                  }
                  onClick={handleClearStreamCache}
                >
                  {clearStreamPhase === "cleared" ? "Cleared" : "Clear"}
                </TactileButton>
              </div>
            </div>

            <div className="sn-ios-row">
              <span className="sn-settings-badge-neutral sn-settings-badge--sm">
                <RefreshCw size={15} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Clear All Cache</span>
                <span className="sn-ios-row__desc">
                  Clears stream buffer, charts &amp; cached images
                </span>
              </div>
              <div style={{ flexShrink: 0 }}>
                <TactileButton
                  variant={clearCachePhase === "cleared" ? "success" : "ghost"}
                  loading={clearCachePhase === "clearing"}
                  style={{ borderRadius: 10 }}
                  aria-label="Clear all app and chart cache"
                  onClick={() => {
                    triggerLightHaptic();
                    setClearAllConfirmOpen(true);
                  }}
                >
                  {clearCachePhase === "cleared" ? "Done" : "Clear All"}
                </TactileButton>
              </div>
            </div>

            <div className="sn-ios-row">
              <span className="sn-settings-badge-blue sn-settings-badge--sm">
                <ListMusic size={15} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Import from Spotify</span>
                <span className="sn-ios-row__desc">
                  Paste link, CSV file, or track list
                </span>
              </div>
              <div style={{ flexShrink: 0 }}>
                <TactileButton
                  variant="glass"
                  style={{ borderRadius: 10 }}
                  onClick={() => {
                    triggerLightHaptic();
                    setSpotifyImportOpen(true);
                  }}
                >
                  Import
                </TactileButton>
              </div>
            </div>

            <div className="sn-ios-row sn-ios-row--col">
              <div style={{ width: "100%" }}>
                <span className="sn-ios-row__title">
                  Backup &amp; Restore Library
                </span>
                <span
                  className="sn-ios-row__desc"
                  style={{ display: "block", marginTop: 2 }}
                >
                  Safely export or merge Liked Songs, playlists, pins, play
                  history &amp; EQ settings.
                </span>
              </div>
              <div className="sn-settings-dual-btns">
                <TactileButton
                  variant={exportPhase === "done" ? "success" : "glass"}
                  loading={exportPhase === "busy"}
                  style={{ flex: 1 }}
                  leftIcon={
                    exportPhase === "done" ? (
                      <AnimatedCheckSvg size={14} />
                    ) : (
                      <Download size={13} />
                    )
                  }
                  onClick={handleExportLibraryBackup}
                >
                  {exportPhase === "done" ? "Exported" : "Export JSON"}
                </TactileButton>
                <TactileButton
                  variant={importPhase === "done" ? "success" : "glass"}
                  loading={importPhase === "busy"}
                  style={{ flex: 1 }}
                  leftIcon={
                    importPhase === "done" ? (
                      <AnimatedCheckSvg size={14} />
                    ) : (
                      <Upload size={13} />
                    )
                  }
                  onClick={handleImportLibraryBackup}
                >
                  {importPhase === "done" ? "Restored" : "Import JSON"}
                </TactileButton>
                <input
                  ref={importFileInputRef}
                  type="file"
                  accept="application/json,.json"
                  style={{ display: "none" }}
                  onChange={(e) => void handleWebBackupFileChange(e)}
                />
              </div>
            </div>

            <TactileSettingRow onClick={() => navigate("downloads")}>
              <span className="sn-settings-badge-neutral sn-settings-badge--sm">
                <Download size={15} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Manage Downloads</span>
                <span className="sn-ios-row__desc sn-tabular">
                  {nativeOfflineCount} offline track
                  {nativeOfflineCount === 1 ? "" : "s"} stored
                </span>
              </div>
              <ChevronRight size={17} className="sn-ios-row__chevron" />
            </TactileSettingRow>
          </section>
        </motion.div>

        {/* 3. APPEARANCE & EXPERIENCE */}
        <motion.div className="sn-ios-group" {...sectionAnim(3)}>
          <span className="sn-ios-group__label sn-ios-group__label--eyebrow">
            APPEARANCE &amp; EXPERIENCE
          </span>
          <section className="sn-ios-card sn-ios-card--glass">
            <div className="sn-ios-row sn-ios-row--col">
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  width: "100%",
                }}
              >
                <span className="sn-settings-badge-blue sn-settings-badge--sm">
                  <Globe size={15} />
                </span>
                <div className="sn-ios-row__body">
                  <span className="sn-ios-row__title">Chart Region</span>
                  <span className="sn-ios-row__desc">
                    Synced with the region selector on Home.
                  </span>
                </div>
              </div>
              <div style={{ width: "100%", paddingTop: 2 }}>
                <SegmentedControl<ChartRegion>
                  ariaLabel="Default chart region"
                  options={CHART_REGIONS}
                  value={chartRegion}
                  onChange={(nextRegion) =>
                    updateUiPrefs({ chartRegion: nextRegion })
                  }
                />
              </div>
            </div>

            <div className="sn-ios-row">
              <span className="sn-settings-badge-neutral sn-settings-badge--sm">
                <AudioLines size={15} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">
                  Hide DJ mixes &amp; remixes
                </span>
                <span className="sn-ios-row__desc">
                  Filters nonstop DJ sets, mashups, karaoke &amp; slowed
                  entries.
                </span>
              </div>
              <Switch
                label=""
                checked={hideDjRemixes}
                onChange={(v) => updateUiPrefs({ hideDjRemixes: v })}
              />
            </div>

            <TactileSettingRow
              onClick={() => setLangPanelOpen((v) => !v)}
              aria-expanded={langPanelOpen}
            >
              <span className="sn-settings-badge-neutral sn-settings-badge--sm">
                <Languages size={15} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">
                  Default Lyrics Translation Language
                </span>
                <span className="sn-ios-row__desc">
                  {currentLangMeta
                    ? `${currentLangMeta.label} (${currentLangMeta.nativeLabel})`
                    : "English"}
                </span>
              </div>
              <ChevronDown
                size={17}
                className={`sn-ios-row__chevron sn-chevron-rot ${langPanelOpen ? "sn-chevron-rot--open" : ""}`.trim()}
              />
            </TactileSettingRow>
            <CollapsibleSection open={langPanelOpen}>
              <div className="sn-ios-inline-form">
                <div
                  className="sn-settings-lang-grid"
                  role="listbox"
                  aria-label="Lyrics translation languages"
                >
                  {LYRICS_LANGUAGES.map((lang) => {
                    const selected = lang.code === (lyricsTargetLang || "en");
                    return (
                      <button
                        key={lang.code}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        className={`sn-settings-lang-tile ${selected ? "sn-settings-lang-tile--active" : ""}`.trim()}
                        onClick={() => {
                          triggerLightHaptic();
                          updateUiPrefs({ lyricsTargetLang: lang.code });
                          setLangPanelOpen(false);
                        }}
                      >
                        <span>{lang.label}</span>
                        <span className="sn-settings-lang-tile__native">
                          {lang.nativeLabel}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </CollapsibleSection>

            <div className="sn-ios-row sn-ios-row--col">
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  width: "100%",
                }}
              >
                <span
                  className="sn-settings-badge-blue sn-settings-badge--sm"
                  style={{
                    backgroundColor: "rgba(245, 208, 138, 0.16)",
                    color: "#F5D08A",
                  }}
                >
                  <Clock size={15} />
                </span>
                <div className="sn-ios-row__body">
                  <span className="sn-ios-row__title">
                    New Year 2027 Edition
                  </span>
                  <span className="sn-ios-row__desc">
                    Obsidian &amp; Champagne Gold countdown card on Home.
                  </span>
                </div>
                <Switch
                  label=""
                  checked={isNewYearThemeActive(newYear2027Enabled)}
                  onChange={(v) => {
                    updateUiPrefs({ newYear2027Enabled: v });
                    if (v) useNewYearStore.getState().restoreCard();
                  }}
                />
              </div>
              <div className="sn-settings-dual-btns">
                <TactileButton
                  variant="glass"
                  style={{ flex: 1 }}
                  leftIcon={<Timer size={13} style={{ color: "#F5D08A" }} />}
                  onClick={() => {
                    triggerLightHaptic();
                    useNewYearStore
                      .getState()
                      .openDropSheet(usePlayerStore.getState().currentTrack);
                  }}
                >
                  Preview Drop
                </TactileButton>
                <TactileButton
                  variant="glass"
                  style={{ flex: 1 }}
                  leftIcon={<Clock size={13} style={{ color: "#F5D08A" }} />}
                  onClick={() => {
                    triggerLightHaptic();
                    useNewYearStore.getState().openReplayDeck();
                  }}
                >
                  2026 Replay
                </TactileButton>
              </div>
            </div>

            <div className="sn-ios-row">
              <span className="sn-settings-badge-neutral sn-settings-badge--sm">
                <Wand2 size={15} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">
                  Motion &amp; Tilt Effects
                </span>
                <span className="sn-ios-row__desc">
                  Gyroscope 3D tilt sheen &amp; ambient spring transitions.
                </span>
              </div>
              <Switch
                label=""
                checked={gyroTiltEnabled && !liteMode}
                onChange={(v) =>
                  updateUiPrefs({ gyroTiltEnabled: v, liteMode: !v })
                }
              />
            </div>

            <div className="sn-ios-row sn-ios-row--col" data-glass-style-control="true">
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  width: "100%",
                }}
              >
                <span className="sn-settings-badge-blue sn-settings-badge--sm">
                  <Wand2 size={15} />
                </span>
                <div className="sn-ios-row__body">
                  <span className="sn-ios-row__title">Liquid Glass Style</span>
                  <span className="sn-ios-row__desc">
                    Adjust translucency on the dock, Mini-Player, menus, and floating bars.
                  </span>
                </div>
              </div>
              <div style={{ width: "100%", paddingTop: 2 }}>
                <SegmentedControl<LiquidGlassStyle>
                  ariaLabel="Liquid Glass Style"
                  options={[
                    { value: "clear", label: "Clear" },
                    { value: "balanced", label: "Balanced" },
                    { value: "frosted", label: "Frosted" },
                  ]}
                  value={liquidGlassStyle}
                  onChange={(style) => updateUiPrefs({ liquidGlassStyle: style })}
                />
              </div>
            </div>
          </section>
        </motion.div>

        {/* 4. SOURCES & ADVANCED */}
        <motion.div className="sn-ios-group" {...sectionAnim(4)}>
          <span className="sn-ios-group__label sn-ios-group__label--eyebrow">
            SOURCES &amp; ADVANCED
          </span>
          <section className="sn-ios-card sn-ios-card--glass">
            <div className="sn-ios-row sn-ios-row--col">
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  width: "100%",
                }}
              >
                <span className="sn-settings-badge-blue sn-settings-badge--sm">
                  <AudioLines size={15} />
                </span>
                <div className="sn-ios-row__body">
                  <span className="sn-ios-row__title">
                    Music Source Priority
                  </span>
                  <span className="sn-ios-row__desc">
                    {playbackMode === "on_device"
                      ? "On-device NewPipeExtractor resolves streams natively."
                      : "Routes search and stream resolution through your server."}
                  </span>
                </div>
              </div>
              <div style={{ width: "100%", paddingTop: 2 }}>
                <SegmentedControl<"on_device" | "remote">
                  ariaLabel="Audio resolver engine"
                  options={[
                    { value: "on_device", label: "On-Device" },
                    { value: "remote", label: "Remote Server" },
                  ]}
                  value={playbackMode}
                  onChange={(nextMode) => {
                    setPlaybackMode(nextMode);
                    androidBridge.setPlaybackMode(nextMode);
                    pushToast({
                      tone: "info",
                      title:
                        nextMode === "on_device"
                          ? "On-Device resolver active"
                          : "Remote Server resolver active",
                    });
                  }}
                />
              </div>
            </div>

            {/* Advanced: opens dedicated slide-over sub-screen for technical controls */}
            <TactileSettingRow
              onClick={() => setAdvancedOpen(true)}
              aria-haspopup="dialog"
            >
              <span className="sn-settings-badge-neutral sn-settings-badge--sm">
                <Terminal size={15} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Advanced</span>
                <span className="sn-ios-row__desc">
                  Server, OpenSubsonic, import &amp; diagnostics
                </span>
              </div>
              <ChevronRight size={17} className="sn-ios-row__chevron" />
            </TactileSettingRow>
            {typeof document !== "undefined" &&
              createPortal(
                <AnimatePresence>
                  {advancedOpen && (
                    <motion.div
                      key="settings-advanced-subscreen"
                      role="region"
                      aria-label="Advanced settings"
                      data-settings-subscreen="advanced"
                      className="sn-settings-subscreen"
                      initial={motionSafe ? { x: "100%" } : undefined}
                      animate={{ x: 0 }}
                      exit={motionSafe ? { x: "100%" } : undefined}
                      transition={SONORA_SPRING_SHEET}
                    >
                  <div className="sn-settings-subscreen__topbar">
                    <button
                      type="button"
                      className="sn-settings-subscreen__back"
                      aria-label="Back to Settings"
                      onClick={() => {
                        triggerLightHaptic();
                        setAdvancedOpen(false);
                      }}
                    >
                      <ChevronLeft size={19} />
                      <span>Settings</span>
                    </button>
                    <h2 className="sn-settings-subscreen__title">Advanced</h2>
                    <span style={{ width: 72 }} aria-hidden="true" />
                  </div>
                  <div className="sn-settings-subscreen__body">
                    <div className="sn-ios-group">
                      <span className="sn-ios-group__label sn-ios-group__label--eyebrow">
                        SERVERS &amp; DIAGNOSTICS
                      </span>
                      <div className="sn-ios-card">
                {/* Collapsible Remote Server (Sonora-api) */}
                <TactileSettingRow
                  onClick={() => setRemotePanelOpen((v) => !v)}
                  aria-expanded={remotePanelOpen}
                >
                  <span className="sn-settings-badge-blue sn-settings-badge--sm">
                    <Cloud size={15} />
                  </span>
                  <div className="sn-ios-row__body">
                    <div
                      style={{ display: "flex", alignItems: "center", gap: 7 }}
                    >
                      <span className={statusDotClass} aria-hidden="true" />
                      <span className="sn-ios-row__title">
                        Remote Server (Sonora-api)
                      </span>
                    </div>
                    <span className="sn-ios-row__desc">
                      {savedServerUrl
                        ? savedServerUrl
                        : "Optional Piped / Invidious fallback server"}
                    </span>
                  </div>
                  <ChevronDown
                    size={17}
                    className={`sn-ios-row__chevron sn-chevron-rot ${remotePanelOpen ? "sn-chevron-rot--open" : ""}`.trim()}
                  />
                </TactileSettingRow>
                <CollapsibleSection open={remotePanelOpen}>
                  <div className="sn-ios-inline-form">
                    <Input
                      aria-label="Server URL"
                      placeholder="api.example.com"
                      value={apiServerUrl}
                      onChange={(e) => setApiServerUrl(e.target.value)}
                    />

                    <div
                      style={{
                        display: "flex",
                        gap: 8,
                        flexWrap: "wrap",
                        alignItems: "center",
                      }}
                    >
                      <TactileButton
                        variant={savePhase === "saved" ? "success" : "primary"}
                        loading={savePhase === "saving"}
                        leftIcon={
                          savePhase === "saved" ? (
                            <AnimatedCheckSvg size={14} />
                          ) : undefined
                        }
                        onClick={handleSaveServerUrl}
                      >
                        {savePhase === "saved"
                          ? "Saved"
                          : savePhase === "saving"
                            ? "Saving…"
                            : "Save Server URL"}
                      </TactileButton>

                      <TactileButton
                        variant={
                          testPhase === "testing"
                            ? "testing"
                            : testPhase === "online"
                              ? "success-soft"
                              : testPhase === "failed"
                                ? "error-soft"
                                : "glass"
                        }
                        loading={testPhase === "testing"}
                        shake={testShake}
                        leftIcon={
                          testPhase === "online" ? (
                            <AnimatedCheckSvg size={14} />
                          ) : testPhase === "failed" ? (
                            <AlertCircle size={14} />
                          ) : undefined
                        }
                        onClick={() => void handleTestServerConnection()}
                      >
                        {testPhase === "testing"
                          ? "Testing..."
                          : testPhase === "online"
                            ? `Online${testElapsedMs ? ` · ${testElapsedMs}ms` : ""}`
                            : testPhase === "failed"
                              ? "Failed"
                              : "Test"}
                      </TactileButton>

                      {savedServerUrl && (
                        <TactileButton
                          variant="ghost"
                          onClick={() => {
                            setApiServerUrl("");
                            saveConfiguredServerUrl("");
                            setSavedServerUrl("");
                            setServerTestResult(null);
                            setTestPhase("idle");
                            setTestElapsedMs(null);
                            pushToast({
                              tone: "info",
                              title: "Server URL cleared",
                            });
                          }}
                        >
                          Clear
                        </TactileButton>
                      )}
                    </div>

                    {serverTestResult && (
                      <div
                        role="status"
                        className="sn-tabular"
                        style={{
                          fontSize: 12.5,
                          fontWeight: 500,
                          display: "flex",
                          flexDirection: "column",
                          gap: 4,
                          padding: "8px 10px",
                          borderRadius: 10,
                          backgroundColor: serverTestResult.ok
                            ? "rgba(48, 209, 88, 0.1)"
                            : "rgba(255, 69, 58, 0.1)",
                          border: `1px solid ${serverTestResult.ok ? "rgba(48,209,88,0.22)" : "rgba(255,69,58,0.24)"}`,
                          color: serverTestResult.ok ? "#30D158" : "#FF6961",
                        }}
                      >
                        {serverTestResult.checks &&
                        serverTestResult.checks.length > 1 ? (
                          serverTestResult.checks.map((c, idx) => (
                            <span
                              key={c.url}
                              style={{ color: c.ok ? "#30D158" : "#FF6961" }}
                            >
                              {idx === 0 ? "Primary" : `Backup ${idx}`} ({c.url}
                              ): {c.message}
                              {c.elapsedMs ? ` · ${c.elapsedMs}ms` : ""}
                            </span>
                          ))
                        ) : (
                          <span>{serverTestResult.message}</span>
                        )}
                      </div>
                    )}

                    <div
                      style={{
                        borderTop: "1px solid rgba(255, 255, 255, 0.07)",
                        paddingTop: 10,
                        display: "flex",
                        flexDirection: "column",
                        gap: 8,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 12,
                          fontWeight: 600,
                          color: "var(--text-secondary)",
                        }}
                      >
                        Backup Servers (Auto-failover)
                      </span>
                      <div style={{ display: "flex", gap: 8 }}>
                        <div style={{ flex: 1 }}>
                          <Input
                            aria-label="Backup Server URL"
                            placeholder="backup.example.com"
                            value={newBackupUrl}
                            onChange={(e) => setNewBackupUrl(e.target.value)}
                          />
                        </div>
                        <TactileButton
                          variant="glass"
                          onClick={handleAddBackupServer}
                        >
                          Add Backup
                        </TactileButton>
                      </div>

                      <AnimatePresence initial={false}>
                        {backupServers.map((url, idx) => (
                          <motion.div
                            key={url}
                            layout={motionSafe}
                            initial={
                              motionSafe
                                ? { opacity: 0, y: -6, height: 0 }
                                : undefined
                            }
                            animate={
                              motionSafe
                                ? { opacity: 1, y: 0, height: "auto" }
                                : undefined
                            }
                            exit={
                              motionSafe
                                ? { opacity: 0, height: 0, marginTop: 0 }
                                : undefined
                            }
                            transition={{
                              duration: 0.22,
                              ease: [0.22, 1, 0.36, 1],
                            }}
                            style={{ overflow: "hidden" }}
                          >
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: 8,
                                padding: "8px 10px",
                                borderRadius: 10,
                                backgroundColor: "rgba(255,255,255,0.05)",
                                border: "1px solid rgba(255,255,255,0.08)",
                                fontSize: 12.5,
                              }}
                            >
                              <span
                                className="sn-tabular"
                                style={{
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                Backup {idx + 1}: {url}
                              </span>
                              <button
                                type="button"
                                aria-label={`Remove backup server ${url}`}
                                className="sn-tactile-btn sn-tactile-btn--ghost"
                                style={{ minHeight: 30, padding: "0 8px" }}
                                onClick={() => handleRemoveBackupServer(url)}
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </motion.div>
                        ))}
                      </AnimatePresence>
                    </div>
                  </div>
                </CollapsibleSection>

                {/* Collapsible Personal Hi-Fi Cloud */}
                <TactileSettingRow
                  onClick={() => setCloudPanelOpen((v) => !v)}
                  aria-expanded={cloudPanelOpen}
                >
                  <span className="sn-settings-badge-neutral sn-settings-badge--sm">
                    <Cloud size={15} />
                  </span>
                  <div className="sn-ios-row__body">
                    <span className="sn-ios-row__title">
                      Personal Hi-Fi Cloud (OpenSubsonic)
                    </span>
                    <span className="sn-ios-row__desc">
                      {cloudEnabled && cloudUrl
                        ? `Connected · ${cloudUrl}`
                        : "Stream FLAC & 320 kbps from Navidrome or Subsonic"}
                    </span>
                  </div>
                  <ChevronDown
                    size={17}
                    className={`sn-ios-row__chevron sn-chevron-rot ${cloudPanelOpen ? "sn-chevron-rot--open" : ""}`.trim()}
                  />
                </TactileSettingRow>
                <CollapsibleSection open={cloudPanelOpen}>
                  <div className="sn-ios-inline-form">
                    <Input
                      label="OpenSubsonic Server URL"
                      placeholder="https://music.yourdomain.com"
                      value={cloudUrl}
                      onChange={(e) => setCloudUrl(e.target.value)}
                    />
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1fr 1fr",
                        gap: 10,
                      }}
                    >
                      <Input
                        label="Username"
                        placeholder="username"
                        value={cloudUser}
                        onChange={(e) => setCloudUser(e.target.value)}
                      />
                      <Input
                        label="Password"
                        type="password"
                        placeholder="password"
                        value={cloudPass}
                        onChange={(e) => setCloudPass(e.target.value)}
                      />
                    </div>
                    <Switch
                      label="Prefer Hi-Fi Cloud Matches First"
                      description="Checks your Navidrome/Subsonic library for lossless exact matches first."
                      checked={cloudPreferFirst}
                      onChange={(v) => {
                        setCloudPreferFirst(v);
                        if (androidBridge.isAndroid()) {
                          androidBridge.saveOpenSubsonicConfig({
                            serverUrl: cloudUrl.trim(),
                            username: cloudUser.trim(),
                            password: cloudPass,
                            enabled: cloudEnabled,
                            preferCloudFirst: v,
                          });
                        }
                      }}
                    />
                    {cloudTestMsg && (
                      <div
                        role="status"
                        className="sn-tabular"
                        style={{
                          fontSize: 12,
                          padding: "8px 10px",
                          borderRadius: 10,
                          color: cloudTestMsg.ok ? "#30D158" : "#FF6961",
                          backgroundColor: cloudTestMsg.ok
                            ? "rgba(48,209,88,0.1)"
                            : "rgba(255,69,58,0.1)",
                          border: `1px solid ${cloudTestMsg.ok ? "rgba(48,209,88,0.25)" : "rgba(255,69,58,0.25)"}`,
                        }}
                      >
                        {cloudTestMsg.text}
                      </div>
                    )}
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <TactileButton
                        variant="primary"
                        loading={testingCloud}
                        onClick={() => void handleSaveCloud()}
                      >
                        Connect &amp; Verify
                      </TactileButton>
                      <TactileButton
                        variant="glass"
                        loading={cloudTestOnlyBusy}
                        onClick={() => void handleTestCloudOnly()}
                      >
                        Test Connection
                      </TactileButton>
                      <TactileButton
                        variant="ghost"
                        onClick={() => setCloudPanelOpen(false)}
                      >
                        Cancel
                      </TactileButton>
                    </div>
                  </div>
                </CollapsibleSection>

                {/* Collapsible Import Link */}
                <TactileSettingRow
                  onClick={() => setLinkPanelOpen((v) => !v)}
                  aria-expanded={linkPanelOpen}
                >
                  <span className="sn-settings-badge-neutral sn-settings-badge--sm">
                    <Link2 size={15} />
                  </span>
                  <div className="sn-ios-row__body">
                    <span className="sn-ios-row__title">Import Link</span>
                    <span className="sn-ios-row__desc">
                      Add an M3U / M3U8 playlist or direct audio URL
                    </span>
                  </div>
                  <ChevronDown
                    size={17}
                    className={`sn-ios-row__chevron sn-chevron-rot ${linkPanelOpen ? "sn-chevron-rot--open" : ""}`.trim()}
                  />
                </TactileSettingRow>
                <CollapsibleSection open={linkPanelOpen}>
                  <div className="sn-ios-inline-form">
                    <Input
                      label="Direct audio or M3U playlist link"
                      placeholder="https://example.com/playlist.m3u8 or song.mp3"
                      value={playlistLink}
                      onChange={(e) => setPlaylistLink(e.target.value)}
                    />
                    <div style={{ display: "flex", gap: 8 }}>
                      <TactileButton
                        variant="primary"
                        loading={importingLink}
                        onClick={() => void handleImportPlaylistLink()}
                      >
                        Import &amp; Play
                      </TactileButton>
                      <TactileButton
                        variant="ghost"
                        onClick={() => setLinkPanelOpen(false)}
                      >
                        Cancel
                      </TactileButton>
                    </div>
                  </div>
                </CollapsibleSection>

                {/* On This Phone */}
                <TactileSettingRow
                  onClick={() => {
                    if (androidBridge.isAndroid())
                      androidBridge.pickSafAudioFiles();
                    else navigate("local-files");
                  }}
                >
                  <span className="sn-settings-badge-neutral sn-settings-badge--sm">
                    <Smartphone size={15} />
                  </span>
                  <div className="sn-ios-row__body">
                    <span className="sn-ios-row__title">On this phone</span>
                    <span className="sn-ios-row__desc">
                      Import MP3, FLAC, WAV, and M4A tracks stored locally
                    </span>
                  </div>
                  <ChevronRight size={17} className="sn-ios-row__chevron" />
                </TactileSettingRow>

                {/* Dedicated Diagnostics & Playback Inspector Sub-Sheet Trigger */}
                <TactileSettingRow onClick={() => setInspectorOpen(true)}>
                  <span className="sn-settings-badge-neutral sn-settings-badge--sm">
                    <Terminal size={15} />
                  </span>
                  <div className="sn-ios-row__body">
                    <span className="sn-ios-row__title">
                      Diagnostics &amp; Playback Inspector
                    </span>
                    <span className="sn-ios-row__desc">
                      Engine self-test, live codec logs &amp; error inspector
                    </span>
                  </div>
                  <ChevronRight size={17} className="sn-ios-row__chevron" />
                </TactileSettingRow>
                      </div>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>,
                document.body,
              )}
          </section>
        </motion.div>

        {/* 5. ABOUT SONORA */}
        <motion.div className="sn-ios-group" {...sectionAnim(5)}>
          <span className="sn-ios-group__label sn-ios-group__label--eyebrow">
            ABOUT SONORA
          </span>
          <AboutSonoraCard />
          <section
            className="sn-ios-card sn-ios-card--glass"
            style={{ marginTop: 4 }}
          >
            <TactileSettingRow onClick={() => navigate("settings-account")}>
              <span className="sn-settings-badge-neutral sn-settings-badge--sm">
                <User size={15} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">
                  {currentUser.isGuest
                    ? "Account & Cloud Sync"
                    : currentUser.displayName}
                </span>
              </div>
              <ChevronRight size={17} className="sn-ios-row__chevron" />
            </TactileSettingRow>

            <TactileSettingRow onClick={() => navigate("settings-privacy")}>
              <span className="sn-settings-badge-neutral sn-settings-badge--sm">
                <Shield size={15} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Privacy &amp; Data</span>
              </div>
              <ChevronRight size={17} className="sn-ios-row__chevron" />
            </TactileSettingRow>
          </section>
        </motion.div>
      </div>

      {/* Dedicated Diagnostics & Playback Inspector Modal Sub-Sheet */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {inspectorOpen && (
          <motion.div
            key="diag-sheet-backdrop"
            className="sn-home-ctx-backdrop"
            initial={motionSafe ? { opacity: 0 } : undefined}
            animate={{ opacity: 1 }}
            exit={motionSafe ? { opacity: 0 } : undefined}
            transition={{ duration: 0.16 }}
            onClick={() => setInspectorOpen(false)}
          >
            <motion.div
              role="dialog"
              aria-label="Diagnostics and Playback Inspector"
              className="sn-diag-sheet"
              data-playback-inspector="true"
              initial={motionSafe ? { y: "100%" } : undefined}
              animate={{ y: 0 }}
              exit={motionSafe ? { y: "100%" } : undefined}
              transition={SONORA_SPRING_SHEET}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="sn-drawer__grabber" />
              <div className="sn-diag-sheet__header">
                <div>
                  <h2
                    style={{
                      fontSize: 18,
                      fontWeight: 700,
                      color: "#FFFFFF",
                      letterSpacing: "-0.02em",
                    }}
                  >
                    Diagnostics &amp; Inspector
                  </h2>
                  <span className="sn-diag-engine-tag sn-tabular">
                    Engine: Native-OnDevice-v2
                  </span>
                </div>
                <button
                  type="button"
                  className="sn-home-ctx-close"
                  aria-label="Close Diagnostics"
                  onClick={() => setInspectorOpen(false)}
                >
                  <X size={16} />
                </button>
              </div>

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <TactileButton
                  variant="primary"
                  loading={diagRunning}
                  leftIcon={!diagRunning ? <RefreshCw size={13} /> : undefined}
                  onClick={handleRunDiagnostics}
                >
                  {diagRunning ? "Running Self-Test…" : "Run Diagnostics"}
                </TactileButton>
                <TactileButton
                  variant="glass"
                  leftIcon={<RefreshCw size={13} />}
                  onClick={() => {
                    triggerLightHaptic();
                    refreshInspectorLogs();
                  }}
                >
                  Refresh
                </TactileButton>
                <TactileButton
                  variant="glass"
                  leftIcon={<Copy size={13} />}
                  onClick={() => {
                    triggerLightHaptic();
                    const text = inspectorLogs
                      .map((l) => {
                        const ts = new Date(l.timestampMs).toISOString();
                        const spec = [
                          l.mime,
                          l.bitrateKbps ? `${l.bitrateKbps}kbps` : null,
                          l.sampleRateHz ? `${l.sampleRateHz}Hz` : null,
                        ]
                          .filter(Boolean)
                          .join(" ");
                        return `[${ts}] ${l.source}${spec ? ` (${spec})` : ""}${l.errorCode ? ` [${l.errorCode}]` : ""}: ${l.message}`;
                      })
                      .join("\n");
                    void navigator.clipboard?.writeText(
                      text || "No playback events recorded.",
                    );
                    pushToast({
                      tone: "success",
                      title: "Playback log copied",
                    });
                  }}
                >
                  Copy Log
                </TactileButton>
                <TactileButton
                  variant="ghost"
                  leftIcon={<Trash2 size={13} />}
                  onClick={() => {
                    triggerLightHaptic();
                    androidBridge.clearPlaybackLogs();
                    setInspectorLogs([]);
                  }}
                >
                  Clear
                </TactileButton>
              </div>

              {diagResult && (
                <div
                  role="status"
                  data-playback-diagnostics="true"
                  className="sn-tabular"
                  style={{
                    padding: "10px 12px",
                    borderRadius: 12,
                    backgroundColor: diagResult.ok
                      ? "rgba(48, 209, 88, 0.1)"
                      : "rgba(255, 69, 58, 0.1)",
                    border: `1px solid ${diagResult.ok ? "rgba(48,209,88,0.26)" : "rgba(255,69,58,0.28)"}`,
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                    fontSize: 12,
                    lineHeight: 1.4,
                    color: "#FFFFFF",
                    wordBreak: "break-word",
                  }}
                >
                  <div>
                    <span style={{ color: "rgba(255,255,255,0.62)" }}>
                      Active Mode:{" "}
                    </span>
                    <strong>{diagResult.activeMode}</strong>
                  </div>
                  <div>
                    <span style={{ color: "rgba(255,255,255,0.62)" }}>
                      NewPipeExtractor:{" "}
                    </span>
                    <span
                      style={{ color: diagResult.ok ? "#30D158" : "#FF6961" }}
                    >
                      {diagResult.newPipeStatus}
                    </span>
                  </div>
                  {(diagResult.topMimeType ||
                    diagResult.httpProbeStatus != null) && (
                    <div>
                      <span style={{ color: "rgba(255,255,255,0.62)" }}>
                        Top Stream:{" "}
                      </span>
                      <span>
                        {[
                          diagResult.topMimeType ?? "unknown MIME",
                          diagResult.topBitrateKbps
                            ? `${diagResult.topBitrateKbps} kbps`
                            : null,
                          diagResult.httpProbeStatus != null
                            ? `HTTP ${diagResult.httpProbeStatus}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div className="sn-diag-log font-mono sn-tabular">
                {inspectorLogs.length === 0 ? (
                  <span style={{ color: "rgba(255,255,255,0.5)" }}>
                    No playback events recorded yet.
                  </span>
                ) : (
                  inspectorLogs.map((entry, idx) => (
                    <div
                      key={`${entry.timestampMs}-${idx}`}
                      style={{
                        borderBottom: "1px solid rgba(255,255,255,0.06)",
                        paddingBottom: 5,
                      }}
                    >
                      <span style={{ color: "#64D2FF" }}>{entry.source}</span>
                      {entry.mime ? ` · ${entry.mime}` : ""}
                      {entry.bitrateKbps ? ` · ${entry.bitrateKbps} kbps` : ""}
                      {entry.sampleRateHz
                        ? ` · ${(entry.sampleRateHz / 1000).toFixed(1)} kHz`
                        : ""}
                      {entry.errorCode ? (
                        <span style={{ color: "#FF6961" }}>
                          {" "}
                          · {entry.errorCode}
                        </span>
                      ) : null}
                      <div style={{ color: "rgba(255,255,255,0.68)" }}>
                        {entry.message}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
          </AnimatePresence>,
          document.body,
        )}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {clearAllConfirmOpen && (
              <motion.div
                key="clear-all-cache-backdrop"
                className="sn-home-ctx-backdrop"
                initial={motionSafe ? { opacity: 0 } : undefined}
                animate={{ opacity: 1 }}
                exit={motionSafe ? { opacity: 0 } : undefined}
                transition={{ duration: 0.16 }}
                onClick={() => setClearAllConfirmOpen(false)}
              >
                <motion.div
                  role="dialog"
                  aria-label="Clear All Cache"
                  aria-modal="true"
                  className="sn-diag-sheet"
                  style={{ maxWidth: 420 }}
                  initial={motionSafe ? { y: 24, opacity: 0 } : undefined}
                  animate={{ y: 0, opacity: 1 }}
                  exit={motionSafe ? { y: 24, opacity: 0 } : undefined}
                  transition={SONORA_SPRING_SHEET}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="sn-diag-sheet__header">
                    <h2
                      style={{
                        fontSize: 18,
                        fontWeight: 700,
                        color: "#FFFFFF",
                        letterSpacing: "-0.02em",
                      }}
                    >
                      Clear All Cache?
                    </h2>
                    <button
                      type="button"
                      className="sn-home-ctx-close"
                      aria-label="Cancel clearing cache"
                      onClick={() => setClearAllConfirmOpen(false)}
                    >
                      <X size={16} />
                    </button>
                  </div>
                  <p
                    style={{
                      fontSize: 14,
                      lineHeight: 1.45,
                      color: "rgba(255, 255, 255, 0.72)",
                      margin: "0 0 18px",
                    }}
                  >
                    This removes cached audio streams, chart feeds, and cached
                    images. Your Liked Songs, playlists, and offline downloads
                    will not be deleted.
                  </p>
                  <div style={{ display: "flex", gap: 10 }}>
                    <TactileButton
                      variant="glass"
                      style={{ flex: 1, borderRadius: 12 }}
                      onClick={() => setClearAllConfirmOpen(false)}
                    >
                      Cancel
                    </TactileButton>
                    <TactileButton
                      variant="primary"
                      style={{
                        flex: 1,
                        borderRadius: 12,
                        background: "#FF453A",
                        borderColor: "transparent",
                        color: "#FFFFFF",
                      }}
                      onClick={() => {
                        setClearAllConfirmOpen(false);
                        handleClearCache();
                      }}
                    >
                      Clear All
                    </TactileButton>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
      <SpotifyImportModal
        open={spotifyImportOpen}
        onClose={() => setSpotifyImportOpen(false)}
      />
    </div>
  );
};

export const AudioSettingsPage: React.FC = () => {
  const { volume, crossfadeMs, gaplessEnabled, normalizationEnabled, monoAudio, playbackSpeed, outputDevices, selectedDeviceId, setVolume, setCrossfadeMs, setGaplessEnabled, setNormalizationEnabled, setMonoAudio, setPlaybackSpeed, setSelectedDeviceId } = usePlayerStore(
    useShallow((s) => ({ volume: s.volume, crossfadeMs: s.crossfadeMs, gaplessEnabled: s.gaplessEnabled, normalizationEnabled: s.normalizationEnabled, monoAudio: s.monoAudio, playbackSpeed: s.playbackSpeed, outputDevices: s.outputDevices, selectedDeviceId: s.selectedDeviceId, setVolume: s.setVolume, setCrossfadeMs: s.setCrossfadeMs, setGaplessEnabled: s.setGaplessEnabled, setNormalizationEnabled: s.setNormalizationEnabled, setMonoAudio: s.setMonoAudio, setPlaybackSpeed: s.setPlaybackSpeed, setSelectedDeviceId: s.setSelectedDeviceId }))
  );
  const navigate = useNavigationStore((s) => s.navigate);

  return (
    <div className="sn-page-container">
      <div className="sn-settings-col">
        <h1 style={{ fontSize: 28, fontWeight: 700 }}>Settings</h1>
        <SettingsNavBar active="settings-audio" />

        <section className="sn-settings-section">
          <h2 className="sn-settings-section__title">Playback</h2>
          <Slider
            label="Master volume"
            min={0}
            max={100}
            value={Math.round(volume * 100)}
            formatValue={(v) => `${v}%`}
            onChange={(v) => setVolume(v / 100)}
          />
          <Slider
            label="Playback speed"
            min={0.5}
            max={2.0}
            step={0.05}
            value={playbackSpeed}
            formatValue={(v) => `${v.toFixed(2)}x`}
            onChange={setPlaybackSpeed}
          />
          <Slider
            label="Crossfade songs"
            min={0}
            max={12}
            value={Math.round(crossfadeMs / 1000)}
            formatValue={(v) => (v === 0 ? "Off" : `${v}s`)}
            onChange={(v) => setCrossfadeMs(v * 1000)}
          />
          <Switch
            label="Gapless playback"
            checked={gaplessEnabled}
            onChange={setGaplessEnabled}
          />
          <Switch
            label="Normalize volume (ReplayGain)"
            checked={normalizationEnabled}
            onChange={setNormalizationEnabled}
          />
          <Switch
            label="Mono audio"
            checked={monoAudio}
            onChange={setMonoAudio}
          />
        </section>

        <section className="sn-settings-section">
          <h2 className="sn-settings-section__title">Audio output device</h2>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {outputDevices.map((d) => (
              <button
                key={d.id}
                type="button"
                className={`sn-chip ${selectedDeviceId === d.id ? "sn-chip--active" : ""}`.trim()}
                onClick={() => setSelectedDeviceId(d.id)}
              >
                {d.name}
              </button>
            ))}
          </div>
          <div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate("equalizer")}
            >
              Open 10-band Equalizer
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
};

export const PrivacySettingsPage: React.FC = () => {
  const pushToast = useUiStore((s) => s.pushToast);
  const { hydrateAll } = useLibraryStore();
  const [saveHistory, setSaveHistory] = useState(true);
  const [privateSession, setPrivateSession] = useState(false);
  const [lrclibOptIn, setLrclibOptIn] = useState(true);
  const [musicbrainzOptIn, setMusicbrainzOptIn] = useState(false);

  const handleClearHistory = async () => {
    await tauriClient.playbackClearHistory();
    await hydrateAll();
    pushToast({ tone: "warning", title: "Listening history cleared" });
  };

  const handleExportLibrary = async () => {
    const res = await tauriClient.libraryExportJson();
    if (res.ok) {
      const json = JSON.stringify(res.data, null, 2);
      await navigator.clipboard?.writeText(json);
      pushToast({ tone: "success", title: "Library JSON copied to clipboard" });
    } else {
      pushToast({
        tone: "warning",
        title: "Export requires desktop runtime",
        description: res.error.message,
      });
    }
  };

  return (
    <div className="sn-page-container">
      <div className="sn-settings-col">
        <h1 style={{ fontSize: 28, fontWeight: 700 }}>Settings</h1>
        <SettingsNavBar active="settings-privacy" />

        <section className="sn-settings-section">
          <h2 className="sn-settings-section__title">
            Privacy &amp; External Lookups
          </h2>
          <Switch
            label="Record listening history"
            checked={saveHistory}
            onChange={setSaveHistory}
          />
          <Switch
            label="Private listening session"
            checked={privateSession}
            onChange={setPrivateSession}
          />
          <Switch
            label="Allow LRCLIB lyrics lookup"
            checked={lrclibOptIn}
            onChange={setLrclibOptIn}
          />
          <Switch
            label="Allow MusicBrainz metadata enrichment"
            checked={musicbrainzOptIn}
            onChange={setMusicbrainzOptIn}
          />
        </section>

        <section className="sn-settings-section">
          <h2 className="sn-settings-section__title">Your Data</h2>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Download size={14} />}
              onClick={() => void handleExportLibrary()}
            >
              Export library metadata (JSON)
            </Button>
            <Button
              variant="danger"
              size="sm"
              leftIcon={<Trash2 size={14} />}
              onClick={() => void handleClearHistory()}
            >
              Clear listening history
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
};

export const AccountSettingsPage: React.FC = () => {
  const { currentUser, sessionToken, setCurrentUser, hydrateAll } =
    useLibraryStore();
  const pushToast = useUiStore((s) => s.pushToast);

  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [syncUrl, setSyncUrl] = useState(currentUser.syncServerUrl ?? "");
  const [error, setError] = useState<string | null>(null);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (mode === "register") {
      const res = await tauriClient.authRegister({
        username,
        email: email.trim() || null,
        password,
        displayName: displayName || username,
      });
      if (res.ok) {
        setCurrentUser(res.data.user, res.data.sessionToken);
        await hydrateAll();
        setPassword("");
        pushToast({
          tone: "success",
          title: `Welcome, ${res.data.user.displayName}`,
        });
      } else {
        setError(res.error.message);
      }
    } else {
      const res = await tauriClient.authLogin(username, password);
      if (res.ok) {
        setCurrentUser(res.data.user, res.data.sessionToken);
        await hydrateAll();
        setPassword("");
        pushToast({
          tone: "success",
          title: `Signed in as ${res.data.user.displayName}`,
        });
      } else {
        setError(res.error.message);
      }
    }
  };

  const handleLogout = async () => {
    const res = await tauriClient.authLogout(sessionToken);
    if (res.ok) {
      setCurrentUser(res.data, null);
      await hydrateAll();
      pushToast({ tone: "info", title: "Signed out to Guest Mode" });
    }
  };

  const handleSaveSync = async () => {
    const res = await tauriClient.authUpdateProfile({
      displayName: currentUser.displayName,
      bio: currentUser.bio,
      privateListening: currentUser.privateListening,
      syncServerUrl: syncUrl.trim() || null,
    });
    if (res.ok) {
      setCurrentUser(res.data, sessionToken);
      pushToast({ tone: "success", title: "Sync server saved" });
    }
  };

  const handleDeleteAccount = async () => {
    const res = await tauriClient.authDeleteAccount();
    if (res.ok) {
      setCurrentUser(res.data, null);
      await hydrateAll();
      pushToast({ tone: "warning", title: "Account deleted" });
    } else {
      pushToast({
        tone: "error",
        title: "Could not delete account",
        description: res.error.message,
      });
    }
  };

  return (
    <div className="sn-page-container">
      <div className="sn-settings-col">
        <h1 style={{ fontSize: 28, fontWeight: 700 }}>Settings</h1>
        <SettingsNavBar active="settings-account" />

        <section className="sn-settings-section">
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <h2 className="sn-settings-section__title">
              {currentUser.isGuest
                ? "Account"
                : `Signed in as @${currentUser.username}`}
            </h2>
            <Badge tone={currentUser.isGuest ? "neutral" : "success"}>
              {currentUser.isGuest ? "Guest Mode" : "Signed In"}
            </Badge>
          </div>

          {currentUser.isGuest ? (
            <form
              onSubmit={(e) => void handleAuthSubmit(e)}
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 12,
                maxWidth: 420,
              }}
            >
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className={`sn-chip ${mode === "login" ? "sn-chip--active" : ""}`.trim()}
                  onClick={() => setMode("login")}
                >
                  <LogIn size={13} /> Login
                </button>
                <button
                  type="button"
                  className={`sn-chip ${mode === "register" ? "sn-chip--active" : ""}`.trim()}
                  onClick={() => setMode("register")}
                >
                  <UserPlus size={13} /> Register
                </button>
              </div>
              <Input
                label={mode === "login" ? "Username or Email" : "Username"}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
              {mode === "register" && (
                <>
                  <Input
                    label="Email (optional)"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                  <Input
                    label="Display Name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                  />
                </>
              )}
              <Input
                label="Password (min 8 chars)"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                error={error}
              />
              <div>
                <Button type="submit" variant="primary" size="md">
                  {mode === "login" ? "Sign In" : "Create Account"}
                </Button>
              </div>
            </form>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <p style={{ fontSize: 13.5, color: "var(--text-secondary)" }}>
                Credentials are protected with Argon2id hashing and SHA-256
                session tokens in SQLite.
              </p>
              <div style={{ display: "flex", gap: 8 }}>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<LogOut size={14} />}
                  onClick={() => void handleLogout()}
                >
                  Sign out
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  leftIcon={<Trash2 size={14} />}
                  onClick={() => void handleDeleteAccount()}
                >
                  Delete account
                </Button>
              </div>
            </div>
          )}
        </section>

        <section className="sn-settings-section">
          <h2 className="sn-settings-section__title">Cloud Sync Server</h2>
          <p style={{ fontSize: 13.5, color: "var(--text-secondary)" }}>
            Connect an optional self-hosted SONORA Sync API endpoint to
            synchronize playlists and settings across devices.
          </p>
          <div
            style={{
              display: "flex",
              gap: 10,
              alignItems: "flex-end",
              maxWidth: 520,
            }}
          >
            <div style={{ flex: 1 }}>
              <Input
                label="Sync Server URL"
                placeholder="https://sync.your-domain.org"
                value={syncUrl}
                onChange={(e) => setSyncUrl(e.target.value)}
              />
            </div>
            <Button
              variant="secondary"
              size="md"
              onClick={() => void handleSaveSync()}
            >
              Save
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
};

export const AboutPage: React.FC = () => {
  return (
    <div className="sn-oled-page">
      <div className="sn-settings-col">
        <h1 className="sn-oled-display-title">About</h1>
        <AboutSonoraCard defaultExpanded />
      </div>
    </div>
  );
};

export const UpdateCenterPage: React.FC = () => {
  const pushToast = useUiStore((s) => s.pushToast);
  const diagnostics = useSystemDiagnostics();
  const appVersion = getDynamicAppVersion(diagnostics.appInfo?.version);
  const [checking, setChecking] = useState(false);
  const [statusMessage, setStatusMessage] = useState(
    "Signed updates use tauri-plugin-updater when built with release signing keys.",
  );

  const handleCheckUpdates = async () => {
    setChecking(true);
    try {
      const res = await tauriClient.updaterCheck();
      if (res.ok) {
        setStatusMessage(res.data.message);
        pushToast({
          tone: res.data.status === "update_available" ? "success" : "info",
          title:
            res.data.status === "update_available"
              ? `Update available (v${res.data.availableVersion})`
              : `Sonora v${res.data.currentVersion}`,
          description: res.data.message,
        });
      } else {
        setStatusMessage(res.error.message);
        pushToast({
          tone: "info",
          title: "Desktop Runtime Required",
          description: res.error.message,
        });
      }
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="sn-page-container">
      <div className="sn-settings-col">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
          }}
        >
          <h1
            style={{ fontSize: 28, fontWeight: 700, letterSpacing: "-0.5px" }}
          >
            Update Center
          </h1>
          <TactileButton
            variant="primary"
            loading={checking}
            leftIcon={<RefreshCw size={14} />}
            onClick={() => void handleCheckUpdates()}
          >
            Check for updates
          </TactileButton>
        </div>

        <section className="sn-ios-card" style={{ padding: 16 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <CheckCircle2
              size={20}
              style={{ color: "var(--status-success)", flexShrink: 0 }}
            />
            <div>
              <div
                className="sn-tabular"
                style={{ fontWeight: 600, fontSize: 15 }}
              >
                Sonora v{appVersion}
              </div>
              <div
                style={{
                  fontSize: 13.5,
                  color: "var(--text-secondary)",
                  marginTop: 2,
                }}
              >
                {statusMessage}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
