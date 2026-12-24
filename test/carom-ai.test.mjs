import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../src/physics.js';
import { tryStroke, scored, planCarom, CAROM_LEVELS } from '../src/carom.js';
const onCarom = (fn) => { P.setTableKind('carom'); try { return fn(); } finally { P.setTableKind('pool'); } };
const at = (...p) => p.map(([x, z], id) => ({ id, pos: { x, z }, vel: { x: 0, z: 0 }, w: { x: 0, y: 0, z: 0 }, pocketed: false }));
const run = (gen) => { let r; do r = gen.next(); while (!r.done); return r.value; };
const seeded = (s) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };

test('the computer finds scoring strokes, better ones at a higher level', () => onCarom(() => {
  const rnd = seeded(77);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const tables = Array.from({ length: 6 }, () => { let b; do b = at(...[0, 1, 2].map(() => [rnd() * 2.6 - 1.3, rnd() * 1.2 - 0.6])); while (b.some((p, i) => b.some((q, j) => j < i && Math.hypot(p.pos.x - q.pos.x, p.pos.z - q.pos.z) < 0.1))); return b; });
  const rate = {};
  for (const level of ['easy', 'hard']) {
    let ok = 0;
    for (const b of tables) {
      const s = run(planCarom(b, level, { random: rnd })), L = CAROM_LEVELS[level];
      if (s.chance) assert.ok(scored(tryStroke(b, s)));
      for (let k = 0; k < 6; k++) if (scored(tryStroke(b, { ...s, angle: s.angle + gauss() * L.aim, power: s.power * (1 + gauss() * L.speed) }))) ok++;
    }
    rate[level] = ok / 36;
  }
  console.log('made:', rate);
  assert.ok(rate.hard > rate.easy && rate.hard > 0.3, JSON.stringify(rate));
  const open = run(planCarom(P.createRack('3cushion'), 'hard', { opening: true, random: rnd }));
  assert.ok(scored(tryStroke(P.createRack('3cushion'), open), 2), 'an opening stroke that scores');
}));
