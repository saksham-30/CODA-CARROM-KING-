import Matter from 'matter-js';
import {
  applySpinFriction,
  applySurfaceFriction,
  getCushionSegments,
  getPocketJawSegments,
  type GameMode,
  type ImpactEvent,
} from 'codacarrom-shared';
import type { PracticeDrill } from '../drills';
import type { Coin, Striker } from '../types';
import {
  BASELINE_BOTTOM,
  BASELINE_MAX_X,
  BASELINE_MIN_X,
  BOARD_SIZE,
  COIN_DENSITY,
  COIN_FRICTION,
  COIN_FRICTION_AIR,
  COIN_RESTITUTION,
  COIN_RADIUS,
  COIN_SURFACE_DECELERATION,
  FRICTION_AIR,
  FIXED_TIME_STEP,
  POCKET_RADIUS,
  POCKETS,
  POSITION_ITERATIONS,
  REST_SPEED,
  REST_ANGULAR_SPEED,
  SLEEP_THRESHOLD,
  STRIKER_DENSITY,
  STRIKER_FRICTION_AIR,
  STRIKER_RADIUS,
  STRIKER_RESTITUTION,
  STRIKER_SURFACE_DECELERATION,
  SPIN_DECELERATION,
  VELOCITY_ITERATIONS,
  WALL_FRICTION,
  WALL_RESTITUTION,
} from '../config';

const { Engine, World, Bodies, Body, Sleeping, Events } = Matter;

/**
 * Wraps a Matter.js world that models a carrom board.
 * Coins, the striker, cushions, and pocket sensors live here.
 * The class is React-agnostic and only deals with physics state.
 */
export class CarromPhysics {
  readonly engine: Matter.Engine;
  readonly world: Matter.World;

  private coins: Coin[] = [];
  private striker!: Striker;

  /** Static cushion walls (top, right, bottom, left). */
  private walls: Matter.Body[] = [];
  /** Pocket sensor bodies — coins overlapping these are pocketed. */
  private pockets: Matter.Body[] = [];
  private impactEvents: ImpactEvent[] = [];
  private cushionHitCoins = new Set<Matter.Body>();

  constructor(
    private mode: GameMode = 'classic',
    private drill: PracticeDrill = 'free-play',
  ) {
    this.engine = Engine.create({
      gravity: { x: 0, y: 0, scale: 0 },
      // Sleeping lets resting bodies freeze, eliminating contact jitter.
      enableSleeping: true,
      positionIterations: POSITION_ITERATIONS,
      velocityIterations: VELOCITY_ITERATIONS,
    });
    this.world = this.engine.world;
    this.buildStaticGeometry();
    this.createCoins();
    this.createStriker();
    this.attachCollisionFeedback();
  }

  /** Advance the simulation by one fixed step. */
  step(deltaMs: number): void {
    this.impactEvents = [];
    Engine.update(this.engine, deltaMs);
    this.applyBoardFriction(deltaMs);
  }

  drainImpactEvents(): ImpactEvent[] {
    const impacts = this.impactEvents;
    this.impactEvents = [];
    return impacts;
  }

  beginShot(): void {
    this.cushionHitCoins.clear();
  }

  didCoinHitCushion(coin: Coin): boolean {
    return this.cushionHitCoins.has(coin.body);
  }

  getCoins(): Coin[] {
    return this.coins;
  }

  getStriker(): Striker {
    return this.striker;
  }

  getPockets(): Matter.Body[] {
    return this.pockets;
  }

  /**
   * Current active collision contacts (for the debug overlay).
   * Returns each contact point with its collision normal.
   */
  getContacts(): Array<{ x: number; y: number; nx: number; ny: number }> {
    type RawPair = {
      isActive: boolean;
      isSensor: boolean;
      collision: {
        normal: { x: number; y: number };
        supports: Array<{ x: number; y: number }>;
      };
      bodyA: Matter.Body;
      bodyB: Matter.Body;
    };
    const pairs = (this.engine as unknown as { pairs: { list: RawPair[] } }).pairs.list;
    const contacts: Array<{ x: number; y: number; nx: number; ny: number }> = [];
    for (const pair of pairs) {
      if (!pair.isActive || pair.isSensor) continue;
      const { normal, supports } = pair.collision;
      const support = supports[0] ?? {
        x: (pair.bodyA.position.x + pair.bodyB.position.x) / 2,
        y: (pair.bodyA.position.y + pair.bodyB.position.y) / 2,
      };
      contacts.push({ x: support.x, y: support.y, nx: normal.x, ny: normal.y });
    }
    return contacts;
  }

