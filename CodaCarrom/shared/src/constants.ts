/**
 * Game-wide constants shared between client and server.
 *
 * SINGLE SOURCE OF TRUTH for physics. Both the local (practice) engine and
 * the authoritative multiplayer engine import these values, so identical
 * shots produce identical behaviour in both modes. Do not duplicate these
 * values elsewhere.
 *
 * All values are in logical board units: the board is a square of side
 * BOARD_SIZE, time is measured in fixed physics steps of fixedDt ms.
 */

export const BOARD = {
  /** Side length of the playing square. */
  size: 800,
  /** Corner pocket radius (visual hole radius; see PHYSICS.pocketCaptureInset). */
  pocketRadius: 32,
  /** Positions of the four corner pockets. */
  pockets: [
    { x: 0, y: 0 },
    { x: 800, y: 0 },
    { x: 0, y: 800 },
    { x: 800, y: 800 },
  ],
} as const;

export const STRIKER = {
  radius: 19,
  /** Density used for Matter body creation (g/unit^2 equivalent). */
  density: 0.003,
  /** Maximum velocity applied to the striker on a full-power shot. */
  maxSpeed: 50,
} as const;

export const PIECE = {
  radius: 15,
  density: 0.002,
} as const;

/**
 * Physics parameters.
 *
 * Restitution model (Matter.js): a collision pair uses the MAX of the two
 * bodies' restitution and the MIN of their friction. Separate per-surface
 * values are therefore expressed per body:
 *   coin-coin     -> coinRestitution (both bodies share the value)
 *   striker-coin  -> max(strikerRestitution, coinRestitution) = strikerRestitution
 *   coin-cushion  -> max(cushionRestitution, coinRestitution) = cushionRestitution
 *
 *  - Moderate restitution keeps coin impacts and cushion rebounds crisp
 *    without the pinball-like bouncing of the previous tuning.
 *  - Board-face damping lets a clean shot travel, then settles it promptly.
 *  - Slow pieces are frozen at turn resolution so tiny residual velocities
 *    never carry into the next player's shot.
 */
export const PHYSICS = {
  /** Fixed timestep (ms) used by both engines. Never vary this. */
  fixedDt: 1000 / 120,
  /** Two simulation substeps are processed for each 60Hz server update. */
  substepsPerNetworkTick: 2,
  /** Thickness of the physical cushion rail. */
  cushionWallThickness: 40,
  /** Thickness of the angled pocket jaws. */
  pocketJawThickness: 12,
  /** Solver iterations for stable contacts in tight clusters. */
  positionIterations: 12,
  velocityIterations: 8,
  /** Steps a body must stay slow before Matter puts it to sleep. */
  sleepThreshold: 24,

  /** See the restitution model comment above. */
  coinRestitution: 0.36,
  strikerRestitution: 0.52,
  cushionRestitution: 0.44,

  /** Contact friction (affects collision energy loss, not free sliding). */
  coinFriction: 0.14,
  cushionFriction: 0.18,
  /** Air drag stays near zero; pieces slow down through board friction below. */
  frictionAir: 0,
  coinFrictionAir: 0,
  strikerFrictionAir: 0,
  /** Linear surface deceleration in board units per second squared. */
  coinSurfaceDeceleration: 7600,
  strikerSurfaceDeceleration: 6500,
  /** Angular deceleration in radians per second squared after impacts. */
  spinDeceleration: 24,

  /** Speed below which a piece is considered stopped. */
  restSpeed: 0.18,
  /** Angular speed (in Matter's 60Hz velocity units) considered settled. */
  restAngularSpeed: 0.012,
  /**
   * A coin is pocketed when its centre comes within
   * pocketRadius - pocketCaptureInset of a pocket centre. The small inset
   * models the rim lip so coins merely grazing the pocket edge stay in play.
   */
  pocketCaptureInset: 2,
  /** Safety cap on simulation steps per shot (~10 seconds of sim). */
  maxSettleSteps: 720,
} as const;

export const GAME = {
  /** Points awarded for pocketing the red queen. */
  queenScore: 3,
  /** Points awarded for pocketing a normal piece of your team. */
  pieceScore: 1,
  /** Number of white and black pieces each. */
  piecesPerTeam: 9,
} as const;

/** Baseline Y for the bottom (white) player. */
export const BASELINE_BOTTOM = BOARD.size - 80;
/** Baseline Y for the top (black) player. */
export const BASELINE_TOP = 80;

/** Horizontal travel range for the striker along its baseline. */
export const BASELINE_MIN_X = 100;
export const BASELINE_MAX_X = BOARD.size - 100;
