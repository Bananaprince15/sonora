import { fetchAutoplaySimilarTracks } from '@/services/autoplayService';
import { useLibraryStore } from '@/stores/libraryStore';
import { usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';
import type { Track } from '@/types/domain';

export async function startSongRadio(seed: Track): Promise<number> {
  const ui = useUiStore.getState();
  const player = usePlayerStore.getState();

  ui.pushToast({
    tone: 'info',
    title: `Starting ${seed.title} Radio`,
    description: `Curating tracks around ${seed.artistName}`,
    artworkUrl: seed.artworkPath,
    iconKind: 'queue',
  });

  let related: Track[] = [];
  if (!ui.offlineMode) {
    try {
      related = await fetchAutoplaySimilarTracks(
        seed,
        new Set([seed.id]),
        ui.hideDjRemixes,
        12,
      );
    } catch {
      related = [];
    }
  }

  // Fallback to local/liked library if offline or catalog returned sparse matches
  if (related.length < 3) {
    const lib = useLibraryStore.getState();
    const pool = [...lib.likedSongs, ...lib.tracks];
    const seen = new Set([seed.id, ...related.map((t) => t.id)]);
    const artistLower = seed.artistName.toLowerCase();
    const genreLower = (seed.genre || '').toLowerCase();

    const localMatches = pool
      .filter((t) => !seen.has(t.id))
      .sort((a, b) => {
        const score = (x: Track) =>
          (x.artistName.toLowerCase() === artistLower ? 3 : 0) +
          (genreLower && (x.genre || '').toLowerCase() === genreLower ? 2 : 0) +
          (x.liked ? 1 : 0);
        return score(b) - score(a);
      })
      .slice(0, 12 - related.length);
    related = [...related, ...localMatches];
  }

  const stationQueue = [seed, ...related];
  ui.updateUiPrefs({ autoplaySimilar: true });
  await player.setQueue(stationQueue, 0, true);

  ui.pushToast({
    tone: 'success',
    title: `${seed.title} Radio`,
    description: `${stationQueue.length} tracks queued · Endless Autoplay on`,
    artworkUrl: seed.artworkPath,
    iconKind: 'queue',
  });

  return stationQueue.length;
}
