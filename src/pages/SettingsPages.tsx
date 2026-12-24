import React, { useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Download,
  Info,
  Keyboard,
  LogIn,
  LogOut,
  RefreshCw,
  RotateCcw,
  Shield,
  Sliders,
  Trash2,
  UserCog,
  UserPlus,
} from 'lucide-react';
import { SonoraLogo } from '@/components/brand/SonoraLogo';
import { Badge, Button, Card, Input, Slider, Switch } from '@/components/ui';
import { DEFAULT_SHORTCUTS } from '@/hooks/useKeyboardShortcuts';
import { useSystemDiagnostics } from '@/hooks/useSystemDiagnostics';
import { tauriClient } from '@/services/tauriClient';
import { useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useThemeStore } from '@/stores/themeStore';
import { useUiStore } from '@/stores/uiStore';
import type { AppRoute } from '@/types/domain';

const SETTINGS_TABS: { route: AppRoute; label: string; icon: React.ReactNode }[] = [
  { route: 'settings-general', label: 'General', icon: <Sliders size={14} /> },
  { route: 'settings-audio', label: 'Audio', icon: <Activity size={14} /> },
  { route: 'settings-privacy', label: 'Privacy', icon: <Shield size={14} /> },
  { route: 'settings-account', label: 'Account', icon: <UserCog size={14} /> },
];

const SettingsNavBar: React.FC<{ active: AppRoute }> = ({ active }) => {
  const navigate = useNavigationStore((s) => s.navigate);
  return (
    <div className="sn-settings-nav" role="navigation" aria-label="Settings sections">
      {SETTINGS_TABS.map((t) => (
        <Button
          key={t.route}
          variant={active === t.route ? 'primary' : 'secondary'}
          size="sm"
          leftIcon={t.icon}
          onClick={() => navigate(t.route)}
        >
          {t.label}
        </Button>
      ))}
    </div>
  );
};

