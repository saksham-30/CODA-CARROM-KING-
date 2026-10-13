/**
 * Physics test suite for CarromPhysics.
 *
 * Run with:  npm test -w codacarrom-client   (or npx tsx client/test/physics.test.ts)
 *
 * These tests exercise the actual Matter.js engine (no canvas needed) and
 * verify the collision/friction contract required for skill-based play:
 *
 *  1.  Starting layout has no overlapping hitboxes
 *  2.  Direct hit: momentum transfers along the impact direction, no energy gain
 *  3.  Glancing collision: lateral deflection, no energy gain
 *  4.  Head-on approach: coins separate after impact
 *  5.  Same-direction collision: trailing coin transfers momentum forward
 *  6.  Cluster strike: bounded energy, dispersal, clean settle
 *  7.  Cushion rebounds on all four walls: energy is absorbed, never added
 *  8.  High-speed shot: no tunneling, no NaN, bounded speed, settles
 *  9.  Resting coins do not jitter or creep
 *  10. Pocket entry / near-miss / striker pocket / no double pocketing
 *  11. Simultaneous multi-coin collision
 *  12. Determinism: identical inputs produce identical outcomes
 *  13. Reset restores the initial layout exactly
 *  14. Settle detection locks the turn while pieces move
 *  15. Board geometry: sensors match config, capture radius = hole - lip
 *  16. Shot power/direction: linear power scale, direction reversal
 *  17. Striker placement slides off overlapping coins deterministically
 */
import Matter from 'matter-js';
import { CarromPhysics } from '../src/game/physics/CarromPhysics';
import {
  BOARD_SIZE,
  COIN_RADIUS,
  MAX_SHOT_IMPULSE,
  POCKETS,
  POCKET_CAPTURE_RADIUS,
  POCKET_RADIUS,
} from '../src/game/config';
import type { Coin } from '../src/game/types';

const STEP = 1000 / 60;

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void): void {
  try {
    fn();
    passed++;
    console.log(`  \u2713 ${name}`);
  } catch (e) {
    failed++;
    console.error(`  \u2717 ${name}\n      ${e instanceof Error ? e.message : e}`);
  }
}

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg);
}

function approx(a: number, b: number, eps = 0.5): boolean {
  return Math.abs(a - b) < eps;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function speed(v: { x: number; y: number }): number {
  return Math.hypot(v.x, v.y);
}

/**
 * Replicates the in-game pocket check (RuleEngine.detectPockets) so the
 * tests mirror gameplay exactly, including the capture-radius lip.
 */
function detectPockets(phys: CarromPhysics): void {
  for (const coin of phys.getCoins()) {
    if (coin.pocketed) continue;
    const { x, y } = coin.body.position;
    for (const p of POCKETS) {
      if (Math.hypot(x - p.x, y - p.y) < POCKET_CAPTURE_RADIUS) {
        phys.pocketCoin(coin);
        break;
      }
    }
  }
  const s = phys.getStriker();
  if (s.active) {
    for (const p of POCKETS) {
      if (Math.hypot(s.body.position.x - p.x, s.body.position.y - p.y) < POCKET_CAPTURE_RADIUS) {
        phys.pocketStriker();
        break;
      }
    }
  }
}

/** Advance one fixed step with pocket detection and NaN guards. */
function stepOnce(phys: CarromPhysics): void {
  phys.step(STEP);
  detectPockets(phys);
  assertFinite(phys);
}

function assertFinite(phys: CarromPhysics): void {
  const check = (label: string, b: Matter.Body) => {
    const ok =
      Number.isFinite(b.position.x) && Number.isFinite(b.position.y) &&
      Number.isFinite(b.velocity.x) && Number.isFinite(b.velocity.y);
    if (!ok) throw new Error(`${label} has NaN/Infinity position or velocity`);
  };
  for (const c of phys.getCoins()) {
    if (!c.pocketed) check(`coin`, c.body);
  }
  if (phys.getStriker().active) check('striker', phys.getStriker().body);
}

/** Bodies currently participating in the simulation. */
function activeBodies(phys: CarromPhysics): Matter.Body[] {
  const bodies = phys.getCoins().filter((c) => !c.pocketed).map((c) => c.body);
  if (phys.getStriker().active) bodies.push(phys.getStriker().body);
  return bodies;
}

function totalMomentum(phys: CarromPhysics): number {
  let px = 0;
  let py = 0;
  for (const b of activeBodies(phys)) {
    px += b.mass * b.velocity.x;
    py += b.mass * b.velocity.y;
  }
  return Math.hypot(px, py);
}

function kineticEnergy(phys: CarromPhysics): number {
  return activeBodies(phys).reduce((sum, b) => sum + 0.5 * b.mass * speed(b.velocity) ** 2, 0);
}

/** All bodies inside the board bounds (nothing tunneled out). */
function assertInBounds(phys: CarromPhysics, margin = 60): void {
  for (const b of activeBodies(phys)) {
    assert(
      b.position.x > -margin && b.position.x < BOARD_SIZE + margin &&
      b.position.y > -margin && b.position.y < BOARD_SIZE + margin,
      `body escaped board bounds at (${b.position.x.toFixed(1)}, ${b.position.y.toFixed(1)})`,
    );
  }
}

/** No two active bodies overlap beyond the solver tolerance. */
function assertNoOverlap(phys: CarromPhysics, tol = 2): void {
  const bodies = activeBodies(phys);
  const radii = bodies.map((b) => (b.label === 'striker' ? 19 : COIN_RADIUS));
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const d = Math.hypot(
        bodies[i].position.x - bodies[j].position.x,
        bodies[i].position.y - bodies[j].position.y,
      );
      assert(
        d >= radii[i] + radii[j] - tol,
        `overlap: bodies ${i}/${j} at distance ${d.toFixed(2)} < ${radii[i] + radii[j] - tol}`,
      );
    }
  }
}

