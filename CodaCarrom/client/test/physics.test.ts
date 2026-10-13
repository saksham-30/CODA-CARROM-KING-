/**
 * Focused physics sanity tests for CarromPhysics.
 *
 * Run with:  npx tsx client/test/physics.test.ts
 *
 * These tests exercise the actual Matter.js engine (no canvas needed) and
 * verify momentum transfer, friction settling, cushion rebounds, pocket
 * entry, reproducibility, and reset behaviour.
 */
import Matter from 'matter-js';
import { CarromPhysics } from '../src/game/physics/CarromPhysics';
import {
  BOARD_SIZE,
  COIN_RADIUS,
  POCKET_RADIUS,
  POCKETS,
  MAX_SHOT_IMPULSE,
} from '../src/game/config';
import type { Coin } from '../src/game/types';

const STEP = 1000 / 60;

let passed = 0;
let failed = 0;

function assert(cond: boolean, msg: string): void {
  if (cond) {
    passed++;
    console.log(`  \u2713 ${msg}`);
  } else {
    failed++;
    console.error(`  \u2717 ${msg}`);
  }
}

function approx(a: number, b: number, eps = 0.5): boolean {
  return Math.abs(a - b) < eps;
}

/** Run the engine until settled or maxSteps reached, returning settled flag. */
function settle(phys: CarromPhysics, maxSteps = 3000): { settled: boolean; steps: number } {
  for (let i = 0; i < maxSteps; i++) {
    phys.step(STEP);
    detectPockets(phys);
    if (phys.isSettled()) return { settled: true, steps: i + 1 };
  }
  return { settled: false, steps: maxSteps };
}

/** Replicate the RuleEngine pocket check so the test mirrors gameplay. */
function detectPockets(phys: CarromPhysics): void {
  for (const coin of phys.getCoins()) {
    if (coin.pocketed) continue;
    const { x, y } = coin.body.position;
    for (const p of POCKETS) {
      if (Math.hypot(x - p.x, y - p.y) < POCKET_RADIUS) {
        phys.pocketCoin(coin);
        break;
      }
    }
  }
  const s = phys.getStriker();
  if (s.active) {
    for (const p of POCKETS) {
      if (Math.hypot(s.body.position.x - p.x, s.body.position.y - p.y) < POCKET_RADIUS) {
        phys.pocketStriker();
        break;
      }
    }
  }
}

/** Snapshot positions of all non-pocketed coins + striker. */
function snapshot(phys: CarromPhysics): string {
  const parts: string[] = [];
  for (const c of phys.getCoins()) {
    if (c.pocketed) continue;
    parts.push(`${c.color}:${c.body.position.x.toFixed(3)},${c.body.position.y.toFixed(3)}`);
  }
  const s = phys.getStriker();
  if (s.active) {
    parts.push(`striker:${s.body.position.x.toFixed(3)},${s.body.position.y.toFixed(3)}`);
  }
  return parts.join('|');
}

function clearBoard(phys: CarromPhysics): void {
  // Remove every coin from the world so tests can place their own.
  for (const c of phys.getCoins()) {
    Matter.World.remove(phys.world, c.body);
  }
}

console.log('CarromPhysics test suite');

// ---------------------------------------------------------------------------
console.log('\n1. Starting layout: no overlapping hitboxes');
{
  const phys = new CarromPhysics();
  const coins = phys.getCoins();
  let minDist = Infinity;
  let overlaps = 0;
  for (let i = 0; i < coins.length; i++) {
    for (let j = i + 1; j < coins.length; j++) {
      const d = Math.hypot(
        coins[i].body.position.x - coins[j].body.position.x,
        coins[i].body.position.y - coins[j].body.position.y,
      );
      minDist = Math.min(minDist, d);
      if (d < COIN_RADIUS * 2 - 0.01) overlaps++;
    }
  }
  assert(overlaps === 0, `no overlapping coins (min neighbour distance ${minDist.toFixed(2)} >= ${COIN_RADIUS * 2})`);
  assert(coins.length === 19, `19 coins (queen + 6 + 12), got ${coins.length}`);
  phys.destroy();
}

