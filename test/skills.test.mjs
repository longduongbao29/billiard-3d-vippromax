import test from 'node:test';
import assert from 'node:assert/strict';
import { createState, canUse, use, cancel, free, gain, playStroke, charges, blow, attract, explode, wobble, preview, ENERGY_MAX } from '../src/skills-core.js';
import { TABLE, BALL_R, step, allStopped, setBlockedPocket, setGuardedPocket, strike, cloneBalls, createRack, TICK, predictPath } from '../src/physics.js';
import { createKeys, canBind } from '../src/keys.js';

const ball = (id, x, z, vx = 0, vz = 0) => ({ id, pos: { x, z }, vel: { x: vx, z: vz }, w: { x: vz / BALL_R, y: 0, z: -vx / BALL_R }, pocketed: false });
const run = (balls, force) => { const ev = []; for (let t = 0; t < 40 && !allStopped(balls); t += 1 / 60) { force?.(balls, 1 / 60, t); ev.push(...step(balls, 1 / 60)); } return ev; };

test('energy: held back when armed, paid by the one who armed it when the stroke is played, free to cancel', () => {
  const s = createState();
  assert.equal(use(s, 0, 'hand', 2), false, 'nobody starts with enough for a hand');
  gain(s, 0, 20);
  assert.equal(s.energy[0], ENERGY_MAX);
  assert.ok(use(s, 0, 'hand', 2));
  assert.equal(s.energy[0], ENERGY_MAX, 'arming costs nothing yet');
  assert.equal(free(s, 0), ENERGY_MAX - 2);
  assert.equal(s.next[1].hand, 2); assert.equal(s.next[0].hand, null);
  assert.equal(use(s, 0, 'hand', 3), false, 'one of a kind');
  assert.ok(cancel(s, 0, 'hand'));
  assert.equal(cancel(s, 0, 'hand'), false);
  assert.equal(s.energy[0], ENERGY_MAX); assert.equal(s.next[1].hand, null);
  assert.equal(cancel(s, 1, 'hand'), false, 'only one\'s own');
  assert.ok(use(s, 0, 'hand', 0), 'pocket 0 is a pocket'); assert.ok(use(s, 0, 'blast'));
  assert.equal(use(s, 0, 'magnet', 9), false, 'no such pocket');
  assert.equal(canUse(s, 0, 'magnet'), false, 'what is held cannot be spent twice');
  assert.equal(playStroke(s, 0).blast, true);
  assert.equal(s.energy[0], ENERGY_MAX - 3, 'the hand waits for the opponent');
  const e = s.energy[1];
  assert.equal(playStroke(s, 1).hand, 0);
  assert.equal(s.energy[0], ENERGY_MAX - 5); assert.equal(s.energy[1], e);
  assert.equal(s.next[1].hand, null);
});

test('only plain pots charge; at most two gusts per stroke', () => {
  const s = createState(); gain(s, 0, 20);
  assert.ok(charges(s, 0, playStroke(s, 0)));
  use(s, 0, 'sight'); assert.ok(!charges(s, 0, playStroke(s, 0)));
  use(s, 0, 'shake'); const live = playStroke(s, 1);
  assert.ok(charges(s, 1, live), 'being hindered does not count as help');
  assert.ok(use(s, 0, 'wind')); assert.ok(!charges(s, 0, live)); assert.ok(use(s, 0, 'wind')); assert.equal(use(s, 0, 'wind'), false);
  playStroke(s, 0); assert.equal(s.winds[0], 0);
});

test('a covered pocket takes no ball, from any direction and speed; the others still do', () => {
  try {
    for (let i = 0; i < TABLE.pockets.length; i++) {
      const p = TABLE.pockets[i];
      for (const v of [0.4, 2, 8]) for (const off of [-0.03, 0, 0.03]) {
        const from = { x: p.x * 0.5, z: p.z * 0.4 }, d = Math.hypot(p.x - from.x, p.z - from.z), ux = (p.x - from.x) / d, uz = (p.z - from.z) / d;
        const mk = () => [ball(0, from.x - uz * off, from.z + ux * off, ux * v, uz * v)];
        setBlockedPocket(i);
        const b = mk(), ev = run(b);
        assert.ok(!ev.some((e) => e.type === 'pocket' && e.pocket === i), `pocket ${i} v ${v}`);
        if (!b[0].pocketed) assert.ok(Math.abs(b[0].pos.x) <= TABLE.L / 2 && Math.abs(b[0].pos.z) <= TABLE.W / 2 + 0.03, 'still on the table');
        setBlockedPocket(-1);
        if (off === 0 && v < 5) assert.ok(run(mk()).some((e) => e.type === 'pocket' && e.pocket === i), `open pocket ${i} v ${v}`);
      }
    }
  } finally { setBlockedPocket(-1); }
});

