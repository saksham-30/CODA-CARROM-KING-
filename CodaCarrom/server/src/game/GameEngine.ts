import Matter from 'matter-js';
import type {
  GameState,
  GameMode,
  Piece,
  PieceColor,
  Player,
  PlayerId,
  PlayerTeam,
  StrikeInput,
  Vec2,
} from 'codacarrom-shared';
import {
  BASELINE_BOTTOM,
  BASELINE_MAX_X,
  BASELINE_MIN_X,
  BASELINE_TOP,
  BOARD,
  applySpinFriction,
  applySurfaceFriction,
  getCushionSegments,
  getPocketJawSegments,
  GAME,
  PHYSICS,
  PIECE,
  STRIKER,
} from 'codacarrom-shared';

const { Engine, World, Bodies, Body, Sleeping, Events } = Matter;

interface ServerCoin {
  id: string;
  color: PieceColor;
  body: Matter.Body;
  pocketed: boolean;
}

interface ServerStriker {
  body: Matter.Body;
  active: boolean;
}

/**
 * Authoritative game engine running on the server.
 * Uses Matter.js (matching the client) for deterministic physics.
 * Owns the true GameState, applies strikes, runs the simulation,
 * and resolves carrom scoring rules.
 */
export class GameEngine {
  private engine: Matter.Engine;
  private world: Matter.World;
  private coins: ServerCoin[] = [];
  private striker!: ServerStriker;
  private pockets: Matter.Body[] = [];
  private walls: Matter.Body[] = [];

  private players: Player[] = [];
  private mode: GameMode = 'classic';
  private currentPlayerId: PlayerId | null = null;
  private turnNumber = 1;
  private phase: GameState['phase'] = 'waiting';
  private winnerId: PlayerId | null = null;
  private queenPocketed = false;
  private queenNeedsCover = false;
  private queenPocketedBy: PlayerTeam | null = null;

  /** Per-turn bookkeeping for rule resolution. */
  private foulThisTurn = false;
  private pocketedOwnThisTurn = false;
  private simulationSteps = 0;
  private simulationTick = 0;
  private impactEvents: GameState['impactEvents'] = [];

  constructor() {
    this.engine = Engine.create({
      gravity: { x: 0, y: 0, scale: 0 },
      enableSleeping: true,
      positionIterations: PHYSICS.positionIterations,
      velocityIterations: PHYSICS.velocityIterations,
    });
    this.world = this.engine.world;
    this.buildStaticGeometry();
    this.createCoins();
    this.createStriker();
    Events.on(this.engine, 'collisionStart', ({ pairs }) => {
      for (const pair of pairs) {
        if (pair.bodyA.isSensor || pair.bodyB.isSensor) continue;
        const relativeSpeed = Math.hypot(
          pair.bodyA.velocity.x - pair.bodyB.velocity.x,
          pair.bodyA.velocity.y - pair.bodyB.velocity.y,
        );
        if (relativeSpeed < 1.5) continue;
        const point = pair.collision.supports[0] ?? {
          x: (pair.bodyA.position.x + pair.bodyB.position.x) / 2,
          y: (pair.bodyA.position.y + pair.bodyB.position.y) / 2,
        };
        this.impactEvents?.push({
          position: { x: point.x, y: point.y },
          strength: Math.min(1, relativeSpeed / 14),
        });
      }
    });
  }

  setMode(mode: GameMode): void {
    if (this.players.length > 0 || this.mode === mode) return;
    this.mode = mode;
    this.resetBoard();
  }

