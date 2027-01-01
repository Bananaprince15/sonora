import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const ANDROID_APP = path.join(ROOT, 'src-tauri/gen/android/app');
const ANDROID_KT = path.join(ANDROID_APP, 'src/main/java/app/sonora/desktop');
const ANDROID_RES = path.join(ANDROID_APP, 'src/main/res');
const read = (abs: string) => fs.readFileSync(abs, 'utf8');

describe('SONORA v0.9.0 Audio Waterfall, Version Override, SponsorBlock, Crossfade & Volume Bar', () => {
  it('adds Room v7 track_source_overrides table with non-destructive MIGRATION_6_7', () => {
    const dbKt = read(path.join(ANDROID_KT, 'db/SonoraDatabase.kt'));
    expect(dbKt).toContain('version = 8');
    expect(dbKt).toContain('data class TrackSourceOverrideEntity(');
    expect(dbKt).toContain('interface TrackSourceOverrideDao');
    expect(dbKt).toContain('val MIGRATION_6_7 = object : Migration(6, 7)');
    expect(dbKt).toContain('CREATE TABLE IF NOT EXISTS track_source_overrides');
    expect(dbKt).toContain('MIGRATION_6_7');
    expect(dbKt).not.toContain('fallbackToDestructiveMigration');
  });

  it('implements AudioSourceWaterfall with manual override, strict JioSaavn 320k lookup, and Opus fallback', () => {
    const wfKt = read(path.join(ANDROID_KT, 'AudioSourceWaterfall.kt'));
    expect(wfKt).toContain('trackSourceOverrideDao().getByCanonicalId');
    expect(wfKt).toContain('LOOKUP_TIMEOUT_MS = 3_500L');
    expect(wfKt).toContain('MIN_TITLE_SIMILARITY = 0.85');
    expect(wfKt).toContain('MAX_DURATION_DIFF_MS = 8_000L');
    expect(wfKt).toContain('.header("Range", "bytes=0-1")');
    expect(wfKt).toContain('fetchVersionCandidates(');
    expect(wfKt).toContain('PlaybackLogBuffer.log(');
    expect(wfKt).toContain('Studio-AAC320');
    expect(wfKt).toContain('ManualOverride');

    const repoKt = read(path.join(ANDROID_KT, 'RemoteAudioSourceRepository.kt'));
    expect(repoKt).toContain('AudioSourceWaterfall.resolveWithWaterfall');
    expect(repoKt).toContain('OnDevice-Opus');
  });

  it('implements privacy-preserving SponsorBlock client, service skip/undo, scrubber markers, and CC attribution', () => {
    const sbKt = read(path.join(ANDROID_KT, 'SponsorBlockClient.kt'));
    expect(sbKt).toContain('fun sha256Prefix4(');
    expect(sbKt).toContain('music_offtopic');
    expect(sbKt).toContain('connectSec = 3, readSec = 3, writeSec = 3');
    expect(sbKt).toContain('ConcurrentHashMap');
    expect(sbKt).toContain('parseSegmentsJson');

    const svcKt = read(path.join(ANDROID_KT, 'SonoraPlaybackService.kt'));
    expect(svcKt).toContain('fun undoSponsorBlockSkip(');
    expect(svcKt).toContain('private fun fetchSponsorSegmentsForTrack(');
    expect(svcKt).toContain('put("sponsorSegments", sponsorArr)');
    expect(svcKt).toContain('"Studio-AAC320" -> "aac320"');
    expect(svcKt).toContain('"ManualOverride"');
    expect(svcKt).toContain('SonoraMediaCache.evictTrack(');

    const scrubberKt = read(path.join(ANDROID_KT, 'ui/components/ExpandingScrubber.kt'));
    expect(scrubberKt).toContain('sponsorSegments: List<SponsorSegment> = emptyList()');

    const licensesKt = read(path.join(ANDROID_KT, 'ui/screens/LicensesScreen.kt'));
    expect(licensesKt).toContain('SponsorBlock');
    expect(licensesKt).toContain('CC BY-NC-SA 4.0');
  });

  it('implements single-player equal-power CrossfadeEngine with smart sequential album gapless bypass', () => {
    const cfKt = read(path.join(ANDROID_KT, 'CrossfadeEngine.kt'));
    expect(cfKt).toContain('const val RAMP_STEP_MS = 30L');
    expect(cfKt).toContain('fun equalPowerGains(');
    expect(cfKt).toContain('fun shouldBypassForAlbumGapless(');
    expect(cfKt).toContain('fun onNaturalAutoTransition(');
    expect(cfKt).not.toContain('secondaryPlayer');

    const svcKt = read(path.join(ANDROID_KT, 'SonoraPlaybackService.kt'));
    expect(svcKt).toContain('crossfadeEngine = CrossfadeEngine(');
    expect(svcKt).not.toContain('mediaSession?.player =');
    expect(svcKt).toContain('crossfadeEngine.release()');
    expect(svcKt).not.toContain('standbyPlayer');
    expect(svcKt).not.toContain('crossfadeRampRunnable');
  });

  it('wires AudioVersionSheet, hardware-synced VolumeControlBar, SponsorBlock Undo toast, and Settings toggles', () => {
    for (const icon of [
      'ic_ph_volume_mute.xml',
      'ic_ph_volume_low.xml',
      'ic_ph_volume_high.xml',
    ]) {
      expect(fs.existsSync(path.join(ANDROID_RES, 'drawable', icon)), `Missing ${icon}`).toBe(true);
    }

    const volKt = read(path.join(ANDROID_KT, 'ui/components/VolumeControlBar.kt'));
    expect(volKt).toContain('AudioManager.STREAM_MUSIC');
    expect(volKt).toContain('android.media.VOLUME_CHANGED_ACTION');
    expect(volKt).toContain('DisposableEffect');
    expect(volKt).toContain('unregisterReceiver');
    expect(volKt).toContain('if (dragging) 8.dp else 4.dp');

    const verKt = read(path.join(ANDROID_KT, 'ui/components/AudioVersionSheet.kt'));
    expect(verKt).toContain('Reset to Auto');
    expect(verKt).toContain('STUDIO 320K');
    expect(verKt).toContain('TOPIC');
    expect(verKt).toContain('VEVO');

    const npKt = read(path.join(ANDROID_KT, 'ui/screens/NowPlayingScreen.kt'));
    expect(npKt).toContain('AudioVersionSheet(');
    expect(npKt).toContain('VolumeControlBar()');
    expect(npKt).toContain('sponsorSegments = state.sponsorSegments');
    expect(npKt).toContain('onUndoSponsorSkip');
    expect(npKt).toContain('androidx.compose.animation.AnimatedVisibility(');
    expect(npKt).not.toContain('AudioVersionPickerDialog');

    const settingsKt = read(path.join(ANDROID_KT, 'ui/screens/SettingsScreen.kt'));
    expect(settingsKt).toContain('Prefer 320 kbps Studio Masters');
    expect(settingsKt).toContain('Skip Non-Music Intros & Outros');
    expect(settingsKt).toContain('Uses SponsorBlock to skip skits & silence in music videos');

    const vmKt = read(path.join(ANDROID_KT, 'viewmodel/PlaybackViewModel.kt'));
    expect(vmKt).toContain('AudioSourceWaterfall.fetchVersionCandidates');
    expect(vmKt).toContain('trackSourceOverrideDao().upsert');
    expect(vmKt).toContain('trackSourceOverrideDao().deleteByCanonicalId');
    expect(vmKt).toContain('fun undoSponsorSkip(');
    expect(vmKt).toContain('fun setGaplessEnabled(');
    expect(vmKt).toContain('fun setPreferStudioMasters(');
    expect(vmKt).toContain('fun setSkipSponsorBlock(');
  });

  it('bumps version consistently to v0.9.0 or newer across build configs', () => {
    const appGradle = read(path.join(ANDROID_APP, 'build.gradle.kts'));
    const codeMatch = appGradle.match(/versionCode\s*=\s*(\d+)/);
    expect(Number(codeMatch?.[1] ?? 0)).toBeGreaterThanOrEqual(900);
    expect(appGradle).toMatch(/versionName\s*=\s*"(?:0\.9|1\.\d+)\.\d+"/);

    const pkg = JSON.parse(read(path.join(ROOT, 'package.json')));
    expect(pkg.version).toMatch(/^(?:0\.9|1\.\d+)\.\d+$/);

    const cargo = read(path.join(ROOT, 'src-tauri/Cargo.toml'));
    expect(cargo).toMatch(/version\s*=\s*"(?:0\.9|1\.\d+)\.\d+"/);

    const tauri = JSON.parse(read(path.join(ROOT, 'src-tauri/tauri.conf.json')));
    expect(tauri.version).toMatch(/^(?:0\.9|1\.\d+)\.\d+$/);
  });
});
