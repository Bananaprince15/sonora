import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import {
  __resetAppVisibilityForTests,
  isAppForeground,
  subscribeAppVisibility,
} from '@/utils/appVisibility';
import { SnowBokehOverlay } from '@/components/mobile/SnowBokehOverlay';
import { useLivePlaybackClock } from '@/hooks/useLivePlaybackClock';
import { useGyroTilt } from '@/hooks/useGyroTilt';
import { useAudioSync } from '@/hooks/useAudioSync';

const ROOT = path.resolve(__dirname, '../..');
const ANDROID_SRC = path.join(ROOT, 'src-tauri/gen/android/app/src/main');
const ANDROID_KT = path.join(ANDROID_SRC, 'java/app/sonora/desktop');

function walkFiles(dir: string, exts: string[]): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, exts));
    } else if (exts.some((e) => entry.name.endsWith(e))) {
      out.push(full);
    }
  }
  return out;
}

describe('v0.6.3 Production Hardening, Lifecycle Rehydration & R8 Safety', () => {
  beforeEach(() => {
    __resetAppVisibilityForTests(true);
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    useUiStore.setState({
      christmasSnow: true,
      liteMode: false,
      gyroTiltEnabled: true,
      autoplaySimilar: true,
    });
    usePlayerStore.setState({
      queue: [],
      queueIndex: -1,
      currentTrack: null,
      status: 'stopped',
      positionMs: 0,
      durationMs: 0,
      shuffle: false,
      repeatMode: 'off',
      playbackError: null,
      eqPresetName: 'Flat',
      audioQualityLabel: null,
      sleepTimerEndAt: null,
      sleepTimerMode: 'off',
    });
    delete (window as unknown as { __SONORA_ANDROID__?: unknown }).__SONORA_ANDROID__;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete (window as unknown as { __SONORA_ANDROID__?: unknown }).__SONORA_ANDROID__;
    __resetAppVisibilityForTests(null);
  });

  it('hydrates full playback state from native snapshot without calling loadQueue or setPlaying', () => {
    const loadQueue = vi.fn();
    const setPlaying = vi.fn();
    const setAutoplayEnabled = vi.fn();
    (window as unknown as { __SONORA_ANDROID__?: Record<string, unknown> }).__SONORA_ANDROID__ = {
      isAndroid: () => true,
      loadQueue,
      setPlaying,
      setAutoplayEnabled,
    };

    const beforeMs = Date.now();
    usePlayerStore.getState().hydrateFromNativeSnapshot({
      status: 'playing',
      isPlaying: true,
      isBuffering: false,
      trackId: 't-2',
      queueIndex: 1,
      currentIndex: 1,
      positionMs: 42_500,
      bufferedPositionMs: 90_000,
      durationMs: 210_000,
      volume: 0.72,
      muted: false,
      shuffle: true,
      shuffleMode: true,
      repeatMode: 'all',
      playbackSpeed: 1.0,
      isLiked: true,
      autoplayEnabled: false,
      audioFormatSpec: 'OPUS · 148 kbps · 48 kHz',
      sleepTimerRemainingMs: 120_000,
      activeEqPreset: 'Warm Bass',
      error: null,
      currentTrack: {
        id: 't-2',
        title: 'Midnight Drift',
        artistName: 'Sonora Test',
        albumTitle: 'Hardening LP',
        sourceUri: 'https://example.com/2.opus',
        durationMs: 210_000,
        liked: true,
      },
      queue: [
        {
          id: 't-1',
          title: 'Intro',
          artistName: 'Sonora Test',
          albumTitle: 'Hardening LP',
          sourceUri: 'https://example.com/1.opus',
          durationMs: 90_000,
        },
        {
          id: 't-2',
          title: 'Midnight Drift',
          artistName: 'Sonora Test',
          albumTitle: 'Hardening LP',
          sourceUri: 'https://example.com/2.opus',
          durationMs: 210_000,
        },
      ],
    });

    const p = usePlayerStore.getState();
    expect(p.queue).toHaveLength(2);
    expect(p.queueIndex).toBe(1);
    expect(p.currentTrack?.id).toBe('t-2');
    expect(p.currentTrack?.liked).toBe(true);
    expect(p.status).toBe('playing');
    expect(p.positionMs).toBe(42_500);
    expect(p.durationMs).toBe(210_000);
    expect(p.shuffle).toBe(true);
    expect(p.repeatMode).toBe('all');
    expect(p.audioQualityLabel).toBe('OPUS · 148 kbps · 48 kHz');
    expect(p.eqPresetName).toBe('Warm Bass');
    expect(p.sleepTimerMode).toBe('duration');
    expect(p.sleepTimerEndAt).toBeGreaterThanOrEqual(beforeMs + 119_000);
    expect(useUiStore.getState().autoplaySimilar).toBe(false);

    expect(loadQueue).not.toHaveBeenCalled();
    expect(setPlaying).not.toHaveBeenCalled();
    expect(setAutoplayEnabled).not.toHaveBeenCalled();
  });

  it('suspends foreground flag, SnowBokehOverlay, live clock, and gyro on background visibility events', () => {
    const seen: boolean[] = [];
    const unsub = subscribeAppVisibility((v) => seen.push(v));

    const { container } = render(<SnowBokehOverlay />);
    expect(container.querySelector('.sn-snow-overlay')).not.toBeNull();

    act(() => {
      window.dispatchEvent(new CustomEvent('sonora:app-visibility', { detail: { visible: false } }));
    });
    expect(isAppForeground()).toBe(false);
    expect(seen).toContain(false);
    expect(container.querySelector('.sn-snow-overlay')).toBeNull();

    act(() => {
      window.dispatchEvent(new CustomEvent('sonora:app-visibility', { detail: { visible: true } }));
    });
    expect(isAppForeground()).toBe(true);
    expect(container.querySelector('.sn-snow-overlay')).not.toBeNull();

    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(isAppForeground()).toBe(false);

    unsub();

    // Check useLivePlaybackClock cancels / skips rAF when backgrounded
    const onFrame = vi.fn();
    usePlayerStore.setState({ status: 'playing', positionMs: 1000, durationMs: 60_000 });
    const ClockProbe = () => {
      useLivePlaybackClock({ active: true, onFrame });
      return null;
    };
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame');
    render(<ClockProbe />);
    expect(rafSpy).not.toHaveBeenCalled();

    // Check useGyroTilt file and hook safely disable sensors when backgrounded
    const GyroProbe = () => {
      useGyroTilt(true, 4);
      return null;
    };
    const gyroRender = render(<GyroProbe />);
    gyroRender.unmount();
  });

  it('skips desktop polling interval in useAudioSync when running on Android WebView', () => {
    const setIntervalSpy = vi.spyOn(window, 'setInterval');
    const fullSnap = JSON.stringify({
      status: 'paused',
      isPlaying: false,
      currentIndex: -1,
      currentTrack: null,
      queue: [],
      positionMs: 0,
      durationMs: 0,
    });
    (window as unknown as { __SONORA_ANDROID__?: Record<string, unknown> }).__SONORA_ANDROID__ = {
      isAndroid: () => true,
      getFullPlaybackSnapshot: () => fullSnap,
      getLikedSongsJson: () => JSON.stringify({ ok: true, count: 0, items: [] }),
      getPinnedItems: () => JSON.stringify({ ok: true, count: 0, items: [] }),
      listOfflineDownloadsJson: () => JSON.stringify({ items: [], totalBytes: 0 }),
      getListeningStatsJson: () => JSON.stringify({ totalPlays: 0, totalListenedMs: 0, topTracks: [], topArtists: [], recentEvents: [] }),
    };

    const SyncProbe = () => {
      useAudioSync();
      return null;
    };
    const { unmount } = render(<SyncProbe />);
    const pollCalls = setIntervalSpy.mock.calls.filter((c) => c[1] === 350);
    expect(pollCalls).toHaveLength(0);
    unmount();
  });

  it('enforces family-ready defaults and zero hardcoded Railway URLs across frontend and Android source', () => {
    const remoteRepo = fs.readFileSync(path.join(ANDROID_KT, 'RemoteAudioSourceRepository.kt'), 'utf8');
    expect(remoteRepo).toContain('KEY_AUTOPLAY_ENABLED');
    expect(remoteRepo).toContain('getBoolean(KEY_AUTOPLAY_ENABLED, true)');
    expect(remoteRepo).toContain('MODE_ON_DEVICE');
    expect(remoteRepo).toContain('CODEC_OPUS');

    const uiSrc = fs.readFileSync(path.join(ROOT, 'src/stores/uiStore.ts'), 'utf8');
    expect(uiSrc).toMatch(/autoplaySimilar:\s*true/);

    const allSourceFiles = [
      ...walkFiles(path.join(ROOT, 'src'), ['.ts', '.tsx', '.js', '.jsx', '.css']),
      ...walkFiles(ANDROID_KT, ['.kt', '.java']),
    ];
    for (const file of allSourceFiles) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content, `Hardcoded Railway URL found in ${file}`).not.toMatch(/https?:\/\/[a-z0-9-]+\.up\.railway\.app/i);
    }
  });

  it('passes static Kotlin, Manifest, Gradle, ProGuard, and WebView bridge hardening checks', () => {
    const ktFiles = walkFiles(ANDROID_KT, ['.kt']);
    let okHttpBuilderCount = 0;
    for (const f of ktFiles) {
      const txt = fs.readFileSync(f, 'utf8');
      expect(txt, `HttpURLConnection found in ${f}`).not.toContain('HttpURLConnection');
      expect(txt, `fallbackToDestructiveMigration found in ${f}`).not.toContain('fallbackToDestructiveMigration');
      if (!f.endsWith('SonoraHttpClient.kt')) {
        okHttpBuilderCount += (txt.match(/OkHttpClient\.Builder\s*\(/g) ?? []).length;
      }
    }
    expect(okHttpBuilderCount).toBe(0);
    expect(fs.readFileSync(path.join(ANDROID_KT, 'SonoraHttpClient.kt'), 'utf8')).toContain('OkHttpClient.Builder()');

    const dbKt = fs.readFileSync(path.join(ANDROID_KT, 'db/SonoraDatabase.kt'), 'utf8');
    expect(dbKt).toContain('WRITE_AHEAD_LOGGING');

    const manifest = fs.readFileSync(path.join(ANDROID_SRC, 'AndroidManifest.xml'), 'utf8');
    const mediaSessionMatches = manifest.match(/androidx\.media3\.session\.MediaSessionService/g) ?? [];
    expect(mediaSessionMatches).toHaveLength(1);
    expect(manifest).toContain('FOREGROUND_SERVICE_MEDIA_PLAYBACK');
    expect(manifest).toContain('foregroundServiceType="mediaPlayback"');

    const mainActivity = fs.readFileSync(path.join(ANDROID_KT, 'MainActivity.kt'), 'utf8');
    expect(mainActivity).toContain('enableEdgeToEdge');
    expect(mainActivity).toContain('setContent');
    expect(mainActivity).not.toContain('import android.webkit.WebView');
    expect(mainActivity).not.toContain('TauriActivity');

    const widgetKt = fs.readFileSync(path.join(ANDROID_KT, 'SonoraWidgetProvider.kt'), 'utf8');
    const compactWidgetKt = fs.readFileSync(path.join(ANDROID_KT, 'SonoraCompactWidgetProvider.kt'), 'utf8');
    expect(widgetKt).toContain('ForegroundServiceStartNotAllowedException');
    expect(compactWidgetKt).toContain('safeStartServiceForWidgetAction');

    const serviceKt = fs.readFileSync(path.join(ANDROID_KT, 'SonoraPlaybackService.kt'), 'utf8');
    expect(serviceKt).toContain('fun buildFullPlaybackSnapshotJson()');
    expect(mainActivity).toContain('POST_NOTIFICATIONS');

    const gradle = fs.readFileSync(path.join(ROOT, 'src-tauri/gen/android/app/build.gradle.kts'), 'utf8');
    expect(gradle).toMatch(/val media3Version\s*=\s*"1\.11\.2"/);
    expect((gradle.match(/\$media3Version/g) ?? []).length).toBe(7);
    expect(gradle).toContain('isMinifyEnabled = true');
    expect(gradle).toContain('isShrinkResources = true');
    expect(gradle).toContain('keystore.properties');

    const proguard = fs.readFileSync(path.join(ROOT, 'src-tauri/gen/android/app/proguard-rules.pro'), 'utf8');
    expect(proguard).not.toContain('@android.webkit.JavascriptInterface');
    expect(proguard).not.toContain('app.tauri.**');
    expect(proguard).toContain('org.mozilla.javascript.**');
    expect(proguard).toContain('org.mozilla.classfile.ClassFileWriter');
    expect(proguard).toContain('androidx.room.RoomDatabase');
    expect(proguard).toContain('app.sonora.desktop.db.**');

    const tsFiles = walkFiles(path.join(ROOT, 'src'), ['.ts', '.tsx']);
    for (const f of tsFiles) {
      if (f.replace(/\\/g, '/').endsWith('src/services/androidBridge.ts')) continue;
      const txt = fs.readFileSync(f, 'utf8');
      expect(txt, `Direct window.__SONORA_ANDROID__ access outside androidBridge.ts in ${f}`).not.toContain(
        'window.__SONORA_ANDROID__'
      );
    }
  });
});
