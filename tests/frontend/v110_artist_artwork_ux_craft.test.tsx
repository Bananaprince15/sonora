import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const ANDROID_APP = path.join(ROOT, 'src-tauri/gen/android/app');
const ANDROID_KT = path.join(ANDROID_APP, 'src/main/java/app/sonora/desktop');
const ANDROID_RES = path.join(ANDROID_APP, 'src/main/res');
const read = (abs: string) => fs.readFileSync(abs, 'utf8');

describe('SONORA v1.1.0 Artist Resolution, Full-Res Artwork & UX Craft Pass', () => {
  it('parses multi-artist credits cleanly while preserving canonical duo/band exceptions', () => {
    const parserKt = read(path.join(ANDROID_KT, 'data/ArtistCreditParser.kt'));
    expect(parserKt).toContain('fun splitArtists(');
    expect(parserKt).toContain('"Simon & Garfunkel"');
    expect(parserKt).toContain('"Brooks & Dunn"');
    expect(parserKt).toContain('"Twenty One Pilots"');
    expect(parserKt).toContain('"Florence + The Machine"');
    expect(parserKt).toContain('"AC/DC"');
    expect(parserKt).toContain('"Cigarettes After Sex"');

    const pickerKt = read(path.join(ANDROID_KT, 'ui/components/ArtistPickerSheet.kt'));
    expect(pickerKt).toContain('text = "View Artist"');
    expect(pickerKt).toContain('ArtistRepository.fetchQuickArtistPortrait');
  });

  it('centralizes tiered full-resolution artwork upgrading and prevents Coil thumbnail bleed on hero views', () => {
    const upgraderKt = read(path.join(ANDROID_KT, 'ArtworkUrlUpgrader.kt'));
    expect(upgraderKt).toContain('THUMB(240)');
    expect(upgraderKt).toContain('CARD(500)');
    expect(upgraderKt).toContain('HERO(1400)');
    expect(upgraderKt).toContain('/1400x1400cc.jpg');
    expect(upgraderKt).toContain('/1000x1000-000000-80-0-0.jpg');
    expect(upgraderKt).toContain('=s1600-c-k-c0x00ffffff-no-rj');
    expect(upgraderKt).toContain('fun fallbackHeroUrl(');
    expect(upgraderKt).toContain('fun isPlaceholderPortrait(');
    expect(upgraderKt).toContain('fun isLetterboxedYouTubeThumbnail(');

    const heroKt = read(path.join(ANDROID_KT, 'ui/components/HeroArtworkImage.kt'));
    expect(heroKt).toContain('Size.ORIGINAL');
    expect(heroKt).toContain('placeholderMemoryCacheKey');
    expect(heroKt).toContain('onError =');
    expect(heroKt).toContain('ArtworkUrlUpgrader.fallbackHeroUrl');
  });

  it('rebuilds ArtistRepository with ID-verified Deezer, iTunes, Apple og:image, NewPipe fallback & 12h disk cache', () => {
    const repoKt = read(path.join(ANDROID_KT, 'data/ArtistRepository.kt'));
    expect(repoKt).toContain('artist_profiles');
    expect(repoKt).toContain('og:image');
    expect(repoKt).toContain('r.optLong("artistId", -1L) != numericId');
    expect(repoKt).toContain('ChannelInfo.getInfo(ServiceList.YouTube');
    expect(repoKt).toContain('ChannelTabInfo.getInfo(ServiceList.YouTube');
    expect(repoKt).toContain('api.deezer.com');

    const screenKt = read(path.join(ANDROID_KT, 'ui/screens/ArtistDetailScreen.kt'));
    expect(screenKt).toContain('.height(360.dp)');
    expect(screenKt).toContain('BiasAlignment(0f, -0.35f)');
    expect(screenKt).toContain('PullToRefreshBox(');
    expect(screenKt).toContain('Color(0xB8101014)');
    expect(screenKt).toContain('.size(108.dp)');
    expect(screenKt).toContain('onOpenArtist(sim.name, sim.deezerArtistId)');
  });

  it('adds SharedTransitionLayout continuity, reduced-motion guard, fine scrubbing gears, hero gestures & audio route switcher', () => {
    for (const icon of ['ic_ph_bluetooth.xml', 'ic_ph_headphones.xml', 'ic_ph_usb.xml']) {
      expect(fs.existsSync(path.join(ANDROID_RES, 'drawable', icon)), `Missing ${icon}`).toBe(true);
    }

    const motionKt = read(path.join(ANDROID_KT, 'ui/theme/SonoraMotion.kt'));
    expect(motionKt).toContain('ANIMATOR_DURATION_SCALE');
    expect(motionKt).toContain('sharedElement(');
    expect(motionKt).toContain('sharedBounds(');
    expect(motionKt).toContain('OverlayClip(shape)');

    const scrubKt = read(path.join(ANDROID_KT, 'ui/components/ExpandingScrubber.kt'));
    expect(scrubKt).toContain('"Fine Scrubbing"');
    expect(scrubKt).toContain('"Ultra-Fine Scrubbing"');
    expect(scrubKt).toContain('0.5f');
    expect(scrubKt).toContain('0.25f');
    expect(scrubKt).toContain('syncedLines: List<SyncedLyricLine>');

    const routeKt = read(path.join(ANDROID_KT, 'ui/components/AudioRouteIndicator.kt'));
    expect(routeKt).toContain('AudioDeviceCallback');
    expect(routeKt).toContain('LAUNCH_MEDIA_OUTPUT_DIALOG');
    expect(routeKt).toContain('Open System Audio Settings');

    const npKt = read(path.join(ANDROID_KT, 'ui/screens/NowPlayingScreen.kt'));
    expect(npKt).toContain('detectHorizontalDragGestures(');
    expect(npKt).toContain('0.25f');
    expect(npKt).toContain('0.75f');
    expect(npKt).toContain('centerLikeFlash');
    expect(npKt).toContain('AudioRouteIndicator()');
  });

  it('wires Search re-tap focus/select-all and unified 4-second Undo toast host with optimistic mutations', () => {
    const searchKt = read(path.join(ANDROID_KT, 'ui/screens/SearchScreen.kt'));
    expect(searchKt).toContain('focusTrigger');
    expect(searchKt).toContain('FocusRequester');
    expect(searchKt).toContain('TextRange(0, textFieldValue.text.length)');

    const toastKt = read(path.join(ANDROID_KT, 'ui/components/SonoraToastHost.kt'));
    expect(toastKt).toContain('4_000L');
    expect(toastKt).toContain('onExpired');
    expect(toastKt).toContain('fun triggerAction()');

    const pvmKt = read(path.join(ANDROID_KT, 'viewmodel/PlaybackViewModel.kt'));
    expect(pvmKt).toContain('richToastEvents');
    expect(pvmKt).toContain('clearQueueWithUndo');
    expect(pvmKt).toContain('removeFromQueue');

    const lvmKt = read(path.join(ANDROID_KT, 'viewmodel/LibraryViewModel.kt'));
    expect(lvmKt).toContain('removeTrackFromPlaylist');
    expect(lvmKt).toContain('restorePlaylistTrack');

    const appKt = read(path.join(ANDROID_KT, 'ui/SonoraApp.kt'));
    expect(appKt).toContain('SharedTransitionLayout');
    expect(appKt).toContain('SonoraToastHost(');
    expect(appKt).toContain('ArtistPickerSheet(');
  });

  it('preserves Room v8 safety and maintains consistent v1.x versioning (>= 1100) across build configs', () => {
    const dbKt = read(path.join(ANDROID_KT, 'db/SonoraDatabase.kt'));
    expect(dbKt).toContain('version = 8');
    expect(dbKt).not.toContain('fallbackToDestructiveMigration');

    const appGradle = read(path.join(ANDROID_APP, 'build.gradle.kts'));
    const codeMatch = appGradle.match(/versionCode\s*=\s*(\d+)/);
    expect(Number(codeMatch?.[1] ?? 0)).toBeGreaterThanOrEqual(1100);
    expect(appGradle).toMatch(/versionName\s*=\s*"1\.\d+\.\d+"/);

    const pkg = JSON.parse(read(path.join(ROOT, 'package.json')));
    expect(pkg.version).toMatch(/^1\.\d+\.\d+$/);

    const cargo = read(path.join(ROOT, 'src-tauri/Cargo.toml'));
    expect(cargo).toMatch(/version\s*=\s*"1\.\d+\.\d+"/);

    const tauri = JSON.parse(read(path.join(ROOT, 'src-tauri/tauri.conf.json')));
    expect(tauri.version).toMatch(/^1\.\d+\.\d+$/);
  });
});
