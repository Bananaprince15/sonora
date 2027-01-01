import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const ANDROID_ROOT = path.join(ROOT, 'src-tauri/gen/android');
const ANDROID_APP = path.join(ANDROID_ROOT, 'app');
const ANDROID_KT = path.join(ANDROID_APP, 'src/main/java/app/sonora/desktop');
const read = (abs: string) => fs.readFileSync(abs, 'utf8');

describe('SONORA v0.8.0 Pure Native Jetpack Compose (Phases 2 & 3 Complete)', () => {
  it('delivers all Phase 2 Now Playing, Fluid Mesh, 60-120fps Lyrics, Queue & 10-Band EQ components', () => {
    const meshKt = read(path.join(ANDROID_KT, 'ui/components/FluidMeshBackground.kt'));
    expect(meshKt).toContain('Palette.from');
    expect(meshKt).toContain('0.42f');
    expect(meshKt).toContain('LifecycleEventEffect');
    expect(meshKt).toContain('tween(700)');

    const npKt = read(path.join(ANDROID_KT, 'ui/screens/NowPlayingScreen.kt'));
    expect(npKt).toContain('FluidMeshBackground');
    expect(npKt).toContain('DampingRatioLowBouncy');
    expect(npKt).toContain('0.86f');
    expect(npKt).toContain('basicMarquee');
    expect(npKt).toContain('-10s');
    expect(npKt).toContain('+10s');
    expect(npKt).toContain('onSwitchAudioVersion');
    expect(npKt).toContain('AudioVersionSheet(');
    expect(npKt).toContain('onAddToQueue(track)');
    expect(npKt).toContain('ExpandingScrubber(');
    expect(npKt).toContain('InlineSyncedLyric(');

    const lyricsKt = read(path.join(ANDROID_KT, 'ui/components/LyricsOverlay.kt'));
    expect(lyricsKt).toContain('withFrameNanos');
    expect(lyricsKt).toContain('BlendMode.DstIn');
    expect(lyricsKt).not.toContain('Modifier.blur');
    expect(lyricsKt).toContain('InterludeDots');
    expect(lyricsKt).toContain('onToggleTranslate');
    expect(lyricsKt).toContain('onTogglePronunciation');
    expect(lyricsKt).toContain('onAdjustOffset');

    const lyricsRepoKt = read(path.join(ANDROID_KT, 'LyricsRepository.kt'));
    expect(lyricsRepoKt).toContain('fetchYouTubeCaptionsFallback');
    expect(lyricsRepoKt).toContain('newPipeSemaphore.withPermit');
    expect(lyricsRepoKt).not.toContain('withPermitCompat');

    const queueKt = read(path.join(ANDROID_KT, 'ui/components/QueueSheet.kt'));
    expect(queueKt).toContain('Up Next');
    expect(queueKt).toContain('History');
    expect(queueKt).toContain('rememberUpdatedState(idx)');
    expect(queueKt).toContain('pointerInput(qTrack.canonicalId)');
    expect(queueKt).toContain('Save Queue as Playlist');

    const eqKt = read(path.join(ANDROID_KT, 'ui/components/EqualizerSheet.kt'));
    expect(eqKt).toContain('10-Band Equalizer');
    expect(eqKt).toContain('Bass Boost');
    expect(eqKt).toContain('Auto-Switch EQ by Device');
    expect(eqKt).toContain('Limiter Active');

    const svcKt = read(path.join(ANDROID_KT, 'SonoraPlaybackService.kt'));
    expect(svcKt).toContain('fun switchActiveTrackVersion(');
  });

  it('delivers all Phase 3 Settings, exact DataStore defaults, Backup/Restore, Licenses, Friends & Updater', () => {
    const prefsKt = read(path.join(ANDROID_KT, 'data/SonoraPreferences.kt'));
    expect(prefsKt).toContain('audioCodec: String = "opus"');
    expect(prefsKt).toContain('eqPreset: String = "Flat"');
    expect(prefsKt).toContain('crossfadeSec: Int = 9');
    expect(prefsKt).toContain('volumeNormalization: Boolean = false');
    expect(prefsKt).toContain('gaplessPlayback: Boolean = true');
    expect(prefsKt).toContain('trimDeadSilence: Boolean = false');
    expect(prefsKt).toContain('autoplaySimilarTracks: Boolean = true');
    expect(prefsKt).toContain('usbBitPerfectOutput: Boolean = false');
    expect(prefsKt).toContain('autoSwitchEqByDevice: Boolean = true');
    expect(prefsKt).toContain('offlineMode: Boolean = false');
    expect(prefsKt).toContain('autoDownloadLikedWifi: Boolean = true');
    expect(prefsKt).toContain('audioCacheLimitMb: Long = 2048L');
    expect(prefsKt).toContain('chartRegion: String = "global"');
    expect(prefsKt).toContain('hideDjRemixes: Boolean = true');
    expect(prefsKt).toContain('lyricsTargetLang: String = "en"');
    expect(prefsKt).toContain('newYear2027Edition: Boolean = false');
    expect(prefsKt).toContain('motionAndTiltEffects: Boolean = true');
    expect(prefsKt).toContain('musicSource: String = "on_device"');
    expect(prefsKt).toContain('remoteServerUrl: String = ""');

    const settingsKt = read(path.join(ANDROID_KT, 'ui/screens/SettingsScreen.kt'));
    expect(settingsKt).toContain('"500" to "500 MB"');
    expect(settingsKt).toContain('lyricsDao().totalBytes()');
    expect(settingsKt).toContain('verticalScroll(rememberScrollState())');
    expect(settingsKt).toContain('arrayOf("*/*")');
    expect(settingsKt).toContain('Clear Audio Cache');
    expect(settingsKt).toContain('OpenSubsonic / Navidrome');
    expect(settingsKt).toContain('Playback Inspector');
    expect(settingsKt).toContain('SonoraUpdater');

    const backupKt = read(path.join(ANDROID_KT, 'data/SonoraBackupManager.kt'));
    expect(backupKt).toContain('withTransaction');

    const licensesKt = read(path.join(ANDROID_KT, 'ui/screens/LicensesScreen.kt'));
    expect(licensesKt).toContain('NewPipe Extractor');
    expect(licensesKt).toContain('GPL-3.0');
    expect(licensesKt).toContain('Figtree, Unbounded');
    expect(licensesKt).toContain('SIL OFL 1.1');
    expect(licensesKt).toContain('Lyrics come from LRCLIB and YouTube Music.');

    const friendsRepoKt = read(path.join(ANDROID_KT, 'data/FriendsRepository.kt'));
    expect(friendsRepoKt).toContain('DRIFT_THRESHOLD_MS = 450L');
    expect(friendsRepoKt).toContain('BuildConfig.SUPABASE_URL');
    expect(friendsRepoKt).toContain('queue_drops');

    const appKt = read(path.join(ANDROID_KT, 'ui/SonoraApp.kt'));
    expect(appKt).toContain('handleSendToFriend');
    expect(appKt).toContain('broadcastJamState');
    expect(appKt).toContain('composable("licenses")');

    const manifest = read(path.join(ANDROID_APP, 'src/main/AndroidManifest.xml'));
    expect(manifest).toContain('android.permission.REQUEST_INSTALL_PACKAGES');
  });

  it('completely removes dead Android WebView / Tauri glue and bumps to v0.8.0 (versionCode 800)', () => {
    for (const removed of [
      path.join(ANDROID_KT, 'SonoraAndroidBridge.kt'),
      path.join(ANDROID_KT, 'generated'),
      path.join(ANDROID_KT, 'ui/components/NowPlayingQuickSheet.kt'),
      path.join(ANDROID_KT, 'ui/screens/SettingsAndFriendsScreens.kt'),
      path.join(ANDROID_APP, 'src/main/res/layout/activity_main.xml'),
      path.join(ANDROID_APP, 'src/main/assets'),
      path.join(ANDROID_APP, 'src/main/jniLibs'),
      path.join(ANDROID_APP, 'tauri.build.gradle.kts'),
      path.join(ANDROID_APP, 'tauri.properties'),
      path.join(ANDROID_APP, 'proguard-tauri.pro'),
      path.join(ANDROID_ROOT, 'buildSrc'),
      path.join(ANDROID_ROOT, 'tauri.settings.gradle'),
      path.join(ANDROID_ROOT, '.tauri'),
    ]) {
      expect(fs.existsSync(removed), `Legacy artifact still exists: ${removed}`).toBe(false);
    }

    const appGradle = read(path.join(ANDROID_APP, 'build.gradle.kts'));
    expect(appGradle).not.toContain('id("rust")');
    expect(appGradle).not.toContain('androidx.webkit');
    expect(appGradle).not.toContain('tauri.build.gradle.kts');
    expect(appGradle).toMatch(/versionCode\s*=\s*(?:[89]\d\d|1\d{3})/);
    expect(appGradle).toMatch(/versionName\s*=\s*"(?:0\.(?:8|9)|1\.\d+)\.\d+"/);
    expect(appGradle).toContain('SUPABASE_URL');
    expect(appGradle).toContain('SUPABASE_ANON_KEY');
    expect(appGradle).toContain('isMinifyEnabled = true');
    expect(appGradle).toContain('isShrinkResources = true');

    const settingsGradle = read(path.join(ANDROID_ROOT, 'settings.gradle'));
    expect(settingsGradle).not.toContain('tauri.settings.gradle');

    const proguard = read(path.join(ANDROID_APP, 'proguard-rules.pro'));
    expect(proguard).not.toContain('JavascriptInterface');
    expect(proguard).not.toContain('app.tauri.**');
    expect(proguard).toContain('kotlinx.serialization');

    const mainKt = read(path.join(ANDROID_KT, 'MainActivity.kt'));
    expect(mainKt).toContain('migrateLegacyPrefsIfNeeded');
    expect(mainKt).not.toContain('launchActivityForResult');
    expect(mainKt).not.toContain('setGyroEnabled');
    expect(mainKt).not.toContain('import android.webkit.WebView');

    const ci = read(path.join(ROOT, '.github/workflows/android-release.yml'));
    expect(ci).toContain('./gradlew clean assembleDebug assembleRelease --no-daemon');
    expect(ci).not.toContain('tauri android build');

    const pkg = JSON.parse(read(path.join(ROOT, 'package.json')));
    expect(pkg.version).toMatch(/^(?:0\.(?:8|9)|1\.\d+)\.\d+$/);
  });
});
