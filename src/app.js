// Billiard 3D VipProMax — app wiring: game loop, input, shot flow, and the public `game` API (see docs/CONTRACT.md).
import * as THREE from 'three';
import { BALL_R as R, TABLE, PHYS, createRack, cloneBalls, strike, step, allStopped, TICK, predictPath, setBlockedPocket, setGuardedPocket, setTableKind, getTableKind, kindOf } from './physics.js';
import { TABLE_STYLES, BALL_SETS, tableStyle, ballSet } from './looks.js';
import { newTrack, track, scored } from './carom.js';
import { wobble } from './skills-core.js';
import { createKeys } from './keys.js';
import { initWasmPhysics } from './physics-wasm.js';
import { createScene } from './scene.js';
import { CameraRig, VIEW_LIMITS, VIEW_DEFAULTS } from './camera.js';
import { createUI } from './ui.js';
import { Pacer, Governor } from './perf.js';
import { audio, VOLUME_MAX } from './audio.js';
import { initTutorial } from './tutorial.js';
import { createGuideCat } from './guide-cat.js';
import { createAcademy } from './academy.js';
import { createMenu } from './menu.js';
import { createUpdates } from './update.js';
import { createMatch, matchStats } from './match.js';
import { createLink } from './link.js';
import { createOnline } from './online.js';
import { createViewEditor } from './view-editor.js';
import { createEmotes } from './emotes.js';
import { readFirst, readLater } from './preload.js';
import { loadRoom, uploadRoom } from './room.js';
import { CUES } from './cues.js';
import { SCENES, sceneOf } from './scenes.js';
import { freshAim, firstOnLine } from './fresh-aim.js';

// ------------------------------------------------------------------ constants & helpers
const P_MIN = 0.3, P_MAX = 8;                       // m/s the power bar maps onto
const fToV = (f) => P_MIN + (P_MAX - P_MIN) * f * f; // non-linear: soft shots stay controllable
const vToF = (v) => Math.sqrt(Math.min(1, Math.max(0, (v - P_MIN) / (P_MAX - P_MIN))));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const CHARGE_TIME = 1.6;                            // s from 0 to full power
const MAX_ROLL_TIME = 60;                           // s, safety net
const HEAD = { get x() { return -TABLE.L / 4; }, z: 0 };

// ------------------------------------------------------------------ device classes (must be set before initTutorial runs)
// <html class="touch">: coarse pointer or ?mobile=1.  <html class="compact">: phone-sized viewport or ?mobile=1 (re-evaluated on resize).
const forceMobile = new URLSearchParams(location.search).get('mobile') === '1';
const isTouchDevice = forceMobile || (window.matchMedia && matchMedia('(pointer: coarse)').matches);
const isCompactViewport = () => forceMobile || Math.max(innerWidth, innerHeight) <= 1000 || Math.min(innerWidth, innerHeight) <= 500;
document.documentElement.classList.toggle('touch', isTouchDevice);
document.documentElement.classList.toggle('compact', isCompactViewport());

const view = document.getElementById('view');
const stage = document.getElementById('stage');
const compactGfx = isCompactViewport();
// Graphics setting: the render pixel ratio at most, and the lowest share of it a machine that cannot keep up may fall to by
// itself (perf.js). 'lite' also leaves out shadows and other extras from the start.
const QUALITY = {
  lite: { pr: 1, min: 0.75, label: 'Máy yếu' }, smooth: { pr: 1, min: 0.85, label: 'Mượt' },
  sharp: { pr: 1.5, min: 0.8, label: 'Nét' }, ultra: { pr: 2, min: 0.7, label: 'Rất nét' },
};
const stored = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const store = (k, v) => { try { localStorage.setItem(k, v); } catch { /* works, but is not remembered */ } };
const weakDevice = (navigator.deviceMemory || 8) <= 3 || (navigator.hardwareConcurrency || 8) <= 3;
let quality = QUALITY[stored('bt.quality')] ? stored('bt.quality') : weakDevice ? 'lite' : compactGfx ? 'sharp' : 'ultra';
let autoFx = stored('bt.autofx') !== '0', showFps = stored('bt.fps') === '1';
// A phone has 3 screen pixels to a CSS pixel, so 1.5x is visibly soft: these settings may go further there. QUALITY's own pr and
// min stay where it starts and the lowest it may fall to, so that nobody starts slower than with them.
const PHONE_PR = { sharp: 2, ultra: 2.5 };
const maxPr = () => Math.min(window.devicePixelRatio || 1, (compactGfx && PHONE_PR[quality]) || QUALITY[quality].pr);
let governor = null;
/** fresh: forget what was given up before. It is forgotten anyway after a day: the phone may just have been hot. */
function newGovernor(fresh = false) {
  let was = null;
  if (!fresh) try { was = JSON.parse(stored('bt.auto')); } catch { /* start in full */ }
  if (was?.q !== quality || !(Date.now() - was.t < 864e5)) was = null;
  let min = compactGfx || quality !== 'ultra' ? QUALITY[quality].min : 0.5;   // on a PC 'ultra' draws more than the screen has
  let ratio = was?.r;
  if (compactGfx) {                                 // the governor's ratios are shares of maxPr()
    const base = Math.min(window.devicePixelRatio || 1, QUALITY[quality].pr), top = maxPr();
    min = base * min / top;
    ratio = (was ? was.r * (was.c ?? base) : base) / top;   // c: the maxPr() it was remembered against
  }
  governor = autoFx ? new Governor({ max: 1, min, step: 0.1, ratio, level: was?.l ? 1 : 0, least: quality === 'lite' ? 1 : 0 }) : null;
}
newGovernor();
// Edges are always smoothed: it can only be chosen here, before the first frame, and costs 1 ms on an Intel UHD 630. It was left
// out on 'lite' and on a machine the governor had slowed down once, which then had jagged edges until the next start.
const scene = createScene(view, { compact: compactGfx, weak: weakDevice, pixelRatio: QUALITY[quality].pr });   // lighter materials on phones (decided once, at startup)
// 'ultra' supersamples on ordinary (dpr 1) desktop screens, where edges and ball numbers look rough otherwise. The pixel
// budget keeps a 2K / 4K window from asking for more than an integrated GPU can fill.
function renderRatio() {
  let r = maxPr();
  if (quality === 'ultra' && !compactGfx) r = Math.max(r, Math.min(2, Math.sqrt(8.5e6 / Math.max(innerWidth * innerHeight, 1))));
  return r * (governor?.ratio ?? 1);
}
function applyRenderRatio() { const r = renderRatio(); if (Math.abs(r - scene.getPixelRatio()) > 0.01) scene.setPixelRatio(r); }
// post effects: none on 'smooth', grade and vignette on 'sharp', bloom and the menu's lens blur on 'ultra'
function applyEffects() {
  const less = quality === 'lite' || governor?.level > 0;
  scene.setEconomy(less);
  scene.setEffects(less ? 0 : { smooth: 0, sharp: 1, ultra: 2 }[quality] ?? 0);
}
applyRenderRatio();
applyEffects();
function setQuality(q) {
  if (!QUALITY[q]) return;
  quality = q;
  store('bt.quality', quality);
  newGovernor(true);
  applyRenderRatio();
  applyEffects();
  ui.setQuality(quality);
}
function setAutoFx(on) { autoFx = on; store('bt.autofx', on ? '1' : '0'); newGovernor(true); applyRenderRatio(); applyEffects(); }
const canvas = scene.renderer.domElement;
const rig = new CameraRig(scene.camera, canvas);
{
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('bt.views')); } catch { /* unreadable: defaults */ }
  for (const m of ['stand', 'stance']) rig.setView(m, saved?.[m]);
}
function setView(mode, v) {
  rig.setView(mode, v);
  try { localStorage.setItem('bt.views', JSON.stringify({ stand: rig.getView('stand'), stance: rig.getView('stance') })); } catch { /* ignore */ }
}
// aim sensitivity: a factor on the swipe / mouse gain, chosen in the settings
const SENS_MIN = 0.3, SENS_MAX = 2.5;
let aimSens = (() => { try { const v = parseFloat(localStorage.getItem('bt.aimSens')); if (v >= SENS_MIN && v <= SENS_MAX) return v; } catch { /* ignore */ } return 1; })();
function setAimSens(v) { aimSens = clamp(v, SENS_MIN, SENS_MAX); try { localStorage.setItem('bt.aimSens', String(aimSens)); } catch { /* ignore */ } }

// ------------------------------------------------------------------ state
const balls = createRack('8ball');                  // live array, mutated in place so references stay valid
const shot = { angle: 0, power: fToV(0.35), spinX: 0, spinY: 0, jump: 0 };   // jump: how far the cue is raised, 0..1
let state = 'aiming';                               // 'aiming' | 'rolling' | 'placing' | 'replay'
let locks = {};
let guide = 'full';
let aimLineOn = true;
let aidsOff = false;               // setAids(false): a match is played without any aiming aid; the user's own guide settings are kept
let preShot = cloneBalls(balls);
let lastPowerF = null;
let demo = null;                 // {shot, layout} while demoShot() is playing
let picker = null;               // {kind:'point'|'ball', cb}
let hlBallId = null;             // highlightBall target (glow ring + rim light), null = none
let ballInHand = false;          // setBallInHand(true): the cue ball may be dragged before every shot
let kitchen = false;             // ... but only behind the head string (the break)
let placingCueOnly = false;      // 'placing' state entered by ball-in-hand (only the cue ball can be moved)
// fun mode (skills.js): what is in force for the running or coming stroke
let sight = false, sightWith = null, shaken = false, force = null, swipe = null, swipeFrom = null;
let allowedCams = null;          // null = all
const camAllowed = (m) => !allowedCams || allowedCams.includes(m);

const listeners = {};
const emit = (evt, ...args) => { for (const cb of [...(listeners[evt] || [])]) { try { cb(...args); } catch (err) { console.error(`game '${evt}' listener failed:`, err); } } };

const cueBall = () => balls.find((b) => b.id === 0);
const shotCopy = () => ({ angle: shot.angle, power: shot.power, spinX: shot.spinX, spinY: shot.spinY, jump: shot.jump });

// roll tracking
let strikePending = null;        // {at, dur, g0}, at: performance.now() of its beginning, cue thrust before the physics strike
let freeAim = false;             // no rules and no lesson decide where the cue points: a stroke is followed by a fresh aim at any ball
let aimIds = null;               // the balls the last fresh aim chose from
let firedFrom = null;            // { balls, angle }: preShot and the aim when the last stroke was played, for undo
let fired = null;                // the shot as it was when the user fired: later power / spin changes are for the next one
let roll = null;                 // per-shot bookkeeping while rolling
let frames = [];                 // [{t, a: Float32Array}] recorded during the last shot
let evLog = [];                  // [{t, ev}]
let replay = null;               // {t, i, ei}
const cueVis = { gap: 0.1, alpha: 1, hold: 0 };
let charging = false, chargeT = 0, lastAimEmit = 0;

// guides: the aim line follows every drawn frame; the predicted paths as often as this machine can afford them
let guideDirty = true, guidesShown = false;
let pathStale = false, lastPredict = 0, predictCost = 0;   // predictCost: ms, smoothed

