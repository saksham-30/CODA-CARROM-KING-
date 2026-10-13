import Matter from 'matter-js';
import type {
  GameState,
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
  GAME,
  PHYSICS,
  PIECE,
  STRIKER,
} from 'codacarrom-shared';

const { Engine, World, Bodies, Body, Sleeping } = Matter;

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
  }

  /** Add a player to the game. Returns the assigned player object. */
  addPlayer(id: PlayerId, name: string): Player | null {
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
      this.phase = 'aiming';
    }
    return player;
  }

  removePlayer(id: PlayerId): void {
    this.players = this.players.filter((p) => p.id !== id);
    if (this.players.length === 0) {
      this.reset();
    } else if (this.currentPlayerId === id) {
      // Hand the turn to the remaining player.
      this.currentPlayerId = this.players[0].id;
      this.players[0].isTurn = true;
    }
  }

  /** Apply a strike from a player and run the simulation to completion. */
  applyStrike(playerId: PlayerId, input: StrikeInput): void {
    if (this.phase !== 'aiming') return;
    if (playerId !== this.currentPlayerId) return;

    const player = this.players.find((p) => p.id === playerId);
    if (!player) return;

    this.foulThisTurn = false;
    this.pocketedOwnThisTurn = false;

    // Place the striker on the active player's baseline.
    const baselineY = player.team === 'white' ? BASELINE_BOTTOM : BASELINE_TOP;
    const clampedX = Math.max(BASELINE_MIN_X, Math.min(BASELINE_MAX_X, input.strikerX));
    this.placeStriker(clampedX, baselineY);

    // Apply shot velocity.
    const mag = Math.hypot(input.direction.x, input.direction.y) || 1;
    const nx = input.direction.x / mag;
    const ny = input.direction.y / mag;
    const power = Math.min(1, Math.max(0, input.power));
    const speed = STRIKER.maxSpeed * power;
    Sleeping.set(this.striker.body, false);
    Body.setVelocity(this.striker.body, { x: nx * speed, y: ny * speed });
    Body.setAngularVelocity(this.striker.body, 0);

    this.phase = 'simulating';
    this.simulate();
    this.resolveTurn();
  }

  /** Step the physics engine until everything is at rest. */
  private simulate(): void {
    const maxSteps = 60 * 10; // safety cap: ~10 seconds
    let steps = 0;
    while (steps++ < maxSteps && !this.isSettled()) {
      Engine.update(this.engine, PHYSICS.fixedDt);
      this.detectPockets();
    }
  }

  /** Check for coins / striker overlapping a pocket and remove them. */
  private detectPockets(): void {
    for (const coin of this.coins) {
      if (coin.pocketed) continue;
      const { x, y } = coin.body.position;
      for (const p of BOARD.pockets) {
        if (Math.hypot(x - p.x, y - p.y) < BOARD.pocketRadius) {
          this.pocketCoin(coin);
          break;
        }
      }
    }

    if (this.striker.active) {
      const { x, y } = this.striker.body.position;
      for (const p of BOARD.pockets) {
        if (Math.hypot(x - p.x, y - p.y) < BOARD.pocketRadius) {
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
    if (this.queenNeedsCover && !this.pocketedOwnThisTurn) {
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

    // Restore the striker for the next turn.
    this.restoreStriker();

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
    return (
      this.coins.filter((c) => c.color !== 'red' && !c.pocketed).length === 0
    );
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
      if (this.bodySpeed(coin.body) > PHYSICS.restThreshold) return false;
    }
    const s = this.striker;
    if (s.active && !s.body.isSleeping && this.bodySpeed(s.body) > PHYSICS.restThreshold) {
      return false;
    }
    return true;
  }

  private bodySpeed(body: Matter.Body): number {
    return Math.hypot(body.velocity.x, body.velocity.y);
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

  private restoreStriker(): void {
    // Re-add to the world if it was removed.
    if (!this.striker.active) {
      this.striker.active = true;
    }
  }

  /** Build a full snapshot to broadcast to clients. */
  getState(localPlayerId: PlayerId | null = null): GameState {
    const pieces: Piece[] = this.coins.map((c) => ({
      id: c.id,
      color: c.color,
      position: { x: c.body.position.x, y: c.body.position.y },
      pocketed: c.pocketed,
    }));

    return {
      phase: this.phase,
      players: this.players.map((p) => ({ ...p })),
      pieces,
      striker: {
        position: { x: this.striker.body.position.x, y: this.striker.body.position.y },
        active: this.striker.active,
      },
      currentPlayerId: this.currentPlayerId,
      winnerId: this.winnerId,
      turnNumber: this.turnNumber,
      queenPocketed: this.queenPocketed,
      queenNeedsCover: this.queenNeedsCover,
      queenPocketedBy: this.queenPocketedBy,
      localPlayerId,
    };
  }

  reset(): void {
    for (const coin of this.coins) World.remove(this.world, coin.body);
    this.coins = [];
    World.remove(this.world, this.striker.body);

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

    this.createCoins();
    this.createStriker();
  }

  private buildStaticGeometry(): void {
    const t = 40;
    const common = {
      isStatic: true,
      restitution: PHYSICS.restitution,
      friction: PHYSICS.friction,
      frictionAir: PHYSICS.frictionAir,
    };

    const wallLength = BOARD.size - BOARD.pocketRadius * 2;

    this.walls = [
      Bodies.rectangle(BOARD.size / 2, -t / 2, wallLength, t, common),
      Bodies.rectangle(BOARD.size + t / 2, BOARD.size / 2, t, wallLength, common),
      Bodies.rectangle(BOARD.size / 2, BOARD.size + t / 2, wallLength, t, common),
      Bodies.rectangle(-t / 2, BOARD.size / 2, t, wallLength, common),
    ];
    World.add(this.world, this.walls);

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
    const gap = r * 2.05;
    let id = 0;

    // Queen in the centre.
    this.coins.push(this.makeCoin('red', cx, cy, id++));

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
      restitution: PHYSICS.restitution,
      friction: PHYSICS.friction,
      frictionAir: PHYSICS.frictionAir,
      density: PIECE.mass,
      sleepThreshold: PHYSICS.sleepThreshold,
      label: 'coin',
    });
    World.add(this.world, body);
    return { id: `coin-${id}`, color, body, pocketed: false };
  }

  private createStriker(): void {
    const body = Bodies.circle(BOARD.size / 2, BASELINE_BOTTOM, STRIKER.radius, {
      restitution: PHYSICS.restitution,
      friction: PHYSICS.friction,
      frictionAir: PHYSICS.frictionAir,
      density: STRIKER.mass,
      sleepThreshold: PHYSICS.sleepThreshold,
      label: 'striker',
    });
    this.striker = { body, active: true };
    World.add(this.world, body);
  }
}
