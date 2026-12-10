import express, {type Express, type Request, type Response} from 'express';
import fs from 'fs';
import type http from 'http';
import os from 'os';
import path from 'path';
import {WebSocket, WebSocketServer} from 'ws';

export interface JamTrackPayload {
  id: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  language: string;
  duration: number;
  artwork: string;
  streamUrl: string;
  rawStreamUrl?: string;
  youtubeVideoId?: string;
  source: 'youtube' | 'audius' | 'csv';
  isFullTrack: boolean;
  bitrateLabel: string;
  releaseYear?: string;
}

export interface JamParticipant {
  id: string;
  name: string;
  color: string;
  isHost: boolean;
  joinedAt: number;
}

export interface JamQueueItem {
  queueId: string;
  track: JamTrackPayload;
  addedBy: string;
  addedById: string;
  addedAt: number;
  upvoterIds?: string[];
}

export interface JamChatMessage {
  messageId: string;
  userId: string;
  userName: string;
  userColor: string;
  text: string;
  kind: 'chat' | 'reaction';
  createdAt: number;
}

export interface JamRoomState {
  code: string;
  name: string;
  hostId: string;
  hostName: string;
  isPublic: boolean;
  guestsCanControl: boolean;
  queue: JamQueueItem[];
  currentIndex: number;
  isPlaying: boolean;
  positionSec: number;
  updatedAt: number;
  participants: JamParticipant[];
  messages: JamChatMessage[];
  createdAt: number;
}

interface SocketClientMeta {
  code: string;
  userId: string;
  name: string;
  color: string;
  joinedAt: number;
  isAlive: boolean;
}

const JAM_ROOMS_FILE = path.join(os.tmpdir(), 'musicfy-jam-rooms.json');
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(existing: Record<string, JamRoomState>): string {
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (!existing[code]) return code;
  }
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}

function loadRooms(): Record<string, JamRoomState> {
  try {
    if (fs.existsSync(JAM_ROOMS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(JAM_ROOMS_FILE, 'utf-8')) as Record<string, JamRoomState>;
      const cutoff = Date.now() - 24 * 60 * 60 * 1000;
      const cleaned: Record<string, JamRoomState> = {};
      for (const [code, room] of Object.entries(parsed)) {
        if (room && room.code && room.updatedAt > cutoff) {
          cleaned[code] = {
            ...room,
            // Clear stale presence on cold server start; live sockets populate participants
            participants: [],
            isPlaying: false,
          };
        }
      }
      return cleaned;
    }
  } catch {
    // ignore corrupt disk cache
  }
  return {};
}

function saveRooms(rooms: Record<string, JamRoomState>) {
  try {
    fs.writeFileSync(JAM_ROOMS_FILE, JSON.stringify(rooms), 'utf-8');
  } catch {
    // ignore disk errors
  }
}

