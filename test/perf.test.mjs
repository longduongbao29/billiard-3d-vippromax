import test from 'node:test';
import assert from 'node:assert/strict';
import { Pacer, Governor } from '../src/perf.js';

const drawn = (hz, fps, seconds = 4) => {
  const p = new Pacer(); let n = 0;
  for (let i = 1; i <= hz * seconds; i++) { const d = p.tick(i * 1000 / hz, fps); if (d && i > hz * 2) n++; }
  return n / (seconds - 2);
};
test('pacer: 60, 90, 120 and 144 Hz screens get even frames, never fewer than 60', () => {
  assert.ok(Math.abs(drawn(60, 60) - 60) <= 1);
  assert.ok(Math.abs(drawn(120, 60) - 60) <= 1);
  assert.ok(drawn(90, 60) >= 60); assert.ok(drawn(144, 60) >= 60);
  for (const hz of [60, 90, 120, 144]) assert.ok(Math.abs(drawn(hz, 1000) - hz) <= 1, `every frame at ${hz} Hz`);
  assert.ok(Math.abs(drawn(120, 20) - 20) <= 1); assert.ok(drawn(60, 4) <= 5);
});
const run = (g, cost, frames) => { for (let i = 0; i < frames; i++) g.frame(cost(g.ratio, g.level), 16.7); return g.ratio; };
test('governor: keeps full sharpness when the screen rate is held', () => {
  assert.equal(run(new Governor({ max: 2, min: 1.4 }), () => 16.7, 2000), 2);
});
test('governor: goes down when pixels are the limit, stops where it is smooth, never under the floor', () => {
  const r = run(new Governor({ max: 2, min: 1.4 }), (x) => Math.max(16.7, x * x * 7), 1500);
  assert.ok(r < 2 && r >= 1.4, String(r));
  assert.equal(run(new Governor({ max: 2, min: 1.4 }), (x) => x * x * 30, 3000), 1.4);
});
test('governor: gives the sharpness back when lowering it did not help', () => {
  assert.equal(run(new Governor({ max: 2, min: 1.4 }), () => 30, 3000), 2);
});
test('governor: gives up the extras, and nothing more however slow the machine is', () => {
  const a = new Governor({ max: 1, min: 0.7, step: 0.1 }); run(a, (r, l) => (l ? 16.7 : 26), 3000);
  assert.deepEqual([a.ratio, a.level], [1, 1], 'the processor was the limit: sharp, without extras');
  const b = new Governor({ max: 1, min: 0.7, step: 0.1 }); run(b, () => 40, 3000);
  assert.equal(b.level, 1);
  const c = new Governor({ max: 1, min: 0.7, step: 0.1 }); run(c, () => 22, 3000);
  assert.equal(c.level, 1);
  const d = new Governor({ max: 1, min: 0.7, step: 0.1 }); run(d, () => 16.7, 3000);
  assert.equal(d.level, 0);
});
test('a machine that is late on every frame is seen as slow, not as having a slow screen', () => {
  const p = new Pacer(); for (let i = 1; i <= 200; i++) p.tick(i * 33.3, 60);
  assert.ok(p.due(60) <= 17.1);
});
test('governor: a very slow machine is helped within seconds, in the menu too', () => {
  const g = new Governor({ max: 1, min: 0.7, step: 0.1 }); let t = 0;
  while (g.level === 0 && t < 10000) { t += 150; g.frame(150, 33.3, false); }
  assert.ok(t < 3000, String(t)); assert.equal(g.ratio, 0.7);
});
test('governor: an easy menu does not raise the sharpness, and small drifts in the target do not restart the count', () => {
  const g = new Governor({ max: 1, min: 0.7, step: 0.1, ratio: 0.7 });
  for (let i = 0; i < 5000; i++) g.frame(33.3, 33.3, false);
  assert.equal(g.ratio, 0.7);
  for (let i = 0; i < 100; i++) g.frame(30, 16.6 + (i % 2) / 10);
  assert.equal(g.level, 1);
});

// A caller like app.js: the picture changes `lag` frames after the governor asks for it, then applied() is called.
const drive = (g, cost, frames, { lag = 0, target = 1000 / 61, tell = true } = {}) => {
  let shown = g.ratio, wait = -1; const raises = [];
  for (let i = 0; i < frames; i++) {
    const was = g.ratio;
    if (g.frame(cost(shown), target)) { wait = lag; if (g.ratio > was) raises.push(i); }
    if (wait >= 0 && wait-- === 0) { shown = g.ratio; if (tell) g.applied(); }
  }
  return { raises, shown };
};
const phone = () => new Governor({ max: 1, min: 0.7, step: 0.1, ratio: 0.7 });
const dear = (r) => (r > 0.75 ? 14 : 8.3);          // 120 Hz: one step sharper misses every refresh, yet stays above 60 fps
const feed = (g, ms, frames, full = true, target = 1000 / 61) => { for (let i = 0; i < frames; i++) g.frame(ms, target, full); };
const raiseOnce = (g) => { for (let i = 0; i < 1000 && g.ratio < 0.75; i++) g.frame(8.3, 1000 / 61); assert.equal(g.ratio, 0.8); };

