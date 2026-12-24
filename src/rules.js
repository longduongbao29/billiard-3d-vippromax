// Match rules for 8-ball, 9-ball, card billiards (bi-a bài) and three-cushion as a pure state machine: no DOM, no game object, JSON-serialisable state.
// The rules page of the menu describes exactly what is enforced here — change both together.
//
// summary (one finished shot) = { firstContact: id|null, pocketed: [{id, pocket}], scratch,
//   off: ids of the balls that left the table over a rail, railAfterContact, breakRailBalls (object balls that touched a rail), calledPocket: 0..5|null }
// three-cushion reads only { off, cueContacts: ids of the object balls in the order they were first hit, cushionsBeforeSecond }

const SOLIDS = [1, 2, 3, 4, 5, 6, 7];
const STRIPES = [9, 10, 11, 12, 13, 14, 15];
export const GROUPS = { solid: SOLIDS, stripe: STRIPES };
export const GROUP_NAMES = { solid: 'bi trơn', stripe: 'bi sọc' };
export const groupOf = (id) => (id >= 1 && id <= 7 ? 'solid' : id >= 9 && id <= 15 ? 'stripe' : null);
const otherGroup = (g) => (g === 'solid' ? 'stripe' : 'solid');

// ---- cards: 0..51 = rank - 1 + 13 * suit; A = 1 … K = 13, one ball each. Balls 14 and 15 belong to no card.
export const HAND = 7, MAX_CARD_FOULS = 3;
export const rankOf = (card) => (card % 13) + 1;
export const suitOf = (card) => Math.floor(card / 13);
export const rankName = (rank) => ({ 1: 'A', 11: 'J', 12: 'Q', 13: 'K' }[rank] || String(rank));
export function shuffledDeck(random = Math.random) {
  const d = Array.from({ length: 52 }, (_, i) => i);
  for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
  return d;
}

export const CAROM_TARGETS = [10, 15, 25];

export function createGame(type = '8ball', breaker = 0, { deck, target } = {}) {
  if (type === '3cushion') {
    const p = breaker === 1 ? 1 : 0;
    return {
      type, breaker: p, turn: p, breaking: true, target: CAROM_TARGETS.includes(target) ? target : 15,
      scores: [0, 0], innings: [0, 0], run: 0, best: [0, 0],
      onTable: [1, 2], groups: [null, null], fouls: [0, 0], ballInHand: false, winner: null, reason: null,
    };
  }
  const t = type === '9ball' || type === 'cards' ? type : '8ball';
  const b = breaker === 1 ? 1 : 0;
  const cards = t === 'cards' ? [...(deck || shuffledDeck())] : null;
  const byRank = (x, y) => rankOf(x) - rankOf(y) || x - y;
  return {
    ...(cards && { hands: [0, 1].map((p) => cards.filter((_, i) => i < 2 * HAND && i % 2 === p).sort(byRank)), deck: cards.slice(2 * HAND), lowered: [0, 0] }),
    type: t, breaker: b, turn: b, breaking: true,
    onTable: Array.from({ length: t === '9ball' ? 9 : 15 }, (_, i) => i + 1),
    groups: [null, null], fouls: [0, 0], ballInHand: false, winner: null, reason: null,
  };
}

/** Where the player at the table may put the cue ball: 'table', 'kitchen' (the break: behind the head string) or null. */
export const cuePlacement = (s) => (s.winner !== null ? null : s.ballInHand ? 'table' : s.breaking && s.type !== '3cushion' ? 'kitchen' : null);

/** Balls of the player's group still on the table; null while the table is open (or in 9-ball). */
export function groupRemaining(state, player = state.turn) {
  const g = state.groups[player];
  return g ? GROUPS[g].filter((id) => state.onTable.includes(id)) : null;
}

export function isOnEight(state, player = state.turn) {
  const rem = groupRemaining(state, player);
  return state.type === '8ball' && !state.breaking && !!rem && rem.length === 0;
}

