import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AboutSonoraCard } from '@/components/settings/AboutSonoraCard';
import { HomePage } from '@/pages/HomePage';
import { GeneralSettingsPage } from '@/pages/SettingsPages';
import {
  clearHomeChartsCache,
  curateChartList,
  fetchHomeCharts,
  isDjOrFillerEntry,
  upgradeAppleArtwork600,
} from '@/services/homeCharts';
import { normalizeServerUrl, saveConfiguredServerUrl } from '@/services/remoteApi';
import { useUiStore } from '@/stores/uiStore';

function buildItunesRssAlbums(items: Array<{ id: string; title: string; artist: string }>) {
  return {
    feed: {
      entry: items.map((x) => ({
        id: { attributes: { 'im:id': x.id } },
        'im:name': { label: x.title },
        'im:artist': { label: x.artist },
        'im:image': [
          { label: `https://is1-ssl.mzstatic.com/image/${x.id}/55x55bb.png` },
          { label: `https://is1-ssl.mzstatic.com/image/${x.id}/170x170bb.png` },
        ],
        category: { attributes: { label: 'Pop' } },
        'im:releaseDate': { label: '2026-01-10T00:00:00-07:00' },
        'im:itemCount': { label: '10' },
      })),
    },
  };
}

function buildItunesRssSongs(items: Array<{ id: string; title: string; artist: string }>) {
  return {
    feed: {
      entry: items.map((x) => ({
        id: { attributes: { 'im:id': x.id } },
        'im:name': { label: x.title },
        'im:artist': { label: x.artist },
        'im:collection': {
          'im:name': { label: `${x.title} - Single` },
          link: { attributes: { href: `https://music.apple.com/us/album/x/${x.id}` } },
        },
        'im:image': [{ label: `https://is1-ssl.mzstatic.com/image/${x.id}/170x170bb.png` }],
        category: { attributes: { label: 'Pop' } },
      })),
    },
  };
}

afterEach(() => {
  cleanup();
  clearHomeChartsCache();
  saveConfiguredServerUrl('');
  useUiStore.setState({ chartRegion: 'lk', hideDjRemixes: true });
  vi.unstubAllGlobals();
});

