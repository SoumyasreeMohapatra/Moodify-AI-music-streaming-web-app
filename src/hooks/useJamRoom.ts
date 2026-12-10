import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {
  JamChatMessage,
  JamRoomState,
  JamRoomSummary,
  Track,
} from '../types/music';

const STORAGE_NAME_KEY = 'musicfy_jam_display_name_v1';
const STORAGE_UID_KEY = 'musicfy_jam_tab_uid_v1';
const PARTICIPANT_COLORS = [
  '#10b981',
  '#38bdf8',
  '#f59e0b',
  '#f43f5e',
  '#a78bfa',
  '#2dd4bf',
];

function getOrCreateTabUserId(): string {
  try {
    const existing = sessionStorage.getItem(STORAGE_UID_KEY);
    if (existing) return existing;
    const created = `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    sessionStorage.setItem(STORAGE_UID_KEY, created);
    return created;
  } catch {
    return `u-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function getDefaultDisplayName(): string {
  try {
    const saved = localStorage.getItem(STORAGE_NAME_KEY);
    if (saved && saved.trim()) return saved.trim();
  } catch {
    // ignore
  }
  return `Listener-${Math.floor(100 + Math.random() * 900)}`;
}

function pickUserColor(userId: string): string {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) {
    hash = (hash * 31 + userId.charCodeAt(i)) | 0;
  }
  return PARTICIPANT_COLORS[Math.abs(hash) % PARTICIPANT_COLORS.length];
}

export type JamConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

interface UseJamRoomOptions {
  onStateSync?: (room: JamRoomState, targetTimeSec: number, actionLabel?: string) => void;
  onNotice?: (message: string) => void;
}

export function useJamRoom({onStateSync, onNotice}: UseJamRoomOptions) {
  const userIdRef = useRef<string>(getOrCreateTabUserId());
  const userColorRef = useRef<string>(pickUserColor(userIdRef.current));

  const [displayName, setDisplayNameState] = useState<string>(getDefaultDisplayName);
  const [room, setRoom] = useState<JamRoomState | null>(null);
  const [publicRooms, setPublicRooms] = useState<JamRoomSummary[]>([]);
  const [publicRoomsLoading, setPublicRoomsLoading] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<JamConnectionStatus>('disconnected');
  const [isBusy, setIsBusy] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const activeCodeRef = useRef<string | null>(null);
  const manualLeaveRef = useRef<boolean>(false);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptsRef = useRef<number>(0);
  const clockOffsetRef = useRef<number>(0);
  const pendingOutboxRef = useRef<string[]>([]);

  const onStateSyncRef = useRef(onStateSync);
  onStateSyncRef.current = onStateSync;
  const onNoticeRef = useRef(onNotice);
  onNoticeRef.current = onNotice;
  const displayNameRef = useRef(displayName);
  displayNameRef.current = displayName;

  const setDisplayName = useCallback((name: string) => {
    const cleaned = name.trim().slice(0, 40) || 'Listener';
    setDisplayNameState(cleaned);
    try {
      localStorage.setItem(STORAGE_NAME_KEY, cleaned);
    } catch {
      // ignore
    }
  }, []);

  const getEffectivePosition = useCallback((targetRoom: JamRoomState | null): number => {
    if (!targetRoom) return 0;
    if (!targetRoom.isPlaying) return targetRoom.positionSec;
    const serverNow = Date.now() + clockOffsetRef.current;
    const elapsed = Math.max(0, (serverNow - targetRoom.updatedAt) / 1000);
    const curTrack =
      targetRoom.currentIndex >= 0 ? targetRoom.queue[targetRoom.currentIndex]?.track : undefined;
    const maxDur = curTrack?.duration && curTrack.duration > 0 ? curTrack.duration : 900;
    return Math.min(maxDur, targetRoom.positionSec + elapsed);
  }, []);

  const sendSocketEvent = useCallback((payload: Record<string, unknown>) => {
    const raw = JSON.stringify(payload);
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(raw);
    } else if (activeCodeRef.current) {
      pendingOutboxRef.current.push(raw);
      if (pendingOutboxRef.current.length > 20) {
        pendingOutboxRef.current = pendingOutboxRef.current.slice(-20);
      }
    }
  }, []);

  const fetchPublicRooms = useCallback(async () => {
    setPublicRoomsLoading(true);
    try {
      const res = await fetch('/api/jam/rooms');
      if (!res.ok) return;
      const data = (await res.json()) as {rooms?: JamRoomSummary[]};
      setPublicRooms(data.rooms || []);
    } catch {
      // ignore offline fetch failure
    } finally {
      setPublicRoomsLoading(false);
    }
  }, []);

  const connectToRoomSocket = useCallback((code: string, nameOverride?: string) => {
    const normalized = code.trim().toUpperCase();
    if (!normalized) return;

    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }

    manualLeaveRef.current = false;
    activeCodeRef.current = normalized;

    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.close();
      wsRef.current = null;
    }

    setConnectionStatus(reconnectAttemptsRef.current > 0 ? 'reconnecting' : 'connecting');

    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${wsProtocol}//${window.location.host}/ws/jam`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      reconnectAttemptsRef.current = 0;
      setConnectionStatus('connected');
      ws.send(
        JSON.stringify({
          type: 'jam:join',
          code: normalized,
          userId: userIdRef.current,
          userName: nameOverride || displayNameRef.current,
          color: userColorRef.current,
        })
      );
    };

    ws.onmessage = (event) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(event.data)) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(msg.type || '');
      if (typeof msg.serverTime === 'number') {
        clockOffsetRef.current = msg.serverTime - Date.now();
      }

      if (type === 'jam:init') {
        const nextRoom = msg.room as JamRoomState;
        setRoom(nextRoom);
        setIsBusy(false);
        const pos = getEffectivePosition(nextRoom);
        onStateSyncRef.current?.(nextRoom, pos);

        // Flush any buffered mutations queued during brief disconnect
        if (pendingOutboxRef.current.length > 0) {
          const toFlush = [...pendingOutboxRef.current];
          pendingOutboxRef.current = [];
          for (const raw of toFlush) {
            if (ws.readyState === WebSocket.OPEN) ws.send(raw);
          }
        }
        return;
      }

      if (type === 'jam:state') {
        const nextRoom = msg.room as JamRoomState;
        const actionLabel = typeof msg.actionLabel === 'string' ? msg.actionLabel : undefined;
        setRoom(nextRoom);
        const pos = getEffectivePosition(nextRoom);
        onStateSyncRef.current?.(nextRoom, pos, actionLabel);
        return;
      }

      if (type === 'jam:presence') {
        const participants = (msg.participants || []) as JamRoomState['participants'];
        const user = msg.user as {id?: string; name?: string} | undefined;
        const ev = msg.event === 'left' ? 'left' : 'joined';
        setRoom((prev) => (prev ? {...prev, participants} : prev));
        if (user?.name && user.id !== userIdRef.current) {
          onNoticeRef.current?.(`${user.name} ${ev} the Jam`);
        }
        return;
      }

      if (type === 'jam:chat_message') {
        const chatMsg = msg.message as JamChatMessage;
        setRoom((prev) => {
          if (!prev) return prev;
          if (prev.messages.some((m) => m.messageId === chatMsg.messageId)) {
            return prev;
          }
          return {
            ...prev,
            messages: [...prev.messages.slice(-59), chatMsg],
          };
        });
        return;
      }

      if (type === 'jam:error') {
        const errMsg = typeof msg.message === 'string' ? msg.message : 'Jam connection error.';
        setIsBusy(false);
        onNoticeRef.current?.(errMsg);
        if (errMsg.includes('not found') || errMsg.includes('no longer exists')) {
          manualLeaveRef.current = true;
          activeCodeRef.current = null;
          setRoom(null);
          setConnectionStatus('disconnected');
        }
      }
    };

    ws.onclose = () => {
      wsRef.current = null;
      if (manualLeaveRef.current || !activeCodeRef.current) {
        setConnectionStatus('disconnected');
        return;
      }
      setConnectionStatus('reconnecting');
      const delay = Math.min(5000, 800 * Math.pow(1.6, reconnectAttemptsRef.current));
      reconnectAttemptsRef.current += 1;
      reconnectTimerRef.current = window.setTimeout(() => {
        if (activeCodeRef.current && !manualLeaveRef.current) {
          connectToRoomSocket(activeCodeRef.current);
        }
      }, delay);
    };
  }, [getEffectivePosition]);

  const createRoom = useCallback(
    async (options: {
      roomName: string;
      hostName: string;
      guestsCanControl: boolean;
      isPublic: boolean;
      initialTrack?: Track | null;
      initialQueue?: Track[];
    }) => {
      setIsBusy(true);
      const cleanName = options.hostName.trim().slice(0, 40) || displayNameRef.current;
      setDisplayName(cleanName);

      try {
        const res = await fetch('/api/jam/rooms', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            name: options.roomName.trim() || `${cleanName}'s Jam`,
            hostId: userIdRef.current,
            hostName: cleanName,
            guestsCanControl: options.guestsCanControl,
            isPublic: options.isPublic,
            initialTrack: options.initialTrack || null,
            initialQueue: options.initialQueue || [],
          }),
        });
        const data = (await res.json()) as {room?: JamRoomState; error?: string};
        if (!res.ok || !data.room) {
          throw new Error(data.error || 'Could not create Jam room');
        }
        connectToRoomSocket(data.room.code, cleanName);
        onNoticeRef.current?.(`Created Jam Room ${data.room.code}`);
        return data.room.code;
      } catch (err) {
        setIsBusy(false);
        onNoticeRef.current?.(err instanceof Error ? err.message : 'Failed to create Jam room.');
        return null;
      }
    },
    [connectToRoomSocket, setDisplayName]
  );

  const joinRoom = useCallback(
    async (codeInput: string, guestName?: string) => {
      const code = codeInput.trim().toUpperCase().replace(/^JAM-/, '');
      if (!code) {
        onNoticeRef.current?.('Enter a Jam room code to join.');
        return false;
      }
      const cleanName = (guestName || displayNameRef.current).trim().slice(0, 40) || 'Listener';
      setDisplayName(cleanName);
      setIsBusy(true);

      try {
        const res = await fetch(`/api/jam/rooms/${encodeURIComponent(code)}`);
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as {error?: string};
          throw new Error(data.error || `Jam room "${code}" was not found.`);
        }
        connectToRoomSocket(code, cleanName);
        return true;
      } catch (err) {
        setIsBusy(false);
        onNoticeRef.current?.(err instanceof Error ? err.message : 'Unable to join Jam room.');
        return false;
      }
    },
    [connectToRoomSocket, setDisplayName]
  );

  const leaveRoom = useCallback(() => {
    manualLeaveRef.current = true;
    activeCodeRef.current = null;
    pendingOutboxRef.current = [];
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (wsRef.current) {
      if (wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({type: 'jam:leave'}));
      }
      wsRef.current.onclose = null;
      wsRef.current.close();
      wsRef.current = null;
    }
    setRoom(null);
    setConnectionStatus('disconnected');
    onNoticeRef.current?.('Left Jam room');
  }, []);

  useEffect(() => {
    return () => {
      manualLeaveRef.current = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
      }
    };
  }, []);

  const isHost = useMemo(
    () => Boolean(room && room.hostId === userIdRef.current),
    [room]
  );

  const canControlPlayback = useMemo(
    () => Boolean(room && (room.hostId === userIdRef.current || room.guestsCanControl)),
    [room]
  );

  // Jam Actions
  const playTrack = useCallback(
    (track: Track, list?: Track[]) => {
      if (!canControlPlayback) {
        onNoticeRef.current?.('Host locked playback controls. Use + Jam to queue songs!');
        return;
      }
      sendSocketEvent({
        type: 'jam:play_track',
        track,
        queue: list,
        queueId: `q-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      });
    },
    [canControlPlayback, sendSocketEvent]
  );

  const togglePlayPause = useCallback(
    (nextPlaying: boolean, positionSec: number) => {
      if (!canControlPlayback) {
        onNoticeRef.current?.('Only the Jam host can pause or resume right now.');
        return;
      }
      sendSocketEvent({
        type: 'jam:toggle_play',
        isPlaying: nextPlaying,
        positionSec,
      });
    },
    [canControlPlayback, sendSocketEvent]
  );

  const seek = useCallback(
    (positionSec: number) => {
      if (!canControlPlayback) {
        onNoticeRef.current?.('Only the Jam host can seek playback right now.');
        return;
      }
      sendSocketEvent({type: 'jam:seek', positionSec});
    },
    [canControlPlayback, sendSocketEvent]
  );

  const next = useCallback(
    (fromIndex?: number, autoAdvance = false) => {
      if (!canControlPlayback && !autoAdvance) {
        onNoticeRef.current?.('Only the Jam host can skip tracks right now.');
        return;
      }
      sendSocketEvent({type: 'jam:next', fromIndex, autoAdvance});
    },
    [canControlPlayback, sendSocketEvent]
  );

  const prev = useCallback(() => {
    if (!canControlPlayback) {
      onNoticeRef.current?.('Only the Jam host can change tracks right now.');
      return;
    }
    sendSocketEvent({type: 'jam:prev'});
  }, [canControlPlayback, sendSocketEvent]);

  const playQueueIndex = useCallback(
    (index: number) => {
      if (!canControlPlayback) {
        onNoticeRef.current?.('Only the Jam host can jump to tracks right now.');
        return;
      }
      sendSocketEvent({type: 'jam:queue_play_index', index});
    },
    [canControlPlayback, sendSocketEvent]
  );

  const addToJamQueue = useCallback(
    (track: Track) => {
      sendSocketEvent({
        type: 'jam:queue_add',
        queueId: `q-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        track,
      });
    },
    [sendSocketEvent]
  );

  const addBatchToJamQueue = useCallback(
    (tracks: Track[]) => {
      if (tracks.length === 0) return;
      sendSocketEvent({
        type: 'jam:queue_add_batch',
        tracks,
      });
    },
    [sendSocketEvent]
  );

  const voteQueueItem = useCallback(
    (queueId: string) => {
      sendSocketEvent({type: 'jam:vote', queueId});
    },
    [sendSocketEvent]
  );

  const removeFromJamQueue = useCallback(
    (queueId: string) => {
      if (!canControlPlayback) {
        onNoticeRef.current?.('Only the Jam host can remove songs from the queue.');
        return;
      }
      sendSocketEvent({type: 'jam:queue_remove', queueId});
    },
    [canControlPlayback, sendSocketEvent]
  );

  const updateSettings = useCallback(
    (settings: {guestsCanControl?: boolean; isPublic?: boolean; name?: string}) => {
      if (!isHost) return;
      sendSocketEvent({type: 'jam:settings', ...settings});
    },
    [isHost, sendSocketEvent]
  );

  const sendChatMessage = useCallback(
    (text: string, kind: 'chat' | 'reaction' = 'chat') => {
      const trimmed = text.trim();
      if (!trimmed) return;
      sendSocketEvent({
        type: 'jam:chat',
        messageId: `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        text: trimmed,
        kind,
      });
    },
    [sendSocketEvent]
  );

  return {
    userId: userIdRef.current,
    displayName,
    setDisplayName,
    room,
    publicRooms,
    publicRoomsLoading,
    connectionStatus,
    isBusy,
    isHost,
    canControlPlayback,
    fetchPublicRooms,
    createRoom,
    joinRoom,
    leaveRoom,
    getEffectivePosition,
    playTrack,
    togglePlayPause,
    seek,
    next,
    prev,
    playQueueIndex,
    addToJamQueue,
    addBatchToJamQueue,
    voteQueueItem,
    removeFromJamQueue,
    updateSettings,
    sendChatMessage,
  };
}
