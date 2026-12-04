import { CarromPhysics } from './physics/CarromPhysics';
import { BoardRenderer } from './rendering/BoardRenderer';
import { StrikeController } from './controls/StrikeController';
import { RuleEngine } from './rules/RuleEngine';
import { gameSoundEffects } from './SoundEffects';
import type { AimInfo, GameSnapshot, PhysicsDebugInfo } from './types';
import type { GameMode } from 'codacarrom-shared';
import type { PracticeDrill } from './drills';
import {
  BASELINE_BOTTOM,
  BASELINE_MAX_X,
  BASELINE_MIN_X,
  BASELINE_TOP,
  FIXED_TIME_STEP,
  MAX_SHOT_IMPULSE,
  PIECE_SCORE,
} from './config';

export type StateListener = (snapshot: GameSnapshot) => void;

/**
 * High-level game orchestrator. Owns the physics world, renderer,
 * pointer controls, and rule engine, and runs the animation loop.
 * React components subscribe to state snapshots and call actions
 * (shoot, reset) through this class.
 */
export class CarromGame {
  private physics: CarromPhysics;
  private renderer: BoardRenderer;
  private controls: StrikeController;
  private rules: RuleEngine;

  private rafId = 0;
  private lastTime = 0;
  private aim: AimInfo | null = null;
  private detachControls: (() => void) | null = null;
  private listeners = new Set<StateListener>();
  private winner: 'white' | 'black' | null = null;
  private drillComplete = false;
  /** Dev-only debug overlay; off during normal gameplay. */
  private debug = false;
  /** Physics steps consumed by the current/last shot (debug display). */
  private stepsLastShot = 0;

  /** Fixed physics timestep in ms. Matter.js expects a consistent delta. */
  private readonly FIXED_STEP = FIXED_TIME_STEP;
  /** Accumulates frame time so we only ever step in FIXED_STEP increments. */
  private accumulator = 0;
  /** Safety cap to avoid spiral-of-death on a stalled tab. */
  private readonly MAX_STEPS_PER_FRAME = 8;

  constructor(
    canvas: HTMLCanvasElement,
    mode: GameMode = 'classic',
    private readonly drill: PracticeDrill = 'free-play',
  ) {
    this.rules = new RuleEngine(mode);
    this.physics = new CarromPhysics(mode, drill);
    this.renderer = new BoardRenderer(canvas);

    this.controls = new StrikeController(
      canvas,
      {
        onAim: (aim) => {
          if (this.rules.phase !== 'aiming') return;
          this.aim = aim;
          this.emit();
        },
        onShoot: (direction, power) => this.shoot(direction, power),
        onReposition: (x) => this.repositionStriker(x),
        onAimEnd: () => {
          this.aim = null;
          this.emit();
        },
      },
      (cx, cy) => this.renderer.toBoardCoords(cx, cy),
    );

    this.placeStrikerAtBaseline();
  }

  /** Start the animation loop and attach input listeners. */
  start(): void {
    this.detachControls = this.controls.attach();
    this.lastTime = performance.now();
    this.loop(this.lastTime);
    this.emit();
  }

  /** Stop the loop and release all resources. */
  destroy(): void {
    cancelAnimationFrame(this.rafId);
    this.detachControls?.();
    this.detachControls = null;
    this.physics.destroy();
    this.listeners.clear();
  }

  /** Recompute canvas sizing (call on container resize). */
  resize(): void {
    this.renderer.resize();
  }

  /** Enable the dev-only physics debug overlay (off by default). */
  setDebug(enabled: boolean): void {
    this.debug = enabled;
  }

  /** Reset the board to its initial state. */
  reset(): void {
    this.physics.reset();
    this.rules.reset();
    this.drillComplete = false;
    this.aim = null;
    this.winner = null;
    this.placeStrikerAtBaseline();
    this.emit();
  }

  rerack(): void {
    if (this.rules.phase === 'shooting') return;
    this.physics.reset();
    this.rules.rerack();
    this.drillComplete = false;
    this.aim = null;
    this.winner = null;
    this.placeStrikerAtBaseline();
    this.emit();
  }

  onState(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => this.listeners.delete(listener);
  }

  private shoot(direction: { x: number; y: number }, power: number): void {
    if (this.rules.phase !== 'aiming') return;
    this.rules.phase = 'shooting';
    this.aim = null;
    this.stepsLastShot = 0;
    this.physics.beginShot();
    this.physics.shoot(direction, power * MAX_SHOT_IMPULSE);
    gameSoundEffects.strike(power);
    this.emit();
  }

  private repositionStriker(x: number): void {
    if (this.rules.phase !== 'aiming') return;
    const y = this.baselineY();
    const clamped = Math.max(BASELINE_MIN_X, Math.min(BASELINE_MAX_X, x));
    this.physics.placeStriker(clamped, y);
    this.emit();
  }

