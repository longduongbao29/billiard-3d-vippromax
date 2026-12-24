//! WebAssembly port of the shot prediction in src/physics.js (`simulate` + the sampling loop of `predictPath`).
//! Same f64 operations in the same order as the JS, so the results are bit-identical: test/wasm.test.mjs asserts that.
//! Change one side only together with the other. Constants and table geometry are passed in from JS (one source of truth).
//! Single-threaded, no allocation: JS reads and writes the static buffers through the exported pointers.
#![allow(static_mut_refs)]

const NB: usize = 16;
const MAX_SAMPLES: usize = 1001;
const MAX_POCKETS: usize = 6;
const MAX_RAILS: usize = 6;

#[derive(Clone, Copy)]
struct Ball { id: f64, x: f64, z: f64, vx: f64, vz: f64, wx: f64, wy: f64, wz: f64, pocketed: bool }
const ZERO: Ball = Ball { id: 0.0, x: 0.0, z: 0.0, vx: 0.0, vz: 0.0, wx: 0.0, wy: 0.0, wz: 0.0, pocketed: true };

#[derive(Clone, Copy)]
struct Rail { ax: f64, az: f64, bx: f64, bz: f64, nx: f64, nz: f64, dx: f64, dz: f64, len: f64 }
const RZERO: Rail = Rail { ax: 0.0, az: 0.0, bx: 0.0, bz: 0.0, nx: 0.0, nz: 0.0, dx: 0.0, dz: 0.0, len: 0.0 };

struct Cfg {
    r: f64, m: f64, i_ball: f64, g: f64, mu_slide: f64, mu_roll: f64, spin_decel: f64, e_ball: f64, mu_ball: f64,
    e_cushion: f64, mu_cushion: f64, slip_ref: f64, v_eps: f64, wy_eps: f64, max_travel: f64, h_max: f64, h_min: f64,
    hl: f64, hw: f64, climb: f64, climb_roll: f64,
    rails: [Rail; MAX_RAILS], pockets: [[f64; 3]; MAX_POCKETS],
}

static mut CFG: Cfg = Cfg {
    r: 0.0, m: 0.0, i_ball: 0.0, g: 0.0, mu_slide: 0.0, mu_roll: 0.0, spin_decel: 0.0, e_ball: 0.0, mu_ball: 0.0,
    e_cushion: 0.0, mu_cushion: 0.0, slip_ref: 0.0, v_eps: 0.0, wy_eps: 0.0, max_travel: 0.0, h_max: 0.0, h_min: 0.0,
    hl: 0.0, hw: 0.0, climb: 0.0, climb_roll: 0.0, rails: [RZERO; MAX_RAILS], pockets: [[0.0; 3]; MAX_POCKETS],
};
/// config: 21 scalars, 6 rails x 9, 6 pockets x 3. balls: 16 x 9 (id x z vx vz wx wy wz pocketed)
static mut INPUT: [f64; 21 + MAX_RAILS * 9 + MAX_POCKETS * 3 + NB * 9] = [0.0; 21 + MAX_RAILS * 9 + MAX_POCKETS * 3 + NB * 9];
/// [first contact id or -1, cueAt.x, cueAt.z, cue pocketed, pocketed count, (id, pocket) x 16, sample count x 16]
static mut OUT: [f64; 5 + NB * 2 + NB] = [0.0; 5 + NB * 2 + NB];
static mut PATHS: [f64; NB * MAX_SAMPLES * 2] = [0.0; NB * MAX_SAMPLES * 2];

struct Sim { b: [Ball; NB], n: usize, first: Option<(f64, f64, f64)>, cue: usize, npot: usize, pot: [(f64, f64); NB] }

impl Sim {
    /// idx -1: over the rail
    fn pocket(&mut self, i: usize, idx: f64) {
        let b = &mut self.b[i];
        b.pocketed = true;
        b.vx = 0.0; b.vz = 0.0; b.wx = 0.0; b.wy = 0.0; b.wz = 0.0;
        self.pot[self.npot] = (b.id, idx);
        self.npot += 1;
    }

    fn check_pockets(&mut self, c: &Cfg, i: usize) -> bool {
        for (k, p) in c.pockets.iter().enumerate() {
            let dx = self.b[i].x - p[0];
            let dz = self.b[i].z - p[1];
            if dx * dx + dz * dz < p[2] * p[2] { self.pocket(i, k as f64); return true; }
        }
        false
    }

    fn check_escaped(&mut self, c: &Cfg, i: usize) {
        let b = self.b[i];
        if b.x <= c.hl && b.x >= -c.hl && b.z <= c.hw && b.z >= -c.hw { return; }
        let mut best = 0;
        let mut bd = f64::INFINITY;
        for (k, p) in c.pockets.iter().enumerate() {
            let dx = b.x - p[0];
            let dz = b.z - p[1];
            let d2 = dx * dx + dz * dz;
            if d2 < bd { bd = d2; best = k; }
        }
        self.pocket(i, best as f64);
    }