/** Ids the shooter may touch first. tableIds: object balls on the table (defaults to the state's own list). */
export function legalTargets(state, tableIds = state.onTable) {
  const ids = tableIds.filter((id) => id >= 1 && id <= 15);
  if (!ids.length) return [];
  if (state.type === '9ball') return [Math.min(...ids)];
  if (state.type === '3cushion') return state.breaking ? [2] : ids;
  if (state.breaking) return ids;
  if (state.type === 'cards') {
    const me = state.turn;
    return ids.filter((id) => (id > 13 ? state.lowered[me] > 0 : state.hands[me].some((c) => rankOf(c) === id)));
  }
  const g = state.groups[state.turn];
  const own = g ? ids.filter((id) => groupOf(id) === g) : ids.filter((id) => id !== 8);
  return own.length ? own : ids.filter((id) => id === 8);
}

const FOULS = {
  scratch: 'Bi cái rơi lỗ',
  'no-contact': 'Bi cái không chạm bi nào',
  'no-rail': 'Sau khi chạm, không bi nào vào lỗ hay chạm băng',
  break: 'Phá bi không hợp lệ: cần 4 bi chạm băng hoặc 1 bi vào lỗ',
};

function wrongBallText(state) {
  if (state.type === 'cards') return 'Phải chạm trước một bi có trong bài của mình';
  if (state.type === '9ball') return `Phải chạm bi số ${Math.min(...state.onTable)} trước`;
  if (isOnEight(state)) return 'Phải chạm bi 8 trước';
  const g = state.groups[state.turn];
  return g ? `Phải chạm ${GROUP_NAMES[g]} trước` : 'Không được chạm bi 8 trước';
}

const offTable = (state, s) => (s.off || []).filter((id) => state.onTable.includes(id));

function findFoul(state, s, potted, scratch) {
  const foul = (code, text = FOULS[code]) => ({ code, text });
  if (scratch) return s.off?.includes(0) ? foul('off-table', 'Bi cái văng khỏi bàn') : foul('scratch');
  if (offTable(state, s).length) return foul('off-table', `Bi ${offTable(state, s).join(', ')} văng khỏi bàn`);
  if (s.firstContact == null) return foul('no-contact');
  if (state.breaking) {
    if (state.type === '9ball' && !legalTargets(state).includes(s.firstContact)) return foul('wrong-ball', wrongBallText(state));
    return potted.length || s.breakRailBalls >= 4 ? null : foul('break');
  }
  if (!legalTargets(state).includes(s.firstContact)) return foul('wrong-ball', wrongBallText(state));
  return potted.length || s.railAfterContact ? null : foul('no-rail');
}

/** One stroke of card billiards. Everybody drops the cards of a potted ball; a ball that is not one's own and every foul cost a card. */
function applyCards(state, next, ids, foul) {
  const me = state.turn, opp = 1 - me, allowed = legalTargets(state);
  next.hands = state.hands.map((h) => h.filter((c) => !ids.includes(rankOf(c))));
  next.deck = [...state.deck];
  next.lowered = next.hands.map((h, i) => state.lowered[i] + state.hands[i].length - h.length);
  next.fouls = [...state.fouls];                    // counted over the whole game
  if (foul) next.fouls[me]++;
  const strange = !state.breaking && ids.some((id) => !allowed.includes(id));
  let drawn = null;
  if (foul || strange) {
    // only a card whose ball can still be potted
    const at = next.deck.findIndex((c) => next.onTable.includes(rankOf(c)));
    if (at >= 0) {
      drawn = next.deck.splice(at, 1)[0];
      next.hands[me] = [...next.hands[me], drawn].sort((x, y) => rankOf(x) - rankOf(y) || x - y);
    }
  }
  let winner = null, reason = null;
  const empty = next.hands.map((h) => !h.length);
  if (foul && next.fouls[me] > MAX_CARD_FOULS) { winner = opp; reason = `Phạm quá ${MAX_CARD_FOULS} lỗi`; }
  else if (empty[me] && !foul) { winner = me; reason = 'Hạ hết bài trước'; }
  else if (empty[opp] || empty[me]) { winner = opp; reason = empty[opp] ? 'Hạ hết bài trước' : 'Lá cuối được hạ bằng một cú lỗi'; }
  const lowered = [me, opp].map((i) => state.hands[i].length - state.hands[i].filter((c) => !ids.includes(rankOf(c))).length);
  return { winner, reason, drawn, strange, lowered, keep: !foul && !strange && ids.length > 0 };
}

