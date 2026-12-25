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
