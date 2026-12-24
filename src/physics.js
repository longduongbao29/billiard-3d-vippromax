// Pool physics engine. Pure JS, zero imports, runs in Node and browsers.
// Units: m, s, rad, kg. Cloth plane is y = 0 (y up). Table lies in the (x, z) plane.
//
// Sign conventions (verified with cross products):
//  * Rolling forward along +x means w.z < 0 (w = (0,0,-v/R)); along +z means w.x > 0.
//    Slip velocity of the contact point is u = v + w x (0,-R,0) = (vx + R*wz, vz - R*wx).
//  * Vertical spin w.y > 0 is COUNTER-clockwise seen from above (right-handed, y up).
//    A tip offset to the RIGHT of the ball centre (seen from behind the cue, right = d x y)
//    gives torque = p x F = (a*right) x (P*d) = +y, hence spinX > 0 => w.y > 0 (CCW from above).
//    (Physically: the right edge of the ball is pushed forward, which is CCW seen from above.)

export let BALL_R = 0.028575;     // live binding: setTableKind changes it, so read it when it is used
export const BALL_MASS = 0.17;

export const SQUIRT = true;       // cue-ball deflection away from the side the tip hit
export const SQUIRT_DEG = 1.0;    // deflection at full side spin (|spinX| = 1)

// Tuned physical constants
export const PHYS = {
  G: 9.81,
  MU_SLIDE: 0.2,        // cloth sliding friction
  MU_ROLL: 0.01,        // rolling resistance (decel = MU_ROLL * G)
  SPIN_DECEL: 40,       // rad/s^2, linear decay of vertical spin (w.y)
  E_BALL: 0.95,         // ball-ball restitution
  MU_BALL: 0.04,        // ball-ball friction (throw + spin transfer)
  E_CUSHION: 0.75,      // cushion normal restitution
  MU_CUSHION: 0.3,      // cushion-ball friction limit (side-spin interaction)
  CUSHION_ROLL: 0,      // share of the forward roll the rubber takes away (pool: 0, as the lessons were tuned)
  CUSHION_SLIP_REF: 4.5, // m/s: slip speed at which cushion friction reaches MU_CUSHION
  CLIMB: 5.7,           // m/s: a ball driven straight into a rail faster than this climbs over it and leaves the table …
  CLIMB_ROLL: 0.2,      // … forward roll helps it up (this share of the rolling speed is added), backspin holds it down
  JUMP_ANGLE: 55,       // degrees: the steepest cue (shot.jump = 1)
  E_JUMP: 0.6,          // share of the downward speed that a ball struck from above gets back from the table …
  E_BED: 0.45,          // … and one that lands
  RAIL_TOP: 0.036,      // m: a ball this far above the cloth passes over the rail
  V_EPS: 1e-3,          // m/s : below this (and no spin) a ball is snapped to rest
  WY_EPS: 1.0,          // rad/s: vertical spin below this at rest is zeroed / ignored
  MAX_TRAVEL: 0.0015,   // m: max distance any ball moves in one substep
  H_MAX: 1 / 1000,      // s: largest substep
  H_MIN: 1 / 12000,     // s: smallest substep (9 m/s -> 0.75 mm)
};

let R = BALL_R;
const M = BALL_MASS;
const G = PHYS.G;
let I_BALL = 0.4 * M * R * R;
let TWO_R = 2 * R;
let TWO_R2 = TWO_R * TWO_R;

// ---------------------------------------------------------------------------
// Table geometry
// ---------------------------------------------------------------------------
const L = 2.54;
const W = 1.27;
let HL = L / 2;
let HW = W / 2;
const CORNER_MOUTH = 0.115;                 // distance between the two jaw points of a corner pocket
const SIDE_MOUTH = 0.13;                    // distance between the two jaw points of a side pocket
const CORNER_C = CORNER_MOUTH / Math.SQRT2; // jaw point distance from the corner along each rail
const SIDE_HALF = SIDE_MOUTH / 2;
const SIDE_S = 0.032;                       // side pocket centre sits this far outside the rail line
const CORNER_CAPTURE_R = 0.066;
const SIDE_CAPTURE_R = 0.055;

