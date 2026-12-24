import React, { useState } from 'react';
import { Save, Users } from 'lucide-react';
import { EntityHeader, MediaCard, ShelfSection } from '@/components/media/MediaPrimitives';
import { Button, EmptyState, Input, Switch } from '@/components/ui';
import { tauriClient } from '@/services/tauriClient';
import { useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { useUiStore } from '@/stores/uiStore';

export const UserProfilePage: React.FC = () => {
  const navigate = useNavigationStore((s) => s.navigate);
  const { currentUser, playlists, setCurrentUser } = useLibraryStore();
  const pushToast = useUiStore((s) => s.pushToast);

  const [displayName, setDisplayName] = useState(currentUser.displayName);
  const [bio, setBio] = useState(currentUser.bio);
  const [privateListening, setPrivateListening] = useState(currentUser.privateListening);

  const publicPlaylists = playlists.filter((p) => p.isPublic);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await tauriClient.authUpdateProfile({
      displayName,
      bio,
      privateListening,
      syncServerUrl: currentUser.syncServerUrl ?? null,
    });
    if (res.ok) {
      setCurrentUser(res.data);
      pushToast({ tone: 'success', title: 'Profile updated' });
    } else {
      setCurrentUser({ ...currentUser, displayName, bio, privateListening });
      pushToast({ tone: 'info', title: 'Profile updated for session' });
    }
  };

  return (
    <div className="sn-page-container">
      <EntityHeader
        typeLabel="Profile"
        title={currentUser.displayName}
        description={currentUser.bio || undefined}
        artworkSrc={currentUser.avatarPath}
        circle
        fallbackKind="artist"
        meta={
          <>
            <span>@{currentUser.username}</span>
            <span>·</span>
            <span>{publicPlaylists.length} Public Playlists</span>
            <span>·</span>
            <span>{currentUser.followersCount} Followers</span>
            <span>·</span>
            <span>{currentUser.followingCount} Following</span>
          </>
        }
      />

      <div className="sn-action-bar">
        <Button variant="secondary" size="sm" onClick={() => navigate('settings-account')}>
          Account &amp; Sync Settings
        </Button>
      </div>

      {publicPlaylists.length > 0 && (
        <ShelfSection title="Public Playlists">
          <div className="sn-shelf__grid">
            {publicPlaylists.map((pl) => (
              <MediaCard
                key={pl.id}
                title={pl.name}
                subtitle={`${pl.trackCount} songs`}
                artworkSrc={pl.artworkPath}
                fallbackKind="playlist"
                onClick={() => navigate('playlist-detail', { entityId: pl.id })}
              />
            ))}
          </div>
        </ShelfSection>
      )}

      <div className="sn-settings-col">
        <section className="sn-settings-section">
          <h2 className="sn-settings-section__title">Edit profile</h2>
          <form onSubmit={(e) => void handleSaveProfile(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 460 }}>
            <Input label="Display name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
            <Input label="Bio" value={bio} onChange={(e) => setBio(e.target.value)} />
            <Switch
              label="Private listening session"
              description="Pause sharing listening activity with followers."
              checked={privateListening}
              onChange={setPrivateListening}
            />
            <div>
              <Button type="submit" variant="primary" size="sm" leftIcon={<Save size={14} />}>
                Save profile
              </Button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
};

export const FriendsActivityPage: React.FC = () => {
  const navigate = useNavigationStore((s) => s.navigate);
  const currentUser = useLibraryStore((s) => s.currentUser);

  return (
    <div className="sn-page-container">
      <h1 style={{ fontSize: 28, fontWeight: 700 }}>Friend Activity</h1>

      <EmptyState
        icon={<Users size={30} />}
        title={
          currentUser.syncServerUrl
            ? 'No friends listening right now'
            : 'Connect a sync server to see friend activity'
        }
        description={
          currentUser.syncServerUrl
            ? `Connected to ${currentUser.syncServerUrl}. Follow friends to view live listening activity.`
            : 'Configure a SONORA Sync Server URL in Account Settings to enable multi-user friend activity and shared sessions.'
        }
        action={
          <Button variant="secondary" size="sm" onClick={() => navigate('settings-account')}>
            Configure Account &amp; Sync
          </Button>
        }
      />
    </div>
  );
};
