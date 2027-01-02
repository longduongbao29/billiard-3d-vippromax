// Where the cue points when a new stroke begins. Left alone it keeps the direction of the last one, and since the cue ball ran
// that way until something stopped it, that is mostly straight into a cushion.
import { BALL_R as R } from './physics.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** The ball the cue ball would meet first going from c in direction `angle`, cushions left out; null = none. */
export function firstOnLine(balls, c, angle) {
  const ux = Math.cos(angle), uz = Math.sin(angle);
  let best = null, at = Infinity;
  for (const b of balls) {
    if (b.id === 0 || b.pocketed) continue;
    const dx = b.pos.x - c.x, dz = b.pos.z - c.z, along = dx * ux + dz * uz, off = Math.abs(dx * uz - dz * ux);
    if (along <= 0 || off >= 2 * R) continue;
    const hit = along - Math.sqrt(4 * R * R - off * off);
    if (hit < at) { at = hit; best = b; }
  }
  return best;
}

/**
 * The direction for a new stroke: at the middle of a ball that may be hit first. ids: those balls (null = any). keep: id of the ball
 * that was aimed at before, which stays the target if it can be (the cue ball was only moved by hand). Otherwise the nearest one in
 * sight, the nearest hidden one, or the middle of the table. null = there is nothing to turn for.
 */
export function freshAim(balls, ids = null, keep = null) {
  const cue = balls.find((b) => b.id === 0);
  if (!cue || cue.pocketed) return null;
  const c = cue.pos, to = (p) => Math.atan2(p.z - c.z, p.x - c.x);
  const all = balls.filter((b) => b.id !== 0 && !b.pocketed), legal = ids ? all.filter((b) => ids.includes(b.id)) : all;
  const near = (legal.length ? legal : all).sort((a, b) => dist(a.pos, c) - dist(b.pos, c));
  const open = near.filter((b) => firstOnLine(balls, c, to(b.pos)) === b);
  const target = open.find((b) => b.id === keep) || open[0] || near[0];
  if (target) return to(target.pos);
  return dist(c, { x: 0, z: 0 }) > R ? to({ x: 0, z: 0 }) : null;
}
