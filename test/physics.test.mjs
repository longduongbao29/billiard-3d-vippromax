import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BALL_R as R, BALL_MASS as M, TABLE, SQUIRT, createRack, cloneBalls, strike, step, allStopped, predictPath,
} from '../src/physics.js';

const DEG = 180 / Math.PI;
const mk = (list) => {
  const balls = createRack('empty');
  const cue = balls[0];
  const out = [cue];
  for (const o of list) {
    if (o.id === 0) { cue.pos.x = o.x; cue.pos.z = o.z; continue; }
    out.push({ id: o.id, pos: { x: o.x, z: o.z }, vel: { x: 0, z: 0 }, w: { x: 0, y: 0, z: 0 }, pocketed: false });
  }
  return out;
};
const byId = (balls, id) => balls.find((b) => b.id === id);
const ang = (v) => Math.atan2(v.z, v.x);
const angBetween = (a, b) => {
  const c = (a.x * b.x + a.z * b.z) / (Math.hypot(a.x, a.z) * Math.hypot(b.x, b.z));
  return Math.acos(Math.max(-1, Math.min(1, c))) * DEG;
};
const energy = (balls) => {
  let e = 0;
  for (const b of balls) {
    if (b.pocketed) continue;
    e += 0.5 * M * (b.vel.x ** 2 + b.vel.z ** 2) + 0.5 * (0.4 * M * R * R) * (b.w.x ** 2 + b.w.y ** 2 + b.w.z ** 2);
  }
  return e;
};
// Run in small dt until predicate(events) returns truthy; returns {t, events}
function runUntil(balls, pred, maxT = 10, dt = 0.001) {
  const all = [];
  for (let t = 0; t < maxT; t += dt) {
    const ev = step(balls, dt);
    all.push(...ev);
    if (pred(ev, t)) return { t, events: all };
  }
  return { t: maxT, events: all };
}
// Geometry for a cut shot: object at origin-ish O, shot dir angle 0 (+x), line of centres at +cut from d.
function cutSetup(cutDeg, D = 0.03, O = { x: 0, z: 0 }) {
  const c = cutDeg / DEG;
  const n = { x: Math.cos(c), z: Math.sin(c) };         // cue -> object at contact
  const ghost = { x: O.x - 2 * R * n.x, z: O.z - 2 * R * n.z };
  return { start: { x: ghost.x - D, z: ghost.z }, O, ghost, n };
}

test('rack has right counts and no overlaps', () => {
  for (const [type, count] of [['8ball', 16], ['9ball', 10], ['empty', 1]]) {
    const balls = createRack(type);
    assert.equal(balls.length, count);
    assert.equal(new Set(balls.map((b) => b.id)).size, count);
    for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++) {
      const d = Math.hypot(balls[i].pos.x - balls[j].pos.x, balls[i].pos.z - balls[j].pos.z);
      assert.ok(d >= 2 * R, `${type} overlap ${balls[i].id}-${balls[j].id} d=${d}`);
    }
    assert.equal(balls[0].pos.x, -TABLE.L / 4);
  }
  const r8 = createRack('8ball');
  const b8 = byId(r8, 8), b1 = byId(r8, 1);
  assert.ok(Math.abs(b1.pos.x - TABLE.L / 4) < 1e-9 && b1.pos.z === 0);
  assert.ok(Math.abs(b8.pos.z) < 1e-9);           // 8 in the middle of the rack
  const r9 = createRack('9ball');
  assert.ok(Math.abs(byId(r9, 9).pos.z) < 1e-9);
  assert.ok(Math.abs(byId(r9, 1).pos.x - TABLE.L / 4) < 1e-9);
});