  /** Add a player to the game. Returns the assigned player object. */
  addPlayer(id: PlayerId, name: string): Player | null {
    const existing = this.players.find((player) => player.id === id);
    if (existing) return existing;
    if (this.players.length >= 2) return null;
    const team: PlayerTeam = this.players.length === 0 ? 'white' : 'black';
    const player: Player = {
      id,
      name,
      team,
      score: 0,
      pocketed: 0,
      isTurn: this.players.length === 0,
    };
    this.players.push(player);
    if (this.players.length === 1) {
      this.currentPlayerId = id;
      this.phase = 'waiting';
    } else if (this.players.length === 2) {
      // A new match begins: re-derive every piece of match state so a
      // rejoin after a disconnect can never inherit stale teams, scores,
      // or striker placement from the previous match.
      this.startFreshMatch();
    }
    return player;
  }

  removePlayer(id: PlayerId): void {
    this.players = this.players.filter((p) => p.id !== id);
    if (this.players.length === 0) {
      this.reset();
    } else if (this.players.length === 1) {
      // The match collapsed: give the remaining player a clean waiting
      // state (fresh board, white/bottom role) so the next join starts a
      // coherent match instead of inheriting the abandoned one.
      this.startFreshMatch();
    }
  }

  /**
   * (Re)initialise all match state for the current player list: teams
   * follow join order (first player = white = bottom baseline), scores
   * reset, coins re-rack, striker returns to the white baseline.
   */
  private startFreshMatch(): void {
    this.players.forEach((p, i) => {
      p.team = i === 0 ? 'white' : 'black';
      p.score = 0;
      p.pocketed = 0;
      p.isTurn = i === 0;
    });
    this.currentPlayerId = this.players[0].id;
    this.turnNumber = 1;
    this.winnerId = null;
    this.queenPocketed = false;
    this.queenNeedsCover = false;
    this.queenPocketedBy = null;
    this.foulThisTurn = false;
    this.pocketedOwnThisTurn = false;
    this.resetBoard();
    this.placeStriker(BOARD.size / 2, BASELINE_BOTTOM);
    this.phase = this.players.length === 2 ? 'aiming' : 'waiting';
  }

  /** Apply a validated strike request without blocking the server event loop. */
  applyStrike(playerId: PlayerId, input: StrikeInput): boolean {
    if (this.phase !== 'aiming' || playerId !== this.currentPlayerId) return false;
    if (
      !input ||
      !input.direction ||
      !Number.isFinite(input.direction.x) ||
      !Number.isFinite(input.direction.y) ||
      !Number.isFinite(input.power) ||
      input.power < 0 ||
      input.power > 1 ||
      !Number.isFinite(input.strikerX)
    ) return false;
    const directionMagnitude = Math.hypot(input.direction.x, input.direction.y);
    if (!Number.isFinite(directionMagnitude) || directionMagnitude < 1e-6) return false;

    const player = this.players.find((p) => p.id === playerId);
    if (!player) return false;

    this.foulThisTurn = false;
    this.pocketedOwnThisTurn = false;

    // Place the striker on the active player's baseline.
    const baselineY = player.team === 'white' ? BASELINE_BOTTOM : BASELINE_TOP;
    const clampedX = Math.max(BASELINE_MIN_X, Math.min(BASELINE_MAX_X, input.strikerX));
    this.placeStriker(this.findFreeStrikerX(clampedX, baselineY), baselineY);

    // Apply shot velocity.
    const nx = input.direction.x / directionMagnitude;
    const ny = input.direction.y / directionMagnitude;
    const speed = STRIKER.maxSpeed * input.power;
    Sleeping.set(this.striker.body, false);
    Body.setVelocity(this.striker.body, { x: nx * speed, y: ny * speed });
    Body.setAngularVelocity(this.striker.body, 0);

    this.phase = 'simulating';
    this.simulationSteps = 0;
    return true;
  }

  /** Advance an online shot by one real-time physics step. */
  advanceSimulation(): boolean {
    if (this.phase !== 'simulating') return false;

    Engine.update(this.engine, PHYSICS.fixedDt);
    this.applyBoardFriction();
    this.simulationTick += 1;
    this.detectPockets();
    this.simulationSteps += 1;

    if (this.isSettled()) {
      this.settleRestingBodies();
      this.resolveTurn();
    } else if (this.simulationSteps >= PHYSICS.maxSettleSteps) {
      // A pathological shot must not leave the room stuck simulating.
      this.stopAllMotion();
      this.resolveTurn();
    }
    return true;
  }

