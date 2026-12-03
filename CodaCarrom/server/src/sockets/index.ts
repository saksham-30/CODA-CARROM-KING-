import type { Server as HttpServer } from 'http';
import { Server, type Socket } from 'socket.io';
import { GameRoom } from '../rooms/GameRoom.js';
import type { ClientEvent } from 'codacarrom-shared';
import { EVENT, isGameMode } from 'codacarrom-shared';

const ROOM_ID_PATTERN = /^[A-Z0-9]{6}$/;

interface SocketServerOptions {
  path?: string;
  addTrailingSlash?: boolean;
}

function isClientEvent(value: unknown): value is ClientEvent {
  if (!value || typeof value !== 'object') return false;
  const event = value as Record<string, unknown>;
  switch (event.type) {
    case 'join':
      return typeof event.name === 'string' &&
        typeof event.roomId === 'string' &&
        ROOM_ID_PATTERN.test(event.roomId) &&
        (event.mode === undefined || isGameMode(event.mode));
    case 'strike':
      return Boolean(event.input && typeof event.input === 'object');
    case 'rematch':
    case 'leave':
      return true;
    default:
      return false;
  }
}

/** Creates the Socket.IO server and routes each client to its room. */
export function createSocketServer(httpServer: HttpServer, options: SocketServerOptions = {}): Server {
  const io = new Server(httpServer, { cors: { origin: '*' }, ...options });
  const rooms = new Map<string, GameRoom>();
  const roomBySocket = new Map<string, string>();

  const leaveCurrentRoom = (socket: Socket) => {
    const roomId = roomBySocket.get(socket.id);
    if (!roomId) return;
    roomBySocket.delete(socket.id);
    socket.leave(roomId);
    const room = rooms.get(roomId);
    room?.handleClientEvent(socket, { type: 'leave' });
    if (room && room.clientCount === 0) {
      room.destroy();
      rooms.delete(roomId);
    }
  };

  io.on('connection', (socket: Socket) => {
    socket.on(EVENT.client, (rawEvent: unknown) => {
      if (!isClientEvent(rawEvent)) {
        socket.emit(EVENT.server, { type: 'error', message: 'Invalid game request.' });
        return;
      }

      if (rawEvent.type === 'join') {
        if (roomBySocket.get(socket.id) === rawEvent.roomId) {
          rooms.get(rawEvent.roomId)?.handleClientEvent(socket, rawEvent);
          return;
        }
        leaveCurrentRoom(socket);
        let room = rooms.get(rawEvent.roomId);
        if (!room) {
          room = new GameRoom(rawEvent.roomId);
          rooms.set(rawEvent.roomId, room);
        }
        if (room.join(socket, rawEvent.name, rawEvent.mode ?? 'classic')) {
          roomBySocket.set(socket.id, rawEvent.roomId);
          void socket.join(rawEvent.roomId);
        } else if (room.clientCount === 0) {
          room.destroy();
          rooms.delete(rawEvent.roomId);
        }
        return;
      }

      const roomId = roomBySocket.get(socket.id);
      if (!roomId) return;
      rooms.get(roomId)?.handleClientEvent(socket, rawEvent);
      if (rawEvent.type === 'leave') leaveCurrentRoom(socket);
    });

    socket.on('disconnect', () => leaveCurrentRoom(socket));
  });

  return io;
}