  private baselineY(): number {
    return this.rules.activePlayer === 'white' ? BASELINE_BOTTOM : BASELINE_TOP;
  }

  private placeStrikerAtBaseline(): void {
    this.physics.placeStriker((BASELINE_MIN_X + BASELINE_MAX_X) / 2, this.baselineY());
  }

  private loop = (now: number): void => {
    const rawDelta = now - this.lastTime;
    this.lastTime = now;
    // Clamp to avoid spiral of death after a tab switch; sub-step below.
    const delta = Math.min(50, rawDelta);

    if (this.rules.phase === 'shooting') {
      this.accumulator += delta;
      let steps = 0;
      let settled = false;
      // Only ever advance the engine by full FIXED_STEP increments.
      // Check settled after EACH step so the simulation stops at the
      // exact same step every run — this is what makes identical shots
      // produce identical outcomes regardless of frame timing.
      while (this.accumulator >= this.FIXED_STEP && steps < this.MAX_STEPS_PER_FRAME) {
        this.physics.step(this.FIXED_STEP);
        const impacts = this.physics.drainImpactEvents();
        this.renderer.addImpacts(impacts);
        for (const impact of impacts) gameSoundEffects.impact(impact.strength);
        this.accumulator -= this.FIXED_STEP;
        steps++;
        this.stepsLastShot++;
        this.checkPockets();
        if (this.physics.isSettled()) {
          settled = true;
          break;
        }
      }

      if (settled) {
        this.physics.settleRestingBodies();
        const previousPlayer = this.rules.activePlayer;
        const resolution = this.rules.finalizeTurn();
        // Apply physics side-effects from the rule resolution.
        if (resolution.returnQueen) {
          this.physics.returnQueen();
        }
        if (resolution.returnCoinFor) {
          const returned = this.physics.respawnPocketedCoin(resolution.returnCoinFor);
          // The returned coin is removed from the fouler's pocketed count
          // and its point is forfeited.
          if (returned) {
            if (resolution.returnCoinFor === 'white') {
              this.rules.whitePocketed = Math.max(0, this.rules.whitePocketed - 1);
              this.rules.whiteScore = Math.max(0, this.rules.whiteScore - PIECE_SCORE);
            } else {
              this.rules.blackPocketed = Math.max(0, this.rules.blackPocketed - 1);
              this.rules.blackScore = Math.max(0, this.rules.blackScore - PIECE_SCORE);
            }
          }
        }
        if (resolution.gameOver) {
          this.winner = resolution.winner;
        } else {
          this.placeStrikerAtBaseline();
          if (this.rules.activePlayer !== previousPlayer) gameSoundEffects.turn();
        }
        this.accumulator = 0;
        this.emit();
      }
    } else {
      // Not simulating — drain the accumulator so the next shot starts clean.
      this.accumulator = 0;
    }

    // Keep the controls aware of the striker's current position.
    const s = this.physics.getStriker();
    if (s.active) {
      this.controls.setStrikerPos({ x: s.body.position.x, y: s.body.position.y });
    }

    const debugInfo: PhysicsDebugInfo | null = this.debug
      ? {
          fixedDt: this.FIXED_STEP,
          steps: this.stepsLastShot,
          contacts: this.physics.getContacts(),
        }
      : null;
    this.renderer.render(
      this.physics.getCoins(),
      s,
      this.aim,
      debugInfo,
      this.rules.activePlayer === 'white' ? BASELINE_BOTTOM : BASELINE_TOP,
    );
    this.rafId = requestAnimationFrame(this.loop);
  };

  private checkPockets(): void {
    const pocketed = this.rules.detectPockets(this.physics.getCoins());
    for (const coin of pocketed) {
      const banked = this.physics.didCoinHitCushion(coin);
      this.physics.pocketCoin(coin);
      this.rules.onCoinPocketed(coin);
      gameSoundEffects.pocket();
      if (
        (this.drill === 'straight-pot' && coin.color === 'white') ||
        (this.drill === 'cushion-bank' && coin.color === 'white' && banked) ||
        (this.drill === 'queen-cover' && this.rules.queenCovered)
      ) this.drillComplete = true;
    }

    const striker = this.physics.getStriker();
    if (striker.active && this.rules.isStrikerPocketed(striker.body.position)) {
      this.physics.pocketStriker();
      this.rules.onStrikerPocketed();
      gameSoundEffects.foul();
    }
  }

  private getSnapshot(): GameSnapshot {
    return {
      mode: this.rules.mode,
      phase: this.rules.phase,
      activePlayer: this.rules.activePlayer,
      whiteScore: this.rules.whiteScore,
      blackScore: this.rules.blackScore,
      whitePocketed: this.rules.whitePocketed,
      blackPocketed: this.rules.blackPocketed,
      queenPocketed: this.rules.queenPocketed,
      drillComplete: this.drillComplete,
      power: this.aim?.power ?? null,
      winner: this.winner,
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const l of this.listeners) l(snap);
  }
}
