import React, { useState } from 'react';
import { Button, Input, Modal, Switch } from '@/components/ui';
import { useLayoutStore } from '@/stores/layoutStore';
import { useUiStore } from '@/stores/uiStore';

interface CreatePlaylistModalProps {
  onCreate?: (payload: {
    name: string;
    description: string;
    isPublic: boolean;
    isSmart: boolean;
  }) => Promise<void> | void;
}

export const CreatePlaylistModal: React.FC<CreatePlaylistModalProps> = ({ onCreate }) => {
  const open = useLayoutStore((s) => s.createPlaylistModalOpen);
  const setOpen = useLayoutStore((s) => s.setCreatePlaylistModalOpen);
  const pushToast = useUiStore((s) => s.pushToast);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [isSmart, setIsSmart] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Playlist name is required.');
      return;
    }

    setError(null);
    setSaving(true);
    try {
      await onCreate?.({ name: trimmed, description: description.trim(), isPublic, isSmart });
      pushToast({
        tone: 'success',
        title: `Playlist "${trimmed}" created`,
        description: isSmart ? 'Smart playlist rules can be configured on the playlist page.' : undefined,
      });
      setName('');
      setDescription('');
      setIsPublic(false);
      setIsSmart(false);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create playlist');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Create Playlist"
      onClose={() => setOpen(false)}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            loading={saving}
            onClick={(e) => void handleSubmit(e)}
          >
            Create
          </Button>
        </>
      }
    >
      <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <Input
          label="Playlist Name"
          placeholder="Late Night Vinyl Sessions"
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={error}
          autoFocus
        />
        <Input
          label="Description"
          placeholder="Optional mood, notes, or curation theme"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <Switch
          label="Smart Playlist"
          description="Automatically populate tracks using genre, artist, play count, or liked rules."
          checked={isSmart}
          onChange={setIsSmart}
        />
        <Switch
          label="Public Playlist"
          description="Allow sharing when connected to a SONORA Sync Server."
          checked={isPublic}
          onChange={setIsPublic}
        />
      </form>
    </Modal>
  );
};