test('strike sets velocity and spin with documented signs', () => {
  const b = createRack('empty')[0];
  strike(b, { angle: 0, power: 2, spinX: 0, spinY: 0.8 });
  assert.ok(Math.abs(b.vel.x - 2) < 1e-12 && Math.abs(b.vel.z) < 1e-12);
  // spinY = 0.8 is exactly natural roll: w.z = -v/R
  assert.ok(Math.abs(b.w.z + 2 / R) < 1e-9 && Math.abs(b.w.x) < 1e-9 && b.w.y === 0);
  strike(b, { angle: 0, power: 2, spinX: 1, spinY: 0 });
  assert.ok(b.w.y > 0);                            // right english: CCW seen from above (see physics.js header)
  assert.ok(Math.abs(b.w.y - 5 * 2 * (0.5 * R) / (2 * R * R)) < 1e-9);
  if (SQUIRT) assert.ok(b.vel.z < 0 && Math.abs(Math.atan2(b.vel.z, b.vel.x) * DEG) < 1.01); // squirts left (-z when facing +x... right=+z)
  strike(b, { angle: 0, power: 2, spinX: 0, spinY: -1 });
  assert.ok(b.w.z > 0);                            // backspin
});

test('straight shot pockets object ball in corner', () => {
  const u = { x: 0.8, z: 0.6 };
  const P = TABLE.pockets[5];
  const O = { x: P.x - 0.5 * u.x, z: P.z - 0.5 * u.z };
  const start = { x: O.x - (2 * R + 0.4) * u.x, z: O.z - (2 * R + 0.4) * u.z };
  const balls = mk([{ id: 0, ...start }, { id: 7, ...O }]);
  strike(balls[0], { angle: Math.atan2(u.z, u.x), power: 2.5, spinX: 0, spinY: 0.2 });
  const { events } = runUntil(balls, () => byId(balls, 7).pocketed, 6);
  const pk = events.find((e) => e.type === 'pocket');
  assert.ok(pk, 'object ball pocketed');
  assert.equal(pk.a, 7);
  assert.equal(pk.pocket, 5);
  assert.deepEqual([byId(balls, 7).vel.x, byId(balls, 7).vel.z], [0, 0]);
});

test('pocket event with correct index for each of the 6 pockets', () => {
  TABLE.pockets.forEach((P, idx) => {
    const dist = 0.45;
    // approach perpendicular for side pockets, along the diagonal for corners
    let u;
    if (P.name.startsWith('side')) u = { x: 0, z: Math.sign(P.z) };
    else u = { x: Math.sign(P.x) * 0.8, z: Math.sign(P.z) * 0.6 };
    const start = { x: (P.name.startsWith('side') ? 0 : P.x) - u.x * dist, z: (P.name.startsWith('side') ? Math.sign(P.z) * TABLE.W / 2 : P.z) - u.z * dist };
    const balls = mk([{ id: 0, ...start }]);
    strike(balls[0], { angle: Math.atan2(u.z, u.x), power: 2, spinX: 0, spinY: 0.3 });
    const { events } = runUntil(balls, () => balls[0].pocketed, 5);
    const pk = events.filter((e) => e.type === 'pocket');
    assert.equal(pk.length, 1, `pocket ${idx} event count`);
    assert.equal(pk[0].pocket, idx, `pocket ${idx} index`);
    assert.equal(pk[0].a, 0);
    assert.ok(allStopped(balls));
  });
});

test('stun shot on a cut: cue ball leaves ~90 deg to object ball path', () => {
  for (const cut of [30, 40, 50, 60]) {
    const s = cutSetup(cut);
    const balls = mk([{ id: 0, ...s.start }, { id: 5, ...s.O }]);
    strike(balls[0], { angle: 0, power: 3, spinX: 0, spinY: 0 });
    runUntil(balls, (ev) => ev.some((e) => e.type === 'ball'), 2);
    step(balls, 0.004);
    const cue = balls[0], obj = byId(balls, 5);
    const between = angBetween(cue.vel, obj.vel);
    assert.ok(Math.abs(between - 90) <= 5, `cut ${cut}: angle ${between.toFixed(2)}`);
    // object ball goes close to line of centres
    assert.ok(Math.abs(ang(obj.vel) * DEG - cut) < 4, `object dir ${ang(obj.vel) * DEG} vs cut ${cut}`);
  }
});

