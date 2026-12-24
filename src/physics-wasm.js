// Loads the Rust build of the shot prediction (rust/src/lib.rs) and plugs it into physics.js. Results are bit-identical to the JS
// version (test/wasm.test.mjs), only faster. If WebAssembly is unavailable the JS version simply stays in use.
import { TABLE, BALL_R, BALL_MASS, PHYS, setPredictor } from './physics.js';
import { WASM_BASE64 } from './physics-wasm-data.js';

const NB = 16;

export async function initWasmPhysics() {
  try {
    const bytes = Uint8Array.from(atob(WASM_BASE64), (c) => c.charCodeAt(0));
    const { instance } = await WebAssembly.instantiate(bytes, {});
    setPredictor(makePredictor(instance.exports));
    return true;
  } catch (err) {
    console.warn('WebAssembly physics unavailable, using the JS version', err);
    return false;
  }
}

function makePredictor(x) {
  const CFG = 21 + 6 * 9 + 6 * 3, MAX = x.max_samples();
  const at = (ptr, n) => new Float64Array(x.memory.buffer, ptr, n);
  const input = at(x.input_ptr(), CFG + NB * 9), out = at(x.out_ptr(), 5 + NB * 3), paths = at(x.paths_ptr(), NB * MAX * 2);
  input.set([BALL_R, BALL_MASS, 0.4 * BALL_MASS * BALL_R * BALL_R, PHYS.G, PHYS.MU_SLIDE, PHYS.MU_ROLL, PHYS.SPIN_DECEL, PHYS.E_BALL, PHYS.MU_BALL,
    PHYS.E_CUSHION, PHYS.MU_CUSHION, PHYS.CUSHION_SLIP_REF, PHYS.V_EPS, PHYS.WY_EPS, PHYS.MAX_TRAVEL, PHYS.H_MAX, PHYS.H_MIN, TABLE.L / 2, TABLE.W / 2, PHYS.CLIMB, PHYS.CLIMB_ROLL,
    ...TABLE.rails.flatMap((r) => {
      const dx = r.b.x - r.a.x, dz = r.b.z - r.a.z, len = Math.hypot(dx, dz);
      return [r.a.x, r.a.z, r.b.x, r.b.z, r.n.x, r.n.z, dx / len, dz / len, len];
    }),
    ...TABLE.pockets.flatMap((p) => [p.x, p.z, p.r])]);
  x.configure();

  /** balls: private copies with the cue ball already struck. null = this request does not fit the buffers, use JS. */
  return function predict(balls, maxTime, every) {
    if (balls.length > NB || maxTime / every > MAX - 2) return null;
    balls.forEach((b, i) => input.set([b.id, b.pos.x, b.pos.z, b.vel.x, b.vel.z, b.w.x, b.w.y, b.w.z, b.pocketed ? 1 : 0], CFG + i * 9));
    x.predict(balls.length, balls.findIndex((b) => b.id === 0), maxTime, every);
    const res = { paths: {}, firstContact: null, pocketed: [], off: [], scratch: out[3] === 1 };
    if (out[0] >= 0) res.firstContact = { ballId: out[0], cueAt: { x: out[1], z: out[2] } };
    for (let i = 0; i < out[4]; i++) {
      const id = out[5 + i * 2], pocket = out[6 + i * 2];
      if (pocket < 0) res.off.push(id); else res.pocketed.push({ id, pocket });    // -1: over the rail
    }
    balls.forEach((b, i) => {
      const n = out[5 + NB * 2 + i];
      if (n < 2) return;                          // did not move
      const pts = new Array(n);
      for (let k = 0, o = i * MAX * 2; k < n; k++, o += 2) pts[k] = { x: paths[o], z: paths[o + 1] };
      res.paths[b.id] = pts;
    });
    return res;
  };
}