/** One stroke of three-cushion. Ids are seen by the shooter: 0 own ball, 1 the opponent's, 2 red. A miss is no foul: the turn just passes. */
function applyCarom(state, s) {
  const me = state.turn, opp = 1 - me, hit = s.cueContacts || [], rails = s.cushionsBeforeSecond || 0;
  const wrongStart = state.breaking && hit.length > 0 && hit[0] !== 2;
  const off = !!s.off?.length;                       // the balls go back to their spots (app.js) and the point does not count
  const point = !off && hit.includes(1) && hit.includes(2) && rails >= 3 && !wrongStart;
  const next = { ...state, breaking: false, scores: [...state.scores], innings: [...state.innings], best: [...state.best], run: point ? state.run + 1 : 0 };
  const events = [];
  let winner = null, message;
  if (point) {
    next.scores[me]++;
    next.best[me] = Math.max(next.best[me], next.run);
    events.push({ type: 'point', player: me, run: next.run });
    message = next.run > 1 ? `Ghi điểm! Loạt ${next.run} điểm, đánh tiếp.` : 'Ghi điểm! Đánh tiếp.';
    if (next.scores[me] >= state.target) winner = me;
  } else {
    message = off ? 'Bi văng khỏi bàn, không tính điểm.' : !hit.length ? 'Không chạm bi nào.' : wrongStart ? 'Khai cuộc phải chạm bi đỏ trước.' : hit.length < 2 ? 'Mới chạm một bi.' : `Mới ${rails} băng trước bi thứ hai.`;
  }
  if (winner !== null || !point) next.innings[me]++;
  next.winner = winner;
  if (winner !== null) {
    message = next.reason = `Đủ ${state.target} điểm sau ${next.innings[me]} lượt cơ`;
    events.push({ type: 'win', player: me });
  } else if (!point) { next.turn = opp; events.push({ type: 'turn', player: opp }); }
  return { state: next, events, foul: null, ballInHand: false, turn: next.turn, spot: [], winner, message };
}

