/**
 * Core domain types shared between the client and server.
 * Keep these framework-agnostic — no React, no Socket.IO imports.
 */

export type PlayerId = string;

export type PieceColor = 'white' | 'black' | 'red';

export type PlayerTeam = 'white' | 'black';

export type GameMode = 'classic' | 'freestyle' | 'disc-pool';

export function isGameMode(value: unknown): value is GameMode {
  return value === 'classic' || value === 'freestyle' || value === 'disc-pool';
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface Piece {
  id: string;
  color: PieceColor;
  position: Vec2;
  /** Matter velocity in board units per 1/60-second base step. */
  velocity?: Vec2;
  /** Whether the piece has been pocketed and removed from the board. */
  pocketed: boolean;
  /** Rotation in radians for the shallow engraved face detail. */
  angle?: number;
}

export interface StrikerState {
  position: Vec2;
  /** Matter velocity in board units per 1/60-second base step. */
  velocity?: Vec2;
  /** Whether the striker is currently on the board (not pocketed). */
  active: boolean;
  angle?: number;
}

export interface ImpactEvent {
  position: Vec2;
  /** Relative collision speed normalized to [0, 1]. */
  strength: number;
}

export interface Player {
  id: PlayerId;
  name: string;
  team: PlayerTeam;
  score: number;
  /** Number of this player's coins pocketed. */
  pocketed: number;
  /** True when it is this player's turn to strike. */
  isTurn: boolean;
}

export type GamePhase =
  | 'waiting' // Waiting for players to join
  | 'aiming' // Active player is aiming
  | 'simulating' // Pieces are still moving after a strike
  | 'finished';

export interface GameState {
  /** Monotonic authoritative physics step used to align multiplayer rendering. */
  simulationTick: number;
  mode: GameMode;
  phase: GamePhase;
  players: Player[];
  pieces: Piece[];
  striker: StrikerState;
  /** The player whose turn it currently is. */
  currentPlayerId: PlayerId | null;
  /** The winner's id once the game is finished. */
  winnerId: PlayerId | null;
  turnNumber: number;
  /** Whether the red queen has been pocketed. */
  queenPocketed: boolean;
  /** True when the active player pocketed the queen and still needs to cover it. */
  queenNeedsCover: boolean;
  /** The team of the player who pocketed the queen (for covering rules). */
  queenPocketedBy: PlayerTeam | null;
  /** Id of the local player on this client (set by the server on join). */
  localPlayerId: PlayerId | null;
  /** Transient impact cues generated during the latest physics step. */
  impactEvents?: ImpactEvent[];
}

/**
 * A strike request sent from a client to the server.
 * Direction is normalized; power is in [0, 1].
 */
export interface StrikeInput {
  direction: Vec2;
  power: number;
  /** Requested X position for the striker along the baseline. */
  strikerX: number;
}