// ------------------------------------------------------------------ UI
const keys = createKeys();
const ui = createUI(stage, {
  keys,
  rack: (t) => { if (!locks.place && !demo) { game.setRack(t); emit('reset', { reason: 'rack' }); } },
  home: () => openMenu(),
  academy: () => openAcademy(),
  reset: () => { if (!demo && !locks.undo) game.undoShot(); },
  replay: () => { if (!locks.replay) game.replay(); },
  place: () => { if (!locks.place) togglePlacing(); },
  quality: (q) => setQuality(q),
  camera: (m) => { if (!locks.camera && camAllowed(m)) game.setCameraMode(m); },
  guide: (g) => { if (!locks.guide) game.setGuide(g); },
  aimLine: () => { if (!locks.guide) toggleAimLine(); },
  mute: () => toggleMute(),
  autoTop: () => toggleAutoTop(),
  autoBack: (to) => setAutoBack(to),
  menuOpen: (on) => match.pause(on),
  viewEditor: () => openViewEditor(),
  looks: () => { ui.setMenu(false); openLooks(); },
  volume: { max: VOLUME_MAX, get: () => audio.getVolume('game'), set: (v) => audio.setVolume('game', v), sample: () => audio.ballHit(3) },
  sens: { min: SENS_MIN, max: SENS_MAX, get: () => aimSens, set: setAimSens },
  help: () => ui.setHelp(!ui.isHelpOpen()),
  panelToggle: () => game.setPanelOpen(!game.isPanelOpen()),
  cancelPick: () => cancelPicker(),
  shootPress: () => shootBtnPress(),
  shootRelease: () => shootBtnRelease(),
  nudgeStart: (dir) => nudgeStart(dir),
  nudgeEnd: () => nudgeEnd(),
  // power and spin may be set while the balls roll: they are for the next shot (the running one was copied when it was fired).
  // Refused input (locked, replay, demo): push the real value back, or the widget keeps showing one the shot does not have.
  spin: (x, y) => { if (!locks.spin && canPreset()) game.setShot({ spinX: x, spinY: y }); else syncShotUI(); },
  jump: (j) => { if (!locks.spin && canPreset()) game.setShot({ jump: j }); },
  jumpOpen: () => { if (!shot.jump) raiseCue(40 / PHYS.JUMP_ANGLE); },
  powerSlider: (f) => { if (!locks.power && canPreset()) game.setShot({ power: fToV(f) }); else syncShotUI(); },
});

const canPreset = () => state !== 'replay' && !demo && !charging;
function toggleAimLine() { game.setAimLine(!aimLineOn); }
// ------------------------------------------------------------------ auto top view while balls roll
// From the aiming views (stand / stance / free / overlap) you cannot see where the balls go, so every
// shot (and demo / replay) flies the camera to 'top' shortly after the strike and LEAVES it there once
// everything has stopped: the user asked for the table overview after each shot, and picks the next
// aiming view themselves. Toggle: key V / "Tự về Trên" button, remembered.
// 'autoBack': once the balls have stopped and it is their turn, the view they aimed with comes back ('last'), or one they chose
// for every stroke (its id); 'off' = the view stays.
let autoTopOn = (() => { try { return localStorage.getItem('bt.autoTop') !== '0'; } catch { return true; } })();
let autoCam = null;              // { prev, delay, hold } — delay>0: waiting to fly up; hold>=0: counting down to return
let autoCamOwn = false;          // true while autoCam itself is changing the camera
let topFrom = null;              // the view the app left for 'top' by itself; null once the player picks a view
let topHeld = false;             // holdTopView(true): the match needs the whole table for a moment
const AUTO_TOP_DELAY = 0.25, AUTO_TOP_HOLD = 1.2, AUTO_BACK_HOLD = 0.9;
const BACK_TO = ['off', 'last', 'stand', 'stance', 'free', 'overlap'];
let autoBack = (() => { const v = stored('bt.autoBack'); return v === '0' ? 'off' : BACK_TO.includes(v) ? v : 'last'; })();   // '1' was 'last'
let backIn = -1;                 // >= 0: seconds left before going back
let lastView = 'stand';          // the view in use, the menu backdrop left out
function autoCamSet(m) {
  const was = rig.getMode();
  if (m === 'top' && was !== 'top' && was !== 'attract') topFrom = was;
  autoCamOwn = true;
  try { rig.setMode(m); } finally { autoCamOwn = false; }
}
function autoTopStart(delay = AUTO_TOP_DELAY) {
  if (!autoTopOn || autoCam || locks.camera || !camAllowed('top')) return;   // tutorial owns the camera
  const m = rig.getMode();
  if (m === 'top') return;                          // already watching from above
  autoCam = { prev: m, delay, hold: -1 };
  if (delay <= 0) autoCamSet('top');
}
// A shot that stops before the fly-up delay still ends on 'top'.
function autoTopEnd() {
  if (autoBack !== 'off') backIn = AUTO_BACK_HOLD;
  if (autoCam) { if (autoCam.delay > 0) { autoCam = null; autoCamSet('top'); } else autoCam.hold = AUTO_TOP_HOLD; }
}
function autoBackTick(dt) {
  if (backIn < 0) return;
  const m = rig.getMode(), to = autoBack === 'last' ? (m === 'top' ? topFrom : null) : autoBack;
  if (m === 'attract') return;                      // the menu is open: afterwards
  if (autoBack === 'off' || !to || m === to || state === 'rolling' || state === 'replay') { backIn = -1; return; }
  // the opponent's turn is watched from above to its end; nothing moves under a finger that aims or carries a ball
  if (topHeld || locks.aim || locks.camera || demo || picker || aimDrag || placeDrag) return;
  backIn -= dt;
  if (backIn < 0 && camAllowed(to)) autoCamSet(to);
}
function setAutoBack(to) {
  if (!BACK_TO.includes(to)) return;
  autoBack = to;
  store('bt.autoBack', to === 'off' ? '0' : to);
  ui.setAutoBack(to);
}
function autoTopTick(dt) {
  if (!autoCam) return;
  if (autoCam.delay > 0) { autoCam.delay -= dt; if (autoCam.delay <= 0) autoCamSet('top'); return; }
  if (autoCam.hold < 0) return;
  autoCam.hold -= dt;
  if (autoCam.hold <= 0) {
    autoCam = null;                                 // stay on 'top' (see header comment)
  }
}
function toggleAutoTop() {
  autoTopOn = !autoTopOn;
  try { localStorage.setItem('bt.autoTop', autoTopOn ? '1' : '0'); } catch { /* ignore */ }
  ui.setAutoTop(autoTopOn);
  ui.toast(autoTopOn ? 'Sau mỗi cú đánh sẽ tự chuyển về góc Từ trên' : 'Đã tắt tự chuyển góc Từ trên khi bi lăn', 1800);
}

function toggleMute() { const m = audio.toggleMute(); ui.setMuted(m); ui.toast(m ? 'Đã tắt âm thanh' : 'Đã bật âm thanh', 1000); }

// ------------------------------------------------------------------ ball bookkeeping
function replaceBalls(list) { balls.length = 0; balls.push(...list); }

function mkBall(id, x, z) { return { id, pos: { x, z }, vel: { x: 0, z: 0 }, w: { x: 0, y: 0, z: 0 }, pocketed: false }; }

function loadBalls(list) {
  cancelActivity();
  replaceBalls(list);
  preShot = cloneBalls(balls);
  frames = []; evLog = [];                        // the recorded shot belongs to the old table: replaying it here would show the wrong balls
  scene.resetBallState(balls);
  for (const m of scene.ballMeshes) if (m.userData) m.quaternion.random();
  scene.ballMeshes[0].quaternion.set(0, 0, 0, 1);
  scene.showMarkers([], balls);
  guideDirty = true;
}

// stop anything in flight (roll / replay / placing / charge) and return to 'aiming'
function cancelActivity() {
  strikePending = null; roll = null; replay = null; charging = false; demo = null;
  placingCueOnly = false;
  frames = frames.length && state === 'rolling' ? [] : frames;
  state = 'aiming';
  ui.setPlacing(false);
  cueVis.alpha = 0; cueVis.hold = 0;
}

let cueOwner = 0;                                 // three-cushion: whose ball is ball 0
/** The other table (docs/CONTRACT.md round 10). The balls on it have to be laid out right after. */
function useTable(kind) {
  if (kind === getTableKind()) return;
  cancelActivity();
  setTableKind(kind);
  cueOwner = 0;
  scene.setTableKind();
  document.getElementById('app').classList.toggle('carom-on', kind === 'carom');
  guideDirty = true;
  resize();                                       // the view from above fits another size
}

function defaultShot() { shot.angle = 0; shot.power = fToV(0.35); shot.spinX = 0; shot.spinY = 0; shot.jump = 0; }

// ------------------------------------------------------------------ guides
function computeAimLine() {
  const c = cueBall();
  if (!c || c.pocketed) return null;
  const dx = Math.cos(shot.angle), dz = Math.sin(shot.angle);
  let tMin = 4;
  for (const b of balls) {
    if (b.id === 0 || b.pocketed) continue;
    const rx = b.pos.x - c.pos.x, rz = b.pos.z - c.pos.z;
    const proj = rx * dx + rz * dz;
    if (proj <= 0) continue;
    const perp2 = rx * rx + rz * rz - proj * proj;
    if (perp2 >= 4 * R * R) continue;
    const t = proj - Math.sqrt(4 * R * R - perp2);
    if (t > 0 && t < tMin) tMin = t;
  }
  for (const r of TABLE.rails) {
    const nd = r.n.x * dx + r.n.z * dz;
    if (nd >= -1e-6) continue;
    const t = (r.n.x * (r.a.x - c.pos.x) + r.n.z * (r.a.z - c.pos.z) + R) / nd;
    if (t <= 0 || t >= tMin) continue;
    const hx = c.pos.x + dx * t, hz = c.pos.z + dz * t;
    const abx = r.b.x - r.a.x, abz = r.b.z - r.a.z;
    const s = ((hx - r.a.x) * abx + (hz - r.a.z) * abz) / (abx * abx + abz * abz);
    if (s >= -0.03 && s <= 1.03) tMin = t;
  }
  const end = { x: c.pos.x + dx * tMin, z: c.pos.z + dz * tMin };
  return { pts: [{ x: c.pos.x + dx * R, z: c.pos.z + dz * R }, end], end };
}

function updateGuides(now) {
  // while the balls are still running into the rack the lines would point at places where nothing lies yet
  if (!(state === 'aiming' || (state === 'placing' && placingCueOnly)) || scene.rackInActive || menu?.isOpen()) {
    guideDirty = true;
    if (guidesShown) { scene.guides.setPaths(null); scene.guides.setGhost(null); scene.guides.setAimLine(null); guidesShown = false; }
    return;
  }
  if (guideDirty) {
    guideDirty = false;
    const c = cueBall();
    if (!c || c.pocketed) { pathStale = false; scene.guides.setPaths(null); scene.guides.setGhost(null); scene.guides.setAimLine(null); return; }
    const al = !sight && aimLineOn && !aidsOff ? computeAimLine() : null;
    scene.guides.setAimLine(al ? al.pts : null, al ? al.end : null);
    pathStale = true;
    guidesShown = true;
  }
  if (!pathStale) return;                           // stays set until the last position has been predicted
  const level = sight ? 'full' : aidsOff ? 'off' : guide;
  if (level === 'off') { pathStale = false; scene.guides.setPaths(null); scene.guides.setGhost(null); return; }
  if (now - lastPredict < Math.min(50, 5 * predictCost)) return;
  pathStale = false; lastPredict = now;
  let res = null;
  const t0 = performance.now();
  try { res = predictPath(balls, shotCopy(), sight ? { maxTime: 14, ...sightWith?.() } : undefined); } catch (err) { console.error('predictPath failed', err); }
  const cost = performance.now() - t0;
  predictCost = predictCost ? predictCost + (cost - predictCost) * 0.25 : cost;
  scene.guides.setPaths(level === 'full' && res ? res.paths : null);
  // no ghost in the overlap view: it would sit on top of the object ball and hide exactly what that view shows
  scene.guides.setGhost(res && res.firstContact && rig.getMode() !== 'overlap' ? res.firstContact.cueAt : null);
}

/** Distance along the aim line from the cue ball to the centre of the first ball it would hit straight on (null = none). */
function firstBallOnLine(c) {
  const ux = Math.cos(shot.angle), uz = Math.sin(shot.angle);
  let best = null;
  for (const b of balls) {
    if (b.id === 0 || b.pocketed) continue;
    const vx = b.pos.x - c.pos.x, vz = b.pos.z - c.pos.z;
    const along = vx * ux + vz * uz, perp = Math.abs(vx * uz - vz * ux);
    if (along > 0 && perp < 2 * R && (best === null || along < best)) best = along;
  }
  return best;
}