export const GeneralSettingsPage: React.FC = () => {
  const { theme, setTheme } = useThemeStore();
  const { animationsEnabled, setAnimationsEnabled, pushToast } = useUiStore();
  const [minimizeToTray, setMinimizeToTray] = useState(true);
  const [closeToTray, setCloseToTray] = useState(true);
  const [desktopNotifs, setDesktopNotifs] = useState(true);

  const persistSetting = (key: string, value: unknown) => {
    if (tauriClient.isDesktop()) void tauriClient.settingsSet(key, value);
  };

  return (
    <div className="sn-page-container">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h1 style={{ fontSize: 26, fontWeight: 800 }}>General Settings</h1>
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<RotateCcw size={13} />}
          onClick={() => {
            void tauriClient.settingsReset();
            setTheme('dark');
            setAnimationsEnabled(true);
            pushToast({ tone: 'info', title: 'Settings reset to defaults' });
          }}
        >
          Reset Defaults
        </Button>
      </div>
      <SettingsNavBar active="settings-general" />

      <div className="sn-grid-2">
        <Card>
          <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 14 }}>Appearance &amp; Behavior</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: 13.5 }}>Theme</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Dark obsidian default or crisp light mode.</div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <Button
                  variant={theme === 'dark' ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => {
                    setTheme('dark');
                    persistSetting('theme', 'dark');
                  }}
                >
                  Dark
                </Button>
                <Button
                  variant={theme === 'light' ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => {
                    setTheme('light');
                    persistSetting('theme', 'light');
                  }}
                >
                  Light
                </Button>
              </div>
            </div>

            <Switch
              label="Interface Animations"
              description="Smooth page transitions and spring controls."
              checked={animationsEnabled}
              onChange={(v) => {
                setAnimationsEnabled(v);
                persistSetting('animationsEnabled', v);
              }}
            />
            <Switch
              label="Minimize to System Tray"
              description="Keep audio playback running unobtrusively in the tray."
              checked={minimizeToTray}
              onChange={(v) => {
                setMinimizeToTray(v);
                persistSetting('minimizeToTray', v);
              }}
            />
            <Switch
              label="Close Window to Tray"
              description="Prevent accidental playback termination when closing the window."
              checked={closeToTray}
              onChange={(v) => {
                setCloseToTray(v);
                persistSetting('closeToTray', v);
              }}
            />
            <Switch
              label="Now-Playing Desktop Notifications"
              description="Show native OS track notifications on track change."
              checked={desktopNotifs}
              onChange={(v) => {
                setDesktopNotifs(v);
                persistSetting('desktopNotifications', v);
              }}
            />
          </div>
        </Card>

        <Card>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
            <Keyboard size={17} style={{ color: 'var(--accent-primary)' }} />
            <h2 style={{ fontSize: 16, fontWeight: 700 }}>Keyboard Shortcuts</h2>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {DEFAULT_SHORTCUTS.map((sc) => (
              <div
                key={sc.keys}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '6px 0',
                  borderBottom: '1px solid var(--border-subtle)',
                  fontSize: 13,
                }}
              >
                <span style={{ color: 'var(--text-secondary)' }}>{sc.action}</span>
                <kbd
                  className="font-mono"
                  style={{
                    padding: '2px 8px',
                    borderRadius: 'var(--radius-xs)',
                    background: 'var(--bg-surface-elevated)',
                    border: '1px solid var(--border-default)',
                    fontSize: 11.5,
                  }}
                >
                  {sc.keys}
                </kbd>
              </div>
            ))}
          </div>
        </Card>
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
      <h1 style={{ fontSize: 26, fontWeight: 800 }}>Audio Settings</h1>
      <SettingsNavBar active="settings-audio" />

      <Card>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Slider label="Master Volume" min={0} max={100} value={Math.round(volume * 100)} formatValue={(v) => `${v}%`} onChange={(v) => setVolume(v / 100)} />
          <Slider label="Playback Speed" min={0.5} max={2.0} step={0.05} value={playbackSpeed} formatValue={(v) => `${v.toFixed(2)}x`} onChange={setPlaybackSpeed} />
          <Slider label="Crossfade" min={0} max={12} value={Math.round(crossfadeMs / 1000)} formatValue={(v) => (v === 0 ? 'Off' : `${v}s`)} onChange={(v) => setCrossfadeMs(v * 1000)} />
          <Switch label="Gapless Playback" checked={gaplessEnabled} onChange={setGaplessEnabled} />
          <Switch label="Volume Normalization (ReplayGain)" checked={normalizationEnabled} onChange={setNormalizationEnabled} />
          <Switch label="Mono Audio" checked={monoAudio} onChange={setMonoAudio} />

          <div>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Audio Output Device (CPAL)</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {outputDevices.map((d) => (
                <Button key={d.id} variant={selectedDeviceId === d.id ? 'primary' : 'secondary'} size="sm" onClick={() => setSelectedDeviceId(d.id)}>
                  {d.name}
                </Button>
              ))}
            </div>
          </div>

          <div>
            <Button variant="secondary" size="sm" onClick={() => navigate('equalizer')}>
              Open 10-Band Equalizer
            </Button>
          </div>
        </div>
      </Card>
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
      pushToast({ tone: 'success', title: 'Library JSON exported to clipboard' });
    } else {
      pushToast({ tone: 'warning', title: 'Export requires desktop runtime', description: res.error.message });
    }
  };

  return (
    <div className="sn-page-container">
      <h1 style={{ fontSize: 26, fontWeight: 800 }}>Privacy &amp; Data Settings</h1>
      <SettingsNavBar active="settings-privacy" />

      <Card>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Switch label="Record Listening History" checked={saveHistory} onChange={setSaveHistory} />
          <Switch label="Private Listening Session" checked={privateSession} onChange={setPrivateSession} />
          <Switch label="Allow Authorized LRCLIB Lyrics Lookup" checked={lrclibOptIn} onChange={setLrclibOptIn} />
          <Switch label="Allow MusicBrainz Metadata Enrichment" checked={musicbrainzOptIn} onChange={setMusicbrainzOptIn} />

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, paddingTop: 10, borderTop: '1px solid var(--border-subtle)' }}>
            <Button variant="secondary" size="sm" leftIcon={<Download size={14} />} onClick={() => void handleExportLibrary()}>
              Export Library Metadata (JSON)
            </Button>
            <Button variant="danger" size="sm" leftIcon={<Trash2 size={14} />} onClick={() => void handleClearHistory()}>
              Clear Listening History
            </Button>
          </div>
        </div>
      </Card>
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
      pushToast({ tone: 'info', title: 'Signed out to offline Guest Mode' });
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
      pushToast({ tone: 'success', title: 'Sync server setting saved' });
    }
  };

  const handleDeleteAccount = async () => {
    const res = await tauriClient.authDeleteAccount();
    if (res.ok) {
      setCurrentUser(res.data, null);
      await hydrateAll();
      pushToast({ tone: 'warning', title: 'Account deleted; switched to Guest Mode' });
    } else {
      pushToast({ tone: 'error', title: 'Could not delete account', description: res.error.message });
    }
  };

  return (
    <div className="sn-page-container">
      <h1 style={{ fontSize: 26, fontWeight: 800 }}>Account &amp; Cloud Sync</h1>
      <SettingsNavBar active="settings-account" />

      <div className="sn-grid-2">
        <Card>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <h2 style={{ fontSize: 16, fontWeight: 700 }}>
              {currentUser.isGuest ? 'Sign In or Create Account' : `Signed in as @${currentUser.username}`}
            </h2>
            <Badge tone={currentUser.isGuest ? 'neutral' : 'success'}>
              {currentUser.isGuest ? 'Guest Mode' : 'Argon2id Verified'}
            </Badge>
          </div>

          {currentUser.isGuest ? (
            <form onSubmit={(e) => void handleAuthSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', gap: 6 }}>
                <Button variant={mode === 'login' ? 'primary' : 'secondary'} size="sm" leftIcon={<LogIn size={13} />} onClick={() => setMode('login')}>
                  Login
                </Button>
                <Button variant={mode === 'register' ? 'primary' : 'secondary'} size="sm" leftIcon={<UserPlus size={13} />} onClick={() => setMode('register')}>
                  Register
                </Button>
              </div>
              <Input label={mode === 'login' ? 'Username or Email' : 'Username'} value={username} onChange={(e) => setUsername(e.target.value)} />
              {mode === 'register' && (
                <>
                  <Input label="Email (optional)" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                  <Input label="Display Name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
                </>
              )}
              <Input label="Password (min 8 chars)" type="password" value={password} onChange={(e) => setPassword(e.target.value)} error={error} />
              <Button type="submit" variant="primary" size="md">
                {mode === 'login' ? 'Sign In' : 'Create Local Account'}
              </Button>
            </form>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                Your account credentials are protected with Argon2id hashing and SHA-256 session tokens in SQLite.
              </p>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button variant="secondary" size="sm" leftIcon={<LogOut size={14} />} onClick={() => void handleLogout()}>
                  Sign Out
                </Button>
                <Button variant="danger" size="sm" leftIcon={<Trash2 size={14} />} onClick={() => void handleDeleteAccount()}>
                  Delete Account
                </Button>
              </div>
            </div>
          )}
        </Card>

        <Card elevated>
          <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 10 }}>Optional Cloud Sync Server</h2>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 12 }}>
            Connect a self-hosted SONORA Sync API endpoint to synchronize playlists, settings, and friend activity across devices.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <Input
              label="Sync Server URL"
              placeholder="https://sync.your-domain.org"
              value={syncUrl}
              onChange={(e) => setSyncUrl(e.target.value)}
            />
            <Button variant="secondary" size="sm" onClick={() => void handleSaveSync()}>
              Save Sync Endpoint
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
};

