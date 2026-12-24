// Three-cushion: counting the cushions of a stroke and the computer player's search. Pure, no DOM. Ball 0 is always the shooter's own
// ball, 1 the opponent's, 2 red (app.js swaps 0 and 1 when the turn passes).
import { BALL_R as R, cloneBalls, strike, step, allStopped, TICK } from './physics.js';

/** What the cue ball did so far; feed it every physics event of the stroke in order. */
export const newTrack = () => ({ contacts: [], cushions: 0 });
export function track(t, ev) {
  if (t.contacts.length >= 2) return t;
  if (ev.type === 'ball' && (ev.a === 0 || ev.b === 0)) {
    const id = ev.a === 0 ? ev.b : ev.a;
    if (!t.contacts.includes(id)) t.contacts.push(id);
  } else if (ev.type === 'cushion' && ev.a === 0 && ev.speed > 0.05) t.cushions++;   // slower: a ball creeping along the rail, not a new cushion
  return t;
}
export const scored = (t, first) => t.contacts.length > 1 && t.cushions >= 3 && (first === undefined || t.contacts[0] === first);

/** Plays the stroke until the point is decided. */
export function tryStroke(balls, shot) {
  const b = cloneBalls(balls), cue = b.find((x) => x.id === 0), t = newTrack();
  strike(cue, shot);
  for (let i = 0; i < 2000 && t.contacts.length < 2 && !allStopped(b); i++) {
    for (const ev of step(b, TICK)) track(t, ev);
    if (cue.vel.x === 0 && cue.vel.z === 0) break;   // it could only be hit now, which does not score more cushions
  }
  return t;
}

const DEG = Math.PI / 180;
// aim, speed: standard deviation of the execution; ways: scoring strokes compared before one is chosen
export const CAROM_LEVELS = {
  easy: { aim: 0.9 * DEG, speed: 0.08, ways: 1 },
  medium: { aim: 0.6 * DEG, speed: 0.05, ways: 5 },
  hard: { aim: 0.32 * DEG, speed: 0.025, ways: 14 },
};

function shuffled(list, random) {
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  return list;
}

/**
 * The computer's stroke. A generator so that the caller can spread it over frames: it yields between simulations and returns
 * { angle, power, spinX, spinY, chance } — the most forgiving scoring stroke found, or a full hit when there is none.
 */
export function* planCarom(balls, level = 'medium', { opening = false, random = Math.random } = {}) {
  const L = CAROM_LEVELS[level] || CAROM_LEVELS.medium;
  const cue = balls.find((b) => b.id === 0).pos;
  const targets = balls.filter((b) => b.id !== 0 && (!opening || b.id === 2));
  const list = [];
  for (const t of targets) {
    const dx = t.pos.x - cue.x, dz = t.pos.z - cue.z, d = Math.hypot(dx, dz), base = Math.atan2(dz, dx);
    for (let k = -8; k <= 8; k++) for (const power of [2.6, 3.8, 5.2]) for (const spinX of [-0.7, 0, 0.7]) for (const spinY of [0.35, -0.2]) {
      list.push({ angle: base + Math.asin(Math.min(0.999, (k * 0.115 * 2 * R) / d)), power, spinX, spinY });
    }
  }
  const first = opening ? 2 : undefined;
  const good = [];
  for (const shot of shuffled(list, random)) {
    if (scored(tryStroke(balls, shot), first)) { good.push(shot); if (good.length >= L.ways) break; }
    yield;
  }
  let best = null;
  for (const shot of good) {
    let ok = 1;
    for (const [a, p] of [[-1, 0], [1, 0], [-2, 0], [2, 0], [0, 1], [0, -1]]) {
      if (scored(tryStroke(balls, { ...shot, angle: shot.angle + a * 0.2 * DEG, power: shot.power * (1 + p * 0.03) }), first)) ok++;
      yield;
    }
    if (!best || ok / 7 > best.chance) best = { ...shot, chance: ok / 7 };
  }
  if (best) return best;
  const t = targets[0].pos;
  return { angle: Math.atan2(t.z - cue.z, t.x - cue.x), power: 3.5, spinX: 0, spinY: 0, chance: 0 };
}