    fn collide_balls(&mut self, c: &Cfg, i: usize, j: usize) {
        let (mut a, mut b) = (self.b[i], self.b[j]);
        let two_r = 2.0 * c.r;
        let dx = b.x - a.x;
        let dz = b.z - a.z;
        let d2 = dx * dx + dz * dz;
        if d2 >= two_r * two_r { return; }
        let d = d2.sqrt();
        let (nx, nz) = if d < 1e-9 { (1.0, 0.0) } else { (dx / d, dz / d) };
        let half = (two_r - d) * 0.5;
        a.x -= nx * half; a.z -= nz * half;
        b.x += nx * half; b.z += nz * half;
        let rvn = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
        if rvn >= 0.0 { self.b[i] = a; self.b[j] = b; return; }
        let speed = -rvn;
        let e = if speed < 0.05 { 0.0 } else { c.e_ball };
        let jn = (1.0 + e) * speed * 0.5;
        b.vx += nx * jn; b.vz += nz * jn;
        a.vx -= nx * jn; a.vz -= nz * jn;
        let tx = -nz;
        let tz = nx;
        let st = (b.vx - a.vx) * tx + (b.vz - a.vz) * tz + c.r * (b.wy + a.wy);
        if st != 0.0 {
            let p_max = c.mu_ball * jn;
            let p_stop = st.abs() / 7.0;
            let p = (if st > 0.0 { -1.0 } else { 1.0 }) * p_max.min(p_stop);
            b.vx += tx * p; b.vz += tz * p;
            a.vx -= tx * p; a.vz -= tz * p;
            let dw = c.r * p * c.m / c.i_ball;
            b.wy += dw; a.wy += dw;
        }
        self.b[i] = a;
        self.b[j] = b;
        if self.first.is_none() && (a.id == 0.0 || b.id == 0.0) {
            let other = if a.id == 0.0 { b.id } else { a.id };
            self.first = Some((other, self.b[self.cue].x, self.b[self.cue].z));
        }
    }

    fn substep(&mut self, c: &Cfg, h: f64) {
        let n = self.n;
        for i in 0..n {
            if self.b[i].pocketed { continue; }
            advance(&mut self.b[i], c, h);
            if self.b[i].vx != 0.0 || self.b[i].vz != 0.0 { self.check_pockets(c, i); }
        }
        let two_r = 2.0 * c.r;
        for i in 0..n {
            if self.b[i].pocketed { continue; }
            // sampled once per i, like the JS: a ball set moving by an earlier pair keeps its old flag
            let am = self.b[i].vx != 0.0 || self.b[i].vz != 0.0;
            for j in i + 1..n {
                let b = &self.b[j];
                if b.pocketed { continue; }
                let dx = b.x - self.b[i].x;
                if dx > two_r || dx < -two_r { continue; }
                let dz = b.z - self.b[i].z;
                if dz > two_r || dz < -two_r { continue; }
                if !am && b.vx == 0.0 && b.vz == 0.0 { continue; }
                self.collide_balls(c, i, j);
            }
        }
        for i in 0..n {
            if self.b[i].pocketed { continue; }
            if self.b[i].vx != 0.0 || self.b[i].vz != 0.0 {
                if collide_rails(&mut self.b[i], c) { self.pocket(i, -1.0); continue; }
                if self.check_pockets(c, i) { continue; }
                self.check_escaped(c, i);
                if self.b[i].pocketed { continue; }
            }
            let b = &mut self.b[i];
            let e = c.v_eps;
            if b.vx * b.vx + b.vz * b.vz < e * e && (c.r * b.wx).abs() < e && (c.r * b.wz).abs() < e && b.wy.abs() < c.wy_eps {
                b.vx = 0.0; b.vz = 0.0; b.wx = 0.0; b.wy = 0.0; b.wz = 0.0;
            }
        }
    }

    fn simulate(&mut self, c: &Cfg, dt: f64) {
        let mut t = 0.0;
        while t < dt - 1e-12 {
            let mut vmax2 = 0.0;
            for b in &self.b[..self.n] {
                if b.pocketed { continue; }
                let s2 = b.vx * b.vx + b.vz * b.vz;
                if s2 > vmax2 { vmax2 = s2; }
            }
            let mut h = if vmax2 > 0.0 { c.max_travel / vmax2.sqrt() } else { c.h_max };
            h = if h < c.h_min { c.h_min } else if h > c.h_max { c.h_max } else { h };
            if h > dt - t { h = dt - t; }
            self.substep(c, h);
            t += h;
        }
    }