// ------------------------------------------------------------------ shooting
/** late: s since the tip should have reached the ball. The roll makes that up by running a little faster, not by a jump. */
function fireStroke(late = 0) {
  // the cue tip reached the ball: apply the strike and start the simulation
  const c = cueBall();
  const s = demo ? { ...demo.shot } : { ...fired };
  for (const b of balls) b.vel.x = b.vel.z = b.w.x = b.w.y = b.w.z = b.y = b.vy = 0;   // the unnoticeable rest of the stroke before exists on one device only
  strike(c, s);
  audio.cueHit(s.power);
  roll = { shot: s, t: 0, acc: 0, late: Math.min(late, 1), from: new Map(), pocketed: [], off: [], offAt: -9, firstContact: null, cushions: 0, demo: !!demo, track: newTrack() };
  if (!demo) { frames = [{ t: 0, a: scene.snapshot() }]; evLog = []; }
  cueVis.hold = 0;
  autoTopStart();
}

function onPhysicsEvent(ev) {
  track(roll.track, ev);
  if (!roll.demo) evLog.push({ t: roll.t, ev });
  if (ev.type === 'ball') {
    audio.ballHit(ev.speed, ev.a, ev.b);
    if (!roll.firstContact && (ev.a === 0 || ev.b === 0)) roll.firstContact = { ballId: ev.a === 0 ? ev.b : ev.a };
  } else if (ev.type === 'cushion') {
    audio.cushion(ev.speed, ev.a);
    if (ev.a === 0 && !roll.firstContact) roll.cushions++;
  } else if (ev.type === 'land') {
    audio.land(ev.speed);
  } else if (ev.type === 'pocket') {
    audio.pocket();
    scene.pulsePocket(ev.pocket);
    roll.pocketed.push({ id: ev.a, pocket: ev.pocket });
  } else if (ev.type === 'off') {
    scene.flyOff(ev); audio.offTable();
    roll.off.push(ev.a); roll.offAt = roll.t;
  }
  if (!roll.demo) emit('physics', ev);
}

function pocketMouth(x, z) { return TABLE.pockets.some((p) => Math.hypot(x - p.x, z - p.z) < p.r * 0.9 + R * 0.3); }
function spotFree(x, z, skipId) {
  if (Math.abs(x) > TABLE.L / 2 - R || Math.abs(z) > TABLE.W / 2 - R) return false;
  return balls.every((b) => b.id === skipId || b.pocketed || Math.hypot(b.pos.x - x, b.pos.z - z) >= 2 * R + 0.001);
}

function respawnCue() {
  const c = cueBall();
  let p = null;
  outer:
  for (let k = 0; k < 40; k++) {
    for (const dz of k === 0 ? [0] : [0, 1, -1]) {
      const x = HEAD.x - k * 0.04, z = dz * Math.min(k * 0.03, 0.4);
      if (spotFree(x, z, 0)) { p = { x, z }; break outer; }
    }
  }
  if (!p) p = { ...HEAD };
  c.pocketed = false; c.pos.x = p.x; c.pos.z = p.z;
  c.vel.x = c.vel.z = 0; c.w.x = c.w.y = c.w.z = 0;
}

/** Three-cushion: a ball that left the table goes to its spot, or to another one when that is taken. */
function respot(id) {
  const b = balls.find((x) => x.id === id), q = TABLE.L / 4, spots = [{ x: -q, z: 0 }, { x: 0, z: 0 }, { x: q, z: 0 }];
  const p = [spots[id], ...spots].find((s) => spotFree(s.x, s.z, id));
  b.pocketed = false; b.pos.x = p.x; b.pos.z = p.z;
}

function finishRoll() {
  const r = roll;
  const c = cueBall();
  const cueFinal = { x: c.pos.x, z: c.pos.z };
  const scratch = r.pocketed.some((p) => p.id === 0) || r.off.includes(0);
  autoTopEnd();
  if (r.demo) {
    const res = { shot: r.shot, pocketed: r.pocketed, off: r.off, scratch, firstContact: r.firstContact, cushionsBeforeContact: r.cushions, cueFinal };
    replaceBalls(cloneBalls(demo.layout));
    scene.resetBallState(balls);
    demo = null; roll = null; state = 'aiming'; guideDirty = true; cueVis.alpha = 0; cueVis.hold = 0;
    emit('demoDone', res);
    return;
  }
  frames.push({ t: r.t + 0.05, a: scene.snapshot() });
  roll = null;
  state = 'aiming';
  if (fired?.jump) game.setShot({ jump: 0 });       // for one stroke only: the next one is a normal one again
  guideDirty = true;
  if (getTableKind() === 'carom') r.off.forEach(respot);
  else if (scratch) respawnCue();
  if (r.off.length) ui.toast(`${r.off.map((id) => (id ? `Bi ${id}` : 'Bi cái')).join(', ')} văng khỏi bàn: đánh quá mạnh vào băng`, 2600);
  else if (scratch) ui.toast('Bi cái rơi lỗ, đặt lại ở đầu bàn', 2200);
  emit('stopped', {
    shot: r.shot, pocketed: r.pocketed, off: r.off, scratch,
    firstContact: r.firstContact, cushionsBeforeContact: r.cushions, cueFinal,
  });
  if (getTableKind() === 'carom' && !match.isActive()) ui.toast(scored(r.track) ? `Ghi điểm! ${r.track.cushions} băng trước bi thứ hai` : r.track.contacts.length < 2 ? `${r.track.cushions} băng, chưa chạm đủ hai bi` : `Mới ${r.track.cushions} băng trước bi thứ hai`, 2200);
  if (freeAim) game.aimAfresh();
  if (ballInHand && state === 'aiming' && !demo) enterPlacing(true);
}

// ------------------------------------------------------------------ replay
const _tmpFrame = new Float32Array(16 * 8);
function lerpFrames(a, b, k) {
  for (let i = 0; i < 16; i++) {
    const o = i * 8;
    const same = !a[o] === !b[o] && a[o + 7] === b[o + 7];
    if (!same) { for (let j = 0; j < 8; j++) _tmpFrame[o + j] = b[o + j]; continue; }
    _tmpFrame[o] = a[o] && a[o] + (b[o] - a[o]) * k; _tmpFrame[o + 7] = a[o + 7];
    _tmpFrame[o + 1] = a[o + 1] + (b[o + 1] - a[o + 1]) * k;
    _tmpFrame[o + 2] = a[o + 2] + (b[o + 2] - a[o + 2]) * k;
    let dot = 0;
    for (let j = 3; j < 7; j++) dot += a[o + j] * b[o + j];
    const sgn = dot < 0 ? -1 : 1;
    let len = 0;
    for (let j = 3; j < 7; j++) { const v = a[o + j] + (sgn * b[o + j] - a[o + j]) * k; _tmpFrame[o + j] = v; len += v * v; }
    len = Math.sqrt(len) || 1;
    for (let j = 3; j < 7; j++) _tmpFrame[o + j] /= len;
  }
  return _tmpFrame;
}

function stopReplay() {
  if (state !== 'replay') return;
  replay = null; state = 'aiming'; guideDirty = true;
  scene.syncBalls(balls, 0, false);
  autoTopEnd();
}

function stepReplay(dt) {
  const rp = replay;
  rp.t += dt;
  const last = frames[frames.length - 1].t;
  while (rp.i + 1 < frames.length - 1 && frames[rp.i + 1].t <= rp.t) rp.i++;
  const a = frames[rp.i], b = frames[Math.min(rp.i + 1, frames.length - 1)];
  const k = b.t > a.t ? clamp((rp.t - a.t) / (b.t - a.t), 0, 1) : 1;
  scene.applyFrame(lerpFrames(a.a, b.a, k), dt);
  while (rp.ei < evLog.length && evLog[rp.ei].t <= rp.t) {
    const e = evLog[rp.ei++].ev;
    if (e.type === 'ball') audio.ballHit(e.speed, e.a, e.b); else if (e.type === 'cushion') audio.cushion(e.speed, e.a); else if (e.type === 'land') audio.land(e.speed); else if (e.type === 'pocket') audio.pocket(); else if (e.type === 'off') { scene.flyOff(e); audio.offTable(); }
  }
  if (rp.t > last + 0.4) stopReplay();
}

// ------------------------------------------------------------------ placing balls
let placeDrag = null;   // {ball}

function togglePlacing() { if (state === 'placing') exitPlacing(); else enterPlacing(false); }
const placingAllowed = () => ballInHand && !demo && !locks.aim;
function enterPlacing(cueOnly = false) {
  if (state !== 'aiming') return;
  state = 'placing';
  placingCueOnly = cueOnly;
  charging = false;
  if (cueOnly) {
    return;                                       // the line at the top says what to do; keep the current camera: works in every view
  }
  ui.setPlacing(true);
  if (!locks.camera && camAllowed('top') && rig.getMode() !== 'top') game.setCameraMode('top');
  ui.toast('Sắp bi: kéo bi bất kỳ để di chuyển — Esc để thoát', 2000);
}
function exitPlacing() {
  if (state !== 'placing') return;
  placeDrag = null; scene.setPlaceRing(null);
  placingCueOnly = false;
  state = 'aiming'; ui.setPlacing(false);
  preShot = cloneBalls(balls);
  guideDirty = true;
}

function tryPlace(ball, x, z) {
  const p = clearSpot(x, z, ball, kitchen && placingCueOnly ? HEAD.x : TABLE.L / 2 - R);
  if (!p || !spotFree(p.x, p.z, ball.id)) return false;
  ball.pos.x = p.x; ball.pos.z = p.z;
  return true;
}
/** The nearest place to (x,z) where a ball touches no other (`ball` itself does not count), or null in a pocket. */
function clearSpot(x, z, ball, xMax = TABLE.L / 2 - R) {
  x = clamp(x, -TABLE.L / 2 + R, xMax);
  z = clamp(z, -TABLE.W / 2 + R, TABLE.W / 2 - R);
  if (pocketMouth(x, z)) return null;
  for (let it = 0; it < 8; it++) {
    let moved = false;
    for (const o of balls) {
      if (o === ball || o.pocketed) continue;
      const dx = x - o.pos.x, dz = z - o.pos.z, d = Math.hypot(dx, dz), min = 2 * R + 0.0005;
      if (d < min) {
        const nx = d > 1e-9 ? dx / d : 1, nz = d > 1e-9 ? dz / d : 0;
        x = o.pos.x + nx * min; z = o.pos.z + nz * min; moved = true;
      }
    }
    x = clamp(x, -TABLE.L / 2 + R, xMax);
    z = clamp(z, -TABLE.W / 2 + R, TABLE.W / 2 - R);
    if (!moved) break;
  }
  return { x, z };
}

// ------------------------------------------------------------------ pointer input
const raycaster = new THREE.Raycaster();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -R);
const ndc = new THREE.Vector2(), hitV = new THREE.Vector3();
const clothPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const sphereV = new THREE.Vector3(), sph = new THREE.Sphere();
function ground(e) {
  const rc = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - rc.left) / rc.width) * 2 - 1, -((e.clientY - rc.top) / rc.height) * 2 + 1);
  raycaster.setFromCamera(ndc, scene.camera);
  return raycaster.ray.intersectPlane(groundPlane, hitV) ? { x: hitV.x, z: hitV.z } : null;
}
/** What a finger covers at this place of the table (m): far away or on a small screen that is much more than a ball. */
function fingerReach(e, g) {
  if (e.pointerType !== 'touch') return 0;
  const at = { ...g }, q = ground({ clientX: e.clientX + 26, clientY: e.clientY });
  return q ? Math.min(0.2, Math.hypot(q.x - at.x, q.z - at.z)) : 0;
}
function pickBall(g, reach = 0, cueOnly = placingCueOnly) {
  let best = null, bd = Math.max(reach, R * (cueOnly ? 2.4 : 1.7));
  for (const b of balls) {
    if (b.pocketed || (cueOnly && b.id !== 0)) continue;
    const d = Math.hypot(b.pos.x - g.x, b.pos.z - g.z);
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}

function handlePick(e) {
  const rc = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - rc.left) / rc.width) * 2 - 1, -((e.clientY - rc.top) / rc.height) * 2 + 1);
  raycaster.setFromCamera(ndc, scene.camera);
  const ray = raycaster.ray;
  let hitId = null, hitD = Infinity;
  for (const b of balls) {
    if (b.pocketed) continue;
    sphereV.set(b.pos.x, R, b.pos.z); sph.set(sphereV, R);
    if (ray.intersectSphere(sph, hitV)) { const d = hitV.distanceTo(ray.origin); if (d < hitD) { hitD = d; hitId = b.id; } }
  }
  const p = picker;
  if (p.kind === 'ball') {
    if (hitId === null) return;                 // a miss keeps the picker armed
    picker = null; 
    try { p.cb(hitId); } catch (err) { console.error('pickBall callback failed', err); }
    return;
  }
  const pl = hitId !== null ? groundPlane : clothPlane;   // clicking a ball: use the y=R plane under the click ray
  if (!ray.intersectPlane(pl, hitV)) return;
  const pt = { x: hitV.x, z: hitV.z };
  picker = null; 
  try { p.cb(pt); } catch (err) { console.error('pickPoint callback failed', err); }
}
function setPicker(kind, cb) {
  if (picker) cancelPicker();
  const p = { kind, cb };
  picker = p; 
  return () => { if (picker === p) { picker = null;  } };
}
function cancelPicker() {
  const p = picker; picker = null; 
  if (p) { try { p.cb(null); } catch (err) { console.error('pick callback failed', err); } }
}