/** The game moves the balls in steps of exactly this many seconds, whatever the screen's frame rate. Where a step ends decides the last
 *  digits of a collision, and a break multiplies those into metres: only equal steps give two devices the same stroke. */
export const TICK = 0.01;

export const TABLE = {
  kind: 'pool',
  L, W,
  cushionHeight: 0.036,
  pockets: [
    { name: 'corner-NW', x: -HL, z: -HW, r: CORNER_CAPTURE_R },
    { name: 'side-N', x: 0, z: -HW - SIDE_S, r: SIDE_CAPTURE_R },
    { name: 'corner-NE', x: HL, z: -HW, r: CORNER_CAPTURE_R },
    { name: 'corner-SW', x: -HL, z: HW, r: CORNER_CAPTURE_R },
    { name: 'side-S', x: 0, z: HW + SIDE_S, r: SIDE_CAPTURE_R },
    { name: 'corner-SE', x: HL, z: HW, r: CORNER_CAPTURE_R },
  ],
  rails: [
    // north (z = -HW), inward normal +z
    { a: { x: -HL + CORNER_C, z: -HW }, b: { x: -SIDE_HALF, z: -HW }, n: { x: 0, z: 1 } },
    { a: { x: SIDE_HALF, z: -HW }, b: { x: HL - CORNER_C, z: -HW }, n: { x: 0, z: 1 } },
    // south (z = +HW), inward normal -z
    { a: { x: -HL + CORNER_C, z: HW }, b: { x: -SIDE_HALF, z: HW }, n: { x: 0, z: -1 } },
    { a: { x: SIDE_HALF, z: HW }, b: { x: HL - CORNER_C, z: HW }, n: { x: 0, z: -1 } },
    // west (x = -HL), inward normal +x
    { a: { x: -HL, z: -HW + CORNER_C }, b: { x: -HL, z: HW - CORNER_C }, n: { x: 1, z: 0 } },
    // east (x = +HL), inward normal -x
    { a: { x: HL, z: -HW + CORNER_C }, b: { x: HL, z: HW - CORNER_C }, n: { x: -1, z: 0 } },
  ],
};

// Precomputed flat rail data for the hot loop.
const flatRails = () => TABLE.rails.map((r) => {
  const dx = r.b.x - r.a.x, dz = r.b.z - r.a.z;
  const len = Math.hypot(dx, dz);
  return { ax: r.a.x, az: r.a.z, bx: r.b.x, bz: r.b.z, nx: r.n.x, nz: r.n.z, dx: dx / len, dz: dz / len, len };
});
let RAILS = flatRails();
// Jaw points = rail ends (point colliders)
const jawsOf = (rails) => rails.flatMap((r) => [{ x: r.ax, z: r.az }, { x: r.bx, z: r.bz }]);
let JAWS = jawsOf(RAILS);

// ---------------------------------------------------------------------------
// Table kinds: 'pool' as above, 'carom' = the match table of three-cushion billiards: larger, no pockets, bigger balls, heated cloth
// ---------------------------------------------------------------------------
const CL = 2.84, CW = 1.42, X = CL / 2, Z = CW / 2;
const POOL = { L, W, R: BALL_R, pockets: TABLE.pockets, rails: TABLE.rails, phys: { CUSHION_ROLL: PHYS.CUSHION_ROLL, MU_ROLL: PHYS.MU_ROLL, E_CUSHION: PHYS.E_CUSHION, SPIN_DECEL: PHYS.SPIN_DECEL } };
const CAROM = {
  L: CL, W: CW, R: 0.03075, pockets: [],
  rails: [
    { a: { x: -X, z: -Z }, b: { x: X, z: -Z }, n: { x: 0, z: 1 } },
    { a: { x: -X, z: Z }, b: { x: X, z: Z }, n: { x: 0, z: -1 } },
    { a: { x: -X, z: -Z }, b: { x: -X, z: Z }, n: { x: 1, z: 0 } },
    { a: { x: X, z: -Z }, b: { x: X, z: Z }, n: { x: -1, z: 0 } },
  ],
  phys: { CUSHION_ROLL: 1, MU_ROLL: 0.007, E_CUSHION: 0.86, SPIN_DECEL: 30 },
};
/** TABLE is changed in place: whoever reads it (and BALL_R) at call time follows. */
export function setTableKind(kind) {
  const k = kind === 'carom' ? CAROM : POOL;
  TABLE.kind = kind === 'carom' ? 'carom' : 'pool';
  TABLE.L = k.L; TABLE.W = k.W; TABLE.pockets = k.pockets; TABLE.rails = k.rails;
  HL = k.L / 2; HW = k.W / 2;
  R = BALL_R = k.R;
  I_BALL = 0.4 * M * R * R; TWO_R = 2 * R; TWO_R2 = TWO_R * TWO_R;
  RAILS = flatRails(); JAWS = k.pockets.length ? jawsOf(RAILS) : [];
  Object.assign(PHYS, k.phys);
  blocked = -1;
}
export const getTableKind = () => TABLE.kind;
/** The table a rack belongs to. */
export const kindOf = (rack) => (rack === '3cushion' ? 'carom' : 'pool');

