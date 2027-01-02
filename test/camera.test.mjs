// What hangs over the table (lamp, ceiling beams) must not hide it, and clipping that must not reach the table itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nearOverhead, OVERHEAD } from '../src/camera.js';

test('below the lamp nothing is cut away', () => {
  for (const y of [0.1, 0.98, 1.25, OVERHEAD]) assert.ok(nearOverhead({ x: 0, y, z: 1.7 }, { x: 0, y: 0, z: 0 }) < 0.05);
});
test('from straight above, everything over the lamp is cut away at any height', () => {
  for (const y of [1.9, 2.6, 3.4, 5]) assert.ok(Math.abs(y - nearOverhead({ x: 0, y, z: 0.0001 }, { x: 0, y: 0, z: 0 }) - OVERHEAD) < 1e-3);
});
test('the cut stays well over the balls wherever the eye looks at the table from', () => {
  const half = Math.tan(25 * Math.PI / 180);                      // the lower edge of the picture
  for (let y = 1.7; y <= 5; y += 0.3) for (let tilt = 0; tilt <= 85; tilt += 5) {
    const t = tilt * Math.PI / 180, n = nearOverhead({ x: 0, y, z: y * Math.tan(t) }, { x: 0, y: 0, z: 0 });
    assert.ok(y - n * (Math.cos(t) + half * Math.sin(t)) > 0.4, `eye ${y.toFixed(1)}, tilt ${tilt}`);
  }
});
