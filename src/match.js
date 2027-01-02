// A real 8-ball / 9-ball / three-cushion / card billiards match, with or without the skills of the fun mode (skills.js), on top of the game API: referee (rules.js), match bar, pocket calling, result dialog and
// the computer player or a player on another device (opponent: 'net', messages in docs/CONTRACT.md round 8). Public: createMatch(game, stage, { onExit, onLayout, onStart, onOver }) and matchStats().
import { BALL_R as R, TABLE, createRack, kindOf, cloneBalls, strike, step, allStopped, TICK, getBlockedPocket } from './physics.js';
import { bestShots, analyzeShot, pocketNameVi } from './coach.js';
import { createGame, applyShot, cuePlacement, legalTargets, groupRemaining, isOnEight, GROUP_NAMES, rankOf, suitOf, rankName, MAX_CARD_FOULS } from './rules.js';
import { newTrack, track, scored, planCarom, CAROM_LEVELS } from './carom.js';
import { poolColor, caromColor } from './looks.js';
import { createSkills } from './skills.js';
import { icon } from './icons.js';
import { isEmote } from './emotes.js';

const STATS_KEY = 'bt.match.v1';
const DEG = Math.PI / 180;
// aim / speed: standard deviation of the computer's execution error
const LEVELS = {
  easy:   { aim: 1.6 * DEG,  speed: 0.12,  refine: 0, tries: 0, powers: [1],            break: 6.5 },
  medium: { aim: 0.6 * DEG,  speed: 0.06,  refine: 2, tries: 4, powers: [1, 1.3],       break: 7.4 },
  hard:   { aim: 0.18 * DEG, speed: 0.025, refine: 4, tries: 8, powers: [1, 1.3, 0.8],  break: 8.2 },
};
// A match is played without training aids: no guides, no undo, no moving balls around.
const FREE = { place: true, undo: true, guide: true };
const MATCH_CAMERAS = ['stand', 'stance', 'top', 'free', 'overlap'];
const AI_LOCKS = { ...FREE, aim: true, power: true, spin: true, shoot: true };
const AIM_EVERY = 40;                 // ms between two 'aim' messages

export function matchStats() {
  try {
    const s = JSON.parse(localStorage.getItem(STATS_KEY));
    return { played: Number(s?.played) || 0, won: Number(s?.won) || 0 };
  } catch { return { played: 0, won: 0 }; }
}
function saveResult(won) {
  const s = matchStats();
  s.played++;
  if (won) s.won++;
  try { localStorage.setItem(STATS_KEY, JSON.stringify(s)); } catch { /* private mode: the match still works */ }
}

// ---------------------------------------------------------------- what happened in one shot (live and simulated)
const newRecord = () => ({ firstContact: null, pocketed: [], off: [], railAfterContact: false, rails: new Set(), calledPocket: null, track: newTrack() });
function record(r, ev) {
  track(r.track, ev);
  if (ev.type === 'ball') {
    if (r.firstContact === null && (ev.a === 0 || ev.b === 0)) r.firstContact = ev.a === 0 ? ev.b : ev.a;
  } else if (ev.type === 'cushion') {
    if (r.firstContact !== null) r.railAfterContact = true;
    if (ev.a !== 0) r.rails.add(ev.a);
  } else if (ev.type === 'pocket') r.pocketed.push({ id: ev.a, pocket: ev.pocket });
  else if (ev.type === 'off') r.off.push(ev.a);
}
const summaryOf = (r) => ({
  firstContact: r.firstContact, pocketed: r.pocketed, off: r.off, scratch: r.pocketed.some((p) => p.id === 0) || r.off.includes(0),
  railAfterContact: r.railAfterContact, breakRailBalls: r.rails.size, calledPocket: r.calledPocket,
  cueContacts: r.track.contacts, cushionsBeforeSecond: r.track.cushions,
});
function simulate(balls, shot) {
  const b = cloneBalls(balls);
  strike(b.find((x) => x.id === 0), shot);
  const r = newRecord();
  for (let t = 0; t < 40; t += TICK) {
    for (const ev of step(b, TICK)) record(r, ev);
    if (allStopped(b)) break;
  }
  return { balls: b, summary: summaryOf(r) };
}

// ---------------------------------------------------------------- messages of the other device: nothing in them is trusted
const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const isPocket = (v) => Number.isInteger(v) && v >= 0 && v < TABLE.pockets.length;
const isBall = (v) => Number.isInteger(v) && v >= 0 && v <= 15;
export function readShot(s) {
  if (!s || !num(s.angle, -7, 7) || !num(s.power, 0, 9) || !num(s.spinX, -1, 1) || !num(s.spinY, -1, 1)) return null;
  const shot = { angle: s.angle, power: s.power, spinX: s.spinX, spinY: s.spinY };
  if (s.jump !== undefined) { if (!num(s.jump, 0, 1)) return null; shot.jump = s.jump; }   // a version without jumps does not send it
  return shot;
}
/** What the other device's clock shows, from questions and their answers. The quickest answer of the last ones is the most exact: it waited
 *  nowhere. reply(m, now) takes an answer; ago(at, now): seconds since the other clock showed `at`, 0 while nothing is known. */
export function peerClock() {
  const seen = [];
  return {
    reply(m, now) {
      if (!num(m.echo, 0, now) || !num(m.now, 0, 1e12)) return;
      seen.push({ trip: now - m.echo, ahead: m.now - (m.echo + now) / 2 });
      if (seen.length > 12) seen.shift();
    },
    ago(at, now) {
      if (!seen.length || !num(at, 0, 1e12)) return 0;
      const best = seen.reduce((a, b) => (b.trip < a.trip ? b : a));
      return Math.min(1, Math.max(0, (now + best.ahead - at) / 1000));
    },
  };
}
/** A table is accepted only with exactly the balls this device has. */
export function readTable(list, ids) {
  if (!Array.isArray(list) || list.length !== ids.length) return null;
  const left = new Set(ids), out = [];
  for (const b of list) {
    if (!b || !left.delete(b.id) || typeof b.pocketed !== 'boolean') return null;
    if (!num(b.x, -TABLE.L, TABLE.L) || !num(b.z, -TABLE.W, TABLE.W)) return null;
    out.push({ id: b.id, x: b.x, z: b.z, pocketed: b.pocketed });
  }
  return out;
}
export function readSummary(s) {
  if (!s || !(s.firstContact === null || isBall(s.firstContact)) || !(s.calledPocket === null || isPocket(s.calledPocket))) return null;
  if (!Array.isArray(s.pocketed) || s.pocketed.length > 16 || !s.pocketed.every((p) => p && isBall(p.id) && isPocket(p.pocket))) return null;
  if (!Number.isInteger(s.breakRailBalls) || !num(s.breakRailBalls, 0, 15)) return null;
  const hits = s.cueContacts ?? [], cushions = s.cushionsBeforeSecond ?? 0;     // three-cushion
  if (!Array.isArray(hits) || hits.length > 2 || !hits.every((id) => isBall(id) && id > 0) || new Set(hits).size !== hits.length) return null;
  if (!Number.isInteger(cushions) || !num(cushions, 0, 999)) return null;
  const off = s.off ?? [];
  if (!Array.isArray(off) || off.length > 16 || !off.every(isBall) || new Set(off).size !== off.length) return null;
  const pocketed = s.pocketed.map((p) => ({ id: p.id, pocket: p.pocket }));
  return {
    firstContact: s.firstContact, pocketed, off: [...off], scratch: pocketed.some((p) => p.id === 0) || off.includes(0),
    railAfterContact: !!s.railAfterContact, breakRailBalls: s.breakRailBalls, calledPocket: s.calledPocket,
    cueContacts: [...hits], cushionsBeforeSecond: cushions,
  };
}