// ---------------------------------------------------------------------------
// Basic helpers
// ---------------------------------------------------------------------------
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function makeBall(id, x, z) {
  return { id, pos: { x, z }, vel: { x: 0, z: 0 }, w: { x: 0, y: 0, z: 0 }, pocketed: false, y: 0, vy: 0 };   // y: height above the cloth
}

export function cloneBalls(balls) {
  return balls.map((b) => ({
    id: b.id,
    pos: { x: b.pos.x, z: b.pos.z },
    vel: { x: b.vel.x, z: b.vel.z },
    w: { x: b.w.x, y: b.w.y, z: b.w.z },
    pocketed: !!b.pocketed,
    y: b.y || 0, vy: b.vy || 0,
  }));
}

export function createRack(type) {
  // the shooter's ball beside the other player's on the head string, red (2) on the foot spot
  if (type === '3cushion') return [makeBall(0, -CL / 4, 0.1825), makeBall(1, -CL / 4, 0), makeBall(2, CL / 4, 0)];
  const balls = [makeBall(0, -L / 4, 0)];
  if (type === 'empty') return balls;
  const d = 2 * R + 0.0001;              // touching + 0.1 mm gap
  const rowDx = d * Math.sqrt(3) / 2;
  const foot = L / 4;
  let rows;
  if (type === '9ball') {
    rows = [[1], [2, 3], [4, 9, 5], [6, 7], [8]];
  } else if (type === '8ball') {
    // 8 in the centre of row 3; back corners = one solid (6) and one stripe (15)
    rows = [[1], [9, 2], [3, 8, 10], [11, 4, 12, 5], [6, 13, 7, 14, 15]];
  } else {
    throw new Error('createRack: unknown type ' + type);
  }
  rows.forEach((row, k) => {
    row.forEach((id, i) => {
      balls.push(makeBall(id, foot + k * rowDx, (i - (row.length - 1) / 2) * d));
    });
  });
  return balls;
}

// ---------------------------------------------------------------------------
// strike
// ---------------------------------------------------------------------------
export function strike(cueBall, shot) {
  const jump = clamp(shot.jump || 0, 0, 1), full = clamp(shot.power, 0.2, 9);
  // a raised cue drives the ball into the table, which throws it up; only the level part of the speed carries it forward
  const tilt = jump * PHYS.JUMP_ANGLE * Math.PI / 180, power = jump ? full * Math.cos(tilt) : full;
  cueBall.y = 0;
  cueBall.vy = jump ? Math.round(full * Math.sin(tilt) * PHYS.E_JUMP * 1e9) / 1e9 : 0;
  const sx = clamp(shot.spinX || 0, -1, 1);
  const sy = clamp(shot.spinY || 0, -1, 1);
  const dx = Math.cos(shot.angle), dz = Math.sin(shot.angle);
  let ux = dx, uz = dz;
  if (SQUIRT && sx !== 0) {
    // right = d x y = (-dz, dx). Right english squirts the ball to the LEFT.
    const q = SQUIRT_DEG * (Math.PI / 180) * sx;
    const c = Math.cos(q), s = Math.sin(q);
    ux = dx * c + dz * s;
    uz = dz * c - dx * s;
  }
  cueBall.vel.x = power * ux;
  cueBall.vel.z = power * uz;
  // Angular velocity from an off-centre impulse: |w| = 5 v a / (2 R^2), a = spin * 0.5 R
  const k = 1.25 * power / R;
  cueBall.w.y = k * sx;                 // +spinX (right) -> w.y > 0 (CCW seen from above)
  const kh = k * sy;                    // top (+) / back (-) spin about horizontal axis perpendicular to travel
  cueBall.w.x = kh * uz;                // axis = y x d = (dz, 0, -dx)
  cueBall.w.z = -kh * ux;
  // sin and cos may differ in the last bit between two browsers; from here on the simulation uses only exactly defined operations
  for (const v of [cueBall.vel, cueBall.w]) for (const k in v) v[k] = Math.round(v[k] * 1e9) / 1e9;
}

