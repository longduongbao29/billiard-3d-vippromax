// Minimal stand-in for src/physics.js (contract shapes only) for coach tests. Not a real simulator.
export const BALL_R = 0.028575;
export const BALL_MASS = 0.17;
const s = 0.03;
export const TABLE = {
  L: 2.54, W: 1.27, cushionHeight: 0.036,
  pockets: [
    { name: 'corner-NW', x: -1.27, z: -0.635, r: 0.06 },
    { name: 'side-N', x: 0, z: -0.635 - s, r: 0.065 },
    { name: 'corner-NE', x: 1.27, z: -0.635, r: 0.06 },
    { name: 'corner-SW', x: -1.27, z: 0.635, r: 0.06 },
    { name: 'side-S', x: 0, z: 0.635 + s, r: 0.065 },
    { name: 'corner-SE', x: 1.27, z: 0.635, r: 0.06 },
  ],
  rails: [],
};
export function createRack(type) {
  const b = [{ id: 0, pos: { x: -0.635, z: 0 }, vel: { x: 0, z: 0 }, w: { x: 0, y: 0, z: 0 }, pocketed: false }];
  return b;
}
export function cloneBalls(balls) { return JSON.parse(JSON.stringify(balls)); }
// Straight-line approximation: cue hits first ball on its line, object goes along contact normal and drops if it
// passes within pocket.r of a pocket; cue follows the tangent line (stun).
export function predictPath(balls, shot) {
  const R = BALL_R;
  const cue = balls.find((b) => b.id === 0);
  const u = { x: Math.cos(shot.angle), z: Math.sin(shot.angle) };
  let best = null;
  for (const o of balls) {
    if (o.id === 0 || o.pocketed) continue;
    const dx = o.pos.x - cue.pos.x, dz = o.pos.z - cue.pos.z;
    const along = dx * u.x + dz * u.z, perp = dx * u.z - dz * u.x;
    if (along <= 0 || Math.abs(perp) >= 2 * R) continue;
    const t = along - Math.sqrt(4 * R * R - perp * perp);
    if (!best || t < best.t) best = { o, t };
  }
  const res = { paths: {}, firstContact: null, pocketed: [], scratch: false };
  if (!best) return res;
  const P = { x: cue.pos.x + u.x * best.t, z: cue.pos.z + u.z * best.t };
  const n = { x: best.o.pos.x - P.x, z: best.o.pos.z - P.z }; const nl = Math.hypot(n.x, n.z); n.x /= nl; n.z /= nl;
  res.firstContact = { ballId: best.o.id, cueAt: P };
  const reach = shot.power * 0.9;
  for (let i = 0; i < TABLE.pockets.length; i++) {
    const p = TABLE.pockets[i];
    const vx = p.x - best.o.pos.x, vz = p.z - best.o.pos.z;
    const al = vx * n.x + vz * n.z, pe = Math.abs(vx * n.z - vz * n.x);
    if (al > 0 && pe < p.r * 0.8 && al < reach) { res.pocketed.push({ id: best.o.id, pocket: i }); break; }
  }
  const dotun = u.x * n.x + u.z * n.z;
  const tg = { x: u.x - n.x * dotun, z: u.z - n.z * dotun };
  res.paths[0] = [{ x: cue.pos.x, z: cue.pos.z }, P, { x: P.x + tg.x * 0.5, z: P.z + tg.z * 0.5 }];
  return res;
}
