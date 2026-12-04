import type { Socket } from 'socket.io';
import { GameEngine } from '../game/GameEngine.js';
import type { ClientEvent, GameMode, ServerEvent } from 'codacarrom-shared';
import { EVENT, PHYSICS } from 'codacarrom-shared';

/**
 * A single carrom game room. Holds the authoritative engine and
 * broadcasts state updates to all connected clients.
 */
export class GameRoom {
  readonly id: string;
  private engine = new GameEngine();
  private clients = new Map<string, Socket>();
  private rematchVotes = new Set<string>();
  private simulationTimer: ReturnType<typeof setInterval>;
  private stepsSinceBroadcast = 0;

  constructor(id: string) {
    this.id = id;
    this.simulationTimer = setInterval(() => {
      let advancedSteps = 0;
      for (let step = 0; step < PHYSICS.substepsPerNetworkTick; step += 1) {
        if (!this.engine.advanceSimulation()) break;
        advancedSteps += 1;
      }
      if (advancedSteps === 0) return;
      this.stepsSinceBroadcast += advancedSteps;
      const phase = this.engine.getState().phase;
      if (this.stepsSinceBroadcast >= 2 || phase !== 'simulating') {
        this.stepsSinceBroadcast = 0;
        this.broadcastState();
      }
    }, PHYSICS.fixedDt * PHYSICS.substepsPerNetworkTick);
    this.simulationTimer.unref?.();
  }

  get clientCount(): number {
    return this.clients.size;
  }

  destroy(): void {
    clearInterval(this.simulationTimer);
    this.clients.clear();
  }

  join(socket: Socket, name: string, mode: GameMode): boolean {
    const existing = this.clients.get(socket.id);
    if (existing) {
      const player = this.engine.addPlayer(socket.id, name);
      if (!player) return false;
      this.send(socket, { type: 'joined', playerId: player.id });
      this.broadcastState();
      return true;
    }
    if (this.clients.size > 0 && this.engine.getState().mode !== mode) {
      this.send(socket, {
        type: 'error',
        message: `This room is set to ${this.engine.getState().mode}.`,
      });
      return false;
    }
    this.engine.setMode(mode);
    const safeName = typeof name === 'string'
      ? name.replace(/[\u0000-\u001f\u007f]/g, '').trim().replace(/\s+/g, ' ').slice(0, 20)
      : '';
    const player = this.engine.addPlayer(socket.id, safeName || `Player ${this.clients.size + 1}`);
    if (!player) {
      this.send(socket, { type: 'error', message: 'Game is full (2 players max).' });
      return false;
    }
    this.clients.set(socket.id, socket);
    this.send(socket, { type: 'joined', playerId: player.id });
    this.broadcastState();
    return true;
  }

  leave(socket: Socket): void {
    this.clients.delete(socket.id);
    this.rematchVotes.clear();
    this.broadcastRematchStatus();
    this.engine.removePlayer(socket.id);
    this.broadcastState();
  }

  handleClientEvent(socket: Socket, event: ClientEvent): void {
    if (!event || typeof event !== 'object' || typeof event.type !== 'string') return;
    switch (event.type) {
      case 'join':
        if (typeof event.name !== 'string' || typeof event.roomId !== 'string') return;
        this.join(socket, event.name, event.mode ?? 'classic');
        break;
      case 'strike':
        if (!this.clients.has(socket.id)) return;
        if (this.engine.applyStrike(socket.id, event.input)) this.broadcastState();
        break;
      case 'rematch':
        if (this.engine.getState().phase !== 'finished' || !this.clients.has(socket.id)) break;
        this.rematchVotes.add(socket.id);
        this.broadcastRematchStatus();
        if (this.clients.size === 2 && [...this.clients.keys()].every((id) => this.rematchVotes.has(id))) {
          this.rematchVotes.clear();
          this.engine.startRematch();
          this.broadcastRematchStatus();
          this.broadcastState();
        }
        break;
      case 'leave':
        this.leave(socket);
        break;
      default:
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
    this.engine.clearImpactEvents();
  }

  private broadcastRematchStatus(): void {
    const message: ServerEvent = {
      type: 'rematch-status',
      votedBy: [...this.rematchVotes],
    };
    for (const socket of this.clients.values()) this.send(socket, message);
  }

  private send(socket: Socket, event: ServerEvent): void {
    socket.emit(EVENT.server, event);
  }
}
