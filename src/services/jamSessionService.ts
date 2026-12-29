import { create } from 'zustand';
import type { Track } from '@/types/domain';

export interface JamSyncPayload {
  type: 'sync' | 'join' | 'leave';
  roomCode: string;
  senderId: string;
  hostName: string;
  track: Track | null;
  isPlaying: boolean;
  positionMs: number;
  updatedAtMs: number;
  participants?: string[];
}

export type JamRole = 'idle' | 'host' | 'guest';

const JAM_RELAY_KEY = 'sonora.jam.relay_url.v1';
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateJamRoomCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)] ?? 'S';
  }
  return code;
}

export function computeDriftAdjustedPositionMs(payload: JamSyncPayload, nowMs = Date.now()): number {
  if (!payload.isPlaying) return Math.max(0, Math.round(payload.positionMs));
  const elapsed = Math.max(0, nowMs - payload.updatedAtMs);
  return Math.max(0, Math.round(payload.positionMs + elapsed));
}

export function getSavedJamRelayBaseUrl(): string {
  if (typeof window === 'undefined') return 'wss://ntfy.sh';
  try {
    return (window.localStorage.getItem(JAM_RELAY_KEY) ?? 'wss://ntfy.sh').trim().replace(/\/+$/, '');
  } catch {
    return 'wss://ntfy.sh';
  }
}

export function saveJamRelayBaseUrl(raw: string): string {
  const clean = (raw.trim() || 'wss://ntfy.sh').replace(/\/+$/, '');
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(JAM_RELAY_KEY, clean);
    } catch {
      // ignore
    }
  }
  return clean;
}

interface JamState {
  role: JamRole;
  roomCode: string | null;
  connectionStatus: 'disconnected' | 'connecting' | 'connected' | 'local_only' | 'error';
  participants: string[];
  relayBaseUrl: string;
  lastError: string | null;
  lastSyncedAtMs: number | null;
  senderId: string;

  setRelayBaseUrl: (url: string) => void;
  startJam: (hostName: string, onRemoteSync?: (payload: JamSyncPayload) => void) => string;
  joinJam: (code: string, guestName: string, onRemoteSync: (payload: JamSyncPayload) => void) => boolean;
  broadcastHostState: (params: {
    hostName: string;
    track: Track | null;
    isPlaying: boolean;
    positionMs: number;
  }) => void;
  leaveJam: (displayName: string) => void;
}

let activeWs: WebSocket | null = null;
let activeBc: BroadcastChannel | null = null;
let currentSyncHandler: ((payload: JamSyncPayload) => void) | null = null;

function closeTransports() {
  if (activeWs) {
    try {
      activeWs.close();
    } catch {
      // ignore
    }
    activeWs = null;
  }
  if (activeBc) {
    try {
      activeBc.close();
    } catch {
      // ignore
    }
    activeBc = null;
  }
  currentSyncHandler = null;
}

function sendViaTransports(roomCode: string, relayBaseUrl: string, payload: JamSyncPayload) {
  const serialized = JSON.stringify(payload);
  try {
    activeBc?.postMessage(payload);
  } catch {
    // ignore
  }
  // If using ntfy.sh WebSocket relay, publish via HTTP POST to the same topic
  if (/^wss?:\/\/ntfy\.sh/i.test(relayBaseUrl)) {
    const httpBase = relayBaseUrl.replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:');
    if (typeof fetch === 'function') {
      void fetch(`${httpBase}/sonora-jam-${roomCode.toLowerCase()}`, {
        method: 'POST',
        body: serialized,
        headers: { Title: 'SONORA Jam' },
      }).catch(() => {});
    }
    return;
  }
  if (activeWs && activeWs.readyState === WebSocket.OPEN) {
    try {
      activeWs.send(serialized);
    } catch {
      // ignore
    }
  }
}

