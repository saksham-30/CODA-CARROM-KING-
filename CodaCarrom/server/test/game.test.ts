/**
 * Authoritative engine tests for the multiplayer GameEngine.
 *
 * Run with:  npm test -w codacarrom-server   (or npx tsx server/test/game.test.ts)
 *
 * Covers:
 *  A. Two clients observe the identical authoritative state after a shot.
 *  B. Striker-pocket regression: after the striker is pocketed, the next
 *     strike must physically move the striker (guards against the ghost
 *     body bug where the striker was never re-added to the world).
 *  C. Determinism: two fresh engines with identical inputs end identically.
 *  D. Sanity: no NaN anywhere in broadcast state after a full exchange.
 *  E. Leave/rejoin lifecycle: a match that collapses and refills starts
 *     coherent (teams by join order, scores reset, re-racked board,
 *     striker on the white baseline) and shots physically reach the pack.
 */
import { GameEngine } from '../src/game/GameEngine.js';
import { BASELINE_BOTTOM, BOARD, PHYSICS } from 'codacarrom-shared';
import type { GameState } from 'codacarrom-shared';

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

/** Strip the per-client field so two clients' states can be compared. */
function sharedState(state: GameState): Omit<GameState, 'localPlayerId'> {
  const { localPlayerId: _ignored, ...rest } = state;
  return rest;
}

function assertNoNaN(state: GameState): void {
  const pts: Array<[string, { x: number; y: number }]> = [
    ['striker', state.striker.position],
    ...state.pieces.map((p) => [p.id, p.position] as [string, { x: number; y: number }]),
  ];
  for (const [label, p] of pts) {
    assert(
      Number.isFinite(p.x) && Number.isFinite(p.y),
      `${label} has NaN/Infinity position (${p.x}, ${p.y})`,
    );
  }
}

function cornerDistance(pos: { x: number; y: number }, corner: { x: number; y: number }): number {
  return Math.hypot(pos.x - corner.x, pos.y - corner.y);
}

/** Drive the incremental server API exactly as a room's physics timer does. */
function finishShot(engine: GameEngine): void {
  assert(engine.getState().phase === 'simulating', 'accepted strike should enter simulation');
  for (let step = 0; step < PHYSICS.maxSettleSteps; step++) {
    if (engine.getState().phase !== 'simulating') return;
    engine.advanceSimulation();
  }
  assert(engine.getState().phase !== 'simulating', 'shot exceeded the simulation safety cap');
}

// A ---------------------------------------------------------------------------
test('A. both clients receive identical authoritative state after a shot', () => {
  const engine = new GameEngine();
  const a = engine.addPlayer('A', 'Alice');
  const b = engine.addPlayer('B', 'Bob');
  assert(a !== null && b !== null, 'failed to add two players');
  assert(engine.getState('A').phase === 'aiming', 'game should start once two players joined');

  // Alice shoots a safe shot wide of the pack (turn passes deterministically).
  engine.applyStrike('A', { direction: { x: 0.989, y: -0.148 }, power: 0.7, strikerX: 400 });
  finishShot(engine);
  assertNoNaN(engine.getState('A'));

  const sa = sharedState(engine.getState('A'));
  const sb = sharedState(engine.getState('B'));
  assert(
    JSON.stringify(sa) === JSON.stringify(sb),
    'clients A and B received different board state after the shot',
  );
  assert(sa.currentPlayerId === 'B', `turn should have passed to B (got ${sa.currentPlayerId})`);
  assert(sa.phase === 'aiming', `phase should be aiming after resolution (got ${sa.phase})`);
});

// B ---------------------------------------------------------------------------
test('B. striker-pocket regression: next strike physically moves the striker', () => {
  const engine = new GameEngine();
  engine.addPlayer('A', 'Alice');
  engine.addPlayer('B', 'Bob');

  // 1. Alice shoots wide — deterministic turn pass to Bob.
  engine.applyStrike('A', { direction: { x: 0.989, y: -0.148 }, power: 0.7, strikerX: 400 });
  finishShot(engine);
  assert(engine.getState('A').currentPlayerId === 'B', 'turn should be B after a miss');

  // 2. Bob slides the striker along the top cushion into the top-right
  //    pocket (path verified to clear the coin pack and stay inside the
  //    capture circle before any cushion contact ends the slide).
  const dir = { x: 0.939, y: -0.344 };
  engine.applyStrike('B', { direction: dir, power: 1, strikerX: 620 });
  finishShot(engine);
  const afterPocket = engine.getState('A');
  const corner = BOARD.pockets[1]; // top-right (800, 0)
  const dist = cornerDistance(afterPocket.striker.position, corner);
  assert(dist < 40, `striker did not reach the pocket mouth (dist ${dist.toFixed(1)})`);
  assert(afterPocket.striker.active, 'striker should be restored for the next turn');
  assert(afterPocket.currentPlayerId === 'A', 'pocketing the striker is a foul: turn returns to A');

  // 3. THE REGRESSION: Alice's next strike must move the striker. Before the
  //    restoreStriker fix the body was never re-added to the physics world,
  //    so this shot was a ghost — the striker never moved and nothing
  //    collided.
  const coinsBefore = afterPocket.pieces.map((p) => Math.hypot(p.position.x - 400, p.position.y - 400));
  engine.applyStrike('A', { direction: { x: 0, y: -1 }, power: 0.6, strikerX: 400 });
  finishShot(engine);
  const after = engine.getState('A');
  assertNoNaN(after);
  assert(
    after.striker.position.y < BASELINE_BOTTOM - 5,
    `striker never moved off the baseline (y=${after.striker.position.y}) — ghost striker`,
  );
  const coinsAfter = after.pieces.map((p) => Math.hypot(p.position.x - 400, p.position.y - 400));
  const moved = coinsAfter.filter((d, i) => Math.abs(d - coinsBefore[i]) > 1).length;
  assert(moved >= 2, `striker collided with nothing (${moved} coins moved) — ghost shot`);
  assert(after.phase === 'aiming', `phase should be aiming after resolution (got ${after.phase})`);
});

