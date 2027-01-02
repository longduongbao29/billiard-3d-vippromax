// Camera rig: 'stand' (standing behind the shot), 'stance' (down on the cue, eye over the aim line),
// 'top' (whole table from above), 'free' (orbit), 'overlap' (see below). Smooth ~0.6 s transitions between modes.
//
// 'overlap' — Nhìn độ chồng: the camera sits OVERLAP_BACK metres behind the cue ball, exactly on the aim line at ball-centre
// height, with a telephoto lens framed on the first object ball. From there the cue ball physically hides the part of the
// object ball it will cover: what still shows of the object ball beside it is the part the cue ball will miss — the way a
// player judges 'half ball' / 'quarter ball' looking down the cue. Far away the view is almost orthographic, so the two
// balls look nearly the same size. The near plane is pushed out to just behind the cue ball so the rail, the cue stick and
// the room wall between the camera and the ball are clipped instead of blocking the view.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { BALL_R, TABLE } from './physics.js';

// 'attract' is the slow orbit behind the main menu; it is never offered as a view
export const CAMERA_MODES = ['stand', 'stance', 'top', 'free', 'overlap', 'attract'];
const BASE_FOV = 50, BASE_NEAR = 0.02, BASE_FAR = 30;
const OVERLAP_BACK = 8;      // m behind the cue ball
const OVERLAP_FRAME = 3.4;   // half-height of the view at the object ball, in ball radii (zoom 1)

const PRESET = {
  // the cue has to be in the picture in both aiming views: the eye sits above the butt half and looks down the shaft
  stand:  { dist: 1.55, h: 0.98, look: 0.45, lookY: 0.02, min: 0.55, max: 1.5 },
  stance: { dist: 0.86, h: 0.30, look: 0.75, lookY: 0.028, min: 0.45, max: 1.6 },
  top:    { min: 0.45, max: 1.25 },
  overlap: { min: 0.6, max: 2.5 },
  attract: { min: 1, max: 1 },
};
// what the user may change of the two aiming views (metres): eye height, distance behind the cue ball, point looked at ahead of it
export const VIEW_LIMITS = {
  stand:  { h: [0.5, 1.8], dist: [0.8, 2.6], look: [-0.2, 1.4] },
  stance: { h: [0.12, 0.6], dist: [0.45, 1.5], look: [0.2, 1.8] },
};
const pickView = ({ h, dist, look }) => ({ h, dist, look });
export const VIEW_DEFAULTS = { stand: pickView(PRESET.stand), stance: pickView(PRESET.stance) };
const FREE_DEFAULT = { pos: new THREE.Vector3(0, 1.25, 1.75), target: new THREE.Vector3(0, 0, 0) };
const TRANS_TIME = 0.6;
/** Nothing above this height (m) is in the picture when looking down: the lamp (1.7) and the beams of the ceilings. */
export const OVERHEAD = 1.6;
/** Near plane for an eye above that: a small or square screen needs the eye over the beams to see the whole table. Less so the
 *  flatter the look, so that it never reaches what stands on the table. */
export function nearOverhead(pos, target) {
  const up = pos.y - OVERHEAD;
  if (up <= 0) return BASE_NEAR;
  const down = (pos.y - target.y) / Math.hypot(pos.x - target.x, pos.y - target.y, pos.z - target.z);
  return Math.max(BASE_NEAR, up * clamp(down, 0, 1));
}
const LOOK_LOW = 0.12, LOOK_TOP = 1.3;   // how flat and how steep lookBy() may get, rad; its eye stays 20 cm below the lamp (1.7 m)