// ---- a point that stays in the player's hand until the caller takes it (game.placePoint): the first touch sets it; then a drag that
// begins anywhere moves it along, slowly for a slow finger, so the finger need not cover it; a tap elsewhere puts it there.
let spotDrag = null;  // {id, x, y, t, g, moved, fresh, back}
function spotTo(p, x, z) {
  p.raw = { x: clamp(x, -TABLE.L / 2 + R, TABLE.L / 2 - R), z: clamp(z, -TABLE.W / 2 + R, TABLE.W / 2 - R) };
  const at = p.solid ? clearSpot(p.raw.x, p.raw.z, cueBall()) : p.raw;
  if (!at) return;
  p.at = at;
  try { p.cb({ ...at }); } catch (err) { console.error('placePoint callback failed', err); }
}
function spotDown(e) {
  const g = ground(e), p = picker;
  if (!g) return;
  canvas.setPointerCapture(e.pointerId);
  spotDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, g, moved: false, fresh: !p.at, back: p.at && { ...p.at } };
  if (!p.at) spotTo(p, g.x, g.z);
}
function spotMove(e) {
  const d = spotDrag, p = picker, g = ground(e);
  if (!g || p?.kind !== 'spot' || !p.raw) return;
  const px = Math.hypot(e.clientX - d.x, e.clientY - d.y);
  if (!d.moved && px < 6) return;
  const speed = px / Math.max(e.timeStamp - d.t, 4), gain = e.pointerType === 'touch' ? Math.min(1, 0.35 + speed * 1.3) : 1;
  spotTo(p, p.raw.x + (g.x - d.g.x) * gain, p.raw.z + (g.z - d.g.z) * gain);
  Object.assign(d, { x: e.clientX, y: e.clientY, t: e.timeStamp, g, moved: true });
}
function spotUp(e) {
  const d = spotDrag, p = picker, g = ground(e);
  spotDrag = null;
  if (d.moved || d.fresh || !g || e.type !== 'pointerup' || p?.kind !== 'spot') return;
  if (Math.hypot(g.x - p.at.x, g.z - p.at.z) > fingerReach(e, g)) spotTo(p, g.x, g.z);   // a tap on the point itself leaves it alone
}

let aimDrag = null;   // {id, x, t, mode:'aim'|'top', a0}
let lookDrag = null;  // {id, x, y}: nothing to aim while the balls roll, so the same drag walks round the table
const AIM_SENS = 0.0018;          // mouse: rad per px
// Finger swipe = the FAST aim mode: a phone screen is only ~800 CSS px wide, so the mouse gain made one full-width swipe
// turn the cue ~85° and big re-aims took several swipes. Touch gets a higher base gain plus acceleration: a slow drag
// still moves ~0.2°/px, a quick flick moves up to 3x that. Precise final adjustment is the ◀ ▶ buttons' job.
const TOUCH_SENS = 0.0035;
const TOUCH_ACCEL_MAX = 3;
const aimSwipeGain = (dx, dtMs) => {
  const v = Math.abs(dx) / Math.max(dtMs, 4);            // px per ms
  return TOUCH_SENS * Math.min(TOUCH_ACCEL_MAX, 1 + Math.max(0, v - 0.3) * 1.6);
};

const touchPtrs = new Set();   // ids of fingers currently down on the stage (a second finger = camera gesture, handled in camera.js)
view.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch') {
    touchPtrs.add(e.pointerId);
    if (touchPtrs.size >= 2) {
      // the first finger already started an aim drag and may have nudged the aim before the second finger
      // landed: put it back, a pinch/tilt must never change the shot
      if (aimDrag && aimDrag.a0 != null && !locks.aim && state === 'aiming') game.setShot({ angle: aimDrag.a0 });
      if (spotDrag?.back && picker?.kind === 'spot') spotTo(picker, spotDrag.back.x, spotDrag.back.z);
      aimDrag = null; placeDrag = null; spotDrag = null; lookDrag = null; scene.setPlaceRing(null); return;
    }   // cancel the one-finger aim so it cannot jump
  }
  if (e.button !== 0) return;
  audio.unlock();
  if (state === 'replay') { stopReplay(); e.stopPropagation(); return; }
  if (picker) { e.stopPropagation(); if (picker.kind === 'spot') spotDown(e); else handlePick(e); return; }
  if (state === 'aiming' && placingAllowed()) {     // aiming does not give the cue ball away: it can be taken again until the stroke
    const g = ground(e);
    if (g && pickBall(g, fingerReach(e, g), true)) enterPlacing(true);
  }
  if (state === 'rolling' && swipe) {
    const g = ground(e);
    if (g) { swipeFrom = { ...g, id: e.pointerId }; canvas.setPointerCapture(e.pointerId); }
    e.stopPropagation();
    return;
  }
  if (state === 'rolling' && rig.canLook) {
    lookDrag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  if (state === 'placing') {
    if (!placingCueOnly && locks.place) return;
    const g = ground(e);
    const b = g && pickBall(g, fingerReach(e, g));
    if (b) {
      placeDrag = { ball: b, id: e.pointerId, dx: b.pos.x - g.x, dz: b.pos.z - g.z,
        aimedAt: placingCueOnly && (freeAim || match.isActive()) ? firstOnLine(balls, b.pos, shot.angle)?.id ?? null : undefined };   // it keeps its place under the finger instead of jumping
      canvas.setPointerCapture(e.pointerId);
      e.stopPropagation();   // keep OrbitControls out of it
      return;
    }
    if (!placingCueOnly) return;
    exitPlacing();           // ball in hand: a click away from the cue ball means "start aiming" -> fall through to the aim handling below
  }
  if (state !== 'aiming' || locks.aim) return;
  const mode = rig.getMode();
  if (mode === 'free') return;
  canvas.setPointerCapture(e.pointerId);
  const a0 = shot.angle;
  if (mode === 'top' && !e.shiftKey) {
    const g = ground(e);
    if (g) game.aimAt(g.x, g.z);
    aimDrag = { id: e.pointerId, mode: 'top', a0 };
  } else aimDrag = { id: e.pointerId, mode: 'aim', x: e.clientX, t: e.timeStamp, touch: e.pointerType === 'touch', a0 };
  rig.easeAim(false);
}, true);

view.addEventListener('pointermove', (e) => {
  if (touchPtrs.size >= 2) return;
  if (spotDrag && spotDrag.id === e.pointerId) { spotMove(e); return; }
  if (lookDrag && lookDrag.id === e.pointerId) {
    rig.lookBy(e.clientX - lookDrag.x, e.clientY - lookDrag.y);
    lookDrag.x = e.clientX; lookDrag.y = e.clientY;
    return;
  }
  if (placeDrag && placeDrag.id === e.pointerId) {
    const g = ground(e);
    if (g && tryPlace(placeDrag.ball, g.x + placeDrag.dx, g.z + placeDrag.dz)) {
      guideDirty = true;
      if (kitchen && placingCueOnly) game.aimAt(TABLE.L / 4, 0);   // the cue stays on the head of the rack
    }
    scene.setPlaceRing(placeDrag.ball.pos);
    return;
  }
  if (aimDrag && aimDrag.id === e.pointerId && state === 'aiming' && !locks.aim) {
    if (aimDrag.mode === 'top') { const g = ground(e); if (g) game.aimAt(g.x, g.z); }
    else {
      const dx = e.clientX - aimDrag.x, dtMs = e.timeStamp - aimDrag.t;
      aimDrag.x = e.clientX; aimDrag.t = e.timeStamp;
      // the overlap view is a ~1.4° telephoto: at full gain a small swipe throws the object ball off-screen, so there the
      // gain is cut to ~1/10 (the ball then follows the finger roughly 1:1)
      const gain = (aimDrag.touch ? aimSwipeGain(dx, dtMs) : AIM_SENS * (e.shiftKey ? 0.1 : 1)) * (rig.getMode() === 'overlap' ? 0.1 : 1) * aimSens;
      game.setShot({ angle: shot.angle + dx * gain });
    }
    return;
  }
  if (state === 'placing' && (placingCueOnly || !locks.place)) {
    const g = ground(e);
    const b = g && pickBall(g);
    if (!placingCueOnly) scene.setPlaceRing(b ? b.pos : null);
    view.className = b ? 'cursor-move' : '';
  }
});
const pointerEnd = (e) => {
  touchPtrs.delete(e.pointerId);
  if (spotDrag && spotDrag.id === e.pointerId) spotUp(e);
  if (swipeFrom && swipeFrom.id === e.pointerId) {
    const a = swipeFrom, g = ground(e);
    swipeFrom = null;
    if (g && swipe && state === 'rolling' && e.type === 'pointerup') swipe({ x0: a.x, z0: a.z, x1: g.x, z1: g.z });
  }
  if (placeDrag && placeDrag.id === e.pointerId) {
    const b = placeDrag.ball, aimedAt = placeDrag.aimedAt;
    placeDrag = null; guideDirty = true;
    if (placingCueOnly && b.id === 0) { preShot = cloneBalls(balls); if (aimedAt !== undefined) game.aimAfresh(aimIds, aimedAt); emit('ballInHand', { x: b.pos.x, z: b.pos.z }); }
  }
  if (aimDrag && aimDrag.id === e.pointerId) aimDrag = null;
  if (lookDrag && lookDrag.id === e.pointerId) lookDrag = null;
};
view.addEventListener('pointerup', pointerEnd);
view.addEventListener('pointercancel', pointerEnd);

// ------------------------------------------------------------------ keyboard
function startCharge() {
  if (state !== 'aiming' || locks.power || locks.shoot || charging) return;
  charging = true; chargeT = 0;
}
function releaseCharge() {
  if (!charging) return;
  charging = false;
  if (state === 'aiming') game.shoot();
}

// Enter / arrow behaviour shared by the keyboard and the touch buttons
function doShootKey() {
  if (state === 'placing' && placingCueOnly) exitPlacing();   // starting to aim ends ball-in-hand
  if (state === 'aiming' && !locks.shoot) game.shoot();
}
function doNudge(dir, fine, step) {
  if (state === 'placing' && placingCueOnly) exitPlacing();
  if (state === 'aiming' && !locks.aim) game.setShot({ angle: shot.angle + dir * (step ?? (fine ? 0.0008 : 0.008)) });
}
function doChargeKey() {
  if (state === 'placing' && placingCueOnly) exitPlacing();
  startCharge();
}