describe('SONORA v0.5.2 Polish Pass (Settings, About, Home Charts)', () => {
  it('sanitizes pasted server URLs strictly to https://host[:port]', () => {
    expect(normalizeServerUrl('  `https://piped.example.com/streams/abc123?foo=bar`  ')).toBe(
      'https://piped.example.com'
    );
    expect(normalizeServerUrl('[invidious.example.org/api/v1/search?q=test]')).toBe(
      'https://invidious.example.org'
    );
    expect(normalizeServerUrl('http://192.168.1.5:8080/search')).toBe('http://192.168.1.5:8080');
    expect(normalizeServerUrl('  ')).toBe('');
  });

  it('filters DJ mixes, remixes, mashups, karaoke, and various artists and caps consecutive artists', () => {
    expect(isDjOrFillerEntry('Clarence Nonstop (Sinhala)', 'Clarence')).toBe(true);
    expect(isDjOrFillerEntry('Party Megamix', 'DJ Roshan')).toBe(true);
    expect(isDjOrFillerEntry('Song (Slowed + Reverb)', 'Anon')).toBe(true);
    expect(isDjOrFillerEntry('Hit Karaoke Version', 'Various Artists')).toBe(true);
    expect(isDjOrFillerEntry('After Hours', 'The Weeknd')).toBe(false);

    const curated = curateChartList(
      [
        { id: '1', title: 'Track 1', artist: 'Artist A' },
        { id: '2', title: 'Track 2', artist: 'Artist A' },
        { id: '3', title: 'Track 3', artist: 'Artist A' },
        { id: '4', title: 'Track 4', artist: 'Artist B' },
        { id: '5', title: 'Club Nonstop', artist: 'DJ Mix' },
        { id: '6', title: 'Track 1', artist: 'Artist A' }, // dup
      ],
      true,
      2
    );

    expect(curated.map((c) => c.id)).toEqual(['1', '2', '4', '3']);
    expect(upgradeAppleArtwork600('https://is1-ssl.mzstatic.com/a/170x170bb.png')).toBe(
      'https://is1-ssl.mzstatic.com/a/600x600bb.png'
    );
  });

  it('smart-blends thin regional charts (lk -> in + us) and caches for 6 hours', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('/lk/rss/topalbums')) {
        return {
          ok: true,
          json: async () =>
            buildItunesRssAlbums([
              { id: 'lk1', title: 'Sinhala Classic', artist: 'Kasun' },
              { id: 'lk2', title: 'DJ Nonstop', artist: 'DJ X' },
            ]),
        };
      }
      if (url.includes('/lk/rss/topsongs')) {
        return {
          ok: true,
          json: async () =>
            buildItunesRssSongs([{ id: 'lks1', title: 'Lanka Song', artist: 'Yohani' }]),
        };
      }
      if (url.includes('/in/rss/topalbums')) {
        return {
          ok: true,
          json: async () =>
            buildItunesRssAlbums(
              Array.from({ length: 6 }, (_, i) => ({
                id: `in${i}`,
                title: `India Album ${i}`,
                artist: `India Artist ${i}`,
              }))
            ),
        };
      }
      if (url.includes('/in/rss/topsongs')) {
        return {
          ok: true,
          json: async () =>
            buildItunesRssSongs(
              Array.from({ length: 6 }, (_, i) => ({
                id: `ins${i}`,
                title: `India Song ${i}`,
                artist: `India Singer ${i}`,
              }))
            ),
        };
      }
      if (url.includes('/us/rss/topalbums')) {
        return {
          ok: true,
          json: async () =>
            buildItunesRssAlbums(
              Array.from({ length: 6 }, (_, i) => ({
                id: `us${i}`,
                title: `Global Album ${i}`,
                artist: `Global Artist ${i}`,
              }))
            ),
        };
      }
      if (url.includes('/us/rss/topsongs')) {
        return {
          ok: true,
          json: async () =>
            buildItunesRssSongs(
              Array.from({ length: 6 }, (_, i) => ({
                id: `uss${i}`,
                title: `Global Song ${i}`,
                artist: `Global Singer ${i}`,
              }))
            ),
        };
      }
      return { ok: false, status: 404 };
    });
    vi.stubGlobal('fetch', fetchMock);

    const fresh = await fetchHomeCharts('lk', true, true);
    expect(fresh.fromCache).toBe(false);
    expect(fresh.albums.length).toBeGreaterThanOrEqual(10);
    expect(fresh.songs.length).toBeGreaterThanOrEqual(10);
    expect(fresh.albums[0]?.artworkUrl).toContain('600x600bb');
    expect(fresh.albums.some((a) => /nonstop|dj/i.test(a.title))).toBe(false);
    expect(fresh.blendedWith).toEqual(['in', 'us']);

    const callsBefore = fetchMock.mock.calls.length;
    const cached = await fetchHomeCharts('lk', true, false);
    expect(cached.fromCache).toBe(true);
    expect(fetchMock.mock.calls.length).toBe(callsBefore);
  });

  it('renders redesigned AboutSonoraCard with profile photo, BD fallback, dynamic version, and 5 feature rows', () => {
    render(<AboutSonoraCard />);
    expect(screen.getByText('Bosilu Dissanayake')).toBeInTheDocument();
    expect(screen.getByText('Creator & Lead Developer')).toBeInTheDocument();
    expect(screen.getByText(/^v\d+\.\d+\.\d+$/)).toBeInTheDocument();
    expect(screen.getByText('Media3 ExoPlayer')).toBeInTheDocument();
    expect(screen.getByText('5-Band EQ · Bass Boost · Crossfade')).toBeInTheDocument();
    expect(screen.getByText('Synced & Offline Cached (LRCLIB)')).toBeInTheDocument();
    expect(screen.getByText('Decoupled Multi-Server API')).toBeInTheDocument();
    expect(screen.getByText('Obsidian Dark · Frosted Glass')).toBeInTheDocument();

    const img = screen.getByRole('img', { name: 'Bosilu Dissanayake' });
    fireEvent.error(img);
    expect(screen.getByText('BD')).toBeInTheDocument();
  });

  it('morphs Save Server URL and Test buttons in Settings and syncs Chart Region & Hide DJ filter', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ items: [] }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<GeneralSettingsPage />);
    fireEvent.click(screen.getByText('Advanced'));
    fireEvent.click(screen.getByText('Remote Server (Sonora-api)'));
    const input = screen.getByLabelText('Server URL');
    fireEvent.change(input, { target: { value: '`https://music.example.com/streams/123`' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Server URL' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Saved/i })).toBeInTheDocument();
    });
    expect(input).toHaveValue('https://music.example.com');

    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Online · \d+ms/i })).toBeInTheDocument();
    });

    // Chart Region segmented control syncs to store
    fireEvent.click(screen.getByRole('tab', { name: 'UK' }));
    expect(useUiStore.getState().chartRegion).toBe('gb');

    // Hide DJ mixes & remixes defaults ON
    expect(useUiStore.getState().hideDjRemixes).toBe(true);
  });

  it('renders Home with zero Audius calls and opens AlbumDetailSheet via iTunes lookup', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('/rss/topalbums')) {
        return {
          ok: true,
          json: async () =>
            buildItunesRssAlbums([
              { id: '1440935467', title: '1989', artist: 'Taylor Swift' },
            ]),
        };
      }
      if (url.includes('/rss/topsongs')) {
        return {
          ok: true,
          json: async () =>
            buildItunesRssSongs([{ id: '111', title: 'Blank Space', artist: 'Taylor Swift' }]),
        };
      }
      if (url.includes('/lookup?id=1440935467')) {
        return {
          ok: true,
          json: async () => ({
            results: [
              {
                wrapperType: 'collection',
                collectionId: 1440935467,
                collectionName: '1989',
                artistName: 'Taylor Swift',
                releaseDate: '2014-10-27T07:00:00Z',
                primaryGenreName: 'Pop',
                artworkUrl100: 'https://is1-ssl.mzstatic.com/1989/100x100bb.jpg',
                trackCount: 1,
              },
              {
                wrapperType: 'track',
                trackId: 1440935468,
                trackName: 'Welcome to New York',
                artistName: 'Taylor Swift',
                collectionName: '1989',
                trackTimeMillis: 212000,
                trackNumber: 1,
                artworkUrl100: 'https://is1-ssl.mzstatic.com/1989/100x100bb.jpg',
              },
            ],
          }),
        };
      }
      return { ok: true, json: async () => ({ feed: { entry: [] } }) };
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<HomePage />);
    const albumBtn = await screen.findByRole('button', { name: /1989/i });
    expect(fetchMock.mock.calls.some((c) => String(c[0]).toLowerCase().includes('audius'))).toBe(false);

    fireEvent.click(albumBtn);
    expect(await screen.findByRole('dialog', { name: '1989' })).toBeInTheDocument();
    expect(await screen.findByText('Welcome to New York')).toBeInTheDocument();
  });
});
