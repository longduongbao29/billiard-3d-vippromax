// Sút tê: the raised cue makes the cue ball fly over a ball in its way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { strike, step, allStopped, predictPath, createRack, TICK, TABLE } from '../src/physics.js';
import { POSITIONS, POSITION_SOLUTIONS, evalPositionShot } from '../src/coach.js';
import { readShot } from '../src/match.js';
import { CUES } from '../src/cues.js';
import { BALL_SETS, TABLE_STYLES } from '../src/looks.js';
import { SCENES } from '../src/scenes.js';

const ball = (id, x, z = 0) => ({ id, pos: { x, z }, vel: { x: 0, z: 0 }, w: { x: 0, y: 0, z: 0 }, pocketed: false });
function roll(balls, shot) {
  strike(balls[0], { angle: 0, spinX: 0, spinY: 0, ...shot });
  const events = []; let top = 0, i = 0;
  for (; i < 6000 && !allStopped(balls); i++) { events.push(...step(balls, TICK)); top = Math.max(top, balls[0].y); }
  assert.ok(i < 6000, 'comes to rest');
  return { events, top };
}
test('a raised cue clears the ball in the way, a level one hits it', () => {
  const flat = roll([ball(0, -1), ball(1, -0.75)], { power: 3.3 }), jump = roll([ball(0, -1), ball(1, -0.75)], { power: 3.3, jump: 1 });
  assert.equal(flat.events[0].type, 'ball'); assert.equal(flat.top, 0);
  assert.equal(jump.events[0].type, 'land'); assert.ok(jump.top > 0.06 && jump.top < 0.3);
});
test('a soft raised stroke hops into the ball, and nothing is lost or left hanging', () => {
  for (const jump of [0.2, 0.55, 1]) for (let power = 0.4; power <= 9; power += 0.43) {
    const b = createRack('8ball'), { events } = roll(b, { power, jump, angle: 0.02 });
    for (const x of b) {
      assert.ok(Number.isFinite(x.pos.x + x.pos.z + x.y) && x.y === 0, 'on the cloth');
      if (!x.pocketed) assert.ok(Math.abs(x.pos.x) <= TABLE.L / 2 && Math.abs(x.pos.z) <= TABLE.W / 2);
    }
    assert.equal(events.filter((e) => e.type === 'pocket' || e.type === 'off').length, b.filter((x) => x.pocketed).length);
  }
});
test('too hard: over the rail and off the table', () => assert.ok(roll([ball(0, 0)], { power: 9, jump: 1 }).events.some((e) => e.type === 'off')));
test('the guide shows the flight that the stroke really takes', () => {
  const at = () => [ball(0, -1), ball(1, -0.75), ball(2, 0.3, 0.02)], shot = { angle: 0.01, power: 3.4, spinX: 0.2, spinY: 0, jump: 1 };
  const p = predictPath(at(), shot, { maxTime: 40 }), b = at();
  roll(b, shot);
  const end = p.paths[0].at(-1);
  assert.ok(Math.hypot(end.x - b[0].pos.x, end.z - b[0].pos.z) < 1e-3);
  assert.ok(p.paths[0].some((q) => q.y > 0.05));
});
test('the jump positions need the jump and have room for error', () => {
  const list = POSITIONS.filter((p) => p.level === 'jump');
  assert.equal(list.length, 2);
  for (const p of list) {
    const s = POSITION_SOLUTIONS[p.id];
    for (const d of [-0.003, 0, 0.003]) assert.ok(evalPositionShot(p, { ...s, angle: s.angle + d }).ok, `${p.id} ${d}`);
    assert.ok(!evalPositionShot(p, { ...s, jump: 0 }).ok);
  }
});
test('jump over the network: kept, checked, and not needed from an older version', () => {
  const s = { angle: 1, power: 3, spinX: 0, spinY: 0 };
  assert.deepEqual(readShot({ ...s, jump: 0.55 }), { ...s, jump: 0.55 }); assert.deepEqual(readShot(s), s);
  for (const jump of [2, -1, 'x', null, NaN]) assert.equal(readShot({ ...s, jump }), null);
});
test('every cue, ball set, table and scene has its pictures', () => {
  const want = [['cue', CUES, [1800, 600]], ['balls', BALL_SETS, [1800, 720]], ['table', TABLE_STYLES, [1600, 720]], ['scene', SCENES, [1600, 720]]].flatMap(([k, l, w]) => l.flatMap((x) => w.map((n) => `${k}-${x.id}-${n}.webp`)));
  assert.deepEqual(readdirSync(new URL('../assets/looks', import.meta.url)).sort(), want.sort());
});