// BẮN button: tap = Enter, hold > 250 ms = Space (charge), release fires
let shootHold = null;   // {timer, charging}
function shootBtnPress() {
  audio.unlock();
  if (state === 'replay') { stopReplay(); return; }
  if (shootHold) clearTimeout(shootHold.timer);
  const h = shootHold = { timer: 0, charging: false };
  h.timer = setTimeout(() => { h.timer = 0; h.charging = true; doChargeKey(); }, 250);
}
function shootBtnRelease() {
  const h = shootHold; shootHold = null;
  if (!h) return;
  if (h.timer) { clearTimeout(h.timer); doShootKey(); }       // tap
  else if (h.charging) releaseCharge();                       // end of hold
}
// ◀ ▶ = the SLOW, precise aim mode (the swipe is the fast one): a tap turns 0.05°, holding creeps at ~1°/s and only
// speeds up (to ~4°/s) after 1.5 s, so the user can stop on the exact angle.
const NUDGE_TAP = 0.05 * Math.PI / 180;
let nudge = null;
function nudgeStart(dir) {
  nudgeEnd();
  if (state === 'replay') { stopReplay(); return; }
  doNudge(dir, true, NUDGE_TAP);
  const n = nudge = { t0: performance.now(), rep: 0, delay: 0 };
  n.delay = setTimeout(() => {
    n.rep = setInterval(() => {
      const held = (performance.now() - n.t0) / 1000;
      const degPerSec = held < 1.5 ? 1 : Math.min(4, 1 + (held - 1.5) * 2);
      doNudge(dir, true, degPerSec * Math.PI / 180 * 0.03);   // 30 ms tick
    }, 30);
  }, 300);
}
function nudgeEnd() { if (nudge) { clearTimeout(nudge.delay); clearInterval(nudge.rep); nudge = null; } }

