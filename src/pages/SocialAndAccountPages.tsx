import { getLivePositionNow } from '@/hooks/usePlaybackPosition';
import { useShallow } from 'zustand/react/shallow';
import React, { useEffect, useState } from 'react';
import { Copy, LogOut, Radio, Save, Users } from 'lucide-react';
import { EntityHeader, MediaCard, ShelfSection } from '@/components/media/MediaPrimitives';
import { Badge, Button, EmptyState, Input, Switch } from '@/components/ui';
import { androidBridge } from '@/services/androidBridge';
import {
  computeDriftAdjustedPositionMs,
  useJamSessionStore,
  type JamSyncPayload,
} from '@/services/jamSessionService';
import { tauriClient } from '@/services/tauriClient';
import { useLibraryStore } from '@/stores/libraryStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { usePlayerStore } from '@/stores/playerStore';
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
  const pushToast = useUiStore((s) => s.pushToast);

  const { currentTrack, status, setTrack, setStatus, seek, togglePlayPause } = usePlayerStore(
    useShallow((s) => ({ currentTrack: s.currentTrack, status: s.status, setTrack: s.setTrack, setStatus: s.setStatus, seek: s.seek, togglePlayPause: s.togglePlayPause }))
  );

  const {
    role,
    roomCode,
    connectionStatus,
    participants,
    relayBaseUrl,
    lastError,
    startJam,
    joinJam,
    broadcastHostState,
    leaveJam,
    setRelayBaseUrl,
  } = useJamSessionStore();

  const [joinCode, setJoinCode] = useState('');
  const [relayDraft, setRelayDraft] = useState(relayBaseUrl);
  const [showRelayConfig, setShowRelayConfig] = useState(false);

  // When hosting a Jam, broadcast current track, play/pause, and timestamp to guests
  useEffect(() => {
    if (role !== 'host' || !roomCode) return;
    broadcastHostState({
      hostName: currentUser.displayName,
      track: currentTrack,
      isPlaying: status === 'playing',
      positionMs: getLivePositionNow(),
    });
    const timer = window.setInterval(() => {
      const p = usePlayerStore.getState();
      broadcastHostState({
        hostName: currentUser.displayName,
        track: p.currentTrack,
        isPlaying: p.status === 'playing',
        positionMs: getLivePositionNow(),
      });
    }, 3000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, roomCode, currentTrack?.id, status]);

  const applyRemoteHostSync = (payload: JamSyncPayload) => {
    if (payload.type !== 'sync' || !payload.track) return;
    const adjustedMs = computeDriftAdjustedPositionMs(payload);
    const cur = usePlayerStore.getState();
    if (cur.currentTrack?.id !== payload.track.id) {
      setTrack(payload.track, payload.isPlaying);
      window.setTimeout(() => seek(adjustedMs), 250);
    } else {
      if (Math.abs(getLivePositionNow() - adjustedMs) > 2500) {
        seek(adjustedMs);
      }
      if (payload.isPlaying && cur.status !== 'playing') {
        togglePlayPause();
      } else if (!payload.isPlaying && cur.status === 'playing') {
        setStatus('paused');
      }
    }
  };

  const handleStartJam = () => {
    androidBridge.haptic();
    const code = startJam(currentUser.displayName);
    pushToast({ tone: 'success', title: `Jam started · Code ${code}`, description: 'Share this code with friends to listen together.' });
  };

  const handleJoinJam = (e: React.FormEvent) => {
    e.preventDefault();
    androidBridge.haptic();
    const ok = joinJam(joinCode, currentUser.displayName, applyRemoteHostSync);
    if (ok) {
      pushToast({ tone: 'success', title: `Joined Jam ${joinCode.trim().toUpperCase()}` });
      setJoinCode('');
    }
  };

  const handleCopyCode = async () => {
    if (!roomCode) return;
    try {
      await navigator.clipboard?.writeText(roomCode);
      pushToast({ tone: 'success', title: `Copied room code ${roomCode}` });
    } catch {
      pushToast({ tone: 'info', title: `Room code: ${roomCode}` });
    }
  };

  return (
    <div className="sn-oled-page">
      <div className="sn-oled-hero-header">
        <h1 className="sn-oled-display-title">Friends &amp; Jam</h1>
      </div>

      {/* Live Listening Party (Start / Join Jam) */}
      <section className="sn-ios-card" aria-label="Live Jam Listening Party" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="sn-ios-badge" style={{ backgroundColor: '#FA2D48' }}>
              <Radio size={16} />
            </span>
            <div>
              <div style={{ fontSize: 16, fontWeight: 700, color: '#FFFFFF' }}>Jam Listening Party</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Sync track, play/pause &amp; timestamp in real time
              </div>
            </div>
          </div>
          {role !== 'idle' && (
            <Badge tone={connectionStatus === 'connected' ? 'success' : 'neutral'}>
              {role === 'host' ? 'Hosting' : 'Joined'} · {connectionStatus === 'connected' ? 'Live' : 'Local Sync'}
            </Badge>
          )}
        </div>

        {role === 'idle' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Button variant="primary" size="md" leftIcon={<Radio size={15} />} onClick={handleStartJam}>
              Start a Jam
            </Button>

            <form onSubmit={handleJoinJam} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <div style={{ flex: 1 }}>
                <Input
                  aria-label="Jam room code"
                  placeholder="Enter 6-char room code"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                />
              </div>
              <Button type="submit" variant="secondary" size="md">
                Join Jam
              </Button>
            </form>

            <button
              type="button"
              className="sn-oled-clear-link"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => setShowRelayConfig((v) => !v)}
            >
              {showRelayConfig ? 'Hide relay server' : 'Custom WebSocket relay (optional)'}
            </button>

            {showRelayConfig && (
              <div style={{ display: 'flex', gap: 8 }}>
                <div style={{ flex: 1 }}>
                  <Input
                    aria-label="Jam relay URL"
                    placeholder="wss://ntfy.sh"
                    value={relayDraft}
                    onChange={(e) => setRelayDraft(e.target.value)}
                  />
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setRelayBaseUrl(relayDraft);
                    pushToast({ tone: 'success', title: 'Jam relay saved' });
                  }}
                >
                  Save
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 14px',
                borderRadius: 12,
                backgroundColor: 'rgba(255,255,255,0.06)',
              }}
            >
              <div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                  Room Code
                </div>
                <div className="font-mono" style={{ fontSize: 22, fontWeight: 700, letterSpacing: '0.16em', color: '#FFFFFF' }}>
                  {roomCode}
                </div>
              </div>
              <Button variant="secondary" size="sm" leftIcon={<Copy size={14} />} onClick={() => void handleCopyCode()}>
                Copy
              </Button>
            </div>

            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              <strong style={{ color: '#FFFFFF' }}>{participants.length}</strong>{' '}
              {participants.length === 1 ? 'listener' : 'listeners'}: {participants.join(', ')}
            </div>

            {currentTrack && (
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                Now syncing: <strong style={{ color: '#FFFFFF' }}>{currentTrack.title}</strong> — {currentTrack.artistName}
              </div>
            )}

            {lastError && (
              <div style={{ fontSize: 12.5, color: 'var(--status-warning)' }}>{lastError}</div>
            )}

            <Button
              variant="ghost"
              size="sm"
              leftIcon={<LogOut size={14} />}
              onClick={() => {
                leaveJam(currentUser.displayName);
                pushToast({ tone: 'info', title: 'Left Jam session' });
              }}
            >
              {role === 'host' ? 'End Jam' : 'Leave Jam'}
            </Button>
          </div>
        )}
      </section>

      <EmptyState
        icon={<Users size={30} />}
        title={
          currentUser.syncServerUrl
            ? 'No friends listening right now'
            : 'Connect a sync server for Friend Activity'
        }
        description={
          currentUser.syncServerUrl
            ? `Connected to ${currentUser.syncServerUrl}. Follow friends to view live listening activity.`
            : 'Use Start / Join Jam above for instant real-time sessions, or configure a Sync Server URL in Account Settings.'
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