// ---------------------------------------------------------------------------
// Per-ball dynamics: exact (analytic) sliding -> rolling -> rest
// ---------------------------------------------------------------------------
function advance(b, h) {
  let vx = b.vel.x, vz = b.vel.z;
  const w = b.w;
  let wx = w.x, wy = w.y, wz = w.z;
  if (vx === 0 && vz === 0 && wx === 0 && wy === 0 && wz === 0) return;

  if (wy !== 0) {
    const dw = PHYS.SPIN_DECEL * h;
    wy = wy > dw ? wy - dw : wy < -dw ? wy + dw : 0;
  }

  let px = b.pos.x, pz = b.pos.z;
  let t = h;
  // slip velocity of the contact point
  const ux = vx + R * wz, uz = vz - R * wx;
  const us = Math.sqrt(ux * ux + uz * uz);
  if (us > 1e-9) {
    const a = PHYS.MU_SLIDE * G;
    const ts = us / (3.5 * a);                  // time to reach pure rolling
    const t1 = ts < t ? ts : t;
    const ex = ux / us, ez = uz / us;
    px += vx * t1 - 0.5 * a * ex * t1 * t1;
    pz += vz * t1 - 0.5 * a * ez * t1 * t1;
    vx -= a * ex * t1;
    vz -= a * ez * t1;
    if (ts <= t) {
      wx = vz / R; wz = -vx / R;                // exact snap to rolling, no jitter
      t -= ts;
    } else {
      const k = 2.5 * a * t1 / R;
      wx += k * ez;
      wz -= k * ex;
      t = 0;
    }
  } else {
    wx = vz / R; wz = -vx / R;
  }

  if (t > 0) {
    const s = Math.sqrt(vx * vx + vz * vz);
    if (s > 0) {
      const ar = PHYS.MU_ROLL * G;
      const sd = ar * t;
      if (s <= sd) {
        const dist = s * s / (2 * ar);
        px += vx / s * dist; pz += vz / s * dist;
        vx = 0; vz = 0; wx = 0; wz = 0;
      } else {
        const dist = s * t - 0.5 * ar * t * t;
        px += vx / s * dist; pz += vz / s * dist;
        const f = (s - sd) / s;
        vx *= f; vz *= f;
        wx = vz / R; wz = -vx / R;
      }
    }
  }

  b.pos.x = px; b.pos.z = pz;
  b.vel.x = vx; b.vel.z = vz;
  w.x = wx; w.y = wy; w.z = wz;
}

/** In the air nothing but gravity acts; on landing the cloth takes hold of the ball for a moment and it hops lower. */
function flyBall(b, h, events) {
  b.pos.x += b.vel.x * h; b.pos.z += b.vel.z * h;
  b.y += b.vy * h - 0.5 * G * h * h;
  b.vy -= G * h;
  if (b.y > 0) return;
  b.y = 0;
  const hit = -b.vy, up = hit * PHYS.E_BED;
  b.vy = up > 0.2 ? up : 0;
  const w = b.w, ux = b.vel.x + R * w.z, uz = b.vel.z - R * w.x, us = Math.sqrt(ux * ux + uz * uz);
  if (us > 1e-9) {
    const p = Math.min(PHYS.MU_SLIDE * (hit + b.vy), us / 3.5) / us;
    b.vel.x -= p * ux; b.vel.z -= p * uz;
    w.x += 2.5 / R * p * uz; w.z -= 2.5 / R * p * ux;
  }
  if (hit > 0.15) events.push({ type: 'land', a: b.id, speed: hit });
}
const flying = (b) => b.y > 0 || b.vy > 0;

