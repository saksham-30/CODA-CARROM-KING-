import { io, type Socket } from 'socket.io-client';
import { BoardRenderer } from './rendering/BoardRenderer';
import { StrikeController } from './controls/StrikeController';
import type { AimInfo } from './types';
import type { GameState, StrikeInput } from 'codacarrom-shared';
import { EVENT, type ClientEvent, type ServerEvent } from 'codacarrom-shared';
import { BASELINE_MAX_X, BASELINE_MIN_X } from './config';

export type StateListener = (state: GameState) => void;

/**
 * Multiplayer game client. Connects to the authoritative server,
 * renders the received state, and forwards strike input.
 * Physics runs entirely on the server; this client only draws
 * and captures input.
 */
export class MultiplayerGame {
  private renderer: BoardRenderer;
  private controls: StrikeController;
  private socket: Socket;

  private state: GameState | null = null;
  private localPlayerId: string | null = null;
  private aim: AimInfo | null = null;
  private rafId = 0;
  private detachControls: (() => void) | null = null;
  private listeners = new Set<StateListener>();

  constructor(
    canvas: HTMLCanvasElement,
    serverUrl: string,
    playerName: string,
  ) {
    this.renderer = new BoardRenderer(canvas);
    this.socket = io(serverUrl, { transports: ['websocket', 'polling'] });

    this.controls = new StrikeController(
      canvas,
      {
        onAim: (aim) => {
          if (!this.canAct()) return;
          this.aim = aim;
        },
        onShoot: (direction, power) => this.shoot(direction, power),
        onReposition: (x) => this.repositionStriker(x),
        onAimEnd: () => {
          this.aim = null;
        },
      },
      (cx, cy) => this.renderer.toBoardCoords(cx, cy),
    );

    this.socket.on(EVENT.server, (event: ServerEvent) => {
      if (event.type === 'joined') {
        this.localPlayerId = event.playerId;
      } else if (event.type === 'state') {
        this.state = event.state;
        this.emit();
      } else if (event.type === 'error') {
        console.error('[Multiplayer]', event.message);
      }
    });

    this.send({ type: 'join', name: playerName });
  }

  start(): void {
    this.detachControls = this.controls.attach();
    this.loop();
  }

  destroy(): void {
    cancelAnimationFrame(this.rafId);
    this.detachControls?.();
    this.detachControls = null;
    this.send({ type: 'leave' });
    this.socket.disconnect();
    this.listeners.clear();
  }

  resize(): void {
    this.renderer.resize();
  }

  onState(listener: StateListener): () => void {
    this.listeners.add(listener);
    if (this.state) listener(this.state);
    return () => this.listeners.delete(listener);
  }

  private shoot(direction: { x: number; y: number }, power: number): void {
    if (!this.canAct() || !this.state) return;
    const strikerX = this.state.striker.position.x;
    const input: StrikeInput = { direction, power, strikerX };
    this.send({ type: 'strike', input });
    this.aim = null;
  }

  private repositionStriker(x: number): void {
    if (!this.canAct() || !this.state) return;
    // The striker will be placed at this X when the strike is sent.
    // We update the local striker position for aiming immediately.
    const clamped = Math.max(BASELINE_MIN_X, Math.min(BASELINE_MAX_X, x));
    this.state = {
      ...this.state,
      striker: { ...this.state.striker, position: { ...this.state.striker.position, x: clamped } },
    };
  }

  private canAct(): boolean {
    if (!this.state || !this.localPlayerId) return false;
    return this.state.phase === 'aiming' && this.state.currentPlayerId === this.localPlayerId;
  }

  private loop = (): void => {
    if (this.state) {
      // Keep the aim guide anchored to the current striker position.
      this.controls.setStrikerPos({
        x: this.state.striker.position.x,
        y: this.state.striker.position.y,
      });
      this.renderer.renderPieces(this.state.pieces, this.state.striker, this.aim);
    }
    this.rafId = requestAnimationFrame(this.loop);
  };

  private send(event: ClientEvent): void {
    this.socket.emit(EVENT.client, event);
  }

  private emit(): void {
    if (!this.state) return;
    for (const l of this.listeners) l(this.state);
  }
}
