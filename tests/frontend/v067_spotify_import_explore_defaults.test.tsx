import fs from 'node:fs';
import path from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SpotifyImportModal } from '@/components/library/SpotifyImportModal';
import { MobileLayout } from '@/components/mobile/MobileLayout';
import { GeneralSettingsPage } from '@/pages/SettingsPages';
import { normalizeSpotifyLink, parseRfc4180Csv, parseSpotifyCsvOrText } from '@/services/spotifyImport';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.resolve(ROOT, rel), 'utf8');

describe('SONORA v0.6.7 Spotify Import, Explore Removal & Fresh-Install Defaults', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete (window as { SonoraAndroid?: unknown }).SonoraAndroid;
  });

  it('normalizes Spotify playlist, album, track, intl, URI, and short share links', () => {
    expect(
      normalizeSpotifyLink('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc123&pt=xyz'),
    ).toEqual({
      valid: true,
      isShortLink: false,
      kind: 'playlist',
      id: '37i9dQZF1DXcBWIGoYBM5M',
      canonicalUrl: 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M',
    });

    expect(
      normalizeSpotifyLink('https://open.spotify.com/intl-en/album/4aawyAB9vmqN3uQ7FjRGTy?si=def'),
    ).toEqual({
      valid: true,
      isShortLink: false,
      kind: 'album',
      id: '4aawyAB9vmqN3uQ7FjRGTy',
      canonicalUrl: 'https://open.spotify.com/album/4aawyAB9vmqN3uQ7FjRGTy',
    });

    expect(normalizeSpotifyLink('spotify:track:7qiZfU4dY1lWllzX7mPBI3')).toEqual({
      valid: true,
      isShortLink: false,
      kind: 'track',
      id: '7qiZfU4dY1lWllzX7mPBI3',
      canonicalUrl: 'https://open.spotify.com/track/7qiZfU4dY1lWllzX7mPBI3',
    });

    expect(normalizeSpotifyLink('https://spotify.link/XyZ123')).toMatchObject({
      valid: true,
      isShortLink: true,
    });
    expect(normalizeSpotifyLink('https://spoti.fi/AbC')).toMatchObject({
      valid: true,
      isShortLink: true,
    });
    expect(normalizeSpotifyLink('https://example.com/not-spotify').valid).toBe(false);
  });

  it('parses RFC-4180 Exportify CSV with quoted commas, escaped quotes, and 500+ rows', () => {
    const sampleCsv = [
      'Track Name,Artist Name(s),Album Name,Duration (ms),Track URI',
      '"Hello, ""World""","Tyler, The Creator; Frank Ocean","Flower, Boy",241000,spotify:track:111',
      '"Night Drive","The Weeknd","After Hours",200500,spotify:track:222',
    ].join('\r\n');

    const matrix = parseRfc4180Csv(sampleCsv);
    expect(matrix).toHaveLength(3);
    expect(matrix[1]?.[0]).toBe('Hello, "World"');

    const parsed = parseSpotifyCsvOrText(sampleCsv, 'Exported.csv');
    expect(parsed.ok).toBe(true);
    expect(parsed.tracks).toHaveLength(2);
    expect(parsed.tracks[0]).toMatchObject({
      title: 'Hello, "World"',
      album: 'Flower, Boy',
      durationMs: 241000,
    });
    expect(parsed.tracks[0]?.artist).toContain('Tyler, The Creator');
    expect(parsed.tracks[0]?.artist).toContain('Frank Ocean');

    // Unlimited 550-row CSV
    const rows = ['Track Name,Artist Name(s),Album Name,Duration (ms)'];
    for (let i = 0; i < 550; i += 1) {
      rows.push(`"Song ${i}","Artist ${i % 17}","Album ${i % 10}",${180000 + i}`);
    }
    const big = parseSpotifyCsvOrText(rows.join('\n'), 'Liked.csv');
    expect(big.ok).toBe(true);
    expect(big.tracks).toHaveLength(550);
  });

  it('parses plain-text Artist - Track Title track lists', () => {
    const text = [
      '1. The Weeknd - Blinding Lights',
      '2. Daft Punk - Instant Crush',
      'Drake - Hotline Bling',
    ].join('\n');
    const parsed = parseSpotifyCsvOrText(text, 'My Mix');
    expect(parsed.ok).toBe(true);
    expect(parsed.tracks).toHaveLength(3);
    expect(parsed.tracks[0]).toMatchObject({ artist: 'The Weeknd', title: 'Blinding Lights' });
    expect(parsed.tracks[2]).toMatchObject({ artist: 'Drake', title: 'Hotline Bling' });
  });

  it('renders SpotifyImportModal with Link and CSV tabs, 100-track notice, and destination selector', () => {
    const onClose = vi.fn();
    render(<SpotifyImportModal open onClose={onClose} />);

    expect(screen.getByText(/Import from Spotify/i)).toBeInTheDocument();
    // Switch to CSV / Text mode and parse plain text
    fireEvent.click(screen.getByRole('tab', { name: /CSV \/ Text/i }));
    const textarea = screen.getByPlaceholderText(/Paste Exportify CSV/i);
    fireEvent.change(textarea, {
      target: {
        value: 'The Weeknd - Blinding Lights\nDaft Punk - Get Lucky',
      },
    });
    const parseBtn = screen.getByRole('button', { name: /Parse Tracks/i });
    fireEvent.click(parseBtn);

    expect(screen.getByText('Blinding Lights')).toBeInTheDocument();
    expect(screen.getByText('Get Lucky')).toBeInTheDocument();
    expect(screen.getByText(/Save as New Playlist/i)).toBeInTheDocument();
    expect(screen.getByText(/Add to Liked Songs/i)).toBeInTheDocument();
  });

  it('completely removes Explore tab and renders strictly 4 balanced tabs without active box', () => {
    expect(fs.existsSync(path.resolve(ROOT, 'src/pages/DiscoverPage.tsx'))).toBe(false);

    const { container } = render(<MobileLayout />);
    const nav = screen.getByRole('navigation', { name: /Mobile navigation/i });
    const tabs = within(nav).getAllByRole('button');
    expect(tabs.map((b) => b.textContent?.trim())).toEqual([
      'Home',
      'Library',
      'Friends',
      'Search',
    ]);
    expect(screen.queryByRole('button', { name: 'Explore' })).not.toBeInTheDocument();
    expect(container.querySelector('.sn-lg-edge-dock__slider')).not.toBeInTheDocument();

    const mobileCss = read('src/styles/mobile.css');
    expect(mobileCss).toContain('repeat(4, minmax(0, 1fr))');

    const ranksPage = read('src/pages/RanksPage.tsx');
    expect(ranksPage).not.toContain('fetchFullLengthChart');
  });

  it('locks exact fresh-install defaults in JS and Kotlin without destructive DB migrations', () => {
    const ui = useUiStore.getState();
    expect(ui.chartRegion).toBe('global');
    expect(ui.hideDjRemixes).toBe(true);
    expect(ui.lyricsTargetLang).toBe('en');
    expect(ui.newYear2027Enabled).toBe(false);
    expect(ui.autoDownloadLikedWifi).toBe(true);
    expect(ui.liquidGlassStyle).toBe('frosted');
    expect(ui.offlineMode).toBe(false);

    const player = usePlayerStore.getState();
    expect(player.crossfadeMs).toBe(9000);
    expect(player.normalizationEnabled).toBe(false);
    expect(player.gaplessEnabled).toBe(true);

    const remoteRepo = read(
      'src-tauri/gen/android/app/src/main/java/app/sonora/desktop/RemoteAudioSourceRepository.kt',
    );
    expect(remoteRepo).toContain('DEFAULT_CROSSFADE_MS = 9_000');
    expect(remoteRepo).toMatch(/KEY_NORMALIZATION[\s\S]*false/);

    const mediaCache = read(
      'src-tauri/gen/android/app/src/main/java/app/sonora/desktop/SonoraMediaCache.kt',
    );
    expect(mediaCache).toContain('DEFAULT_CACHE_CAP_MB = 2048L');

    const db = read(
      'src-tauri/gen/android/app/src/main/java/app/sonora/desktop/db/SonoraDatabase.kt',
    );
    expect(db).toContain('version = 8');
    expect(db).toContain('MIGRATION_5_6');
    expect(db).toContain('MIGRATION_6_7');
    expect(db).toContain('MIGRATION_7_8');
    expect(db).not.toContain('fallbackToDestructiveMigration');
  });

  it('verifies native SpotifyImporter, async bridge safety, and sp: on-demand resolution', () => {
    const importer = read(
      'src-tauri/gen/android/app/src/main/java/app/sonora/desktop/SpotifyImporter.kt',
    );
    expect(importer).toContain('__NEXT_DATA__');
    expect(importer).toContain('oembed');
    expect(importer).toContain('Semaphore(permits = 3)');

    const libVm = read(
      'src-tauri/gen/android/app/src/main/java/app/sonora/desktop/viewmodel/LibraryViewModel.kt',
    );
    expect(libVm).not.toContain('runBlocking');
    for (const method of [
      'importSpotifyLink',
      'parseSpotifyCsvUri',
      'parseSpotifyCsvText',
      'saveSpotifyImport',
      'createPlaylist',
      'deletePlaylist',
      'addTrackToPlaylist',
      'saveTracksAsPlaylist',
    ]) {
      expect(libVm).toContain(`fun ${method}`);
    }

    const playbackSvc = read(
      'src-tauri/gen/android/app/src/main/java/app/sonora/desktop/SonoraPlaybackService.kt',
    );
    expect(playbackSvc).toContain('startsWith("sp:")');

    const downloads = read(
      'src-tauri/gen/android/app/src/main/java/app/sonora/desktop/OfflineDownloadManager.kt',
    );
    expect(downloads).toContain('sp:');
  });

  it('renders clean un-squished Clear Audio Cache row with single Clear button and Import from Spotify row', () => {
    render(<GeneralSettingsPage />);

    const clearTitle = screen.getByText('Clear Audio Cache');
    const clearRow = clearTitle.closest('.sn-ios-row') as HTMLElement;
    expect(clearRow).toBeTruthy();
    const rowButtons = within(clearRow).getAllByRole('button');
    expect(rowButtons).toHaveLength(1);
    expect(rowButtons[0]).toHaveTextContent(/^Clear$/);

    expect(screen.getByText('Clear All Cache')).toBeInTheDocument();
    expect(screen.getByText('Import from Spotify')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Import$/ })).toBeInTheDocument();
  });

  it('preserves strict CSS invariants across src/styles/*.css', () => {
    const stylesDir = path.resolve(ROOT, 'src/styles');
    const files = fs.readdirSync(stylesDir).filter((f) => f.endsWith('.css'));
    const forbidden = [
      /linear-gradient/i,
      /radial-gradient/i,
      /999px/i,
      /9999px/i,
      /#1ed760/i,
      /transition:\s*all\b/i,
    ];
    for (const file of files) {
      const css = fs.readFileSync(path.join(stylesDir, file), 'utf8');
      for (const re of forbidden) {
        expect(css, `${file} matched ${re}`).not.toMatch(re);
      }
    }
  });
});