  clearImpactEvents(): void {
    this.impactEvents = [];
  }

  startRematch(): boolean {
    if (this.phase !== 'finished' || this.players.length !== 2) return false;
    this.startFreshMatch();
    return true;
  }

  /** Check for coins / striker overlapping a pocket and remove them. */
  private detectPockets(): void {
    const captureR = BOARD.pocketRadius - PHYSICS.pocketCaptureInset;
    for (const coin of this.coins) {
      if (coin.pocketed) continue;
      const { x, y } = coin.body.position;
      for (const p of BOARD.pockets) {
        if (Math.hypot(x - p.x, y - p.y) < captureR) {
          this.pocketCoin(coin);
          break;
        }
      }
    }

    if (this.striker.active) {
      const { x, y } = this.striker.body.position;
      for (const p of BOARD.pockets) {
        if (Math.hypot(x - p.x, y - p.y) < captureR) {
          this.pocketStriker();
          break;
        }
      }
    }
  }

  private pocketCoin(coin: ServerCoin): void {
    coin.pocketed = true;
    World.remove(this.world, coin.body);
    this.applyCoinRule(coin.color);
  }

  private pocketStriker(): void {
    this.striker.active = false;
    Body.setVelocity(this.striker.body, { x: 0, y: 0 });
    World.remove(this.world, this.striker.body);
    this.foulThisTurn = true;
  }

  /** Resolve scoring / fouls for a pocketed coin. */
  private applyCoinRule(color: PieceColor): void {
    const player = this.currentPlayer();
    if (!player) return;

    if (this.mode === 'freestyle') {
      player.score += color === 'red' ? GAME.queenScore : GAME.pieceScore;
      player.pocketed += 1;
      if (color === 'red') this.queenPocketed = true;
      this.pocketedOwnThisTurn = true;
      return;
    }
    const own = player.team;
    const opponent: PlayerTeam = own === 'white' ? 'black' : 'white';

    if (color === 'red') {
      this.queenPocketed = true;
      this.queenNeedsCover = true;
      this.queenPocketedBy = own;
    } else if (color === own) {
      player.score += GAME.pieceScore;
      player.pocketed += 1;
      this.pocketedOwnThisTurn = true;
      // Cover the queen if it was pocketed this turn and needs covering.
      if (this.queenNeedsCover && this.queenPocketedBy === own) {
        player.score += GAME.queenScore;
        this.queenNeedsCover = false;
      }
    } else if (color === opponent) {
      this.foulThisTurn = true;
    }
  }

  /** Decide the next player after all pieces settle. */
  private resolveTurn(): void {
    const player = this.currentPlayer();
    if (!player) return;

    // If the queen needs covering but the player didn't pocket their own coin,
    // the queen is returned to the centre (standard carrom rule).
    if (this.queenNeedsCover) {
      this.queenPocketed = false;
      this.queenNeedsCover = false;
      this.queenPocketedBy = null;
      // Restore the queen coin to the centre.
      const queen = this.coins.find((c) => c.color === 'red');
      if (queen) {
        queen.pocketed = false;
        World.add(this.world, queen.body);
        Body.setPosition(queen.body, { x: BOARD.size / 2, y: BOARD.size / 2 });
        Body.setVelocity(queen.body, { x: 0, y: 0 });
      }
    }

    // Determine turn continuation.
    if (this.foulThisTurn) {
      this.switchTurn();
    } else if (this.pocketedOwnThisTurn || this.queenNeedsCover) {
      // Pocketed own coin (or queen needs cover): same player continues.
    } else {
      this.switchTurn();
    }

    this.turnNumber += 1;

    if (this.isGameOver()) {
      this.phase = 'finished';
      this.winnerId = this.determineWinner();
    } else if (this.players.length >= 2) {
      // The online server owns striker placement, so reset it after the turn
      // decision (which may keep the same player or switch to their opponent).
      // This also restores a striker that was pocketed as a foul.
      const nextPlayer = this.currentPlayer();
      if (nextPlayer) {
        const baselineY = nextPlayer.team === 'white' ? BASELINE_BOTTOM : BASELINE_TOP;
        const strikerX = this.findFreeStrikerX(BOARD.size / 2, baselineY);
        this.placeStriker(strikerX, baselineY);
      }
      this.phase = 'aiming';
    } else {
      this.phase = 'waiting';
    }
  }