    fn all_stopped(&self, c: &Cfg) -> bool {
        let e = c.v_eps;
        self.b[..self.n].iter().all(|b| b.pocketed
            || !(b.vx * b.vx + b.vz * b.vz >= e * e || (c.r * b.wx).abs() >= e || (c.r * b.wz).abs() >= e || b.wy.abs() >= c.wy_eps))
    }
}

fn advance(b: &mut Ball, c: &Cfg, h: f64) {
    let r = c.r;
    let (mut vx, mut vz, mut wx, mut wy, mut wz) = (b.vx, b.vz, b.wx, b.wy, b.wz);
    if vx == 0.0 && vz == 0.0 && wx == 0.0 && wy == 0.0 && wz == 0.0 { return; }
    if wy != 0.0 {
        let dw = c.spin_decel * h;
        wy = if wy > dw { wy - dw } else if wy < -dw { wy + dw } else { 0.0 };
    }
    let (mut px, mut pz) = (b.x, b.z);
    let mut t = h;
    let ux = vx + r * wz;
    let uz = vz - r * wx;
    let us = (ux * ux + uz * uz).sqrt();
    if us > 1e-9 {
        let a = c.mu_slide * c.g;
        let ts = us / (3.5 * a);
        let t1 = if ts < t { ts } else { t };
        let ex = ux / us;
        let ez = uz / us;
        px += vx * t1 - 0.5 * a * ex * t1 * t1;
        pz += vz * t1 - 0.5 * a * ez * t1 * t1;
        vx -= a * ex * t1;
        vz -= a * ez * t1;
        if ts <= t {
            wx = vz / r; wz = -vx / r;
            t -= ts;
        } else {
            let k = 2.5 * a * t1 / r;
            wx += k * ez;
            wz -= k * ex;
            t = 0.0;
        }
    } else {
        wx = vz / r; wz = -vx / r;
    }
    if t > 0.0 {
        let s = (vx * vx + vz * vz).sqrt();
        if s > 0.0 {
            let ar = c.mu_roll * c.g;
            let sd = ar * t;
            if s <= sd {
                let dist = s * s / (2.0 * ar);
                px += vx / s * dist; pz += vz / s * dist;
                vx = 0.0; vz = 0.0; wx = 0.0; wz = 0.0;
            } else {
                let dist = s * t - 0.5 * ar * t * t;
                px += vx / s * dist; pz += vz / s * dist;
                let f = (s - sd) / s;
                vx *= f; vz *= f;
                wx = vz / r; wz = -vx / r;
            }
        }
    }
    b.x = px; b.z = pz; b.vx = vx; b.vz = vz; b.wx = wx; b.wy = wy; b.wz = wz;
}

fn bounce(b: &mut Ball, c: &Cfg, nx: f64, nz: f64) {
    let vn = b.vx * nx + b.vz * nz;
    if vn >= 0.0 { return; }
    let speed = -vn;
    let e = if speed < 0.05 { 0.0 } else { c.e_cushion };
    let jn = (1.0 + e) * speed;
    b.vx += nx * jn; b.vz += nz * jn;
    let tx = -nz;
    let tz = nx;
    let st = b.vx * tx + b.vz * tz + c.r * b.wy;
    if st != 0.0 {
        let ramp = if st.abs() < c.slip_ref { st.abs() / c.slip_ref } else { 1.0 };
        let p_max = c.mu_cushion * jn * ramp;
        let p_stop = st.abs() / 3.5;
        let p = (if st > 0.0 { -1.0 } else { 1.0 }) * p_max.min(p_stop);
        b.vx += tx * p; b.vz += tz * p;
        b.wy += 2.5 * p / c.r;
    }
}

/// true: the ball climbed the rail and left the table
fn collide_rails(b: &mut Ball, c: &Cfg) -> bool {
    let r = c.r;
    for w in &c.rails {
        let rx = b.x - w.ax;
        let rz = b.z - w.az;
        let d = rx * w.nx + rz * w.nz;
        if d >= r || d <= -r { continue; }
        let along = rx * w.dx + rz * w.dz;
        if along < 0.0 || along > w.len { continue; }
        b.x += w.nx * (r - d); b.z += w.nz * (r - d);
        let into = -(b.vx * w.nx + b.vz * w.nz);
        let roll = r * (b.wz * w.nx - b.wx * w.nz);
        if into > 0.0 && into + c.climb_roll * roll > c.climb { return true; }
        bounce(b, c, w.nx, w.nz);
    }
    for w in &c.rails {
        for (jx, jz) in [(w.ax, w.az), (w.bx, w.bz)] {
            let dx = b.x - jx;
            let dz = b.z - jz;
            let d2 = dx * dx + dz * dz;
            if d2 >= r * r { continue; }
            let d = d2.sqrt();
            if d < 1e-9 { continue; }
            let nx = dx / d;
            let nz = dz / d;
            b.x += nx * (r - d); b.z += nz * (r - d);
            bounce(b, c, nx, nz);
        }
    }
    false
}

