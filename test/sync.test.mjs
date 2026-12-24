// Two devices play the same stroke: whatever their frame rates, the balls must end in the same places to the last bit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRack, strike, step, allStopped, TICK } from '../src/physics.js';
import { peerClock } from '../src/match.js';

/** The game's loop (app.js rollOn) with the frame times of one device. */
function play(frameTime) {
  const b = createRack('9ball');
  strike(b.find((x) => x.id === 0), { angle: 0.013, power: 7.3, spinX: 0.21, spinY: -0.4 });
  let acc = 0;
  for (let f = 0; f < 60000 && !allStopped(b); f++) {
    for (acc += frameTime(f); acc >= TICK && !allStopped(b);) { acc -= TICK; step(b, TICK); }
  }
  return b.map((x) => [x.id, x.pos.x, x.pos.z, x.pocketed]);
}
test('a break ends the same at 144, 60 and 30 frames a second and with uneven frames', () => {
  const a = play(() => 1 / 144);
  for (const other of [() => 1 / 60, () => 1 / 30, (f) => 0.004 + (f * 7919 % 100) / 2500]) assert.deepEqual(play(other), a);
});
test('a stroke survives the trip as JSON, and a last bit of sin or cos does not count', () => {
  const shot = { angle: 2.3456789012345678, power: 4.4444444444, spinX: 0.3333333333333333, spinY: 0.1 };
  const go = (s) => { const b = createRack('8ball')[0]; strike(b, s); return [b.vel, b.w]; };
  assert.deepEqual(go(JSON.parse(JSON.stringify(shot))), go(shot));
  const cos = Math.cos, want = go(shot);
  Math.cos = (x) => cos(x) * (1 + 2 ** -52);
  try { assert.deepEqual(go(shot), want); } finally { Math.cos = cos; }
});
test('the other clock is read from the quickest answer; nonsense counts for nothing', () => {
  const c = peerClock();
  assert.equal(c.ago(5000, 100), 0, 'nothing known yet');
  c.reply({ echo: 1000, now: 51005 }, 1010);           // 10 ms there and back, 50 000 ms ahead
  c.reply({ echo: 2000, now: 52180 }, 2200);           // a slow one
  assert.ok(Math.abs(c.ago(53000, 3030) - 0.030) < 1e-9);
  assert.equal(c.ago(60000, 3000), 0, 'never in the future');
  assert.equal(c.ago(1, 3000), 1, 'never more than a second');
  for (const bad of [undefined, NaN, 'x', -5, Infinity]) { assert.equal(c.ago(bad, 3000), 0); c.reply({ echo: bad, now: bad }, 3000); }
  assert.ok(Math.abs(c.ago(53000, 3030) - 0.030) < 1e-9);
});
