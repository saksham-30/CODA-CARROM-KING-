import Matter from 'matter-js';
import type { Coin, Striker } from '../types';
import {
  BASELINE_BOTTOM,
  BOARD_SIZE,
  COIN_DENSITY,
  COIN_FRICTION,
  COIN_RESTITUTION,
  COIN_RADIUS,
  FRICTION_AIR,
  POCKET_RADIUS,
  POCKETS,
  POSITION_ITERATIONS,
  REST_SPEED,
  SLEEP_THRESHOLD,
  STRIKER_DENSITY,
  STRIKER_RADIUS,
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

  constructor() {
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
  }

  /** Advance the simulation by one fixed step. */
  step(deltaMs: number): void {
    Engine.update(this.engine, deltaMs);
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

  /** Place the striker on the given baseline Y at the given X. */
  placeStriker(x: number, y: number): void {
    if (!this.striker.active) {
      World.add(this.world, this.striker.body);
      this.striker.active = true;
    }
    Sleeping.set(this.striker.body, false);
    Body.setPosition(this.striker.body, { x, y });
    Body.setVelocity(this.striker.body, { x: 0, y: 0 });
    Body.setAngularVelocity(this.striker.body, 0);
  }

  /** Returns true when every coin and the striker are essentially at rest. */
  isSettled(): boolean {
    for (const coin of this.coins) {
      if (coin.pocketed) continue;
      if (coin.body.isSleeping) continue;
      if (this.bodySpeed(coin.body) > REST_SPEED) return false;
    }
    const s = this.striker;
    if (s.active && !s.body.isSleeping && this.bodySpeed(s.body) > REST_SPEED) {
      return false;
    }
    return true;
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

    World.remove(this.world, this.striker.body);

    // Reset engine timing so the next update has a neutral correction
    // factor (delta / lastDelta === 1), avoiding a one-frame jolt.
    this.engine.timing.lastDelta = 1000 / 60;

    this.createCoins();
    this.createStriker();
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

  private buildStaticGeometry(): void {
    const t = 40; // wall thickness
    const wallCommon = {
      isStatic: true,
      restitution: WALL_RESTITUTION,
      friction: WALL_FRICTION,
      frictionAir: FRICTION_AIR,
    };

    // Each cushion wall ends (POCKET_RADIUS - COIN_RADIUS) from the corner.
    // This guarantees the wall gap is always inside the pocket capture circle
    // for any coin hugging the cushion, so a coin can never slip past the
    // wall end without being captured. (At coin-y = COIN_RADIUS, the capture
    // circle extends sqrt(POCKET_RADIUS² - COIN_RADIUS²) ≈ 28.3 from the
    // corner, well beyond the 17-unit wall gap.)
    const wallEndInset = POCKET_RADIUS - COIN_RADIUS;
    const wallLength = BOARD_SIZE - wallEndInset * 2;

    this.walls = [
      Bodies.rectangle(BOARD_SIZE / 2, -t / 2, wallLength, t, wallCommon),
      Bodies.rectangle(BOARD_SIZE + t / 2, BOARD_SIZE / 2, t, wallLength, wallCommon),
      Bodies.rectangle(BOARD_SIZE / 2, BOARD_SIZE + t / 2, wallLength, t, wallCommon),
      Bodies.rectangle(-t / 2, BOARD_SIZE / 2, t, wallLength, wallCommon),
    ];
    World.add(this.world, this.walls);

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
    // Spacing slightly above 2r so neighbors never overlap, eliminating
    // solver jitter on spawn while keeping a tight, realistic pack.
    const gap = r * 2.12;

    // Queen in the centre.
    this.coins.push(this.makeCoin('red', cx, cy));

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
      frictionAir: FRICTION_AIR,
      density: COIN_DENSITY,
      sleepThreshold: SLEEP_THRESHOLD,
      label: 'coin',
    });
    World.add(this.world, body);
    return { body, color, pocketed: false, spawn: { x, y } };
  }

  private createStriker(): void {
    const body = Bodies.circle(BOARD_SIZE / 2, BASELINE_BOTTOM, STRIKER_RADIUS, {
      restitution: COIN_RESTITUTION,
      friction: COIN_FRICTION,
      frictionAir: FRICTION_AIR,
      density: STRIKER_DENSITY,
      sleepThreshold: SLEEP_THRESHOLD,
      label: 'striker',
    });
    this.striker = { body, active: true };
    World.add(this.world, body);
  }
}