window.addEventListener('keydown', (e) => {
  if (viewEditor.isOpen()) { if (e.key === 'Escape') viewEditor.close(); return; }
  if (online.isOpen()) return;                    // it handles its own keys
  if (academy.isOpen()) { if (e.key === 'Escape') academy.back(); return; }
  if (menu.isOpen()) { if (e.key === 'Escape') menuBack(); return; }
  const t = e.target;
  if (t && (t.tagName === 'INPUT' && t.type !== 'range' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  rig.skipIntro();
  audio.unlock();
  const k = e.key;
  if (k === 'Shift') return;
  const act = keys.action(e);
  if (state === 'replay' && act !== 'mute') { stopReplay(); return; }
  if (k === 'Escape') {
    if (emotes.isOpen()) { emotes.close(); return; }
    if (picker && picker.kind !== 'spot') { cancelPicker(); return; }
    if (ui.isHelpOpen()) ui.setHelp(false); else if (ui.isMenuOpen()) ui.setMenu(false); else if (state === 'placing') exitPlacing();
    else if (tutorial.running() && game.isPanelOpen()) tutorial.exit();
    return;
  }
  if (!act || (ui.isHelpOpen() && act !== 'help')) return;
  e.preventDefault();
  const fine = e.shiftKey;
  if (state === 'placing' && placingCueOnly && ['left', 'right', 'charge', 'shoot'].includes(act)) exitPlacing();   // starting to aim ends ball-in-hand
  switch (act) {
    case 'charge': if (!e.repeat) startCharge(); break;
    case 'shoot': if (!e.repeat) doShootKey(); break;
    case 'left': case 'right': doNudge(act === 'right' ? 1 : -1, fine); break;
    case 'spinUp': case 'spinDown': case 'spinLeft': case 'spinRight': {
      if (!canPreset() || locks.spin) break;
      const dx = { spinRight: 0.1, spinLeft: -0.1 }[act] || 0, dy = { spinUp: 0.1, spinDown: -0.1 }[act] || 0;
      game.setShot({ spinX: Math.round((shot.spinX + dx) * 100) / 100, spinY: Math.round((shot.spinY + dy) * 100) / 100 });
      break;
    }
    case 'jump': if (!e.repeat) cycleJump(); break;
    case 'cam1': case 'cam2': case 'cam3': case 'cam4': case 'cam5':
      { const m = ['stand', 'stance', 'top', 'free', 'overlap'][Number(act[3]) - 1]; if (!locks.camera && camAllowed(m)) game.setCameraMode(m); }
      break;
    case 'guide': if (!locks.guide) game.setGuide(guide === 'full' ? 'ghost' : guide === 'ghost' ? 'off' : 'full'); break;
    case 'aimLine': if (!locks.guide) toggleAimLine(); break;
    case 'mute': toggleMute(); break;
    case 'autoTop': toggleAutoTop(); break;
    case 'place': if (!locks.place && !placingCueOnly) togglePlacing(); break;
    case 'resetView': if (!locks.camera) rig.reset(); break;
    case 'emotes': if (!e.repeat) emotes.toggle(); break;
    case 'help': ui.setHelp(!ui.isHelpOpen()); break;
    default: if (!e.repeat) match.skill(act);
  }
});
window.addEventListener('keyup', (e) => { if (keys.action(e) === 'charge') releaseCharge(); });
window.addEventListener('blur', () => { charging = false; aimDrag = null; placeDrag = null; nudgeEnd(); if (shootHold) { clearTimeout(shootHold.timer); shootHold = null; } });

// ------------------------------------------------------------------ the public API
function emitAim() { emit('aim', shotCopy()); }

const _spot = scene.camera.position.clone();
function projectPoint({ x, z }) {
  _spot.set(x, 0, z).project(scene.camera);
  return _spot.z < 1 ? { x: view.offsetLeft + (_spot.x + 1) / 2 * view.clientWidth, y: view.offsetTop + (1 - _spot.y) / 2 * view.clientHeight } : null;
}

const game = {
  get balls() { return balls; },
  get state() { return state; },

  setLayout(list, kind = 'pool') {
    useTable(kind);
    const out = [];
    const seen = new Set();
    for (const it of list || []) {
      if (seen.has(it.id) || it.id < 0 || it.id > 15) continue;
      seen.add(it.id);
      out.push(mkBall(it.id, it.x, it.z));
    }
    if (!seen.has(0)) out.unshift(mkBall(0, HEAD.x, HEAD.z));
    loadBalls(out);
    afterLoad();
  },
  setRack(type) { useTable(kindOf(type)); loadBalls(createRack(type)); afterLoad(); },

  /** Three-cushion: player p comes to the table. Ball 0 is always the shooter's, so balls 0 and 1 change places with their colours.
   *  coloursOnly: the layout is already the one seen by p. */
  setCueOwner(p, coloursOnly = false) {
    if (p === cueOwner) return;
    cueOwner = p;
    if (!coloursOnly) {
      const a = cueBall(), b = balls.find((x) => x.id === 1);
      a.id = 1; b.id = 0;
      for (const f of frames) { const s = f.a.slice(0, 8); f.a.copyWithin(0, 8, 16); f.a.set(s, 8); }   // the last stroke can still be replayed
      preShot = cloneBalls(balls);
    }
    scene.swapCueBall(p === 1);
    guideDirty = true;
  },

  getShot: shotCopy,
  setShot(p = {}) {
    if (typeof p.angle === 'number' && isFinite(p.angle)) shot.angle = Math.atan2(Math.sin(p.angle), Math.cos(p.angle));
    if (typeof p.power === 'number' && isFinite(p.power)) shot.power = clamp(p.power, 0.2, 9);
    if (typeof p.spinX === 'number') shot.spinX = clamp(p.spinX, -1, 1);
    if (typeof p.spinY === 'number') shot.spinY = clamp(p.spinY, -1, 1);
    if (typeof p.jump === 'number' && isFinite(p.jump)) shot.jump = clamp(p.jump, 0, 1);
    const n = Math.hypot(shot.spinX, shot.spinY);
    if (n > 1) { shot.spinX /= n; shot.spinY /= n; }
    syncShotUI();
    guideDirty = true;
    emitAim();
  },
  aimAt(x, z) {
    const c = cueBall();
    if (!c) return;
    const dx = x - c.pos.x, dz = z - c.pos.z;
    if (Math.hypot(dx, dz) < 1e-6) return;
    game.setShot({ angle: Math.atan2(dz, dx) });
  },
  /** Turns the cue to a ball that may be hit first (ids, null = any), the one with id `keep` if it can be seen. For the start of a stroke. */
  aimAfresh(ids = null, keep = null) {
    const angle = freshAim(balls, ids, keep);
    if (angle === null || locks.aim || demo) return;
    aimIds = ids;
    rig.easeAim();
    game.setShot({ angle });
  },

  setCameraMode(mode) { rig.setMode(mode); },
  getCameraMode() { return rig.getMode(); },
  setGuide(level) {
    if (!['full', 'ghost', 'off'].includes(level)) return;
    guide = level; ui.setGuide(level); guideDirty = true;
    emit('guide', { level: guide, aimLine: aimLineOn });
  },
  getGuide() { return guide; },
  setAimLine(on) { aimLineOn = !!on; ui.setAimLine(aimLineOn); guideDirty = true; emit('guide', { level: guide, aimLine: aimLineOn }); },
  getAimLine() { return aimLineOn; },
  /** false: no predicted paths, ghost ball or aim line, whatever the guide settings say (they come back with true). */
  setAids(on) { aidsOff = !on; guideDirty = true; },
  getAids() { return !aidsOff; },
  // ---- fun mode (skills.js)
  /** The paths of all balls for this stroke, whatever setAids and the guide settings say. preview() -> opts of predictPath for armed skills. */
  setSight(on, preview = null) { if (sight || on) guideDirty = true; sight = !!on; sightWith = preview; },
  /** Fun mode: the cue ball cannot fall into this pocket (null = none). */
  setGuard(i) { setGuardedPocket(i ?? -1); scene.showGuard(i); guideDirty = true; },
  setShake(on) { shaken = !!on; },
  /** A hand over pocket i (null = none): balls bounce off it. */
  setBlocked(i) { setBlockedPocket(i); scene.showHand(i); guideDirty = true; },
  /** fn(balls, dt) runs before every physics step of a stroke. */
  setForce(fn) { force = fn; },
  /** While balls roll, a tap or swipe on the table calls fn({x0,z0,x1,z1}). */
  setSwipe(fn) { swipe = fn; if (!fn) swipeFrom = null; },
  fx: { gust: scene.gust, shock: scene.shock, pulse: scene.pulsePocket },
  keyLabel: (id) => keys.label(id),
  allowCameras(list) {
    allowedCams = Array.isArray(list) ? [...list] : null;
    ui.setAllowedCameras(allowedCams);
    if (allowedCams && allowedCams.length && !allowedCams.includes(rig.getMode())) rig.setMode(allowedCams[0]);
  },
  pickPoint(cb) { return setPicker('point', cb); },
  /** Cancels an active pickPoint/pickBall (its callback gets null), like Esc. true if one was active. */
  cancelPick() { const was = !!picker; cancelPicker(); return was; },
  pickBall(cb) { return setPicker('ball', cb); },
  /** A point the player can go on moving: cb({x,z}) on every change, until the returned function is called. solid: it is a ball, no other lies in it. */
  placePoint(cb, { solid = true } = {}) { const stop = setPicker('spot', cb); picker.solid = solid; return stop; },
  /** The markers of one spot, all of them moved to (x,z): cheaper than new ones for every movement of the finger. */
  slideMarkers(x, z) { scene.slideMarkers(x, z); },
  demoShot(s = {}) {
    if (state === 'placing') exitPlacing();
    if (state !== 'aiming') return false;
    const c = cueBall();
    if (!c || c.pocketed) return false;
    const ds = {
      angle: typeof s.angle === 'number' ? s.angle : shot.angle,
      power: clamp(typeof s.power === 'number' ? s.power : shot.power, 0.2, 9),
      spinX: clamp(s.spinX || 0, -1, 1), spinY: clamp(s.spinY || 0, -1, 1), jump: clamp(s.jump || 0, 0, 1),
    };
    demo = { shot: ds, layout: cloneBalls(balls) };
    charging = false;
    state = 'rolling';
    cueVis.alpha = 1;
    strikePending = { at: performance.now(), dur: 0.2 - 0.12 * vToF(ds.power), g0: Math.max(cueVis.gap, 0.03) };
    rig.setFocus(ds.angle, c.pos.x, c.pos.z);
    return true;
  },
  lockInput(flags) {
    locks = { ...(flags || {}) };
    rig.locked = !!locks.camera;
    ui.setLocks(locks);
    if (locks.power) charging = false;
    if (locks.place && state === 'placing' && !placingCueOnly) exitPlacing();   // ball in hand is granted by the rules, not by the user
  },
  highlightPocket(i) { scene.highlightPocket(i); },
  /** Middle of the hole as it is drawn: a little behind TABLE.pockets, where a ball counts as caught. */
  pocketMouth: (i) => scene.pocketMouth(i),
  /** Where the point {x,z} of the cloth is on screen, in px of the stage; null behind the camera. */
  projectPoint,
  /** true: fly to 'top' (all six pockets in sight). false: back to the view the player aimed with, also when it was the automatic
   *  top view of the last stroke that took them away from it. A view they pick in between stays. */
  holdTopView(on) {
    if (on) {
      if (topHeld || locks.camera || !camAllowed('top')) return;
      topHeld = true;
      autoCam = null;                               // its pending move must not run under the hold
      autoCamSet('top');
      return;
    }
    if (!topHeld) return;
    topHeld = false;
    if (state === 'rolling' && autoTopOn) return;   // a stroke is on its way: it wants 'top' anyway
    if (topFrom && rig.getMode() === 'top' && !locks.camera && camAllowed(topFrom)) autoCamSet(topFrom);
  },
  /** Target-ball effect (glow ring on the cloth + rim light, no text). id | null clears. */
  highlightBall(id) { hlBallId = typeof id === 'number' && id >= 0 && id <= 15 ? id : null; if (hlBallId === null) scene.setBallHighlight(null, null); },
  /** Add object ball id (1..15) at (x,z). false if invalid id / already on the table / spot occupied / inside a pocket / mid-shot. */
  addBall(id, x, z) {
    if (!Number.isInteger(id) || id < 1 || id > 15 || !isFinite(x) || !isFinite(z)) return false;
    if (state === 'rolling' || state === 'replay') return false;
    if (balls.some((b) => b.id === id && !b.pocketed)) return false;
    if (!spotFree(x, z, -1) || pocketMouth(x, z)) return false;
    const i = balls.findIndex((b) => b.id === id);
    if (i >= 0) balls.splice(i, 1);             // a pocketed leftover with the same id
    balls.push(mkBall(id, x, z));
    scene.ballMeshes[id].quaternion.random();
    preShot = cloneBalls(balls); guideDirty = true;
    return true;
  },
  removeBall(id) {
    if (id === 0 || state === 'rolling' || state === 'replay') return false;
    const i = balls.findIndex((b) => b.id === id);
    if (i < 0) return false;
    balls.splice(i, 1);
    if (hlBallId === id) { hlBallId = null; scene.setBallHighlight(null, null); }
    preShot = cloneBalls(balls); guideDirty = true;
    return true;
  },
  /** Put the cue ball at (x,z) while nothing moves. false if the spot is taken / in a pocket / off the cloth. */
  placeCue(x, z) {
    if (state === 'rolling' || state === 'replay') return false;
    const c = cueBall();
    if (!c || !spotFree(x, z, 0) || pocketMouth(x, z)) return false;
    c.pocketed = false; c.pos.x = x; c.pos.z = z;
    preShot = cloneBalls(balls); guideDirty = true;
    return true;
  },
  /** Every ball exactly as it lies ({id,x,z,pocketed}), and the way to take over such a table (network match) without touching shot or replay. */
  getTable() { return balls.map((b) => ({ id: b.id, x: b.pos.x, z: b.pos.z, pocketed: !!b.pocketed })); },
  syncTable(list) {
    if (state === 'rolling') return false;
    if (state === 'replay') stopReplay();
    replaceBalls(list.map((b) => ({ ...mkBall(b.id, b.x, b.z), pocketed: !!b.pocketed })));
    scene.resetBallState(balls);
    preShot = cloneBalls(balls); guideDirty = true;
    return true;
  },
  getLayout() { return balls.filter((b) => !b.pocketed).map((b) => ({ id: b.id, x: b.pos.x, z: b.pos.z })); },
  /** on: now and after every shot the cue ball can be dragged anywhere free before aiming; 'ballInHand' {x,z} is emitted when it is dropped.
   *  behindLine: only behind the head string, as for a break. */
  setBallInHand(on, { behindLine = false } = {}) {
    ballInHand = !!on;
    kitchen = ballInHand && behindLine;
    if (ballInHand) { if (state === 'aiming') enterPlacing(true); }
    else if (state === 'placing' && placingCueOnly) exitPlacing();
  },
  isTouch() { return isTouchDevice; },
  setPanelOpen(on) { if (ui.setPanelOpen(!!on)) emit('panel', ui.isPanelOpen()); },
  isPanelOpen() { return ui.isPanelOpen(); },
  /** Closes the topmost transient overlay (help, then the ☰ menu, then an active picker). true if something was closed. */
  closeOverlays() {
    if (emotes.isOpen()) { emotes.close(); return true; }
    if (viewEditor.isOpen()) { viewEditor.close(); return true; }
    if (online.isOpen()) { online.back(); return true; }
    if (academy.isOpen()) return academy.back();
    if (menu.isOpen()) return menuBack();
    if (ui.isHelpOpen()) { ui.setHelp(false); return true; }
    if (ui.isMenuOpen()) { ui.setMenu(false); return true; }
    if (picker && picker.kind !== 'spot') { cancelPicker(); return true; }
    if (tutorial.running() && ui.isPanelOpen()) { tutorial.exit(); return true; }
    return false;
  },
  showMarkers(list) { scene.showMarkers(list || [], balls); },

  /** A picture of a cue, ball set or table as a data URL (scripts/make-previews.cjs). */
  picture: (kind, id, w, h) => (kind === 'cue' ? scene.renderCuePreview(id, w, h) : scene.renderLookPreview(kind, id, w, h)),

  /** exact: the stroke of another device, taken over digit by digit; lead: how long ago (s) it began there. */
  shoot({ exact = null, lead = 0 } = {}) {
    if (state === 'placing') exitPlacing();
    if (state !== 'aiming') return;
    const c = cueBall();
    if (!c || c.pocketed) return;
    charging = false;
    preShot = cloneBalls(balls);
    lastPowerF = vToF(shot.power);
    ui.setLastPower(lastPowerF);
    fired = exact ? { ...exact } : shotCopy();
    firedFrom = { balls: preShot, angle: fired.angle };
    if (shaken) fired.angle += wobble(performance.now() / 1000);
    state = 'rolling';
    const f = vToF(fired.power);
    strikePending = { at: performance.now() - lead * 1000, dur: 0.2 - 0.12 * f, g0: Math.max(cueVis.gap, 0.03) };
    emit('shoot', { ...fired });
  },
  undoShot() {
    cancelActivity();
    replaceBalls(cloneBalls(preShot));
    scene.resetBallState(balls);                  // balls potted in earlier shots stay hidden instead of dropping again
    cueVis.alpha = 0;
    if (firedFrom?.balls === preShot) shot.angle = firedFrom.angle;
    guideDirty = true;
    syncShotUI();
    if (ballInHand) enterPlacing(true);
    emit('reset', { reason: 'undo' });
    return true;
  },
  replay() {
    if (state === 'rolling' || state === 'replay') return;
    if (frames.length < 2) { ui.toast('Chưa có cú đánh nào để xem lại', 1800); return; }
    if (state === 'placing') exitPlacing();
    state = 'replay';
    replay = { t: 0, i: 0, ei: 0 };
    autoTopStart(0);
    scene.resetBallState();
    cueVis.alpha = 0;
  },

  on(evt, cb) { (listeners[evt] ||= []).push(cb); },
  off(evt, cb) { const l = listeners[evt]; if (l) { const i = l.indexOf(cb); if (i >= 0) l.splice(i, 1); } },
  toast(text, ms) { ui.toast(text, ms); },
};
window.game = game;

function afterLoad() {
  defaultShot();
  syncShotUI();
  emitAim();
  if (ballInHand) enterPlacing(true);             // the option outlives the table it was switched on for
}

/** What the raised cue does with this force: which ball the cue ball passes over and where it comes down. */
const clearUp = () => Math.sqrt(4 * PHYS.G * R);        // upward speed (m/s) that lifts a ball by its own diameter
function jumpInfo() {
  const clear = clearUp(), a = shot.jump * PHYS.JUMP_ANGLE * Math.PI / 180, up = shot.power * Math.sin(a) * PHYS.E_JUMP, v = shot.power * Math.cos(a), cm = (t) => Math.round(v * t * 100);
  if (!shot.jump) return 'Gậy nằm ngang: đánh thường.';
  if (up <= clear * 1.005) {
    const need = clear * 1.02 / (Math.sin(a) * PHYS.E_JUMP);
    return need > 6 ? 'Gậy quá thấp để qua một bi. Nâng thêm góc.' : `Chưa đủ cao để qua một bi. Cần lực từ ${Math.ceil(vToF(need) * 100)}%.`;
  }
  const w = Math.sqrt(up * up - clear * clear);
  return `Qua được bi chắn cách ${cm((up - w) / PHYS.G)} đến ${cm((up + w) / PHYS.G)} cm, chạm bàn sau ${cm(2 * up / PHYS.G)} cm.`;
}
/** A softer stroke would only hop: the force goes up to what clears a ball. */
function raiseCue(jump) {
  if (locks.spin || !canPreset()) return;
  const least = jump ? Math.min(4, 1.25 * clearUp() / (Math.sin(jump * PHYS.JUMP_ANGLE * Math.PI / 180) * PHYS.E_JUMP)) : 0;
  game.setShot({ jump, power: locks.power ? shot.power : Math.max(shot.power, least) });
}
/** The key: level, then steeper and steeper. */
const JUMPS = [0, 15, 25, 35, 45, 55].map((d) => d / PHYS.JUMP_ANGLE);
function cycleJump() {
  if (locks.spin || !canPreset()) return;
  raiseCue(JUMPS.find((j) => j > shot.jump + 0.01) ?? 0);
  ui.toast(`${shot.jump ? `Sút tê ${Math.round(shot.jump * PHYS.JUMP_ANGLE)}°. ` : ''}${jumpInfo()}`, 3000);
}
function syncShotUI() {
  ui.setJump(shot.jump, jumpInfo);
  ui.setSpin(shot.spinX, shot.spinY);
  ui.setPower(vToF(shot.power), shot.power);
}

rig.onChange((m) => {
  if (!autoCamOwn) {
    autoCam = null;                             // user / tutorial picked a view: do not fly back
    // 'top' picked to watch the balls roll is left again like the automatic one; picked at any other time it is there to aim from
    if (m !== 'attract') { if (state !== 'rolling') backIn = -1; topFrom = m === 'top' && state === 'rolling' && lastView !== 'top' ? lastView : null; topHeld = false; }   // the menu backdrop is no pick: the view comes back after it
  }
  if (m !== 'attract') lastView = m;
  guideDirty = true;                            // the ghost ball is hidden in the overlap view
  scene.setLampVisible(m !== 'top');
  if (m === 'attract') return;                  // menu backdrop: not a view the user or the tutorial picked
  ui.setCameraMode(m); emit('camera', m); });

// ------------------------------------------------------------------ frame loop
function updateCue(dt) {
  const c = cueBall();
  const present = c && !c.pocketed;
  if (state === 'aiming' || state === 'placing') {
    const f = charging ? clamp(charge01(), 0, 1) : vToF(shot.power);
    const target = 0.02 + 0.2 * f;
    cueVis.gap += (target - cueVis.gap) * (1 - Math.exp(-(charging ? 40 : 18) * dt));
    const want = state === 'aiming' ? 1 : 0;
    cueVis.alpha += (want - cueVis.alpha) * (1 - Math.exp(-8 * dt));
  } else if (state === 'rolling') {
    if (strikePending) {
      const sp = strikePending;
      const t = (performance.now() - sp.at) / 1000, k = clamp(t / sp.dur, 0, 1);
      cueVis.gap = sp.g0 * (1 - k * k);
      if (k >= 1) { strikePending = null; fireStroke(t - sp.dur); }
    } else {
      cueVis.hold += dt;
      if (cueVis.hold > 0.25) cueVis.alpha = Math.max(0, cueVis.alpha - dt * 3);
    }
  } else cueVis.alpha = Math.max(0, cueVis.alpha - dt * 6);
  const vis = demo ? demo.shot : state === 'rolling' && fired ? fired : shot;
  scene.setCue({
    visible: !!present && cueVis.alpha > 0.01,
    x: c ? c.pos.x : 0, z: c ? c.pos.z : 0, angle: vis.angle + (shaken && state === 'aiming' ? wobble(performance.now() / 1000) : 0),
    spinX: vis.spinX, spinY: vis.spinY, tilt: (vis.jump || 0) * PHYS.JUMP_ANGLE * Math.PI / 180, gap: cueVis.gap, alpha: cueVis.alpha,
  });
}
const charge01 = () => { const ph = (chargeT / CHARGE_TIME) % 2; return ph < 1 ? ph : 2 - ph; };

function resize() {
  const w = Math.max(view.clientWidth, 1), h = Math.max(view.clientHeight, 1);   // wider than the stage when there is a cutout
  scene.resize(w, h);
  rig.setViewport(w, h, ui.getInsets());
  rig.update(0);
  scene.render();                                 // resizing clears the canvas: redraw now or the table flashes black
}
new ResizeObserver(resize).observe(view);
resize();

// Every frame the screen can show while something moves, on phones too, a trickle while nothing does (the picture
// would be the same), next to nothing while a page covers the table. That keeps a phone cool, and a hot phone slows itself down.
const pacer = new Pacer(), FULL = 1000;
let lastStir = 0, steady = false;
const stir = () => { lastStir = performance.now(); };
for (const t of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'keydown', 'resize']) window.addEventListener(t, stir, { capture: true, passive: true });
const looked = new Float32Array(15);
function sceneStirred() {
  const p = scene.camera.position, q = scene.camera.quaternion;
  let changed = false;
  [p.x, p.y, p.z, q.x, q.y, q.z, q.w, scene.camera.fov, shot.angle, shot.spinX, shot.spinY, shot.power, shot.jump, cueVis.gap, cueVis.alpha].forEach((v, i) => { if (Math.abs(looked[i] - v) > 1e-5) { looked[i] = v; changed = true; } });
  return changed;
}
function wantedFps(now) {
  const moving = state === 'rolling' || state === 'replay';
  if (!moving && (academy?.isOpen() || online?.isOpen() || ui.isPaused() || ui.isHelpOpen())) return 6;
  if (menu?.isOpen()) return menu.covers() ? 6 : 30;
  return moving || charging || scene.busy || now - lastStir < 1200 ? FULL : 20;
}
/** A change costs a slow frame or two: it waits until no ball is rolling. */
let adapt = false;
function measure(ms, fps) {
  // while a change waits for the balls to stop, the frames still show the old picture: judged by them it would look useless
  if (!adapt && governor.frame(ms, Math.max(pacer.due(Math.min(fps, 60)), 1000 / 61), fps === FULL)) adapt = true;
  if (!adapt || state === 'rolling' || state === 'replay') return;
  adapt = false;
  applyRenderRatio();
  applyEffects();
  governor.applied();
  store('bt.auto', JSON.stringify({ q: quality, r: governor.ratio, c: maxPr(), l: governor.level, t: Date.now() }));
}
const fpsEl = document.createElement('output');
fpsEl.id = 'fps'; fpsEl.hidden = !showFps; stage.append(fpsEl);
let drawn = 0, fpsFrom = 0, resting = false;   // resting: the game itself draws less often because nothing moves
function countFps(now, fps) {
  drawn++; if (fps < 30) resting = true;
  if (now - fpsFrom < 500) return;
  const n = drawn * 1000 / (now - fpsFrom), c = scene.renderer.domElement;
  fpsEl.textContent = `${Math.round(n)} hình/giây${resting ? ' (cảnh yên, tự nghỉ)' : ''} · ${c.width}×${c.height}${governor?.level ? ' · đã giảm hiệu ứng' : ''}`;
  drawn = 0; fpsFrom = now; resting = false;
}

/** The balls for dt more seconds: whole ticks of the simulation, drawn between the last two of them. */
function rollOn(dt) {
  const more = Math.min(roll.late, dt * 0.35);
  roll.late -= more; dt += more; roll.acc += dt;
  let done = false;
  while (roll.acc >= TICK && !done) {
    roll.acc -= TICK;
    for (const b of balls) { const p = roll.from.get(b.id) || {}; p.x = b.pos.x; p.z = b.pos.z; p.y = b.y || 0; roll.from.set(b.id, p); }
    force?.(balls, TICK);
    const events = step(balls, TICK);
    roll.t += TICK;
    for (const ev of events) onPhysicsEvent(ev);
    if (roll.t > MAX_ROLL_TIME) for (const b of balls) b.vel.x = b.vel.z = b.w.x = b.w.y = b.w.z = 0;
    done = allStopped(balls) && roll.t > roll.offAt + 1.7;   // a ball in the air is watched until it is down
  }
  const k = done ? 1 : roll.acc / TICK;
  scene.syncBalls(balls.map((b) => {
    const p = roll.from.get(b.id);
    return !p || b.pocketed ? b : { ...b, pos: { x: p.x + (b.pos.x - p.x) * k, z: p.z + (b.pos.z - p.z) * k }, y: p.y + ((b.y || 0) - p.y) * k };
  }), dt, true);
  const t = roll.t - (1 - k) * TICK;
  if (!roll.demo && t > frames[frames.length - 1].t) frames.push({ t, a: scene.snapshot() });
  if (done) finishRoll();
}

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const fps = wantedFps(now);
  if (!pacer.tick(now, fps)) return;
  if (fps >= 30 && steady && governor && now > 4000) measure(now - last, fps);   // the first seconds are spent loading
  steady = fps >= 30;
  if (showFps) countFps(now, fps);
  const spent = (now - last) / 1000, dt = Math.min(spent, 0.05);
  last = now;

  if (charging) {
    chargeT += dt;
    const f = charge01();
    shot.power = fToV(f);
    ui.setPower(f, shot.power);
    guideDirty = true;
    if (now - lastAimEmit > 100) { lastAimEmit = now; emitAim(); }
  }

  if (state === 'rolling' && roll) {
    rollOn(Math.min(spent, 0.25));
  } else if (state === 'replay' && replay) {
    stepReplay(dt);
  } else {
    scene.syncBalls(balls, dt, state === 'rolling');
  }

  if (state === 'aiming' || state === 'placing') {
    const c = cueBall();
    if (c && !placeDrag) rig.setFocus(shot.angle, c.pos.x, c.pos.z, !rigPrimed);   // hold the camera while the cue ball is being dragged (no feedback loop)
    if (c && rig.getMode() === 'overlap') rig.setOverlapDist(firstBallOnLine(c));
    rigPrimed = true;
  }
  if (hlBallId !== null) {
    const hb = balls.find((b) => b.id === hlBallId && !b.pocketed);
    scene.setBallHighlight(hb ? hlBallId : null, hb && (state === 'aiming' || state === 'placing') ? hb.pos : null);
  }
  if (state === 'placing' && placingCueOnly) { const c = cueBall(); if (c && !c.pocketed) scene.setPlaceRing(c.pos); }
  updateCue(dt);
  autoTopTick(dt);
  autoBackTick(dt);
  if (!lookDrag && state !== 'rolling') rig.endLook();
  rig.update(dt);
  if (sceneStirred()) stir();
  updateGuides(now);
  scene.setFade(rig.fade);
  scene.update(dt);
  scene.render();

  ui.setAim(((shot.angle * 180 / Math.PI) % 360 + 360) % 360);
  ui.setState(state, { canReplay: frames.length > 1, inHand: placingCueOnly });
  let hud = '';
  if (state === 'replay') hud = isTouchDevice ? 'Đang xem lại — chạm để dừng' : 'Đang xem lại — nhấn phím/chuột để dừng';
  else if (state === 'placing') hud = placingCueOnly
    ? `${kitchen ? 'Phá bi: đặt bi cái ở bất kỳ đâu sau vạch' : 'Bóng trong tay: kéo bi cái đến chỗ bạn muốn'}, hoặc ngắm và bắn luôn`
    : (isTouchDevice ? 'Sắp bi — kéo bi để di chuyển · bấm lại nút Sắp bi để thoát' : 'Sắp bi — kéo bi để di chuyển · Esc để thoát');
  ui.setHud(hud);
  if ((!!picker && picker.kind !== 'spot') !== pickerShown) { pickerShown = !pickerShown; ui.setPickerActive(pickerShown); }
  view.className = picker ? 'cursor-pick' : state === 'placing' ? view.className : (rig.getMode() === 'free' || (state === 'rolling' && rig.canLook) ? 'cursor-grab' : state === 'aiming' ? 'cursor-aim' : '');
}
let rigPrimed = false, pickerShown = false;