  /** Apply a shot impulse to the striker. */
  shoot(direction: { x: number; y: number }, power: number): void {
    Sleeping.set(this.striker.body, false);
    const mag = Math.hypot(direction.x, direction.y) || 1;
    const nx = direction.x / mag;
    const ny = direction.y / mag;
    // setVelocity directly assigns velocity (mass-independent), so the
    // same power always produces the same striker speed regardless of
    // how the solver scaled the body last frame.
    Body.setVelocity(this.striker.body, { x: nx * power, y: ny * power });
    Body.setAngularVelocity(this.striker.body, 0);
    this.striker.active = true;
  }

  /**
   * Place the striker on the given baseline Y at the given X. If the spot
   * overlaps an active coin, the X is slid deterministically to the nearest
   * free position (mirrors the server), so placement never produces a
   * violent solver separation.
   */
  placeStriker(x: number, y: number): void {
    const freeX = this.findFreeStrikerX(x, y);
    if (!this.striker.active) {
      World.add(this.world, this.striker.body);
      this.striker.active = true;
    }
    Sleeping.set(this.striker.body, false);
    Body.setPosition(this.striker.body, { x: freeX, y });
    Body.setVelocity(this.striker.body, { x: 0, y: 0 });
    Body.setAngularVelocity(this.striker.body, 0);
  }

  /**
   * Slide the requested X to the nearest position where the striker does
   * not overlap any active coin. Offsets are scanned outward in fixed
   * steps, so identical inputs always yield identical placements.
   */
  private findFreeStrikerX(requestedX: number, y: number): number {
    const minDist = STRIKER_RADIUS + COIN_RADIUS;
    const overlaps = (px: number) =>
      this.coins.some(
        (c) =>
          !c.pocketed &&
          Math.hypot(c.body.position.x - px, c.body.position.y - y) < minDist + 1,
      );
    if (!overlaps(requestedX)) return requestedX;
    const step = 4;
    for (let off = step; off <= BOARD_SIZE; off += step) {
      const left = requestedX - off;
      const right = requestedX + off;
      if (left >= BASELINE_MIN_X && !overlaps(left)) return left;
      if (right <= BASELINE_MAX_X && !overlaps(right)) return right;
    }
    return requestedX;
  }

  /** Returns true when every coin and the striker are essentially at rest. */
  isSettled(): boolean {
    for (const coin of this.coins) {
      if (coin.pocketed) continue;
      if (coin.body.isSleeping) continue;
      if (this.bodySpeed(coin.body) > REST_SPEED || Math.abs(coin.body.angularVelocity) > REST_ANGULAR_SPEED) return false;
    }
    const s = this.striker;
    if (
      s.active && !s.body.isSleeping &&
      (this.bodySpeed(s.body) > REST_SPEED || Math.abs(s.body.angularVelocity) > REST_ANGULAR_SPEED)
    ) {
      return false;
    }
    return true;
  }

  /** Remove tiny residual motion once a shot has physically settled. */
  settleRestingBodies(): void {
    for (const coin of this.coins) {
      if (
        coin.pocketed || this.bodySpeed(coin.body) > REST_SPEED ||
        Math.abs(coin.body.angularVelocity) > REST_ANGULAR_SPEED
      ) continue;
      Body.setVelocity(coin.body, { x: 0, y: 0 });
      Body.setAngularVelocity(coin.body, 0);
      Sleeping.set(coin.body, true);
    }
    if (
      this.striker.active && this.bodySpeed(this.striker.body) <= REST_SPEED &&
      Math.abs(this.striker.body.angularVelocity) <= REST_ANGULAR_SPEED
    ) {
      Body.setVelocity(this.striker.body, { x: 0, y: 0 });
      Body.setAngularVelocity(this.striker.body, 0);
      Sleeping.set(this.striker.body, true);
    }
  }

  /** Mark a coin as pocketed and remove it from the active simulation. */
  pocketCoin(coin: Coin): void {
    coin.pocketed = true;
    World.remove(this.world, coin.body);
  }

  respawnCoin(coin: Coin, x: number, y: number): void {
    coin.pocketed = false;
    World.add(this.world, coin.body);
    Sleeping.set(coin.body, false);
    Body.setPosition(coin.body, this.findFreeSpot(x, y, COIN_RADIUS * 2.2));
    Body.setVelocity(coin.body, { x: 0, y: 0 });
    Body.setAngularVelocity(coin.body, 0);
  }

