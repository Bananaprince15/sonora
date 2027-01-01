import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const ANDROID_APP = path.join(ROOT, 'src-tauri/gen/android/app');
const ANDROID_KT = path.join(ANDROID_APP, 'src/main/java/app/sonora/desktop');
const ANDROID_RES = path.join(ANDROID_APP, 'src/main/res');
const read = (abs: string) => fs.readFileSync(abs, 'utf8');

describe('SONORA v1.0.0 Lyric Cards, Artist Detail, Ambient Focus Mixer, DSP & Share Links', () => {
  it('implements Shareable Lyric Poster Card creator with StaticLayout Unicode export and FileProvider/MediaStore save', () => {
    const lyricsKt = read(path.join(ANDROID_KT, 'ui/components/LyricsOverlay.kt'));
    expect(lyricsKt).toContain('ShareNetwork');
    expect(lyricsKt).toContain('Create Card');
    expect(lyricsKt).toContain('LyricCardSheet(');
    expect(lyricsKt).toContain('combinedClickable');

    const cardKt = read(path.join(ANDROID_KT, 'ui/components/LyricCardSheet.kt'));
    expect(cardKt).toContain('1080, 1920');
    expect(cardKt).toContain('1080, 1080');
    expect(cardKt).toContain('ARTWORK_MESH');
    expect(cardKt).toContain('PURE_OBSIDIAN');
    expect(cardKt).toContain('EDITORIAL_LIGHT');
    expect(cardKt).toContain('StaticLayout.Builder');
    expect(cardKt).toContain('shared_cards');
    expect(cardKt).toContain('lyric_card.png');
    expect(cardKt).toContain('FileProvider.getUriForFile');
    expect(cardKt).toContain('ClipData.newRawUri');
    expect(cardKt).toContain('MediaStore.Images.Media');
    expect(cardKt).toContain('Pictures/SONORA');
    expect(cardKt).toContain('finally');
  });

  it('adds editorial Artist Detail screen, ArtistRepository, 48h NewReleasesWorker, and Room v8 MIGRATION_7_8', () => {
    const dbKt = read(path.join(ANDROID_KT, 'db/SonoraDatabase.kt'));
    expect(dbKt).toContain('version = 8');
    expect(dbKt).toContain('data class FollowedArtistEntity(');
    expect(dbKt).toContain('interface FollowedArtistDao');
    expect(dbKt).toContain('data class ArtistNewReleaseEntity(');
    expect(dbKt).toContain('interface ArtistNewReleaseDao');
    expect(dbKt).toContain('val MIGRATION_7_8 = object : Migration(7, 8)');
    expect(dbKt).toContain('CREATE TABLE IF NOT EXISTS followed_artists');
    expect(dbKt).toContain('CREATE TABLE IF NOT EXISTS artist_new_releases');
    expect(dbKt).toContain('MIGRATION_7_8');
    expect(dbKt).not.toContain('fallbackToDestructiveMigration');

    const artistRepoKt = read(path.join(ANDROID_KT, 'data/ArtistRepository.kt'));
    expect(artistRepoKt).toContain('fetchLatestReleaseForFollowedArtist');

    const artistScreenKt = read(path.join(ANDROID_KT, 'ui/screens/ArtistDetailScreen.kt'));
    expect(artistScreenKt).toContain('Latest Release');
    expect(artistScreenKt).toContain('Top Songs');
    expect(artistScreenKt).toContain('Albums');
    expect(artistScreenKt).toContain('Singles & EPs');
    expect(artistScreenKt).toContain('Similar Artists');
    expect(artistScreenKt).toContain('Following');

    const workerKt = read(path.join(ANDROID_KT, 'data/NewReleasesWorker.kt'));
    expect(workerKt).toContain('48L, TimeUnit.HOURS');
    expect(workerKt).toContain('NetworkType.CONNECTED');
    expect(workerKt).toContain('ExistingPeriodicWorkPolicy.KEEP');
    expect(workerKt).toContain('newReleaseNotifications');

    const settingsKt = read(path.join(ANDROID_KT, 'ui/screens/SettingsScreen.kt'));
    expect(settingsKt).toContain('newReleaseNotifications');
  });

  it('implements procedural 48 kHz Ambient Focus Mixer with Solo Focus foreground service and 5s fade timer', () => {
    const engineKt = read(path.join(ANDROID_KT, 'AmbientNoiseEngine.kt'));
    expect(engineKt).toContain('SAMPLE_RATE = 48_000');
    expect(engineKt).toContain('ENCODING_PCM_FLOAT');
    expect(engineKt).toContain('THREAD_PRIORITY_AUDIO');
    expect(engineKt).toContain('USAGE_MEDIA');
    expect(engineKt).toContain('Deep Brown Noise');
    expect(engineKt).toContain('Warm Pink Noise');
    expect(engineKt).toContain('Soft Rain');
    expect(engineKt).toContain('track.release()');

    const sheetKt = read(path.join(ANDROID_KT, 'ui/components/FocusMixerSheet.kt'));
    expect(sheetKt).toContain('Brown Noise');
    expect(sheetKt).toContain('Pink Noise');
    expect(sheetKt).toContain('Rain');

    const svcKt = read(path.join(ANDROID_KT, 'SonoraPlaybackService.kt'));
    expect(svcKt).toContain('FOCUS_NOTIF_ID = 4207');
    expect(svcKt).toContain('ACTION_FOCUS_PLAY_PAUSE');
    expect(svcKt).toContain('ACTION_FOCUS_STOP');
    expect(svcKt).toContain('ambientEngine.isSoloRunning()');
    expect(svcKt).toContain('5_000f');
    expect(svcKt).toContain('ambientEngine.release()');
  });

  it('adds speed/pitch, click-free stereo balance, mono downmix, EQ 2-tab switcher, and conditional speed badge', () => {
    const procKt = read(path.join(ANDROID_KT, 'StereoBalanceAudioProcessor.kt'));
    expect(procKt).toContain('ENCODING_PCM_FLOAT');
    expect(procKt).toContain('ENCODING_PCM_16BIT');
    expect(procKt).toContain('fun isBypassed()');
    expect(procKt).toContain('override fun isActive()');
    expect(procKt).toContain('SMOOTH_ALPHA');

    const eqKt = read(path.join(ANDROID_KT, 'ui/components/EqualizerSheet.kt'));
    expect(eqKt).toContain('Speed & Balance');
    expect(eqKt).toContain('10-Band EQ');
    expect(eqKt).toContain('Lock Pitch');
    expect(eqKt).toContain('Reset 1.0x');
    expect(eqKt).toContain('Mono Audio');

    const scrubKt = read(path.join(ANDROID_KT, 'ui/components/ExpandingScrubber.kt'));
    expect(scrubKt).toContain('playbackSpeed');
    expect(scrubKt).toContain('onSpeedClick');

    const prefsKt = read(path.join(ANDROID_KT, 'data/SonoraPreferences.kt'));
    expect(prefsKt).toContain('KEY_STEREO_BALANCE');
    expect(prefsKt).toContain('KEY_MONO_DOWNMIX');
    expect(prefsKt).toContain('fun setStereoBalance(');
    expect(prefsKt).toContain('fun setMonoDownmix(');

    const svcKt = read(path.join(ANDROID_KT, 'SonoraPlaybackService.kt'));
    expect(svcKt).toContain('fun setPlaybackSpeedAndPitch(');
    expect(svcKt).toContain('fun setStereoBalanceAndMono(');
    expect(svcKt).toContain('dspJson.has("balance")');
    expect(svcKt).toContain('dspJson.has("monoDownmix")');
    expect(svcKt).toContain('put("playbackPitch"');
    expect(svcKt).toContain('put("stereoBalance"');
    expect(svcKt).toContain('put("monoDownmix"');
  });

  it('wires Android Share-Sheet & deep-link interceptor across manifest, MainActivity, router, and SonoraApp', () => {
    for (const icon of [
      'ic_ph_share_network.xml',
      'ic_ph_cloud_rain.xml',
      'ic_ph_user.xml',
      'ic_ph_bell.xml',
    ]) {
      expect(fs.existsSync(path.join(ANDROID_RES, 'drawable', icon)), `Missing ${icon}`).toBe(true);
    }

    const manifest = read(path.join(ANDROID_APP, 'src/main/AndroidManifest.xml'));
    expect(manifest).toContain('android:launchMode="singleTask"');
    expect(manifest).toContain('android:mimeType="text/plain"');
    expect(manifest).toContain('android:host="youtube.com"');
    expect(manifest).toContain('android:host="music.youtube.com"');
    expect(manifest).toContain('android:host="youtu.be"');
    expect(manifest).toContain('android:host="open.spotify.com"');
    expect(manifest).toContain('android:host="spotify.link"');
    expect(manifest).toContain('android:host="spoti.fi"');

    const mainKt = read(path.join(ANDROID_KT, 'MainActivity.kt'));
    expect(mainKt).toContain('NewReleasesWorker.schedulePeriodic');
    expect(mainKt).toContain('onNewIntent');
    expect(mainKt).toContain('IncomingLinkRouter.enqueueRawInput');

    const routerKt = read(path.join(ANDROID_KT, 'IncomingLinkRouter.kt'));
    expect(routerKt).toContain('fun extractFirstUrl(');
    expect(routerKt).toContain('fun classifyUrl(');
    expect(routerKt).toContain('resolveShortSpotifyUrl');
    expect(routerKt).toContain('resolveYouTubeTrack');
    expect(routerKt).toContain('resolveYouTubePlaylist');

    const appKt = read(path.join(ANDROID_KT, 'ui/SonoraApp.kt'));
    expect(appKt).toContain('route = "artist/{artistName}?dzId={dzId}&track={track}"');
    expect(appKt).toContain('ArtistDetailScreen(');
    expect(appKt).toContain('FocusMixerSheet(');
    expect(appKt).toContain('YouTubePlaylistPreviewSheet(');
    expect(appKt).toContain('IncomingLinkRouter.pendingEvent');
    expect(appKt).toContain('initialLinkUrl = prefilledSpotifyUrl');
  });

  it('maintains consistent v1.x versioning (>= 1000) across build configs', () => {
    const appGradle = read(path.join(ANDROID_APP, 'build.gradle.kts'));
    const codeMatch = appGradle.match(/versionCode\s*=\s*(\d+)/);
    expect(Number(codeMatch?.[1] ?? 0)).toBeGreaterThanOrEqual(1000);
    expect(appGradle).toMatch(/versionName\s*=\s*"1\.\d+\.\d+"/);

    const pkg = JSON.parse(read(path.join(ROOT, 'package.json')));
    expect(pkg.version).toMatch(/^1\.\d+\.\d+$/);

    const cargo = read(path.join(ROOT, 'src-tauri/Cargo.toml'));
    expect(cargo).toMatch(/version\s*=\s*"1\.\d+\.\d+"/);

    const tauri = JSON.parse(read(path.join(ROOT, 'src-tauri/tauri.conf.json')));
    expect(tauri.version).toMatch(/^1\.\d+\.\d+$/);
  });
});