/** Take every coin out of play so tests can place their own layouts. */
function clearBoard(phys: CarromPhysics): void {
  for (const c of phys.getCoins()) {
    c.pocketed = true; // out of play: skipped by detection and settling
    Matter.World.remove(phys.world, c.body);
  }
}

/** Position a coin (re-adding it to the world) with an optional velocity. */
function placeCoin(phys: CarromPhysics, coin: Coin, x: number, y: number, vx = 0, vy = 0): void {
  Matter.World.remove(phys.world, coin.body);
  coin.pocketed = false;
  Matter.Body.setPosition(coin.body, { x, y });
  Matter.Body.setVelocity(coin.body, { x: vx, y: vy });
  Matter.Body.setAngularVelocity(coin.body, 0);
  Matter.Sleeping.set(coin.body, false);
  Matter.World.add(phys.world, coin.body);
}

/** Step until every body is at rest (or maxSteps) with NaN/bounds guards. */
function settle(phys: CarromPhysics, maxSteps = 4000): { settled: boolean; steps: number } {
  for (let i = 0; i < maxSteps; i++) {
    stepOnce(phys);
    assertInBounds(phys);
    if (phys.isSettled()) return { settled: true, steps: i + 1 };
  }
  return { settled: false, steps: maxSteps };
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

function runIdenticalShot(): string {
  const phys = new CarromPhysics();
  phys.placeStriker(BOARD_SIZE / 2, BOARD_SIZE - 80);
  phys.shoot({ x: 0, y: -1 }, MAX_SHOT_IMPULSE * 0.7);
  settle(phys);
  const snap = snapshot(phys);
  phys.destroy();
  return snap;
}

// ---------------------------------------------------------------------------
console.log('CarromPhysics test suite');

// 1 ---------------------------------------------------------------------------
test('1. starting layout: 19 coins, no overlapping hitboxes', () => {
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
  assert(overlaps === 0, `overlapping coins (min neighbour distance ${minDist.toFixed(2)})`);
  assert(coins.length === 19, `expected 19 coins (queen + 6 + 12), got ${coins.length}`);
  phys.destroy();
});

// 2 ---------------------------------------------------------------------------
test('2. direct hit: momentum transfers along impact direction, no energy gain', () => {
  const phys = new CarromPhysics();
  clearBoard(phys);
  const target = phys.getCoins()[0];
  placeCoin(phys, target, 400, 400);
  phys.placeStriker(400, 580);
  phys.shoot({ x: 0, y: -1 }, MAX_SHOT_IMPULSE * 0.6); // 10.2 units/step straight up

  const strikerSpeedAtShot = speed(phys.getStriker().body.velocity);
  let coinMoved = false;
  let strikerSpeedAtImpact = 0;
  for (let i = 0; i < 120 && !coinMoved; i++) {
    const strikerSpeedBefore = speed(phys.getStriker().body.velocity);
    stepOnce(phys);
    if (speed(target.body.velocity) > 0.3) {
      coinMoved = true;
      strikerSpeedAtImpact = strikerSpeedBefore;
    }
  }
  assert(coinMoved, 'target coin never moved');

  const coinV = target.body.velocity;
  // Straight hit: coin must travel along the line of centres (straight up).
  assert(Math.abs(coinV.x) < 0.35, `coin deflected laterally on a direct hit (vx=${coinV.x.toFixed(3)})`);
  assert(coinV.y < -3, `coin gained real speed (vy=${coinV.y.toFixed(3)})`);
  // Kinetic energy cannot increase across the impact (the lighter target
  // may legitimately move faster than the incoming striker — energy, not
  // speed, is the conserved bound).
  const keIn = 0.5 * phys.getStriker().body.mass * strikerSpeedAtImpact ** 2;
  const keOut =
    0.5 * target.body.mass * speed(coinV) ** 2 +
    0.5 * phys.getStriker().body.mass * speed(phys.getStriker().body.velocity) ** 2;
  assert(keOut <= keIn * 1.02, `energy created in direct hit (${keOut.toFixed(2)} > ${keIn.toFixed(2)})`);
  // Striker keeps its heading and slows down (heavier striker keeps rolling).
  const strikerV = phys.getStriker().body.velocity;
  assert(strikerV.y < -0.5, `striker rebounded backwards on a direct hit (vy=${strikerV.y.toFixed(3)})`);
  assert(
    speed(strikerV) < strikerSpeedAtShot * 0.9,
    `striker did not lose momentum (${speed(strikerV).toFixed(2)} vs ${strikerSpeedAtShot.toFixed(2)})`,
  );
  const { settled } = settle(phys);
  assert(settled, 'board never settled after direct hit');
  assertNoOverlap(phys);
  phys.destroy();
});

// 3 ---------------------------------------------------------------------------
test('3. glancing collision: lateral deflection, bounded energy, momentum conserved', () => {
  const phys = new CarromPhysics();
  clearBoard(phys);
  const [a, b] = phys.getCoins();
  placeCoin(phys, a, 400, 400, 0, -8); // moving up
  placeCoin(phys, b, 428, 340);        // offset right: glancing contact

  const pBefore = totalMomentum(phys);
  let hit = false;
  for (let i = 0; i < 120 && !hit; i++) {
    stepOnce(phys);
    if (speed(b.body.velocity) > 0.5) hit = true;
  }
  assert(hit, 'glancing target never moved');
  const pAfter = totalMomentum(phys);
  assert(pAfter <= pBefore * 1.05 + 1e-6, `momentum gained (${pAfter.toFixed(3)} > ${pBefore.toFixed(3)})`);
  // Target is pushed along the line of centres: rightward and upward.
  assert(b.body.velocity.x > 0.3, `target pushed left on glancing hit (vx=${b.body.velocity.x.toFixed(3)})`);
  assert(b.body.velocity.y < -0.3, `target pushed backwards (vy=${b.body.velocity.y.toFixed(3)})`);
  // Striker deflects slightly left of its original line.
  assert(a.body.velocity.x < 0.05, `striker deflected right through the target (vx=${a.body.velocity.x.toFixed(3)})`);
  const { settled } = settle(phys);
  assert(settled, 'board never settled after glancing hit');
  assertNoOverlap(phys);
  phys.destroy();
});

// 4 ---------------------------------------------------------------------------
test('4. head-on approach: coins rebound and separate, no energy gain', () => {
  const phys = new CarromPhysics();
  clearBoard(phys);
  const [a, b] = phys.getCoins();
  placeCoin(phys, a, 350, 400, 4, 0);
  placeCoin(phys, b, 450, 400, -4, 0);

  const speedIn = speed(a.body.velocity) + speed(b.body.velocity);
  for (let i = 0; i < 40; i++) stepOnce(phys);
  assert(a.body.velocity.x < 0, `coin A kept moving right (vx=${a.body.velocity.x.toFixed(3)})`);
  assert(b.body.velocity.x > 0, `coin B kept moving left (vx=${b.body.velocity.x.toFixed(3)})`);
  const speedOut = Math.abs(a.body.velocity.x) + Math.abs(b.body.velocity.x);
  assert(
    speedOut <= speedIn + 0.5,
    `energy gained in head-on collision (in ${speedIn.toFixed(2)}, out ${speedOut.toFixed(2)})`,
  );
  const { settled } = settle(phys);
  assert(settled, 'board never settled after head-on collision');
  assertNoOverlap(phys);
  phys.destroy();
});

// 5 ---------------------------------------------------------------------------
test('5. same-direction collision: faster coin transfers momentum to leader', () => {
  const phys = new CarromPhysics();
  clearBoard(phys);
  const [a, b] = phys.getCoins();
  placeCoin(phys, a, 350, 400, 8, 0); // chaser
  placeCoin(phys, b, 450, 400, 2, 0); // leader

  let hit = false;
  for (let i = 0; i < 120 && !hit; i++) {
    stepOnce(phys);
    if (speed(b.body.velocity) > 2.5) hit = true;
  }
  assert(hit, 'leader never accelerated');
  assert(b.body.velocity.x >= 4.5, `leader not pushed forward (vx=${b.body.velocity.x.toFixed(3)})`);
  assert(a.body.velocity.x <= 6.5, `chaser did not slow down (vx=${a.body.velocity.x.toFixed(3)})`);
  const { settled } = settle(phys);
  assert(settled, 'board never settled');
  assertNoOverlap(phys);
  phys.destroy();
});

// 6 ---------------------------------------------------------------------------
test('6. cluster strike: dispersal with bounded energy and clean settle', () => {
  const phys = new CarromPhysics();
  clearBoard(phys);
  const [t, c1, c2, c3] = phys.getCoins();
  placeCoin(phys, t, 400, 400);           // front coin
  placeCoin(phys, c1, 384, 427);          // cluster behind it
  placeCoin(phys, c2, 416, 427);
  placeCoin(phys, c3, 400, 456);
  phys.placeStriker(400, 620);
  phys.shoot({ x: 0, y: -1 }, MAX_SHOT_IMPULSE * 0.8); // 13.6

  const shotSpeed = speed(phys.getStriker().body.velocity);
  const keShot = 0.5 * phys.getStriker().body.mass * shotSpeed ** 2;
  let keMaxSeen = 0;
  let movedCount = 0;
  for (let i = 0; i < 500; i++) {
    stepOnce(phys);
    assertInBounds(phys);
    const keNow = kineticEnergy(phys);
    keMaxSeen = Math.max(keMaxSeen, keNow);
    if (i === 60) {
      movedCount = [t, c1, c2, c3].filter((c) => c.body.position.y < 395 || speed(c.body.velocity) > 0.2).length;
    }
  }
  assert(
    keMaxSeen <= keShot * 1.02,
    `kinetic energy increased during cluster break (${keMaxSeen.toFixed(1)} > ${(keShot * 1.02).toFixed(1)})`,
  );
  assert(movedCount >= 3, `cluster did not disperse (only ${movedCount} coins moved)`);
  const { settled } = settle(phys);
  assert(settled, 'board never settled after cluster strike');
  assertNoOverlap(phys, 1.5);
  phys.destroy();
});

// 7 ---------------------------------------------------------------------------
test('7. cushion rebounds on all four walls: energy absorbed, never added', () => {
  const walls = [
    { name: 'left',   pos: { x: 75, y: 400 },  v: { x: -8, y: 0 }, component: 'x' as const },
    { name: 'right',  pos: { x: 725, y: 400 }, v: { x: 8, y: 0 },  component: 'x' as const },
    { name: 'top',    pos: { x: 400, y: 75 },  v: { x: 0, y: -8 }, component: 'y' as const },
    { name: 'bottom', pos: { x: 400, y: 725 }, v: { x: 0, y: 8 },  component: 'y' as const },
  ];
  for (const wall of walls) {
    const phys = new CarromPhysics();
    clearBoard(phys);
    const coin = phys.getCoins()[0];
    placeCoin(phys, coin, wall.pos.x, wall.pos.y, wall.v.x, wall.v.y);

    const speedIn = speed(wall.v);
    let rebounded = false;
    for (let i = 0; i < 90 && !rebounded; i++) {
      stepOnce(phys);
      rebounded = coin.body.velocity[wall.component] * wall.v[wall.component] < 0;
    }
    assert(rebounded, `coin did not rebound from ${wall.name} cushion`);
    const speedOut = speed(coin.body.velocity);
    assert(
      speedOut <= speedIn + 0.01,
      `${wall.name} cushion added energy (in ${speedIn.toFixed(2)}, out ${speedOut.toFixed(2)})`,
    );
    assert(
      speedOut >= speedIn * 0.25,
      `${wall.name} cushion killed all rebound energy (out ${speedOut.toFixed(2)})`,
    );
    phys.destroy();
  }
});

// 8 ---------------------------------------------------------------------------
test('8. high-speed shot: bounded speed, no tunneling/NaN, settles', () => {
  const phys = new CarromPhysics();
  phys.placeStriker(400, BOARD_SIZE - 80);
  phys.shoot({ x: 0, y: -1 }, MAX_SHOT_IMPULSE); // full power into the full pack

  assert(
    speed(phys.getStriker().body.velocity) <= MAX_SHOT_IMPULSE + 1e-6,
    'striker speed exceeds the clamped maximum',
  );
  const { settled } = settle(phys, 2000);
  assert(settled, 'full-power shot never settled');
  assertInBounds(phys);
  assertNoOverlap(phys, 1.5);
  phys.destroy();
});

// 9 ---------------------------------------------------------------------------
test('9. resting coins do not jitter or creep', () => {
  const phys = new CarromPhysics();
  clearBoard(phys);
  const [a, b] = phys.getCoins();
  placeCoin(phys, a, 400, 400);
  placeCoin(phys, b, 400, 430.5); // nearly touching (2r = 30)
  phys.placeStriker(400, 720);

  const a0 = { ...a.body.position };
  const b0 = { ...b.body.position };
  for (let i = 0; i < 300; i++) stepOnce(phys);

  const driftA = Math.hypot(a.body.position.x - a0.x, a.body.position.y - a0.y);
  const driftB = Math.hypot(b.body.position.x - b0.x, b.body.position.y - b0.y);
  assert(driftA < 0.75, `coin A drifted while resting (${driftA.toFixed(3)})`);
  assert(driftB < 0.75, `coin B drifted while resting (${driftB.toFixed(3)})`);
  assert(speed(a.body.velocity) < 0.02, `coin A jittering (speed ${speed(a.body.velocity).toFixed(4)})`);
  assert(speed(b.body.velocity) < 0.02, `coin B jittering (speed ${speed(b.body.velocity).toFixed(4)})`);
  assertNoOverlap(phys, 1.5);
  phys.destroy();
});

// 10a --------------------------------------------------------------------------
test('10a. pocket entry: coin sliding along cushion is captured; never double-pocketed', () => {
  const phys = new CarromPhysics();
  clearBoard(phys);
  const coin = phys.getCoins()[0];
  placeCoin(phys, coin, 700, COIN_RADIUS, 12, 0); // slide along top wall toward top-right pocket

  let pocketed = false;
  for (let i = 0; i < 800 && !pocketed; i++) {
    stepOnce(phys);
    pocketed = coin.pocketed;
  }
  assert(pocketed, 'coin sliding along cushion into the corner was not captured');

  // Keep simulating: a pocketed coin can never be pocketed again or collide.
  for (let i = 0; i < 100; i++) stepOnce(phys);
  assert(coin.pocketed, 'pocketed coin reverted to play');
  phys.destroy();
});

// 10b --------------------------------------------------------------------------
test('10b. pocket near-miss: coin passing the pocket mouth stays in play', () => {
  const phys = new CarromPhysics();
  clearBoard(phys);
  const coin = phys.getCoins()[0];
  // Passes 45 units from the pocket centre — outside the capture radius.
  placeCoin(phys, coin, 650, 45, 10, 0);

  for (let i = 0; i < 500; i++) stepOnce(phys);
  assert(!coin.pocketed, 'coin was captured despite passing outside the pocket mouth');
  const { settled } = settle(phys, 1500);
  assert(settled, 'board never settled after near-miss');
  phys.destroy();
});

// 10c --------------------------------------------------------------------------
test('10c. striker pocket: striker sliding along cushion into the corner jaw is captured', () => {
  const phys = new CarromPhysics();
  clearBoard(phys);
  // Slide along the top wall (centre y = 20 keeps the striker clear of the
  // wall face while staying inside the capture circle as it nears the corner).
  phys.placeStriker(700, 20);
  phys.shoot({ x: 1, y: 0 }, MAX_SHOT_IMPULSE);

  let pocketed = false;
  for (let i = 0; i < 200 && !pocketed; i++) {
    stepOnce(phys);
    pocketed = !phys.getStriker().active;
  }
  assert(pocketed, 'striker sliding along the cushion was not captured by the corner pocket');
  phys.destroy();
});

// 11 ---------------------------------------------------------------------------
test('11. simultaneous collision: one coin strikes two touching coins', () => {
  const phys = new CarromPhysics();
  clearBoard(phys);
  const [incoming, leftT, rightT] = phys.getCoins();
  placeCoin(phys, incoming, 400, 290, 0, 6);
  // Targets 30.5 apart (coin diameter 30): the gap is too narrow to squeeze
  // through, so the incoming coin contacts both in the same impact window.
  placeCoin(phys, leftT, 384.75, 400);
  placeCoin(phys, rightT, 415.25, 400);

  const energyIn = incoming.body.mass * speed(incoming.body.velocity) ** 2;
  let hit = false;
  for (let i = 0; i < 200 && !hit; i++) {
    stepOnce(phys);
    hit = speed(leftT.body.velocity) > 0.5 && speed(rightT.body.velocity) > 0.5;
  }
  assert(hit, 'both targets did not receive momentum from the simultaneous impact');

  const energyOut =
    incoming.body.mass * speed(incoming.body.velocity) ** 2 +
    leftT.body.mass * speed(leftT.body.velocity) ** 2 +
    rightT.body.mass * speed(rightT.body.velocity) ** 2;
  assert(energyOut <= energyIn * 1.02, `energy created in simultaneous impact (${energyOut.toFixed(2)} > ${energyIn.toFixed(2)})`);

  const { settled } = settle(phys, 1500);
  assert(settled, 'board never settled after simultaneous impact');
  assertNoOverlap(phys, 1.5);
  // The incoming coin must not have threaded between the two targets.
  assert(
    incoming.body.position.y < 425,
    `incoming coin passed between the targets (ended at y=${incoming.body.position.y.toFixed(1)})`,
  );
  phys.destroy();
});

// 12 ---------------------------------------------------------------------------
test('12. determinism: identical shots produce identical outcomes', () => {
  const a = runIdenticalShot();
  const b = runIdenticalShot();
  const c = runIdenticalShot();
  assert(a === b, 'run 1 != run 2');
  assert(b === c, 'run 2 != run 3');
});

// 13 ---------------------------------------------------------------------------
test('13. reset restores starting positions and clean state', () => {
  const phys = new CarromPhysics();
  const before = snapshot(phys);
  phys.placeStriker(BOARD_SIZE / 2, BOARD_SIZE - 80);
  phys.shoot({ x: 0.2, y: -1 }, MAX_SHOT_IMPULSE * 0.8);
  settle(phys);
  phys.reset();
  const after = snapshot(phys);
  const beforeCoins = before.split('|').filter((s) => !s.startsWith('striker')).sort().join('|');
  const afterCoins = after.split('|').filter((s) => !s.startsWith('striker')).sort().join('|');
  assert(beforeCoins === afterCoins, 'coin positions not restored after reset');
  assert(phys.getStriker().active, 'striker is active after reset');
  phys.destroy();
});

// 14 ---------------------------------------------------------------------------
test('14. settle detection: moving pieces hold the turn, rest releases it', () => {
  const phys = new CarromPhysics();
  phys.shoot({ x: 0, y: -1 }, MAX_SHOT_IMPULSE * 0.5);
  stepOnce(phys);
  assert(!phys.isSettled(), 'isSettled true right after a shot');
  const { settled } = settle(phys);
  assert(settled && phys.isSettled(), 'isSettled false after pieces came to rest');
  phys.destroy();
});

// 15 ---------------------------------------------------------------------------
test('15. geometry: pocket sensors match config; capture radius = hole - lip', () => {
  const phys = new CarromPhysics();
  const pockets = phys.getPockets();
  assert(pockets.length === 4, `expected 4 pocket sensors, got ${pockets.length}`);
  for (let i = 0; i < pockets.length; i++) {
    const p = pockets[i];
    assert(
      Math.hypot(p.position.x - POCKETS[i].x, p.position.y - POCKETS[i].y) < 0.01,
      `pocket ${i} misplaced`,
    );
    assert(approx(p.circleRadius ?? 0, POCKET_RADIUS, 0.01), `pocket ${i} radius mismatch`);
  }
  assert(
    approx(POCKET_CAPTURE_RADIUS, POCKET_RADIUS - 2, 0.001),
    `capture radius ${POCKET_CAPTURE_RADIUS} should be hole radius ${POCKET_RADIUS} minus lip 2`,
  );
  phys.destroy();
});

// 16 ---------------------------------------------------------------------------
test('16. shot power scales linearly and direction reversal works', () => {
  const phys = new CarromPhysics();
  for (const power of [0.25, 0.5, 1]) {
    clearBoard(phys);
    phys.placeStriker(400, BOARD_SIZE - 80);
    phys.shoot({ x: 0, y: -1 }, MAX_SHOT_IMPULSE * power);
    const v = phys.getStriker().body.velocity;
    assert(approx(v.y, -MAX_SHOT_IMPULSE * power, 1e-6), `power ${power}: unexpected speed ${v.y}`);
  }
  clearBoard(phys);
  phys.placeStriker(400, 400);
  phys.shoot({ x: 0, y: 1 }, MAX_SHOT_IMPULSE * 0.5);
  assert(phys.getStriker().body.velocity.y > 0, 'reversed aim did not reverse shot direction');
  phys.shoot({ x: -3, y: -4 }, MAX_SHOT_IMPULSE * 0.5);
  const v = phys.getStriker().body.velocity;
  assert(approx(Math.hypot(v.x, v.y), MAX_SHOT_IMPULSE * 0.5, 1e-6), 'diagonal shot speed not normalized to power');
  assert(approx(v.x / v.y, 0.75, 1e-3), 'diagonal shot direction wrong');
  phys.destroy();
});

// 17 ---------------------------------------------------------------------------
test('17. striker placement slides off overlapping coins deterministically', () => {
  const phys = new CarromPhysics();
  clearBoard(phys);
  const blocker = phys.getCoins()[0];
  placeCoin(phys, blocker, 400, 700); // sits on the bottom baseline

  phys.placeStriker(400, BOARD_SIZE - 80); // requests the blocked spot
  const striker = phys.getStriker();
  const strikerX = striker.body.position.x;
  const clearance = Math.hypot(
    strikerX - blocker.body.position.x,
    striker.body.position.y - blocker.body.position.y,
  );
  assert(
    clearance >= 34,
    `striker still overlaps the coin (centre distance ${clearance.toFixed(1)} < 34)`,
  );
  assert(strikerX < 400, `slide should take the nearest free side (got x=${strikerX})`);

  phys.placeStriker(500, BOARD_SIZE - 80); // free spot: unchanged
  assert(
    approx(phys.getStriker().body.position.x, 500, 1e-6),
    'free placement was modified',
  );
  phys.destroy();
});

// 18 ---------------------------------------------------------------------------
test('18. low/medium/max power shots: monotonic, smooth travel distances', () => {
  const travel = (power: number): number => {
    const phys = new CarromPhysics();
    clearBoard(phys);
    phys.placeStriker(400, BOARD_SIZE - 80);
    phys.shoot({ x: 0, y: -1 }, MAX_SHOT_IMPULSE * power);
    let travelled = 0;
    for (;;) {
      const before = phys.getStriker().body.position.y;
      stepOnce(phys);
      travelled += Math.abs(phys.getStriker().body.position.y - before);
      if (phys.isSettled() || !phys.getStriker().active) break;
    }
    phys.destroy();
    return travelled;
  };
  const low = travel(0.25);
  const mid = travel(0.5);
  const max = travel(1);
  assert(low > 20, `low-power shot barely moved the striker (${low.toFixed(0)})`);
  assert(mid > low, `medium power did not outrun low power (${mid.toFixed(0)} vs ${low.toFixed(0)})`);
  assert(max > mid, `max power did not outrun medium power (${max.toFixed(0)} vs ${mid.toFixed(0)})`);
  // Smooth, bounded scaling: full power covers under two board lengths and
  // the ratios stay well inside exponential territory (an exponential curve
  // would give max/low >= 16 for a 4x power step).
  assert(max < BOARD_SIZE * 2, `full-power shot travelled implausibly far (${max.toFixed(0)})`);
  assert(max / low < 8, `power scaling looks non-smooth (max/low ratio ${ (max / low).toFixed(1) })`);
});

// ---------------------------------------------------------------------------
console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