function settle(b) {
  if (flying(b)) return;
  const vx = b.vel.x, vz = b.vel.z, w = b.w;
  const E = PHYS.V_EPS;
  if (vx * vx + vz * vz < E * E && Math.abs(R * w.x) < E && Math.abs(R * w.z) < E && Math.abs(w.y) < PHYS.WY_EPS) {
    b.vel.x = 0; b.vel.z = 0; w.x = 0; w.y = 0; w.z = 0;
  }
}

// ---------------------------------------------------------------------------
// Collisions
// ---------------------------------------------------------------------------
function collideBalls(a, b, events, onBall) {
  const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
  const d2 = dx * dx + dz * dz;
  if (d2 >= TWO_R2) return;
  const d = Math.sqrt(d2);
  let nx, nz;
  if (d < 1e-9) { nx = 1; nz = 0; } else { nx = dx / d; nz = dz / d; }
  const half = (TWO_R - d) * 0.5;
  a.pos.x -= nx * half; a.pos.z -= nz * half;
  b.pos.x += nx * half; b.pos.z += nz * half;

  const rvn = (b.vel.x - a.vel.x) * nx + (b.vel.z - a.vel.z) * nz;
  if (rvn >= 0) return;                         // already separating
  const speed = -rvn;
  const e = speed < 0.05 ? 0 : PHYS.E_BALL;
  const jn = (1 + e) * speed * 0.5;             // impulse / mass on b along n (equal masses)
  b.vel.x += nx * jn; b.vel.z += nz * jn;
  a.vel.x -= nx * jn; a.vel.z -= nz * jn;

  // tangential friction between the balls (throw + spin transfer)
  const tx = -nz, tz = nx;
  const st = (b.vel.x - a.vel.x) * tx + (b.vel.z - a.vel.z) * tz + R * (b.w.y + a.w.y);
  if (st !== 0) {
    const pMax = PHYS.MU_BALL * jn;             // per unit mass
    const pStop = Math.abs(st) / 7;             // impulse/mass that exactly zeroes the slip: slip changes by 7p per p
    const p = (st > 0 ? -1 : 1) * Math.min(pMax, pStop);
    b.vel.x += tx * p; b.vel.z += tz * p;
    a.vel.x -= tx * p; a.vel.z -= tz * p;
    const dw = R * p * M / I_BALL;              // = 2.5 p / R
    b.w.y += dw; a.w.y += dw;
  }
  if (events) events.push({ type: 'ball', a: a.id, b: b.id, speed });
  if (onBall) onBall(a, b);
}

/** The same in space, for a pair of which one is in the air. The one on the cloth cannot go down. */
function collideInAir(a, b, events, onBall) {
  const dx = b.pos.x - a.pos.x, dy = b.y - a.y, dz = b.pos.z - a.pos.z, d2 = dx * dx + dy * dy + dz * dz;
  if (d2 >= TWO_R2 || d2 < 1e-12) return;
  const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, nz = dz / d, half = (TWO_R - d) * 0.5;
  a.pos.x -= nx * half; a.pos.z -= nz * half;
  b.pos.x += nx * half; b.pos.z += nz * half;
  if (ny > 0) b.y += 2 * ny * half; else a.y -= 2 * ny * half;
  const rvn = (b.vel.x - a.vel.x) * nx + (b.vy - a.vy) * ny + (b.vel.z - a.vel.z) * nz;
  if (rvn >= 0) return;
  const speed = -rvn, jn = (1 + (speed < 0.05 ? 0 : PHYS.E_BALL)) * speed * 0.5;
  b.vel.x += nx * jn; b.vy += ny * jn; b.vel.z += nz * jn;
  a.vel.x -= nx * jn; a.vy -= ny * jn; a.vel.z -= nz * jn;
  if (a.y <= 0 && a.vy < 0) a.vy = 0;
  if (b.y <= 0 && b.vy < 0) b.vy = 0;
  if (events) events.push({ type: 'ball', a: a.id, b: b.id, speed });
  if (onBall) onBall(a, b);
}