const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const nearestPocket = (p) => TABLE.pockets.reduce((best, k, i) => (dist(p, k) < dist(p, TABLE.pockets[best]) ? i : best), 0);

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function button(cls, text, onClick) {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}
function ballIcon(id, numbered = false) {
  const color = poolColor(id);
  const i = el('span', `mb-ball${id > 8 ? ' stripe' : ''}${id === 8 ? ' eight' : ''}${numbered ? ' num' : ''}`);
  i.style.setProperty('--ball', color);
  i.title = `Bi ${id}`;
  i.setAttribute('role', 'img');
  i.setAttribute('aria-label', `Bi ${id}`);
  if (numbered) i.append(el('b', '', String(id)));
  return i;
}

export function createMatch(game, stage, { onExit = () => {}, onLayout = () => {}, onStart = () => {}, onOver = () => {}, onEmote = () => {} } = {}) {
  let active = false, paused = false, over = false;
  let opts = null, rules = null, rec = null, message = '', called = null, choosing = false;
  let againBtn = null;
  let bar = null, sides = [], msgEl = null, foldTimer = 0, held = false, moveBtn = null, pocketBtn = null, callBox = null, dialog = null;
  let follow = 0;                     // animation frame that keeps the pocket buttons on their pockets
  let dock = null, hand = null;       // bottom centre: the cards and the skill bar
  let foulBox = null, foulTimer = 0;  // the notice under the score bar after a foul
  const skills = createSkills(game, { onChange: () => render() });
  let net = null;                     // {link, me, inbox, busy, ...} while the opponent is another device
  let run = 0;                        // bumps on every start / stop / new computer turn: stale async work bails out
  const timers = new Set();

  // ------------------------------------------------------------ cat reactions: shown on the side of the player who sends them
  const side = (player) => (player === 0 ? 'left' : 'right');
  /** The person at this device reacts. false = no match running (the caller shows it on its own). */
  function emote(id) {
    if (!active) return false;
    onEmote(id, side(net ? net.me : opts.opponent === 'ai' ? 0 : rules.turn));
    net?.link.send({ t: 'emote', id });
    return true;
  }

  // ------------------------------------------------------------ pausable timers
  const arm = (t) => {
    t.since = performance.now();
    t.id = setTimeout(() => { timers.delete(t); t.done(); }, t.left);
  };
  const sleep = (ms) => new Promise((done) => {
    const t = { left: ms, done, id: 0, since: 0 };
    timers.add(t);
    if (!paused) arm(t);
  });
  function clearTimers() { for (const t of timers) clearTimeout(t.id); timers.clear(); }

  const isAI = (player = rules.turn) => opts.opponent === 'ai' && player === 1;
  const isLocal = (player = rules.turn) => (net ? player === net.me : !isAI(player));   // plays on this device
  const free = () => (net ? { ...FREE, replay: true } : FREE);                          // a replay would hold up the other device
  const name = (player) => opts.names[player];
  const tableIds = () => game.balls.filter((b) => b.id !== 0 && !b.pocketed).map((b) => b.id);
  const needsCall = () => !over && isOnEight(rules);

  // ------------------------------------------------------------ view
  function build() {
    bar = el('div');
    bar.id = 'match-bar';
    sides = [0, 1].map((i) => {
      const side = el('div', `mb-side p${i}`);
      const top = el('div', 'mb-name');
      top.append(icon('chevron-right', 12), el('span', 'mb-who', name(i)));
      const sub = el('div', 'mb-sub');
      side.append(top, sub);
      return { side, sub };
    });
    const line = el('div', 'mb-line');
    msgEl = el('div', 'mb-msg');
    msgEl.setAttribute('aria-live', 'polite');
    line.append(msgEl);
    bar.append(sides[0].side, sides[1].side, line);   // a plate in each top corner; the line hangs under the one at the table
    stage.append(bar);
    // moving the cue ball and changing the pocket sit under the thumb, at the top of the shoot column, not in the score board
    moveBtn = button('mb-move mb-icon', undefined, letPlace);
    moveBtn.append(icon('ball-move', 22));
    moveBtn.title = 'Di chuyển bi cái';
    moveBtn.setAttribute('aria-label', moveBtn.title);
    pocketBtn = button('mb-move mb-icon', undefined, () => { choosing = true; render(); });
    pocketBtn.append(icon('pocket-change', 22));
    pocketBtn.title = 'Đổi lỗ cho bi 8';
    pocketBtn.setAttribute('aria-label', pocketBtn.title);
    moveBtn.hidden = pocketBtn.hidden = true;
    stage.querySelector('#shoot-cluster')?.prepend(moveBtn, pocketBtn);
    // the 8 is called on the table itself: a button over each pocket, in a layer that lets every other touch through
    callBox = el('div', 'mb-call');
    callBox.hidden = true;
    TABLE.pockets.forEach((_, i) => {
      const b = button('mb-pocket', undefined, () => callPocket(i));
      b.dataset.pocket = i;
      b.setAttribute('aria-label', pocketNameVi(i));
      b.title = pocketNameVi(i);
      callBox.append(b);
    });
    stage.append(callBox);
    dock = el('div'); dock.id = 'fun-dock';
    if (rules.type === 'cards') { hand = el('div', 'fd-hand'); hand.setAttribute('role', 'group'); dock.append(hand); hand.addEventListener('pointerdown', (e) => e.stopPropagation()); }
    if (opts.skills) skills.start(dock, { name, isAI });
    stage.append(dock);
    foulBox = el('div', 'mb-foul');
    foulBox.setAttribute('role', 'status');
    stage.append(foulBox);
    stage.parentElement.classList.add('match-on');   // hides the training panel tab: an exercise would replace the table
  }

  const SUITS = ['♠', '♥', '♦', '♣'];
  let shown = '';
  /** The cards of the player at this device, big enough to read; the opponent's are only counted. A tap finds the ball on the table. */
  function renderHand() {
    if (!hand) return;
    const who = opts.opponent === 'ai' ? 0 : over ? rules.winner : rules.turn, key = who + ':' + rules.hands[who].join();
    if (key === shown) return;
    shown = key;
    hand.setAttribute('aria-label', `Bài của ${name(who)}`);
    hand.replaceChildren(...rules.hands[who].map((c, i) => {
      const rank = rankOf(c), b = button(`fd-card${suitOf(c) === 1 || suitOf(c) === 2 ? ' red' : ''}`, undefined, () => { b.blur(); game.highlightBall(rank); clearTimeout(b.timer); b.timer = setTimeout(() => game.highlightBall(null), 2500); });
      b.style.setProperty('--i', i);
      b.title = `Lá ${rankName(rank)}: ăn bi ${rank}. Chạm để tìm bi trên bàn.`;
      b.setAttribute('aria-label', b.title);
      b.append(el('b', '', rankName(rank)), el('span', '', SUITS[suitOf(c)]), ballIcon(rank, true));
      return b;
    }));
  }

  /** Fouls in the score bar: a sign and a number, out of how many where that many lose the game. */
  function foulMark(n) {
    const limit = foulLimit(), m = el('span', 'mb-fouls');
    m.append(icon('triangle-alert', 13), el('b', '', limit ? `${n}/${limit}` : String(n)));
    m.title = rules.type === '9ball' ? `${n} lỗi liên tiếp, đủ ${limit} là thua` : limit ? `${n} lỗi, quá ${limit} là thua` : `${n} lỗi liên tiếp`;
    m.setAttribute('role', 'img');
    m.setAttribute('aria-label', m.title);
    return m;
  }
  const foulLimit = () => (rules.type === '9ball' ? 3 : rules.type === 'cards' ? MAX_CARD_FOULS : 0);

  function render() {
    if (!active || !bar) return;
    renderHand();
    bar.classList.toggle('over', over);
    bar.dataset.turn = over ? rules.winner ?? rules.turn : rules.turn;
    sides.forEach(({ side, sub }, i) => {
      const turn = over ? rules.winner === i : rules.turn === i;
      side.classList.toggle('on', turn);
      side.setAttribute('aria-current', String(turn));
      const parts = [];
      if (rules.type === '3cushion') {
        const own = el('span', 'mb-ball');
        own.style.setProperty('--ball', caromColor(i));
        own.title = i ? 'Đánh bi vàng' : 'Đánh bi trắng';
        const pts = el('span', 'mb-points', String(rules.scores[i]));
        pts.append(el('i', '', `/${rules.target}`));
        parts.push(own, pts, el('span', 'mb-note', turn && rules.run > 1 && !over ? `loạt ${rules.run}` : `${rules.innings[i]} lượt`));
      } else if (rules.type === 'cards') {
        const n = el('span', 'mb-cards');
        n.append(el('i'), el('span', '', `${rules.hands[i].length} lá`));
        parts.push(n);
      } else if (rules.type === '8ball') {
        const rem = groupRemaining(rules, i);
        if (rem) {
          const balls = el('span', 'mb-balls');
          balls.title = GROUP_NAMES[rules.groups[i]];
          balls.append(...(rem.length ? rem : [8]).map((id) => ballIcon(id, true)));
          parts.push(balls);
        } else parts.push(el('span', 'mb-note', 'Chưa chia nhóm'));
      } else if (turn && !over) {
        const next = el('span', 'mb-balls');
        next.append(el('span', 'mb-note', 'Bi tiếp'), ballIcon(legalTargets(rules)[0], true));
        parts.push(next);
      }
      if (rules.fouls[i]) parts.push(foulMark(rules.fouls[i]));
      if (skills.isOn()) { const e = el('span', 'mb-energy', `⚡${skills.energy(i)}`); e.title = 'Năng lượng kỹ năng'; parts.push(e); }
      sub.replaceChildren(...parts);
    });

    const humanTurn = !over && isLocal();
    const call = humanTurn && needsCall() && game.state !== 'rolling';
    let text = net?.stalled && !over ? `Đang chờ tín hiệu từ ${name(1 - net.me)}…` : message;
    if (rec && rules.type === '3cushion' && !over) text = progress(rec.track);
    if (call && (called === null || choosing)) text = 'Chạm vào lỗ sẽ đưa bi 8 vào';
    else if (call) text = `Bi 8 vào ${pocketNameVi(called)}`;
    const changed = msgEl.textContent !== text;
    if (changed) {                                    // replayed only for a new message, not on every render
      msgEl.textContent = text;
      msgEl.classList.remove('fresh');
      void msgEl.offsetWidth;
      msgEl.classList.add('fresh');
    }
    msgEl.title = text;
    // the line folds away once read, except while it is an instruction, a wait or a running count
    fold(changed, call || !!(net?.stalled && !over) || !!(rec && rules.type === '3cushion' && !over));
    // the buttons leave the table once a pocket is chosen
    showCall(call && (called === null || choosing));
    pocketBtn.hidden = !(call && callBox.hidden);
    for (const b of callBox.children) {
      const i = Number(b.dataset.pocket), on = i === called;
      b.classList.toggle('on', on);
      b.classList.toggle('blocked', i === getBlockedPocket());
      b.setAttribute('aria-pressed', String(on));
    }
    // a pocket button may reach up to it, and the cue ball can be dragged anyway
    moveBtn.hidden = !callBox.hidden || !pocketBtn.hidden || !(humanTurn && cuePlacement(rules) && game.state !== 'rolling');
  }

  function fold(changed, hold) {
    if (hold || changed || held) {
      clearTimeout(foldTimer);
      bar.classList.toggle('quiet', !msgEl.textContent);
      if (!hold) foldTimer = setTimeout(() => bar?.classList.add('quiet'), 4000);
    }
    held = hold;
  }

  /** All six pockets are only in sight from above, so the camera is borrowed for as long as the buttons are up. */
  function showCall(on) {
    if (callBox.hidden !== on) return;
    callBox.hidden = !on;
    game.holdTopView(on);
    if (on) placeCall();
    else cancelAnimationFrame(follow);
  }
  /** Every frame, as the camera may be moving. Styles are written only when a button has to move. */
  function placeCall() {
    follow = requestAnimationFrame(placeCall);
    const w = stage.clientWidth, h = stage.clientHeight, edge = 30;   // half a button
    for (const b of callBox.children) {
      const p = game.projectPoint(game.pocketMouth(b.dataset.pocket));
      const at = p && p.x >= 0 && p.x <= w && p.y >= 0 && p.y <= h
        ? `translate(${Math.round(Math.min(w - edge, Math.max(edge, p.x)))}px, ${Math.round(Math.min(h - edge, Math.max(edge, p.y)))}px)` : '';
      if (b.at === at) continue;
      b.at = at;
      b.style.transform = at;
      b.style.visibility = at ? '' : 'hidden';        // behind the camera or off the stage
    }
  }

  /** What the rolling stroke has so far: the cushions are counted out loud, like a referee does. */
  function progress(t) {
    if (t.contacts.length > 1) return scored(t) ? 'Đủ 3 băng, ghi điểm!' : `Mới ${t.cushions} băng, chưa đủ`;
    return `${t.cushions} băng · ${t.contacts.length ? 'đã chạm 1 bi' : 'chưa chạm bi'}`;
  }

  function callPocket(i) {
    if (!active || over || !isLocal() || game.state === 'rolling') return;
    choosing = false;
    if (i !== called) {                              // the marked one again: only closes the buttons
      called = i;
      net?.link.send({ t: 'call', pocket: i });
      game.highlightPocket(i);
      game.lockInput(free());
    }
    render();
  }

  function askAgain(btn) {
    net.again = true;
    btn.disabled = true;
    btn.textContent = `Đợi ${name(1 - net.me)}…`;
    net.link.send({ t: 'again' });
    restartNet();
  }
  /** Both want another game: the host racks and tells the other device. */
  function restartNet() {
    if (!net?.again || !net.theirAgain || net.me !== 0) return;
    const breaker = 1 - rules.breaker;
    const balls = createRack(opts.game).map((b) => ({ id: b.id, x: b.pos.x, z: b.pos.z }));
    net.link.send({ t: 'start', game: opts.game, breaker, balls });
    start({ ...opts, breaker, balls, link: net.link, me: net.me });
  }

  function noRematch() {
    againBtn.disabled = true;
    againBtn.textContent = net.gone === 'left' ? `${name(1 - net.me)} đã rời trận` : 'Mất kết nối';
  }
  /** The other device is gone: the match cannot go on. */
  function showLost(reason) {
    hideFoul();
    dialog?.remove();
    dialog = el('div', 'mb-result');
    const card = el('div', 'mb-card'), who = name(1 - net.me);
    card.setAttribute('role', 'alertdialog');
    card.setAttribute('aria-label', 'Mất kết nối');
    const back = button('mb-primary', 'Về menu', () => onExit());
    const actions = el('div', 'mb-actions');
    actions.append(back);
    card.append(el('h2', '', reason === 'left' ? `${who} đã rời trận` : 'Mất kết nối'),
      el('p', '', reason === 'left' ? 'Trận đấu kết thúc tại đây.' : `Không còn nhận được tín hiệu từ ${who}. Hai máy cần ở gần nhau và cùng mạng.`), actions);
    dialog.append(card);
    stage.append(dialog);
    back.focus({ preventScroll: true });
  }

  function scoreLines() {
    if (rules.type !== '3cushion') return [];
    const avg = (i) => (rules.innings[i] ? rules.scores[i] / rules.innings[i] : 0).toFixed(2).replace('.', ',');
    const t = el('div', 'mb-score');
    [0, 1].forEach((i) => t.append(el('span', 'mb-score-n', name(i)), el('b', '', String(rules.scores[i])), el('small', '', `Trung bình ${avg(i)} · loạt dài nhất ${rules.best[i]}`)));
    return [t];
  }

  function showResult() {
    hideFoul();
    dialog = el('div', 'mb-result');
    const card = el('div', 'mb-card');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', 'Kết quả trận đấu');
    const again = button('mb-primary', net?.theirAgain ? 'Chơi lại (bạn kia đã sẵn sàng)' : 'Chơi lại',
      () => (net ? askAgain(again) : start({ ...opts, breaker: 1 - rules.breaker })));
    againBtn = again;
    if (net?.gone) noRematch();
    const actions = el('div', 'mb-actions');
    actions.append(button('mb-secondary', 'Về menu', () => onExit()), again);
    card.append(el('h2', '', `${name(rules.winner)} thắng`), el('p', '', rules.reason), ...scoreLines(), actions);
    dialog.append(card);
    stage.append(dialog);
    again.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------ the foul notice: once, under the score bar, and gone by itself
  function showFoul(out, who) {
    const tag = el('div', 'mb-foul-tag');
    tag.append(icon('triangle-alert', 18), el('b', '', 'LỖI'));
    const limit = foulLimit(), n = rules.fouls[who];
    if (limit && n > 0) {                             // how close the one who fouled is to losing by it
      const pips = el('span', 'mb-foul-count');
      pips.setAttribute('role', 'img');
      pips.setAttribute('aria-label', `Lỗi ${n}/${limit}`);
      for (let i = 0; i < limit; i++) pips.append(el('i', i < n ? 'on' : ''));
      tag.append(pips);
    }
    const next = [`${name(out.turn)} được đặt bi cái`];
    if (out.spot.length) next.push(`Bi ${out.spot.join(', ')} được đặt lại`);
    if (out.events.some((e) => e.type === 'cards' && e.drawn != null)) next.push('Bốc thêm 1 lá');
    const words = el('div', 'mb-foul-text');
    words.append(el('b', '', out.foul.text), el('span', '', next.join(' · ')));
    hideFoul();
    foulBox.replaceChildren(tag, words);
    void foulBox.offsetWidth;                         // a second foul in a row plays again
    foulBox.classList.add('show');
    foulTimer = setTimeout(hideFoul, 3000);           // the length of the animation in match.css
  }
  function hideFoul() {
    clearTimeout(foulTimer);
    foulBox?.classList.remove('show');
  }
  /** An announcement takes the notice's place: toasts are hidden while it is up. */
  function say(text, ms) { hideFoul(); game.toast(text, ms); }

  // ------------------------------------------------------------ flow
  function letPlace() { game.setBallInHand(true, { behindLine: cuePlacement(rules) === 'kitchen' }); }
  function beginTurn() {
    skills.turn(rules.turn);
    if (rules.type === '3cushion') game.setCueOwner(rules.turn);
    game.highlightBall(null);
    called = null;
    choosing = false;
    game.highlightPocket(null);
    if (isAI()) {
      game.lockInput(AI_LOCKS);
      render();
      computerTurn(++run);
      return;
    }
    if (!isLocal()) {
      game.lockInput({ ...AI_LOCKS, replay: true });
      render();
      return;
    }
    game.lockInput({ ...free(), shoot: needsCall() });
    if (cuePlacement(rules)) letPlace();
    if (!rules.breaking) game.aimAfresh(legalTargets(rules, tableIds()));
    render();
    if (opts.opponent === 'ai' && skills.isOn() && !rules.breaking) mischief(++run);
  }

  function spot(id) {
    const x0 = TABLE.L / 4;
    // foot spot, else the nearest free point behind it on the long string, else in front of it
    for (let x = x0; x <= TABLE.L / 2 - R; x += 0.004) if (game.addBall(id, x, 0)) return;
    for (let x = x0; x >= -TABLE.L / 2 + R; x -= 0.004) if (game.addBall(id, x, 0)) return;
  }

  function finish() {
    hideFoul();
    over = true;
    skills.stop();
    run++;
    game.lockInput(net ? { ...AI_LOCKS, replay: true } : AI_LOCKS);
    game.setBallInHand(false);
    if (opts.opponent === 'ai' && !opts.skills && rules.type !== 'cards') saveResult(rules.winner === 0);
    render();
    onOver();
    const mine = run;
    sleep(800).then(() => { if (mine === run && active) showResult(); });
  }

  const onShoot = (shot) => {
    if (!active || over) return;
    hideFoul();
    if (net) {
      if (!isLocal()) return;                       // our animation of their stroke: they send the result
      net.link.send({ t: 'shoot', n: ++net.n, at: performance.now(), shot, balls: game.getTable(), called });
    }
    rec = newRecord();
    rec.calledPocket = called;
    game.setBallInHand(false);
    skills.shoot();
    render();
    if (opts.opponent === 'ai' && !isAI() && skills.isOn()) headwind(run);
  };
  const onPhysics = (ev) => {
    if (!rec) return;
    const before = rec.track.cushions + rec.track.contacts.length;
    record(rec, ev);
    skills.physics(ev);
    if (rules.type === '3cushion' && rec.track.cushions + rec.track.contacts.length !== before) render();
  };
  const onStopped = (res) => {
    if (!active || over || !rec) return;
    const r = rec;
    rec = null;
    r.pocketed = res.pocketed;
    r.firstContact = res.firstContact ? res.firstContact.ballId : null;
    const summary = summaryOf(r);
    settle(summary, () => net?.link.send({ t: 'result', n: net.n, balls: game.getTable(), summary }));
  };
  /** The referee's verdict on a finished shot. `spotted` runs once the balls it puts back are on the table. */
  function settle(summary, spotted, spotBalls = true) {
    const before = rules.turn;
    const out = applyShot(rules, summary);
    rules = out.state;
    if (!out.foul) skills.pots(before, out.events.find((e) => e.type === 'pot')?.ids.length || 0);
    if (spotBalls) for (const id of out.spot) spot(id);
    spotted?.();
    // the notice tells what the foul was; the score bar only what to do now
    message = !out.foul || out.winner !== null ? out.message : isLocal(out.turn) ? 'Được đặt bi cái' : `${name(out.turn)} được đặt bi cái`;
    if (out.winner !== null) { finish(); return; }
    // a new shooter gets a neutral cue: never the previous player's (or the computer's) spin and speed
    if (out.turn !== before) game.setShot({ spinX: 0, spinY: 0, jump: 0, power: 1.25 });
    beginTurn();
    if (out.foul) showFoul(out, before);
    else if (out.turn !== before) game.toast(`${message} Lượt của ${name(out.turn)}.`, 2600);
  }

  // ------------------------------------------------------------ player on another device
  // Messages are handled strictly in order, one at a time: a 'result' waits until our animation of that stroke has stopped,
  // and the next 'shoot' waits for the 'result' before it. The shooter's device is the authority for its own shot.
  function connect(link, me) {
    if (net?.link === link) {
      Object.assign(net, { n: 0, again: false, theirAgain: false, target: null, sent: '' });
      return;
    }
    const on = { message: (m) => {
      if (m.t === 'emote') {                          // at once, not behind a rolling stroke; at most about one a second gets through
        const t = performance.now();
        if (isEmote(m.id) && t - mine.emoteAt > 700) { mine.emoteAt = t; onEmote(m.id, side(1 - mine.me)); }
        return;
      }
      if (m.t === 'clock') {                          // at once too: the answer is a measurement
        if (m.echo === undefined) link.send({ t: 'clock', echo: m.at, now: performance.now() }); else mine.clock.reply(m, performance.now());
        return;
      }
      mine.inbox.push(m); drain(mine);
    }, closed: (c) => { mine.closing = c?.reason || 'lost'; if (!mine.busy) lost(mine, mine.closing); }, stalled: (s) => { mine.stalled = !!s; render(); } };
    const mine = { link, me, on, inbox: [], busy: false, closing: null, emoteAt: -Infinity, n: 0, again: false, theirAgain: false, gone: null, stalled: false, target: null, sent: '', tick: 0, clock: peerClock(), asked: -Infinity };
    net = mine;
    for (const [evt, cb] of Object.entries(on)) link.on(evt, cb);
    mine.tick = setInterval(() => netTick(mine), 20);
  }
  function disconnect() {
    if (!net) return;
    const { link, on, tick } = net;
    net = null;
    clearInterval(tick);
    for (const [evt, cb] of Object.entries(on)) link.off(evt, cb);
    link.close();
  }
  function lost(mine, reason) {
    if (mine !== net || mine.gone) return;
    mine.gone = reason === 'left' ? 'left' : 'lost';
    mine.stalled = false;
    if (over) { if (dialog) noRematch(); return; }    // the match was finished: its result stays on screen
    run++;
    over = true;
    game.lockInput({ ...AI_LOCKS, replay: true });
    game.setBallInHand(false);
    render();
    showLost(mine.gone);
  }

  let lastAim = 0;
  function netTick(mine) {
    const t = performance.now();
    if (mine === net && !mine.gone && t - mine.asked > 1000) { mine.asked = t; mine.link.send({ t: 'clock', at: t }); }
    if (mine !== net || !active || over || game.state === 'rolling') return;
    if (isLocal()) {
      const now = performance.now();
      if (now - lastAim < AIM_EVERY) return;
      const c = game.balls.find((b) => b.id === 0);
      const r = (v) => Math.round(v * 1e5) / 1e5, s = game.getShot();
      const m = { t: 'aim', angle: r(s.angle), power: r(s.power), spinX: r(s.spinX), spinY: r(s.spinY), jump: s.jump, x: r(c.pos.x), z: r(c.pos.z) };
      const key = JSON.stringify(m);
      if (key === mine.sent) return;
      mine.sent = key; lastAim = now;
      mine.link.send(m);
    } else if (mine.target && game.state === 'aiming') {
      // glide towards the last known aim: 25 updates a second would look like stutter
      const s = game.getShot(), g = mine.target;
      const d = Math.atan2(Math.sin(g.angle - s.angle), Math.cos(g.angle - s.angle)), k = Math.abs(d) < 1e-5 ? 1 : 0.4;
      game.setShot({ angle: s.angle + d * k, power: g.power, spinX: g.spinX, spinY: g.spinY, jump: g.jump || 0 });
      if (k === 1) mine.target = null;
    }
  }

  async function drain(mine) {
    if (mine.busy) return;
    mine.busy = true;
    try {
      while (mine === net && mine.inbox.length) {
        const m = mine.inbox.shift();
        if (m.t === 'aim' && mine.inbox.length) continue;            // something newer is waiting
        if ((await receive(mine, m)) === false && mine === net) {
          console.error('network match: unusable message', m?.t);
          mine.link.close();
          lost(mine, 'error');
          return;
        }
      }
    } finally { mine.busy = false; }
    // the winner may leave at once: the last stroke is still played to its end here before the goodbye counts
    if (mine.closing) lost(mine, mine.closing);
  }
  const still = async (mine) => {                     // until no ball rolls here
    while (mine === net && game.state === 'rolling') await new Promise((done) => setTimeout(done, 8));
    return mine === net && active;
  };
  /** false = the two devices no longer agree on the match. */
  async function receive(mine, m) {
    const theirs = () => !over && !isLocal();
    switch (m.t) {
      case 'aim': {
        const s = readShot(m);
        if (!s || !theirs() || game.state === 'rolling') return true;
        mine.target = s;
        const where = cuePlacement(rules);
        if (where && num(m.x, -TABLE.L, where === 'kitchen' ? -TABLE.L / 4 + 1e-4 : TABLE.L) && num(m.z, -TABLE.W, TABLE.W)) game.placeCue(m.x, m.z);
        return true;
      }
      case 'call':
        if (!theirs() || !isPocket(m.pocket) || !needsCall()) return true;
        called = m.pocket;
        message = `${name(rules.turn)} chọn ${pocketNameVi(called)}.`;
        game.highlightPocket(called);
        render();
        return true;
      case 'shoot': {
        if (!(await still(mine))) return true;
        const shot = readShot(m.shot), table = readTable(m.balls, game.balls.map((b) => b.id));
        if (!shot || !table || !theirs() || m.n !== mine.n + 1) return false;
        mine.n = m.n;
        mine.target = null;
        game.syncTable(table);
        if (isPocket(m.called)) { called = m.called; game.highlightPocket(called); }
        game.setShot(shot);
        game.shoot({ exact: shot, lead: mine.clock.ago(m.at, performance.now()) });   // their cue is already moving: ours meets the ball together with it
        render();
        return true;
      }
      case 'result': {
        if (!(await still(mine))) return true;
        const summary = readSummary(m.summary);
        if (!summary || !theirs() || m.n !== mine.n || !Array.isArray(m.balls)) return false;
        const table = readTable(m.balls, game.balls.map((b) => b.id));
        if (!table) return false;
        game.syncTable(table);
        settle(summary, null, false);
        return true;
      }
      case 'again':
        if (!over) return true;
        mine.theirAgain = true;
        restartNet();
        if (mine === net && dialog && !mine.again) game.toast(`${name(1 - mine.me)} muốn chơi lại`, 2600);
        return true;
      case 'start': {
        if (mine.me !== 1 || !over || !mine.again || !['8ball', '9ball', '3cushion'].includes(m.game) || ![0, 1].includes(m.breaker)) return false;
        const ids = createRack(m.game).map((b) => b.id);
        const balls = readTable(Array.isArray(m.balls) ? m.balls.map((b) => ({ ...b, pocketed: false })) : null, ids);
        if (!balls) return false;
        start({ ...opts, game: m.game, breaker: m.breaker, balls, link: mine.link, me: 1 });
        return true;
      }
      default: return true;
    }
  }

  function start(o = {}) {
    stop({ keepLink: !!o.link && net?.link === o.link });
    const ai = o.opponent === 'ai';
    const names = o.names || [];
    opts = {
      game: o.game === '9ball' || o.game === '3cushion' || (o.game === 'cards' && !o.link) ? o.game : '8ball', target: o.target, skills: !!o.skills && !o.link && o.game !== '3cushion', opponent: ai ? 'ai' : o.link ? 'net' : 'human', level: LEVELS[o.level] ? o.level : 'medium',
      names: [String(names[0] || (ai ? 'Bạn' : 'Người chơi 1')), String(names[1] || (ai ? 'Máy' : 'Người chơi 2'))],
    };
    rules = createGame(opts.game, o.breaker, { target: opts.target });
    active = true; paused = false; over = false; rec = null; shown = '';
    if (o.link) connect(o.link, o.me === 1 ? 1 : 0);
    message = opts.game === '3cushion' ? `${name(rules.turn)} khai cuộc: chạm bi đỏ trước.` : `${name(rules.turn)} phá bi.`;
    game.setAids(false);
    game.allowCameras(MATCH_CAMERAS);
    if (o.balls) game.setLayout(o.balls, kindOf(opts.game)); else game.setRack(opts.game === 'cards' ? '8ball' : opts.game);
    if (opts.game === '3cushion') game.setCueOwner(rules.turn, true);   // ball 0 of the opening position already is the breaker's
    game.on('shoot', onShoot);
    game.on('physics', onPhysics);
    game.on('stopped', onStopped);
    build();
    beginTurn();
    onLayout();
    onStart();
  }

  function stop({ keepLink = false } = {}) {
    if (!active) return;
    if (!keepLink) disconnect();
    active = false; over = false; rec = null;
    run++;
    clearTimers();
    game.off('shoot', onShoot);
    game.off('physics', onPhysics);
    game.off('stopped', onStopped);
    game.setBallInHand(false);
    showCall(false);                                 // before allowCameras(null): the camera goes back to a match view
    game.setAids(true);
    game.allowCameras(null);
    game.lockInput({});
    game.highlightPocket(null);
    game.showMarkers([]);
    stage.parentElement.classList.remove('match-on');
    skills.stop();
    game.highlightBall(null);
    hideFoul();
    foulBox.remove(); foulBox = null;
    callBox.remove(); callBox = null;
    clearTimeout(foldTimer); held = false;
    moveBtn.remove(); pocketBtn.remove();
    bar.remove(); bar = null;
    dock.remove(); dock = null; hand = null;
    dialog?.remove(); dialog = null; againBtn = null;
    onLayout();
  }

  function pause(on) {
    if (net || !!on === paused) return;               // the other player does not wait for our menu
    paused = !!on;
    for (const t of timers) {
      if (paused) { clearTimeout(t.id); t.left = Math.max(0, t.left - (performance.now() - t.since)); }
      else arm(t);
    }
  }

  // ------------------------------------------------------------ the computer's tricks in the fun mode
  const MISCHIEF = { easy: 0.12, medium: 0.25, hard: 0.4 };
  /** Before the person's stroke: a hand over the pocket they most likely want, or a shaking cue. */
  async function mischief(mine) {
    await sleep(1100);
    const alive = () => active && !over && mine === run && isLocal() && game.state !== 'rolling';
    if (!alive() || Math.random() > MISCHIEF[opts.level]) return;
    if (skills.canUse(1, 'hand') && Math.random() < 0.7) {
      const best = bestShots(game.balls, { legalIds: legalTargets(rules, tableIds()), maxRefine: 0 }).find((s) => !s.blocked);
      if (best && skills.use(1, 'hand', best.pocket)) say(`${name(1)} che ${pocketNameVi(best.pocket)}!`, 2200);
    } else if (skills.use(1, 'shake')) say(`${name(1)} làm rung cơ của bạn!`, 2200);
  }
  /** While the person's balls roll: a gust at a ball that is about to drop. */
  async function headwind(mine) {
    if (Math.random() > MISCHIEF[opts.level]) return;
    const mineToo = () => active && !over && mine === run;
    for (let i = 0; i < 70 && mineToo(); i++) {
      await sleep(60);
      if (!mineToo() || !skills.canUse(1, 'wind')) return;
      if (game.state !== 'rolling') { if (i > 15) return; continue; }
      for (const b of game.balls) {
        const v = Math.hypot(b.vel.x, b.vel.z);
        if (b.id === 0 || b.pocketed || v < 0.15 || v > 1.6) continue;
        const p = TABLE.pockets[nearestPocket(b.pos)], d = dist(p, b.pos);
        if (d > 0.55 || d < 0.12 || ((p.x - b.pos.x) * b.vel.x + (p.z - b.pos.z) * b.vel.z) / (d * v) < 0.9) continue;
        const s = Math.random() < 0.5 ? 1 : -1;
        if (skills.wind(1, { x: b.pos.x, z: b.pos.z, dx: -b.vel.z / v * s, dz: b.vel.x / v * s })) say(`${name(1)} thổi gió!`, 1400);
        return;
      }
    }
  }

  // ------------------------------------------------------------ computer player
  async function computerTurn(mine) {
    const alive = () => active && !over && mine === run;
    let slice = 0;
    // long searches are cut into slices so no frame is held for more than a few tens of ms
    const breathe = async (force) => {
      if (force || performance.now() - slice > 16) { await sleep(0); slice = performance.now(); }
      return alive();
    };
    const L = rules.type === '3cushion' ? CAROM_LEVELS[opts.level] : LEVELS[opts.level];
    await sleep(600);
    while (alive() && game.state !== 'aiming') await sleep(150);   // a replay may be running
    if (!alive()) return;

    let plan = null;
    try {
      if (rules.type === '3cushion') plan = await threeCushion(breathe);
      else if (rules.breaking) plan = breakShot(L);
      else {
        if (rules.ballInHand) {
          await placeCueBall(breathe);
          if (!alive()) return;
          await sleep(350);
        }
        if (!(await breathe(true))) return;
        plan = await choose(L, breathe);
      }
    } catch (err) { console.error('computer player failed', err); }
    if (!alive()) return;
    plan ||= directShot(3);

    if (skills.isOn()) {
      const want = MISCHIEF[opts.level];
      if (rules.breaking) { if (Math.random() < 0.5 && skills.use(1, 'blast')) say(`${name(1)} dùng Phá bi`, 1600); }
      else if (plan.pocket !== undefined && plan.pocket !== getBlockedPocket() && Math.random() < want && skills.use(1, 'magnet', plan.pocket)) say(`${name(1)} dùng Lỗ hút`, 1600);
    }
    const angle = plan.angle + gauss() * L.aim * (rules.breaking ? 0.5 : 1);
    const power = Math.min(8.5, Math.max(0.5, plan.power * (1 + gauss() * L.speed)));
    if (isOnEight(rules)) {
      called = plan.pocket;
      game.highlightPocket(called);
      message = `${name(1)} chọn ${pocketNameVi(called)}.`;
    }
    const from = game.getShot().angle;
    const turn = Math.atan2(Math.sin(angle - from), Math.cos(angle - from));
    game.setShot({ spinX: plan.spinX || 0, spinY: plan.spinY || 0 });
    for (let k = 1; k <= 24 && alive(); k++) {
      const u = k / 24;
      game.setShot({ angle: from + turn * u * u * (3 - 2 * u) });
      await sleep(33);
    }
    await sleep(250);
    if (!alive()) return;
    game.setShot({ power });
    await sleep(350);
    while (alive() && game.state !== 'rolling') {
      if (game.state !== 'replay') { game.setShot({ angle, power, spinX: plan.spinX || 0, spinY: plan.spinY || 0 }); game.shoot(); }
      if (game.state !== 'rolling') await sleep(200);
    }
  }

  async function threeCushion(breathe) {
    if (!(await breathe(true))) return null;
    const search = planCarom(game.balls, opts.level, { opening: rules.breaking });
    for (;;) {
      const r = search.next();
      if (r.done) return r.value;
      if (!(await breathe())) return null;
    }
  }

  const cueBall = () => game.balls.find((b) => b.id === 0);
  const ballsById = (ids) => game.balls.filter((b) => ids.includes(b.id) && !b.pocketed);

  function directShot(power) {
    const c = cueBall().pos;
    const t = ballsById(legalTargets(rules, tableIds())).sort((a, b) => dist(c, a.pos) - dist(c, b.pos))[0];
    return t ? { angle: Math.atan2(t.pos.z - c.z, t.pos.x - c.x), power, pocket: nearestPocket(t.pos) } : { angle: 0, power, pocket: 0 };
  }
  function breakShot(L) {
    const s = directShot(L.break);
    return { ...s, angle: s.angle + (Math.random() - 0.5) * 0.3 * DEG };
  }

  // ball in hand: try straight-ish positions behind each legal ball and keep the easiest pot
  async function placeCueBall(breathe) {
    const sim = cloneBalls(game.balls);
    const cue = sim.find((b) => b.id === 0);
    const spots = [];
    for (const id of legalTargets(rules, tableIds())) {
      const T = sim.find((b) => b.id === id).pos;
      for (let p = 0; p < TABLE.pockets.length; p++) {
        if (p === getBlockedPocket()) continue;
        const k = TABLE.pockets[p];
        const dx = k.x * 0.97 - T.x, dz = k.z * 0.95 - T.z, len = Math.hypot(dx, dz) || 1;
        for (const away of [0.3, 0.18]) for (const cut of [0, 22 * DEG, -22 * DEG]) {
          const ux = (dx * Math.cos(cut) - dz * Math.sin(cut)) / len, uz = (dx * Math.sin(cut) + dz * Math.cos(cut)) / len;
          const x = T.x - (dx / len) * 2 * R - ux * away, z = T.z - (dz / len) * 2 * R - uz * away;
          if (Math.abs(x) > TABLE.L / 2 - R || Math.abs(z) > TABLE.W / 2 - R) continue;
          if (sim.some((b) => b.id !== 0 && !b.pocketed && Math.hypot(b.pos.x - x, b.pos.z - z) < 2 * R + 0.002)) continue;
          cue.pos.x = x; cue.pos.z = z; cue.pocketed = false;
          const a = analyzeShot(sim, id, p, { refine: false });
          if (a.makeable && !a.blocked) spots.push({ x, z, difficulty: a.difficulty });
          if (!(await breathe())) return;
        }
      }
    }
    spots.sort((a, b) => a.difficulty - b.difficulty);
    if (opts.level === 'easy') spots.splice(0, Math.floor(Math.random() * Math.min(10, spots.length)));
    spots.some((s) => game.placeCue(s.x, s.z));
  }

  // simulated result of a candidate, judged by the referee itself
  function judge(shot, pocket) {
    const sim = simulate(game.balls, shot);
    const eight = sim.summary.pocketed.find((p) => p.id === 8);
    const calledPocket = pocket ?? eight?.pocket ?? nearestPocket(ballsById([8])[0]?.pos || cueBall().pos);
    const out = applyShot(rules, { ...sim.summary, calledPocket });
    return { sim, out, calledPocket, legal: !out.foul && out.winner !== 1 - rules.turn };
  }
  const easiest = (balls, state) => bestShots(balls, { legalIds: legalTargets(state), maxRefine: 0 }).find((s) => !s.blocked);

  async function choose(L, breathe) {
    const legal = legalTargets(rules, tableIds());
    const shots = bestShots(game.balls, { legalIds: legal, maxRefine: L.refine }).filter((s) => !s.blocked && s.difficulty < 0.92 && s.pocket !== getBlockedPocket());
    if (!(await breathe(true))) return null;
    const asPlan = (s, k = 1) => ({ angle: s.aimAngle, pocket: s.pocket, ...s.recommended, power: s.recommended.power * k });

    if (!L.tries) {
      // a beginner takes one of the obvious pots without checking where anything else goes
      if (shots.length) return asPlan(shots[Math.floor(Math.random() * Math.random() * Math.min(4, shots.length))]);
    } else {
      let best = null;
      for (const s of shots.slice(0, L.tries)) {
        for (const k of L.powers) {
          const plan = asPlan(s, k);
          const j = judge(plan, s.pocket);
          const keeps = j.legal && (j.out.winner === rules.turn || j.out.turn === rules.turn);
          if (keeps) {
            let score = 2 - s.difficulty;
            if (rules.type === 'cards') score += 0.35 * (rules.hands[1].length - j.out.state.hands[1].length) - 0.25 * (rules.hands[0].length - j.out.state.hands[0].length);
            if (opts.level === 'hard' && j.out.winner === null) {
              const next = easiest(j.sim.balls, j.out.state);
              if (next) score += 0.6 * (1 - next.difficulty);
            }
            if (j.out.winner === rules.turn) score += 10;
            if (!best || score > best.score) best = { ...plan, score };
          }
          if (!(await breathe())) return null;
          if (best && opts.level === 'medium') return best;
        }
      }
      if (best) return best;
    }
    return legalHit(breathe);
  }

  // no pot on: find any stroke that the referee accepts (thin hits and cushions included); hard also leaves it difficult
  async function legalHit(breathe) {
    const c = cueBall().pos;
    const tries = [];
    for (const t of ballsById(legalTargets(rules, tableIds())).sort((a, b) => dist(c, a.pos) - dist(c, b.pos))) {
      const base = Math.atan2(t.pos.z - c.z, t.pos.x - c.x), d = dist(c, t.pos);
      for (const off of [0, 0.9, -0.9, 1.6, -1.6]) for (const power of [1.8, 3.2]) tries.push({ angle: base + Math.atan2(off * R, d), power });
    }
    for (const power of [2.8, 4.5]) for (let a = 0; a < 360; a += 3) tries.push({ angle: a * DEG, power });
    let best = null, found = 0;
    const want = opts.level === 'hard' ? 6 : 1;
    for (const shot of tries) {
      const j = judge(shot);
      if (j.legal) {
        const reply = want > 1 && j.out.winner === null ? easiest(j.sim.balls, j.out.state) : null;
        const score = j.out.winner === rules.turn ? 10 : reply ? reply.difficulty : 1;
        if (!best || score > best.score) best = { ...shot, pocket: j.calledPocket, score };
        if (++found >= want) break;
      }
      if (!(await breathe())) return null;
    }
    return best;
  }

  return { start, stop, pause, emote, skill: (id) => active && !over && !paused && skills.key(id), isActive: () => active, isNet: () => active && !!net };
}
