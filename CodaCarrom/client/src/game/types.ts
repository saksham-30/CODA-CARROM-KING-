import type { Body } from 'matter-js';
import type { GameMode } from 'codacarrom-shared';

/** Colors of carrom pieces. */
export type CoinColor = 'white' | 'black' | 'red';

/** High-level game phase. */
export type GamePhase = 'aiming' | 'shooting' | 'settled' | 'finished';

/** Which player is currently active. */
export type ActivePlayer = 'white' | 'black';

/** A carrom coin backed by a Matter.js rigid body. */
export interface Coin {
  body: Body;
  color: CoinColor;
  pocketed: boolean;
  /** Original spawn position so the board can be reset. */
  spawn: { x: number; y: number };
}

/** The striker (puck) the active player shoots. */
export interface Striker {
  body: Body;
  /** Whether the striker is currently on the board (not pocketed). */
  active: boolean;
}

/** A snapshot of game state the UI can render reactively. */
export interface GameSnapshot {
  mode: GameMode;
  phase: GamePhase;
  activePlayer: ActivePlayer;
  whiteScore: number;
  blackScore: number;
  whitePocketed: number;
  blackPocketed: number;
  queenPocketed: boolean;
  drillComplete: boolean;
  /** Power in [0, 1] while aiming, null otherwise. */
  power: number | null;
  /** Winning player once the game is finished, null otherwise. */
  winner: ActivePlayer | null;
}

/** Aim information used to draw the aiming guide. */
export interface AimInfo {
  /** Striker position in logical board units. */
  strikerPos: { x: number; y: number };
  /** Aim direction (normalized). */
  direction: { x: number; y: number };
  /** Power in [0, 1]. */
  power: number;
}

/** A single active collision contact (dev debug overlay). */
export interface ContactPoint {
  x: number;
  y: number;
  nx: number;
  ny: number;
}

/** Dev-only physics debug payload for the renderer. */
export interface PhysicsDebugInfo {
  /** Fixed timestep in ms. */
  fixedDt: number;
  /** Physics steps taken for the current/last shot. */
  steps: number;
  /** Active collision contacts. */
  contacts: ContactPoint[];
}
