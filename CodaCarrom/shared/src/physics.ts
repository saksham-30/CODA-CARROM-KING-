import { BOARD, PHYSICS } from './constants.js';
import type { Vec2 } from './types.js';

export interface CushionSegment {
  x: number;
  y: number;
  length: number;
  thickness: number;
  angle: number;
}

export interface PocketJawSegment extends CushionSegment {
  start: Vec2;
  end: Vec2;
}

/** Shared rounded-jaw centre lines used by both the renderer and physics. */
export function getPocketJawSegments(): PocketJawSegment[] {
  const inset = BOARD.pocketRadius;
  const run = BOARD.pocketRadius;
  const jaws: PocketJawSegment[] = [];

  for (const corner of BOARD.pockets) {
    const sx = corner.x === 0 ? 1 : -1;
    const sy = corner.y === 0 ? 1 : -1;
    const edgeStarts = [
      { x: corner.x + sx * inset, y: corner.y },
      { x: corner.x, y: corner.y + sy * inset },
    ];

    for (const start of edgeStarts) {
      const end = { x: start.x + sx * run, y: start.y + sy * run };
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      jaws.push({
        x: (start.x + end.x) / 2,
        y: (start.y + end.y) / 2,
        length: Math.hypot(dx, dy),
        thickness: PHYSICS.pocketJawThickness,
        angle: Math.atan2(dy, dx),
        start,
        end,
      });
    }
  }

  return jaws;
}

/** Build matching straight cushions and angled pocket jaws for both engines. */
export function getCushionSegments(): CushionSegment[] {
  const size = BOARD.size;
  const inset = BOARD.pocketRadius;
  const wall = PHYSICS.cushionWallThickness;
  const length = size - inset * 2;

  return [
    { x: size / 2, y: -wall / 2, length, thickness: wall, angle: 0 },
    { x: size / 2, y: size + wall / 2, length, thickness: wall, angle: 0 },
    { x: -wall / 2, y: size / 2, length, thickness: wall, angle: Math.PI / 2 },
    { x: size + wall / 2, y: size / 2, length, thickness: wall, angle: Math.PI / 2 },
    ...getPocketJawSegments(),
  ];
}

/**
 * Matter stores linear velocity in board units per 1/60-second base step.
 * Convert real-world deceleration into that unit so drag stays consistent
 * when the fixed simulation timestep changes.
 */
export function applySurfaceFriction(velocity: Vec2, deceleration: number, deltaMs: number): Vec2 {
  const speed = Math.hypot(velocity.x, velocity.y);
  if (speed <= 0) return { x: 0, y: 0 };

  const speedLoss = deceleration * (deltaMs / 1000) / 60;
  if (speed <= speedLoss) return { x: 0, y: 0 };
  const scale = (speed - speedLoss) / speed;
  return { x: velocity.x * scale, y: velocity.y * scale };
}

/** Angular velocity uses the same 60Hz base-step convention as linear velocity. */
export function applySpinFriction(angularVelocity: number, deceleration: number, deltaMs: number): number {
  if (angularVelocity === 0) return 0;
  const speedLoss = deceleration * (deltaMs / 1000) / 60;
  if (Math.abs(angularVelocity) <= speedLoss) return 0;
  return angularVelocity - Math.sign(angularVelocity) * speedLoss;
}