test('rolling cue ball, half-ball hit: deflects ~30 deg once rolling again', () => {
  const s = cutSetup(30, 0.6);                                // 30 deg cut == half-ball overlap
  const balls = mk([{ id: 0, ...s.start }, { id: 5, ...s.O }]);
  strike(balls[0], { angle: 0, power: 3, spinX: 0, spinY: 0.8 });   // 0.8 = natural roll
  runUntil(balls, (ev) => ev.some((e) => e.type === 'ball'), 2);
  const cue = balls[0];
  // wait until slip is gone (rolling again), well before the first cushion
  runUntil(balls, () => Math.hypot(cue.vel.x + R * cue.w.z, cue.vel.z - R * cue.w.x) < 1e-6, 2);
  const a = ang(cue.vel) * DEG;
  assert.ok(Math.abs(a - 30) <= 7 || Math.abs(Math.abs(a) - 30) <= 7, `deflection ${a.toFixed(2)} deg`);
  assert.ok(Math.abs(a) > 23 && Math.abs(a) < 37);
  // sign: cue deflects to the opposite side of the object ball's line (object went +z)
  assert.ok(a < 0, 'cue goes to the other side than the object');
  console.log('  half-ball rolling deflection:', a.toFixed(2), 'deg');
});

test('draw comes back, follow continues forward', () => {
  const run = (spinY, gap = 0.6) => {
    const balls = mk([{ id: 0, x: -0.4 - 2 * R - gap, z: 0 }, { id: 5, x: -0.4, z: 0 }]);
    strike(balls[0], { angle: 0, power: 3, spinX: 0, spinY });
    const { t } = runUntil(balls, (ev) => ev.some((e) => e.type === 'ball'), 2);
    const impactX = balls[0].pos.x;
    let minX = Infinity, maxX = -Infinity;
    for (let i = 0; i < 100; i++) {
      step(balls, 0.01);
      minX = Math.min(minX, balls[0].pos.x); maxX = Math.max(maxX, balls[0].pos.x);
    }
    return { impactX, minX, maxX, t };
  };
  const draw = run(-1);
  assert.ok(draw.minX < draw.impactX - 0.1, `draw: impact ${draw.impactX}, min ${draw.minX}`);
  const follow = run(1);
  assert.ok(follow.maxX > follow.impactX + 0.15, `follow: impact ${follow.impactX}, max ${follow.maxX}`);
  const stun = run(0, 0.03);   // stun needs a short gap: over a long slide the ball picks up natural roll
  assert.ok(stun.maxX - stun.impactX < 0.1 && stun.impactX - stun.minX < 0.1, 'stun stays near ' + JSON.stringify(stun));
});

// Shoot at the south cushion, return {inAngle, outAngle, wBefore, wAfter} (angles from normal, signed)
function cushionTest(spinX) {
  const balls = mk([{ id: 0, x: -0.3, z: -0.2 }]);
  strike(balls[0], { angle: Math.PI / 4, power: 2, spinX, spinY: 0.8 });
  const cue = balls[0];
  let prev;
  for (let i = 0; i < 20000; i++) {
    prev = { vel: { ...cue.vel }, wy: cue.w.y };
    const ev = step(balls, 0.0005);
    if (ev.some((e) => e.type === 'cushion')) {
      const inA = Math.atan2(prev.vel.x, prev.vel.z) * DEG;        // angle from the -z normal; + = moving toward +x
      const outA = Math.atan2(cue.vel.x, -cue.vel.z) * DEG;
      return { inA, outA, wBefore: prev.wy, wAfter: cue.w.y, speedIn: Math.hypot(prev.vel.x, prev.vel.z), speedOut: Math.hypot(cue.vel.x, cue.vel.z) };
    }
  }
  throw new Error('no cushion hit');
}

