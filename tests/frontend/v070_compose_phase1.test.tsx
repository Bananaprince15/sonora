import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const ANDROID_RES = path.join(ROOT, 'src-tauri/gen/android/app/src/main/res');
const ANDROID_KT = path.join(ROOT, 'src-tauri/gen/android/app/src/main/java/app/sonora/desktop');
const read = (abs: string) => fs.readFileSync(abs, 'utf8');

describe('SONORA v0.7.0 Native Jetpack Compose Migration (Phase 1 of 3)', () => {
  it('enables Compose compiler plugin and verified native stack in Gradle without removing backend libs', () => {
    const rootGradle = read(path.join(ROOT, 'src-tauri/gen/android/build.gradle.kts'));
    expect(rootGradle).toContain('compose-compiler-gradle-plugin:2.5.0');

    const appGradle = read(path.join(ROOT, 'src-tauri/gen/android/app/build.gradle.kts'));
    expect(appGradle).toContain('org.jetbrains.kotlin.plugin.compose');
    expect(appGradle).toContain('compose = true');
    expect(appGradle).toContain('androidx.compose:compose-bom:2026.06.01');
    expect(appGradle).toContain('io.coil-kt:coil-compose:2.7.0');
    expect(appGradle).toContain('androidx.datastore:datastore-preferences:1.2.1');
    expect(appGradle).toContain('androidx.work:work-runtime-ktx:2.11.2');
    expect(appGradle).toContain('androidx.navigation:navigation-compose:2.9.7');
    expect(appGradle).toContain('NewPipeExtractor:v0.27.2');
    expect(appGradle).toContain('androidx.room:room-runtime:2.8.5');
    expect(appGradle).toMatch(/val media3Version\s*=\s*"1\.11\.2"/);
  });

  it('bundles SIL OFL Unbounded & Figtree TTF fonts and Phosphor-style vector icons', () => {
    for (const f of [
      'unbounded_bold.ttf',
      'figtree_regular.ttf',
      'figtree_medium.ttf',
      'figtree_semibold.ttf',
      'figtree_bold.ttf',
    ]) {
      const p = path.join(ANDROID_RES, 'font', f);
      expect(fs.existsSync(p), `Missing font ${f}`).toBe(true);
      expect(fs.statSync(p).size, `Font ${f} too small`).toBeGreaterThan(20_000);
    }

    for (const icon of [
      'ic_ph_home.xml',
      'ic_ph_home_fill.xml',
      'ic_ph_search.xml',
      'ic_ph_search_fill.xml',
      'ic_ph_library.xml',
      'ic_ph_friends.xml',
      'ic_ph_settings.xml',
      'ic_ph_play_fill.xml',
      'ic_ph_pause_fill.xml',
      'ic_ph_chevron_left.xml',
    ]) {
      expect(fs.existsSync(path.join(ANDROID_RES, 'drawable', icon)), `Missing icon ${icon}`).toBe(true);
    }

    const iconsKt = read(path.join(ANDROID_KT, 'ui/icons/SonoraIcons.kt'));
    expect(iconsKt).toContain('object SonoraIcons');
    expect(iconsKt).toContain('fun PhIcon(');
  });

  it('implements OLED design tokens, AccentOption (Coral/Blue), Unbounded/Figtree typography, and specularGlass', () => {
    const colorKt = read(path.join(ANDROID_KT, 'ui/theme/Color.kt'));
    expect(colorKt).toContain('0xFF000000');
    expect(colorKt).toContain('0xFF141416');
    expect(colorKt).toContain('0xFFFF4F5E');
    expect(colorKt).toContain('0xFF0A84FF');
    expect(colorKt).toContain('enum class AccentOption');

    const typeKt = read(path.join(ANDROID_KT, 'ui/theme/Type.kt'));
    expect(typeKt).toContain('UnboundedFontFamily');
    expect(typeKt).toContain('FigtreeFontFamily');
    expect(typeKt).toContain('fontFeatureSettings = "tnum"');

    expect(colorKt).toContain('0xD9161619');
    const glassKt = read(path.join(ANDROID_KT, 'ui/theme/SpecularGlass.kt'));
    expect(glassKt).toContain('fun Modifier.specularGlass');
    expect(glassKt).toContain('GlassFillObsidian');
    expect(glassKt).toContain('Brush.verticalGradient');
    expect(glassKt).not.toContain('Modifier.blur');
  });

  it('keeps Room DB v7 non-destructive and adds reactive Flow queries + Coordinator flows + Coil/DataStore/WorkManager', () => {
    const dbKt = read(path.join(ANDROID_KT, 'db/SonoraDatabase.kt'));
    expect(dbKt).toContain('version = 8');
    expect(dbKt).toContain('MIGRATION_5_6');
    expect(dbKt).toContain('MIGRATION_6_7');
    expect(dbKt).toContain('MIGRATION_7_8');
    expect(dbKt).toContain('fun observeAll()');
    expect(dbKt).toContain('fun observeAllPlaylists()');
    expect(dbKt).toContain('fun observeTracksForPlaylist(');
    expect(dbKt).not.toContain('fallbackToDestructiveMigration');

    const svcKt = read(path.join(ANDROID_KT, 'SonoraPlaybackService.kt'));
    expect(svcKt).toContain('fullSnapshotFlow');
    expect(svcKt).toContain('tickFlow');
    expect(svcKt).toContain('openNowPlayingFlow');

    const coilKt = read(path.join(ANDROID_KT, 'data/SonoraCoilSetup.kt'));
    expect(coilKt).toContain('SonoraHttpClient.shared');

    const workerKt = read(path.join(ANDROID_KT, 'data/TrackDownloadWorker.kt'));
    expect(workerKt).toContain('OfflineDownloadManager.downloadTrack');
  });

  it('switches MainActivity to pure edge-to-edge Jetpack Compose with zero WebView loaded', () => {
    const mainKt = read(path.join(ANDROID_KT, 'MainActivity.kt'));
    expect(mainKt).toContain('enableEdgeToEdge');
    expect(mainKt).toContain('setContent');
    expect(mainKt).toContain('SonoraApp(');
    expect(mainKt).not.toContain('import android.webkit.WebView');
    expect(mainKt).not.toContain('TauriActivity');

    const vmKt = read(path.join(ANDROID_KT, 'viewmodel/PlaybackViewModel.kt'));
    expect(vmKt).toContain('StateFlow<PlaybackUiState>');
    expect(vmKt).toContain('StateFlow<Long>');
    expect(vmKt).toContain('MediaController.Builder');
    expect(vmKt).toContain('positionMs');
  });

  it('builds single-row SonoraFloatingBar and Home/Search/Library/Detail/SpotifyImport native screens', () => {
    const barKt = read(path.join(ANDROID_KT, 'ui/components/SonoraFloatingBar.kt'));
    expect(barKt).toContain('56.dp');
    expect(barKt).toContain('42.dp');
    expect(barKt).toContain('specularGlass(CircleShape)');
    expect(barKt).toContain('detectHorizontalDragGestures');

    const backKt = read(path.join(ANDROID_KT, 'ui/components/FloatingBackButton.kt'));
    expect(backKt).toContain('DETAIL_TOP_CLEARANCE = 68.dp');

    const spotifyKt = read(path.join(ANDROID_KT, 'ui/components/SpotifyImportSheet.kt'));
    expect(spotifyKt).toContain('arrayOf("*/*")');
    expect(spotifyKt).toContain('truncatedAt100');

    for (const screen of [
      'ui/screens/HomeScreen.kt',
      'ui/screens/SearchScreen.kt',
      'ui/screens/LibraryScreen.kt',
      'ui/screens/DetailScreens.kt',
      'ui/screens/SettingsScreen.kt',
      'ui/screens/FriendsScreen.kt',
      'ui/screens/LicensesScreen.kt',
      'ui/components/PlaylistCollageArt.kt',
      'ui/components/TrackRow.kt',
      'ui/screens/NowPlayingScreen.kt',
      'ui/components/ExpandingScrubber.kt',
      'ui/components/InlineSyncedLyric.kt',
      'ui/components/TrackActionSheet.kt',
    ]) {
      expect(fs.existsSync(path.join(ANDROID_KT, screen)), `Missing ${screen}`).toBe(true);
    }

    const appKt = read(path.join(ANDROID_KT, 'ui/SonoraApp.kt'));
    expect(appKt).toContain('NavHost(');
    expect(appKt).toContain('BackHandler');
  });
});