// Bounce off a cushion/jaw whose inward unit normal (towards the ball) is (nx, nz).
function bounce(b, nx, nz, events) {
  const vn = b.vel.x * nx + b.vel.z * nz;
  if (vn >= 0) return;
  const speed = -vn;
  const e = speed < 0.05 ? 0 : PHYS.E_CUSHION;
  const jn = (1 + e) * speed;                   // impulse / mass
  b.vel.x += nx * jn; b.vel.z += nz * jn;
  const tx = -nz, tz = nx;
  if (PHYS.CUSHION_ROLL) {                      // else the ball would spin back into the rail and lose most of its speed there
    const roll = PHYS.CUSHION_ROLL * (b.w.x * tx + b.w.z * tz);
    b.w.x -= roll * tx; b.w.z -= roll * tz;
  }
  // contact point is at -R*n; tangential surface speed = v.t + R*w.y
  const st = b.vel.x * tx + b.vel.z * tz + R * b.w.y;
  if (st !== 0) {
    const ramp = Math.abs(st) < PHYS.CUSHION_SLIP_REF ? Math.abs(st) / PHYS.CUSHION_SLIP_REF : 1;
    const pMax = PHYS.MU_CUSHION * jn * ramp;     // friction builds up with slip speed (soft rubber)
    const pStop = Math.abs(st) / 3.5;
    const p = (st > 0 ? -1 : 1) * Math.min(pMax, pStop);
    b.vel.x += tx * p; b.vel.z += tz * p;
    b.w.y += 2.5 * p / R;
  }
  if (events && speed > 0.01) events.push({ type: 'cushion', a: b.id, speed });
}

function collideRails(b, events) {
  for (let i = 0; i < RAILS.length; i++) {
    const r = RAILS[i];
    const rx = b.pos.x - r.ax, rz = b.pos.z - r.az;
    const d = rx * r.nx + rz * r.nz;
    if (d >= R || d <= -R) continue;
    const along = rx * r.dx + rz * r.dz;
    if (along < 0 || along > r.len) continue;
    b.pos.x += r.nx * (R - d); b.pos.z += r.nz * (R - d);
    const into = -(b.vel.x * r.nx + b.vel.z * r.nz), roll = R * (b.w.z * r.nx - b.w.x * r.nz);
    if (into > 0 && into + PHYS.CLIMB_ROLL * roll > PHYS.CLIMB * (b.y > 0 ? 1 - b.y / PHYS.RAIL_TOP : 1)) { leaveTable(b, into, events); return; }
    bounce(b, r.nx, r.nz, events);
  }
  for (let i = 0; i < JAWS.length; i++) {
    const j = JAWS[i];
    const dx = b.pos.x - j.x, dz = b.pos.z - j.z;
    const d2 = dx * dx + dz * dz;
    if (d2 >= R * R) continue;
    const d = Math.sqrt(d2);
    if (d < 1e-9) continue;
    const nx = dx / d, nz = dz / d;
    b.pos.x += nx * (R - d); b.pos.z += nz * (R - d);
    bounce(b, nx, nz, events);
  }
}

function pocketBall(b, idx, events) {
  b.pocketed = true; b.y = 0; b.vy = 0;
  b.vel.x = 0; b.vel.z = 0; b.w.x = 0; b.w.y = 0; b.w.z = 0;
  events.push({ type: 'pocket', a: b.id, pocket: idx });
}

/** Over the rail: out of play like a potted ball, but reported as 'off', with the speed it leaves with. */
function leaveTable(b, speed, events) {
  events.push({ type: 'off', a: b.id, speed, x: b.pos.x, z: b.pos.z, vx: b.vel.x, vz: b.vel.z });
  b.pocketed = true; b.y = 0; b.vy = 0;
  b.vel.x = 0; b.vel.z = 0; b.w.x = 0; b.w.y = 0; b.w.z = 0;
}

// Fun mode: a hand over one pocket (-1 = none). Balls bounce off it like off a cushion; nothing else changes.
let blocked = -1;
export function setBlockedPocket(i) { blocked = Number.isInteger(i) && i >= 0 && i < TABLE.pockets.length ? i : -1; }
export const getBlockedPocket = () => blocked;
// and one pocket that is shut for the cue ball only
let guarded = -1;
export function setGuardedPocket(i) { guarded = Number.isInteger(i) && i >= 0 && i < TABLE.pockets.length ? i : -1; }
const shut = (i, b) => i === blocked || (i === guarded && b.id === 0);

