// The Rust/WebAssembly prediction must equal the JS one bit for bit; otherwise the aim guide would lie about the real shot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRack, predictPath, setPredictor } from '../src/physics.js';
import { initWasmPhysics } from '../src/physics-wasm.js';

let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
function scatter(n) {
  const out = createRack('empty');
  out[0].pos = { x: -0.6 + rnd() * 0.3, z: (rnd() - 0.5) * 1.1 };
  for (let id = 1; out.length <= n;) {
    const p = { x: (rnd() - 0.5) * 2.4, z: (rnd() - 0.5) * 1.15 };
    if (out.every((b) => Math.hypot(b.pos.x - p.x, b.pos.z - p.z) > 0.058)) out.push({ id: id++, pos: p, vel: { x: 0, z: 0 }, w: { x: 0, y: 0, z: 0 }, pocketed: rnd() < 0.1 });
  }
  return out;
}
const both = (balls, shot, opts) => {
  setPredictor(null);
  const js = predictPath(balls, shot, opts);
  return initWasmPhysics().then((ok) => { assert.ok(ok, 'wasm loads'); const w = predictPath(balls, shot, opts); setPredictor(null); return [js, w]; });
};

test('wasm prediction is identical to JS: racks', async () => {
  for (const type of ['8ball', '9ball', 'empty']) for (const [angle, power, spinX, spinY] of [[0, 8, 0, 0], [0.013, 9, 0.4, -0.5], [-0.02, 2, 0, 0.7], [1.2, 6, -1, 0]]) {
    const [a, b] = await both(createRack(type), { angle, power, spinX, spinY });
    assert.deepEqual(b, a, `${type} ${angle}`);
  }
});
test('wasm prediction is identical to JS: 150 random tables', async () => {
  for (let i = 0; i < 150; i++) {
    const shot = { angle: rnd() * 6.283, power: 0.3 + rnd() * 8.7, spinX: rnd() * 2 - 1, spinY: rnd() * 2 - 1 };
    const [a, b] = await both(scatter(1 + Math.floor(rnd() * 15)), shot);
    assert.deepEqual(b, a, `case ${i}`);
  }
});
test('requests too long for the wasm buffers fall back to JS', async () => {
  const [a, b] = await both(createRack('9ball'), { angle: 0, power: 3, spinX: 0, spinY: 0 }, { maxTime: 8, sampleEvery: 0.004 });
  assert.deepEqual(b, a);
});
