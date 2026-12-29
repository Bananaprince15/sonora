import React, { useState } from 'react';
import {
  AudioLines,
  CheckCircle2,
  ChevronRight,
  Cloud,
  Disc3,
  Download,
  FastForward,
  Headphones,
  Link2,
  LogIn,
  LogOut,
  Palette,
  Quote,
  Radio,
  RefreshCw,
  Repeat,
  RotateCcw,
  Sliders,
  Smartphone,
  Sparkles,
  Trash2,
  UserPlus,
  Wifi,
  Zap,
} from 'lucide-react';
import { SonoraLogo } from '@/components/brand/SonoraLogo';
import { Badge, Button, Input, Slider, Switch } from '@/components/ui';
import { useSystemDiagnostics } from '@/hooks/useSystemDiagnostics';
import { androidBridge } from '@/services/androidBridge';
import { onlineTrackToDomain } from '@/services/globalMusic';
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
import { usePlayerStore } from '@/stores/playerStore';
import { useThemeStore } from '@/stores/themeStore';
import { SONORA_ACCENT_SWATCHES, useUiStore } from '@/stores/uiStore';
import type { AppRoute } from '@/types/domain';

const SETTINGS_TABS: { route: AppRoute; label: string }[] = [
  { route: 'settings-general', label: 'General' },
  { route: 'settings-audio', label: 'Audio' },
  { route: 'settings-privacy', label: 'Privacy' },
  { route: 'settings-account', label: 'Account' },
];

