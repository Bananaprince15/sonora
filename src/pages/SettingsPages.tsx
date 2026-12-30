import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  AudioLines,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  Download,
  Globe,
  HardDrive,
  Link2,
  LogIn,
  LogOut,
  RefreshCw,
  Repeat,
  Shield,
  Sliders,
  Smartphone,
  Sparkles,
  Timer,
  Trash2,
  User,
  UserPlus,
  Volume2,
} from 'lucide-react';
import { AboutSonoraCard } from '@/components/settings/AboutSonoraCard';
import {
  AnimatedCheckSvg,
  CollapsibleSection,
  SegmentedControl,
  TactileButton,
  TactileSettingRow,
  triggerLightHaptic,
} from '@/components/settings/SettingsPrimitives';
import { Badge, Button, Input, Slider, Switch } from '@/components/ui';
import { useSystemDiagnostics } from '@/hooks/useSystemDiagnostics';
import { androidBridge } from '@/services/androidBridge';
import { onlineTrackToDomain } from '@/services/globalMusic';
import {
  CHART_REGIONS,
  clearHomeChartsCache,
  getHomeChartsCacheBytes,
} from '@/services/homeCharts';
import {
  getPersonalCloudConfig,
  importPlaylistOrStreamFromLink,
  savePersonalCloudConfig,
  testPersonalCloudConnection,
} from '@/services/personalCloud';
import {
  getBackupServerUrls,
  getConfiguredServerUrl,
  saveBackupServerUrls,
  saveConfiguredServerUrl,
  testRemoteServerConnection,
  type RemoteServerCheck,
} from '@/services/remoteApi';
import { tauriClient } from '@/services/tauriClient';
import { useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { isNewYearThemeActive, useNewYearStore } from '@/stores/newYearStore';
import { useOfflineCacheStore } from '@/stores/offlineCacheStore';
import { usePlayerStore } from '@/stores/playerStore';
import { type ChartRegion, useUiStore } from '@/stores/uiStore';
import type { AppRoute } from '@/types/domain';
import { getDynamicAppVersion } from '@/utils/appVersion';
import { useMotionSafe } from '@/utils/motion';

const SETTINGS_TABS: { route: AppRoute; label: string }[] = [
  { route: 'settings-general', label: 'General' },
  { route: 'settings-audio', label: 'Audio' },
  { route: 'settings-privacy', label: 'Privacy' },
  { route: 'settings-account', label: 'Account' },
];

const AUDIO_QUALITY_OPTIONS: readonly { value: 'Low' | 'High' | 'Lossless'; label: string }[] = [
  { value: 'Low', label: 'Low' },
  { value: 'High', label: 'High' },
  { value: 'Lossless', label: 'Lossless' },
];

function formatBytesMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0.0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 0.1) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${mb.toFixed(1)} MB`;
}

const SettingsNavBar: React.FC<{ active: AppRoute }> = ({ active }) => {
  const navigate = useNavigationStore((s) => s.navigate);
  return (
    <div className="sn-settings-nav" role="navigation" aria-label="Settings sections">
      {SETTINGS_TABS.map((t) => (
        <button
          key={t.route}
          type="button"
          className={`sn-chip ${active === t.route ? 'sn-chip--active' : ''}`.trim()}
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

type SavePhase = 'idle' | 'saving' | 'saved';
type TestPhase = 'idle' | 'testing' | 'online' | 'failed';
type ClearCachePhase = 'idle' | 'clearing' | 'cleared';

export const GeneralSettingsPage: React.FC = () => {
  const navigate = useNavigationStore((s) => s.navigate);
  const motionSafe = useMotionSafe();
  const {
    wifiQuality,
    chartRegion,
    hideDjRemixes,
    newYear2027Enabled,
    updateUiPrefs,
    pushToast,
  } = useUiStore();
  const {
    normalizationEnabled,
    setNormalizationEnabled,
    gaplessEnabled,
    setGaplessEnabled,
    crossfadeMs,
    setCrossfadeMs,
    setQueue,
  } = usePlayerStore();
  const { currentUser } = useLibraryStore();
  const { totalBytes: offlineStoreBytes, hydrate: hydrateOffline } = useOfflineCacheStore();

  const initialCloud = getPersonalCloudConfig();
  const [apiServerUrl, setApiServerUrl] = useState(() => getConfiguredServerUrl());
  const [savedServerUrl, setSavedServerUrl] = useState(() => getConfiguredServerUrl());
  const [playbackMode, setPlaybackMode] = useState<'on_device' | 'remote'>(() => androidBridge.getPlaybackMode());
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
  const [backupServers, setBackupServers] = useState<string[]>(() => getBackupServerUrls());
  const [newBackupUrl, setNewBackupUrl] = useState('');

  const handleRunDiagnostics = () => {
    triggerLightHaptic();
    if (!androidBridge.isAndroid()) {
      setDiagResult({
        ok: false,
        activeMode: 'Desktop / Web',
        newPipeStatus: 'On-device NewPipeExtractor runs on Android only.',
        error: null,
      });
      return;
    }
    const requestId = `diag-${Date.now()}`;
    setDiagRunning(true);
    setDiagResult(null);
    const cleanup = () => {
      window.removeEventListener('sonora:android-playback-diagnostics', onEvent);
      window.clearTimeout(timer);
    };
    const onEvent = (evt: Event) => {
      const detail = (evt as CustomEvent<Record<string, unknown>>).detail;
      if (!detail || detail.requestId !== requestId) return;
      cleanup();
      setDiagRunning(false);
      setDiagResult({
        ok: Boolean(detail.ok),
        activeMode: String(detail.activeMode ?? 'On-Device'),
        newPipeStatus: String(detail.newPipeStatus ?? 'Unknown'),
        topMimeType: typeof detail.topMimeType === 'string' ? detail.topMimeType : null,
        topBitrateKbps: typeof detail.topBitrateKbps === 'number' ? detail.topBitrateKbps : null,
        httpProbeStatus: typeof detail.httpProbeStatus === 'number' ? detail.httpProbeStatus : null,
        error: typeof detail.error === 'string' ? detail.error : null,
      });
    };
    const timer = window.setTimeout(() => {
      cleanup();
      setDiagRunning(false);
      setDiagResult({
        ok: false,
        activeMode: playbackMode === 'remote' ? 'Remote Server' : 'On-Device',
        newPipeStatus: 'Timed out after 25s',
        error: 'Timed out waiting for native self-test',
      });
    }, 25_000);
    window.addEventListener('sonora:android-playback-diagnostics', onEvent);
    const sent = androidBridge.runPlaybackDiagnostics(requestId);
    if (!sent) {
      cleanup();
      setDiagRunning(false);
      setDiagResult({
        ok: false,
        activeMode: playbackMode === 'remote' ? 'Remote Server' : 'On-Device',
        newPipeStatus: 'Bridge method unavailable',
        error: 'runPlaybackDiagnostics missing on native bridge',
      });
    }
  };

  // Morphing button states
  const [savePhase, setSavePhase] = useState<SavePhase>('idle');
  const [testPhase, setTestPhase] = useState<TestPhase>('idle');
  const [testElapsedMs, setTestElapsedMs] = useState<number | null>(null);
  const [testShake, setTestShake] = useState(false);
  const [serverTestResult, setServerTestResult] = useState<{
    ok: boolean;
    message: string;
    checks?: RemoteServerCheck[];
  } | null>(null);

  const [cloudPanelOpen, setCloudPanelOpen] = useState(false);
  const [cloudUrl, setCloudUrl] = useState(initialCloud.serverUrl);
  const [cloudUser, setCloudUser] = useState(initialCloud.username);
  const [cloudPass, setCloudPass] = useState(initialCloud.passwordOrToken);
  const [testingCloud, setTestingCloud] = useState(false);

  const [linkPanelOpen, setLinkPanelOpen] = useState(false);
  const [playlistLink, setPlaylistLink] = useState('');
  const [importingLink, setImportingLink] = useState(false);

  const [clearCachePhase, setClearCachePhase] = useState<ClearCachePhase>('idle');
  const [cacheBytes, setCacheBytes] = useState(0);
  const [cacheCountLabel, setCacheCountLabel] = useState('');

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

  const refreshCacheUsage = () => {
    const chartBytes = getHomeChartsCacheBytes();
    const native = androidBridge.isAndroid() ? androidBridge.getCacheSummary() : null;
    if (native) {
      const total = native.offlineBytes + native.lyricsBytes + chartBytes;
      setCacheBytes(total);
      setCacheCountLabel(
        `${native.offlineCount} offline track${native.offlineCount === 1 ? '' : 's'} · ${native.lyricsCount} cached lyric${native.lyricsCount === 1 ? '' : 's'}`
      );
    } else {
      setCacheBytes(offlineStoreBytes + chartBytes);
      setCacheCountLabel('Offline bookmarks, lyrics & chart cache');
    }
  };

  useEffect(() => {
    refreshCacheUsage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offlineStoreBytes]);

  const handleSaveServerUrl = () => {
    if (savePhase === 'saving') return;
    setSavePhase('saving');
    const saved = saveConfiguredServerUrl(apiServerUrl);
    setApiServerUrl(saved);
    setSavedServerUrl(saved);
    setServerTestResult(null);
    setTestPhase('idle');
    setTestElapsedMs(null);
    schedule(() => {
      setSavePhase('saved');
      pushToast({
        tone: saved ? 'success' : 'info',
        title: saved ? 'Primary Server URL saved' : 'Server URL cleared',
        description: saved || 'Enter a host or URL to enable official track streaming.',
      });
      schedule(() => setSavePhase('idle'), 1800);
    }, 240);
  };

  const handleAddBackupServer = () => {
    const trimmed = newBackupUrl.trim();
    if (!trimmed) return;
    const next = saveBackupServerUrls([...backupServers, trimmed]);
    setBackupServers(next);
    setNewBackupUrl('');
    setServerTestResult(null);
    pushToast({ tone: 'success', title: 'Backup server added', description: next[next.length - 1] });
  };

  const handleRemoveBackupServer = (urlToRemove: string) => {
    const next = saveBackupServerUrls(backupServers.filter((u) => u !== urlToRemove));
    setBackupServers(next);
    setServerTestResult(null);
  };

  const handleTestServerConnection = async () => {
    if (testPhase === 'testing') return;
    setTestPhase('testing');
    setTestShake(false);
    setServerTestResult(null);
    const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    try {
      const res = await testRemoteServerConnection();
      const elapsed =
        typeof res.elapsedMs === 'number' && res.elapsedMs > 0
          ? Math.round(res.elapsedMs)
          : Math.max(
              1,
              Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs)
            );
      setTestElapsedMs(elapsed);
      setServerTestResult(res);
      if (res.ok) {
        setTestPhase('online');
      } else {
        setTestPhase('failed');
        setTestShake(true);
        schedule(() => setTestShake(false), 400);
      }
    } catch (err) {
      setServerTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Connection test failed.',
      });
      setTestPhase('failed');
      setTestShake(true);
      schedule(() => setTestShake(false), 400);
    }
  };

  const handleSaveCloud = async () => {
    setTestingCloud(true);
    try {
      const nextCfg = {
        enabled: Boolean(cloudUrl.trim() && cloudUser.trim()),
        serverUrl: cloudUrl.trim(),
        username: cloudUser.trim(),
        passwordOrToken: cloudPass,
      };
      const res = await testPersonalCloudConnection(nextCfg);
      if (res.ok) {
        savePersonalCloudConfig(nextCfg);
        pushToast({
          tone: 'success',
          title: 'Personal Hi-Fi Cloud connected',
          description: nextCfg.serverUrl,
        });
        setCloudPanelOpen(false);
      } else {
        savePersonalCloudConfig({ ...nextCfg, enabled: false });
        pushToast({ tone: 'warning', title: 'Connection failed', description: res.message });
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
        pushToast({ tone: 'success', title: res.message });
        setPlaylistLink('');
        setLinkPanelOpen(false);
      } else {
        pushToast({ tone: 'warning', title: 'Import failed', description: res.message });
      }
    } finally {
      setImportingLink(false);
    }
  };

  const handleClearCache = () => {
    if (clearCachePhase === 'clearing') return;
    setClearCachePhase('clearing');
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
      setClearCachePhase('cleared');
      pushToast({ tone: 'success', title: 'Cache cleared' });
      schedule(() => setClearCachePhase('idle'), 1800);
    }, 260);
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
    testPhase === 'online'
      ? 'sn-status-dot sn-status-dot--online'
      : testPhase === 'testing'
        ? 'sn-status-dot sn-status-dot--testing'
        : testPhase === 'failed'
          ? 'sn-status-dot sn-status-dot--failed'
          : savedServerUrl
            ? 'sn-status-dot sn-status-dot--online'
            : 'sn-status-dot';

  const storageFillPct = Math.min(100, Math.max(cacheBytes > 0 ? 6 : 0, (cacheBytes / (250 * 1024 * 1024)) * 100));

  return (
    <div className="sn-oled-page">
      <div className="sn-settings-col" style={{ gap: 22 }}>
        <h1 className="sn-oled-display-title">Settings</h1>

        {/* 1. PLAYBACK & AUDIO */}
        <motion.div className="sn-ios-group" {...sectionAnim(0)}>
          <span className="sn-ios-group__label">PLAYBACK &amp; AUDIO</span>
          <section className="sn-ios-card">
            <div className="sn-ios-row sn-ios-row--col">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
                <span className="sn-settings-badge-blue">
                  <Repeat size={16} />
                </span>
                <div className="sn-ios-row__body">
                  <span className="sn-ios-row__title">Crossfade / AutoMix</span>
                  <span className="sn-ios-row__desc">
                    Smooth equal-power dual-player blend between tracks.
                  </span>
                </div>
                <span className="sn-ios-row__value sn-tabular" style={{ color: '#0A84FF', fontWeight: 600 }}>
                  {crossfadeMs === 0 ? 'Gapless' : `${Math.round(crossfadeMs / 1000)}s`}
                </span>
              </div>
              <div style={{ paddingTop: 6, width: '100%' }}>
                <Slider
                  label="Crossfade / AutoMix"
                  min={0}
                  max={12000}
                  step={1000}
                  value={crossfadeMs}
                  formatValue={(v) => (v === 0 ? '0s' : `${Math.round(v / 1000)}s`)}
                  onChange={(val) => {
                    if (val !== crossfadeMs) triggerLightHaptic();
                    setCrossfadeMs(val);
                  }}
                />
              </div>
            </div>

            <div className="sn-ios-row">
              <span className="sn-settings-badge-blue">
                <Volume2 size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Volume Normalization</span>
                <span className="sn-ios-row__desc">
                  Levels quiet and loud songs smoothly via LoudnessEnhancer.
                </span>
              </div>
              <Switch
                label=""
                checked={normalizationEnabled}
                onChange={setNormalizationEnabled}
              />
            </div>

            <div className="sn-ios-row">
              <span className="sn-settings-badge-neutral">
                <AudioLines size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Gapless Playback</span>
                <span className="sn-ios-row__desc">
                  Seamless transitions on live albums and continuous records.
                </span>
              </div>
              <Switch
                label=""
                checked={gaplessEnabled}
                onChange={setGaplessEnabled}
              />
            </div>

            <div className="sn-ios-row sn-ios-row--col">
              <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="sn-ios-row__title">Audio Quality</span>
                <span className="sn-ios-row__desc sn-tabular">{wifiQuality}</span>
              </div>
              <SegmentedControl<'Low' | 'High' | 'Lossless'>
                ariaLabel="Audio quality"
                options={AUDIO_QUALITY_OPTIONS}
                value={wifiQuality}
                onChange={(q) => updateUiPrefs({ wifiQuality: q })}
              />
            </div>

            <TactileSettingRow onClick={() => navigate('equalizer')}>
              <span className="sn-settings-badge-blue">
                <Sliders size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Equalizer &amp; DSP</span>
                <span className="sn-ios-row__desc">
                  5-band EQ, Bass Boost, presets, and playback speed.
                </span>
              </div>
              <ChevronRight size={17} className="sn-ios-row__chevron" />
            </TactileSettingRow>
          </section>
        </motion.div>

        {/* 2. MUSIC SOURCE & FAILOVER */}
        <motion.div className="sn-ios-group" {...sectionAnim(1)}>
          <span className="sn-ios-group__label">MUSIC SOURCE &amp; FAILOVER</span>
          <section className="sn-ios-card">
            <div className="sn-ios-row sn-ios-row--col">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
                <span className="sn-settings-badge-blue">
                  <AudioLines size={16} />
                </span>
                <div className="sn-ios-row__body">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="sn-ios-row__title">Audio Resolver Engine</span>
                    <span
                      style={{
                        fontSize: 10.5,
                        fontWeight: 600,
                        letterSpacing: '0.01em',
                        color: '#64D2FF',
                        background: 'rgba(10,132,255,0.14)',
                        border: '1px solid rgba(10,132,255,0.28)',
                        borderRadius: 6,
                        padding: '2px 6px',
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      Engine: Native-OnDevice-v2
                    </span>
                  </div>
                  <span className="sn-ios-row__desc">
                    On-device NewPipeExtractor resolves full audio directly on your phone without a server.
                  </span>
                </div>
              </div>
              <div style={{ width: '100%', paddingTop: 4 }}>
                <SegmentedControl<'on_device' | 'remote'>
                  ariaLabel="Audio resolver engine"
                  options={[
                    { value: 'on_device', label: 'On-Device (Recommended)' },
                    { value: 'remote', label: 'Remote Server' },
                  ]}
                  value={playbackMode}
                  onChange={(nextMode) => {
                    setPlaybackMode(nextMode);
                    androidBridge.setPlaybackMode(nextMode);
                    pushToast({
                      tone: 'info',
                      title: nextMode === 'on_device' ? 'On-Device resolver active' : 'Remote Server resolver active',
                    });
                  }}
                />
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', paddingTop: 2 }}>
                <TactileButton
                  variant="glass"
                  loading={diagRunning}
                  leftIcon={!diagRunning ? <RefreshCw size={13} /> : undefined}
                  onClick={handleRunDiagnostics}
                >
                  {diagRunning ? 'Running Self-Test…' : 'Run Diagnostics'}
                </TactileButton>
              </div>
              {diagResult && (
                <div
                  role="status"
                  data-playback-diagnostics="true"
                  className="sn-tabular"
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: 12,
                    backgroundColor: diagResult.ok
                      ? 'rgba(48, 209, 88, 0.1)'
                      : 'rgba(255, 69, 58, 0.1)',
                    border: `1px solid ${diagResult.ok ? 'rgba(48,209,88,0.26)' : 'rgba(255,69,58,0.28)'}`,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                    fontSize: 12,
                    lineHeight: 1.4,
                    color: '#FFFFFF',
                    wordBreak: 'break-word',
                  }}
                >
                  <div>
                    <span style={{ color: 'rgba(255,255,255,0.62)' }}>Active Mode: </span>
                    <strong>{diagResult.activeMode}</strong>
                  </div>
                  <div>
                    <span style={{ color: 'rgba(255,255,255,0.62)' }}>NewPipeExtractor: </span>
                    <span style={{ color: diagResult.ok ? '#30D158' : '#FF6961' }}>
                      {diagResult.newPipeStatus}
                    </span>
                  </div>
                  {(diagResult.topMimeType || diagResult.httpProbeStatus != null) && (
                    <div>
                      <span style={{ color: 'rgba(255,255,255,0.62)' }}>Top Stream: </span>
                      <span>
                        {[
                          diagResult.topMimeType ?? 'unknown MIME',
                          diagResult.topBitrateKbps ? `${diagResult.topBitrateKbps} kbps` : null,
                          diagResult.httpProbeStatus != null ? `HTTP ${diagResult.httpProbeStatus}` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="sn-ios-row sn-ios-row--col">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
                <span className="sn-settings-badge-blue">
                  <Cloud size={16} />
                </span>
                <div className="sn-ios-row__body">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className={statusDotClass} aria-hidden="true" />
                    <span className="sn-ios-row__title">Primary Server URL</span>
                  </div>
                  <span className="sn-ios-row__desc">
                    {savedServerUrl
                      ? savedServerUrl
                      : 'Paste any Piped or Invidious URL — sanitized automatically.'}
                  </span>
                </div>
              </div>

              <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 4 }}>
                <Input
                  aria-label="Server URL"
                  placeholder="api.example.com"
                  value={apiServerUrl}
                  onChange={(e) => setApiServerUrl(e.target.value)}
                />

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <TactileButton
                    variant={savePhase === 'saved' ? 'success' : 'primary'}
                    loading={savePhase === 'saving'}
                    leftIcon={savePhase === 'saved' ? <AnimatedCheckSvg size={14} /> : undefined}
                    onClick={handleSaveServerUrl}
                  >
                    {savePhase === 'saved' ? 'Saved' : savePhase === 'saving' ? 'Saving…' : 'Save Server URL'}
                  </TactileButton>

                  <TactileButton
                    variant={
                      testPhase === 'testing'
                        ? 'testing'
                        : testPhase === 'online'
                          ? 'success-soft'
                          : testPhase === 'failed'
                            ? 'error-soft'
                            : 'glass'
                    }
                    loading={testPhase === 'testing'}
                    shake={testShake}
                    leftIcon={
                      testPhase === 'online' ? (
                        <AnimatedCheckSvg size={14} />
                      ) : testPhase === 'failed' ? (
                        <AlertCircle size={14} />
                      ) : undefined
                    }
                    onClick={() => void handleTestServerConnection()}
                  >
                    {testPhase === 'testing'
                      ? 'Testing...'
                      : testPhase === 'online'
                        ? `Online${testElapsedMs ? ` · ${testElapsedMs}ms` : ''}`
                        : testPhase === 'failed'
                          ? 'Failed'
                          : 'Test'}
                  </TactileButton>

                  {savedServerUrl && (
                    <TactileButton
                      variant="ghost"
                      onClick={() => {
                        setApiServerUrl('');
                        saveConfiguredServerUrl('');
                        setSavedServerUrl('');
                        setServerTestResult(null);
                        setTestPhase('idle');
                        setTestElapsedMs(null);
                        pushToast({ tone: 'info', title: 'Server URL cleared' });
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
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                      padding: '8px 10px',
                      borderRadius: 10,
                      backgroundColor: serverTestResult.ok
                        ? 'rgba(48, 209, 88, 0.1)'
                        : 'rgba(255, 69, 58, 0.1)',
                      border: `1px solid ${serverTestResult.ok ? 'rgba(48,209,88,0.22)' : 'rgba(255,69,58,0.24)'}`,
                      color: serverTestResult.ok ? '#30D158' : '#FF6961',
                    }}
                  >
                    {serverTestResult.checks && serverTestResult.checks.length > 1 ? (
                      serverTestResult.checks.map((c, idx) => (
                        <span key={c.url} style={{ color: c.ok ? '#30D158' : '#FF6961' }}>
                          {idx === 0 ? 'Primary' : `Backup ${idx}`} ({c.url}): {c.message}
                          {c.elapsedMs ? ` · ${c.elapsedMs}ms` : ''}
                        </span>
                      ))
                    ) : (
                      <span>{serverTestResult.message}</span>
                    )}
                  </div>
                )}

                {/* Backup Servers */}
                <div
                  style={{
                    borderTop: '1px solid rgba(255, 255, 255, 0.08)',
                    paddingTop: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                    Backup Servers (Auto-failover on 403/404/timeout)
                  </span>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <div style={{ flex: 1 }}>
                      <Input
                        aria-label="Backup Server URL"
                        placeholder="backup.example.com"
                        value={newBackupUrl}
                        onChange={(e) => setNewBackupUrl(e.target.value)}
                      />
                    </div>
                    <TactileButton variant="glass" onClick={handleAddBackupServer}>
                      Add Backup
                    </TactileButton>
                  </div>

                  <AnimatePresence initial={false}>
                    {backupServers.map((url, idx) => (
                      <motion.div
                        key={url}
                        layout={motionSafe}
                        initial={motionSafe ? { opacity: 0, y: -6, height: 0 } : undefined}
                        animate={motionSafe ? { opacity: 1, y: 0, height: 'auto' } : undefined}
                        exit={motionSafe ? { opacity: 0, height: 0, marginTop: 0 } : undefined}
                        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                        style={{ overflow: 'hidden' }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            padding: '8px 10px',
                            borderRadius: 10,
                            backgroundColor: 'rgba(255,255,255,0.05)',
                            border: '1px solid rgba(255,255,255,0.08)',
                            fontSize: 12.5,
                          }}
                        >
                          <span
                            className="sn-tabular"
                            style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                          >
                            Backup {idx + 1}: {url}
                          </span>
                          <button
                            type="button"
                            aria-label={`Remove backup server ${url}`}
                            className="sn-tactile-btn sn-tactile-btn--ghost"
                            style={{ minHeight: 30, padding: '0 8px' }}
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
            </div>

            {/* Collapsible Personal Hi-Fi Cloud */}
            <TactileSettingRow
              onClick={() => setCloudPanelOpen((v) => !v)}
              aria-expanded={cloudPanelOpen}
            >
              <span className="sn-settings-badge-neutral">
                <Cloud size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Personal Hi-Fi Cloud (OpenSubsonic)</span>
                <span className="sn-ios-row__desc">
                  {initialCloud.enabled
                    ? `Connected · ${initialCloud.serverUrl}`
                    : 'Stream FLAC & 320kbps from Navidrome or Subsonic'}
                </span>
              </div>
              <ChevronDown
                size={17}
                className={`sn-ios-row__chevron sn-chevron-rot ${cloudPanelOpen ? 'sn-chevron-rot--open' : ''}`.trim()}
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
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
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
                <div style={{ display: 'flex', gap: 8 }}>
                  <TactileButton
                    variant="primary"
                    loading={testingCloud}
                    onClick={() => void handleSaveCloud()}
                  >
                    Connect &amp; Verify
                  </TactileButton>
                  <TactileButton variant="ghost" onClick={() => setCloudPanelOpen(false)}>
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
              <span className="sn-settings-badge-neutral">
                <Link2 size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Import Link</span>
                <span className="sn-ios-row__desc">
                  Add an M3U / M3U8 playlist or direct MP3 / FLAC URL
                </span>
              </div>
              <ChevronDown
                size={17}
                className={`sn-ios-row__chevron sn-chevron-rot ${linkPanelOpen ? 'sn-chevron-rot--open' : ''}`.trim()}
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
                <div style={{ display: 'flex', gap: 8 }}>
                  <TactileButton
                    variant="primary"
                    loading={importingLink}
                    onClick={() => void handleImportPlaylistLink()}
                  >
                    Import &amp; Play
                  </TactileButton>
                  <TactileButton variant="ghost" onClick={() => setLinkPanelOpen(false)}>
                    Cancel
                  </TactileButton>
                </div>
              </div>
            </CollapsibleSection>

            {/* Local Import */}
            <TactileSettingRow
              onClick={() => {
                if (androidBridge.isAndroid()) androidBridge.pickSafAudioFiles();
                else navigate('local-files');
              }}
            >
              <span className="sn-settings-badge-neutral">
                <Smartphone size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">On this phone</span>
                <span className="sn-ios-row__desc">
                  Import MP3, FLAC, WAV, and M4A tracks stored locally
                </span>
              </div>
              <ChevronRight size={17} className="sn-ios-row__chevron" />
            </TactileSettingRow>
          </section>
        </motion.div>

        {/* 3. HOME FEED & DISCOVERY */}
        <motion.div className="sn-ios-group" {...sectionAnim(2)}>
          <span className="sn-ios-group__label">HOME FEED &amp; DISCOVERY</span>
          <section className="sn-ios-card">
            <div className="sn-ios-row sn-ios-row--col">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
                <span className="sn-settings-badge-blue">
                  <Globe size={16} />
                </span>
                <div className="sn-ios-row__body">
                  <span className="sn-ios-row__title">Default Chart Region</span>
                  <span className="sn-ios-row__desc">
                    Synced with the region selector on Home.
                  </span>
                </div>
              </div>
              <div style={{ width: '100%', paddingTop: 4 }}>
                <SegmentedControl<ChartRegion>
                  ariaLabel="Default chart region"
                  options={CHART_REGIONS}
                  value={chartRegion}
                  onChange={(nextRegion) => updateUiPrefs({ chartRegion: nextRegion })}
                />
              </div>
            </div>

            <div className="sn-ios-row">
              <span className="sn-settings-badge-neutral">
                <AudioLines size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Hide DJ mixes &amp; remixes</span>
                <span className="sn-ios-row__desc">
                  Removes nonstop DJ sets, mashups, karaoke, slowed, and tribute entries from Home charts.
                </span>
              </div>
              <Switch
                label=""
                checked={hideDjRemixes}
                onChange={(v) => updateUiPrefs({ hideDjRemixes: v })}
              />
            </div>
          </section>
        </motion.div>

        {/* 4. STORAGE & DOWNLOADS */}
        <motion.div className="sn-ios-group" {...sectionAnim(3)}>
          <span className="sn-ios-group__label">STORAGE &amp; DOWNLOADS</span>
          <section className="sn-ios-card">
            <div className="sn-ios-row sn-ios-row--col">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
                <span className="sn-settings-badge-blue">
                  <HardDrive size={16} />
                </span>
                <div className="sn-ios-row__body">
                  <span className="sn-ios-row__title">Offline Cache &amp; Lyrics</span>
                  <span className="sn-ios-row__desc">{cacheCountLabel}</span>
                </div>
                <span className="sn-ios-row__value sn-tabular" style={{ fontWeight: 600, color: '#FFFFFF' }}>
                  {formatBytesMb(cacheBytes)}
                </span>
              </div>
              <div className="sn-storage-track" aria-hidden="true">
                <div className="sn-storage-fill" style={{ width: `${storageFillPct}%` }} />
              </div>
              <div style={{ display: 'flex', gap: 8, paddingTop: 2 }}>
                <TactileButton
                  variant={clearCachePhase === 'cleared' ? 'success' : 'glass'}
                  loading={clearCachePhase === 'clearing'}
                  leftIcon={
                    clearCachePhase === 'cleared' ? (
                      <AnimatedCheckSvg size={14} />
                    ) : (
                      <Trash2 size={13} />
                    )
                  }
                  onClick={handleClearCache}
                >
                  {clearCachePhase === 'cleared'
                    ? 'Cleared'
                    : clearCachePhase === 'clearing'
                      ? 'Clearing…'
                      : 'Clear Cache'}
                </TactileButton>
              </div>
            </div>

            <TactileSettingRow onClick={() => navigate('downloads')}>
              <span className="sn-settings-badge-neutral">
                <Download size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Manage Downloads</span>
                <span className="sn-ios-row__desc">
                  Inspect or remove cached offline tracks
                </span>
              </div>
              <ChevronRight size={17} className="sn-ios-row__chevron" />
            </TactileSettingRow>
          </section>
        </motion.div>

        {/* 5. NEW YEAR 2027 EDITION */}
        <motion.div className="sn-ios-group" {...sectionAnim(4)}>
          <span className="sn-ios-group__label">NEW YEAR 2027 EDITION</span>
          <section className="sn-ios-card">
            <div className="sn-ios-row">
              <span className="sn-settings-badge-blue" style={{ backgroundColor: 'rgba(245, 208, 138, 0.16)', color: '#F5D08A' }}>
                <Sparkles size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Enable New Year 2027 Theme</span>
                <span className="sn-ios-row__desc">
                  Auto-active Dec 30, 2026 – Jan 3, 2027. Shows the Obsidian &amp; Champagne Gold countdown card on Home.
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

            <div className="sn-ios-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <TactileButton
                variant="glass"
                leftIcon={<Timer size={14} style={{ color: '#F5D08A' }} />}
                onClick={() => {
                  triggerLightHaptic();
                  useNewYearStore.getState().openDropSheet(usePlayerStore.getState().currentTrack);
                }}
              >
                Preview Midnight 2027 Drop
              </TactileButton>
              <TactileButton
                variant="glass"
                leftIcon={<Sparkles size={14} style={{ color: '#F5D08A' }} />}
                onClick={() => {
                  triggerLightHaptic();
                  useNewYearStore.getState().openReplayDeck();
                }}
              >
                Open 2026 Replay
              </TactileButton>
            </div>
          </section>
        </motion.div>

        {/* 6. ABOUT */}
        <motion.div className="sn-ios-group" {...sectionAnim(5)}>
          <span className="sn-ios-group__label">ABOUT</span>
          <AboutSonoraCard />
          <section className="sn-ios-card" style={{ marginTop: 4 }}>
            <TactileSettingRow onClick={() => navigate('settings-account')}>
              <span className="sn-settings-badge-neutral">
                <User size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">
                  {currentUser.isGuest ? 'Account & Cloud Sync' : currentUser.displayName}
                </span>
              </div>
              <ChevronRight size={17} className="sn-ios-row__chevron" />
            </TactileSettingRow>

            <TactileSettingRow onClick={() => navigate('settings-privacy')}>
              <span className="sn-settings-badge-neutral">
                <Shield size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Privacy &amp; Data</span>
              </div>
              <ChevronRight size={17} className="sn-ios-row__chevron" />
            </TactileSettingRow>
          </section>
        </motion.div>
      </div>
    </div>
  );
};

export const AudioSettingsPage: React.FC = () => {
  const {
    volume,
    crossfadeMs,
    gaplessEnabled,
    normalizationEnabled,
    monoAudio,
    playbackSpeed,
    outputDevices,
    selectedDeviceId,
    setVolume,
    setCrossfadeMs,
    setGaplessEnabled,
    setNormalizationEnabled,
    setMonoAudio,
    setPlaybackSpeed,
    setSelectedDeviceId,
  } = usePlayerStore();
  const navigate = useNavigationStore((s) => s.navigate);

  return (
    <div className="sn-page-container">
      <div className="sn-settings-col">
        <h1 style={{ fontSize: 28, fontWeight: 700 }}>Settings</h1>
        <SettingsNavBar active="settings-audio" />

        <section className="sn-settings-section">
          <h2 className="sn-settings-section__title">Playback</h2>
          <Slider label="Master volume" min={0} max={100} value={Math.round(volume * 100)} formatValue={(v) => `${v}%`} onChange={(v) => setVolume(v / 100)} />
          <Slider label="Playback speed" min={0.5} max={2.0} step={0.05} value={playbackSpeed} formatValue={(v) => `${v.toFixed(2)}x`} onChange={setPlaybackSpeed} />
          <Slider label="Crossfade songs" min={0} max={12} value={Math.round(crossfadeMs / 1000)} formatValue={(v) => (v === 0 ? 'Off' : `${v}s`)} onChange={(v) => setCrossfadeMs(v * 1000)} />
          <Switch label="Gapless playback" checked={gaplessEnabled} onChange={setGaplessEnabled} />
          <Switch label="Normalize volume (ReplayGain)" checked={normalizationEnabled} onChange={setNormalizationEnabled} />
          <Switch label="Mono audio" checked={monoAudio} onChange={setMonoAudio} />
        </section>

        <section className="sn-settings-section">
          <h2 className="sn-settings-section__title">Audio output device</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {outputDevices.map((d) => (
              <button
                key={d.id}
                type="button"
                className={`sn-chip ${selectedDeviceId === d.id ? 'sn-chip--active' : ''}`.trim()}
                onClick={() => setSelectedDeviceId(d.id)}
              >
                {d.name}
              </button>
            ))}
          </div>
          <div>
            <Button variant="secondary" size="sm" onClick={() => navigate('equalizer')}>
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
    pushToast({ tone: 'warning', title: 'Listening history cleared' });
  };

  const handleExportLibrary = async () => {
    const res = await tauriClient.libraryExportJson();
    if (res.ok) {
      const json = JSON.stringify(res.data, null, 2);
      await navigator.clipboard?.writeText(json);
      pushToast({ tone: 'success', title: 'Library JSON copied to clipboard' });
    } else {
      pushToast({ tone: 'warning', title: 'Export requires desktop runtime', description: res.error.message });
    }
  };

  return (
    <div className="sn-page-container">
      <div className="sn-settings-col">
        <h1 style={{ fontSize: 28, fontWeight: 700 }}>Settings</h1>
        <SettingsNavBar active="settings-privacy" />

        <section className="sn-settings-section">
          <h2 className="sn-settings-section__title">Privacy &amp; External Lookups</h2>
          <Switch label="Record listening history" checked={saveHistory} onChange={setSaveHistory} />
          <Switch label="Private listening session" checked={privateSession} onChange={setPrivateSession} />
          <Switch label="Allow LRCLIB lyrics lookup" checked={lrclibOptIn} onChange={setLrclibOptIn} />
          <Switch label="Allow MusicBrainz metadata enrichment" checked={musicbrainzOptIn} onChange={setMusicbrainzOptIn} />
        </section>

        <section className="sn-settings-section">
          <h2 className="sn-settings-section__title">Your Data</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <Button variant="secondary" size="sm" leftIcon={<Download size={14} />} onClick={() => void handleExportLibrary()}>
              Export library metadata (JSON)
            </Button>
            <Button variant="danger" size="sm" leftIcon={<Trash2 size={14} />} onClick={() => void handleClearHistory()}>
              Clear listening history
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
};

export const AccountSettingsPage: React.FC = () => {
  const { currentUser, sessionToken, setCurrentUser, hydrateAll } = useLibraryStore();
  const pushToast = useUiStore((s) => s.pushToast);

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [syncUrl, setSyncUrl] = useState(currentUser.syncServerUrl ?? '');
  const [error, setError] = useState<string | null>(null);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (mode === 'register') {
      const res = await tauriClient.authRegister({
        username,
        email: email.trim() || null,
        password,
        displayName: displayName || username,
      });
      if (res.ok) {
        setCurrentUser(res.data.user, res.data.sessionToken);
        await hydrateAll();
        setPassword('');
        pushToast({ tone: 'success', title: `Welcome, ${res.data.user.displayName}` });
      } else {
        setError(res.error.message);
      }
    } else {
      const res = await tauriClient.authLogin(username, password);
      if (res.ok) {
        setCurrentUser(res.data.user, res.data.sessionToken);
        await hydrateAll();
        setPassword('');
        pushToast({ tone: 'success', title: `Signed in as ${res.data.user.displayName}` });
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
      pushToast({ tone: 'info', title: 'Signed out to Guest Mode' });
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
      pushToast({ tone: 'success', title: 'Sync server saved' });
    }
  };

  const handleDeleteAccount = async () => {
    const res = await tauriClient.authDeleteAccount();
    if (res.ok) {
      setCurrentUser(res.data, null);
      await hydrateAll();
      pushToast({ tone: 'warning', title: 'Account deleted' });
    } else {
      pushToast({ tone: 'error', title: 'Could not delete account', description: res.error.message });
    }
  };

  return (
    <div className="sn-page-container">
      <div className="sn-settings-col">
        <h1 style={{ fontSize: 28, fontWeight: 700 }}>Settings</h1>
        <SettingsNavBar active="settings-account" />

        <section className="sn-settings-section">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 className="sn-settings-section__title">
              {currentUser.isGuest ? 'Account' : `Signed in as @${currentUser.username}`}
            </h2>
            <Badge tone={currentUser.isGuest ? 'neutral' : 'success'}>
              {currentUser.isGuest ? 'Guest Mode' : 'Signed In'}
            </Badge>
          </div>

          {currentUser.isGuest ? (
            <form onSubmit={(e) => void handleAuthSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 420 }}>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className={`sn-chip ${mode === 'login' ? 'sn-chip--active' : ''}`.trim()}
                  onClick={() => setMode('login')}
                >
                  <LogIn size={13} /> Login
                </button>
                <button
                  type="button"
                  className={`sn-chip ${mode === 'register' ? 'sn-chip--active' : ''}`.trim()}
                  onClick={() => setMode('register')}
                >
                  <UserPlus size={13} /> Register
                </button>
              </div>
              <Input label={mode === 'login' ? 'Username or Email' : 'Username'} value={username} onChange={(e) => setUsername(e.target.value)} />
              {mode === 'register' && (
                <>
                  <Input label="Email (optional)" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                  <Input label="Display Name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
                </>
              )}
              <Input label="Password (min 8 chars)" type="password" value={password} onChange={(e) => setPassword(e.target.value)} error={error} />
              <div>
                <Button type="submit" variant="primary" size="md">
                  {mode === 'login' ? 'Sign In' : 'Create Account'}
                </Button>
              </div>
            </form>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>
                Credentials are protected with Argon2id hashing and SHA-256 session tokens in SQLite.
              </p>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button variant="secondary" size="sm" leftIcon={<LogOut size={14} />} onClick={() => void handleLogout()}>
                  Sign out
                </Button>
                <Button variant="danger" size="sm" leftIcon={<Trash2 size={14} />} onClick={() => void handleDeleteAccount()}>
                  Delete account
                </Button>
              </div>
            </div>
          )}
        </section>

        <section className="sn-settings-section">
          <h2 className="sn-settings-section__title">Cloud Sync Server</h2>
          <p style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>
            Connect an optional self-hosted SONORA Sync API endpoint to synchronize playlists and settings across devices.
          </p>
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', maxWidth: 520 }}>
            <div style={{ flex: 1 }}>
              <Input
                label="Sync Server URL"
                placeholder="https://sync.your-domain.org"
                value={syncUrl}
                onChange={(e) => setSyncUrl(e.target.value)}
              />
            </div>
            <Button variant="secondary" size="md" onClick={() => void handleSaveSync()}>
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
    'Signed updates use tauri-plugin-updater when built with release signing keys.'
  );

  const handleCheckUpdates = async () => {
    setChecking(true);
    try {
      const res = await tauriClient.updaterCheck();
      if (res.ok) {
        setStatusMessage(res.data.message);
        pushToast({
          tone: res.data.status === 'update_available' ? 'success' : 'info',
          title:
            res.data.status === 'update_available'
              ? `Update available (v${res.data.availableVersion})`
              : `Sonora v${res.data.currentVersion}`,
          description: res.data.message,
        });
      } else {
        setStatusMessage(res.error.message);
        pushToast({ tone: 'info', title: 'Desktop Runtime Required', description: res.error.message });
      }
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="sn-page-container">
      <div className="sn-settings-col">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <h1 style={{ fontSize: 28, fontWeight: 700, letterSpacing: '-0.5px' }}>Update Center</h1>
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
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <CheckCircle2 size={20} style={{ color: 'var(--status-success)', flexShrink: 0 }} />
            <div>
              <div className="sn-tabular" style={{ fontWeight: 600, fontSize: 15 }}>
                Sonora v{appVersion}
              </div>
              <div style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                {statusMessage}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