// ---- attract: a loop of slow shots, each [seconds, fov, from, to, look from, look to]. 'cue' shots are written in the frame of
// the cue stick (x forward along the aim, z to the right, origin at the cue ball), the others in table coordinates.
const SHOTS = [
  // low dolly past the pack
  { t: 8.5, fov: 36, pos: [[1.55, 0.2, 0.78], [1.66, 0.17, 0.12]], look: [[0.55, 0.06, -0.08], [0.5, 0.08, -0.12]] },
  // crane down over the long rail
  { t: 9, fov: 44, pos: [[0.95, 1.5, 1.95], [-0.45, 0.78, 1.62]], look: [[0.1, 0, -0.1], [0.05, 0.02, -0.1]] },
  // round a corner pocket
  { t: 8, fov: 40, orbit: { x: 1.29, z: 0.66, r: [0.66, 0.6], a: [0.12, 1.25], y: [0.3, 0.22] }, look: [[1.08, 0.04, 0.45], [1.05, 0.05, 0.42]] },
  // along the cue
  { t: 7.5, fov: 34, cue: true, pos: [[-1.25, 0.3, 0.3], [-0.55, 0.19, 0.2]], look: [[0.1, 0.02, -0.02], [0.45, 0.03, -0.03]] },
  // wide: the table as an island in the room
  { t: 9, fov: 46, pos: [[-2.95, 0.72, 1.55], [-2.55, 0.98, 2.35]], look: [[0.1, 0.12, -0.1], [0, 0.1, -0.1]] },
  // low from the foot rail, up into the lamp light
  { t: 8, fov: 52, pos: [[2.35, 0.2, 0.35], [2.15, 0.3, 0.95]], look: [[0.1, 0.52, -0.1], [0, 0.46, -0.1]] },
];
const SHOT_FADE = 0.5;        // s, each side of a cut
const DIP_OUT = 0.22;         // s, to black when the menu takes over the picture
const STILL = 4;              // shot held when motion is reduced (the wide one)

const smooth = (t) => t * t * (3 - 2 * t);
const smoother = (t) => t * t * t * (t * (6 * t - 15) + 10);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// shift: how far (CSS px) the picture is moved right, so the subject clears the menu rail
function pose() { return { pos: new THREE.Vector3(), target: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), fov: BASE_FOV, shift: 0 }; }
const copyPose = (p) => ({ pos: p.pos.clone(), target: p.target.clone(), up: p.up.clone(), fov: p.fov || BASE_FOV, shift: p.shift || 0 });