// device class re-evaluation (window resize / rotation) + no long-press menu / selection on the stage
function syncDeviceClass() {
  const c = isCompactViewport();
  document.documentElement.classList.toggle('compact', c);
  ui.setCompact(c);
  applyRenderRatio();
  resize();                                       // the HUD changes size with the layout: refit the top view
}
window.addEventListener('resize', syncDeviceClass);
stage.addEventListener('contextmenu', (e) => { if (isTouchDevice) e.preventDefault(); });
syncDeviceClass();

// initial UI sync
ui.setCameraMode(rig.getMode());
ui.setAutoTop(autoTopOn);
ui.setAutoBack(autoBack);
ui.setQuality(quality);
ui.setGuide(guide);
ui.setAimLine(aimLineOn);
ui.setMuted(audio.isMuted());
ui.setLastPower(null);
syncShotUI();
loadBalls(createRack('8ball').map((b) => b));   // fresh state through the same path as setRack
{
  const c = cueBall();
  rig.setFocus(shot.angle, c.pos.x, c.pos.z, true);
  rig.setMode('stand', true);
}
requestAnimationFrame((t) => { last = t; frame(t); });
initWasmPhysics();                                // faster aim prediction; JS is used until (or unless) it is ready

const guideCat = createGuideCat(stage, { project: projectPoint });
const tutorial = initTutorial(game, document.getElementById('side-panel'), { keys, cat: guideCat });

// ------------------------------------------------------------------ main menu, match, cue choice
const appEl = document.getElementById('app');
const emotes = createEmotes(stage, { onSend: (id) => { if (!match.emote(id)) emotes.play(id, 'left'); }, toast: (t, ms) => ui.toast(t, ms) });
const match = createMatch(game, stage, { onEmote: (id, side) => emotes.play(id, side), onExit: () => openMenu(), onLayout: () => resize(), onStart: () => entrance(), onOver: () => rig.playOutro() });
/** The opening of a game: the camera sweeps in, the balls run into the rack, then the controls appear. Any input cuts it short. */
let hudTimer = 0;
function entrance() {
  if (rig.getMode() !== 'attract') rig.setMode('stand');
  rig.playIntro(1700);
  scene.playRackIn(1500);
  ui.setHudVisible?.(false, { animate: false });
  clearTimeout(hudTimer);
  hudTimer = setTimeout(() => ui.setHudVisible?.(true, { animate: true }), 1150);
}
stage.addEventListener('pointerdown', () => { if (hudTimer) { clearTimeout(hudTimer); hudTimer = 0; ui.setHudVisible?.(true, { animate: true }); } }, true);
let activity = null;                              // label of what the menu can go back to; null right after launch
let menuCam = 'stand';
let cueTimer = 0;                                 // making a cue takes a tenth of a second: the page shows the choice first
let cueId = (() => { try { const c = localStorage.getItem('bt.cue'); if (CUES.some((x) => x.id === c)) return c; } catch { /* ignore */ } return CUES[0].id; })();
scene.setCueStyle(cueId);
// the force slot shows the cue in hand: its picture stood on end, tip up
function drawPowerCue() {
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = 72; c.height = 1840;
    const g = c.getContext('2d');
    g.translate(0, c.height); g.rotate(-Math.PI / 2); g.drawImage(img, 0, 0, c.height, c.width);
    ui.setCueImage(c.toDataURL('image/png'));
  };
  img.src = scene.renderCuePreview(cueId, 1840, 72);
}
// Opening the loudspeaker can take half a second. It is done behind the start cover, while the pictures of the room are read:
// whoever went straight to the table used to get that stop in the middle of the first stroke.
scene.compiled.then(drawPowerCue).then(() => setTimeout(() => audio.warm(), 0));
const looks = {
  tables: TABLE_STYLES, balls: BALL_SETS, scenes: SCENES,
  current: { table: TABLE_STYLES[0].id, balls: BALL_SETS[0].id, scene: sceneOf(stored('bt.scene')).id },
  get: (kind) => looks.current[kind],
  set(kind, id, gently = true) {
    if (kind === 'scene') { pickScene(sceneOf(id).id); return; }
    const it = kind === 'table' ? tableStyle(id) : ballSet(id);
    looks.current[kind] = it.id;
    if (kind === 'table') scene.setTableStyle(it.id); else scene.setBallSet(it.id, gently);
    guideDirty = true;
    try { localStorage.setItem(`bt.${kind}`, it.id); } catch { /* ignore */ }
  },
  preview: (kind, id, w, h) => scene.renderLookPreview(kind, id, w, h),
};
for (const kind of ['table', 'balls']) { let id = null; try { id = localStorage.getItem(`bt.${kind}`); } catch { /* ignore */ } if (id) looks.set(kind, id, false); }

