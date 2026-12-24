import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useNavigationStore } from '@/stores/navigationStore';
import { useUiStore } from '@/stores/uiStore';
import type { AppRoute } from '@/types/domain';
import { HomePage } from './HomePage';
import { SearchPage } from './SearchPage';
import {
  AlbumsPage,
  ArtistsPage,
  LibraryPage,
  LikedSongsPage,
  PlaylistsPage,
  RecentlyPlayedPage,
} from './LibraryPages';
import {
  AlbumDetailPage,
  ArtistDetailPage,
  PlaylistDetailPage,
  TrackDetailPage,
} from './DetailPages';
import { EqualizerPage, LyricsPage, QueuePage } from './PlaybackPages';
import {
  AudiobooksPage,
  DownloadsPage,
  LocalFilesPage,
  PodcastsPage,
} from './MediaSourcePages';
import { FriendsActivityPage, UserProfilePage } from './SocialAndAccountPages';
import {
  AboutPage,
  AccountSettingsPage,
  AudioSettingsPage,
  GeneralSettingsPage,
  PrivacySettingsPage,
  UpdateCenterPage,
} from './SettingsPages';

const ROUTE_COMPONENTS: Record<AppRoute, React.FC> = {
  home: HomePage,
  search: SearchPage,
  library: LibraryPage,
  'liked-songs': LikedSongsPage,
  'recently-played': RecentlyPlayedPage,
  albums: AlbumsPage,
  artists: ArtistsPage,
  playlists: PlaylistsPage,
  'playlist-detail': PlaylistDetailPage,
  'artist-detail': ArtistDetailPage,
  'album-detail': AlbumDetailPage,
  'track-detail': TrackDetailPage,
  queue: QueuePage,
  lyrics: LyricsPage,
  downloads: DownloadsPage,
  'local-files': LocalFilesPage,
  podcasts: PodcastsPage,
  audiobooks: AudiobooksPage,
  profile: UserProfilePage,
  'friends-activity': FriendsActivityPage,
  equalizer: EqualizerPage,
  'settings-audio': AudioSettingsPage,
  'settings-general': GeneralSettingsPage,
  'settings-privacy': PrivacySettingsPage,
  'settings-account': AccountSettingsPage,
  about: AboutPage,
  'update-center': UpdateCenterPage,
};

export const PageRouter: React.FC = () => {
  const current = useNavigationStore((s) => s.current);
  const animationsEnabled = useUiStore((s) => s.animationsEnabled);
  const Component = ROUTE_COMPONENTS[current.route];

  if (!animationsEnabled) {
    return <Component />;
  }

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={`${current.route}:${current.entityId ?? ''}`}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -4 }}
        transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
      >
        <Component />
      </motion.div>
    </AnimatePresence>
  );
};