  private switchTurn(): void {
    const currentIndex = this.players.findIndex((p) => p.id === this.currentPlayerId);
    if (currentIndex === -1) return;
    const nextIndex = (currentIndex + 1) % this.players.length;
    this.players.forEach((p) => (p.isTurn = false));
    this.players[nextIndex].isTurn = true;
    this.currentPlayerId = this.players[nextIndex].id;
  }

  private currentPlayer(): Player | undefined {
    return this.players.find((p) => p.id === this.currentPlayerId);
  }

  private isGameOver(): boolean {
    return this.mode === 'freestyle'
      ? this.coins.every((coin) => coin.pocketed)
      : this.coins.filter((coin) => coin.color !== 'red').every((coin) => coin.pocketed);
  }

  private determineWinner(): PlayerId | null {
    if (this.players.length === 0) return null;
    const sorted = [...this.players].sort((a, b) => b.score - a.score);
    return sorted[0].score === sorted[1]?.score ? null : sorted[0].id;
  }

  private isSettled(): boolean {
    for (const coin of this.coins) {
      if (coin.pocketed) continue;
      if (coin.body.isSleeping) continue;
      if (
        this.bodySpeed(coin.body) > PHYSICS.restSpeed ||
        Math.abs(coin.body.angularVelocity) > PHYSICS.restAngularSpeed
      ) return false;
    }
    const s = this.striker;
    if (
      s.active && !s.body.isSleeping &&
      (this.bodySpeed(s.body) > PHYSICS.restSpeed || Math.abs(s.body.angularVelocity) > PHYSICS.restAngularSpeed)
    ) {
      return false;
    }
    return true;
  }

  /** Clear sub-threshold drift so it cannot leak into the next turn. */
  private settleRestingBodies(): void {
    for (const coin of this.coins) {
      if (
        coin.pocketed || this.bodySpeed(coin.body) > PHYSICS.restSpeed ||
        Math.abs(coin.body.angularVelocity) > PHYSICS.restAngularSpeed
      ) continue;
      Body.setVelocity(coin.body, { x: 0, y: 0 });
      Body.setAngularVelocity(coin.body, 0);
      Sleeping.set(coin.body, true);
    }
    if (
      this.striker.active && this.bodySpeed(this.striker.body) <= PHYSICS.restSpeed &&
      Math.abs(this.striker.body.angularVelocity) <= PHYSICS.restAngularSpeed
    ) {
      Body.setVelocity(this.striker.body, { x: 0, y: 0 });
      Body.setAngularVelocity(this.striker.body, 0);
      Sleeping.set(this.striker.body, true);
    }
  }

  private stopAllMotion(): void {
    for (const coin of this.coins) {
      if (coin.pocketed) continue;
      Body.setVelocity(coin.body, { x: 0, y: 0 });
      Body.setAngularVelocity(coin.body, 0);
      Sleeping.set(coin.body, true);
    }
    if (this.striker.active) {
      Body.setVelocity(this.striker.body, { x: 0, y: 0 });
      Body.setAngularVelocity(this.striker.body, 0);
      Sleeping.set(this.striker.body, true);
    }
  }

