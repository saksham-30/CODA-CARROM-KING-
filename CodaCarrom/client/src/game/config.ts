/**
 * Client configuration. All physics/gameplay values are DERIVED from
 * `codacarrom-shared/constants` — the single source of truth shared with
 * the authoritative server — so practice mode and multiplayer behave
 * identically. Only visual-only constants (frame/cushion art) live here.
 */

import {
  BASELINE_BOTTOM,
  BASELINE_MAX_X,
  BASELINE_MIN_X,
  BASELINE_TOP,
  BOARD,
  GAME,
  getPocketJawSegments,
  PHYSICS,
  PIECE,
  STRIKER,
} from 'codacarrom-shared';

export {
  BASELINE_BOTTOM,
  BASELINE_MAX_X,
  BASELINE_MIN_X,
  BASELINE_TOP,
  getPocketJawSegments,
};

export const BOARD_SIZE = BOARD.size;
export const FIXED_TIME_STEP = PHYSICS.fixedDt;

/** Thickness of the wooden frame drawn around the cushions (visual only). */
export const FRAME_THICKNESS = 48;

/** Visual width of the cushion (bumper) strip drawn inside the frame. */
export const CUSHION_THICKNESS = 22;

/** Inner playing area (cushion to cushion). */
export const PLAY_SIZE = BOARD_SIZE;

/** Corner pocket radius — matches the visible hole. */
export const POCKET_RADIUS = BOARD.pocketRadius;

/**
 * Radius at which a coin/striker centre is captured by a pocket.
 * Slightly smaller than the visible hole to model the rim lip, so coins
 * grazing the edge stay in play.
 */
export const POCKET_CAPTURE_RADIUS = POCKET_RADIUS - PHYSICS.pocketCaptureInset;

/** Position of each pocket centre. */
export const POCKETS = BOARD.pockets;

/** Coin radius. */
export const COIN_RADIUS = PIECE.radius;

/** Striker radius. */
export const STRIKER_RADIUS = STRIKER.radius;

/**
 * Restitution (bounciness) per body. Matter.js uses the MAX of the two
 * bodies' restitution per collision pair, so:
 *   coin-coin    -> COIN_RESTITUTION
 *   striker-coin -> STRIKER_RESTITUTION (highest)
 *   coin-cushion -> WALL_RESTITUTION
 */
export const COIN_RESTITUTION = PHYSICS.coinRestitution;
export const STRIKER_RESTITUTION = PHYSICS.strikerRestitution;
export const WALL_RESTITUTION = PHYSICS.cushionRestitution;

/**
 * Contact friction. Mostly irrelevant for free sliding (coins aren't
 * in contact with a board-surface body), but affects energy loss during
 * coin-coin and coin-wall collisions.
 */
export const COIN_FRICTION = PHYSICS.coinFriction;
export const WALL_FRICTION = PHYSICS.cushionFriction;

/** Default air damping for non-piece physics bodies. */
export const FRICTION_AIR = PHYSICS.frictionAir;
/** Per-step damping applied to each moving carrom coin. */
export const COIN_FRICTION_AIR = PHYSICS.coinFrictionAir;
/** Per-step damping applied to the striker. */
export const STRIKER_FRICTION_AIR = PHYSICS.strikerFrictionAir;
/** Board-surface rolling/sliding resistance, shared with multiplayer. */
export const COIN_SURFACE_DECELERATION = PHYSICS.coinSurfaceDeceleration;
export const STRIKER_SURFACE_DECELERATION = PHYSICS.strikerSurfaceDeceleration;
export const SPIN_DECELERATION = PHYSICS.spinDeceleration;
export const REST_ANGULAR_SPEED = PHYSICS.restAngularSpeed;

/** Density of coins and striker. Striker is heavier so it transfers
 *  momentum well without being launched by lighter coins. */
export const COIN_DENSITY = PIECE.density;
export const STRIKER_DENSITY = STRIKER.density;

/** Speed below which a body is considered at rest. */
export const REST_SPEED = PHYSICS.restSpeed;

/** Matter.js solver configuration. More iterations prevent tunneling
 *  and overlap in tight clusters. Position iterations are the main
 *  overlap resolver; velocity iterations handle bounce accuracy. */
export const POSITION_ITERATIONS = PHYSICS.positionIterations;
export const VELOCITY_ITERATIONS = PHYSICS.velocityIterations;
/** Steps a body must stay slow before Matter puts it to sleep. */
export const SLEEP_THRESHOLD = PHYSICS.sleepThreshold;

/** Number of coins per team. */
export const COINS_PER_TEAM = GAME.piecesPerTeam;

/** Point values. */
export const QUEEN_SCORE = GAME.queenScore;
export const PIECE_SCORE = GAME.pieceScore;

/** Max velocity applied to the striker at full power (board units/step). */
export const MAX_SHOT_IMPULSE = STRIKER.maxSpeed;
