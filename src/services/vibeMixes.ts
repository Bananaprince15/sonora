import { curateChartList } from '@/services/homeCharts';
import {
  searchOfficialItunesCatalog,
  type OfficialCatalogTrack,
} from '@/services/itunesCatalog';

export type VibeIconName = 'brain' | 'moon' | 'coffee' | 'dumbbell' | 'music' | 'zap';

export interface VibePreset {
  id: string;
  label: string;
  subtitle: string;
  accentHex: string;
  query: string;
  iconName: VibeIconName;
}

export const VIBE_PRESETS: readonly VibePreset[] = [
  {
    id: 'focus',
    label: 'Focus',
    subtitle: 'Deep Flow',
    accentHex: '#0A84FF',
    query: 'lo-fi ambient focus instrumental',
    iconName: 'brain',
  },
  {
    id: 'late-night',
    label: 'Late Night',
    subtitle: 'After Hours',
    accentHex: '#64D2FF',
    query: 'late night r&b chill pop',
    iconName: 'moon',
  },
  {
    id: 'chill',
    label: 'Chill',
    subtitle: 'Easy Listening',
    accentHex: '#30D158',
    query: 'acoustic chill indie hits',
    iconName: 'coffee',
  },
  {
    id: 'workout',
    label: 'Workout',
    subtitle: 'High Tempo',
    accentHex: '#FF9F0A',
    query: 'workout hip hop electronic energy',
    iconName: 'dumbbell',
  },
  {
    id: 'sri-lankan-hits',
    label: 'Sri Lankan Hits',
    subtitle: 'Colombo Top',
    accentHex: '#F5D08A',
    query: 'Sinhala pop hits Sri Lanka',
    iconName: 'music',
  },
  {
    id: 'energy',
    label: 'Energy',
    subtitle: 'Upbeat Mix',
    accentHex: '#32ADE6',
    query: 'upbeat dance pop anthems',
    iconName: 'zap',
  },
];

export async function fetchVibeMixTracks(
  vibeId: string,
  hideDjRemixes: boolean
): Promise<{ preset: VibePreset | null; tracks: OfficialCatalogTrack[]; error?: string }> {
  const preset = VIBE_PRESETS.find((v) => v.id === vibeId) ?? null;
  if (!preset) {
    return { preset: null, tracks: [], error: 'Unknown vibe preset.' };
  }
  const res = await searchOfficialItunesCatalog(preset.query, 15);
  if (!res.ok) {
    return { preset, tracks: [], error: res.error ?? `Could not load ${preset.label} Mix.` };
  }
  const curated = curateChartList(res.tracks, hideDjRemixes, 2);
  return { preset, tracks: curated.length > 0 ? curated : res.tracks };
}
