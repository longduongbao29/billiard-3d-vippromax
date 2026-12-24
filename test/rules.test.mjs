import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyShot, legalTargets, isOnEight, GROUPS } from '../src/rules.js';

const shot = (o = {}) => ({ firstContact: 1, pocketed: [], scratch: false, railAfterContact: true, breakRailBalls: 0, calledPocket: null, ...o });
const p = (...ids) => ids.map((id) => ({ id, pocket: 0 }));
const game = (type, o = {}) => ({ ...createGame(type, 0), breaking: false, ...o });
const solidsMe = (onTable, o = {}) => game('8ball', { groups: ['solid', 'stripe'], onTable, ...o });

test('break: 4 balls to a rail or a pot, else foul', () => {
  for (const type of ['8ball', '9ball']) {
    const s = createGame(type, 0);
    const bad = applyShot(s, shot({ breakRailBalls: 3 }));
    assert.equal(bad.foul.code, 'break');
    assert.equal(bad.turn, 1);
    assert.ok(bad.ballInHand);
    const ok = applyShot(s, shot({ breakRailBalls: 4 }));
    assert.equal(ok.foul, null);
    assert.equal(ok.turn, 1);
    const pot = applyShot(s, shot({ pocketed: p(3) }));
    assert.equal(pot.foul, null);
    assert.equal(pot.turn, 0);
  }
});

test('8-ball: table stays open after the break, group from the first legal pot after it', () => {
  const br = applyShot(createGame('8ball', 0), shot({ pocketed: p(3, 4) }));
  assert.deepEqual(br.state.groups, [null, null]);
  const r = applyShot(br.state, shot({ firstContact: 9, pocketed: p(10) }));
  assert.deepEqual(r.state.groups, ['stripe', 'solid']);
  assert.equal(r.turn, 0);
});

test('8-ball: both kinds potted on an open table -> group of the ball struck first', () => {
  const r = applyShot(game('8ball'), shot({ firstContact: 12, pocketed: p(2, 13) }));
  assert.deepEqual(r.state.groups, ['stripe', 'solid']);
  assert.equal(r.turn, 0);
  const one = applyShot(game('8ball'), shot({ firstContact: 12, pocketed: p(2) }));
  assert.deepEqual(one.state.groups, ['solid', 'stripe']);
});

test('8-ball: a foul assigns no group; 8 first on an open table is a foul', () => {
  const r = applyShot(game('8ball'), shot({ firstContact: 8, pocketed: p(2) }));
  assert.equal(r.foul.code, 'wrong-ball');
  assert.deepEqual(r.state.groups, [null, null]);
  assert.ok(!r.state.onTable.includes(2));
});

test('8-ball: own group first, rail after contact, opponent balls stay down', () => {
  const s = solidsMe([1, 2, 8, 9, 10]);
  assert.equal(applyShot(s, shot({ firstContact: 9 })).foul.code, 'wrong-ball');
  assert.equal(applyShot(s, shot({ firstContact: 8 })).foul.code, 'wrong-ball');
  assert.equal(applyShot(s, shot({ firstContact: null })).foul.code, 'no-contact');
  assert.equal(applyShot(s, shot({ railAfterContact: false })).foul.code, 'no-rail');
  assert.equal(applyShot(s, shot({ railAfterContact: false, pocketed: p(9) })).foul, null);
  const opp = applyShot(s, shot({ pocketed: p(9) }));
  assert.equal(opp.turn, 1);
  assert.ok(!opp.state.onTable.includes(9));
  assert.equal(applyShot(s, shot({ pocketed: p(1) })).turn, 0);
  const sc = applyShot(s, shot({ scratch: true, pocketed: p(1, 0) }));
  assert.equal(sc.foul.code, 'scratch');
  assert.equal(sc.turn, 1);
  assert.ok(sc.ballInHand);
});

