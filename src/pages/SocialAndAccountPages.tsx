import React, { useState } from 'react';
import { Save, UserCircle2, Users } from 'lucide-react';
import { Badge, Button, Card, EmptyState, Input, Switch } from '@/components/ui';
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
      pushToast({ tone: 'info', title: 'Profile updated for current session' });
    }
  };

  return (
    <div className="sn-page-container">
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div
            style={{
              width: 64,
              height: 64,
              borderRadius: 'var(--radius-full)',
              background: 'var(--accent-soft)',
              color: 'var(--accent-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <UserCircle2 size={36} />
          </div>
          <div>
            <h1 style={{ fontSize: 26, fontWeight: 800 }}>{currentUser.displayName}</h1>
            <p style={{ color: 'var(--text-secondary)', fontSize: 13.5 }}>
              @{currentUser.username} · {currentUser.followersCount} followers · {currentUser.followingCount} following
            </p>
          </div>
        </div>
        <Button variant="secondary" size="sm" onClick={() => navigate('settings-account')}>
          Account &amp; Sync Settings
        </Button>
      </div>

      <div className="sn-grid-2">
        <Card>
          <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 12 }}>Edit Profile</h2>
          <form onSubmit={(e) => void handleSaveProfile(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Input label="Display Name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
            <Input label="Bio" value={bio} onChange={(e) => setBio(e.target.value)} />
            <Switch
              label="Private Listening Mode"
              description="Pause sharing listening status with followers."
              checked={privateListening}
              onChange={setPrivateListening}
            />
            <Button type="submit" variant="primary" size="sm" leftIcon={<Save size={14} />}>
              Save Profile
            </Button>
          </form>
        </Card>

        <Card elevated>
          <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 10 }}>Account Status &amp; Public Playlists</h2>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            <Badge tone={currentUser.isGuest ? 'neutral' : 'success'}>
              {currentUser.isGuest ? 'Offline Guest Mode' : 'Registered Account'}
            </Badge>
            <Badge tone={currentUser.syncServerUrl ? 'success' : 'warning'}>
              {currentUser.syncServerUrl ? 'Sync Server Connected' : 'Cloud Sync Unconfigured'}
            </Badge>
          </div>
          <p style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
            Public playlists: {publicPlaylists.length}
          </p>
        </Card>
      </div>
    </div>
  );
};

export const FriendsActivityPage: React.FC = () => {
  const navigate = useNavigationStore((s) => s.navigate);
  const currentUser = useLibraryStore((s) => s.currentUser);

  return (
    <div className="sn-page-container">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800 }}>Friends Activity</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: 13.5 }}>
            Live friend listening activity, collaborative playlists, and shared sessions.
          </p>
        </div>
        <Badge tone={currentUser.syncServerUrl ? 'success' : 'warning'}>
          {currentUser.syncServerUrl ? 'Sync Configured' : 'Sync Server Required'}
        </Badge>
      </div>

      <EmptyState
        icon={<Users size={22} />}
        title={
          currentUser.syncServerUrl
            ? 'No Followed Friends Listening Right Now'
            : 'Multi-User Sync Server Not Configured'
        }
        description={
          currentUser.syncServerUrl
            ? `Connected to ${currentUser.syncServerUrl}. Follow friends to view live listening sessions.`
            : 'SONORA never fabricates fake friends or simulated activity. Configure your self-hosted SONORA Sync Server URL in Account Settings to enable multi-user social activity.'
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
