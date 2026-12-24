// Fun mode, the part without a screen: what each skill costs, how energy moves, and what the skills do to rolling balls.
// Pure functions on plain data (test/skills.test.mjs). The bar, the pictures and the wiring are in skills.js.
import { BALL_R as R, TABLE } from './physics.js';

/** kind: 'self' helps one's own next stroke, 'foe' spoils the opponent's next one, 'roll' works while balls are rolling, for either purpose. */
export const SKILLS = [
  { id: 'sight', name: 'Đường ngắm', kind: 'self', cost: 1, desc: 'Hiện trước đường chạy của mọi bi trên bàn trong cú này' },
  { id: 'guard', name: 'Chặn lỗ', kind: 'self', cost: 1, desc: 'Chọn một lỗ: cú này bi cái không rơi vào lỗ đó, bi khác vẫn vào được' },
  { id: 'magnet', name: 'Lỗ hút', kind: 'self', cost: 2, desc: 'Chọn một lỗ: bi mục tiêu lăn sát miệng lỗ được kéo nhẹ vào' },
  { id: 'blast', name: 'Phá bi', kind: 'self', cost: 3, desc: 'Bi cái chạm bi đầu tiên là đẩy các bi sát đó tách ra' },
  { id: 'wind', name: 'Thổi gió', kind: 'roll', cost: 1, desc: 'Khi bi đang lăn: vuốt trên bàn để thổi theo hướng vuốt, chạm để thổi bi ra xa' },
  { id: 'hand', name: 'Che lỗ', kind: 'foe', cost: 2, desc: 'Lấy tay che một lỗ trong cú tới của đối thủ' },
  { id: 'shake', name: 'Rung tay', kind: 'foe', cost: 2, desc: 'Cơ của đối thủ rung nhẹ trong cú tới' },
];
export const NEEDS_POCKET = new Set(['magnet', 'guard', 'hand']);
export const skillById = (id) => SKILLS.find((s) => s.id === id);

export const ENERGY_START = 1, ENERGY_MAX = 6;
export const WINDS = 2;                              // gusts per player in one stroke
const NONE = () => ({ sight: false, guard: null, magnet: null, blast: false, hand: null, shake: false });
/** next[p]: what is armed for player p's coming stroke, whoever put it there. Nothing is paid until that stroke is played. */
export const createState = () => ({ energy: [ENERGY_START, ENERGY_START], next: [NONE(), NONE()], winds: [0, 0] });
export const gain = (s, player, n = 1) => { s.energy[player] = Math.min(ENERGY_MAX, s.energy[player] + n); };
const target = (skill, player) => (skill.kind === 'foe' ? 1 - player : player);

const armed = (v) => v !== null && v !== false;
export const isArmed = (s, player, id) => { const k = skillById(id); return !!k && k.kind !== 'roll' && armed(s.next[target(k, player)][id]); };
const costOf = (set, kind) => SKILLS.reduce((n, k) => n + (k.kind === kind && armed(set[k.id]) ? k.cost : 0), 0);
/** What the player's armed skills will cost once they come into play. */
export const held = (s, player) => costOf(s.next[player], 'self') + costOf(s.next[1 - player], 'foe');
export const free = (s, player) => s.energy[player] - held(s, player);