test('8-ball: the 8 wins only when the group was cleared before, in the called pocket, without foul', () => {
  const s = solidsMe([8, 9]);
  assert.ok(isOnEight(s));
  assert.deepEqual(legalTargets(s), [8]);
  const hit8 = (o) => applyShot(s, shot({ firstContact: 8, pocketed: [{ id: 8, pocket: 2 }], calledPocket: 2, ...o }));
  assert.equal(hit8().winner, 0);
  assert.equal(hit8({ calledPocket: 3 }).winner, 1);
  assert.equal(hit8({ calledPocket: null }).winner, 1);
  assert.equal(hit8({ scratch: true }).winner, 1);
  assert.equal(hit8({ firstContact: 9 }).winner, 1);
  // early 8
  const early = solidsMe([1, 8, 9]);
  assert.equal(applyShot(early, shot({ pocketed: p(8), calledPocket: 0 })).winner, 1);
  // last group ball and the 8 on the same shot
  assert.equal(applyShot(early, shot({ pocketed: p(1, 8), calledPocket: 0 })).winner, 1);
  // open table
  assert.equal(applyShot(game('8ball'), shot({ pocketed: p(8), calledPocket: 0 })).winner, 1);
});

test('8-ball: 8 on the break is spotted, with a scratch it is only a foul', () => {
  const r = applyShot(createGame('8ball', 0), shot({ pocketed: p(8) }));
  assert.equal(r.winner, null);
  assert.deepEqual(r.spot, [8]);
  assert.ok(r.state.onTable.includes(8));
  assert.equal(r.turn, 0);
  const sc = applyShot(createGame('8ball', 0), shot({ pocketed: p(8, 0), scratch: true }));
  assert.equal(sc.winner, null);
  assert.deepEqual(sc.spot, [8]);
  assert.equal(sc.turn, 1);
  assert.ok(sc.ballInHand);
});

test('9-ball: lowest first, any pot keeps the turn, 9 by combination or on the break wins', () => {
  const s = game('9ball', { onTable: [2, 5, 9] });
  assert.deepEqual(legalTargets(s), [2]);
  assert.equal(applyShot(s, shot({ firstContact: 5 })).foul.code, 'wrong-ball');
  const r = applyShot(s, shot({ firstContact: 2, pocketed: p(5) }));
  assert.equal(r.turn, 0);
  assert.equal(applyShot(s, shot({ firstContact: 2, pocketed: p(9) })).winner, 0);
  assert.equal(applyShot(createGame('9ball', 1), shot({ pocketed: p(9) })).winner, 1);
  assert.equal(applyShot(s, shot({ firstContact: 2 })).turn, 1);
  assert.equal(applyShot(s, shot({ firstContact: 2, railAfterContact: false })).foul.code, 'no-rail');
});

test('9-ball: 9 on a foul is spotted, other balls stay down', () => {
  const s = game('9ball', { onTable: [2, 5, 9] });
  for (const o of [{ firstContact: 5, pocketed: p(9, 2) }, { firstContact: 2, scratch: true, pocketed: p(9, 2) }]) {
    const r = applyShot(s, shot(o));
    assert.equal(r.winner, null);
    assert.deepEqual(r.spot, [9]);
    assert.deepEqual(r.state.onTable, [5, 9]);
    assert.ok(r.ballInHand);
    assert.equal(r.turn, 1);
  }
});

test('9-ball: three consecutive fouls lose; a legal shot resets the count', () => {
  const miss = shot({ firstContact: null });
  const legal = (s) => shot({ firstContact: Math.min(...s.onTable) });
  let s = game('9ball');
  s = applyShot(s, miss).state;        // P0 1
  s = applyShot(s, legal(s)).state;    // P1
  s = applyShot(s, miss).state;        // P0 2
  s = applyShot(s, legal(s)).state;
  const third = applyShot(s, miss);
  assert.equal(third.winner, 1);
  assert.equal(third.ballInHand, false);

  let t = game('9ball');
  for (const sh of [miss, 'l', miss, 'l', 'l', 'l', miss, 'l', miss]) t = applyShot(t, sh === 'l' ? legal(t) : sh).state;
  assert.equal(t.winner, null);
  assert.equal(t.fouls[0], 2);
  // 8-ball has no three-foul loss
  let e = game('8ball');
  for (let i = 0; i < 8; i++) e = applyShot(e, miss).state;
  assert.equal(e.winner, null);
});