test('cushion: angle in ~ angle out without spin; english changes rebound', () => {
  const none = cushionTest(0);
  assert.ok(Math.abs(none.outA - none.inA) < 4, `none: in ${none.inA.toFixed(2)} out ${none.outA.toFixed(2)}`);
  assert.ok(none.speedOut < none.speedIn);
  const r = cushionTest(1), l = cushionTest(-1);
  const dr = r.outA - r.inA, dl = l.outA - l.inA, d0 = none.outA - none.inA;
  console.log(`  cushion in/out: none ${none.inA.toFixed(1)}/${none.outA.toFixed(1)}  right ${r.inA.toFixed(1)}/${r.outA.toFixed(1)}  left ${l.inA.toFixed(1)}/${l.outA.toFixed(1)}`);
  assert.ok(Math.abs(dr - dl) > 6, `english differences ${dr.toFixed(1)} vs ${dl.toFixed(1)}`);
  assert.ok(dr * dl < 0 || Math.abs(dr - d0) > 3 && Math.abs(dl - d0) > 3, 'opposite english deflects to opposite sides of the no-spin rebound');
  assert.ok((dr - d0) * (dl - d0) < 0);
  assert.ok(Math.abs(r.wAfter) < Math.abs(r.wBefore) && Math.abs(l.wAfter) < Math.abs(l.wBefore), 'cushion reduces w.y');
});

test('rolling ball stops in finite time; stopped balls are exactly zero', () => {
  for (const [power, spinY] of [[0.5, 0.8], [0.3, 0], [1.5, -0.5]]) {
    const balls = mk([{ id: 0, x: -0.5, z: 0.1 }, { id: 3, x: 0.7, z: -0.3 }]);
    strike(balls[0], { angle: 0.3, power, spinX: 0.4, spinY });
    let t = 0;
    while (!allStopped(balls) && t < 60) { step(balls, 1 / 60); t += 1 / 60; }
    assert.ok(allStopped(balls), `stopped (${power},${spinY}) after ${t.toFixed(1)}s`);
    for (const b of balls) {
      assert.equal(b.vel.x, 0); assert.equal(b.vel.z, 0);
      assert.equal(b.w.x, 0); assert.equal(b.w.y, 0); assert.equal(b.w.z, 0);
    }
  }
  // exact sliding -> rolling transition (no jitter): after the transition slip stays 0
  const balls = mk([{ id: 0, x: -1, z: 0 }]);
  strike(balls[0], { angle: 0, power: 2, spinX: 0, spinY: 0 });
  for (let i = 0; i < 30; i++) step(balls, 1 / 60);        // 0.5 s > slide time 0.29 s
  const c = balls[0];
  assert.ok(Math.hypot(c.vel.x + R * c.w.z, c.vel.z - R * c.w.x) < 1e-9);
  // classic result: stun shot ends rolling at 5/7 of the initial speed (minus tiny rolling decel)
  const t5 = (2 / 7) * 2 / (0.2 * 9.81);
  assert.ok(Math.abs(c.vel.x - (5 / 7 * 2 - 0.098 * (0.5 - t5))) < 0.01, `speed ${c.vel.x}`);
});

test('a ball driven hard into a rail climbs over it; backspin and glancing hits keep it on the table', () => {
  const run = (angle, power, spinY = 0) => {
    const balls = mk([{ id: 0, x: -0.6, z: 0 }]), ev = [];
    strike(balls[0], { angle, power, spinX: 0, spinY });
    for (let i = 0; i < 9; i++) ev.push(...step(balls, 1 / 60));
    const off = ev.filter((e) => e.type === 'off');
    if (off.length) { assert.equal(off.length, 1); assert.ok(balls[0].pocketed && off[0].vz > 0 && off[0].speed > 3); }
    return off.length > 0;
  };
  const S = Math.PI / 2;
  assert.equal(run(S, 8), true);
  assert.equal(run(S, 5), false);
  assert.equal(run(S, 5, 1), true, 'topspin helps it up');
  assert.equal(run(S, 5.9, -1), false, 'backspin holds it down');
  assert.equal(run(0.5, 8), false, 'a glancing hit just bounces');
  const res = predictPath(mk([{ id: 0, x: 0.5, z: 0 }]), { angle: S, power: 8, spinX: 0, spinY: 0 });
  assert.deepEqual([res.off, res.pocketed, res.scratch], [[0], [], true]);
});