#[no_mangle] pub extern "C" fn input_ptr() -> *const f64 { unsafe { INPUT.as_ptr() } }
#[no_mangle] pub extern "C" fn out_ptr() -> *const f64 { unsafe { OUT.as_ptr() } }
#[no_mangle] pub extern "C" fn paths_ptr() -> *const f64 { unsafe { PATHS.as_ptr() } }
#[no_mangle] pub extern "C" fn max_samples() -> usize { MAX_SAMPLES }

/// Reads the constants and the table from INPUT. Call once.
#[no_mangle]
pub extern "C" fn configure() {
    unsafe {
        let f = &INPUT;
        let c = &mut CFG;
        c.r = f[0]; c.m = f[1]; c.i_ball = f[2]; c.g = f[3]; c.mu_slide = f[4]; c.mu_roll = f[5]; c.spin_decel = f[6];
        c.e_ball = f[7]; c.mu_ball = f[8]; c.e_cushion = f[9]; c.mu_cushion = f[10]; c.slip_ref = f[11]; c.v_eps = f[12];
        c.wy_eps = f[13]; c.max_travel = f[14]; c.h_max = f[15]; c.h_min = f[16]; c.hl = f[17]; c.hw = f[18]; c.climb = f[19]; c.climb_roll = f[20];
        for i in 0..MAX_RAILS {
            let o = 21 + i * 9;
            c.rails[i] = Rail { ax: f[o], az: f[o + 1], bx: f[o + 2], bz: f[o + 3], nx: f[o + 4], nz: f[o + 5], dx: f[o + 6], dz: f[o + 7], len: f[o + 8] };
        }
        for i in 0..MAX_POCKETS {
            let o = 21 + MAX_RAILS * 9 + i * 3;
            c.pockets[i] = [f[o], f[o + 1], f[o + 2]];
        }
    }
}

/// Balls (cue already struck) are read from INPUT after the config block; results go to OUT and PATHS.
#[no_mangle]
pub extern "C" fn predict(n: usize, cue: usize, max_time: f64, every: f64) {
    unsafe {
        let c = &CFG;
        let base = 21 + MAX_RAILS * 9 + MAX_POCKETS * 3;
        let mut s = Sim { b: [ZERO; NB], n: n.min(NB), first: None, cue: cue.min(NB - 1), npot: 0, pot: [(0.0, 0.0); NB] };
        let mut last = [(0.0, 0.0); NB];
        let mut count = [0usize; NB];
        for i in 0..s.n {
            let o = base + i * 9;
            let f = &INPUT;
            s.b[i] = Ball { id: f[o], x: f[o + 1], z: f[o + 2], vx: f[o + 3], vz: f[o + 4], wx: f[o + 5], wy: f[o + 6], wz: f[o + 7], pocketed: f[o + 8] != 0.0 };
            if s.b[i].pocketed { continue; }
            last[i] = (s.b[i].x, s.b[i].z);
            PATHS[i * MAX_SAMPLES * 2] = s.b[i].x;
            PATHS[i * MAX_SAMPLES * 2 + 1] = s.b[i].z;
            count[i] = 1;
        }
        let mut t = 0.0;
        while t < max_time - 1e-9 {
            let dt = every.min(max_time - t);
            s.simulate(c, dt);
            t += dt;
            for i in 0..s.n {
                if count[i] == 0 || count[i] >= MAX_SAMPLES { continue; }
                let b = &s.b[i];
                let dx = b.x - last[i].0;
                let dz = b.z - last[i].1;
                if dx * dx + dz * dz > 1e-10 {
                    let o = (i * MAX_SAMPLES + count[i]) * 2;
                    PATHS[o] = b.x;
                    PATHS[o + 1] = b.z;
                    last[i] = (b.x, b.z);
                    count[i] += 1;
                }
            }
            if s.all_stopped(c) { break; }
        }
        let f = s.first.unwrap_or((-1.0, 0.0, 0.0));
        OUT[0] = f.0; OUT[1] = f.1; OUT[2] = f.2;
        OUT[3] = if s.b[s.cue].pocketed { 1.0 } else { 0.0 };
        OUT[4] = s.npot as f64;
        for i in 0..NB { OUT[5 + i * 2] = s.pot[i].0; OUT[6 + i * 2] = s.pot[i].1; OUT[5 + NB * 2 + i] = count[i] as f64; }
    }
}