// ---------------------------------------------------------------------------
console.log('\n2. Coin-to-coin momentum transfer (striker hits stationary coin)');
{
  const phys = new CarromPhysics();
  clearBoard(phys);
  // Place a stationary coin at centre, striker below it, shoot straight up.
  const target = phys.getCoins()[0];
  Matter.Body.setPosition(target.body, { x: BOARD_SIZE / 2, y: BOARD_SIZE / 2 });
  Matter.Body.setVelocity(target.body, { x: 0, y: 0 });

  const striker = phys.getStriker();
  const sx = BOARD_SIZE / 2;
  const sy = BOARD_SIZE / 2 + 200;
  phys.placeStriker(sx, sy);
  phys.shoot({ x: 0, y: -1 }, MAX_SHOT_IMPULSE * 0.6);

  const strikerSpeedBefore = Math.hypot(striker.body.velocity.x, striker.body.velocity.y);
  // Step once; after impact the coin should gain speed and striker should slow.
  for (let i = 0; i < 60; i++) phys.step(STEP);
  const coinSpeed = Math.hypot(target.body.velocity.x, target.body.velocity.y);
  const strikerSpeedAfter = Math.hypot(striker.body.velocity.x, striker.body.velocity.y);

  assert(coinSpeed > 0.5, `target coin moved (speed ${coinSpeed.toFixed(3)})`);
  assert(strikerSpeedAfter < strikerSpeedBefore, `striker slowed after impact (${strikerSpeedAfter.toFixed(2)} < ${strikerSpeedBefore.toFixed(2)})`);
  phys.destroy();
}

// ---------------------------------------------------------------------------
console.log('\n3. Equal-and-opposite: two equal coins collide head-on, exchange velocity');
{
  const phys = new CarromPhysics();
  clearBoard(phys);
  const coins = phys.getCoins();
  const a = coins[0];
  const b = coins[1];
  const y = BOARD_SIZE / 2;
  Matter.Body.setPosition(a.body, { x: BOARD_SIZE / 2 - 50, y });
  Matter.Body.setPosition(b.body, { x: BOARD_SIZE / 2 + 50, y });
  Matter.Body.setVelocity(a.body, { x: 4, y: 0 });
  Matter.Body.setVelocity(b.body, { x: -4, y: 0 });

  const vaxBefore = a.body.velocity.x;
  const vbxBefore = b.body.velocity.x;
  for (let i = 0; i < 40; i++) phys.step(STEP);
  const vaxAfter = a.body.velocity.x;
  const vbxAfter = b.body.velocity.x;

  // For equal masses with restitution, head-on velocities should approximately swap sign.
  assert(vaxAfter < 0, `coin A rebounds leftward (vx=${vaxAfter.toFixed(3)})`);
  assert(vbxAfter > 0, `coin B rebounds rightward (vx=${vbxAfter.toFixed(3)})`);
  assert(Math.abs(vaxAfter) + Math.abs(vbxAfter) <= Math.abs(vaxBefore) + Math.abs(vbxBefore) + 0.5,
    `no energy gain in collision (total speed in: ${(Math.abs(vaxBefore)+Math.abs(vbxBefore)).toFixed(2)}, out: ${(Math.abs(vaxAfter)+Math.abs(vbxAfter)).toFixed(2)})`);
  phys.destroy();
}

// ---------------------------------------------------------------------------
console.log('\n4. Friction & settling: a moving coin eventually comes to rest');
{
  const phys = new CarromPhysics();
  clearBoard(phys);
  const coin = phys.getCoins()[0];
  Matter.Body.setPosition(coin.body, { x: BOARD_SIZE / 2, y: BOARD_SIZE / 2 });
  Matter.Body.setVelocity(coin.body, { x: 6, y: 0 });

  const { settled, steps } = settle(phys, 4000);
  assert(settled, `coin settled within ${steps} steps`);
  const finalSpeed = Math.hypot(coin.body.velocity.x, coin.body.velocity.y);
  assert(finalSpeed < 0.1, `final speed near zero (${finalSpeed.toFixed(4)})`);
  phys.destroy();
}

// ---------------------------------------------------------------------------
console.log('\n5. Cushion rebound: coin bounces off wall, no energy gain');
{
  const phys = new CarromPhysics();
  clearBoard(phys);
  const coin = phys.getCoins()[0];
  // Start near left wall, moving left into it.
  Matter.Body.setPosition(coin.body, { x: COIN_RADIUS + 60, y: BOARD_SIZE / 2 });
  Matter.Body.setVelocity(coin.body, { x: -8, y: 0 });

  const speedBefore = Math.abs(coin.body.velocity.x);
  for (let i = 0; i < 30; i++) phys.step(STEP);
  const vxAfter = coin.body.velocity.x;
  // After hitting the left wall it should be moving right.
  assert(vxAfter > 0, `coin rebounds to the right (vx=${vxAfter.toFixed(3)})`);
  assert(Math.abs(vxAfter) <= speedBefore + 0.5, `no energy gain from cushion (in: ${speedBefore.toFixed(2)}, out: ${Math.abs(vxAfter).toFixed(2)})`);
  phys.destroy();
}