test('no tunnelling at 9 m/s', () => {
  // into the south rail, at an angle that does not make it climb
  let balls = mk([{ id: 0, x: -0.6, z: 0.0 }]);
  strike(balls[0], { angle: 0.6, power: 9, spinX: 0, spinY: 0 });
  let bounced = false;
  for (let i = 0; i < 40; i++) {
    step(balls, 0.05);
    assert.ok(balls[0].pos.z <= TABLE.W / 2 - R + 1e-6, `z=${balls[0].pos.z}`);
    if (balls[0].vel.z < 0) bounced = true;
  }
  assert.ok(bounced);
  // into an object ball, big dt
  balls = mk([{ id: 0, x: -1, z: 0 }, { id: 4, x: 0, z: 0.01 }]);
  strike(balls[0], { angle: 0, power: 9, spinX: 0, spinY: 0 });
  const ev = [];
  for (let i = 0; i < 10; i++) ev.push(...step(balls, 0.05));
  assert.ok(ev.some((e) => e.type === 'ball' && e.speed > 8), 'ball hit registered at full speed');
  // break shot: no ball escapes the table / overlaps at rest
  balls = createRack('8ball');
  strike(balls[0], { angle: 0, power: 9, spinX: 0, spinY: 0 });
  let t = 0;
  while (!allStopped(balls) && t < 120) {
    step(balls, 1 / 60); t += 1 / 60;
    for (const b of balls) if (!b.pocketed) {
      assert.ok(Math.abs(b.pos.x) <= TABLE.L / 2 && Math.abs(b.pos.z) <= TABLE.W / 2, `ball ${b.id} out of table`);
    }
  }
  assert.ok(allStopped(balls), 'break settles');
  const live = balls.filter((b) => !b.pocketed);
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
    const d = Math.hypot(live[i].pos.x - live[j].pos.x, live[i].pos.z - live[j].pos.z);
    assert.ok(d > 2 * R - 1e-3, `overlap ${live[i].id}-${live[j].id} ${d}`);
  }
});

test('energy never increases (collisions, cushions, random shots)', () => {
  let seed = 12345;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let trial = 0; trial < 25; trial++) {
    const balls = createRack(trial % 2 ? '9ball' : '8ball');
    strike(balls[0], {
      angle: (rnd() - 0.5) * 0.2, power: 0.5 + rnd() * 8.5, spinX: rnd() * 2 - 1, spinY: rnd() * 2 - 1,
    });
    // give a few others random velocities/spins too
    for (const b of balls.slice(1, 4)) { b.vel.x = (rnd() - 0.5) * 3; b.vel.z = (rnd() - 0.5) * 3; b.w.y = (rnd() - 0.5) * 60; }
    let e = energy(balls);
    for (let i = 0; i < 400 && !allStopped(balls); i++) {
      step(balls, 1 / 120);
      const e2 = energy(balls);
      assert.ok(e2 <= e + 1e-9, `trial ${trial} step ${i}: energy ${e} -> ${e2}`);
      e = e2;
    }
  }
});