test('the aiming line knows about the hand', () => {
  const p = TABLE.pockets[2], b = [ball(0, 0.4, 0)], shot = { angle: Math.atan2(p.z, p.x - 0.4), power: 2, spinX: 0, spinY: 0 };
  assert.ok(predictPath(b, shot).scratch);
  try { setBlockedPocket(2); assert.ok(!predictPath(b, shot).scratch); } finally { setBlockedPocket(-1); }
});

test('wind bends a rolling ball and leaves resting ones alone', () => {
  const still = [ball(0, -0.5, 0, 1, 0), ball(1, 0, 0.3)];
  blow(still, { x: 0, z: 0.2, dx: 0, dz: 1 }, 0.05);
  assert.deepEqual(still[1].vel, { x: 0, z: 0 });
  const a = [ball(0, -0.6, 0, 1, 0)], b = [ball(0, -0.6, 0, 1, 0)];
  run(a); run(b, (l, dt, t) => { if (t < 0.35) blow(l, { x: -0.5, z: 0, dx: 0, dz: 1 }, dt); });
  assert.ok(b[0].pos.z - a[0].pos.z > 0.1);
});

test('the magnet turns a near miss into a pot, but never pulls the cue ball', () => {
  // runs along the rail towards the side pocket's far jaw
  const mk = (id) => [ball(id, -0.35, -TABLE.W / 2 + 0.09, 0.42, 0)];
  assert.ok(!run(mk(3)).some((e) => e.type === 'pocket'));
  assert.ok(run(mk(3), (l, dt) => attract(l, 1, dt)).some((e) => e.type === 'pocket' && e.pocket === 1));
  assert.ok(!run(mk(0), (l, dt) => attract(l, 1, dt)).some((e) => e.type === 'pocket'));
});

test('a blast scatters the balls around it, not the cue ball', () => {
  const l = [ball(0, 0, 0), ball(1, 0.06, 0), ball(2, 0.2, 0), ball(3, 0.9, 0)];
  explode(l, 0, 0);
  assert.equal(l[0].vel.x, 0);
  assert.ok(l[1].vel.x > l[2].vel.x && l[2].vel.x > 0);
  assert.equal(l[3].vel.x, 0);
  for (let t = 0; t < 10; t += 0.1) assert.ok(Math.abs(wobble(t)) < 0.03);
});

test('keys: swap on conflict, survive a restart, refuse system keys and damaged storage', () => {
  const store = new Map(), storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const k = createKeys(storage);
  assert.equal(k.action({ code: 'Numpad3' }), 'cam3');
  assert.equal(k.bind('shoot', 'KeyW'), 'spinUp');
  assert.equal(k.action({ code: 'KeyW' }), 'shoot');
  assert.equal(k.action({ code: 'Enter' }), 'spinUp');
  assert.equal(k.bind('shoot', 'Escape'), false);
  assert.equal(canBind('F11'), false);
  assert.equal(createKeys(storage).action({ code: 'KeyW' }), 'shoot');
  storage.setItem('bt.keys', '{"shoot":"Space"}');
  assert.equal(createKeys(storage).action({ code: 'Space' }), 'charge', 'a clash falls back to the defaults');
  k.reset();
  assert.ok(k.isDefault());
});

test('a guarded pocket holds back the cue ball only', () => {
  try {
    for (let i = 0; i < TABLE.pockets.length; i++) {
      setGuardedPocket(i);
      const p = TABLE.pockets[i], d = Math.hypot(p.x, p.z) * 0.5, ux = p.x * 0.5 / d, uz = p.z * 0.5 / d;
      const goes = (id) => run([ball(id, p.x * 0.5, p.z * 0.5, ux * 2, uz * 2)]).some((e) => e.type === 'pocket' && e.pocket === i);
      assert.equal(goes(0), false, `cue ball, pocket ${i}`); assert.equal(goes(3), true, `ball 3, pocket ${i}`);
    }
  } finally { setGuardedPocket(-1); }
});

test('the shown paths are the ones the balls take, with a magnet and a blast in force too', () => {
  for (const [armed, power] of [[{ magnet: null, blast: false }, 6], [{ magnet: 5, blast: false }, 3], [{ magnet: 5, blast: true }, 3]]) {
    const rack = createRack('8ball'), shot = { angle: 0.02, power, spinX: 0, spinY: 0.2 }, balls = cloneBalls(rack);
    const shown = predictPath(rack, shot, { maxTime: 30, ...preview(armed) });
    const hooks = preview(armed);
    strike(balls.find((b) => b.id === 0), shot);
    for (let t = 0; t < 30 && !allStopped(balls); t += TICK) { hooks.before?.(balls, TICK); const ev = step(balls, TICK); hooks.after?.(ev, balls); }
    assert.ok(Object.keys(shown.paths).length > 8, 'the whole table, not the cue ball alone');
    for (const b of balls) if (!b.pocketed && shown.paths[b.id]) { const e = shown.paths[b.id].at(-1); assert.ok(Math.hypot(e.x - b.pos.x, e.z - b.pos.z) < 1e-3, `ball ${b.id} ${JSON.stringify(armed)}`); }
  }
});