  respawnPocketedCoin(color: 'white' | 'black' | 'red'): Coin | null {
    const coin = this.coins.find((c) => c.pocketed && c.color === color);
    if (!coin) return null;
    this.respawnCoin(coin, BOARD_SIZE / 2, BOARD_SIZE / 2);
    return coin;
  }

  returnQueen(): void {
    const queen = this.coins.find((c) => c.color === 'red');
    if (queen && queen.pocketed) {
      this.respawnCoin(queen, BOARD_SIZE / 2, BOARD_SIZE / 2);
    }
  }

  private findFreeSpot(x: number, y: number, minDist: number): { x: number; y: number } {
    const occupied = this.coins.filter((c) => !c.pocketed);
    const tryPos = (px: number, py: number) => {
      for (const c of occupied) {
        if (Math.hypot(c.body.position.x - px, c.body.position.y - py) < minDist) {
          return false;
        }
      }
      return true;
    };

    if (tryPos(x, y)) return { x, y };
    for (let r = minDist; r < BOARD_SIZE; r += minDist * 0.5) {
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
        const px = x + Math.cos(a) * r;
        const py = y + Math.sin(a) * r;
        if (px < minDist || px > BOARD_SIZE - minDist) continue;
        if (py < minDist || py > BOARD_SIZE - minDist) continue;
        if (tryPos(px, py)) return { x: px, y: py };
      }
    }
    return { x, y };
  }

  pocketStriker(): void {
    if (!this.striker.active) return;
    this.striker.active = false;
    Body.setVelocity(this.striker.body, { x: 0, y: 0 });
    World.remove(this.world, this.striker.body);
  }

  restoreStriker(): void {
    this.striker.active = true;
  }

  /** Reset all bodies to their initial positions and clear engine state. */
  reset(): void {
    for (const coin of this.coins) {
      World.remove(this.world, coin.body);
    }
    this.coins = [];
    this.cushionHitCoins.clear();

    World.remove(this.world, this.striker.body);

    // Reset engine timing so the next update has a neutral correction
    // factor (delta / lastDelta === 1), avoiding a one-frame jolt.
    this.engine.timing.lastDelta = FIXED_TIME_STEP;

    this.createCoins();
    this.createStriker();
  }

  private attachCollisionFeedback(): void {
    Events.on(this.engine, 'collisionStart', ({ pairs }) => {
      for (const pair of pairs) {
        if (pair.bodyA.isSensor || pair.bodyB.isSensor) continue;
        const coinBody = pair.bodyA.label === 'coin'
          ? pair.bodyA
          : pair.bodyB.label === 'coin'
            ? pair.bodyB
            : null;
        const otherBody = coinBody === pair.bodyA ? pair.bodyB : pair.bodyA;
        if (coinBody && otherBody.label === 'cushion') this.cushionHitCoins.add(coinBody);
        const relativeSpeed = Math.hypot(
          pair.bodyA.velocity.x - pair.bodyB.velocity.x,
          pair.bodyA.velocity.y - pair.bodyB.velocity.y,
        );
        if (relativeSpeed < 1.5) continue;
        const point = pair.collision.supports[0] ?? {
          x: (pair.bodyA.position.x + pair.bodyB.position.x) / 2,
          y: (pair.bodyA.position.y + pair.bodyB.position.y) / 2,
        };
        this.impactEvents.push({
          position: { x: point.x, y: point.y },
          strength: Math.min(1, relativeSpeed / 14),
        });
      }
    });
  }

  onAfterUpdate(cb: () => void): () => void {
    const handler = () => cb();
    Events.on(this.engine, 'afterUpdate', handler);
    return () => Events.off(this.engine, 'afterUpdate', handler);
  }

  destroy(): void {
    World.clear(this.world, false);
    Engine.clear(this.engine);
  }

  private bodySpeed(body: Matter.Body): number {
    return Math.hypot(body.velocity.x, body.velocity.y);
  }

  /** Apply deterministic board drag and spin decay after each solver step. */
  private applyBoardFriction(deltaMs: number): void {
    for (const coin of this.coins) {
      if (coin.pocketed || coin.body.isSleeping) continue;
      Body.setVelocity(
        coin.body,
        applySurfaceFriction(coin.body.velocity, COIN_SURFACE_DECELERATION, deltaMs),
      );
      Body.setAngularVelocity(
        coin.body,
        applySpinFriction(coin.body.angularVelocity, SPIN_DECELERATION, deltaMs),
      );
    }

    if (this.striker.active && !this.striker.body.isSleeping) {
      Body.setVelocity(
        this.striker.body,
        applySurfaceFriction(this.striker.body.velocity, STRIKER_SURFACE_DECELERATION, deltaMs),
      );
      Body.setAngularVelocity(
        this.striker.body,
        applySpinFriction(this.striker.body.angularVelocity, SPIN_DECELERATION, deltaMs),
      );
    }
  }

  private buildStaticGeometry(): void {
    const wallCommon = {
      isStatic: true,
      restitution: WALL_RESTITUTION,
      friction: WALL_FRICTION,
      frictionAir: FRICTION_AIR,
    };

    this.walls = getCushionSegments().map((segment) =>
      Bodies.rectangle(segment.x, segment.y, segment.length, segment.thickness, {
        ...wallCommon,
        angle: segment.angle,
        label: 'cushion',
      }),
    );
    const roundedJawEnds = getPocketJawSegments().flatMap((jaw) =>
      [jaw.start, jaw.end].map((point) =>
        Bodies.circle(point.x, point.y, jaw.thickness / 2, {
          ...wallCommon,
          label: 'cushion',
        }),
      ),
    );
    World.add(this.world, [...this.walls, ...roundedJawEnds]);

    this.pockets = POCKETS.map(
      (p) =>
        Bodies.circle(p.x, p.y, POCKET_RADIUS, {
          isStatic: true,
          isSensor: true,
          label: 'pocket',
          friction: 0,
          frictionAir: 0,
          restitution: 0,
        }),
    );
    World.add(this.world, this.pockets);
  }

  private createCoins(): void {
    const cx = BOARD_SIZE / 2;
    const cy = BOARD_SIZE / 2;
    const r = COIN_RADIUS;
    if (this.drill === 'straight-pot') {
      this.coins.push(this.makeCoin('white', 300, 540));
      return;
    }
    if (this.drill === 'cushion-bank') {
      this.coins.push(this.makeCoin('white', 650, 260));
      return;
    }
    if (this.drill === 'queen-cover' && this.mode === 'classic') {
      this.coins.push(this.makeCoin('red', cx, cy));
      this.coins.push(this.makeCoin('white', cx - r * 2.1, cy + r * 2.1));
      this.coins.push(this.makeCoin('black', cx + r * 2.1, cy + r * 2.1));
      return;
    }
    // Spacing slightly above 2r so neighbors never overlap, eliminating
    // solver jitter on spawn while keeping a tight, realistic pack.
    const gap = r * 2.1;

    // Queen in the centre.
    if (this.mode !== 'disc-pool') {
      this.coins.push(this.makeCoin('red', cx, cy));
    }

    // Inner ring of 6 (alternating white/black).
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2;
      const color: Coin['color'] = i % 2 === 0 ? 'white' : 'black';
      this.coins.push(
        this.makeCoin(color, cx + Math.cos(angle) * gap, cy + Math.sin(angle) * gap),
      );
    }

    // Outer ring of 12 (alternating), offset by half a step to nestle.
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2 + Math.PI / 12;
      const color: Coin['color'] = i % 2 === 0 ? 'white' : 'black';
      this.coins.push(
        this.makeCoin(color, cx + Math.cos(angle) * gap * 2, cy + Math.sin(angle) * gap * 2),
      );
    }
  }

  private makeCoin(color: Coin['color'], x: number, y: number): Coin {
    const body = Bodies.circle(x, y, COIN_RADIUS, {
      restitution: COIN_RESTITUTION,
      friction: COIN_FRICTION,
      frictionAir: COIN_FRICTION_AIR,
      density: COIN_DENSITY,
      sleepThreshold: SLEEP_THRESHOLD,
      label: 'coin',
    });
    World.add(this.world, body);
    return { body, color, pocketed: false, spawn: { x, y } };
  }

  private createStriker(): void {
    const body = Bodies.circle(BOARD_SIZE / 2, BASELINE_BOTTOM, STRIKER_RADIUS, {
      restitution: STRIKER_RESTITUTION,
      friction: COIN_FRICTION,
      frictionAir: STRIKER_FRICTION_AIR,
      density: STRIKER_DENSITY,
      sleepThreshold: SLEEP_THRESHOLD,
      label: 'striker',
    });
    this.striker = { body, active: true };
    World.add(this.world, body);
  }
}