export class CameraRig {
  constructor(camera, dom) {
    this.camera = camera;
    this.dom = dom;
    this.mode = 'stand';
    this.locked = false;               // user input lock (API calls ignore it)
    this.zoom = { stand: 1, stance: 1, top: 1, overlap: 1, attract: 1 };
    this.fade = 0;                     // 0..1 dip to black, for the renderer
    this.attract = { i: 0, t: 0, dip: null };
    this.intro = null;
    this.outro = null;
    this.views = { stand: { ...VIEW_DEFAULTS.stand }, stance: { ...VIEW_DEFAULTS.stance } };
    this.lastAim = 'stand';
    this._calm = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
    this._fadeIn = 0;                  // reduced motion: seconds left of the plain fade that replaces the intro
    this.objDist = { cur: 1.2, target: 1.2 };   // cue ball -> first object ball on the aim line ('overlap' framing)
    this.yaw = 0;
    this.pitch = 0;
    this.look = { az: 0, tilt: 0, back: false };   // a walk round the table while the balls roll, see lookBy()
    this.focus = { angle: 0, x: -0.635, z: 0, tAngle: 0, tx: -0.635, tz: 0 };
    this.cur = pose();
    this.trans = null;
    this.freePose = { pos: FREE_DEFAULT.pos.clone(), target: FREE_DEFAULT.target.clone() };
    this.listeners = [];
    this._tmp = new THREE.Vector3();

    this.viewport = { w: 1, h: 1, top: 0, right: 0, bottom: 0, left: 0 };   // stage size + HUD insets, CSS px ('top' framing)

    this.controls = new OrbitControls(camera, dom);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.minDistance = 0.12;
    this.controls.maxDistance = 4.6;   // the room's curtains and furniture start at 5 m
    this.controls.maxPolarAngle = Math.PI / 2 - 0.03;
    this.controls.enabled = false;

    // any touch of the picture takes the camera back from a running intro or the after-match orbit
    const interrupt = () => { this.skipIntro(); this._endOutro(); };
    dom.addEventListener('pointerdown', interrupt, true);
    dom.addEventListener('wheel', interrupt, { capture: true, passive: true });

    this._rdrag = null;
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    // touch: two fingers = pinch zoom (wheel) + midpoint drag tilt/yaw (right-drag). One finger is the aim drag in app.js.
    this._touches = new Map();         // pointerId -> {x, y}
    this._gesture = null;              // {d, mx, my} of the previous two-finger sample
    const gestureSample = () => {
      const [a, b] = [...this._touches.values()];
      return { d: Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    };
    dom.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return;
      this._touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this._touches.size === 2) this._gesture = gestureSample();
    });
    const touchMove = (e) => {
      const t = this._touches.get(e.pointerId);
      if (!t) return;
      t.x = e.clientX; t.y = e.clientY;
      if (this._touches.size !== 2 || !this._gesture) return;
      const g = gestureSample(), prev = this._gesture;
      this._gesture = g;
      if (this.locked || this.mode === 'free') return;     // free mode: OrbitControls handles touch itself
      const p = PRESET[this.mode];
      this.zoom[this.mode] = clamp(this.zoom[this.mode] * (prev.d / g.d), p.min, p.max);
      if (this.mode === 'overlap') return;               // zoom only: turning would break the down-the-line view
      this.yaw = clamp(this.yaw - (g.mx - prev.mx) * 0.0030, -0.6, 0.6);
      this.pitch = clamp(this.pitch - (g.my - prev.my) * 0.0030, -0.55, 0.55);
    };
    const touchEnd = (e) => {
      if (!this._touches.delete(e.pointerId)) return;
      this._gesture = this._touches.size === 2 ? gestureSample() : null;
    };
    dom.addEventListener('pointermove', touchMove);
    dom.addEventListener('pointerup', touchEnd);
    dom.addEventListener('pointercancel', touchEnd);
    dom.addEventListener('pointerdown', (e) => {
      if (e.button !== 2 || this.locked || this.mode === 'free' || this.mode === 'overlap') return;
      this._rdrag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      try { dom.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    });
    dom.addEventListener('pointermove', (e) => {
      const d = this._rdrag;
      if (!d || d.id !== e.pointerId) return;
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      d.x = e.clientX; d.y = e.clientY;
      this.yaw = clamp(this.yaw - dx * 0.0030, -0.6, 0.6);
      this.pitch = clamp(this.pitch - dy * 0.0030, -0.55, 0.55);
    });
    const end = (e) => { if (this._rdrag && this._rdrag.id === e.pointerId) this._rdrag = null; };
    dom.addEventListener('pointerup', end);
    dom.addEventListener('pointercancel', end);
    dom.addEventListener('wheel', (e) => {
      if (this.locked || this.mode === 'free') return;
      e.preventDefault();
      const z = this.zoom[this.mode];
      const p = PRESET[this.mode];
      this.zoom[this.mode] = clamp(z * Math.exp(e.deltaY * 0.0012), p.min, p.max);
    }, { passive: false });
  }

  onChange(cb) { this.listeners.push(cb); }

  getMode() { return this.mode; }

  get introActive() { return !!this.intro; }

  getView(mode) { return { ...this.views[mode] }; }
  /** Default framing of 'stand' / 'stance'. Anything missing or out of range falls back or is clamped, so stored values are safe to pass. */
  setView(mode, v = {}) {
    const lim = VIEW_LIMITS[mode];
    if (!lim) return;
    for (const k of Object.keys(lim)) {
      const x = v?.[k];
      this.views[mode][k] = typeof x === 'number' && isFinite(x) ? clamp(x, ...lim[k]) : VIEW_DEFAULTS[mode][k];
    }
    this.zoom[mode] = 1;
    if (this.mode === mode) { this.yaw = 0; this.pitch = 0; }
  }

  /** One sweeping move from wherever the camera is (an attract shot included) into the aiming mode. */
  playIntro(ms = 1600) {
    const attract = this.mode === 'attract';
    const from = this._current();
    this.outro = null; this.intro = null; this.trans = null;
    this.controls.enabled = false;
    if (attract) { this.mode = this.lastAim; this.fade = 0; for (const cb of this.listeners) cb(this.mode); }
    if (this._calm.matches || ms <= 0) {
      this._apply(this._desired(this.mode)); this._afterTransition();
      this.fade = 1; this._fadeIn = 0.25;
      return;
    }
    this.fade = 0;
    this.intro = { t: 0, dur: ms / 1000, from };
  }

  skipIntro() {
    if (!this.intro) return;
    this.intro = null;
    this._apply(this._desired(this.mode));
    this._afterTransition();
  }

  /** Slow orbit after a match, until the next setMode / playIntro / touch of the picture. */
  playOutro() {
    if (this._calm.matches || this.mode === 'attract') return;
    const from = this._current();
    this.intro = null; this.trans = null;
    this.controls.enabled = false;
    this.outro = { t: 0, from, a: Math.atan2(from.pos.z / 1.9, from.pos.x / 2.4) };
  }

  _endOutro() {
    if (!this.outro) return;
    this.outro = null;
    this.trans = { t: 0, from: copyPose(this.cur) };
  }

  _current() {
    this._syncCurFromCamera();
    const p = copyPose(this.cur);
    // the target of the orbit camera lives in the controls, not in cur
    if (this.mode === 'free' && !this.trans) p.target.copy(this.controls.target);
    return p;
  }

  get canLook() { return !this.locked && (this.mode === 'stand' || this.mode === 'stance') && !this.intro && !this.outro; }
  /** Drag the aiming view round the middle of the table (dx, dy in px, the same way as the free view) until endLook(). */
  lookBy(dx, dy) {
    if (!this.canLook) return;
    const k = Math.PI * 1.4 / Math.max(this.viewport.h, 1), l = this.look, v = this.views[this.mode], z = this.zoom[this.mode];
    const h = v.h * z - PRESET[this.mode].lookY, flat = v.dist * z + v.look, e0 = Math.atan2(h, flat);
    const most = Math.max(e0, Math.min(LOOK_TOP, Math.asin(Math.min(1, 1.5 / Math.hypot(h, flat)))));
    l.back = false;
    l.az = wrapPi(l.az - dx * k);
    l.tilt = clamp(l.tilt + dy * k, Math.min(0, LOOK_LOW - e0), most - e0);
  }
  /** Walk back to the aiming view, the short way round. */
  endLook() { this.look.back = true; }

  setMode(mode, instant = false) {
    if (!CAMERA_MODES.includes(mode)) return;
    const busy = this.intro || this.outro;
    if (mode === this.mode && !instant && !busy) return;
    if (this.mode === 'free' && !this.trans && !busy) {
      // remember where the user left the orbit camera
      this.freePose.pos.copy(this.camera.position);
      this.freePose.target.copy(this.controls.target);
    }
    // snapshot the current pose as the transition start
    this._syncCurFromCamera();
    this.controls.enabled = false;
    const was = this.mode;
    this.mode = mode;
    this.intro = null; this.outro = null;
    this.yaw = 0; this.pitch = 0;
    this.look.az = this.look.tilt = 0;
    this._fadeIn = 0; this.fade = 0;
    if (mode !== 'attract') this.lastAim = mode;
    if (mode === 'attract') {
      // no swoop into the first shot (it would cross the rails): dip to black where we are, cut, fade up
      const a = this.attract;
      a.i = this._calm.matches ? STILL : 0; a.t = 0;
      a.dip = instant || this._calm.matches || was === 'attract' ? null : { t: 0, from: copyPose(this.cur) };
      this.trans = null;
      if (!a.dip) { this.fade = this._calm.matches ? 0 : 1; this._apply(this._desired(mode)); }
    } else if (instant) { this.trans = null; this._apply(this._desired(mode)); this._afterTransition(); }
    else this.trans = { t: 0, from: copyPose(this.cur) };
    for (const cb of this.listeners) cb(mode);
  }

  /** The next turn of the aim is ours, not the player's hand: the view swings round instead of jumping. false = the hand is back. */
  easeAim(on = true) { this._ease = on ? 1.2 : 0; }

  setFocus(angle, x, z, instant = false) {
    const f = this.focus;
    f.tAngle = angle; f.tx = x; f.tz = z;
    if (instant) { f.angle = angle; f.x = x; f.z = z; }
  }

  /** Stage size and the strips the HUD covers (CSS px): 'top' fits the whole table into what is left. */
  setViewport(w, h, ins = {}) {
    this.viewport = { w, h, top: ins.top || 0, right: ins.right || 0, bottom: ins.bottom || 0, left: ins.left || 0 };
  }

  /** 'overlap' framing: distance along the aim line from the cue ball to the object ball it will hit (null = nothing hit). */
  setOverlapDist(d) { this.objDist.target = clamp(d == null ? 1.2 : d, 0.15, 3.2); }

  reset() {
    if (this.mode === 'free') {
      this.freePose.pos.copy(FREE_DEFAULT.pos); this.freePose.target.copy(FREE_DEFAULT.target);
      this._syncCurFromCamera();
      this.controls.enabled = false;
      this.trans = { t: 0, from: copyPose(this.cur) };
    } else {
      this.zoom[this.mode] = 1; this.yaw = 0; this.pitch = 0;
    }
  }

  _syncCurFromCamera() {
    const c = this.camera;
    this.cur.pos.copy(c.position);
    if (this.mode === 'free' && !this.trans) this.cur.target.copy(this.controls.target);
    this.cur.up.copy(c.up);
  }

  _desired(mode) {
    const p = pose();
    const f = this.focus;
    if (mode === 'free') {
      p.pos.copy(this.freePose.pos); p.target.copy(this.freePose.target);
      return p;
    }
    if (mode === 'attract') {
      const s = SHOTS[this.attract.i];
      // mostly constant speed with a soft start and stop, like a dolly
      const u = this._calm.matches ? 0.5 : clamp(this.attract.t / s.t, 0, 1), k = u * 0.55 + smooth(u) * 0.45;
      const mix = (a, b) => a + (b - a) * k;
      if (s.orbit) {
        const o = s.orbit, a = mix(...o.a), r = mix(...o.r);
        p.pos.set(o.x + Math.cos(a) * r, mix(...o.y), o.z + Math.sin(a) * r);
      } else p.pos.set(...s.pos[0].map((v, j) => mix(v, s.pos[1][j])));
      p.target.set(...s.look[0].map((v, j) => mix(v, s.look[1][j])));
      if (s.cue) {
        const ca = Math.cos(f.angle), sa = Math.sin(f.angle);
        for (const v of [p.pos, p.target]) v.set(f.x + ca * v.x - sa * v.z, v.y, f.z + sa * v.x + ca * v.z);
      }
      p.fov = s.fov;
      p.shift = Math.min(210, this.viewport.w * 0.17);
      return p;
    }
    if (mode === 'top') {
      const halfH = TABLE.W / 2 + 0.205, halfW = TABLE.L / 2 + 0.21;            // table incl. wooden rails + a small margin
      const v = this.viewport;
      const tanV = Math.tan(THREE.MathUtils.degToRad(BASE_FOV) / 2);
      const freeW = Math.max(v.w - v.left - v.right, 1), freeH = Math.max(v.h - v.top - v.bottom, 1);
      const mPerPx = Math.max(2 * halfW / freeW, 2 * halfH / freeH) * this.zoom.top;
      // shift the camera so the table centre lands in the middle of the free area (screen right = +x, screen down = +z)
      const cx = -mPerPx * (v.left - v.right) / 2, cz = -mPerPx * (v.top - v.bottom) / 2;
      p.pos.set(cx, mPerPx * v.h / (2 * tanV), cz + 0.0001);
      p.target.set(cx, 0, cz);
      p.up.set(0, 0, -1);
      return p;
    }
    const ca = Math.cos(f.angle), sa = Math.sin(f.angle);
    if (mode === 'overlap') {
      const d = this.objDist.cur;
      p.pos.set(f.x - ca * OVERLAP_BACK, BALL_R, f.z - sa * OVERLAP_BACK);
      p.target.set(f.x + ca * d, BALL_R, f.z + sa * d);
      p.fov = THREE.MathUtils.radToDeg(2 * Math.atan((OVERLAP_FRAME * BALL_R / this.zoom.overlap) / (OVERLAP_BACK + d)));
      return p;
    }
    const pr = this.views[mode];
    const k = this.zoom[mode];
    p.pos.set(f.x - ca * pr.dist * k, pr.h * k, f.z - sa * pr.dist * k);
    p.target.set(f.x + ca * pr.look, PRESET[mode].lookY, f.z + sa * pr.look);
    if (this.yaw !== 0 || this.pitch !== 0) {
      // rotate the view vector about the eye: yaw about world Y, pitch about the camera's right axis
      const v = this._tmp.copy(p.target).sub(p.pos);
      const len = v.length();
      v.applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
      const right = new THREE.Vector3().crossVectors(v, new THREE.Vector3(0, 1, 0)).normalize();
      v.applyAxisAngle(right, this.pitch);
      v.setLength(len);
      p.target.copy(p.pos).add(v);
    }
    const { az, tilt } = this.look;
    if (az !== 0 || tilt !== 0) {
      const v = this._tmp.copy(p.pos).sub(p.target), r = v.length(), flat = Math.hypot(v.x, v.z) || 1e-6, e = Math.atan2(v.y, flat) + tilt;
      const c = Math.cos(e) * r / flat;
      p.pos.set(p.target.x + v.x * c, p.target.y + Math.sin(e) * r, p.target.z + v.z * c);
      const up = new THREE.Vector3(0, 1, 0);
      p.pos.applyAxisAngle(up, az); p.target.applyAxisAngle(up, az);
    }
    return p;
  }

  _apply(d) {
    this.cur.pos.copy(d.pos); this.cur.target.copy(d.target); this.cur.up.copy(d.up); this.cur.fov = d.fov; this.cur.shift = d.shift;
    this._push();
  }

  _push() {
    const c = this.camera;
    const fov = this.cur.fov || BASE_FOV;
    // the overlap view sits at ball height (0.0286 m); every other view keeps the old 4 cm floor
    const minY = fov < 20 ? 0.01 : 0.04;
    if (this.cur.pos.y < minY) this.cur.pos.y = minY;
    c.position.copy(this.cur.pos);
    c.up.copy(this.cur.up).normalize();
    c.lookAt(this.cur.target);
    // telephoto (overlap view and its transitions): clip everything closer than the back of the cue ball
    let near = nearOverhead(c.position, this.cur.target), far = BASE_FAR;
    if (fov < 20) {
      const dist = Math.hypot(c.position.x - this.focus.x, c.position.y - BALL_R, c.position.z - this.focus.z);
      near = Math.max(near, dist - BALL_R - 0.012);
      far = Math.max(BASE_FAR, dist + 8);
    }
    if (c.fov !== fov || c.near !== near || c.far !== far) { c.fov = fov; c.near = near; c.far = far; c.updateProjectionMatrix(); }
    this._shift(this.cur.shift || 0);
    c.userData.focus = this.cur.pos.distanceTo(this.cur.target);   // for the lens blur of the menu mood
  }

  _shift(px) {
    const c = this.camera, { w, h } = this.viewport;
    if (px < 0.5) { if (c.view?.enabled) c.clearViewOffset(); return; }
    const v = c.view;
    if (!v?.enabled || v.offsetX !== -px || v.fullWidth !== w || v.fullHeight !== h) c.setViewOffset(w, h, -px, 0, w, h);
  }

  _afterTransition() {
    if (this.mode === 'free') {
      this.camera.position.copy(this.cur.pos);
      this.controls.target.copy(this.cur.target);
      this.controls.enabled = !this.locked;
      this.camera.up.set(0, 1, 0);
      this.controls.update();
    }
  }

  _updateAttract(dt) {
    const a = this.attract;
    if (a.dip) {
      a.dip.t += dt;
      this.fade = Math.min(1, a.dip.t / DIP_OUT);
      if (a.dip.t < DIP_OUT) return;
      a.dip = null; a.t = 0;
      this.fade = 1;
    } else if (!this._calm.matches) {
      a.t += dt;
      if (a.t >= SHOTS[a.i].t) { a.i = (a.i + 1) % SHOTS.length; a.t = 0; }
    }
    this.fade = this._calm.matches ? 0 : 1 - smooth(clamp(Math.min(a.t, SHOTS[a.i].t - a.t) / SHOT_FADE, 0, 1));
    this._apply(this._desired('attract'));
  }

  // one curve from where we were into the mode: the eye rises over the table and settles, the look runs ahead of it
  _updateIntro(dt) {
    const it = this.intro;
    it.t += dt;
    const u = clamp(it.t / it.dur, 0, 1), s = smoother(u);
    const d = this._desired(this.mode), a = it.from, cur = this.cur;
    const ax = a.pos.x, ay = a.pos.y, az = a.pos.z;
    // swing around the middle of the table on a cylinder, so the path never cuts through the lamp or the rails
    const a0 = Math.atan2(az, ax), a1 = Math.atan2(d.pos.z, d.pos.x), r0 = Math.hypot(ax, az), r1 = Math.hypot(d.pos.x, d.pos.z);
    const turn = wrapPi(a1 - a0), ang = a0 + turn * s;
    const rad = r0 + (r1 - r0) * s + 0.25 * Math.sin(Math.PI * s);
    const high = Math.max(ay, d.pos.y);
    const lift = Math.max(0, Math.min(0.5, 1.4 - high)) * Math.sin(Math.PI * s);
    cur.pos.set(Math.cos(ang) * rad, ay + (d.pos.y - ay) * s + lift, Math.sin(ang) * rad);
    // blend in from the straight line so a start near the middle of the table does not whip round
    const w = clamp((Math.min(r0, r1) - 0.3) / 0.8, 0, 1);
    this._tmp.lerpVectors(a.pos, d.pos, s); this._tmp.y += lift;
    cur.pos.lerp(this._tmp, 1 - w);
    const sl = smoother(clamp(u * 1.3, 0, 1));
    cur.target.lerpVectors(a.target, d.target, sl);
    cur.up.lerpVectors(a.up, d.up, s);
    cur.fov = a.fov * Math.pow((d.fov || BASE_FOV) / a.fov, s);
    cur.shift = a.shift * (1 - sl);
    this._push();
    if (u >= 1) { this.intro = null; this._afterTransition(); }
  }

  _updateOutro(dt) {
    const o = this.outro, cur = this.cur, a = o.from;
    o.t += dt;
    const k = smoother(clamp(o.t / 2.6, 0, 1));
    const ang = o.a + o.t * 0.085;
    const to = this._tmp.set(Math.cos(ang) * 2.4, 1.02 + 0.08 * Math.sin(o.t * 0.21), Math.sin(ang) * 1.9);
    cur.pos.lerpVectors(a.pos, to, k);
    cur.target.lerpVectors(a.target, to.set(0, 0.02, 0), k);
    cur.up.lerpVectors(a.up, to.set(0, 1, 0), k);
    cur.fov = a.fov * Math.pow(BASE_FOV / a.fov, k);
    cur.shift = a.shift * (1 - k);
    this._push();
  }

  update(dt) {
    // smooth the focus so the view follows the aim continuously but without jitter
    if (this._fadeIn > 0) { this._fadeIn = Math.max(0, this._fadeIn - dt); this.fade = this._fadeIn / 0.25; }
    const f = this.focus;
    this._ease = Math.max(0, (this._ease || 0) - dt);
    const ka = 1 - Math.exp(-(this._ease ? 5 : 18) * dt), kp = 1 - Math.exp(-9 * dt);
    f.angle += wrapPi(f.tAngle - f.angle) * ka;
    f.x += (f.tx - f.x) * kp;
    f.z += (f.tz - f.z) * kp;
    const l = this.look;
    if (l.back && (l.az || l.tilt)) {
      const keep = Math.exp(-5 * dt);
      l.az *= keep; l.tilt *= keep;
      if (Math.abs(l.az) + Math.abs(l.tilt) < 0.002) l.az = l.tilt = 0;
    }
    this.objDist.cur += (this.objDist.target - this.objDist.cur) * kp;

    if (this.intro) { this._updateIntro(dt); return; }
    if (this.outro) { this._updateOutro(dt); return; }
    if (this.mode === 'attract' && !this.trans) { this._updateAttract(dt); return; }
    if (this.trans) {
      const tr = this.trans;
      tr.t += dt;
      const s = smooth(clamp(tr.t / TRANS_TIME, 0, 1));
      const d = this._desired(this.mode);
      this.cur.pos.lerpVectors(tr.from.pos, d.pos, s);
      this.cur.target.lerpVectors(tr.from.target, d.target, s);
      this.cur.up.lerpVectors(tr.from.up, d.up, s);
      // zoom in/out in log space so the telephoto change looks even (50° <-> ~1.4°)
      const f0 = tr.from.fov || BASE_FOV, f1 = d.fov || BASE_FOV;
      this.cur.fov = f0 * Math.pow(f1 / f0, s);
      this.cur.shift = tr.from.shift * (1 - s);
      this._push();
      if (tr.t >= TRANS_TIME) { this.trans = null; this._afterTransition(); }
      return;
    }
    if (this.mode === 'free') {
      this.controls.enabled = !this.locked;
      // panning must not carry the orbit off into the furniture
      const t = this.controls.target;
      t.set(clamp(t.x, -1.3, 1.3), clamp(t.y, -0.3, 0.6), clamp(t.z, -0.8, 0.8));
      this.controls.update();
      this.cur.pos.copy(this.camera.position);
      this.cur.target.copy(this.controls.target);
      this.cur.up.copy(this.camera.up);
      this.cur.fov = BASE_FOV;
      this.cur.shift = 0;
      const near = nearOverhead(this.camera.position, this.cur.target);
      if (this.camera.near !== near) { this.camera.near = near; this.camera.updateProjectionMatrix(); }
      this._shift(0);
      this.camera.userData.focus = this.cur.pos.distanceTo(this.cur.target);
      return;
    }
    this._apply(this._desired(this.mode));
  }
}