  private bodySpeed(body: Matter.Body): number {
    return Math.hypot(body.velocity.x, body.velocity.y);
  }

  /** Same deterministic surface drag and spin decay as the local engine. */
  private applyBoardFriction(): void {
    for (const coin of this.coins) {
      if (coin.pocketed || coin.body.isSleeping) continue;
      Body.setVelocity(
        coin.body,
        applySurfaceFriction(coin.body.velocity, PHYSICS.coinSurfaceDeceleration, PHYSICS.fixedDt),
      );
      Body.setAngularVelocity(
        coin.body,
        applySpinFriction(coin.body.angularVelocity, PHYSICS.spinDeceleration, PHYSICS.fixedDt),
      );
    }

    if (this.striker.active && !this.striker.body.isSleeping) {
      Body.setVelocity(
        this.striker.body,
        applySurfaceFriction(this.striker.body.velocity, PHYSICS.strikerSurfaceDeceleration, PHYSICS.fixedDt),
      );
      Body.setAngularVelocity(
        this.striker.body,
        applySpinFriction(this.striker.body.angularVelocity, PHYSICS.spinDeceleration, PHYSICS.fixedDt),
      );
    }
  }

  /**
   * Slide the requested baseline X to the nearest position where the
   * striker does not overlap any active coin. Deterministic: offsets are
   * scanned outward in fixed steps so identical inputs yield identical
   * placements. Returns the original (clamped) X when already free.
   */
  private findFreeStrikerX(requestedX: number, baselineY: number): number {
    const x = Math.max(BASELINE_MIN_X, Math.min(BASELINE_MAX_X, requestedX));
    const minDist = STRIKER.radius + PIECE.radius;
    const overlaps = (px: number) =>
      this.coins.some(
        (c) =>
          !c.pocketed &&
          Math.hypot(c.body.position.x - px, c.body.position.y - baselineY) < minDist + 1,
      );
    if (!overlaps(x)) return x;
    const step = 4;
    for (let off = step; off <= BOARD.size; off += step) {
      const left = x - off;
      const right = x + off;
      if (left >= BASELINE_MIN_X && !overlaps(left)) return left;
      if (right <= BASELINE_MAX_X && !overlaps(right)) return right;
    }
    return x;
  }

  private placeStriker(x: number, y: number): void {
    if (!this.striker.active) {
      World.add(this.world, this.striker.body);
      this.striker.active = true;
    }
    Sleeping.set(this.striker.body, false);
    Body.setPosition(this.striker.body, { x, y });
    Body.setVelocity(this.striker.body, { x: 0, y: 0 });
    Body.setAngularVelocity(this.striker.body, 0);
  }

  /** Build a full snapshot to broadcast to clients. */
  getState(localPlayerId: PlayerId | null = null): GameState {
    const pieces: Piece[] = this.coins.map((c) => ({
      id: c.id,
      color: c.color,
      position: { x: c.body.position.x, y: c.body.position.y },
      velocity: { x: c.body.velocity.x, y: c.body.velocity.y },
      pocketed: c.pocketed,
      angle: c.body.angle,
    }));

    return {
      simulationTick: this.simulationTick,
      mode: this.mode,
      phase: this.phase,
      players: this.players.map((p) => ({ ...p })),
      pieces,
      striker: {
        position: { x: this.striker.body.position.x, y: this.striker.body.position.y },
        velocity: { x: this.striker.body.velocity.x, y: this.striker.body.velocity.y },
        active: this.striker.active,
        angle: this.striker.body.angle,
      },
      currentPlayerId: this.currentPlayerId,
      winnerId: this.winnerId,
      turnNumber: this.turnNumber,
      queenPocketed: this.queenPocketed,
      queenNeedsCover: this.queenNeedsCover,
      queenPocketedBy: this.queenPocketedBy,
      localPlayerId,
      impactEvents: this.impactEvents,
    };
  }