function offHand(b, p, events) {
  const dx = b.pos.x - p.x, dz = b.pos.z - p.z, d = Math.hypot(dx, dz);
  // the way back onto the table; also right for a ball that is already past the rail line
  const into = Math.hypot(p.x, p.z), nx = d > 1e-6 && Math.abs(b.pos.x) < HL && Math.abs(b.pos.z) < HW ? dx / d : -p.x / into, nz = d > 1e-6 && Math.abs(b.pos.x) < HL && Math.abs(b.pos.z) < HW ? dz / d : -p.z / into;
  b.pos.x = p.x + nx * p.r; b.pos.z = p.z + nz * p.r;
  bounce(b, nx, nz, events);
}

function checkPockets(b, events) {
  const P = TABLE.pockets;
  for (let i = 0; i < P.length; i++) {
    const dx = b.pos.x - P[i].x, dz = b.pos.z - P[i].z;
    if (dx * dx + dz * dz < P[i].r * P[i].r) {
      if (shut(i, b)) { offHand(b, P[i], events); return false; }
      pocketBall(b, i, events);
      return true;
    }
  }
  return false;
}

// Fail-safe: a ball whose centre is beyond the rail line has passed through a pocket mouth.
function checkEscaped(b, events) {
  if (b.pos.x <= HL && b.pos.x >= -HL && b.pos.z <= HW && b.pos.z >= -HW) return;
  const P = TABLE.pockets;
  if (!P.length) {                              // no way out of a carom table
    b.pos.x = clamp(b.pos.x, R - HL, HL - R); b.pos.z = clamp(b.pos.z, R - HW, HW - R);
    return;
  }
  let best = 0, bd = Infinity;
  for (let i = 0; i < P.length; i++) {
    const dx = b.pos.x - P[i].x, dz = b.pos.z - P[i].z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bd) { bd = d2; best = i; }
  }
  if (shut(best, b)) { offHand(b, P[best], events); return; }
  pocketBall(b, best, events);
}

/** Over the rail in the air: gone, unless there is a pocket under it. */
function checkOver(b, events) {
  if (b.pos.x <= HL && b.pos.x >= -HL && b.pos.z <= HW && b.pos.z >= -HW) return;
  leaveTable(b, Math.sqrt(b.vel.x * b.vel.x + b.vel.z * b.vel.z), events);
}

function substep(balls, h, events, onBall) {
  const n = balls.length;
  for (let i = 0; i < n; i++) {
    const b = balls[i];
    if (b.pocketed) continue;
    if (flying(b)) { flyBall(b, h, events); continue; }
    advance(b, h);
    if (b.vel.x !== 0 || b.vel.z !== 0) checkPockets(b, events);
  }
  for (let i = 0; i < n; i++) {
    const a = balls[i];
    if (a.pocketed) continue;
    const up = flying(a), am = up || a.vel.x !== 0 || a.vel.z !== 0;
    for (let j = i + 1; j < n; j++) {
      const b = balls[j];
      if (b.pocketed) continue;
      const dx = b.pos.x - a.pos.x;
      if (dx > TWO_R || dx < -TWO_R) continue;
      const dz = b.pos.z - a.pos.z;
      if (dz > TWO_R || dz < -TWO_R) continue;
      const inAir = up || flying(b);
      if (!am && !inAir && b.vel.x === 0 && b.vel.z === 0) continue;
      if (inAir) { collideInAir(a, b, events, onBall); continue; }
      collideBalls(a, b, events, onBall);
    }
  }
  for (let i = 0; i < n; i++) {
    const b = balls[i];
    if (b.pocketed) continue;
    if (b.y >= PHYS.RAIL_TOP) { checkOver(b, events); continue; }
    if (b.vel.x !== 0 || b.vel.z !== 0) {
      collideRails(b, events);
      if (b.pocketed) continue;
      if (checkPockets(b, events)) continue;
      checkEscaped(b, events);
      if (b.pocketed) continue;
    }
    settle(b);
  }
}