export const useJamSessionStore = create<JamState>((set, get) => ({
  role: 'idle',
  roomCode: null,
  connectionStatus: 'disconnected',
  participants: [],
  relayBaseUrl: getSavedJamRelayBaseUrl(),
  lastError: null,
  lastSyncedAtMs: null,
  senderId: `sn-${Math.random().toString(36).slice(2, 10)}`,

  setRelayBaseUrl: (url) => {
    const saved = saveJamRelayBaseUrl(url);
    set({ relayBaseUrl: saved });
  },

  startJam: (hostName, onRemoteSync) => {
    closeTransports();
    const code = generateJamRoomCode();
    const senderId = get().senderId;
    const relayBaseUrl = get().relayBaseUrl;
    currentSyncHandler = onRemoteSync ?? null;

    set({
      role: 'host',
      roomCode: code,
      connectionStatus: 'connecting',
      participants: [hostName || 'Host'],
      lastError: null,
      lastSyncedAtMs: Date.now(),
    });

    const handleIncoming = (payload: JamSyncPayload) => {
      if (!payload || payload.roomCode !== code || payload.senderId === senderId) return;
      if (payload.type === 'join' && payload.hostName) {
        set((s) => ({
          participants: Array.from(new Set([...s.participants, payload.hostName])),
        }));
      } else if (payload.type === 'leave' && payload.hostName) {
        set((s) => ({
          participants: s.participants.filter((p) => p !== payload.hostName),
        }));
      }
      currentSyncHandler?.(payload);
    };

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        activeBc = new BroadcastChannel(`sonora-jam-${code}`);
        activeBc.onmessage = (evt) => handleIncoming(evt.data as JamSyncPayload);
      } catch {
        // ignore
      }
    }

    if (typeof WebSocket !== 'undefined' && !/jsdom/i.test(navigator.userAgent)) {
      try {
        const wsUrl = /ntfy\.sh/i.test(relayBaseUrl)
          ? `${relayBaseUrl}/sonora-jam-${code.toLowerCase()}/ws`
          : `${relayBaseUrl}/${encodeURIComponent(code)}`;
        activeWs = new WebSocket(wsUrl);
        activeWs.onopen = () => set({ connectionStatus: 'connected', lastError: null });
        activeWs.onerror = () =>
          set({ connectionStatus: 'local_only', lastError: 'Relay unreachable — local tab sync active.' });
        activeWs.onmessage = (evt) => {
          try {
            const outer = JSON.parse(String(evt.data)) as { message?: string } & Partial<JamSyncPayload>;
            const inner = outer.message ? (JSON.parse(outer.message) as JamSyncPayload) : (outer as JamSyncPayload);
            if (inner.roomCode) handleIncoming(inner);
          } catch {
            // ignore non-JSON keepalives
          }
        };
      } catch {
        set({ connectionStatus: 'local_only' });
      }
    } else {
      set({ connectionStatus: 'local_only' });
    }

    return code;
  },

  joinJam: (rawCode, guestName, onRemoteSync) => {
    const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length < 4) {
      set({ lastError: 'Enter a valid 6-character Jam room code.' });
      return false;
    }

    closeTransports();
    const senderId = get().senderId;
    const relayBaseUrl = get().relayBaseUrl;
    currentSyncHandler = onRemoteSync;

    set({
      role: 'guest',
      roomCode: code,
      connectionStatus: 'connecting',
      participants: [guestName || 'Guest'],
      lastError: null,
    });

    const handleIncoming = (payload: JamSyncPayload) => {
      if (!payload || payload.roomCode !== code || payload.senderId === senderId) return;
      if (payload.participants && Array.isArray(payload.participants)) {
        set({ participants: payload.participants });
      }
      if (payload.type === 'sync') {
        set({ lastSyncedAtMs: Date.now(), connectionStatus: 'connected' });
        currentSyncHandler?.(payload);
      }
    };

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        activeBc = new BroadcastChannel(`sonora-jam-${code}`);
        activeBc.onmessage = (evt) => handleIncoming(evt.data as JamSyncPayload);
      } catch {
        // ignore
      }
    }

    const joinMsg: JamSyncPayload = {
      type: 'join',
      roomCode: code,
      senderId,
      hostName: guestName || 'Guest',
      track: null,
      isPlaying: false,
      positionMs: 0,
      updatedAtMs: Date.now(),
    };

    if (typeof WebSocket !== 'undefined' && !/jsdom/i.test(navigator.userAgent)) {
      try {
        const wsUrl = /ntfy\.sh/i.test(relayBaseUrl)
          ? `${relayBaseUrl}/sonora-jam-${code.toLowerCase()}/ws`
          : `${relayBaseUrl}/${encodeURIComponent(code)}`;
        activeWs = new WebSocket(wsUrl);
        activeWs.onopen = () => {
          set({ connectionStatus: 'connected', lastError: null });
          sendViaTransports(code, relayBaseUrl, joinMsg);
        };
        activeWs.onerror = () => {
          set({ connectionStatus: 'local_only', lastError: 'Relay unreachable — listening locally.' });
          sendViaTransports(code, relayBaseUrl, joinMsg);
        };
        activeWs.onmessage = (evt) => {
          try {
            const outer = JSON.parse(String(evt.data)) as { message?: string } & Partial<JamSyncPayload>;
            const inner = outer.message ? (JSON.parse(outer.message) as JamSyncPayload) : (outer as JamSyncPayload);
            if (inner.roomCode) handleIncoming(inner);
          } catch {
            // ignore keepalive frames
          }
        };
      } catch {
        set({ connectionStatus: 'local_only' });
        sendViaTransports(code, relayBaseUrl, joinMsg);
      }
    } else {
      set({ connectionStatus: 'local_only' });
      sendViaTransports(code, relayBaseUrl, joinMsg);
    }

    return true;
  },

  broadcastHostState: ({ hostName, track, isPlaying, positionMs }) => {
    const s = get();
    if (s.role !== 'host' || !s.roomCode) return;
    const payload: JamSyncPayload = {
      type: 'sync',
      roomCode: s.roomCode,
      senderId: s.senderId,
      hostName: hostName || 'Host',
      track,
      isPlaying,
      positionMs: Math.round(positionMs),
      updatedAtMs: Date.now(),
      participants: s.participants,
    };
    sendViaTransports(s.roomCode, s.relayBaseUrl, payload);
    set({ lastSyncedAtMs: payload.updatedAtMs });
  },

  leaveJam: (displayName) => {
    const s = get();
    if (s.roomCode) {
      sendViaTransports(s.roomCode, s.relayBaseUrl, {
        type: 'leave',
        roomCode: s.roomCode,
        senderId: s.senderId,
        hostName: displayName || 'Listener',
        track: null,
        isPlaying: false,
        positionMs: 0,
        updatedAtMs: Date.now(),
      });
    }
    closeTransports();
    set({
      role: 'idle',
      roomCode: null,
      connectionStatus: 'disconnected',
      participants: [],
      lastError: null,
    });
  },
}));