  reset(): void {
    this.resetBoard();

    this.players = [];
    this.currentPlayerId = null;
    this.turnNumber = 1;
    this.phase = 'waiting';
    this.winnerId = null;
    this.queenPocketed = false;
    this.queenNeedsCover = false;
    this.queenPocketedBy = null;
    this.foulThisTurn = false;
    this.pocketedOwnThisTurn = false;
  }

  /** Remove and re-create all coin and striker bodies at their spawn layout. */
  private resetBoard(): void {
    for (const coin of this.coins) World.remove(this.world, coin.body);
    this.coins = [];
    World.remove(this.world, this.striker.body);
    this.createCoins();
    this.createStriker();
  }

  private buildStaticGeometry(): void {
    const common = {
      isStatic: true,
      restitution: PHYSICS.cushionRestitution,
      friction: PHYSICS.cushionFriction,
      frictionAir: PHYSICS.frictionAir,
    };

    this.walls = getCushionSegments().map((segment) =>
      Bodies.rectangle(segment.x, segment.y, segment.length, segment.thickness, {
        ...common,
        angle: segment.angle,
        label: 'cushion',
      }),
    );
    const roundedJawEnds = getPocketJawSegments().flatMap((jaw) =>
      [jaw.start, jaw.end].map((point) =>
        Bodies.circle(point.x, point.y, jaw.thickness / 2, {
          ...common,
          label: 'cushion',
        }),
      ),
    );
    World.add(this.world, [...this.walls, ...roundedJawEnds]);

    this.pockets = BOARD.pockets.map(
      (p) =>
        Bodies.circle(p.x, p.y, BOARD.pocketRadius, {
          isStatic: true,
          isSensor: true,
          label: 'pocket',
        }),
    );
    World.add(this.world, this.pockets);
  }

  private createCoins(): void {
    const cx = BOARD.size / 2;
    const cy = BOARD.size / 2;
    const r = PIECE.radius;
    // Spacing slightly above 2r so neighbours never overlap (no solver
    // jitter on spawn) while keeping a tight, realistic pack.
    const gap = r * 2.1;
    let id = 0;

    // Queen in the centre.
    if (this.mode !== 'disc-pool') {
      this.coins.push(this.makeCoin('red', cx, cy, id++));
    }

    // Inner ring of 6.
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2;
      const color: PieceColor = i % 2 === 0 ? 'white' : 'black';
      this.coins.push(this.makeCoin(color, cx + Math.cos(angle) * gap, cy + Math.sin(angle) * gap, id++));
    }

    // Outer ring of 12.
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2 + Math.PI / 12;
      const color: PieceColor = i % 2 === 0 ? 'white' : 'black';
      this.coins.push(this.makeCoin(color, cx + Math.cos(angle) * gap * 2, cy + Math.sin(angle) * gap * 2, id++));
    }
  }

  private makeCoin(color: PieceColor, x: number, y: number, id: number): ServerCoin {
    const body = Bodies.circle(x, y, PIECE.radius, {
      restitution: PHYSICS.coinRestitution,
      friction: PHYSICS.coinFriction,
      frictionAir: PHYSICS.coinFrictionAir,
      density: PIECE.density,
      sleepThreshold: PHYSICS.sleepThreshold,
      label: 'coin',
    });
    World.add(this.world, body);
    return { id: `coin-${id}`, color, body, pocketed: false };
  }

  private createStriker(): void {
    const body = Bodies.circle(BOARD.size / 2, BASELINE_BOTTOM, STRIKER.radius, {
      restitution: PHYSICS.strikerRestitution,
      friction: PHYSICS.coinFriction,
      frictionAir: PHYSICS.strikerFrictionAir,
      density: STRIKER.density,
      sleepThreshold: PHYSICS.sleepThreshold,
      label: 'striker',
    });
    this.striker = { body, active: true };
    World.add(this.world, body);
  }
}