test('a finished game ignores further shots; input state is not mutated', () => {
  const s = game('9ball', { onTable: [1, 9] });
  const copy = JSON.stringify(s);
  const r = applyShot(s, shot({ pocketed: p(9) }));
  assert.equal(JSON.stringify(s), copy);
  const again = applyShot(r.state, shot({ scratch: true }));
  assert.equal(again.state, r.state);
  assert.equal(again.winner, 0);
});

test('fuzz: random shot sequences never break the invariants', () => {
  let seed = 12345;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  let finished = 0;
  for (let g = 0; g < 4000; g++) {
    let s = createGame(pick(['8ball', '9ball']), pick([0, 1]));
    for (let n = 0; n < 80 && s.winner === null; n++) {
      const pool = [...s.onTable, 0];
      const pocketed = [];
      while (rnd() < 0.4 && pocketed.length < 4) pocketed.push({ id: rnd() < 0.05 ? Math.floor(rnd() * 16) : pick(pool), pocket: Math.floor(rnd() * 6) });
      const legal = legalTargets(s);
      assert.ok(legal.length, 'always something legal to hit');
      const r = applyShot(s, {
        firstContact: rnd() < 0.1 ? null : rnd() < 0.7 ? pick(legal) : pick(s.onTable),
        pocketed, scratch: rnd() < 0.08, railAfterContact: rnd() < 0.8,
        breakRailBalls: Math.floor(rnd() * 8), calledPocket: rnd() < 0.5 ? (pocketed.find((q) => q.id === 8)?.pocket ?? 1) : null,
      });
      s = JSON.parse(JSON.stringify(r.state));
      assert.ok(s.turn === 0 || s.turn === 1);
      assert.ok(r.winner === null || r.winner === 0 || r.winner === 1);
      assert.ok(!(r.winner !== null && r.ballInHand));
      assert.equal(!!r.foul && r.winner === null, r.ballInHand);
      assert.equal(new Set(s.onTable).size, s.onTable.length);
      assert.equal(typeof r.message, 'string');
      if (r.winner === null) assert.ok(s.onTable.includes(s.type === '9ball' ? 9 : 8), 'money ball stays until the game ends');
      if (s.groups[0]) assert.notEqual(s.groups[0], s.groups[1]);
      assert.ok(Object.keys(GROUPS).length === 2);
    }
    if (s.winner !== null) finished++;
  }
  assert.ok(finished > 2000, `finished ${finished}`);
});

// ---------------------------------------------------------------- card billiards
const card = (rank, suit = 0) => rank - 1 + 13 * suit;
const cards = (o = {}) => ({ ...createGame('cards', 0), breaking: false, hands: [[card(3), card(3, 1), card(7)], [card(3, 2), card(12)]], deck: [card(5), card(9)], lowered: [0, 0], ...o });

test('cards: seven each from one deck, nothing twice', () => {
  const s = createGame('cards', 1);
  assert.deepEqual(s.hands.map((h) => h.length), [7, 7]);
  assert.equal(new Set([...s.hands[0], ...s.hands[1], ...s.deck]).size, 52);
  assert.equal(s.turn, 1);
  assert.equal(legalTargets(s).length, 15);
});

test('cards: a pot drops that rank from both hands and keeps the turn', () => {
  const r = applyShot(cards(), shot({ firstContact: 3, pocketed: p(3) }));
  assert.deepEqual(r.state.hands, [[card(7)], [card(12)]]);
  assert.deepEqual(r.state.lowered, [2, 1]);
  assert.equal(r.turn, 0);
  assert.equal(r.foul, null);
});