// ---------------------------------------------------------------------------
console.log('\n6. Pocket entry: coin aimed at a corner gets pocketed');
{
  const phys = new CarromPhysics();
  clearBoard(phys);
  const coin = phys.getCoins()[0];
  // Send the coin from centre directly toward the top-left pocket.
  const start = { x: BOARD_SIZE / 2, y: BOARD_SIZE / 2 };
  Matter.Body.setPosition(coin.body, start);
  const dir = { x: -1, y: -1 };
  const len = Math.hypot(dir.x, dir.y);
  Matter.Body.setVelocity(coin.body, { x: (dir.x / len) * 14, y: (dir.y / len) * 14 });

  for (let i = 0; i < 600; i++) {
    phys.step(STEP);
    detectPockets(phys);
    if (coin.pocketed) break;
  }
  assert(coin.pocketed, `coin pocketed when aimed at corner`);
  phys.destroy();
}

// ---------------------------------------------------------------------------
console.log('\n7. Pocket entry from a glancing angle still captures (no corner slip)');
{
  const phys = new CarromPhysics();
  clearBoard(phys);
  const coin = phys.getCoins()[0];
  // Travel along the top cushion toward the top-right pocket.
  Matter.Body.setPosition(coin.body, { x: 200, y: COIN_RADIUS + 2 });
  Matter.Body.setVelocity(coin.body, { x: 12, y: 0 });

  for (let i = 0; i < 800; i++) {
    phys.step(STEP);
    detectPockets(phys);
    if (coin.pocketed) break;
  }
  assert(coin.pocketed, `coin sliding along cushion is captured at the corner`);
  phys.destroy();
}

// ---------------------------------------------------------------------------
console.log('\n8. Reproducibility: identical reset + shot yields identical outcome');
{
  function runOnce(): string {
    const phys = new CarromPhysics();
    phys.placeStriker(BOARD_SIZE / 2, BOARD_SIZE - 80);
    phys.shoot({ x: 0, y: -1 }, MAX_SHOT_IMPULSE * 0.7);
    settle(phys, 4000);
    const snap = snapshot(phys);
    phys.destroy();
    return snap;
  }
  const a = runOnce();
  const b = runOnce();
  const c = runOnce();
  assert(a === b, 'run 1 == run 2');
  assert(b === c, 'run 2 == run 3');
}

// ---------------------------------------------------------------------------
console.log('\n9. Reset restores starting positions and clean state');
{
  const phys = new CarromPhysics();
  const before = snapshot(phys);
  phys.placeStriker(BOARD_SIZE / 2, BOARD_SIZE - 80);
  phys.shoot({ x: 0.2, y: -1 }, MAX_SHOT_IMPULSE * 0.8);
  settle(phys, 4000);
  phys.reset();
  const after = snapshot(phys);
  // Coin positions should match the initial layout exactly.
  const beforeCoins = before.split('|').filter((s) => !s.startsWith('striker')).sort().join('|');
  const afterCoins = after.split('|').filter((s) => !s.startsWith('striker')).sort().join('|');
  assert(beforeCoins === afterCoins, 'coin positions restored exactly after reset');
  assert(phys.getStriker().active, 'striker is active after reset');
  phys.destroy();
}

// ---------------------------------------------------------------------------
console.log('\n10. Turn locking: isSettled false while bodies are moving');
{
  const phys = new CarromPhysics();
  phys.shoot({ x: 0, y: -1 }, MAX_SHOT_IMPULSE * 0.5);
  phys.step(STEP);
  detectPockets(phys);
  const moving = !phys.isSettled();
  assert(moving, 'isSettled reports false right after a shot');
  settle(phys, 4000);
  assert(phys.isSettled(), 'isSettled reports true once everything stops');
  phys.destroy();
}

// ---------------------------------------------------------------------------
console.log('\n11. Board geometry: pocket capture region matches visible radius');
{
  const phys = new CarromPhysics();
  const pockets = phys.getPockets();
  assert(pockets.length === 4, `4 pocket sensors (got ${pockets.length})`);
  for (let i = 0; i < pockets.length; i++) {
    const p = pockets[i];
    assert(Math.hypot(p.position.x - POCKETS[i].x, p.position.y - POCKETS[i].y) < 0.01,
      `pocket ${i} at (${POCKETS[i].x},${POCKETS[i].y})`);
    assert(approx(p.circleRadius ?? 0, POCKET_RADIUS, 0.01),
      `pocket ${i} radius ${(p.circleRadius ?? 0).toFixed(2)} == ${POCKET_RADIUS}`);
  }
  phys.destroy();
}

// ---------------------------------------------------------------------------
console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
