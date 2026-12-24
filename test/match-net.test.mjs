// Messages from the other device are untrusted: only well-formed ones may reach the table.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readShot, readTable, readSummary } from '../src/match.js';

const ids = [0, 8, 9];
const table = () => ids.map((id, i) => ({ id, x: i / 10, z: 0, pocketed: false }));

test('a good shot, table and summary pass, extra fields are dropped', () => {
  assert.deepEqual(readShot({ angle: 1, power: 3, spinX: 0, spinY: -0.5, x: 9 }), { angle: 1, power: 3, spinX: 0, spinY: -0.5 });
  assert.deepEqual(readTable(table(), ids), table());
  const s = readSummary({ firstContact: 8, pocketed: [{ id: 0, pocket: 2 }], scratch: false, railAfterContact: true, breakRailBalls: 4, calledPocket: null });
  assert.equal(s.scratch, true, 'scratch follows from the pocketed balls, not from the claim');
});
test('hostile shots are refused', () => {
  for (const s of [null, {}, { angle: NaN, power: 1, spinX: 0, spinY: 0 }, { angle: 0, power: 1e9, spinX: 0, spinY: 0 }, { angle: 0, power: '3', spinX: 0, spinY: 0 }, { angle: 0, power: 1, spinX: 2, spinY: 0 }]) assert.equal(readShot(s), null);
});
test('hostile tables are refused', () => {
  const bad = (fn) => { const t = table(); fn(t); return t; };
  for (const t of [null, 'x', [], bad((t) => t.pop()), bad((t) => { t[1].id = 0; }), bad((t) => { t[1].id = 5; }), bad((t) => { t[0].x = Infinity; }), bad((t) => { t[0].z = 50; }), bad((t) => { t[2].pocketed = 'no'; }), bad((t) => { t[0] = null; })]) assert.equal(readTable(t, ids), null);
});
test('hostile summaries are refused', () => {
  const ok = { firstContact: null, pocketed: [], railAfterContact: false, breakRailBalls: 0, calledPocket: null };
  assert.ok(readSummary(ok));
  for (const p of [{ firstContact: 99 }, { pocketed: 'x' }, { pocketed: [{ id: 3, pocket: 9 }] }, { pocketed: Array(17).fill({ id: 1, pocket: 1 }) }, { breakRailBalls: 1.5 }, { calledPocket: -1 }]) assert.equal(readSummary({ ...ok, ...p }), null);
});