export function setupJamServer(app: Express, httpServer: http.Server) {
  const rooms = loadRooms();
  const roomSockets = new Map<string, Set<WebSocket>>();
  const socketMeta = new WeakMap<WebSocket, SocketClientMeta>();

  function getRoomParticipants(code: string, hostId: string): JamParticipant[] {
    const sockets = roomSockets.get(code);
    if (!sockets) return [];
    const byUserId = new Map<string, JamParticipant>();
    for (const ws of sockets) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      const meta = socketMeta.get(ws);
      if (!meta) continue;
      byUserId.set(meta.userId, {
        id: meta.userId,
        name: meta.name,
        color: meta.color,
        isHost: meta.userId === hostId,
        joinedAt: meta.joinedAt,
      });
    }
    return Array.from(byUserId.values()).sort((a, b) => {
      if (a.isHost !== b.isHost) return a.isHost ? -1 : 1;
      return a.joinedAt - b.joinedAt;
    });
  }

  function serializeRoom(room: JamRoomState): JamRoomState {
    return {
      ...room,
      participants: getRoomParticipants(room.code, room.hostId),
    };
  }

  function computeEffectivePosition(room: JamRoomState): number {
    if (!room.isPlaying) return room.positionSec;
    const elapsed = Math.max(0, (Date.now() - room.updatedAt) / 1000);
    const curTrack = room.currentIndex >= 0 ? room.queue[room.currentIndex]?.track : undefined;
    const maxDur = curTrack?.duration && curTrack.duration > 0 ? curTrack.duration : 900;
    return Math.min(maxDur, room.positionSec + elapsed);
  }

  function broadcastToRoom(code: string, payload: unknown, excludeWs?: WebSocket) {
    const sockets = roomSockets.get(code);
    if (!sockets) return;
    const raw = JSON.stringify(payload);
    for (const client of sockets) {
      if (client === excludeWs) continue;
      if (client.readyState === WebSocket.OPEN) {
        client.send(raw);
      }
    }
  }

  function sendJson(ws: WebSocket, payload: unknown) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  function removeSocketFromRoom(ws: WebSocket) {
    const meta = socketMeta.get(ws);
    if (!meta) return;
    socketMeta.delete(ws);

    const sockets = roomSockets.get(meta.code);
    if (sockets) {
      sockets.delete(ws);
      if (sockets.size === 0) {
        roomSockets.delete(meta.code);
      }
    }

    const room = rooms[meta.code];
    if (room) {
      const participants = getRoomParticipants(meta.code, room.hostId);
      // Pause room cleanly if all listeners left so position stays anchored
      if (participants.length === 0 && room.isPlaying) {
        room.positionSec = computeEffectivePosition(room);
        room.isPlaying = false;
        room.updatedAt = Date.now();
        saveRooms(rooms);
      }
      broadcastToRoom(meta.code, {
        type: 'jam:presence',
        participants,
        event: 'left',
        user: {id: meta.userId, name: meta.name},
      });
    }
  }

  // REST API for creating/discovering Jam rooms
  app.use('/api/jam', express.json({limit: '2mb'}));

  app.get('/api/jam/rooms', (_req: Request, res: Response) => {
    const activeRooms = Object.values(rooms)
      .filter((r) => r.isPublic)
      .map((r) => serializeRoom(r))
      .filter((r) => r.participants.length > 0 || Date.now() - r.updatedAt < 30 * 60 * 1000)
      .sort((a, b) => b.participants.length - a.participants.length || b.updatedAt - a.updatedAt)
      .slice(0, 12)
      .map((r) => ({
        code: r.code,
        name: r.name,
        hostName: r.hostName,
        participantCount: r.participants.length,
        currentTrack: r.currentIndex >= 0 ? r.queue[r.currentIndex]?.track || null : null,
        isPlaying: r.isPlaying,
        guestsCanControl: r.guestsCanControl,
        updatedAt: r.updatedAt,
      }));

    res.json({rooms: activeRooms});
  });

  app.post('/api/jam/rooms', (req: Request, res: Response) => {
    const body = req.body as {
      name?: string;
      hostId?: string;
      hostName?: string;
      guestsCanControl?: boolean;
      isPublic?: boolean;
      initialTrack?: JamTrackPayload | null;
      initialQueue?: JamTrackPayload[];
    };

    const hostId = String(body.hostId || `host-${Date.now().toString(36)}`).slice(0, 64);
    const hostName = String(body.hostName || 'Host').trim().slice(0, 40) || 'Host';
    const roomName = String(body.name || `${hostName}'s Jam`).trim().slice(0, 80) || `${hostName}'s Jam`;
    const code = generateRoomCode(rooms);

    const rawQueue =
      Array.isArray(body.initialQueue) && body.initialQueue.length > 0
        ? body.initialQueue.slice(0, 50)
        : body.initialTrack
          ? [body.initialTrack]
          : [];

    const queue: JamQueueItem[] = rawQueue.map((track, idx) => ({
      queueId: `init-${Date.now().toString(36)}-${idx}`,
      track,
      addedBy: hostName,
      addedById: hostId,
      addedAt: Date.now(),
      upvoterIds: [],
    }));

    const initialIdx =
      body.initialTrack && queue.length > 0
        ? Math.max(
            0,
            queue.findIndex((q) => q.track.id === body.initialTrack?.id)
          )
        : queue.length > 0
          ? 0
          : -1;

    const room: JamRoomState = {
      code,
      name: roomName,
      hostId,
      hostName,
      isPublic: body.isPublic !== false,
      guestsCanControl: body.guestsCanControl !== false,
      queue,
      currentIndex: initialIdx,
      isPlaying: initialIdx >= 0,
      positionSec: 0,
      updatedAt: Date.now(),
      participants: [],
      messages: [],
      createdAt: Date.now(),
    };

    rooms[code] = room;
    saveRooms(rooms);
    res.status(201).json({room: serializeRoom(room)});
  });

  app.get('/api/jam/rooms/:code', (req: Request, res: Response) => {
    const rawCode = Array.isArray(req.params.code) ? req.params.code[0] : req.params.code;
    const code = String(rawCode || '').trim().toUpperCase();
    const room = rooms[code];
    if (!room) {
      res.status(404).json({error: 'Jam room not found or expired.'});
      return;
    }
    res.json({room: serializeRoom(room), serverTime: Date.now()});
  });

  // WebSocket Server mounted cleanly on /ws/jam
  const wss = new WebSocketServer({noServer: true});

  httpServer.on('upgrade', (request, socket, head) => {
    try {
      const url = new URL(request.url || '/', 'http://localhost');
      if (url.pathname === '/ws/jam') {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
      }
    } catch {
      // ignore malformed upgrade URLs
    }
  });

  const heartbeat = setInterval(() => {
    for (const sockets of roomSockets.values()) {
      for (const ws of sockets) {
        const meta = socketMeta.get(ws);
        if (!meta) continue;
        if (!meta.isAlive) {
          removeSocketFromRoom(ws);
          ws.terminate();
          continue;
        }
        meta.isAlive = false;
        ws.ping();
      }
    }
  }, 25000);

  wss.on('close', () => {
    clearInterval(heartbeat);
  });

  wss.on('connection', (ws) => {
    ws.on('pong', () => {
      const meta = socketMeta.get(ws);
      if (meta) meta.isAlive = true;
    });

    ws.on('close', () => {
      removeSocketFromRoom(ws);
    });

    ws.on('message', (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(msg.type || '');

      if (type === 'jam:join') {
        const code = String(msg.code || '').trim().toUpperCase();
        const userId = String(msg.userId || '').trim().slice(0, 64);
        const userName = String(msg.userName || 'Listener').trim().slice(0, 40) || 'Listener';
        const color = String(msg.color || '#10b981').slice(0, 24);

        const room = rooms[code];
        if (!room || !userId) {
          sendJson(ws, {
            type: 'jam:error',
            message: `Jam room "${code || '?'}" was not found. Check the room code or create a new Jam.`,
          });
          return;
        }

        // Leave any previous room this socket was in
        if (socketMeta.has(ws)) {
          removeSocketFromRoom(ws);
        }

        let sockets = roomSockets.get(code);
        if (!sockets) {
          sockets = new Set();
          roomSockets.set(code, sockets);
        }
        sockets.add(ws);

        socketMeta.set(ws, {
          code,
          userId,
          name: userName,
          color,
          joinedAt: Date.now(),
          isAlive: true,
        });

        const serialized = serializeRoom(room);
        sendJson(ws, {
          type: 'jam:init',
          room: serialized,
          serverTime: Date.now(),
        });

        broadcastToRoom(
          code,
          {
            type: 'jam:presence',
            participants: serialized.participants,
            event: 'joined',
            user: {id: userId, name: userName},
          },
          ws
        );
        return;
      }

      if (type === 'jam:leave') {
        removeSocketFromRoom(ws);
        return;
      }

      const meta = socketMeta.get(ws);
      if (!meta) return;
      const room = rooms[meta.code];
      if (!room) {
        sendJson(ws, {type: 'jam:error', message: 'Jam room no longer exists.'});
        return;
      }

      const isHost = meta.userId === room.hostId;
      const canControl = isHost || room.guestsCanControl;

      if (type === 'jam:queue_add') {
        const track = msg.track as JamTrackPayload | undefined;
        const queueId = String(msg.queueId || `q-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`);
        if (!track || !track.id || !track.title) return;

        // Idempotency guard: prevent duplicate queue items on reconnect/retry
        if (room.queue.some((q) => q.queueId === queueId)) {
          return;
        }

        const item: JamQueueItem = {
          queueId,
          track,
          addedBy: meta.name,
          addedById: meta.userId,
          addedAt: Date.now(),
          upvoterIds: [],
        };

        room.queue.push(item);
        if (room.currentIndex < 0) {
          room.currentIndex = 0;
          room.positionSec = 0;
          room.isPlaying = true;
          room.updatedAt = Date.now();
        }
        saveRooms(rooms);

        broadcastToRoom(meta.code, {
          type: 'jam:state',
          room: serializeRoom(room),
          serverTime: Date.now(),
          actorName: meta.name,
          actionLabel: `${meta.name} added "${track.title}" to the Jam`,
        });
        return;
      }

      if (type === 'jam:queue_add_batch') {
        const incomingTracks = Array.isArray(msg.tracks) ? (msg.tracks as JamTrackPayload[]) : [];
        if (incomingTracks.length === 0) return;
        const existingIds = new Set(room.queue.map((q) => q.track.id));
        const added: JamQueueItem[] = [];
        for (let i = 0; i < incomingTracks.length && added.length < 10; i++) {
          const t = incomingTracks[i];
          if (!t?.id || existingIds.has(t.id)) continue;
          existingIds.add(t.id);
          added.push({
            queueId: `radio-${Date.now().toString(36)}-${i}-${t.id.slice(0, 6)}`,
            track: t,
            addedBy: 'Song Radio',
            addedById: meta.userId,
            addedAt: Date.now() + i,
            upvoterIds: [],
          });
        }
        if (added.length === 0) return;
        const wasAtEndOrEmpty = room.currentIndex < 0 || room.currentIndex >= room.queue.length - 1;
        const prevLen = room.queue.length;
        room.queue.push(...added);
        if (room.currentIndex < 0) {
          room.currentIndex = 0;
          room.positionSec = 0;
          room.isPlaying = true;
          room.updatedAt = Date.now();
        } else if (wasAtEndOrEmpty && !room.isPlaying) {
          room.currentIndex = prevLen;
          room.positionSec = 0;
          room.isPlaying = true;
          room.updatedAt = Date.now();
        }
        saveRooms(rooms);

        broadcastToRoom(meta.code, {
          type: 'jam:state',
          room: serializeRoom(room),
          serverTime: Date.now(),
          actorName: 'Song Radio',
          actionLabel: `Auto-Play Radio queued ${added.length} matching tracks`,
        });
        return;
      }

      if (type === 'jam:vote') {
        const queueId = String(msg.queueId || '');
        const idx = room.queue.findIndex((q) => q.queueId === queueId);
        if (idx <= room.currentIndex || idx < 0) return;

        const target = room.queue[idx];
        const prevVotes = target.upvoterIds || [];
        const hasVoted = prevVotes.includes(meta.userId);
        target.upvoterIds = hasVoted
          ? prevVotes.filter((id) => id !== meta.userId)
          : [...prevVotes, meta.userId];

        const head = room.queue.slice(0, room.currentIndex + 1);
        const upcoming = room.queue.slice(room.currentIndex + 1).sort((a, b) => {
          const diff = (b.upvoterIds?.length || 0) - (a.upvoterIds?.length || 0);
          return diff !== 0 ? diff : a.addedAt - b.addedAt;
        });
        room.queue = [...head, ...upcoming];
        saveRooms(rooms);

        broadcastToRoom(meta.code, {
          type: 'jam:state',
          room: serializeRoom(room),
          serverTime: Date.now(),
        });
        return;
      }

      if (type === 'jam:chat') {
        const messageId = String(msg.messageId || `m-${Date.now().toString(36)}`);
        const text = String(msg.text || '').trim().slice(0, 280);
        const kind = msg.kind === 'reaction' ? 'reaction' : 'chat';
        if (!text) return;

        // Idempotency guard
        if (room.messages.some((m) => m.messageId === messageId)) {
          return;
        }

        const chatMsg: JamChatMessage = {
          messageId,
          userId: meta.userId,
          userName: meta.name,
          userColor: meta.color,
          text,
          kind,
          createdAt: Date.now(),
        };

        room.messages = [...room.messages.slice(-59), chatMsg];
        saveRooms(rooms);

        broadcastToRoom(meta.code, {
          type: 'jam:chat_message',
          message: chatMsg,
        });
        return;
      }

      // Playback control & queue mutations require control permission
      if (!canControl) {
        sendJson(ws, {
          type: 'jam:error',
          message: 'Host locked playback controls. You can still add songs to the Jam Queue!',
        });
        return;
      }

      if (type === 'jam:play_track') {
        const track = msg.track as JamTrackPayload | undefined;
        const incomingQueue = Array.isArray(msg.queue) ? (msg.queue as JamTrackPayload[]) : undefined;
        if (!track || !track.id) return;

        if (incomingQueue && incomingQueue.length > 0) {
          room.queue = incomingQueue.slice(0, 60).map((t, idx) => ({
            queueId: `q-${Date.now().toString(36)}-${idx}-${t.id.slice(0, 8)}`,
            track: t,
            addedBy: meta.name,
            addedById: meta.userId,
            addedAt: Date.now(),
          }));
          const idx = room.queue.findIndex((q) => q.track.id === track.id);
          room.currentIndex = idx >= 0 ? idx : 0;
        } else {
          const existingIdx = room.queue.findIndex((q) => q.track.id === track.id);
          if (existingIdx >= 0) {
            room.currentIndex = existingIdx;
          } else {
            const queueId = String(msg.queueId || `q-${Date.now().toString(36)}`);
            room.queue.push({
              queueId,
              track,
              addedBy: meta.name,
              addedById: meta.userId,
              addedAt: Date.now(),
            });
            room.currentIndex = room.queue.length - 1;
          }
        }

        room.positionSec = 0;
        room.isPlaying = true;
        room.updatedAt = Date.now();
        saveRooms(rooms);

        broadcastToRoom(meta.code, {
          type: 'jam:state',
          room: serializeRoom(room),
          serverTime: Date.now(),
          actorName: meta.name,
          actionLabel: `${meta.name} started "${track.title}"`,
        });
        return;
      }

      if (type === 'jam:queue_play_index') {
        const index = Number(msg.index);
        if (!Number.isInteger(index) || index < 0 || index >= room.queue.length) return;
        room.currentIndex = index;
        room.positionSec = 0;
        room.isPlaying = true;
        room.updatedAt = Date.now();
        saveRooms(rooms);

        broadcastToRoom(meta.code, {
          type: 'jam:state',
          room: serializeRoom(room),
          serverTime: Date.now(),
          actorName: meta.name,
          actionLabel: `${meta.name} jumped to "${room.queue[index].track.title}"`,
        });
        return;
      }

      if (type === 'jam:queue_remove') {
        const queueId = String(msg.queueId || '');
        const idx = room.queue.findIndex((q) => q.queueId === queueId);
        if (idx < 0) return;

        // Only host or the person who added the song (if guestsCanControl) can remove
        const removed = room.queue[idx];
        room.queue = room.queue.filter((q) => q.queueId !== queueId);

        if (room.queue.length === 0) {
          room.currentIndex = -1;
          room.positionSec = 0;
          room.isPlaying = false;
        } else if (idx < room.currentIndex) {
          room.currentIndex = Math.max(0, room.currentIndex - 1);
        } else if (idx === room.currentIndex) {
          room.currentIndex = Math.min(idx, room.queue.length - 1);
          room.positionSec = 0;
        }
        room.updatedAt = Date.now();
        saveRooms(rooms);

        broadcastToRoom(meta.code, {
          type: 'jam:state',
          room: serializeRoom(room),
          serverTime: Date.now(),
          actorName: meta.name,
          actionLabel: `${meta.name} removed "${removed.track.title}"`,
        });
        return;
      }

      if (type === 'jam:toggle_play') {
        if (room.currentIndex < 0 && room.queue.length > 0) {
          room.currentIndex = 0;
        }
        if (room.currentIndex < 0) return;

        const nextPlaying = Boolean(msg.isPlaying);
        const reportedPos =
          typeof msg.positionSec === 'number' && Number.isFinite(msg.positionSec)
            ? Math.max(0, msg.positionSec)
            : computeEffectivePosition(room);

        room.positionSec = reportedPos;
        room.isPlaying = nextPlaying;
        room.updatedAt = Date.now();
        saveRooms(rooms);

        broadcastToRoom(meta.code, {
          type: 'jam:state',
          room: serializeRoom(room),
          serverTime: Date.now(),
          actorName: meta.name,
          actionLabel: nextPlaying ? `${meta.name} resumed playback` : `${meta.name} paused the Jam`,
        });
        return;
      }

      if (type === 'jam:seek') {
        if (room.currentIndex < 0) return;
        const pos = Number(msg.positionSec);
        if (!Number.isFinite(pos) || pos < 0) return;
        room.positionSec = pos;
        room.updatedAt = Date.now();
        saveRooms(rooms);

        broadcastToRoom(meta.code, {
          type: 'jam:state',
          room: serializeRoom(room),
          serverTime: Date.now(),
        });
        return;
      }

      if (type === 'jam:next') {
        if (room.queue.length === 0) return;
        // Idempotent guard if triggered by track-ended events
        if (typeof msg.fromIndex === 'number' && msg.fromIndex !== room.currentIndex) {
          return;
        }
        const nextIdx = (room.currentIndex + 1) % room.queue.length;
        room.currentIndex = nextIdx;
        room.positionSec = 0;
        room.isPlaying = true;
        room.updatedAt = Date.now();
        saveRooms(rooms);

        broadcastToRoom(meta.code, {
          type: 'jam:state',
          room: serializeRoom(room),
          serverTime: Date.now(),
          actorName: meta.name,
          actionLabel: msg.autoAdvance
            ? undefined
            : `${meta.name} skipped to "${room.queue[nextIdx].track.title}"`,
        });
        return;
      }

      if (type === 'jam:prev') {
        if (room.queue.length === 0) return;
        const currentPos = computeEffectivePosition(room);
        if (currentPos > 4) {
          room.positionSec = 0;
        } else {
          room.currentIndex = (room.currentIndex - 1 + room.queue.length) % room.queue.length;
          room.positionSec = 0;
        }
        room.isPlaying = true;
        room.updatedAt = Date.now();
        saveRooms(rooms);

        broadcastToRoom(meta.code, {
          type: 'jam:state',
          room: serializeRoom(room),
          serverTime: Date.now(),
        });
        return;
      }

      if (type === 'jam:settings') {
        if (!isHost) {
          sendJson(ws, {type: 'jam:error', message: 'Only the Jam host can change room settings.'});
          return;
        }
        if (typeof msg.guestsCanControl === 'boolean') {
          room.guestsCanControl = msg.guestsCanControl;
        }
        if (typeof msg.isPublic === 'boolean') {
          room.isPublic = msg.isPublic;
        }
        if (typeof msg.name === 'string' && msg.name.trim()) {
          room.name = msg.name.trim().slice(0, 80);
        }
        saveRooms(rooms);

        broadcastToRoom(meta.code, {
          type: 'jam:state',
          room: serializeRoom(room),
          serverTime: Date.now(),
          actorName: meta.name,
          actionLabel:
            typeof msg.guestsCanControl === 'boolean'
              ? msg.guestsCanControl
                ? 'Host enabled guest playback controls'
                : 'Host locked playback to Host-only (guests can still queue songs)'
              : undefined,
        });
      }
    });
  });
}