test('predictPath does not mutate and matches step()', () => {
  const balls = mk([{ id: 0, x: -0.8, z: -0.3 }, { id: 2, x: 0.3, z: 0.25 }]);
  const before = JSON.stringify(balls);
  const shot = { angle: 0.35, power: 3, spinX: 0.3, spinY: 0.2 };
  const pred = predictPath(balls, shot, { maxTime: 3 });
  assert.equal(JSON.stringify(balls), before, 'input untouched');
  assert.ok(pred.paths[0].length > 50);
  assert.deepEqual(pred.paths[0][0], { x: -0.8, z: -0.3 });
  assert.equal(typeof pred.scratch, 'boolean');

  // real stepping
  const real = cloneBalls(balls);
  strike(real[0], shot);
  let hitCushion = false;
  let maxErr = 0;
  for (let k = 1; k <= 120; k++) {                                    // 1.2 s at 0.01 s per step
    const ev = step(real, 0.01);
    if (ev.some((e) => e.type === 'cushion')) hitCushion = true;
    const p = pred.paths[0][k];
    if (p) maxErr = Math.max(maxErr, Math.hypot(p.x - real[0].pos.x, p.z - real[0].pos.z));
  }
  assert.ok(maxErr < 0.003, `max error ${maxErr * 1000} mm`);
  // with a coarser real frame (1/60) too
  const real2 = cloneBalls(balls);
  strike(real2[0], shot);
  for (let k = 0; k < 60; k++) step(real2, 1 / 60);                   // 1 s
  const p100 = pred.paths[0][100];
  const err2 = Math.hypot(p100.x - real2[0].pos.x, p100.z - real2[0].pos.z);
  assert.ok(err2 < 0.003, `frame-rate error ${err2 * 1000} mm`);

  // simple 1-cushion shot: sample points
  const b1 = mk([{ id: 0, x: -0.3, z: -0.2 }]);
  const s1 = { angle: Math.PI / 4, power: 2.5, spinX: 0, spinY: 0.8 };
  const pr = predictPath(b1, s1, { maxTime: 2 });
  const r1 = cloneBalls(b1); strike(r1[0], s1);
  let e1 = 0, cush = false;
  for (let k = 1; k <= 150; k++) {
    const ev = step(r1, 0.01);
    if (ev.some((e) => e.type === 'cushion')) cush = true;
    const p = pr.paths[0][k];
    if (p) e1 = Math.max(e1, Math.hypot(p.x - r1[0].pos.x, p.z - r1[0].pos.z));
  }
  assert.ok(cush && e1 < 0.003, `1-cushion error ${e1 * 1000} mm`);
  void hitCushion;
});

test('predictPath reports first contact, pocketed and scratch', () => {
  const u = { x: 0.8, z: 0.6 };
  const P = TABLE.pockets[5];
  const O = { x: P.x - 0.5 * u.x, z: P.z - 0.5 * u.z };
  const start = { x: O.x - (2 * R + 0.4) * u.x, z: O.z - (2 * R + 0.4) * u.z };
  const balls = mk([{ id: 0, ...start }, { id: 7, ...O }]);
  const p = predictPath(balls, { angle: Math.atan2(u.z, u.x), power: 2.5, spinX: 0, spinY: 0 });
  assert.equal(p.firstContact.ballId, 7);
  const ghostDist = Math.hypot(p.firstContact.cueAt.x - O.x, p.firstContact.cueAt.z - O.z);
  assert.ok(Math.abs(ghostDist - 2 * R) < 1e-3, `cueAt distance ${ghostDist}`);
  assert.deepEqual(p.pocketed, [{ id: 7, pocket: 5 }]);
  assert.equal(p.scratch, false);
  assert.ok(p.paths[7].length >= 2 && p.paths[0].length >= 2);
  // scratch: cue straight into pocket
  const s = predictPath(mk([{ id: 0, x: 0, z: 0.3 }]), { angle: Math.PI / 2, power: 2, spinX: 0, spinY: 0 });
  assert.equal(s.scratch, true);
  assert.deepEqual(s.pocketed, [{ id: 0, pocket: 4 }]);
  assert.equal(predictPath(mk([{ id: 0, x: 0, z: 0 }, { id: 1, x: 0.5, z: 0.5 }]), { angle: Math.PI, power: 1, spinX: 0, spinY: 0 }).paths[1], undefined);
});

test('predictPath speed on a full rack', () => {
  const balls = createRack('8ball');
  const shot = { angle: 0.01, power: 4, spinX: 0.2, spinY: 0.3 };
  predictPath(balls, shot);
  const times = [];
  for (let i = 0; i < 10; i++) {
    const t0 = performance.now();
    predictPath(balls, shot);
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const med = times[5];
  console.log(`  predictPath full rack (break, 8 s horizon): median ${med.toFixed(2)} ms, max ${times[9].toFixed(2)} ms`);
  // typical aiming shot at an open rack
  const shot2 = { angle: 0.02, power: 2, spinX: 0, spinY: 0 };
  const t1 = performance.now();
  for (let i = 0; i < 10; i++) predictPath(balls, shot2);
  console.log(`  predictPath full rack, 2 m/s shot: ${((performance.now() - t1) / 10).toFixed(2)} ms avg`);
  assert.ok(med < 40, `median ${med} ms`);
});