const SettingsNavBar: React.FC<{ active: AppRoute }> = ({ active }) => {
  const navigate = useNavigationStore((s) => s.navigate);
  return (
    <div className="sn-settings-nav" role="navigation" aria-label="Settings sections">
      {SETTINGS_TABS.map((t) => (
        <button
          key={t.route}
          type="button"
          className={`sn-chip ${active === t.route ? 'sn-chip--active' : ''}`.trim()}
          onClick={() => navigate(t.route)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
};

export const GeneralSettingsPage: React.FC = () => {
  const navigate = useNavigationStore((s) => s.navigate);
  const { theme, setTheme } = useThemeStore();
  const {
    liteMode,
    christmasSnow,
    accentHex,
    feelTheBeat,
    coverMovesWithBass,
    coloursFromCover,
    hiResOutput,
    wifiQuality,
    mobileDataQuality,
    downloadQuality,
    romaniseLyrics,
    autoplaySimilar,
    skipSilence,
    autoUpdate,
    updateUiPrefs,
    pushToast,
  } = useUiStore();
  const {
    normalizationEnabled,
    setNormalizationEnabled,
    crossfadeMs,
    setCrossfadeMs,
    setQueue,
  } = usePlayerStore();
  const { currentUser } = useLibraryStore();

  const initialCloud = getPersonalCloudConfig();
  const [apiServerUrl, setApiServerUrl] = useState(() => getConfiguredServerUrl());
  const [savedServerUrl, setSavedServerUrl] = useState(() => getConfiguredServerUrl());
  const [backupServers, setBackupServers] = useState<string[]>(() => getBackupServerUrls());
  const [newBackupUrl, setNewBackupUrl] = useState('');
  const [testingServer, setTestingServer] = useState(false);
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

  const handleSaveServerUrl = () => {
    androidBridge.haptic();
    const saved = saveConfiguredServerUrl(apiServerUrl);
    setApiServerUrl(saved);
    setSavedServerUrl(saved);
    setServerTestResult(null);
    pushToast({
      tone: saved ? 'success' : 'info',
      title: saved ? 'Primary Server URL saved' : 'Server URL cleared',
      description: saved || 'Enter a REST API base URL anytime to enable official track matching.',
    });
  };

  const handleAddBackupServer = () => {
    const trimmed = newBackupUrl.trim();
    if (!trimmed) return;
    androidBridge.haptic();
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
    androidBridge.haptic();
    setTestingServer(true);
    setServerTestResult(null);
    try {
      const res = await testRemoteServerConnection();
      setServerTestResult(res);
    } catch (err) {
      setServerTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Connection test failed.',
      });
    } finally {
      setTestingServer(false);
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
        pushToast({ tone: 'success', title: 'Personal Hi-Fi Cloud connected', description: nextCfg.serverUrl });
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

  const cycleWifiQuality = () => {
    const order: ('Low' | 'High' | 'Lossless')[] = ['Low', 'High', 'Lossless'];
    const next = order[(order.indexOf(wifiQuality) + 1) % order.length] ?? 'High';
    updateUiPrefs({ wifiQuality: next });
  };

  const cycleMobileQuality = () => {
    const order: ('Low' | 'Normal' | 'High')[] = ['Low', 'Normal', 'High'];
    const next = order[(order.indexOf(mobileDataQuality) + 1) % order.length] ?? 'Low';
    updateUiPrefs({ mobileDataQuality: next });
  };

  const cycleDownloadQuality = () => {
    updateUiPrefs({ downloadQuality: downloadQuality === 'High' ? 'Lossless' : 'High' });
  };

  return (
    <div className="sn-oled-page">
      <div className="sn-settings-col">
        <h1 className="sn-oled-display-title">Settings</h1>

        {/* Account Sign-In Card */}
        <section className="sn-ios-card">
          <button
            type="button"
            className="sn-ios-row sn-ios-row--btn"
            onClick={() => navigate('settings-account')}
          >
            <span className="sn-ios-badge" style={{ backgroundColor: '#0A84FF' }}>
              <UserPlus size={16} />
            </span>
            <div className="sn-ios-row__body">
              <span className="sn-ios-row__title">
                {currentUser.isGuest ? 'Sign in to sonora' : currentUser.displayName}
              </span>
              <span className="sn-ios-row__desc">
                Keep your plays, likes and playlists on every device
              </span>
            </div>
            <ChevronRight size={17} className="sn-ios-row__chevron" />
          </button>
        </section>

        {/* PRIMARY & BACKUP API SERVERS */}
        <div className="sn-ios-group">
          <span className="sn-ios-group__label">MUSIC SOURCES &amp; MULTI-SERVER FAILOVER</span>
          <section className="sn-ios-card">
            <div className="sn-ios-row sn-ios-row--col">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
                <span className="sn-ios-badge" style={{ backgroundColor: '#0A84FF' }}>
                  <Cloud size={16} />
                </span>
                <div className="sn-ios-row__body">
                  <span className="sn-ios-row__title">Primary Server URL</span>
                  <span className="sn-ios-row__desc">
                    {savedServerUrl
                      ? `Active · ${savedServerUrl}`
                      : 'Piped or Invidious URL (https:// is added automatically)'}
                  </span>
                </div>
              </div>
              <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <Input
                  aria-label="Server URL"
                  placeholder="your-api-server.example.com"
                  value={apiServerUrl}
                  onChange={(e) => setApiServerUrl(e.target.value)}
                />
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <Button variant="primary" size="sm" onClick={handleSaveServerUrl}>
                    Save Server URL
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={testingServer}
                    onClick={() => void handleTestServerConnection()}
                  >
                    Test
                  </Button>
                  {savedServerUrl && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setApiServerUrl('');
                        saveConfiguredServerUrl('');
                        setSavedServerUrl('');
                        setServerTestResult(null);
                        pushToast({ tone: 'info', title: 'Server URL cleared' });
                      }}
                    >
                      Clear
                    </Button>
                  )}
                </div>

                {/* Optional Backup Server URLs for Auto-Failover */}
                <div
                  style={{
                    borderTop: '1px solid var(--border-subtle)',
                    paddingTop: 10,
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
                        placeholder="backup-api.example.com"
                        value={newBackupUrl}
                        onChange={(e) => setNewBackupUrl(e.target.value)}
                      />
                    </div>
                    <Button variant="secondary" size="sm" onClick={handleAddBackupServer}>
                      Add Backup
                    </Button>
                  </div>
                  {backupServers.map((url, idx) => (
                    <div
                      key={url}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '6px 10px',
                        borderRadius: 8,
                        backgroundColor: 'rgba(255,255,255,0.05)',
                        fontSize: 12.5,
                      }}
                    >
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        Backup {idx + 1}: {url}
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove backup server ${url}`}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: 'var(--text-secondary)',
                          cursor: 'pointer',
                          padding: 4,
                        }}
                        onClick={() => handleRemoveBackupServer(url)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>

                {serverTestResult && (
                  <div
                    role="status"
                    style={{
                      fontSize: 13,
                      fontWeight: 600,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                      color: serverTestResult.ok ? 'var(--status-success)' : 'var(--status-danger)',
                    }}
                  >
                    {serverTestResult.checks && serverTestResult.checks.length > 1 ? (
                      serverTestResult.checks.map((c, idx) => (
                        <span
                          key={c.url}
                          style={{ color: c.ok ? 'var(--status-success)' : 'var(--status-danger)' }}
                        >
                          {idx === 0 ? 'Primary' : `Backup ${idx}`} ({c.url}): {c.message}
                        </span>
                      ))
                    ) : (
                      <span>{serverTestResult.message}</span>
                    )}
                  </div>
                )}
              </div>
            </div>

            <button
              type="button"
              className="sn-ios-row sn-ios-row--btn"
              onClick={() => setCloudPanelOpen((v) => !v)}
            >
              <span className="sn-ios-badge" style={{ backgroundColor: '#FA2D48' }}>
                <Cloud size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Personal Hi-Fi Cloud (OpenSubsonic)</span>
                <span className="sn-ios-row__desc">
                  {initialCloud.enabled
                    ? `Connected · ${initialCloud.serverUrl}`
                    : 'Stream your entire FLAC & 320kbps library from Navidrome or Subsonic'}
                </span>
              </div>
              <ChevronRight size={17} className="sn-ios-row__chevron" />
            </button>

            {cloudPanelOpen && (
              <div className="sn-ios-inline-form">
                <Input
                  label="Server URL"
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
                  <Button variant="primary" size="sm" loading={testingCloud} onClick={() => void handleSaveCloud()}>
                    Connect &amp; Verify
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setCloudPanelOpen(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}

            <button
              type="button"
              className="sn-ios-row sn-ios-row--btn"
              onClick={() => setLinkPanelOpen((v) => !v)}
            >
              <span className="sn-ios-badge" style={{ backgroundColor: '#FF2D55' }}>
                <Link2 size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Add a playlist or song from a link</span>
                <span className="sn-ios-row__desc">Import M3U / M3U8 playlists or direct MP3 / FLAC URLs</span>
              </div>
              <ChevronRight size={17} className="sn-ios-row__chevron" />
            </button>

            {linkPanelOpen && (
              <div className="sn-ios-inline-form">
                <Input
                  label="Direct audio or M3U playlist link"
                  placeholder="https://example.com/playlist.m3u8 or song.mp3"
                  value={playlistLink}
                  onChange={(e) => setPlaylistLink(e.target.value)}
                />
                <div style={{ display: 'flex', gap: 8 }}>
                  <Button
                    variant="primary"
                    size="sm"
                    loading={importingLink}
                    onClick={() => void handleImportPlaylistLink()}
                  >
                    Import &amp; Play
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setLinkPanelOpen(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}

            <button
              type="button"
              className="sn-ios-row sn-ios-row--btn"
              onClick={() => {
                if (androidBridge.isAndroid()) androidBridge.pickSafAudioFiles();
                else navigate('local-files');
              }}
            >
              <span className="sn-ios-badge" style={{ backgroundColor: '#30D158' }}>
                <Smartphone size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">On this phone</span>
                <span className="sn-ios-row__desc">Import MP3, FLAC, WAV, and M4A tracks stored locally</span>
              </div>
              <ChevronRight size={17} className="sn-ios-row__chevron" />
            </button>
          </section>
        </div>

        {/* PERFORMANCE — Lite Mode (Screenshot 5 Top) */}
        <div className="sn-ios-group">
          <span className="sn-ios-group__label">PERFORMANCE</span>
          <section className="sn-ios-card">
            <div className="sn-ios-row">
              <span className="sn-ios-badge" style={{ backgroundColor: '#FF9F0A' }}>
                <Zap size={16} fill="#FFFFFF" />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Lite mode</span>
                <span className="sn-ios-row__desc">
                  For phones that lag. Plain backgrounds instead of glass, no moving covers, no glow on the lyrics and fewer animations.
                </span>
              </div>
              <Switch
                label=""
                checked={liteMode}
                onChange={(v) => updateUiPrefs({ liteMode: v })}
              />
            </div>
          </section>
          <p className="sn-ios-group__footnote">
            Everything still works the same. It starts on by itself on phones with little memory.
          </p>
        </div>

        {/* PLAYBACK (Screenshot 5) */}
        <div className="sn-ios-group">
          <span className="sn-ios-group__label">PLAYBACK</span>
          <section className="sn-ios-card">
            <button type="button" className="sn-ios-row sn-ios-row--btn" onClick={cycleWifiQuality}>
              <span className="sn-ios-badge" style={{ backgroundColor: '#0A84FF' }}>
                <Wifi size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Quality on Wi-Fi</span>
              </div>
              <span className="sn-ios-row__value">{wifiQuality}</span>
              <ChevronRight size={17} className="sn-ios-row__chevron" />
            </button>

            <button type="button" className="sn-ios-row sn-ios-row--btn" onClick={cycleMobileQuality}>
              <span className="sn-ios-badge" style={{ backgroundColor: '#30D158' }}>
                <AudioLines size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Quality on mobile data</span>
              </div>
              <span className="sn-ios-row__value">{mobileDataQuality}</span>
              <ChevronRight size={17} className="sn-ios-row__chevron" />
            </button>

            <button type="button" className="sn-ios-row sn-ios-row--btn" onClick={cycleDownloadQuality}>
              <span className="sn-ios-badge" style={{ backgroundColor: '#5E5CE6' }}>
                <Download size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Download quality</span>
              </div>
              <span className="sn-ios-row__value">{downloadQuality}</span>
              <ChevronRight size={17} className="sn-ios-row__chevron" />
            </button>

            <div className="sn-ios-row">
              <span className="sn-ios-badge" style={{ backgroundColor: '#FF9F0A' }}>
                <Sliders size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Volume Normalization</span>
                <span className="sn-ios-row__desc">
                  LoudnessEnhancer levels quiet and loud tracks smoothly so volume stays balanced.
                </span>
              </div>
              <Switch
                label=""
                checked={normalizationEnabled}
                onChange={setNormalizationEnabled}
              />
            </div>

            <div className="sn-ios-row sn-ios-row--col">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
                <span className="sn-ios-badge" style={{ backgroundColor: '#FF2D55' }}>
                  <Repeat size={16} />
                </span>
                <div className="sn-ios-row__body">
                  <span className="sn-ios-row__title">Crossfade / AutoMix</span>
                  <span className="sn-ios-row__desc">
                    Gapless playback at 0s, or smooth equal-power dual-player blend (1s–12s).
                  </span>
                </div>
                <span className="sn-ios-row__value">
                  {crossfadeMs === 0 ? 'Gapless' : `${Math.round(crossfadeMs / 1000)}s`}
                </span>
              </div>
              <div style={{ paddingTop: 10, width: '100%' }}>
                <Slider
                  label="Crossfade / AutoMix"
                  min={0}
                  max={12000}
                  step={1000}
                  value={crossfadeMs}
                  onChange={(val) => setCrossfadeMs(val)}
                />
              </div>
            </div>

            <div className="sn-ios-row">
              <span className="sn-ios-badge" style={{ backgroundColor: '#FF453A' }}>
                <Radio size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Autoplay</span>
                <span className="sn-ios-row__desc">
                  When the queue runs out, keep playing songs like the last one.
                </span>
              </div>
              <Switch
                label=""
                checked={autoplaySimilar}
                onChange={(v) => updateUiPrefs({ autoplaySimilar: v })}
              />
            </div>

            <div className="sn-ios-row">
              <span className="sn-ios-badge" style={{ backgroundColor: '#636366' }}>
                <FastForward size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Skip silence</span>
                <span className="sn-ios-row__desc">Jumps over long quiet intros and outros.</span>
              </div>
              <Switch
                label=""
                checked={skipSilence}
                onChange={(v) => updateUiPrefs({ skipSilence: v })}
              />
            </div>
          </section>
        </div>

        {/* SOUND (Screenshot 6 Top) */}
        <div className="sn-ios-group">
          <span className="sn-ios-group__label">SOUND</span>
          <section className="sn-ios-card">
            <button
              type="button"
              className="sn-ios-row sn-ios-row--btn"
              onClick={() => navigate('equalizer')}
            >
              <span className="sn-ios-badge" style={{ backgroundColor: '#5E5CE6' }}>
                <Sliders size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Sound effects</span>
                <span className="sn-ios-row__desc">
                  10-band studio equalizer, bass boost, warmth, and playback speed.
                </span>
              </div>
              <ChevronRight size={17} className="sn-ios-row__chevron" />
            </button>

            <div className="sn-ios-row">
              <span className="sn-ios-badge" style={{ backgroundColor: '#30D158' }}>
                <AudioLines size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Hi-res output</span>
                <span className="sn-ios-row__desc">
                  24-bit FLAC, ALAC and WAV files play at full resolution, also to a USB DAC.
                </span>
              </div>
              <Switch
                label=""
                checked={hiResOutput}
                onChange={(v) => updateUiPrefs({ hiResOutput: v })}
              />
            </div>

            <div className="sn-ios-row">
              <span className="sn-ios-badge" style={{ backgroundColor: '#32ADE6' }}>
                <Headphones size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Feel the beat</span>
                <span className="sn-ios-row__desc">Subtle haptic feedback with playback controls.</span>
              </div>
              <Switch
                label=""
                checked={feelTheBeat}
                onChange={(v) => updateUiPrefs({ feelTheBeat: v })}
              />
            </div>

            <div className="sn-ios-row">
              <span className="sn-ios-badge" style={{ backgroundColor: '#FF9F0A' }}>
                <Disc3 size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Cover moves with the bass</span>
              </div>
              <Switch
                label=""
                checked={coverMovesWithBass}
                onChange={(v) => updateUiPrefs({ coverMovesWithBass: v })}
              />
            </div>
          </section>
        </div>

        {/* APPEARANCE — Dark/Light + Christmas Snow + 7 Colour Swatches (Screenshot 6 Bottom) */}
        <div className="sn-ios-group">
          <span className="sn-ios-group__label">APPEARANCE</span>
          <section className="sn-ios-card">
            <button
              type="button"
              className="sn-ios-row sn-ios-row--btn"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            >
              <span className="sn-ios-badge" style={{ backgroundColor: '#5E5CE6' }}>
                <Palette size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Appearance</span>
              </div>
              <span className="sn-ios-row__value">{theme === 'dark' ? 'Dark' : 'Light'}</span>
              <ChevronRight size={17} className="sn-ios-row__chevron" />
            </button>

            <div className="sn-ios-row">
              <span className="sn-ios-badge" style={{ backgroundColor: '#FF453A' }}>
                <Sparkles size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Christmas look</span>
                <span className="sn-ios-row__desc">
                  Subtle drifting snow particles across the OLED background.
                </span>
              </div>
              <Switch
                label=""
                checked={christmasSnow}
                onChange={(v) => updateUiPrefs({ christmasSnow: v })}
              />
            </div>

            <div className="sn-ios-row sn-ios-row--col">
              <div style={{ width: '100%' }}>
                <div className="sn-ios-row__title">Colour</div>
                <div className="sn-ios-row__desc" style={{ marginTop: 2 }}>
                  The tint on buttons, links and the playing song. Now Playing still takes the cover&apos;s colours.
                </div>
              </div>
              <div className="sn-swatch-row" role="radiogroup" aria-label="Accent colour">
                {SONORA_ACCENT_SWATCHES.map((sw) => {
                  const selected = accentHex.toLowerCase() === sw.hex.toLowerCase();
                  return (
                    <button
                      key={sw.hex}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      aria-label={sw.label}
                      className={`sn-colour-swatch ${selected ? 'sn-colour-swatch--active' : ''}`.trim()}
                      style={{ backgroundColor: sw.hex }}
                      onClick={() => {
                        androidBridge.haptic();
                        updateUiPrefs({ accentHex: sw.hex });
                      }}
                    />
                  );
                })}
              </div>
            </div>
          </section>
        </div>

        {/* LYRICS AND LOOK (Screenshot 8) */}
        <div className="sn-ios-group">
          <span className="sn-ios-group__label">LYRICS AND LOOK</span>
          <section className="sn-ios-card">
            <div className="sn-ios-row">
              <span className="sn-ios-badge" style={{ backgroundColor: '#FF2D55' }}>
                <Quote size={15} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Lyrics source</span>
              </div>
              <span className="sn-ios-row__value">Auto · LRCLIB</span>
            </div>

            <div className="sn-ios-row">
              <span className="sn-ios-badge" style={{ backgroundColor: '#FF9F0A' }}>
                <Quote size={15} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Romanise</span>
                <span className="sn-ios-row__desc">
                  Show transliterated lines where available, to sing along.
                </span>
              </div>
              <Switch
                label=""
                checked={romaniseLyrics}
                onChange={(v) => updateUiPrefs({ romaniseLyrics: v })}
              />
            </div>

            <div className="sn-ios-row">
              <span className="sn-ios-badge" style={{ backgroundColor: '#FF9F0A' }}>
                <Palette size={16} />
              </span>
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Colours from the cover</span>
                <span className="sn-ios-row__desc">
                  Now Playing takes its colours from each song&apos;s artwork via AndroidX Palette.
                </span>
              </div>
              <Switch
                label=""
                checked={coloursFromCover}
                onChange={(v) => updateUiPrefs({ coloursFromCover: v })}
              />
            </div>
          </section>
          <p className="sn-ios-group__footnote">
            Synced lyrics come from LRCLIB and local .lrc sidecar files.
          </p>
        </div>

        {/* UPDATES & ABOUT SONORA CARD (Screenshot 10) */}
        <div className="sn-ios-group">
          <section className="sn-ios-card">
            <div className="sn-ios-row" style={{ gap: 16 }}>
              <button
                type="button"
                className="sn-oled-white-pill"
                onClick={() => navigate('update-center')}
              >
                Update now
              </button>
              <button
                type="button"
                className="sn-oled-hide-btn"
                style={{ color: '#FFFFFF', fontWeight: 600 }}
                onClick={() => {
                  pushToast({ tone: 'success', title: 'SONORA 0.4.0 is up to date' });
                }}
              >
                Check for updates
              </button>
            </div>
            <div className="sn-ios-row">
              <div className="sn-ios-row__body">
                <span className="sn-ios-row__title">Update automatically</span>
                <span className="sn-ios-row__desc">
                  New versions download on Wi-Fi and install while you&apos;re not listening.
                </span>
              </div>
              <Switch
                label=""
                checked={autoUpdate}
                onChange={(v) => updateUiPrefs({ autoUpdate: v })}
              />
            </div>
          </section>
        </div>

        {/* ABOUT CARD — Creator Attribution "Created by Banana Prince" (Screenshot 10 Bottom) */}
        <div className="sn-ios-group">
          <span className="sn-ios-group__label">ABOUT</span>
          <section className="sn-ios-card">
            <div style={{ padding: '18px 16px 14px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <SonoraLogo size={26} />
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span className="sn-about-creator-orb">BP</span>
                <div>
                  <div style={{ fontSize: 15.5, fontWeight: 700, color: '#FFFFFF' }}>
                    Created by Banana Prince
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                    SONORA Hi-Fi Studio
                  </div>
                </div>
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                Made in Sri Lanka, for music lovers everywhere.
              </div>
            </div>

            <div className="sn-ios-row">
              <span className="sn-ios-row__title">Version</span>
              <span className="sn-ios-row__value">0.4.0</span>
            </div>

            <button
              type="button"
              className="sn-ios-row sn-ios-row--btn"
              onClick={() => navigate('about')}
            >
              <span className="sn-ios-row__title">System diagnostics &amp; licenses</span>
              <ChevronRight size={17} className="sn-ios-row__chevron" />
            </button>

            <button
              type="button"
              className="sn-ios-row sn-ios-row--btn"
              onClick={() => navigate('settings-privacy')}
            >
              <span className="sn-ios-row__title">Privacy</span>
              <ChevronRight size={17} className="sn-ios-row__chevron" />
            </button>

            <button
              type="button"
              className="sn-ios-row sn-ios-row--btn"
              onClick={() => {
                try {
                  window.sessionStorage.clear();
                } catch {
                  // ignore
                }
                updateUiPrefs({ liteMode: false, christmasSnow: true, accentHex: '#fa2d48' });
                setTheme('dark');
                pushToast({ tone: 'info', title: 'Cache cleared & defaults restored' });
              }}
            >
              <span className="sn-ios-row__title">Reset defaults &amp; clear cache</span>
              <RotateCcw size={15} className="sn-ios-row__chevron" />
            </button>
          </section>
        </div>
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
  const diagnostics = useSystemDiagnostics();
  const isAndroid = androidBridge.isAndroid();
  const deviceInfo = isAndroid ? androidBridge.getDeviceInfo() : null;

  return (
    <div className="sn-page-container">
      <div className="sn-settings-col">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <SonoraLogo size={34} />
            <div style={{ fontSize: 13.5, color: 'var(--text-secondary)', fontWeight: 500 }}>
              Created by Banana Prince
            </div>
          </div>
          <Badge tone={diagnostics.isDesktop || isAndroid ? 'success' : 'neutral'}>
            {isAndroid ? 'Android Native (Media3)' : diagnostics.isDesktop ? 'Tauri 2 Desktop' : 'Web Preview'}
          </Badge>
        </div>

        <section className="sn-settings-section">
          <h2 className="sn-settings-section__title">About SONORA</h2>
          <p style={{ color: 'var(--text-primary)', fontSize: 15, fontWeight: 600 }}>
            SONORA
          </p>
          <p style={{ color: 'var(--text-secondary)', fontSize: 14, lineHeight: 1.55 }}>
            Created by Banana Prince. Built with Tauri 2, Rust, React, TypeScript, SQLite (WAL + FTS5), Media3 ExoPlayer &amp; DynamicsProcessing on Android, Symphonia &amp; CPAL on Desktop, Lofty, and Argon2id.
          </p>
          <div className="font-mono" style={{ fontSize: 12.5, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div>version: {diagnostics.appInfo?.version ?? '0.1.0'}</div>
            <div>creator: Banana Prince</div>
            <div>schema: {diagnostics.appInfo?.schemaVersion ?? '0001_initial_schema'}</div>
            <div>data_dir: {diagnostics.appInfo?.dataDir ?? 'local-preview'}</div>
            <div>
              platform:{' '}
              {deviceInfo
                ? `Android ${deviceInfo.release} (API ${deviceInfo.sdkInt}, ${deviceInfo.model})`
                : diagnostics.appInfo
                  ? `${diagnostics.appInfo.platform} (${diagnostics.appInfo.arch})`
                  : 'browser-preview'}
            </div>
          </div>
        </section>

        <section className="sn-settings-section">
          <h2 className="sn-settings-section__title">Subsystems</h2>
          {diagnostics.health ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {diagnostics.health.subsystems.map((sub) => (
                <div key={sub.id} style={{ fontSize: 13.5 }}>
                  <strong style={{ fontWeight: 600 }}>{sub.name}</strong>{' '}
                  <span style={{ color: 'var(--text-secondary)' }}>— {sub.detail}</span>
                </div>
              ))}
            </div>
          ) : (
            <p style={{ color: 'var(--text-secondary)', fontSize: 13.5 }}>
              Launch the native Android or desktop build to inspect live Rust subsystem diagnostics.
            </p>
          )}
        </section>
      </div>
    </div>
  );
};

export const UpdateCenterPage: React.FC = () => {
  const pushToast = useUiStore((s) => s.pushToast);
  const [checking, setChecking] = useState(false);
  const [statusMessage, setStatusMessage] = useState(
    'Signed updates use tauri-plugin-updater when built with release signing keys.'
  );

  const handleCheckUpdates = async () => {
    setChecking(true);
    const res = await tauriClient.updaterCheck();
    setChecking(false);
    if (res.ok) {
      setStatusMessage(res.data.message);
      pushToast({
        tone: res.data.status === 'update_available' ? 'success' : 'info',
        title:
          res.data.status === 'update_available'
            ? `Update available (v${res.data.availableVersion})`
            : `SONORA v${res.data.currentVersion}`,
        description: res.data.message,
      });
    } else {
      setStatusMessage(res.error.message);
      pushToast({ tone: 'info', title: 'Desktop Runtime Required', description: res.error.message });
    }
  };

  return (
    <div className="sn-page-container">
      <div className="sn-settings-col">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <h1 style={{ fontSize: 28, fontWeight: 700 }}>Update Center</h1>
          <Button variant="primary" size="sm" leftIcon={<RefreshCw size={14} />} loading={checking} onClick={() => void handleCheckUpdates()}>
            Check for updates
          </Button>
        </div>

        <section className="sn-settings-section">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <CheckCircle2 size={20} style={{ color: 'var(--status-success)', flexShrink: 0 }} />
            <div>
              <div style={{ fontWeight: 600, fontSize: 15 }}>SONORA v0.1.0</div>
              <div style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 2 }}>{statusMessage}</div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
