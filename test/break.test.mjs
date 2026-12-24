// The cue ball on the break: free behind the head string, for whoever breaks, and only then.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyShot, cuePlacement } from '../src/rules.js';
import { loudPart } from '../src/audio.js';

const stroke = (over = {}) => ({ firstContact: 1, pocketed: [], scratch: false, railAfterContact: true, breakRailBalls: 6, calledPocket: null, ...over });
test('the breaker places the cue ball behind the line, afterwards nobody does', () => {
  for (const type of ['8ball', '9ball', 'cards']) for (const breaker of [0, 1]) {
    const g = createGame(type, breaker);
    assert.equal(cuePlacement(g), 'kitchen', type);
    assert.equal(cuePlacement(applyShot(g, stroke()).state), null, `${type} after the break`);
  }
});
test('a foul on the break gives the whole table', () => {
  const s = applyShot(createGame('8ball'), stroke({ pocketed: [{ id: 0, pocket: 1 }], scratch: true })).state;
  assert.equal(cuePlacement(s), 'table');
});
test('carom has no placing', () => assert.equal(cuePlacement(createGame('3cushion')), null));

test('the voice is found wherever the decoder put it', () => {
  const fs = 8000;
  for (const at of [2.7, 2.8, 2.88]) {
    const d = new Float32Array(fs * 4).map((_, i) => Math.sin(i) * (i / fs >= at && i / fs < at + 0.22 ? 0.2 : 0.03));
    const p = loudPart({ sampleRate: fs, length: d.length, getChannelData: () => d }, 2.6, 3.25);
    assert.ok(Math.abs(p.from - at) < 0.04 && Math.abs(p.to - at - 0.22) < 0.04, JSON.stringify([at, p]));
  }
});
