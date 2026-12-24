import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  LogIn,
  LogOut,
  RefreshCw,
  RotateCcw,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { SonoraLogo } from '@/components/brand/SonoraLogo';
import { Badge, Button, Input, Slider, Switch } from '@/components/ui';
import { DEFAULT_SHORTCUTS } from '@/hooks/useKeyboardShortcuts';
import { useSystemDiagnostics } from '@/hooks/useSystemDiagnostics';
import { androidBridge } from '@/services/androidBridge';
import { tauriClient } from '@/services/tauriClient';
import { useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useThemeStore } from '@/stores/themeStore';
import { useUiStore } from '@/stores/uiStore';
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
  const { theme, setTheme } = useThemeStore();
  const { animationsEnabled, setAnimationsEnabled, pushToast } = useUiStore();
  const [minimizeToTray, setMinimizeToTray] = useState(false);
  const [closeToTray, setCloseToTray] = useState(false);
  const [desktopNotifs, setDesktopNotifs] = useState(true);
  const [language, setLanguage] = useState('English');

  const persistSetting = (key: string, value: unknown) => {
    if (tauriClient.isDesktop()) void tauriClient.settingsSet(key, value);
  };

  return (
    <div className="sn-page-container">
      <div className="sn-settings-col">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <h1 style={{ fontSize: 28, fontWeight: 700 }}>Settings</h1>
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<RotateCcw size={13} />}
            onClick={() => {
              void tauriClient.settingsReset();
              setTheme('dark');
              setAnimationsEnabled(true);
              setLanguage('English');
              pushToast({ tone: 'info', title: 'Settings reset to defaults' });
            }}
          >
            Reset defaults
          </Button>
        </div>

        <SettingsNavBar active="settings-general" />

        <section className="sn-settings-section">
          <h2 className="sn-settings-section__title">Display &amp; Language</h2>
          <div className="sn-switch-row">
            <div>
              <div style={{ fontSize: 14, fontWeight: 500 }}>Theme</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Choose between dark mode and light mode.
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className={`sn-chip ${theme === 'dark' ? 'sn-chip--active' : ''}`.trim()}
                onClick={() => {
                  setTheme('dark');
                  persistSetting('theme', 'dark');
                }}
              >
                Dark
              </button>
              <button
                type="button"
                className={`sn-chip ${theme === 'light' ? 'sn-chip--active' : ''}`.trim()}
                onClick={() => {
                  setTheme('light');
                  persistSetting('theme', 'light');
                }}
              >
                Light
              </button>
            </div>
          </div>

          <div className="sn-switch-row">
            <div>
              <div style={{ fontSize: 14, fontWeight: 500 }}>Language</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Preferred interface display language.
              </div>
            </div>
            <select
              aria-label="Language"
              className="sn-input"
              style={{ width: 150, height: 34 }}
              value={language}
              onChange={(e) => {
                setLanguage(e.target.value);
                persistSetting('language', e.target.value);
              }}
            >
              <option value="English">English</option>
              <option value="Spanish">Español</option>
              <option value="French">Français</option>
              <option value="German">Deutsch</option>
              <option value="Japanese">日本語</option>
            </select>
          </div>

          <Switch
            label="Interface animations"
            description="Subtle transitions across pages and controls (disable for reduced motion)."
            checked={animationsEnabled}
            onChange={(v) => {
              setAnimationsEnabled(v);
              persistSetting('animationsEnabled', v);
            }}
          />
        </section>

        <section className="sn-settings-section">
          <h2 className="sn-settings-section__title">Storage &amp; Cache</h2>
          <div className="sn-switch-row">
            <div>
              <div style={{ fontSize: 14, fontWeight: 500 }}>Clear temporary cache</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Clears cached artwork palettes and online catalog caches without deleting downloads.
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Trash2 size={13} />}
              onClick={() => {
                try {
                  window.sessionStorage.clear();
                } catch {
                  // ignore
                }
                pushToast({ tone: 'success', title: 'Temporary cache cleared' });
              }}
            >
              Clear cache
            </Button>
          </div>
        </section>

        <section className="sn-settings-section">
          <h2 className="sn-settings-section__title">Startup and window behavior</h2>
          <Switch
            label="Minimize to system tray"
            description="Keep playback running in the system tray when minimized."
            checked={minimizeToTray}
            onChange={(v) => {
              setMinimizeToTray(v);
              persistSetting('minimizeToTray', v);
            }}
          />
          <Switch
            label="Close button should minimize SONORA"
            description="Prevent accidental playback stop when closing the window."
            checked={closeToTray}
            onChange={(v) => {
              setCloseToTray(v);
              persistSetting('closeToTray', v);
            }}
          />
          <Switch
            label="Now-playing notifications"
            description="Display native media notifications on track change."
            checked={desktopNotifs}
            onChange={(v) => {
              setDesktopNotifs(v);
              persistSetting('desktopNotifications', v);
            }}
          />
        </section>

        <section className="sn-settings-section">
          <h2 className="sn-settings-section__title">Keyboard shortcuts</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {DEFAULT_SHORTCUTS.map((sc) => (
              <div
                key={sc.keys}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '6px 0',
                  fontSize: 13.5,
                }}
              >
                <span style={{ color: 'var(--text-secondary)' }}>{sc.action}</span>
                <kbd
                  className="font-mono"
                  style={{
                    padding: '2px 8px',
                    borderRadius: 'var(--radius-xs)',
                    background: 'var(--bg-surface-secondary)',
                    fontSize: 12,
                    color: 'var(--text-primary)',
                  }}
                >
                  {sc.keys}
                </kbd>
              </div>
            ))}
          </div>
        </section>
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