/** Cues, balls and tables in the middle of a game: the page leads straight back to the table. */
function openLooks() { openMenu('cues', closeMenu); }
function openMenu(page = 'home', onBack = null) {
  if (menu.isOpen()) return;
  ui.setHudVisible?.(true, { animate: false });
  charging = false; aimDrag = null; nudgeEnd();
  ui.setMenu(false); ui.setHelp(false);
  menuCam = rig.getMode() === 'attract' ? menuCam : rig.getMode();
  appEl.classList.add('menu-open');
  scene.setMood('menu');
  match.pause(true);
  rig.setMode('attract');
  resize();
  menu.open(page, onBack);
}
function closeMenu() {
  if (!menu.isOpen()) return;
  menu.close({ animate: true });
  appEl.classList.remove('menu-open');
  scene.setMood('play');
  if (rig.getMode() === 'attract') autoCamSet(menuCam);   // putting the view back is not picking one
  match.pause(false);
  resize();
}
/** Esc / Android back inside the menu: one page up, or back to the table. false = nowhere to go (Android minimizes). */
function menuBack() {
  if (menu.back()) return true;
  if (!activity) return false;
  closeMenu();
  return true;
}
// ------------------------------------------------------------------ Học viện (docs/CONTRACT.md round 9)
// The hub always lies over the open main menu, which stays hidden under it; only what 'back' leads to differs.
let academyFrom = 'menu', academyTimer = 0;
const academy = createAcademy(appEl, {
  data: () => tutorial.catalog(),
  openItem: playItem,
  onClose: () => { appEl.classList.remove('academy-open'); if (academyFrom === 'table') closeMenu(); },
});
function openAcademy(section, from) {
  if (!academy.isOpen()) academyFrom = from || (menu.isOpen() ? 'menu' : 'table');
  clearTimeout(academyTimer);
  appEl.classList.add('academy-open');
  openMenu();
  academy.open(section);
}
function playItem(room, id) {
  begin('Học viện', () => { game.lockInput({}); tutorial.openItem(room, id); freeAim = room === 'free'; });
  academy.close({ animate: true });
  academyTimer = setTimeout(() => appEl.classList.remove('academy-open'), 700);   // the menu below must not flash up as it closes
}
ui.setPanelFloating(true);
tutorial.on('layout', () => { ui.setPanelFloating(); resize(); });
tutorial.on('exit', ({ section }) => { activity = null; openAcademy(section, 'menu'); });   // the exercise is over: there is no table to go back to

function begin(label, fn) { freeAim = false; tutorial.open('home'); match.stop(); if (getTableKind() !== 'pool') game.setRack('8ball'); activity = label; menuCam = 'stand'; closeMenu(); fn(); }

// ------------------------------------------------------------------ default views, edited on the live table
let editorBack = null;                            // how things were before the editor opened
const viewEditor = createViewEditor(stage, {
  limits: VIEW_LIMITS, defaults: VIEW_DEFAULTS,
  get: (m) => rig.getView(m), set: setView,
  show: (m) => { rig.setMode(m); },
  onClose: () => {
    const b = editorBack;
    editorBack = null;
    rig.setMode(b.cam);
    if (b.menu) { openMenu('settings'); menuCam = b.cam; }
    else { ui.setHudVisible?.(true, { animate: true }); match.pause(false); }
  },
});
function openViewEditor() {
  if (viewEditor.isOpen()) return;
  const inMenu = menu.isOpen();
  editorBack = { menu: inMenu, cam: inMenu ? menuCam : rig.getMode() };
  if (editorBack.cam === 'attract') editorBack.cam = 'stand';
  ui.setMenu(false);
  closeMenu();
  clearTimeout(hudTimer); hudTimer = 0;
  match.pause(true);
  ui.setHudVisible?.(false, { animate: false });
  viewEditor.open(editorBack.cam);
}

// ------------------------------------------------------------------ two devices (docs/CONTRACT.md round 8)
const online = createOnline(appEl, createLink(), {
  getName: () => stored('bt.name') || '',
  setName: (s) => store('bt.name', s),
  onClose: () => appEl.classList.remove('lobby-open'),   // back to the main menu, which stayed open underneath
  onStart: (o) => begin('Đấu 2 máy', () => { game.setPanelOpen(false); game.setCameraMode('stand'); match.start({ ...o, opponent: 'net' }); online.close({ keepLink: true }); appEl.classList.remove('lobby-open'); }),
});
function openOnline() {
  // a finished or running network match holds the only connection there is: opening the lobby means leaving it
  if (match.isNet()) { match.stop(); activity = null; }
  appEl.classList.add('lobby-open');
  online.open();
}

// a download must not disturb a match: only while the menu is open
const updates = createUpdates({ idle: () => menu.isOpen() && !match.isNet() });
const menu = createMenu(appEl, {
  updates,
  getName: () => stored('bt.name') || '',            // one name for every mode, also against another device
  setName: (s) => store('bt.name', s),
  openOnline,
  openAcademy: () => openAcademy(),
  startMatch: (o) => begin(o.game === 'cards' ? 'Bi-a bài' : o.game === '3cushion' ? 'Trận 3 băng' : `${o.skills ? 'Giải trí' : 'Trận'} ${o.game === '9ball' ? '9 bi' : '8 bi'}`, () => { game.setPanelOpen(false); game.setCameraMode('stand'); match.start(o); }),   // match.start plays the entrance
  startFree: (rack = '8ball') => begin(rack === '3cushion' ? 'Tập 3 băng' : 'Bàn tự do', () => { freeAim = true; game.setPanelOpen(false); game.lockInput({}); game.setRack(rack); game.setCameraMode('stand'); entrance(); }),
  startTraining: (room) => { if (room === 'free' || room === 'coach') playItem(room); else openAcademy({ lessons: 'path', aim: 'path' }[room] || room); },
  resume: () => closeMenu(),
  canResume: () => (activity ? { label: activity } : null),
  cues: CUES,
  getCue: () => cueId,
  setCue: (id) => { cueId = id; clearTimeout(cueTimer); cueTimer = setTimeout(() => { scene.setCueStyle(id); cueTimer = setTimeout(drawPowerCue, 120); }, 60); try { localStorage.setItem('bt.cue', id); } catch { /* ignore */ } },
  cuePreview: (id, w, h) => scene.renderCuePreview(id, w, h),
  looks,
  keys,
  settings: {
    sens: { min: SENS_MIN, max: SENS_MAX, get: () => aimSens, set: setAimSens },
    openViews: () => openViewEditor(),
    // sample: what it sounds like now, played when the slider is let go
    volume: { max: VOLUME_MAX, get: (k) => audio.getVolume(k), set: (k, v) => audio.setVolume(k, v), sample: () => audio.ballHit(3) },
    get: () => ({ sound: !audio.isMuted(), quality, autoTop: autoTopOn, autoBack, autoFx, fps: showFps }),
    set: (k, v) => {
      if (k === 'sound' && v === audio.isMuted()) toggleMute();
      else if (k === 'quality') setQuality(v);
      else if (k === 'autoFx') setAutoFx(v);
      else if (k === 'fps') { showFps = v; fpsEl.hidden = !v; store('bt.fps', v ? '1' : '0'); }
      else if (k === 'autoTop' && v !== autoTopOn) toggleAutoTop();
      else if (k === 'autoBack') setAutoBack(v);
    },
  },
  progress: () => ({ ...tutorial.progress(), ...matchStats() }),
});
openMenu();

// ---- the path-traced scene (scenes.js) takes the place of the built room, which stays if it cannot be read
let club = null, clubRun = 0, booting = true;
/** chosen: the player asked for it just now, so it need not wait for the menu, only for the balls. */
async function bringScene(chosen = false) {
  const run = ++clubRun;
  // the 4096 pictures take 430 MB of a graphics card: too much for a tablet
  const small = compactGfx || isTouchDevice || quality === 'lite' || scene.renderer.capabilities.maxTextureSize < 4096;
  const next = await loadRoom({ base: `./assets/${sceneOf(looks.current.scene).dir}/`, compact: small, weak: weakDevice, maxAnisotropy: scene.renderer.capabilities.getMaxAnisotropy() });
  if (run !== clubRun) { next.dispose(); return; }
  await uploadRoom(scene.renderer, next);
  // a slow phone gets it after the start cover has gone: then not in the middle of a game
  while (!booting && !menu.isOpen() && (!chosen || state === 'rolling' || state === 'replay') && run === clubRun) await new Promise((r) => setTimeout(r, 500));
  if (run !== clubRun) { next.dispose(); return; }
  scene.setRoom(next);
  club?.dispose();
  club = next;
}
let sceneTimer = 0, shownScene = looks.current.scene;
/** The list can be walked through with the arrow keys: what is passed over is not loaded. */
function pickScene(id) {
  if (id === looks.current.scene) return;
  looks.current.scene = id;
  clearTimeout(sceneTimer); clubRun++;              // one still on its way is no longer wanted
  sceneTimer = setTimeout(() => {
    if (id === shownScene) { store('bt.scene', id); return; }
    bringScene(true).then(() => {
      if (looks.current.scene !== id) return;
      shownScene = id; store('bt.scene', id);
    }).catch((e) => {
      console.warn('room', e);
      if (looks.current.scene !== id) return;
      looks.current.scene = shownScene;
      if (!club) scene.plainRoom();                 // picked before the first one was there
      ui.toast('Không mở được cảnh này, giữ cảnh đang dùng', 2600);
    });
  }, 250);
}
const clubReady = bringScene().catch((e) => { console.warn('room', e); scene.plainRoom(); });
// its pictures are not kept in memory, so they are read anew when the system has taken the GPU away for a while
canvas.addEventListener('webglcontextrestored', () => { booting = true; bringScene().catch((e) => console.warn('room', e)).finally(() => { booting = false; }); });

// the start cover goes when the first pages can be shown whole; what comes later is prepared while the menu stands still
const roomOrLate = Promise.race([clubReady, new Promise((r) => setTimeout(r, 6000))]);
Promise.all([readFirst((k) => window.bootStep?.(k * 0.7)), roomOrLate, scene.compiled]).then(() => {
  booting = false;
  scene.plainRoom();                               // does nothing when the club is in
  try { scene.warmUp(); scene.render(); } catch (e) { console.warn('warm-up', e); }
  window.bootStep?.(1);
  window.bootDone?.();
  updates.start();
  const idle = () => menu.covers() || (menu.isOpen() && !document.hidden);
  readLater([], idle).then(() => emotes.prepare(idle)).catch((e) => console.warn('memes', e));
});
if (window.Capacitor?.isNativePlatform?.()) import('./mobile.js').then((m) => m.initMobile(game)).catch((e) => console.error('mobile init failed', e));
