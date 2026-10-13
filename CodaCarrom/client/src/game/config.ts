/**
 * Board and physics constants expressed in logical units.
 * The board is a square of side BOARD_SIZE; the renderer scales
 * these units to the available canvas pixels. No screen dimensions
 * are baked in here.
 */

export const BOARD_SIZE = 800;

/** Thickness of the wooden frame drawn around the cushions. */
export const FRAME_THICKNESS = 48;

/** Visual width of the cushion (bumper) strip drawn inside the frame. */
export const CUSHION_THICKNESS = 22;

/** Inner playing area (cushion to cushion). */
export const PLAY_SIZE = BOARD_SIZE;

/** Corner pocket radius (capture region and visible hole). */
export const POCKET_RADIUS = 32;

/** Position of each pocket centre. */
export const POCKETS = [
  { x: 0, y: 0 },
  { x: BOARD_SIZE, y: 0 },
  { x: 0, y: BOARD_SIZE },
  { x: BOARD_SIZE, y: BOARD_SIZE },
] as const;

/** Coin radius. */
export const COIN_RADIUS = 15;

/** Striker radius. */
export const STRIKER_RADIUS = 19;

/**
 * Restitution (bounciness). Matter.js uses the max of the two bodies'
 * restitution, so a higher wall restitution makes cushion rebounds
 * lively while coin-coin collisions stay soft (good momentum transfer).
 */
export const COIN_RESTITUTION = 0.15;
export const WALL_RESTITUTION = 0.55;

/**
 * Contact friction. Mostly irrelevant for free sliding (coins aren't
 * in contact with a board-surface body), but affects energy loss during
 * coin-coin and coin-wall collisions.
 */
export const COIN_FRICTION = 0.05;
export const WALL_FRICTION = 0.02;

/**
 * Air friction — the primary deceleration for sliding coins.
 * Applied every step regardless of contact. Tuned so a full-power
 * shot travels roughly one board length before stopping.
 */
export const FRICTION_AIR = 0.022;

/** Density of coins and striker. Striker is heavier so it transfers
 *  momentum well without being launched by lighter coins. */
export const COIN_DENSITY = 0.002;
export const STRIKER_DENSITY = 0.003;

/** Speed below which a body is considered at rest. */
export const REST_SPEED = 0.08;

/** Matter.js solver configuration. More iterations prevent tunneling
 *  and overlap in tight clusters. Position iterations are the main
 *  overlap resolver; velocity iterations handle bounce accuracy. */
export const POSITION_ITERATIONS = 14;
export const VELOCITY_ITERATIONS = 8;
/** Steps a body must stay slow before Matter puts it to sleep. */
export const SLEEP_THRESHOLD = 60;

/** Baseline Y for the bottom (white) player. */
export const BASELINE_BOTTOM = BOARD_SIZE - 80;
/** Baseline Y for the top (black) player. */
export const BASELINE_TOP = 80;

/** Horizontal travel range for the striker along its baseline. */
export const BASELINE_MIN_X = 100;
export const BASELINE_MAX_X = BOARD_SIZE - 100;

/** Number of coins per team. */
export const COINS_PER_TEAM = 9;

/** Point values. */
export const QUEEN_SCORE = 3;
export const PIECE_SCORE = 1;

/** Max velocity applied to the striker at full power (board units/step). */
export const MAX_SHOT_IMPULSE = 17;