// C ---------------------------------------------------------------------------
test('C. determinism: identical inputs on fresh engines end identically', () => {
  const run = (): Omit<GameState, 'localPlayerId'> => {
    const engine = new GameEngine();
    engine.addPlayer('P1', 'One');
    engine.addPlayer('P2', 'Two');
    engine.applyStrike('P1', { direction: { x: 0.989, y: -0.148 }, power: 0.7, strikerX: 400 });
    finishShot(engine);
    engine.applyStrike('P2', { direction: { x: 0, y: 1 }, power: 0.6, strikerX: 380 });
    finishShot(engine);
    engine.applyStrike('P1', { direction: { x: 0, y: -1 }, power: 0.9, strikerX: 420 });
    finishShot(engine);
    return sharedState(engine.getState('P1'));
  };
  const a = JSON.stringify(run());
  const b = JSON.stringify(run());
  assert(a === b, 'identical shot sequences produced different final states');
});

// D ---------------------------------------------------------------------------
test('D. no NaN in any broadcast state through a full exchange', () => {
  const engine = new GameEngine();
  engine.addPlayer('P1', 'One');
  engine.addPlayer('P2', 'Two');
  const shots = [
    { player: 'P1', input: { direction: { x: 0, y: -1 }, power: 1, strikerX: 400 } },
    { player: 'P2', input: { direction: { x: 0, y: 1 }, power: 1, strikerX: 400 } },
    { player: 'P1', input: { direction: { x: 0.7, y: -0.7 }, power: 1, strikerX: 150 } },
    { player: 'P2', input: { direction: { x: -0.7, y: 0.7 }, power: 1, strikerX: 650 } },
  ];
  let resolved = 0;
  for (const shot of shots) {
    const state = engine.getState('P1');
    if (state.phase !== 'aiming' || state.currentPlayerId !== shot.player) continue;
    engine.applyStrike(shot.player, shot.input);
    finishShot(engine);
    assertNoNaN(engine.getState(shot.player));
    resolved++;
  }
  assert(resolved >= 2, `too few shots resolved (${resolved}) — turn logic broken`);
});

// E ---------------------------------------------------------------------------
test('E. leave/rejoin starts a coherent match (teams, turn, striker, board)', () => {
  const engine = new GameEngine();
  engine.addPlayer('P1', 'One');
  engine.addPlayer('P2', 'Two');
  assert(engine.getState().phase === 'aiming', 'match starts in aiming phase');

  // P1 disconnects; P2 remains, then P3 takes the freed slot.
  engine.removePlayer('P1');
  const waiting = engine.getState();
  assert(waiting.phase === 'waiting', 'room returns to waiting after match collapse');
  assert(waiting.players.length === 1 && waiting.players[0].id === 'P2', 'remaining player kept');

  engine.addPlayer('P3', 'Three');
  const fresh = engine.getState();
  assert(fresh.phase === 'aiming', 'new match begins when the slot is refilled');
  assert(
    fresh.players.map((p) => p.team).join(',') === 'white,black',
    `teams must follow join order (got ${fresh.players.map((p) => p.team).join(',')})`,
  );
  assert(fresh.players.every((p) => p.score === 0 && p.pocketed === 0), 'scores reset for the new match');
  assert(fresh.currentPlayerId === 'P2', 'first remaining player leads the new match');
  assert(
    Math.abs(fresh.striker.position.x - BOARD.size / 2) < 0.01 &&
      Math.abs(fresh.striker.position.y - BASELINE_BOTTOM) < 0.01,
    `striker re-placed on white baseline (got ${fresh.striker.position.x.toFixed(0)},${fresh.striker.position.y.toFixed(0)})`,
  );
  assert(fresh.pieces.length === 19 && fresh.pieces.every((p) => !p.pocketed), 'board re-racked for the new match');

  // The leading player's strike must physically reach the pack: the striker
  // is placed on THEIR baseline and the shot travels through the centre.
  const before = JSON.stringify(fresh.pieces.map((p) => [p.position.x, p.position.y]));
  engine.applyStrike('P2', { direction: { x: 0, y: -1 }, power: 0.8, strikerX: 400 });
  finishShot(engine);
  const after = engine.getState();
  const afterStr = JSON.stringify(after.pieces.map((p) => [p.position.x, p.position.y]));
  assert(afterStr !== before, 'strike after rejoin moved the coins (no dead shot)');
  assertNoNaN(after);
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
