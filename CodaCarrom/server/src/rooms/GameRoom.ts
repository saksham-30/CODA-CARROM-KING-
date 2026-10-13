import type { Socket } from 'socket.io';
import { GameEngine } from '../game/GameEngine.js';
import type { ClientEvent, ServerEvent } from 'codacarrom-shared';
import { EVENT } from 'codacarrom-shared';

/**
 * A single carrom game room. Holds the authoritative engine and
 * broadcasts state updates to all connected clients.
 */
export class GameRoom {
  readonly id: string;
  private engine = new GameEngine();
  private clients = new Map<string, Socket>();

  constructor(id: string) {
    this.id = id;
  }

  join(socket: Socket, name: string): void {
    const player = this.engine.addPlayer(socket.id, name || `Player ${this.clients.size + 1}`);
    if (!player) {
      this.send(socket, { type: 'error', message: 'Game is full (2 players max).' });
      return;
    }
    this.clients.set(socket.id, socket);
    this.send(socket, { type: 'joined', playerId: player.id });
    this.broadcastState();
  }

  leave(socket: Socket): void {
    this.clients.delete(socket.id);
    this.engine.removePlayer(socket.id);
    this.broadcastState();
  }

  handleClientEvent(socket: Socket, event: ClientEvent): void {
    switch (event.type) {
      case 'join':
        this.join(socket, event.name);
        break;
      case 'strike':
        this.engine.applyStrike(socket.id, event.input);
        this.broadcastState();
        break;
      case 'leave':
        this.leave(socket);
        break;
    }
  }

  private broadcastState(): void {
    for (const [id, socket] of this.clients) {
      const message: ServerEvent = {
        type: 'state',
        state: this.engine.getState(id),
      };
      this.send(socket, message);
    }
  }

  private send(socket: Socket, event: ServerEvent): void {
    socket.emit(EVENT.server, event);
  }
}