test('cards: only own balls first; 14 and 15 after the first card', () => {
  assert.deepEqual(legalTargets(cards()), [3, 7]);
  assert.deepEqual(legalTargets(cards({ lowered: [1, 0] })), [3, 7, 14, 15]);
  const bad = applyShot(cards(), shot({ firstContact: 14, pocketed: p(14) }));
  assert.equal(bad.foul.code, 'wrong-ball');
  assert.ok(bad.ballInHand);
  assert.equal(bad.state.hands[0].length, 4);
  const good = applyShot(cards({ lowered: [1, 0] }), shot({ firstContact: 14, pocketed: p(14) }));
  assert.equal(good.turn, 0);
  assert.equal(good.state.hands[0].length, 3);
});

test('cards: a strange ball costs a card and the turn, without ball in hand', () => {
  const r = applyShot(cards(), shot({ firstContact: 3, pocketed: p(3, 5) }));
  assert.equal(r.foul, null);
  assert.equal(r.turn, 1);
  assert.equal(r.ballInHand, false);
  assert.deepEqual(r.state.hands[0], [card(7), card(9)], 'the 5 is gone from the table, so the 9 is drawn');
  assert.deepEqual(r.state.deck, [card(5)]);
});

test('cards: winning, and losing by fouls', () => {
  const last = cards({ hands: [[card(3)], [card(3, 1)]] });
  assert.equal(applyShot(last, shot({ firstContact: 3, pocketed: p(3) })).winner, 0, 'both empty: the shooter wins');
  const gift = cards({ hands: [[card(3), card(7)], [card(3, 1)]] });
  assert.equal(applyShot(gift, shot({ firstContact: 3, pocketed: p(3) })).winner, 1);
  assert.equal(applyShot(last, shot({ firstContact: 3, pocketed: p(3, 0), scratch: true })).winner, 1, 'a foul draws a card first');
  let s = cards({ fouls: [3, 0] });
  assert.equal(applyShot(s, shot({ firstContact: null })).winner, 1);
  s = applyShot(cards({ fouls: [2, 0] }), shot({ firstContact: null })).state;
  assert.deepEqual([s.winner, s.fouls[0], s.hands[0].length], [null, 3, 4]);
});

test('cards: the break may touch anything; pots on it cost nothing', () => {
  const s = cards({ breaking: true });
  const r = applyShot(s, shot({ firstContact: 1, pocketed: p(12) }));
  assert.equal(r.turn, 0);
  assert.equal(r.state.hands[0].length, 3);
  assert.equal(r.state.hands[1].length, 1);
});

test('balls off the table: foul with ball in hand; the 8 loses, the 9 and card balls come back', () => {
  const cue = applyShot(game('8ball'), shot({ off: [0], scratch: true }));
  assert.deepEqual([cue.foul.code, cue.ballInHand, cue.turn], ['off-table', true, 1]);
  assert.match(cue.message, /Bi cái văng khỏi bàn/);
  const obj = applyShot(solidsMe([1, 2, 8, 9]), shot({ off: [2], pocketed: p(1) }));
  assert.deepEqual([obj.foul.code, obj.state.onTable, obj.turn], ['off-table', [8, 9], 1]);
  assert.equal(applyShot(solidsMe([8, 9]), shot({ firstContact: 8, off: [8] })).winner, 1);
  const rack = applyShot(createGame('8ball', 0), shot({ breakRailBalls: 5, off: [8] }));
  assert.deepEqual([rack.winner, rack.spot], [null, [8]]);
  const nine = applyShot(game('9ball'), shot({ off: [9, 3] }));
  assert.deepEqual([nine.winner, nine.spot, nine.state.onTable.includes(3), nine.state.onTable.includes(9)], [null, [9], false, true]);
  const cards = applyShot(game('cards'), shot({ off: [4] }));
  assert.ok(cards.foul && cards.spot.includes(4) && cards.state.onTable.length === 15);
  const carom = applyShot(createGame('3cushion', 0), shot({ off: [0], cueContacts: [2, 1], cushionsBeforeSecond: 3 }));
  assert.deepEqual([carom.state.scores, carom.turn], [[0, 0], 1]);
});
