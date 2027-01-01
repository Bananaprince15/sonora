import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const ANDROID_RES = path.join(ROOT, 'src-tauri/gen/android/app/src/main/res');
const ANDROID_KT = path.join(ROOT, 'src-tauri/gen/android/app/src/main/java/app/sonora/desktop');
const read = (abs: string) => fs.readFileSync(abs, 'utf8');

describe('SONORA v0.8.1 Flagship Now Playing & 60-120fps Word-Lit Synced Lyrics', () => {
  it('upgrades LyricsRepository with Enhanced LRC parsing, grapheme-safe word timing, and YT captions before plain fallback', () => {
    const repoKt = read(path.join(ANDROID_KT, 'LyricsRepository.kt'));
    expect(repoKt).toContain('data class SyncedLyricWord(');
    expect(repoKt).toContain('BreakIterator.getCharacterInstance()');
    expect(repoKt).toContain('fun countGraphemeClusters(');
    expect(repoKt).toContain('fun populateWordTimings(');
    expect(repoKt).toContain('ENHANCED_WORD_CAPTURE_REGEX');
    expect(repoKt).toContain('if (syncedRawFromLrclib == null && !instrumental)');
    expect(repoKt).toContain('preferNativeScript');
    expect(repoKt).toContain('6_500L');

    const catalogKt = read(path.join(ANDROID_KT, 'data/NativeCatalogRepository.kt'));
    expect(catalogKt).toContain('val matchedVideoId: String? = null');

    const pbVm = read(path.join(ANDROID_KT, 'viewmodel/PlaybackViewModel.kt'));
    expect(pbVm).toContain('matchedVideoId = o.optString("matchedRemoteId")');

    const lyricsVm = read(path.join(ANDROID_KT, 'viewmodel/LyricsViewModel.kt'));
    expect(lyricsVm).toContain('shouldRetryWithVideoId');
    expect(lyricsVm).toContain('track.matchedVideoId');
  });

  it('builds isolated ExpandingScrubber and InlineSyncedLyric leaf composables with zero M3 Slider', () => {
    const scrubberKt = read(path.join(ANDROID_KT, 'ui/components/ExpandingScrubber.kt'));
    expect(scrubberKt).toContain('positionMsFlow.collectAsState()');
    expect(scrubberKt).toContain('if (dragging) 9.dp else 5.dp');
    expect(scrubberKt).toContain('CornerRadius');
    expect(scrubberKt).toContain('CLOCK_TICK');
    expect(scrubberKt).toContain('RoundedCornerShape(8.dp)');
    expect(scrubberKt).not.toContain('Slider(');
    expect(scrubberKt).not.toContain('✨');

    const inlineKt = read(path.join(ANDROID_KT, 'ui/components/InlineSyncedLyric.kt'));
    expect(inlineKt).toContain('positionMsFlow.collectAsState()');
    expect(inlineKt).toContain('withFrameNanos');
    expect(inlineKt).toContain('playbackSpeed');
    expect(inlineKt).toContain('FlowRow(');
    expect(inlineKt).toContain('LifecycleEventEffect');
    expect(inlineKt).toContain('Brush.horizontalGradient');
  });

  it('upgrades NowPlayingScreen, FluidMeshBackground, LyricsOverlay, and Share action to flagship craft', () => {
    expect(fs.existsSync(path.join(ANDROID_KT, 'ui/components/NowPlayingSheet.kt'))).toBe(false);
    expect(fs.existsSync(path.join(ANDROID_RES, 'drawable/ic_ph_share.xml'))).toBe(true);

    const iconsKt = read(path.join(ANDROID_KT, 'ui/icons/SonoraIcons.kt'));
    expect(iconsKt).toContain('val Share = R.drawable.ic_ph_share');

    const actionKt = read(path.join(ANDROID_KT, 'ui/components/TrackActionSheet.kt'));
    expect(actionKt).toContain('TrackActionRow("Share", SonoraIcons.Share)');

    const meshKt = read(path.join(ANDROID_KT, 'ui/components/FluidMeshBackground.kt'));
    expect(meshKt).toContain('LifecycleEventEffect(Lifecycle.Event.ON_START)');
    expect(meshKt).toContain('LifecycleEventEffect(Lifecycle.Event.ON_STOP)');
    expect(meshKt).toContain('1.25f');
    expect(meshKt).toContain('0.42f');

    const npKt = read(path.join(ANDROID_KT, 'ui/screens/NowPlayingScreen.kt'));
    expect(npKt).toContain('fillMaxSize()');
    expect(npKt).toContain('fillMaxWidth(0.88f)');
    expect(npKt).toContain('RoundedCornerShape(18.dp)');
    expect(npKt).toContain('if (state.isPlaying) 1.0f else 0.86f');
    expect(npKt).toContain('HapticFeedbackConstants.CONFIRM');
    expect(npKt).toContain('specularGlass(CircleShape)');
    expect(npKt).toContain('height(54.dp)');
    expect(npKt).toContain('InlineSyncedLyric(');
    expect(npKt).toContain('ExpandingScrubber(');
    expect(npKt).toContain('onShare = onShare?.let');
    expect(npKt).not.toContain('SPECTRUM');
    expect(npKt).not.toContain('✨');
    expect(npKt).not.toContain('Slider(');

    const lyricsKt = read(path.join(ANDROID_KT, 'ui/components/LyricsOverlay.kt'));
    expect(lyricsKt).toContain('FlowRow(');
    expect(lyricsKt).toContain('(-2).dp.toPx()');
    expect(lyricsKt).toContain('blurRadius = 18f');
    expect(lyricsKt).toContain('Color.White.copy(alpha = 0.38f)');
    expect(lyricsKt).toContain('BlendMode.DstIn');
    expect(lyricsKt).toContain('LifecycleEventEffect');
    expect(lyricsKt).not.toContain('Modifier.blur');

    const appKt = read(path.join(ANDROID_KT, 'ui/SonoraApp.kt'));
    expect(appKt).toContain('NowPlayingScreen(');
    expect(appKt).toContain('Intent.ACTION_SEND');
    expect(appKt).toContain('playbackState.currentTrack?.matchedVideoId');

    const gradle = read(path.join(ROOT, 'src-tauri/gen/android/app/build.gradle.kts'));
    expect(gradle).toMatch(/versionCode\s*=\s*(?:80[1-9]|8[1-9]\d|9\d\d|1\d{3})/);
    expect(gradle).toMatch(/versionName\s*=\s*"(?:0\.(?:8|9)|1\.\d+)\.\d+"/);
  });
});
