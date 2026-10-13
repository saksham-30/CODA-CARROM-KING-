import type { Server as HttpServer } from 'http';
import { Server, type Socket } from 'socket.io';
import { GameRoom } from '../rooms/GameRoom.js';
import type { ClientEvent } from 'codacarrom-shared';
import { EVENT } from 'codacarrom-shared';

/**
 * Creates the Socket.IO server and wires client events to game rooms.
 */
export function createSocketServer(httpServer: HttpServer): Server {
  const io = new Server(httpServer, {
    cors: { origin: '*' },
  });

  // A single lobby room for now.
  const lobby = new GameRoom('lobby');

  io.on('connection', (socket: Socket) => {
    socket.on(EVENT.client, (event: ClientEvent) => {
      lobby.handleClientEvent(socket, event);
    });

    socket.on('disconnect', () => {
      lobby.handleClientEvent(socket, { type: 'leave' });
    });
  });

  return io;
}