test('governor: a raise that costs a 120 Hz phone its smoothness is taken back, and tried again ever later', () => {
  const g = phone(), { raises } = drive(g, dear, 20000);
  assert.equal(g.ratio, 0.7);
  assert.ok(raises.length >= 3, String(raises));
  assert.ok(raises[1] - raises[0] > raises[0], String(raises));
  assert.ok(raises[2] - raises[1] > raises[1] - raises[0], String(raises));
});
test('governor: a vsync-locked 60 Hz phone that holds its rate keeps every raise, up to the top', () => {
  const g = phone();
  drive(g, () => 16.7, 3000, { lag: 200 });
  assert.equal(g.ratio, 1); assert.equal(g.patience, 4);
});
test('governor: a raise too slow for the target goes the old way, and is counted against once', () => {
  const g = phone(), r = (x) => (x > 0.75 ? 25 : 16.7);
  const { raises } = drive(g, r, 700);
  assert.equal(raises.length, 1);
  assert.deepEqual([g.ratio, g.level, g.patience], [0.7, 0, 8]);
});
test('governor: a raise is taken back even when lowering was found useless before', () => {
  const g = new Governor({ max: 1, min: 0.7, step: 0.1, ratio: 0.7, level: 1, least: 1 });
  g.useless = true;
  drive(g, (x) => (x > 0.75 ? 25 : 16.7), 700);
  assert.deepEqual([g.ratio, g.patience], [0.7, 8]);
});
test('governor: menu frames and a change of target do not judge a raise, which waits for a full window', () => {
  const g = phone(); raiseOnce(g); g.applied();
  feed(g, 14, 400, false);
  assert.equal(g.ratio, 0.8);
  feed(g, 33.3, 400, false, 33.3);
  assert.equal(g.ratio, 0.8);
  feed(g, 14, 200);
  assert.equal(g.ratio, 0.7);
});
test('governor: frames drawn before the change is applied do not judge it', () => {
  const g = phone(); raiseOnce(g);
  feed(g, 8.3, 250);                                // balls still rolling: the old picture
  g.applied();
  feed(g, 14, 100);
  assert.equal(g.ratio, 0.7);
});
test('governor: raises piled up before any was applied go back to the last picture known to be smooth', () => {
  const g = phone(); feed(g, 8.3, 90 * 8 + 1);
  assert.equal(g.ratio, 0.9);
  g.applied(); feed(g, 14, 100);
  assert.equal(g.ratio, 0.7);
});
test('governor: a caller that never says applied() gets the old behaviour', () => {
  const g = phone();
  drive(g, dear, 3000, { tell: false });
  assert.equal(g.ratio, 1); assert.equal(g.patience, 4);
});
test('governor: the slow frames right after applying do not count against a raise', () => {
  const g = phone(); raiseOnce(g); g.applied();
  feed(g, 200, 2); feed(g, 8.3, 100);
  assert.equal(g.ratio, 0.8); assert.equal(g.pending, null);
});

// one full window at a steady frame time
const window90 = (g, ms, target = 1000 / 60) => { let out = false; for (let i = 0; i < 95 && !out; i++) out = g.frame(ms, target); return out; };
test('effects given up in a slow moment come back once the machine is free, before the sharpness does', () => {
  const g = new Governor({ max: 1, min: 0.6, ratio: 0.6, step: 0.1, level: 1 });
  for (let i = 0; i < 20 && g.level; i++) if (window90(g, 16.7)) g.applied();
  assert.equal(g.level, 0);
  assert.equal(g.ratio, 0.6);
  for (let i = 0; i < 80; i++) if (window90(g, 16.7)) g.applied();
  assert.equal(g.level, 0);
  assert.equal(g.ratio, 1);
});
test('effects that cost smoothness are taken away again and tried less often', () => {
  const g = new Governor({ max: 1, min: 1, step: 0.1, level: 1 });
  const cost = () => (g.level ? 8.3 : 11), seen = [];
  for (let i = 0; i < 60; i++) { seen.push(g.level); if (window90(g, cost())) g.applied(); }
  assert.equal(g.level, 1);
  const tries = seen.filter((l, i) => !l && seen[i - 1] === 1).length;
  assert.ok(tries >= 2 && tries <= 4, `tried ${tries} times`);
});
test('effects the user switched off stay off', () => {
  const g = new Governor({ max: 1, min: 0.75, step: 0.1, level: 1, least: 1 });
  for (let i = 0; i < 40; i++) if (window90(g, 16.7)) g.applied();
  assert.equal(g.level, 1);
});
test('effects that come back and prove far too slow go at once, without touching the sharpness', () => {
  const g = new Governor({ max: 1, min: 0.7, step: 0.1, level: 1 }), ratios = new Set();
  for (let i = 0; i < 40; i++) { if (window90(g, g.level ? 16.7 : 26)) g.applied(); ratios.add(g.ratio); }
  assert.equal(g.level, 1);
  assert.deepEqual([...ratios], [1]);
});
