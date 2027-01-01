import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const ANDROID_APP = path.join(ROOT, 'src-tauri/gen/android/app');
const ANDROID_KT = path.join(ANDROID_APP, 'src/main/java/app/sonora/desktop');
const read = (abs: string) => fs.readFileSync(abs, 'utf8');

describe('SONORA v1.1.1 Critical Playback Lockup Fix', () => {
  it('replaces dual-player deck swap with single-player equal-power CrossfadeEngine and zero secondary player', () => {
    const cfKt = read(path.join(ANDROID_KT, 'CrossfadeEngine.kt'));
    expect(cfKt).toContain('enum class Phase');
    expect(cfKt).toContain('FADE_OUT');
    expect(cfKt).toContain('FADE_IN');
    expect(cfKt).toContain('onNaturalAutoTransition(');
    expect(cfKt).toContain('fun equalPowerGains(');
    expect(cfKt).toContain('fun shouldBypassForAlbumGapless(');
    expect(cfKt).toContain('finally');
    expect(cfKt).not.toContain('secondaryPlayer');
    expect(cfKt).not.toContain('createSecondaryPlayer');
    expect(cfKt).not.toContain('adoptOutgoingAsSecondary');

    const svcKt = read(path.join(ANDROID_KT, 'SonoraPlaybackService.kt'));
    expect(svcKt).not.toContain('mediaSession?.player =');
    expect(svcKt).not.toContain('completeCrossfadeSwap');
    expect(svcKt).not.toContain('getSecondaryOrNull');
    expect(svcKt).not.toContain('resolvingQueuedIds');
    expect(svcKt).not.toContain('resolveQueuedTrackAsync');
    expect(svcKt).toContain('crossfadeEngine.onNaturalAutoTransition(');
  });

  it('uses AtomicLong playGeneration, cancellable activeLoadJob, ResolvingDataSource, and CacheBypassRoutingDataSource', () => {
    const svcKt = read(path.join(ANDROID_KT, 'SonoraPlaybackService.kt'));
    expect(svcKt).toContain('private val playGeneration = AtomicLong(0L)');
    expect(svcKt).toContain('private var activeLoadJob: Job? = null');
    expect(svcKt).toContain('ResolvingDataSource.Factory(');
    expect(svcKt).toContain('CacheBypassRoutingDataSource');
    expect(svcKt).toContain('BYPASS_CACHE_TAG');
    expect(svcKt).toContain('inFlightResolutions');
    expect(svcKt).toContain('resolvedStreamCache');
    expect(svcKt).toContain('bypassCacheTrackIds');
    expect(svcKt).toContain('cacheSelfHealRetriedByTrack');
    expect(svcKt).toContain('restorePlayerVolumeIfNotFading(');
    expect(svcKt).toContain('sanitizePersistedSourceUri(');
    expect(svcKt).toContain('formatCauseChain(');
    expect(svcKt).toContain('isCacheOrFormatOrHttpError(');
    expect(svcKt).toContain('Cache.CacheException');
    expect(svcKt).toContain('ParserException');
    expect(svcKt).toContain('UnrecognizedInputFormatException');
    expect(svcKt).toContain('fun resetPlaybackEngine(');
    expect(svcKt).toContain('activePlayer.playbackState != Player.STATE_IDLE');
    expect(svcKt).toContain('activePlayer.playerError == null');
  });

  it('hardens SonoraMediaCache with codec-scoped keys, corrupt-index recovery, and direct streaming fallback', () => {
    const cacheKt = read(path.join(ANDROID_KT, 'SonoraMediaCache.kt'));
    expect(cacheKt).toContain('fun buildCacheKey(trackId: String, codecTag: String): String');
    expect(cacheKt).toContain('sonora_${trackId}_${codecTag}');
    expect(cacheKt).toContain('LEGACY_CACHE_DIR_NAME = "exo_stream_cache"');
    expect(cacheKt).toContain('fun getCacheOrNull(context: Context): SimpleCache?');
    expect(cacheKt).toContain('fun buildSafeCacheDataSourceFactory(');
    expect(cacheKt).toContain('fun evictKey(context: Context, cacheKey: String)');
    expect(cacheKt).toContain('deleteStreamCacheDirs(');
    expect(cacheKt).toContain('PlaybackLogBuffer.log(');

    const logKt = read(path.join(ANDROID_KT, 'PlaybackLogBuffer.kt'));
    expect(logKt).toContain('MAX_ENTRIES = 120');
  });

  it('wraps DynamicsProcessing and legacy Equalizer fallback safely in SonoraAudioDspEngine', () => {
    const dspKt = read(path.join(ANDROID_KT, 'SonoraAudioDspEngine.kt'));
    expect(dspKt).toContain('private fun attachLegacyFallbackSafely(');
    expect(dspKt).toContain('Legacy EQ fallback failed');
    expect(dspKt).toContain('Legacy EQ apply failed');
    expect(dspKt).toContain('PlaybackLogBuffer.log(');
  });

  it('wires Reset Playback Engine in PlaybackViewModel, SonoraApp, and SettingsScreen and sanitizes lastPlayedTrack', () => {
    const vmKt = read(path.join(ANDROID_KT, 'viewmodel/PlaybackViewModel.kt'));
    expect(vmKt).toContain('private var playQueueJob: Job? = null');
    expect(vmKt).toContain('playQueueJob?.cancel()');
    expect(vmKt).toContain('fun resetPlaybackEngine()');
    expect(vmKt).toContain('persistedTrack.toJsonString()');

    const appKt = read(path.join(ANDROID_KT, 'ui/SonoraApp.kt'));
    expect(appKt).toContain('onResetPlaybackEngine = playbackViewModel::resetPlaybackEngine');

    const settingsKt = read(path.join(ANDROID_KT, 'ui/screens/SettingsScreen.kt'));
    expect(settingsKt).toContain('label = "Reset Playback Engine"');
    expect(settingsKt).toContain('Reset Playback Engine?');
    expect(settingsKt).toContain('onResetPlaybackEngine()');
  });

  it('preserves Room v8 safety and bumps version consistently to v1.1.1 (versionCode 1101)', () => {
    const dbKt = read(path.join(ANDROID_KT, 'db/SonoraDatabase.kt'));
    expect(dbKt).toContain('version = 8');
    expect(dbKt).not.toContain('fallbackToDestructiveMigration');

    const appGradle = read(path.join(ANDROID_APP, 'build.gradle.kts'));
    expect(appGradle).toContain('versionCode = 1101');
    expect(appGradle).toContain('versionName = "1.1.1"');

    const pkg = JSON.parse(read(path.join(ROOT, 'package.json')));
    expect(pkg.version).toBe('1.1.1');

    const cargo = read(path.join(ROOT, 'src-tauri/Cargo.toml'));
    expect(cargo).toContain('version = "1.1.1"');

    const tauri = JSON.parse(read(path.join(ROOT, 'src-tauri/tauri.conf.json')));
    expect(tauri.version).toBe('1.1.1');
  });
});
