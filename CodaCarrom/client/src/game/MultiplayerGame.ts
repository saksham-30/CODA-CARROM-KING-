import { io, type Socket } from 'socket.io-client';
import { BoardRenderer } from './rendering/BoardRenderer';
import { StrikeController } from './controls/StrikeController';
import { gameSoundEffects } from './SoundEffects';
import type { AimInfo } from './types';
import type { GameMode, GameState, StrikeInput, Vec2 } from 'codacarrom-shared';
import { EVENT, PHYSICS, type ClientEvent, type ServerEvent } from 'codacarrom-shared';
import { BASELINE_BOTTOM, BASELINE_MAX_X, BASELINE_MIN_X, BASELINE_TOP } from './config';

export type StateListener = (state: GameState) => void;
type TimedSnapshot = { state: GameState; receivedAt: number };
const INTERPOLATION_BUFFER_TICKS = 6;
const UI_UPDATE_INTERVAL_MS = 100;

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
  private joinedSocketId: string | null = null;
  private aim: AimInfo | null = null;
  private rafId = 0;
  private detachControls: (() => void) | null = null;
  private listeners = new Set<StateListener>();
  private snapshots: TimedSnapshot[] = [];
  private lastUiEmitAt = 0;

  constructor(
    canvas: HTMLCanvasElement,
    serverUrl: string,
    playerName: string,
    mode: GameMode = 'classic',
    onShotPowerChange?: (power: number) => void,
    onConnectionChange?: (connected: boolean) => void,
    onRematchStatus?: (votedBy: string[]) => void,
    roomId = 'LOBBY1',
    onError?: (message: string | null) => void,
  ) {
    this.renderer = new BoardRenderer(canvas);
    const sameOrigin = new URL(serverUrl, window.location.href).origin === window.location.origin;
    const vercelSocketFunction = import.meta.env.PROD && sameOrigin;
    this.socket = io(serverUrl, {
      path: vercelSocketFunction ? '/api/socket-io' : '/socket.io',
      addTrailingSlash: !vercelSocketFunction,
      transports: vercelSocketFunction ? ['websocket'] : ['websocket', 'polling'],
    });

    this.controls = new StrikeController(
      canvas,
      {
        onAim: (aim) => {
          if (!this.canAct()) return;
          this.aim = aim;
          onShotPowerChange?.(aim.power);
        },
        onShoot: (direction, power) => this.shoot(direction, power),
        onReposition: (x) => this.repositionStriker(x),
        onAimEnd: () => {
          this.aim = null;
          onShotPowerChange?.(0);
        },
      },
      (cx, cy) => this.renderer.toBoardCoords(cx, cy),
    );

    this.socket.on(EVENT.server, (event: ServerEvent) => {
      if (event.type === 'joined') {
        this.localPlayerId = event.playerId;
      } else if (event.type === 'state') {
        const previous = this.state;
        const now = performance.now();
        if (previous) {
          const oldPieces = new Map(previous.pieces.map((piece) => [piece.id, piece]));
          for (const piece of event.state.pieces) {
            if (piece.pocketed && !oldPieces.get(piece.id)?.pocketed) gameSoundEffects.pocket();
          }
          if (previous.turnNumber !== event.state.turnNumber && event.state.phase === 'aiming') {
            gameSoundEffects.turn();
          }
        }
        this.state = event.state;
        this.snapshots.push({ state: event.state, receivedAt: now });
        if (this.snapshots.length > 12) this.snapshots.shift();
        const impacts = event.state.impactEvents ?? [];
        this.renderer.addImpacts(impacts);
        for (const impact of impacts) gameSoundEffects.impact(impact.strength);
        if (
          !previous ||
          previous.phase !== event.state.phase ||
          previous.turnNumber !== event.state.turnNumber ||
          now - this.lastUiEmitAt >= UI_UPDATE_INTERVAL_MS
        ) {
          this.lastUiEmitAt = now;
          this.emit();
        }
      } else if (event.type === 'rematch-status') {
        onRematchStatus?.(event.votedBy);
      } else if (event.type === 'error') {
        onError?.(event.message);
      }
    });

    const joinConnection = () => {
      onConnectionChange?.(true);
      if (!this.socket.id || this.joinedSocketId === this.socket.id) return;
      this.joinedSocketId = this.socket.id;
      this.localPlayerId = null;
      this.snapshots = [];
      onError?.(null);
      this.send({ type: 'join', name: playerName, mode, roomId });
    };
    this.socket.on('connect', joinConnection);
    this.socket.on('disconnect', () => {
      this.localPlayerId = null;
      onConnectionChange?.(false);
    });
    this.socket.on('connect_error', (error: Error) => {
      onConnectionChange?.(false);
      onError?.(`Could not connect to the multiplayer server. ${error.message}`);
    });
    if (this.socket.connected) joinConnection();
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

  requestRematch(): void {
    this.send({ type: 'rematch' });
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
    gameSoundEffects.strike(power);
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
      const renderState = this.state.phase === 'simulating'
        ? this.getInterpolatedState()
        : this.state;
      // Keep the aim guide anchored to the current striker position.
      this.controls.setStrikerPos({
        x: renderState.striker.position.x,
        y: renderState.striker.position.y,
      });
      const activePlayer = renderState.players.find((player) => player.id === renderState.currentPlayerId);
      this.renderer.renderPieces(
        renderState.pieces,
        renderState.striker,
        this.aim,
        activePlayer?.team === 'black' ? BASELINE_TOP : BASELINE_BOTTOM,
      );
    }
    this.rafId = requestAnimationFrame(this.loop);
  };

  private getInterpolatedState(): GameState {
    if (this.snapshots.length < 2) return this.state!;
    const latest = this.snapshots[this.snapshots.length - 1];
    const elapsedTicks = (performance.now() - latest.receivedAt) / PHYSICS.fixedDt;
    const targetTick = latest.state.simulationTick + elapsedTicks - INTERPOLATION_BUFFER_TICKS;
    let rightIndex = this.snapshots.findIndex((snapshot) => snapshot.state.simulationTick >= targetTick);
    if (rightIndex < 0) return this.snapshots[this.snapshots.length - 1].state;
    if (rightIndex === 0) return this.snapshots[0].state;

    const a = this.snapshots[rightIndex - 1];
    const b = this.snapshots[rightIndex];
    this.snapshots.splice(0, rightIndex - 1);
    rightIndex = 1;

    const span = b.state.simulationTick - a.state.simulationTick;
    if (span <= 0) return b.state;
    const t = Math.max(0, Math.min(1, (targetTick - a.state.simulationTick) / span));
    const intervalSeconds = span * PHYSICS.fixedDt / 1000;
    if (a.state.phase !== b.state.phase || a.state.turnNumber !== b.state.turnNumber) {
      return t < 1 ? a.state : b.state;
    }

    const previousPieces = new Map(a.state.pieces.map((piece) => [piece.id, piece]));
    return {
      ...b.state,
      pieces: b.state.pieces.map((piece) => {
        const previous = previousPieces.get(piece.id);
        if (!previous || previous.pocketed || piece.pocketed) return t < 1 && previous ? previous : piece;
        return {
          ...piece,
          angle: this.interpolateAngle(previous.angle ?? 0, piece.angle ?? 0, t),
          position: this.interpolatePosition(
            previous.position,
            piece.position,
            previous.velocity,
            piece.velocity,
            t,
            intervalSeconds,
          ),
        };
      }),
      striker: a.state.striker.active === b.state.striker.active && a.state.striker.active
        ? {
            ...b.state.striker,
            angle: this.interpolateAngle(a.state.striker.angle ?? 0, b.state.striker.angle ?? 0, t),
            position: this.interpolatePosition(
              a.state.striker.position,
              b.state.striker.position,
              a.state.striker.velocity,
              b.state.striker.velocity,
              t,
              intervalSeconds,
            ),
          }
        : t < 1 ? a.state.striker : b.state.striker,
    };
  }

  private interpolateAngle(from: number, to: number, amount: number): number {
    const delta = ((to - from + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    return from + delta * amount;
  }

  /** Velocity-aware interpolation gives smooth updates without crossing an impact. */
  private interpolatePosition(
    from: Vec2,
    to: Vec2,
    fromVelocity: Vec2 | undefined,
    toVelocity: Vec2 | undefined,
    amount: number,
    durationSeconds: number,
  ): Vec2 {
    if (!fromVelocity || !toVelocity || durationSeconds <= 0) {
      return {
        x: from.x + (to.x - from.x) * amount,
        y: from.y + (to.y - from.y) * amount,
      };
    }

    return {
      x: this.interpolateAxis(from.x, to.x, fromVelocity.x, toVelocity.x, amount, durationSeconds),
      y: this.interpolateAxis(from.y, to.y, fromVelocity.y, toVelocity.y, amount, durationSeconds),
    };
  }

  private interpolateAxis(
    from: number,
    to: number,
    fromVelocity: number,
    toVelocity: number,
    amount: number,
    durationSeconds: number,
  ): number {
    const delta = to - from;
    if (Math.abs(delta) < 0.0001) return from;

    // Network snapshots carry Matter velocity (per 1/60s base step).
    // Clamp tangents to the segment direction so rebounds never overshoot.
    const secant = delta / durationSeconds;
    const direction = Math.sign(secant);
    const tangentLimit = Math.abs(secant) * 3;
    const tangent = (velocity: number) => {
      const realVelocity = velocity * 60;
      if (Math.sign(realVelocity) !== direction) return 0;
      return direction * Math.min(Math.abs(realVelocity), tangentLimit);
    };
    const m0 = tangent(fromVelocity) * durationSeconds;
    const m1 = tangent(toVelocity) * durationSeconds;
    const t2 = amount * amount;
    const t3 = t2 * amount;
    const value =
      (2 * t3 - 3 * t2 + 1) * from +
      (t3 - 2 * t2 + amount) * m0 +
      (-2 * t3 + 3 * t2) * to +
      (t3 - t2) * m1;
    return Math.max(Math.min(from, to), Math.min(Math.max(from, to), value));
  }

  private send(event: ClientEvent): void {
    this.socket.emit(EVENT.client, event);
  }

  private emit(): void {
    if (!this.state) return;
    for (const l of this.listeners) l(this.state);
  }
}
