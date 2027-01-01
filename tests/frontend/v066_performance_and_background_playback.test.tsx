import fs from 'node:fs';
import path from 'node:path';
import { render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ExpandingScrubber } from '@/components/media/ExpandingScrubber';
import { FluidMeshBackground } from '@/components/media/FluidMeshBackground';
import { applyPlaybackTick, playbackTimeStore } from '@/stores/playbackTimeStore';
import { usePlayerStore } from '@/stores/playerStore';
import { ArtworkUrlResolver } from '@/utils/artwork';
import { DEFAULT_SONORA_PALETTE } from '@/utils/colorExtract';

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('SONORA v0.6.6 Background Playback & 120fps Performance', () => {
  beforeEach(() => {
    ArtworkUrlResolver.clearCacheForTests();
    playbackTimeStore.setState({
      positionMs: 0,
      bufferedPositionMs: 0,
      durationMs: 240_000,
      isBuffering: false,
    });
    usePlayerStore.setState({
      status: 'paused',
      positionMs: 0,
      durationMs: 240_000,
    });
  });

  it('guarantees MediaSessionService owns foreground notification, channel, wake/focus flags, and task survival', () => {
    const svc = read('src-tauri/gen/android/app/src/main/java/app/sonora/desktop/SonoraPlaybackService.kt');
    expect(svc).toContain('const val PLAYBACK_CHANNEL_ID = "sonora_media_playback"');
    expect(svc).toContain('NotificationManager.IMPORTANCE_LOW');
    expect(svc).toContain('setShowBadge(false)');
    expect(svc).toContain('DefaultMediaNotificationProvider.Builder(this)');
    expect(svc).toContain('setSmallIcon(R.drawable.ic_stat_sonora)');
    expect(svc).toContain('addSession(session)');
    expect(svc).toContain('CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)');
    expect(svc).toContain('serviceScope.launch(Dispatchers.IO)');
    expect(svc).not.toMatch(/serviceScope\.launch\s*\{/);
    expect(svc).toContain('handleAudioFocus = true');
    expect(svc).toContain('activePlayer.playbackState != Player.STATE_IDLE');
    expect(svc).toContain('activePlayer.playerError == null');
    expect(svc).toContain('setHandleAudioBecomingNoisy(true)');
    expect(svc).toContain('setWakeMode(C.WAKE_MODE_NETWORK)');
    expect(svc).toContain('activePlayer.playbackState != Player.STATE_ENDED');
    expect(svc).toContain('override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? {\n        return mediaSession\n    }');
    expect(svc).toContain('broadcastTickThrottled');
    expect(svc).toContain('if (nowMs - lastTickEmitMs < 1_000L) return');
    expect(svc).toContain('put("p",');
    expect(svc).toContain('put("t",');
    expect(svc).toContain('put("b",');
    expect(svc).toContain('put("buf",');
  });

  it('wires PlaybackViewModel MediaController and ensures Compose MainActivity never pauses/stops service on background', () => {
    const act = read('src-tauri/gen/android/app/src/main/java/app/sonora/desktop/MainActivity.kt');
    const vm = read('src-tauri/gen/android/app/src/main/java/app/sonora/desktop/viewmodel/PlaybackViewModel.kt');
    expect(vm).toContain('MediaController.Builder(');
    expect(vm).toContain('SessionToken(');
    expect(vm).toContain('SonoraPlaybackService::class.java');
    expect(act).toContain('setContent');
    expect(act).not.toContain('import android.webkit.WebView');

    const onStopBody = act.slice(act.indexOf('override fun onStop()'), act.indexOf('override fun onDestroy()'));
    expect(onStopBody).not.toContain('pause(');
    expect(onStopBody).not.toContain('stopService');

    const onDestroyBody = act.slice(act.indexOf('override fun onDestroy()'));
    expect(onDestroyBody).not.toContain('.pause(');
    expect(onDestroyBody).not.toContain('stopService');
  });

  it('declares required background playback permissions, FGS service type, and monochrome vector icon', () => {
    const manifest = read('src-tauri/gen/android/app/src/main/AndroidManifest.xml');
    for (const perm of [
      'android.permission.INTERNET',
      'android.permission.WAKE_LOCK',
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
      'android.permission.POST_NOTIFICATIONS',
    ]) {
      expect(manifest).toContain(perm);
    }
    expect(manifest).toContain('android:hardwareAccelerated="true"');
    expect(manifest).toContain('android:foregroundServiceType="mediaPlayback"');
    expect(manifest).toContain('androidx.media3.session.MediaSessionService');

    const icon = read('src-tauri/gen/android/app/src/main/res/drawable/ic_stat_sonora.xml');
    expect(icon).toContain('<vector');
    expect(icon).toContain('#FFFFFF');
  });

  it('wires native tickFlow without runBlocking on main bridge paths and caps NewPipe to 2 concurrent calls', () => {
    const vm = read('src-tauri/gen/android/app/src/main/java/app/sonora/desktop/viewmodel/PlaybackViewModel.kt');
    expect(vm).not.toContain('runBlocking');
    expect(vm).toContain('tickFlow');
    expect(vm).toContain('requireForeground = autoPlay');
    expect(vm).toContain('requireForeground = target');

    const extractor = read('src-tauri/gen/android/app/src/main/java/app/sonora/desktop/OnDeviceYouTubeExtractor.kt');
    expect(extractor).toContain('Semaphore(permits = 2)');
    expect(extractor).toContain('newPipeSemaphore.withPermit');

    const rec = read('src-tauri/gen/android/app/src/main/java/app/sonora/desktop/SonoraRecommendationEngine.kt');
    expect(rec).toContain('newPipeSemaphore.withPermit');
  });

  it('decouples high-frequency playback ticks from playerStore and updates ExpandingScrubber imperatively', async () => {
    let playerStoreUpdates = 0;
    const unsub = usePlayerStore.subscribe(() => {
      playerStoreUpdates += 1;
    });

    const { container } = render(<ExpandingScrubber durationMs={240_000} onSeek={() => {}} />);

    applyPlaybackTick({ p: 90_000, t: 240_000, b: 120_000, buf: false });
    expect(playerStoreUpdates).toBe(0);

    await waitFor(() => {
      const elapsed = container.querySelector('.sn-exp-scrub__time');
      expect(elapsed?.textContent).toBe('1:30');
    });

    unsub();
  });

  it('gates FluidMeshBackground when active=false and enforces zero per-line blur in LyricsView and dev-only StrictMode', () => {
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame');
    render(
      <FluidMeshBackground palette={DEFAULT_SONORA_PALETTE} isPlaying={true} active={false} />
    );
    expect(rafSpy).not.toHaveBeenCalled();
    rafSpy.mockRestore();

    const lyrics = read('src/components/media/LyricsView.tsx');
    expect(lyrics).not.toContain('filter: `blur(');
    expect(lyrics).toContain("filter: 'none'");

    const mainTsx = read('src/main.tsx');
    expect(mainTsx).toContain('import.meta.env.DEV');
  });

  it('enforces CSS GPU diet, row containment, touch-action, and zero gradient/pill invariants', () => {
    const tokens = read('src/styles/tokens.css');
    const mobile = read('src/styles/mobile.css');
    const components = read('src/styles/components.css');

    for (const css of [tokens, mobile, components]) {
      expect(css).not.toMatch(/linear-gradient|radial-gradient|999px|9999px|#1ed760|transition:\s*all/);
    }

    const blurMatches = [...`${tokens}\n${mobile}\n${components}`.matchAll(/blur\((\d+)px\)/g)];
    for (const m of blurMatches) {
      expect(Number(m[1])).toBeLessThanOrEqual(14);
    }

    expect(mobile).toContain('content-visibility: auto');
    expect(mobile).toContain('contain: layout style paint');
    expect(mobile).toContain('touch-action: pan-y');
    expect(components).not.toContain('filter: blur(12px)');
  });

  it('enforces 1000/600/400/200 artwork tiers and max 3 concurrent artwork upgrade requests', async () => {
    const mz = 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/11/22/33/source/100x100bb.jpg';
    expect(ArtworkUrlResolver.resolve(mz, 'hero')).toContain('1000x1000bb');
    expect(ArtworkUrlResolver.resolve(mz, 'heroFallback')).toContain('600x600bb');
    expect(ArtworkUrlResolver.resolve(mz, 'card')).toContain('400x400bb');
    expect(ArtworkUrlResolver.resolve(mz, 'thumb')).toContain('200x200bb');

    let inFlight = 0;
    let maxInFlight = 0;
    const resolvers: Array<() => void> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          inFlight += 1;
          maxInFlight = Math.max(maxInFlight, inFlight);
          resolvers.push(() => {
            inFlight -= 1;
            resolve({
              ok: true,
              json: async () => ({
                results: [
                  {
                    artworkUrl100:
                      'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/aa/bb/cc/source/100x100bb.jpg',
                  },
                ],
              }),
            } as Response);
          });
        })
    );

    const calls = [1, 2, 3, 4, 5].map((i) =>
      ArtworkUrlResolver.lookupOfficialSquareArtwork(`yt:cap-${i}`, `Track ${i}`, `Artist ${i}`)
    );

    await Promise.resolve();
    expect(maxInFlight).toBeLessThanOrEqual(3);
    expect(inFlight).toBe(3);

    while (resolvers.length > 0 || inFlight > 0) {
      const next = resolvers.shift();
      if (next) next();
      await Promise.resolve();
      await Promise.resolve();
    }
    const results = await Promise.all(calls);
    expect(results.every((r) => r?.includes('1000x1000bb'))).toBe(true);
    expect(maxInFlight).toBeLessThanOrEqual(3);

    vi.restoreAllMocks();
  });
});
