import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../src/physics.js';
import { createGame, applyShot, legalTargets } from '../src/rules.js';
import { newTrack, track, scored } from '../src/carom.js';

const poolShot = () => {
  const b = P.createRack('8ball');
  P.strike(b[0], { angle: 0.01, power: 7, spinX: 0.3, spinY: -0.2 });
  for (let i = 0; i < 900 && !P.allStopped(b); i++) P.step(b, 1 / 60);
  return JSON.stringify(b);
};
const onCarom = (fn) => { P.setTableKind('carom'); try { return fn(); } finally { P.setTableKind('pool'); } };
const at = (...p) => p.map(([x, z], id) => ({ id, pos: { x, z }, vel: { x: 0, z: 0 }, w: { x: 0, y: 0, z: 0 }, pocketed: false }));
const seeded = (s) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };

test('pool is bit-identical after a visit to the carom table', () => {
  const before = poolShot(), table = JSON.stringify(P.TABLE), r = P.BALL_R;
  P.setTableKind('carom');
  assert.equal(P.BALL_R, 0.03075);
  assert.equal(P.TABLE.L, 2.84);
  P.setTableKind('pool');
  assert.equal(P.BALL_R, r);
  assert.equal(JSON.stringify(P.TABLE), table);
  assert.equal(poolShot(), before);
});

test('nothing drops on a carom table, and a ball leaves it only over a rail', () => onCarom(() => {
  const rnd = seeded(5);
  for (let n = 0; n < 60; n++) {
    const b = P.createRack('3cushion'), gone = new Set();
    P.strike(b[0], { angle: rnd() * 6.3, power: 2 + rnd() * 7, spinX: rnd() * 1.4 - 0.7, spinY: rnd() * 1.4 - 0.7 });
    for (let i = 0; i < 3600 && !P.allStopped(b); i++) for (const e of P.step(b, 1 / 60)) { assert.notEqual(e.type, 'pocket'); if (e.type === 'off') gone.add(e.a); }
    assert.ok(P.allStopped(b), 'comes to rest');
    for (const x of b) assert.ok(gone.has(x.id) ? x.pocketed : !x.pocketed && Math.abs(x.pos.x) <= 1.42 - P.BALL_R + 1e-6 && Math.abs(x.pos.z) <= 0.71 - P.BALL_R + 1e-6, `ball ${x.id} at ${x.pos.x}, ${x.pos.z}`);
  }
}));

test('a firm stroke runs at least three and a half lengths of the table', () => onCarom(() => {
  const b = at([0, 0.3]);
  P.strike(b[0], { angle: 0, power: 5, spinX: 0, spinY: 0 });
  let way = 0, last = 0;
  for (let i = 0; i < 3600 && !P.allStopped(b); i++) { P.step(b, 1 / 120); way += Math.abs(b[0].pos.x - last); last = b[0].pos.x; }
  assert.ok(way > 3.5 * 2.84 && way < 9 * 2.84, `${way.toFixed(1)} m`);
}));

test('only cushions before the second ball count, creeping along a rail does not', () => {
  const t = newTrack(), c = (a, speed = 1) => ({ type: 'cushion', a, speed }), hit = (a, b) => ({ type: 'ball', a, b, speed: 1 });
  for (const e of [hit(0, 2), c(0), c(2), c(0, 0.02), c(0), hit(2, 0), c(0)]) track(t, e);
  assert.deepEqual(t, { contacts: [2], cushions: 3 });
  track(t, hit(1, 0)); track(t, c(0));
  assert.deepEqual(t, { contacts: [2, 1], cushions: 3 });
  assert.ok(scored(t)); assert.ok(scored(t, 2)); assert.ok(!scored(t, 1));
});

test('rules: points, runs, opening shot, winning', () => {
  let s = createGame('3cushion', 1, { target: 10 });
  assert.deepEqual(legalTargets(s), [2]);
  const good = { cueContacts: [2, 1], cushionsBeforeSecond: 3 };
  // red must be first on the opening stroke only
  assert.equal(applyShot(s, { cueContacts: [1, 2], cushionsBeforeSecond: 4 }).turn, 0);
  let o = applyShot(s, good);
  assert.deepEqual([o.turn, o.state.scores, o.state.run], [1, [0, 1], 1]);
  assert.deepEqual(legalTargets(o.state), [1, 2]);
  for (const miss of [{ cueContacts: [], cushionsBeforeSecond: 5 }, { cueContacts: [1], cushionsBeforeSecond: 5 }, { cueContacts: [1, 2], cushionsBeforeSecond: 2 }]) {
    const m = applyShot(o.state, miss);
    assert.deepEqual([m.turn, m.state.scores, m.state.run, m.state.innings, m.foul, m.ballInHand], [0, [0, 1], 0, [0, 1], null, false]);
  }
  s = o.state;
  for (let i = 0; i < 9; i++) { o = applyShot(s, { cueContacts: [1, 2], cushionsBeforeSecond: 3 + i }); s = o.state; }
  assert.deepEqual([o.winner, s.scores, s.best, s.innings], [1, [0, 10], [0, 10], [0, 1]]);
  assert.equal(createGame('3cushion', 0, { target: 7 }).target, 15);
  assert.deepEqual(JSON.parse(JSON.stringify(s)), s);
});