export function applyShot(state, summary = {}) {
  if (state.winner !== null) {
    return { state, events: [], foul: null, ballInHand: false, turn: state.turn, spot: [], winner: state.winner, message: state.reason };
  }
  if (state.type === '3cushion') return applyCarom(state, summary);
  const me = state.turn, opp = 1 - me;
  const raw = summary.pocketed || [];
  const potted = [];
  for (const p of raw) if (state.onTable.includes(p.id) && !potted.some((q) => q.id === p.id)) potted.push(p);
  const ids = potted.map((p) => p.id);
  const off = offTable(state, summary);
  const scratch = !!summary.scratch || raw.some((p) => p.id === 0) || !!summary.off?.includes(0);
  const foul = findFoul(state, summary, potted, scratch);

  const next = {
    ...state, breaking: false,
    onTable: state.onTable.filter((id) => !ids.includes(id) && !off.includes(id)),
    groups: [...state.groups], fouls: [...state.fouls],
  };
  next.fouls[me] = foul ? state.fouls[me] + 1 : 0;
  const events = [];
  const spot = [];
  let keep = false, winner = null, reason = null;
  const end = (w, text) => { winner = w; reason = text; };

  let cards = null;
  if (state.type === 'cards') {
    spot.push(...off);                               // every rank must stay pottable
    cards = applyCards(state, next, ids, foul);
    ({ winner, reason, keep } = cards);
  } else if (state.type === '9ball') {
    if (ids.includes(9)) {
      if (!foul) end(me, state.breaking ? 'Bi 9 vào lỗ ngay cú phá' : 'Đưa bi 9 vào lỗ hợp lệ');
      else spot.push(9);
    }
    if (off.includes(9)) spot.push(9);               // the others stay out of play
    if (winner === null && foul && next.fouls[me] >= 3) end(opp, 'Phạm lỗi 3 lần liên tiếp');
    keep = !foul && ids.length > 0;
  } else {
    const eight = potted.find((p) => p.id === 8);
    if (eight && state.breaking) spot.push(8);
    else if (eight) {
      // judged on the table as it was BEFORE the shot: clearing the group and the 8 in one stroke is an early 8
      const lawful = isOnEight(state);
      if (foul) end(opp, `Bi 8 vào lỗ kèm lỗi: ${foul.text.toLowerCase()}`);
      else if (!lawful) end(opp, 'Bi 8 vào lỗ khi chưa dọn hết nhóm');
      else if (summary.calledPocket !== eight.pocket) end(opp, 'Bi 8 vào sai lỗ đã chọn');
      else end(me, 'Đưa bi 8 vào đúng lỗ đã chọn');
    }
    if (off.includes(8)) { if (state.breaking) spot.push(8); else end(opp, 'Đánh bi 8 văng khỏi bàn'); }
    const objects = ids.filter((id) => id !== 8);
    if (!foul && !state.breaking && winner === null && !state.groups[me] && objects.length) {
      const kinds = new Set(objects.map(groupOf));
      const g = kinds.size === 1 ? groupOf(objects[0]) : groupOf(summary.firstContact);
      next.groups[me] = g;
      next.groups[opp] = otherGroup(g);
      events.push({ type: 'group', player: me, group: g });
    }
    const mine = next.groups[me];
    // on the break any pot keeps the turn (the spotted 8 included); afterwards only a ball of your own
    keep = !foul && (state.breaking ? ids.length > 0 : objects.some((id) => groupOf(id) === mine));
  }

  for (const id of spot) next.onTable.push(id);
  next.onTable.sort((a, b) => a - b);
  next.winner = winner;
  next.reason = reason;
  next.turn = winner !== null || keep ? me : opp;
  next.ballInHand = !!foul && winner === null;

  if (ids.length) events.push({ type: 'pot', player: me, ids });
  if (off.length) events.push({ type: 'off', player: me, ids: off });
  if (foul) events.push({ type: 'foul', player: me, code: foul.code });
  if (spot.length) events.push({ type: 'spot', ids: spot });
  if (cards) events.push({ type: 'cards', player: me, lowered: cards.lowered, drawn: cards.drawn });
  if (winner !== null) events.push({ type: 'win', player: winner });
  else if (next.turn !== me) events.push({ type: 'turn', player: next.turn });

  let message = reason;
  if (winner === null) {
    const g = events.find((e) => e.type === 'group');
    const onSpot = spot.length ? ` Bi ${spot.join(', ')} được đặt lại.` : '';
    const extra = cards?.drawn != null ? ' Bốc thêm 1 lá.' : '';
    if (foul) message = `Lỗi: ${foul.text}.${onSpot}${extra}`;
    else if (cards) message = cards.strange ? `Bi không có trong bài vào lỗ.${extra}` : cards.lowered[0] ? `Hạ ${cards.lowered[0]} lá, đánh tiếp.` : keep ? 'Bi vào lỗ, đánh tiếp.' : 'Không bi nào vào lỗ, đổi lượt.';
    else if (g) message = `Nhận ${GROUP_NAMES[g.group]}.`;
    else if (keep) message = `Bi vào lỗ, đánh tiếp.${onSpot}`;
    else message = ids.length ? 'Bi của đối thủ vào lỗ, đổi lượt.' : 'Không bi nào vào lỗ, đổi lượt.';
  }
  return { state: next, events, foul, ballInHand: next.ballInHand, turn: next.turn, spot, winner, message };
}
