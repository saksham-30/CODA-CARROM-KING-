/**
 * Game-wide constants shared between client and server.
 * All values are in logical board units where the board is a square
 * of side BOARD_SIZE. Keeping client and server on the same coordinate
 * system avoids physics drift and makes state sync trivial.
 */
export const BOARD = {
    /** Side length of the playing square. */
    size: 800,
    /** Corner pocket radius. */
    pocketRadius: 34,
    /** Positions of the four corner pockets. */
    pockets: [
        { x: 0, y: 0 },
        { x: 800, y: 0 },
        { x: 0, y: 800 },
        { x: 800, y: 800 },
    ],
};
export const STRIKER = {
    radius: 19,
    mass: 0.003,
    /** Maximum velocity applied to the striker on a full-power shot. */
    maxSpeed: 18,
};
export const PIECE = {
    radius: 15,
    mass: 0.002,
};
export const PHYSICS = {
    restitution: 0.25,
    friction: 0.02,
    frictionAir: 0.02,
    /** Speed below which a piece is considered stopped. */
    restThreshold: 0.1,
    /** Fixed timestep (ms) used by the physics solver. */
    fixedDt: 1000 / 60,
    positionIterations: 10,
    velocityIterations: 6,
    sleepThreshold: 60,
};
export const GAME = {
    /** Points awarded for pocketing the red queen. */
    queenScore: 3,
    /** Points awarded for pocketing a normal piece of your team. */
    pieceScore: 1,
    /** Number of white and black pieces each. */
    piecesPerTeam: 9,
};
/** Baseline Y for the bottom (white) player. */
export const BASELINE_BOTTOM = BOARD.size - 80;
/** Baseline Y for the top (black) player. */
export const BASELINE_TOP = 80;
/** Horizontal travel range for the striker along its baseline. */
export const BASELINE_MIN_X = 100;
export const BASELINE_MAX_X = BOARD.size - 100;