export const AboutPage: React.FC = () => {
  const diagnostics = useSystemDiagnostics();
  return (
    <div className="sn-page-container">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <SonoraLogo size={40} />
        <Badge tone={diagnostics.isDesktop ? 'success' : 'warning'}>
          {diagnostics.isDesktop ? 'Tauri 2 Native Runtime' : 'Web Preview Mode'}
        </Badge>
      </div>

      <div className="sn-grid-2">
        <Card>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <Info size={17} style={{ color: 'var(--accent-primary)' }} />
            <h2 style={{ fontSize: 16, fontWeight: 700 }}>Application Information</h2>
          </div>
          <p style={{ color: 'var(--text-secondary)', fontSize: 13.5 }}>
            SONORA is a production desktop music streaming and audiophile local library application built with Tauri 2, Rust, React 19, TypeScript, SQLite 3 (WAL + FTS5), Symphonia, CPAL, Lofty, and Argon2id.
          </p>
          <div className="font-mono" style={{ fontSize: 12, color: 'var(--text-tertiary)', marginTop: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div>version: {diagnostics.appInfo?.version ?? '0.1.0'}</div>
            <div>schema: {diagnostics.appInfo?.schemaVersion ?? '0001_initial_schema'}</div>
            <div>data_dir: {diagnostics.appInfo?.dataDir ?? 'local-preview'}</div>
            <div>platform: {diagnostics.appInfo ? `${diagnostics.appInfo.platform} (${diagnostics.appInfo.arch})` : 'browser-preview'}</div>
          </div>
        </Card>

        <Card>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <Cpu size={17} style={{ color: 'var(--accent-primary)' }} />
            <h2 style={{ fontSize: 16, fontWeight: 700 }}>Native Subsystem Diagnostics</h2>
          </div>
          {diagnostics.health ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {diagnostics.health.subsystems.map((sub) => (
                <div key={sub.id} style={{ fontSize: 12.5 }}>
                  <strong>{sub.name}</strong>: <span style={{ color: 'var(--text-secondary)' }}>{sub.detail}</span>
                </div>
              ))}
            </div>
          ) : (
            <p style={{ color: 'var(--text-secondary)', fontSize: 13.5 }}>
              Launch the native Tauri binary to inspect live Rust subsystem diagnostics.
            </p>
          )}
        </Card>
      </div>
    </div>
  );
};

export const UpdateCenterPage: React.FC = () => {
  const pushToast = useUiStore((s) => s.pushToast);
  const [checking, setChecking] = useState(false);
  const [statusMessage, setStatusMessage] = useState(
    'Signed update checks use tauri-plugin-updater when built with src-tauri/tauri.windows.release.conf.json and a signing key.'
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
            ? `Update Available (v${res.data.availableVersion})`
            : `SONORA v${res.data.currentVersion}`,
        description: res.data.message,
      });
    } else {
      setStatusMessage(res.error.message);
      pushToast({
        tone: 'info',
        title: 'Desktop Runtime Required',
        description: res.error.message,
      });
    }
  };

  return (
    <div className="sn-page-container">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800 }}>Update Center</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: 13.5 }}>
            Signed Tauri 2 auto-updater channel and release verification.
          </p>
        </div>
        <Button
          variant="primary"
          size="sm"
          leftIcon={<RefreshCw size={14} />}
          loading={checking}
          onClick={() => void handleCheckUpdates()}
        >
          Check for Updates
        </Button>
      </div>

      <Card elevated>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <CheckCircle2 size={18} style={{ color: 'var(--status-success)' }} />
          <div>
            <div style={{ fontWeight: 700, fontSize: 14.5 }}>SONORA v0.1.0 (Signed Update Ready)</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{statusMessage}</div>
          </div>
        </div>
      </Card>
    </div>
  );
};