function simulate(balls, dt, events, onBall) {
  let t = 0;
  const n = balls.length;
  for (let i = 0; i < n; i++) if (balls[i].y === undefined) { balls[i].y = 0; balls[i].vy = 0; }
  while (t < dt - 1e-12) {
    let vmax2 = 0;
    for (let i = 0; i < n; i++) {
      const b = balls[i];
      if (b.pocketed) continue;
      const s2 = b.vel.x * b.vel.x + b.vel.z * b.vel.z + (b.vy ? b.vy * b.vy : 0);
      if (s2 > vmax2) vmax2 = s2;
    }
    let h = vmax2 > 0 ? PHYS.MAX_TRAVEL / Math.sqrt(vmax2) : PHYS.H_MAX;
    h = clamp(h, PHYS.H_MIN, PHYS.H_MAX);
    if (h > dt - t) h = dt - t;
    substep(balls, h, events, onBall);
    t += h;
  }
}

export function step(balls, dt) {
  const events = [];
  if (allStopped(balls)) {
    for (const b of balls) if (!b.pocketed) { b.vel.x = 0; b.vel.z = 0; b.w.x = 0; b.w.y = 0; b.w.z = 0; }
    return events;
  }
  simulate(balls, dt, events, null);
  return events;
}

export function allStopped(balls) {
  const E = PHYS.V_EPS;
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (b.pocketed) continue;
    if (flying(b) || b.vel.x * b.vel.x + b.vel.z * b.vel.z >= E * E) return false;
    if (Math.abs(R * b.w.x) >= E || Math.abs(R * b.w.z) >= E || Math.abs(b.w.y) >= PHYS.WY_EPS) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// predictPath
// ---------------------------------------------------------------------------
// Optional faster implementation of the loop below (src/physics-wasm.js, built from rust/). Keep the two in step: this JS is the reference.
let predictor = null;
export function setPredictor(fn) { predictor = fn; }

/** opts.before(balls, dt) and opts.after(events, balls) run around every step: forces of the fun mode. */
export function predictPath(balls, shot, opts) {
  const maxTime = (opts && opts.maxTime) || 8;
  const every = (opts && opts.sampleEvery) || 0.01;
  const sim = cloneBalls(balls);
  const cue = sim.find((b) => b.id === 0);
  const result = { paths: {}, firstContact: null, pocketed: [], off: [], scratch: false };
  if (!cue || cue.pocketed) return result;
  strike(cue, shot);
  if (predictor && blocked < 0 && guarded < 0 && !opts?.before && !(cue.vy > 0) && TABLE.kind === 'pool') {   // the fast version knows the pool table only, no hand and no jump
    const fast = predictor(sim, maxTime, every);
    if (fast) return fast;
  }

  const paths = {};
  const last = {};
  const moved = {};
  for (const b of sim) {
    if (b.pocketed) continue;
    paths[b.id] = [{ x: b.pos.x, z: b.pos.z }];
    last[b.id] = { x: b.pos.x, z: b.pos.z };
    moved[b.id] = false;
  }
  let first = null;
  const onBall = (a, b) => {
    if (first) return;
    if (a.id === 0 || b.id === 0) {
      const other = a.id === 0 ? b : a;
      first = { ballId: other.id, cueAt: { x: cue.pos.x, z: cue.pos.z } };
    }
  };
  const events = [];
  const sample = () => {
    for (const b of sim) {
      const l = last[b.id];
      if (!l) continue;
      const dx = b.pos.x - l.x, dz = b.pos.z - l.z;
      if (dx * dx + dz * dz > 1e-10) {
        paths[b.id].push(b.y > 0 ? { x: b.pos.x, z: b.pos.z, y: b.y } : { x: b.pos.x, z: b.pos.z });
        l.x = b.pos.x; l.z = b.pos.z;
        moved[b.id] = true;
      }
    }
  };
  let t = 0;
  while (t < maxTime - 1e-9) {
    const dt = Math.min(every, maxTime - t);
    const seen = events.length;
    opts?.before?.(sim, dt);
    simulate(sim, dt, events, onBall);
    opts?.after?.(events.slice(seen), sim);
    t += dt;
    sample();
    if (allStopped(sim)) break;
  }
  for (const id of Object.keys(paths)) if (moved[id]) result.paths[id] = paths[id];
  result.firstContact = first;
  for (const e of events) if (e.type === 'pocket') result.pocketed.push({ id: e.a, pocket: e.pocket }); else if (e.type === 'off') result.off.push(e.a);
  result.scratch = cue.pocketed;
  return result;
}