export function canUse(s, player, id) {
  const k = skillById(id);
  if (!k || free(s, player) < k.cost || isArmed(s, player, id)) return false;   // one of a kind per stroke
  return k.kind !== 'roll' || s.winds[player] < WINDS;
}
/** Arms a skill (its energy is only held back); a gust of wind works at once and is paid at once. value: the pocket for 'magnet', 'guard' and 'hand'. false = not possible, nothing spent. */
export function use(s, player, id, value = true) {
  if (!canUse(s, player, id)) return false;
  const k = skillById(id);
  if (NEEDS_POCKET.has(id) && !TABLE.pockets[value]) return false;
  if (k.kind === 'roll') { s.energy[player] -= k.cost; s.winds[player]++; } else s.next[target(k, player)][id] = value;
  return true;
}
/** Takes back a skill whose stroke has not been played. Costs nothing. */
export function cancel(s, player, id) {
  if (!isArmed(s, player, id)) return false;
  s.next[target(skillById(id), player)][id] = NONE()[id];
  return true;
}
/** The player strikes: what was armed for this stroke is paid by whoever armed it. Returns what is in force. */
export function playStroke(s, player) {
  const live = s.next[player];
  s.energy[player] -= costOf(live, 'self');
  s.energy[1 - player] -= costOf(live, 'foe');
  s.next[player] = NONE(); s.winds = [0, 0];
  return live;
}
/** Balls potted without any help of one's own charge the energy: one each. */
export const charges = (s, player, live) => !s.winds[player] && !costOf(live, 'self');

// ---------------------------------------------------------------- forces
/** Changes the speed of a ball without making it slide: the spin of rolling changes along. */
function push(b, dvx, dvz) {
  b.vel.x += dvx; b.vel.z += dvz;
  b.w.x += dvz / R; b.w.z -= dvx / R;
}
const rolling = (b) => !b.pocketed && b.vel.x * b.vel.x + b.vel.z * b.vel.z > 4e-4;

export const GUST = { reach: 0.45, power: 1.3, time: 0.3 };   // m, m/s², s
/** gust: { x, z, dx, dz } — dx, dz a unit direction, or both 0 to blow away from the point. Only balls that already roll are moved. */
export function blow(balls, gust, dt) {
  for (const b of balls) {
    if (!rolling(b)) continue;
    const rx = b.pos.x - gust.x, rz = b.pos.z - gust.z, d = Math.hypot(rx, rz);
    if (d > GUST.reach) continue;
    const a = GUST.power * (1 - 0.6 * d / GUST.reach) * dt, away = !gust.dx && !gust.dz;
    if (away && d < 1e-6) continue;
    push(b, (away ? rx / d : gust.dx) * a, (away ? rz / d : gust.dz) * a);
  }
}
export const MAGNET = { reach: 0.2, power: 0.9 };
export function attract(balls, pocket, dt) {
  const p = TABLE.pockets[pocket];
  for (const b of balls) {
    if (b.id === 0 || !rolling(b)) continue;
    const dx = p.x - b.pos.x, dz = p.z - b.pos.z, d = Math.hypot(dx, dz);
    if (d < MAGNET.reach && d > 1e-6) push(b, dx / d * MAGNET.power * dt, dz / d * MAGNET.power * dt);
  }
}
export const BLAST = { reach: 0.24, speed: 0.8 };
export function explode(balls, x, z) {
  for (const b of balls) {
    if (b.id === 0 || b.pocketed) continue;
    const dx = b.pos.x - x, dz = b.pos.z - z, d = Math.hypot(dx, dz);
    if (d > BLAST.reach || d < 1e-6) continue;
    const v = BLAST.speed * (1 - 0.75 * d / BLAST.reach);
    push(b, dx / d * v, dz / d * v);
  }
}
/** The armed skills as opts for predictPath, so the shown paths are the ones the balls will take. */
export function preview(armedNow) {
  if (armedNow.magnet === null && !armedNow.blast) return {};
  let done = !armedNow.blast;
  return {
    before: (balls, dt) => { if (armedNow.magnet !== null) attract(balls, armedNow.magnet, dt); },
    after: (events, balls) => {
      if (done || !events.some((e) => e.type === 'ball' && (e.a === 0 || e.b === 0))) return;
      done = true;
      const c = balls.find((b) => b.id === 0).pos;
      explode(balls, c.x, c.z);
    },
  };
}
/** The wobble of a shaken cue at time t (s), in radians. */
export const wobble = (t) => (0.7 * Math.PI / 180) * (0.6 * Math.sin(t * 5.3) + 0.4 * Math.sin(t * 8.9 + 1));
