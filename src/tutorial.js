// tutorial.js - the teaching layer UI. Renders entirely inside #side-panel (a floating coach card over the table), uses only the `game` API
// (plus read-only physics constants and the pure coach.js analysis).
import { TABLE, BALL_R as BALL_RR } from './physics.js';
import { icon } from './icons.js';
import {
  analyzeShot, bestShots, compareShot, fractionForCut, layoutToBalls, buildCutLayout,
  generateLayout, generatePositionLayout, pocketNameVi,
  fadeOpacity, nextFadeIndex, ghostFromPocketLine, aimReferenceLines, nearestAimLine, stepAimLine, aimOverlap, aimErrorMm, aimAngleTo, shotOutcome, requiredAimLine,
  canPlaceBall, nextFreeBallId, randomScatter, sanitizeSavedLayouts, upsertSavedLayout, FREE_MIN_BALLS, FREE_MAX_BALLS, ballNameVi, powerWord, FRACTION_LABELS, TIERS,
  POSITIONS, POSITION_LEVELS, VISION_TYPES, positionById, solutionFor, positionReference, diagnosePosition, spinWords, evalPositionShot, railsBefore,
  scoreGhostPlacement, scoreContactPoint, scoreFraction, scoreCutGuess, scoreCuePath, scoreChooseShot, nextVisionLevel, chooseLayout, visionLayout, cuePathTruth,
} from './coach.js';

const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const cm = (m) => Math.round(m * 100);
const wrapPi = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

// ============================================================ tiny DOM helpers
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  for (const k of kids.flat()) {
    if (k == null || k === false) continue;
    el.append(k.nodeType ? k : document.createTextNode(String(k)));
  }
  return el;
}
const iconEl = (name, size) => h('span', { class: 'tt-ic', html: String(icon(name, size).outerHTML || icon(name, size)) });
const btn = (label, onclick, cls = '') => h('button', { class: `tt-btn ${cls}`, onclick, type: 'button' }, label);
// touch wording: pick the phone variant at render time (class set on <html> by app.js before initTutorial)
const isTouch = () => document.documentElement.classList.contains('touch');
// The texts name the default keys; the player may have changed them (keys.js), so what is shown is translated here.
let keyLabel = null;
const K = (id, dflt) => (keyLabel ? keyLabel(id) : dflt);
const withKeys = (t) => (!keyLabel ? t : t.replace(/(phím (?:<b>)?)([1-5])(?!\d)/gi, (_, p, n) => p + K('cam' + n)).replace(/\bSpace\b/g, () => K('charge'))
  .replace(/phím L\b/, () => 'phím ' + K('aimLine')).replace(/← →/g, () => `${K('left')} ${K('right')}`));
const KT = (desk, touch) => (isTouch() ? touch : withKeys(desk));

// ============================================================ real photos hook (assets/photos/photos.json, optional)
// `swap` (a label) on two photos of the same key = two phases of one movement, shown in turn in the same frame.
// [{file, key, caption, credit, license, source, swap?}] -> every <div class="tt-photos" data-photos="KEY"> shows the photos whose key matches.
// If the JSON file is missing (or empty) nothing is rendered.
let PHOTOS = null, PHOTOS_WAIT = null;
function loadPhotos(cb) {
  if (PHOTOS) { cb(PHOTOS); return; }
  if (PHOTOS_WAIT) { PHOTOS_WAIT.push(cb); return; }
  PHOTOS_WAIT = [cb];
  const done = (list) => { PHOTOS = Array.isArray(list) ? list : []; const q = PHOTOS_WAIT; PHOTOS_WAIT = null; q.forEach((f) => f(PHOTOS)); };
  try {
    const x = new XMLHttpRequest();
    x.open('GET', 'assets/photos/photos.json');
    x.onload = () => { try { done(JSON.parse(x.responseText)); } catch (e) { done([]); } };
    x.onerror = () => done([]);
    x.send();
  } catch (e) { done([]); }
}
// The licence asks for author and licence next to the picture; the long source address is one tap away, not in the way.
function creditEl(list) {
  const p = list[0];
  return h('div', { class: 'tt-credit' }, ['Ảnh: ' + (p.credit || 'không rõ'), p.license].filter(Boolean).join(' · '),
    p.source ? h('details', { class: 'tt-src' }, h('summary', null, 'nguồn'), ...list.map((x) => h('div', null, x.source))) : null);
}
const photoImg = (p) => h('img', { src: 'assets/photos/' + p.file, alt: p.caption || '', draggable: 'false' });
// several pictures of one idea share the frame: swipe, or the two arrows
function gallery(el) {
  const figs = [...el.children];
  if (figs.length < 2) return;
  const track = h('div', { class: 'tt-track' }, ...figs);
  const count = h('span', { class: 'tt-count' }, `1/${figs.length}`);
  const at = () => Math.round(track.scrollLeft / Math.max(track.clientWidth, 1));
  const go = (d) => track.scrollTo({ left: ((at() + d + figs.length) % figs.length) * track.clientWidth, behavior: 'smooth' });
  const arrow = (d, name, label) => h('button', { class: 'tt-arrow', type: 'button', 'aria-label': label, onclick: () => go(d) }, iconEl(name, 18));
  track.addEventListener('scroll', () => { count.textContent = `${at() + 1}/${figs.length}`; }, { passive: true });
  el.append(track, h('div', { class: 'tt-pager' }, arrow(-1, 'chevron-left', 'Ảnh trước'), count, arrow(1, 'chevron-right', 'Ảnh sau')));
}
function fillPhotos(root) {
  const holes = root.querySelectorAll('.tt-photos[data-photos]');
  if (!holes.length) return;
  loadPhotos((list) => holes.forEach((el) => {
    el.textContent = '';
    const mine = el.dataset.photos.split(' ').flatMap((key) => list.filter((p) => p && p.key === key && p.file));
    const pair = mine.filter((p) => p.swap);
    if (pair.length === 2) {
      el.append(h('figure', { class: 'tt-photo tt-swap' },
        h('div', { class: 'tt-swap-frame' }, ...pair.map((p) => h('div', { class: 'tt-swap-one' }, photoImg(p), h('span', null, p.swap)))),
        h('div', { class: 'tt-phases' }, ...pair.map((p, i) => h('div', { class: 'tt-phase' }, h('b', null, i + 1), p.swap, h('i')))),
        h('figcaption', null, ...pair.map((p) => h('div', null, p.caption)), creditEl(pair))));
    }
    for (const p of mine) {
      if (pair.length === 2 && p.swap) continue;
      el.append(h('figure', { class: 'tt-photo' }, photoImg(p), h('figcaption', null, p.caption ? h('div', null, p.caption) : null, creditEl([p]))));
    }
    if (el.classList.contains('tt-hero')) gallery(el);
  }));
}

// ============================================================ persistence
const KEY = 'billiard-trainer.progress.v1';
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const obj = (v) => (isObj(v) ? v : {});
const num = (v, d = 0, lo = 0, hi = 1e9) => (Number.isFinite(v) ? clamp(v, lo, hi) : d);
const mapObj = (m, f) => Object.fromEntries(Object.entries(obj(m)).map(([k, v]) => [k, f(obj(v))]));
const GUIDE_IDS = ['full', 'ghost', 'off'];
// Saved data may be from an older build or hand-edited: rebuild every field with its type so no screen can crash on it.
function normalizeStore(o) {
  o = obj(o);
  const aim = obj(o.aim); const free = obj(o.free);
  const count = (s, keys) => Object.fromEntries(keys.map((k) => [k, num(s[k])]));
  return {
    lessons: mapObj(o.lessons, (s) => ({ done: s.done === true, step: Math.floor(num(s.step)) })),
    drills: mapObj(o.drills, (d) => ({ ...count(d, ['shots', 'made', 'score', 'streak', 'best']), byLevel: mapObj(d.byLevel, (l) => count(l, ['shots', 'made'])) })),
    checks: mapObj(o.checks, (c) => c),
    positions: mapObj(o.positions, (p) => ({ stars: Math.floor(num(p.stars, 0, 0, 3)), tries: num(p.tries) })),
    vision: mapObj(o.vision, (v) => ({ ...count(v, ['rounds', 'total', 'best']), level: Math.round(num(v.level, 1, 1, 3)), recent: Array.isArray(v.recent) ? v.recent.filter(Number.isFinite).slice(-10) : [], flash: v.flash === true })),
    aim: { fadeIdx: Math.round(num(aim.fadeIdx, 0, 0, 4)), hiddenWins: num(aim.hiddenWins), stats: mapObj(aim.stats, (s) => count(s, ['rounds', 'good', 'best', 'streak'])) },
    free: { guide: GUIDE_IDS.includes(free.guide) ? free.guide : 'full', aimLine: free.aimLine !== false, n: Math.round(num(free.n, 5, 1, 15)) },
    leftHanded: o.leftHanded === true,
    guide: GUIDE_IDS.includes(o.guide) ? o.guide : 'full',
    last: typeof o.last === 'string' ? o.last : '',
  };
}
function loadStore() {
  try { return normalizeStore(JSON.parse(localStorage.getItem(KEY) || '{}')); }
  catch (e) { return normalizeStore({}); }
}
let STORE = loadStore();
let onSaveFail = null; let saveWarned = false; let onSaved = null;
function saveStore() {
  try { localStorage.setItem(KEY, JSON.stringify(STORE)); }
  catch (e) { if (!saveWarned && onSaveFail) { saveWarned = true; onSaveFail(); } }
  if (onSaved) onSaved();
}

// ============================================================ illustrations (inline SVG, 320x170)
// Texts stay in HTML (legends) so mirroring for left-handed players never mirrors words.
// mode 'h' = flip left/right (side views), 'v' = flip top/bottom (top views).
function svg(inner, mirror, mode = 'h') {
  const g = !mirror ? inner : mode === 'v' ? `<g transform="translate(0 170) scale(1 -1)">${inner}</g>` : `<g transform="translate(320 0) scale(-1 1)">${inner}</g>`;
  return `<svg viewBox="0 0 320 170" role="img" xmlns="http://www.w3.org/2000/svg">${g}</svg>`;
}
// Shapes: limbs are round-capped strokes drawn twice (outline, then fill) so they read as solid silhouettes.
const limb = (d, w, kind = 'skin') => `<path class="il-edge" d="${d}" stroke-width="${w + 3}"/><path class="il-${kind}" d="${d}" stroke-width="${w}"/>`;
const shape = (d, kind = 'skin') => `<path class="il-f-${kind}" d="${d}"/>`;
// side view of a cue from the tip (x1) to the butt (x2): tapered shaft, ferrule, blue tip
const cueSide = (x1, y1, x2, y2) => `<path class="il-cue" d="M${x1} ${y1 - 2.2}L${x2} ${y2 - 4.5}V${y2 + 4.5}L${x1} ${y1 + 2.2}Z"/>`
  + `<path class="il-ferrule" d="M${x1 + 4} ${y1 - 2.4}h6v4.8h-6z"/><path class="il-tip" d="M${x1} ${y1 - 2.2}h4v4.4h-4z"/>`;
const ball = (x, y, r) => `<circle class="ball" cx="${x}" cy="${y}" r="${r}"/><circle class="il-shine" cx="${x - r * 0.35}" cy="${y - r * 0.38}" r="${r * 0.22}"/>`;
const bed = (x1, x2, y) => `<path class="il-bed" d="M${x1} ${y}H${x2}v7H${x1}z"/>`;
const tick = (x, y) => `<circle class="il-ok" cx="${x}" cy="${y}" r="11"/><path class="il-mark" d="M${x - 5} ${y}l4 4l7 -8"/>`;
const cross = (x, y) => `<circle class="il-no" cx="${x}" cy="${y}" r="11"/><path class="il-mark" d="M${x - 4} ${y - 4}l8 8m0 -8l-8 8"/>`;

const ILL = {
  // side view: cue tip points left. Forearm hangs vertically under the elbow.
  grip(m) {
    return svg(`${bed(0, 112, 138)}${ball(24, 127, 11)}
      ${limb('M286 14L212 50', 28, 'shirt')}
      ${limb('M210 52L204 108', 17)}
      ${shape('M194 104q-10 8 -9 24q1 13 13 14q14 0 17 -12q2 -16 -3 -27z')}
      ${cueSide(38, 126, 314, 126)}
      ${limb('M193 120q-5 10 1 19', 8)}${limb('M203 121q-4 11 2 19', 8)}${limb('M212 120q-3 9 1 15', 7)}
      <path class="ln ac dash" d="M150 108v36"/><path class="il-pivot" d="M150 132l8 13h-16z"/>
      <path class="ln gd" d="M186 112h-12v12"/>
      <path class="ln gd dash" d="M230 56V112"/>`, m);
  },
  // close-up of the holding hand: loose three finger hold (left) against a clenched fist (right)
  gripDetail(m) {
    const flip = (cx, inner) => (m ? `<g transform="translate(${cx * 2} 0) scale(-1 1)">${inner}</g>` : inner);
    const good = `${limb('M92 -6L80 40', 26)}
      ${shape('M62 36q-12 8 -10 24q16 8 30 2q12 2 22 -4q2 -16 -10 -26z')}
      ${cueSide(8, 80, 150, 80)}
      ${limb('M61 58q-9 18 -1 36q5 8 14 3', 11)}${limb('M76 60q-6 20 3 37q6 7 13 1', 11)}
      ${limb('M93 56q10 10 8 20', 9)}${limb('M104 52q11 8 10 19', 8)}
      ${limb('M56 48q-13 12 -12 34', 12)}`;
    const bad = `${limb('M252 -6L244 40', 28)}
      ${cueSide(170, 80, 312, 80)}
      ${shape('M216 40q-12 8 -12 34q0 30 18 34h38q18 -4 18 -32q0 -28 -16 -36z')}
      <path class="il-crease" d="M208 70q30 6 68 0M209 84q30 6 66 0M213 97q28 6 56 0M226 62q14 10 36 6"/>
      <path class="ln bd" d="M196 44l-12 -8M192 66h-14M284 42l12 -9M288 66h14M196 108l-11 8M282 108l11 8"/>`;
    return svg(`${flip(78, good)}${tick(78, 140)}
      <path class="il-split" d="M160 12v146"/>${flip(242, bad)}${cross(242, 140)}`, false);
  },
  // top view; the shooter faces left along the dashed shot line
  stanceTop(m) {
    const shoe = (x, y, a) => `<g transform="translate(${x} ${y}) rotate(${a})">${shape('M-24 0q0 -10 14 -9l22 1q14 1 14 9t-14 9l-22 1q-14 1 -14 -11z', 'shoe')}<path class="il-crease" d="M-6 -8v16"/></g>`;
    return svg(`<path class="il-bed" d="M0 24h122v122H0z"/><path class="il-rail" d="M122 24h12v122h-12z"/>
      <path class="ln dash ac" d="M8 85h304"/>${ball(30, 85, 8)}
      ${shoe(270, 90, 214)}${shoe(188, 134, 190)}
      ${limb('M240 92L266 92', 18, 'trouser')}${limb('M228 108L194 130', 18, 'trouser')}
      ${limb('M236 92L196 90', 40, 'shirt')}
      ${limb('M222 72L252 58', 17, 'shirt')}${limb('M253 59L262 82', 12)}
      ${limb('M192 102L152 97', 16, 'shirt')}${limb('M152 97L108 88', 11)}
      ${cueSide(42, 85, 304, 85)}
      <circle class="il-f-skin" cx="262" cy="85" r="8"/><ellipse class="il-f-skin" cx="103" cy="87" rx="11" ry="8"/>
      <circle class="il-f-skin" cx="178" cy="85" r="14"/><path class="il-f-hair" d="M180 71a14 14 0 0 1 0 28q-12 -3 -12 -14t12 -14z"/>`, m, 'v');
  },
  // side view of the bent body: chin low over the cue, eye above the cue
  stanceSide(m) {
    return svg(`<path class="il-floor" d="M0 164h320"/>
      ${limb('M22 120V162', 10, 'wood')}${limb('M132 120V162', 10, 'wood')}${bed(8, 150, 112)}
      ${limb('M238 96L262 128L280 158', 18, 'trouser')}
      ${limb('M228 98L196 122L196 158', 19, 'trouser')}
      ${limb('M278 160h-18', 9, 'shoe')}${limb('M197 160h-20', 9, 'shoe')}
      ${limb('M232 90L182 76', 34, 'shirt')}
      ${limb('M178 82L134 98', 15, 'shirt')}${limb('M134 98L96 106', 10)}
      ${cueSide(40, 101, 314, 105)}
      ${ball(30, 103, 9)}${shape('M84 112q0 -10 12 -10t12 10z')}
      <circle class="il-f-skin" cx="156" cy="76" r="15"/><path class="il-f-hair" d="M145 66q12 -12 25 0q4 9 -1 17q-6 -12 -24 -17z"/><circle class="il-eye" cx="147" cy="76" r="1.8"/>
      ${limb('M190 70L230 56', 16, 'shirt')}${limb('M230 57L234 100', 11)}<ellipse class="il-f-skin" cx="234" cy="106" rx="8" ry="9"/>
      <path class="ln gd dash" d="M147 80v20M230 62v40"/>
      <path class="ln ac" d="M250 66q14 18 4 38"/>`, m);
  },
  // front view looking along the cue: V between thumb and index finger, flat palm
  bridgeOpen(m) {
    return svg(`${bed(20, 300, 150)}
      ${limb('M132 138L80 144', 11)}${limb('M190 134L250 144', 11)}${limb('M184 140L222 146', 11)}
      ${shape('M118 148q-4 -26 22 -28q14 0 26 -6q22 -14 34 0q4 8 14 14q8 8 2 20z')}
      ${limb('M140 134Q136 118 147 96', 15)}
      <circle class="il-cue" cx="163" cy="103" r="10"/><circle class="il-tip" cx="163" cy="103" r="5"/>
      <path class="ln ac" d="M141 72l22 17l22 -17"/>`, m);
  },
  bridgeClosed(m) {
    return svg(`${bed(20, 300, 150)}
      ${limb('M132 140L80 145', 11)}${limb('M194 136L250 145', 11)}${limb('M188 142L224 147', 11)}
      ${shape('M118 148q-4 -24 22 -26q20 -2 40 -4q24 2 28 16q4 8 -2 14z')}
      ${limb('M140 134Q144 122 156 118', 14)}
      <circle class="il-cue" cx="163" cy="104" r="10"/><circle class="il-tip" cx="163" cy="104" r="5"/>
      ${limb('M190 130C194 102 186 85 163 85C143 85 139 108 153 122', 12)}
      <path class="ln ac" d="M196 74l-12 11m-1 -8l1 8l8 1"/>`, m);
  },
  bridgeRail(m) {
    return svg(`${bed(10, 310, 156)}
      <path class="il-rail" d="M48 112h224v30H48z"/><path class="il-bed" d="M48 142h224v10H48z"/>
      ${limb('M136 106L92 110', 10)}${limb('M188 106L232 110', 10)}
      ${shape('M118 114q2 -22 26 -18q16 8 32 0q26 -6 30 18z')}
      ${limb('M148 108L150 94', 11)}${limb('M176 108L174 94', 11)}
      <circle class="il-cue" cx="162" cy="100" r="9"/><circle class="il-tip" cx="162" cy="100" r="4.5"/>
      <path class="ln ac" d="M162 62v18m-6 -6l6 7l6 -7"/>`, m);
  },
  // side view, two bridges: high cue -> follow, low cue -> draw
  bridgeHeight(m) {
    const hand = (x, y) => limb(`M${x} ${y + 10}L${x - 28} 134`, 8) + limb(`M${x} ${y + 10}L${x + 28} 134`, 8)
      + limb(`M${x + 4} 133L${x} ${y + 10}`, 15) + limb(`M${x + 2} ${y + 10}L${x + 10} ${y - 3}`, 8);
    return svg(`${bed(0, 320, 138)}
      ${ball(32, 114, 24)}${hand(108, 101)}${cueSide(56, 101, 150, 101)}<circle class="pk" cx="54" cy="101" r="4"/>
      ${ball(194, 114, 24)}${hand(268, 124)}${cueSide(218, 125, 316, 125)}<circle class="pk" cx="216" cy="125" r="4"/>
      <path class="il-split" d="M160 24v106"/>
      <path class="ln gd" d="M108 82V52m-6 7l6 -8l6 8"/><path class="ln ac" d="M268 74v30m-6 -7l6 8l6 -8"/>`, m);
  },
  // side view: upper arm fixed, forearm swings like a pendulum
  stroke(m) {
    return svg(`${bed(0, 112, 138)}${ball(24, 127, 11)}
      <g class="il-ghosted">${limb('M196 46L156 108', 14)}${limb('M196 46L238 108', 14)}</g>
      ${limb('M268 20L198 44', 27, 'shirt')}
      ${limb('M196 46L196 110', 16)}
      ${cueSide(44, 126, 314, 126)}
      ${shape('M186 108q-8 10 -6 22q3 11 17 10q12 -2 13 -14q0 -12 -6 -20z')}${limb('M189 121q-3 10 3 17', 8)}${limb('M199 121q-2 10 3 17', 8)}
      <circle class="il-joint" cx="197" cy="44" r="6"/>
      <path class="ln gd" d="M150 122q46 40 94 0M146 134l4 -12l10 6M248 134l-4 -12l-10 6"/>
      <path class="ln ac dash" d="M118 112H56m7 -6l-8 6l8 6"/>`, m);
  },
};

// ============================================================ handedness-aware wording
function W(lh) {
  return lh
    ? { back: 'tay trái', front: 'tay phải', backFoot: 'chân trái', frontFoot: 'chân phải', backSide: 'trái', frontSide: 'phải', hand: 'thuận tay trái' }
    : { back: 'tay phải', front: 'tay trái', backFoot: 'chân phải', frontFoot: 'chân trái', backSide: 'phải', frontSide: 'trái', hand: 'thuận tay phải' };
}

// ============================================================ marker builders
const COL = { ghost: '#ffffff', contact: '#ffd23f', obj: '#4fd1a5', cue: '#ffffff', tan: '#ff9f43', roll: '#54a0ff', zone: '#4fd1a5' };
function markersFor(a, o = {}) {
  const m = [];
  if (o.line !== false) m.push({ kind: 'line', from: a.objPos, to: a.pocketTarget, color: COL.obj, dashed: false });
  if (o.cueLine) m.push({ kind: 'line', from: a.cuePos, to: a.ghost, color: COL.cue, dashed: true });
  if (o.extend) m.push({ kind: 'line', from: a.objPos, to: a.ghost, color: COL.contact, dashed: true });
  if (o.ghost !== false) m.push({ kind: 'ghost', x: a.ghost.x, z: a.ghost.z });
  if (o.contact !== false) m.push({ kind: 'point', x: a.contactPoint.x, z: a.contactPoint.z, color: COL.contact });
  if (o.tangent) m.push({ kind: 'line', from: a.ghost, to: { x: a.ghost.x + a.tangentDir.x * 0.8, z: a.ghost.z + a.tangentDir.z * 0.8 }, color: COL.tan, dashed: true });
  if (o.roll) m.push({ kind: 'line', from: a.ghost, to: { x: a.ghost.x + a.rollDir.x * 0.8, z: a.ghost.z + a.rollDir.z * 0.8 }, color: COL.roll, dashed: true });
  if (o.zone) m.push({ kind: 'zone', x: o.zone.x, z: o.zone.z, r: o.zone.r, color: COL.zone });
  return m;
}
const analysisOf = (layout, id, pocket) => analyzeShot(layoutToBalls(layout), id, pocket);

// ============================================================ shot feedback shared by lessons and drills
function shotFeedback(game, a, ev) {
  const got = ev.pocketed.find((p) => p.id === a.targetId);
  const made = !!got && !ev.scratch;
  const cmp = compareShot(a, ev.shot, undefined, { made });
  const lines = [];
  if (ev.scratch) lines.push('Bi cái rơi xuống lỗ (hỏng bi cái). Nếu đánh bi thẳng, thử áp phê dưới nhẹ hoặc đánh nhẹ lực hơn để bi cái không đi theo xuống lỗ.');
  if (got && got.pocket !== a.pocket) lines.push(`${ballNameVi(a.targetId)} vào ${pocketNameVi(got.pocket)} thay vì ${pocketNameVi(a.pocket)} (vẫn tính là vào bi).`);
  if (!ev.firstContact) lines.push('Bi cái không chạm bi nào cả.');
  else if (ev.firstContact.ballId !== a.targetId) lines.push(`Bi cái chạm ${ballNameVi(ev.firstContact.ballId)} trước chứ không phải ${ballNameVi(a.targetId)}.`);
  if (made) lines.push(cmp.lines[0] || 'Vào bi!');
  else {
    lines.push(...cmp.lines);
    const tb = (game.balls || []).find((b) => b.id === a.targetId);
    if (tb && !tb.pocketed && cmp.aimOk) {
      const d = dist(tb.pos, a.pocketTarget);
      if (d > 0.08) lines.push(`Hướng ngắm đúng nhưng ${ballNameVi(a.targetId)} dừng cách lỗ khoảng ${cm(d)} cm: lực hơi yếu. Lần sau đánh mạnh hơn (gợi ý: lực ${powerWord(a.recommended.power)}).`);
    }
    if (cmp.aimOk && ev.shot.power > a.recommended.power * 1.7 && !got) lines.push('Hướng ngắm đủ chuẩn nhưng lực quá mạnh nên bi nảy khỏi lỗ. Đánh nhẹ hơn một chút.');
  }
  if (ev.shot.power < a.recommended.power * 0.5 && !made) lines.push('Lực khá nhẹ so với gợi ý.');
  return { made, lines, cmp, got };
}

function topFix(a, ev, fb, pos) {
  const c = fb.cmp; const err = c.angleErrDeg; const turn = err > 0 ? 'trái' : 'phải';
  const ratio = ev.shot.power / a.recommended.power;
  let t;
  if (ev.scratch) t = ratio > 1.2 ? 'đánh nhẹ hơn để bi cái không rơi lỗ' : 'đổi điểm chạm áp phê để bi cái không đi xuống lỗ';
  else if (ev.firstContact && ev.firstContact.ballId !== a.targetId) t = `ngắm lại cho bi cái chạm ${ballNameVi(a.targetId)} trước, đường đang vướng ${ballNameVi(ev.firstContact.ballId)}`;
  else if (!ev.firstContact || (!fb.made && !c.aimOk)) {
    const thick = a.cutAngleDeg > 3 && !c.missed ? (c.actualCutDeg < a.cutAngleDeg ? ' (ngắm mỏng hơn)' : ' (ngắm dày hơn)') : '';
    t = `xoay hướng ngắm sang ${turn} khoảng ${Math.max(0.1, Math.abs(err)).toFixed(1)}°${thick}`;
  } else if (!fb.made) t = ratio < 1 ? 'hướng đã ổn, hãy đánh mạnh hơn một chút' : 'hướng đã ổn, hãy đánh nhẹ hơn một chút';
  else if (pos && pos.zone) {
    const far = dist(ev.cueFinal, a.ghost) > dist(pos.zone, a.ghost);
    if (pos.kind === 'stop') t = 'chạm dưới tâm bi cái một chút để bi cái dừng tại chỗ';
    else if (pos.kind === 'follow') t = far ? 'bớt áp phê trên hoặc nhẹ lực' : 'thêm áp phê trên để bi cái lăn tiếp';
    else t = far ? 'bi vào rồi, giảm lực để bi cái dừng trong vòng' : 'bi vào rồi, thêm lực để bi cái tới vòng';
  } else t = 'giữ nguyên hướng, chỉnh lực cho vừa';
  return `Sửa trước: ${t}.`;
}

function showTruth(game, a, extra = []) {
  game.showMarkers([...markersFor(a, { cueLine: true, extend: false }), ...extra]);
}

// ============================================================ session (event/timer ownership)
function makeSession(game, restoreGuide) {
  const subs = []; const timers = []; const keyFns = []; const cleanups = [];
  const prevGuide = restoreGuide ? (game.getGuide ? game.getGuide() : 'full') : null;
  const prevAim = restoreGuide && game.getAimLine ? game.getAimLine() : null;
  return {
    on(evt, cb) { game.on(evt, cb); subs.push([evt, cb]); return cb; },
    after(ms, fn) { const t = setTimeout(fn, ms); timers.push(t); return t; },
    cleanup(fn) { cleanups.push(fn); },
    key(fn) {
      const f = (e) => {
        const t = e.target;
        if (e.ctrlKey || e.metaKey || e.altKey || (t && (t.tagName === 'INPUT' && t.type !== 'range' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable))) return;
        if (document.getElementById('app').classList.contains('menu-open')) return;
        fn(e);
      };
      window.addEventListener('keydown', f); keyFns.push(f);
    },
    dispose() {
      keyFns.splice(0).forEach((f) => window.removeEventListener('keydown', f));
      cleanups.splice(0).forEach((f) => { try { f(); } catch (e) { /* ignore */ } });
      subs.splice(0).forEach(([e, c]) => game.off(e, c));
      timers.splice(0).forEach(clearTimeout);
      try {
        game.showMarkers([]); game.highlightPocket(null); game.lockInput({});
        if (typeof game.highlightBall === 'function') game.highlightBall(null);
        if (prevGuide) game.setGuide(prevGuide);
        if (restoreGuide) {
          if (prevAim != null && game.setAimLine) game.setAimLine(prevAim);
          if (game.allowCameras) game.allowCameras(null);
          if (typeof game.setBallInHand === 'function') game.setBallInHand(false);
        }
      } catch (e) { /* ignore */ }
    },
  };
}

// ============================================================ LESSONS
// A step: { title, fig?(lh)->svg, legend?(lh)->[[cls,text]], body(lh)->html[], setup(c) }
// c = step context (see makeStepCtx).
const sp = (s) => `<p>${s}</p>`;
const keyIs = (e, code, ...keys) => e.code === code || keys.includes(e.key);
const straightLayout = [{ id: 0, x: 0, z: 0.3 }, { id: 1, x: 0, z: -0.2 }];
const fracCuts = [[0, 'thẳng (đầy bi)'], [14.5, '3/4 bi'], [30, '1/2 bi'], [48.6, '1/4 bi'], [61, 'mỏng (1/8 bi)']];

function cutShot(pocket, cut, id = 1) {
  const b = buildCutLayout(pocket, cut, { targetId: id });
  if (b) return b;
  return { layout: straightLayout, targetId: 1, pocket: 1, analysis: analysisOf(straightLayout, 1, 1) };
}


// ---- photo slots (lesson 2): filled from assets/photos/photos.json by key
const photoSlot = (key) => `<div class="tt-photos" data-photos="${key}"></div>`;

const LESSONS = [
  // ------------------------------------------------------------ 1
  {
    id: 'table', title: 'Bàn, bi và lỗ — các góc nhìn', summary: 'Làm quen bàn 9 foot, 6 lỗ, bi cái và 5 góc nhìn.',
    steps: [
      {
        title: 'Chào mừng đến bàn bi-a',
        body: () => [
          sp('Bàn bi-a lỗ (pool) có <b>6 lỗ</b>: 4 lỗ ở góc và 2 lỗ ở giữa hai cạnh dài. Bạn dùng <b>bi cái</b> (bi trắng) đánh vào <b>bi mục tiêu</b> (bi có màu/số) để bi mục tiêu rơi vào lỗ.'),
          sp('Vòng <b style="color:#ffd23f">vàng</b> trên bàn đánh dấu 4 <b>lỗ góc</b>, vòng <b style="color:#54a0ff">xanh dương</b> đánh dấu 2 <b>lỗ giữa</b>.'),
          sp('Đừng lo, bạn không cần biết gì trước. Bài này chỉ là <b>nhìn và làm quen</b>. Mỗi bài học nhỏ, từng bước một.'),
        ],
        setup(c) {
          c.rack('9ball'); c.camera('top');
          c.markers(TABLE.pockets.map((p) => ({ kind: 'zone', x: p.x * 0.93, z: p.z * 0.78, r: 0.07, color: p.name.startsWith('corner') ? COL.contact : COL.roll })));
        },
      },
      {
        title: 'Sáu cái lỗ',
        body: () => [sp('Bấm từng nút để xem lỗ nào nằm ở đâu (lỗ sẽ phát sáng trên bàn).'), sp('Khi chọn cú đánh, bạn luôn nói: "bi số mấy vào lỗ nào?"')],
        setup(c) {
          c.rack('9ball'); c.camera('top');
          const row = TABLE.pockets.map((p, i) => btn(pocketNameVi(i), () => c.pocket(i), 'small'));
          c.buttons(row);
        },
      },
      {
        title: 'Bi cái và bi mục tiêu',
        body: () => [sp('Chỉ có <b>bi cái</b> là bi bạn được phép đánh bằng cơ. Bi cái chạm bi mục tiêu, bi mục tiêu lăn vào lỗ. Trên bàn lúc này: <b>bi cái</b> (bi trắng, có vòng trắng quanh nó) và <b>bi số 1</b> là bi mục tiêu (đang phát sáng).'),
          sp('Mục tiêu của bạn trong cả khóa: nhìn bàn là biết <b>đánh bi nào, vào lỗ nào, bằng góc nào, lực bao nhiêu</b>.')],
        setup(c) {
          c.layout(straightLayout); c.camera('top'); c.pocket(1);
          c.highlight(1);
          c.markers([{ kind: 'zone', x: straightLayout[0].x, z: straightLayout[0].z, r: 0.05, color: '#ffffff' }]);
        },
      },
      {
        title: 'Góc nhìn 1: Đứng nhìn',
        body: () => [sp('Có 5 góc nhìn. ' + KT('Bấm phím <b>1</b> (hoặc nút bên dưới)', 'Bấm nút <b>Đứng</b> (hoặc nút bên dưới)') + ' để chuyển sang <b>Đứng nhìn</b>: bạn đứng sau đường bắn, thấy toàn bộ cú đánh.'),
          sp('Đây là lúc bạn <b>đứng thẳng, nhìn tổng thể, chọn bi và lỗ</b>. Người chơi thật luôn đứng quan sát trước khi cúi người xuống.')],
        setup(c) {
          c.layout(straightLayout); c.camera('top'); c.pocket(1);
          c.buttons([btn(KT('Đứng nhìn (1)', 'Đứng nhìn'), () => c.game.setCameraMode('stand'), 'small')]);
          c.waitCamera('stand');
        },
      },
      {
        title: 'Góc nhìn 2: Xuống bộ',
        body: () => [sp('' + KT('Bấm phím <b>2</b>: <b>Xuống bộ</b>.', 'Bấm nút <b>Xuống bộ</b> (hoặc nút bên dưới).') + ' Camera hạ thấp xuống ngang đường cơ, giống mắt bạn khi đã cúi người xuống để bắn.'),
          sp('Vì sao đứng trước rồi mới xuống bộ? Khi đứng bạn <b>nhìn rộng</b> nên lên kế hoạch được. Khi đã xuống bộ thì tầm nhìn bị hẹp, chỉ còn để <b>ngắm chính xác và đánh</b>.')],
        setup(c) {
          c.layout(straightLayout); c.camera('stand'); c.pocket(1);
          c.buttons([btn(KT('Xuống bộ (2)', 'Xuống bộ'), () => c.game.setCameraMode('stance'), 'small')]);
          c.waitCamera('stance');
        },
      },
      {
        title: 'Góc nhìn 3 và 4: Từ trên và Tự do',
        body: () => [sp('' + KT('Phím <b>3</b>: <b>Từ trên</b>', 'Nút <b>Trên</b>: <b>Từ trên</b>') + ' — nhìn thẳng từ trên xuống. Ngoài đời bạn không thể nhìn thế này, nhưng nó rất tốt để <b>học hình học</b> của cú đánh.'),
          sp('' + KT('Phím <b>4</b>: <b>Tự do</b> — tự xoay camera', 'Nút <b>Tự do</b> — vuốt để tự xoay camera') + ' để xem bàn từ mọi phía. Hãy thử cả hai.')],
        setup(c) {
          c.layout(straightLayout); c.camera('stance'); c.pocket(1);
          let top = false, free = false;
          const chk = () => { if (top && free) c.done('Xong! Bạn đã thử cả hai góc nhìn này.'); else c.status(`Còn thiếu: ${top ? '' : KT('phím 3 (Từ trên) ', 'nút Trên ')}${free ? '' : KT('phím 4 (Tự do)', 'nút Tự do')}`); };
          c.buttons([btn(KT('Từ trên (3)', 'Từ trên'), () => c.game.setCameraMode('top'), 'small'), btn(KT('Tự do (4)', 'Tự do'), () => c.game.setCameraMode('free'), 'small')]);
          c.on('camera', (m) => { if (m === 'top') top = true; if (m === 'free') free = true; chk(); });
        },
      },
      {
        title: 'Góc nhìn 5: Nhìn độ chồng',
        body: () => [sp(KT('Bấm phím <b>5</b>: <b>Nhìn độ chồng</b>.', 'Bấm nút <b>Chồng</b> (hoặc nút bên dưới).') + ' Camera nhìn thẳng theo đường cơ như qua ống kính, cho bạn thấy bi cái đang <b>che bao nhiêu phần</b> bi mục tiêu.'),
          sp('Đó chính là <b>độ dày bi</b>: đầy bi, 3/4, 1/2, 1/4 hay mỏng (học ở bài 5). Xoay hướng ngắm và quan sát phần chồng thay đổi.')],
        setup(c) {
          c.layout(straightLayout); c.camera('stance'); c.pocket(1);
          c.buttons([btn(KT('Nhìn độ chồng (5)', 'Chồng'), () => c.game.setCameraMode('overlap'), 'small')]);
          c.waitCamera('overlap');
        },
      },
      {
        title: 'Tóm tắt',
        body: () => [sp('<b>1 Đứng nhìn</b> → quan sát, chọn bi & lỗ.'), sp('<b>2 Xuống bộ</b> → ngắm và bắn.'), sp('<b>3 Từ trên</b> → để học hình học.'), sp('<b>4 Tự do</b> → xem từ mọi phía.'), sp('<b>5 Nhìn độ chồng</b>' + KT('', ' (nút <b>Chồng</b>)') + ' → xem hai bi chồng nhau bao nhiêu.'),
          sp('Tiếp theo: học <b>tư thế và cách cầm cơ</b> — nền tảng để bắn cho êm.')],
        setup(c) { c.layout(straightLayout); c.camera('stand'); },
      },
    ],
  },
  // ------------------------------------------------------------ 2 posture
  {
    id: 'posture', title: 'Tư thế & cầm cơ', summary: 'Cầm cơ, đứng, cầu tay, đường cơ — từng bước một, kèm ảnh chụp cơ thủ thật.',
    steps: [
      {
        title: 'Cùng làm từng bước nhỏ',
        body: (lh) => [sp('Bài này dạy <b>cơ thể</b> của bạn: cầm cơ, đứng, cầu tay, đẩy cơ. Mỗi bước chỉ có <b>một ý</b>, kèm ảnh người thật.'),
          sp(`Bạn đang chọn <b>${W(lh).hand}</b>. Nếu bạn thuận tay trái, bật nút bên dưới: chữ và hình vẽ sẽ đổi ngược lại (ảnh chụp giữ nguyên).`),
          sp('Cuối bài có danh sách <b>Tự kiểm tra</b> để bạn tích khi tập ở bàn thật.')],
        setup(c) { c.layout(straightLayout); c.camera('stand'); c.handToggle(); },
      },
      {
        title: 'Cầm cơ: nắm ở đâu?', photos: 'grip',
        fig: (lh) => ILL.grip(lh),
        legend: (lh) => [['', `${cap(W(lh).back)} nắm cơ <b>ngay sau điểm cân bằng</b> (điểm mà cây cơ nằm yên được trên một ngón tay).`], ['', 'Thường cách đuôi cơ khoảng 20–30 cm.'], ['good', 'Cẳng tay buông <b>thẳng đứng</b>, vuông góc với cơ lúc đầu cơ chạm bi.']],
        body: (lh) => [sp(`Đặt ${W(lh).back} ở <b>phía sau điểm cân bằng</b> một chút, để cơ không bị chúi đầu xuống.`)],
        setup(c) {
          c.layout(straightLayout); c.camera('stand'); c.handToggle();
        },
      },
      {
        title: 'Cầm cơ: nắm lỏng bằng 3 ngón', photos: 'grip-loose',
        fig: (lh) => ILL.gripDetail(lh),
        legend: (lh) => [['good', 'Đúng: <b>ngón cái + ngón trỏ + ngón giữa</b> ôm nhẹ như cầm một quả trứng. Hai ngón còn lại thả lỏng.'], ['bad', 'Sai: nắm chặt như nắm đấm làm tay run, đẩy cơ lệch.']],
        body: () => [sp('Nắm càng lỏng càng tốt, chỉ đủ để cơ không rơi. Tay siết chặt là nguyên nhân phổ biến nhất của những cú đánh lệch.')],
        setup(c) {
          c.layout(straightLayout); c.camera('stand'); c.handToggle();
        },
      },
      {
        title: 'Cầm cơ: cổ tay buông thẳng', photos: 'grip-wrist',
        fig: (lh) => ILL.grip(lh),
        legend: () => [['good', 'Cổ tay <b>buông thẳng xuống</b> như treo, không gập, không bẻ.'], ['bad', 'Cổ tay gập hay xoay sẽ làm đầu cơ vẽ vòng cung khi đẩy.']],
        body: () => [sp('Hãy tưởng tượng cẳng tay và bàn tay là một sợi dây treo dưới khuỷu tay. Khi đầu cơ chạm bi cái, <b>cẳng tay vuông góc với cơ</b>.')],
        setup(c) {
          c.layout(straightLayout); c.camera('stand'); c.handToggle();
        },
      },
      {
        title: 'Đứng: bàn chân', photos: 'stance', showFig: true,
        fig: (lh) => ILL.stanceTop(lh),
        legend: (lh) => [['', `Đứng <b>sau đường bắn</b> (đường nét đứt vàng), rồi bước vào.`], ['good', `${cap(W(lh).backFoot)} nằm <b>trên đường cơ</b>, mũi chân chếch ra ngoài.`], ['', `${cap(W(lh).frontFoot)} đặt <b>trước và lệch ra</b> khoảng bằng vai, trọng lượng cân bằng giữa hai chân.`]],
        body: () => [sp('Nhìn từ trên xuống: chân sau nằm đúng trên đường bắn, chân trước bước chếch ra phía trước. Đây là cái "đế" vững cho cả cú đánh.')],
        setup(c) {
          c.layout(straightLayout); c.camera('stand'); c.handToggle();
        },
      },
      {
        title: 'Đứng: thân người và mắt', photos: 'stance-side',
        fig: (lh) => ILL.stanceSide(lh),
        legend: (lh) => [['', 'Cúi người <b>từ hông</b>, lưng thẳng, không cong lưng.'], ['good', 'Cằm hạ <b>thấp sát trên cây cơ</b>.'], ['good', 'Mắt thuận (thường là mắt cùng bên với tay cầm cơ) nằm ngay phía trên đường cơ.']],
        body: () => [sp('Khi cằm thấp và mắt nằm trên đường cơ, bạn nhìn dọc theo cơ — dễ ngắm chính xác. Đây chính là góc nhìn <b>"Xuống bộ"</b> trong phần mềm.')],
        setup(c) {
          c.layout(straightLayout); c.camera('stand'); c.handToggle();
        },
      },
      {
        title: 'Thử trong phần mềm: xuống bộ',
        body: (lh) => [sp('' + KT('Bấm phím <b>2</b> để <b>Xuống bộ</b>.', 'Bấm nút <b>Xuống bộ</b>.') + ' Chú ý camera hạ xuống ngang đường cơ — giống mắt bạn khi cúi người.'),
          sp(`Quy trình: đứng thẳng (${KT('phím <b>1</b>', 'nút <b>Đứng</b>')}) chọn bi, rồi mới <b>xuống bộ${KT(' (2)', '')}</b>. Khi xuống, ${W(lh).backFoot} bước vào đường cơ.`)],
        setup(c) {
          c.layout(straightLayout); c.camera('stand'); c.pocket(1);
          c.buttons([btn(KT('Xuống bộ (2)', 'Xuống bộ'), () => c.game.setCameraMode('stance'), 'small')]);
          c.waitCamera('stance');
        },
      },
      {
        title: 'Cầu tay mở (V) — nên dùng đầu tiên', photos: 'bridge-open',
        fig: (lh) => ILL.bridgeOpen(lh),
        legend: (lh) => [['', `${cap(W(lh).front)} đặt <b>bàn tay phẳng</b> xuống mặt bàn, các ngón xòe rộng.`], ['', '<b>Ngón cái nâng lên sát ngón trỏ</b> tạo thành chữ <b>V</b>; cây cơ nằm trong rãnh V.'], ['good', 'Vững, dễ làm, dễ nhìn — hợp cho người mới.']],
        body: () => [sp('Cầu tay là "giá đỡ" của cơ. Cầu tay mở là kiểu dễ nhất: cơ chỉ trượt trong rãnh chữ V.')],
        setup(c) {
          c.layout(straightLayout); c.camera('stance'); c.handToggle();
        },
      },
      {
        title: 'Cầu tay vòng và cầu tay trên băng', photos: 'bridge-closed bridge-rail',
        fig: (lh) => ILL.bridgeClosed(lh),
        legend: () => [['', '<b>Cầu tay vòng</b>: ngón trỏ cuộn vòng quanh cơ, ngón cái chạm ngón giữa. Giữ cơ chắc hơn nên dùng khi cần lực mạnh hoặc áp phê dưới (kéo).'], ['', 'Khi bi cái sát băng, dùng <b>cầu tay trên băng</b>: đặt tay lên mặt băng, cơ trượt trên mép ngón cái.']],
        body: () => [sp('Người mới cứ <b>dùng cầu tay mở trước</b>, quen rồi mới thử cầu tay vòng.')],
        setup(c) {
          c.layout(straightLayout); c.camera('stance'); c.handToggle();
        },
        extraFig: (lh) => ILL.bridgeRail(lh),
      },
      {
        title: 'Cầu tay: dài bao nhiêu? cao bao nhiêu?', photos: 'bridge-length', showFig: true,
        fig: (lh) => ILL.bridgeHeight(lh),
        legend: () => [['', 'Khoảng cách từ cầu tay đến bi cái: <b>15–20 cm</b> (một gang tay). Gần quá dễ vướng, xa quá cơ lắc.'], ['good', '<b>Nâng cầu tay cao</b> → đầu cơ chạm phần trên bi cái → áp phê trên (follow).'], ['', '<b>Hạ cầu tay thấp</b> → chạm phần dưới bi cái → áp phê dưới (kéo).'], ['bad', 'Bàn tay cầu phải <b>đứng yên tuyệt đối</b> khi đẩy cơ.']],
        body: () => [sp('Ở cú cơ bản (chạm giữa bi cái), giữ cầu tay ở độ cao vừa phải, đầu cơ chạm ngang tâm bi.'), sp('Bấm nút để xem đầu cơ chạm bi cái ở điểm nào (cầu tay phải nâng lên hay hạ xuống theo điểm đó).')],
        setup(c) {
          c.layout(straightLayout); c.camera('stance'); c.handToggle();
          const spin = (y) => () => { c.game.setShot({ spinX: 0, spinY: y }); };
          c.buttons([btn('Giữa bi', spin(0), 'small'), btn('Đuổi bi: cầu tay cao', spin(0.7), 'small'), btn('Giật bi: cầu tay thấp', spin(-0.7), 'small')]);
        },
      },
      {
        title: 'Đường cơ: con lắc từ khuỷu tay', photos: 'stroke',
        fig: (lh) => ILL.stroke(lh),
        legend: () => [['good', '<b>Chỉ cẳng tay đưa qua lại</b> như con lắc, <b>cánh tay trên đứng yên</b>.'], ['', 'Kéo cơ về <b>chậm</b>, dừng một nhịp, rồi đẩy <b>tăng tốc êm</b> qua bi cái.'], ['', 'Đẩy tiếp thêm <b>10–15 cm</b> sau khi chạm bi (đẩy suốt).']],
        body: () => [sp('Trước khi bắn thật, hãy <b>tập đưa cơ 2–3 lần</b> qua lại không chạm bi cái, mắt nhìn điểm cần chạm. Khi thấy đường cơ thẳng thì bắn.'), sp('Chỉ <b>cẳng tay đung đưa</b>, cánh tay trên và vai đứng yên; cầu tay không nhúc nhích.'), photoSlot('stroke-tip')],
        setup(c) {
          c.layout(straightLayout); c.camera('stance'); c.handToggle();
        },
      },
      {
        get title() { return KT('Thử trong phần mềm: kéo và thả Space', 'Thử trong phần mềm: nhấn giữ và thả nút BẮN'); },
        body: () => [sp('Trong phần mềm, ' + KT('<b>giữ phím Space</b>', '<b>nhấn giữ nút BẮN</b>') + ' = bạn đang <b>kéo cơ về phía sau</b>; ' + KT('<b>thả Space</b>', '<b>thả tay khỏi nút BẮN</b>') + ' = đẩy cơ ra bắn. Càng giữ lâu, cơ kéo càng xa, lực càng mạnh.'),
          sp('' + KT('Hãy giữ Space', 'Hãy nhấn giữ nút BẮN') + ' <b>từ từ và đều</b>, dừng một nhịp, rồi thả. Bắn thử một cú nhẹ nhàng.')],
        setup(c) {
          c.layout(straightLayout); c.camera('stance'); c.pocket(1); c.lock({ aim: true });
          const a = analysisOf(straightLayout, 1, 1); c.game.aimAt(a.ghost.x, a.ghost.z);
          c.on('stopped', () => c.done('Tốt! Nhớ: kéo chậm, dừng, đẩy êm.'));
        },
      },
      {
        title: 'Sau cú đánh: giữ yên tư thế',
        body: () => [sp('Sau khi bắn, <b>đừng ngẩng đầu lên ngay</b>. Giữ nguyên tư thế (cơ vẫn chạm vào đường đẩy) khoảng 1–2 giây rồi mới đứng dậy.'),
          sp('Ngẩng lên sớm khiến vai và cơ chuyển động đúng lúc đầu cơ chạm bi, làm lệch cú đánh. Giữ yên cũng giúp bạn <b>nhìn bi cái đi đâu</b> để học.')],
        setup(c) { c.layout(straightLayout); c.camera('stance'); },
      },
      {
        title: 'Lỗi thường gặp & cách sửa',
        body: () => [`<table class="tt-table"><tr><th>Lỗi</th><th>Cách sửa</th></tr>
          <tr><td>Nắm cơ chặt</td><td>Chỉ ôm bằng 3 ngón, như cầm trứng.</td></tr>
          <tr><td>Cổ tay gập / xoay</td><td>Buông thẳng như treo; cẳng tay vuông góc.</td></tr>
          <tr><td>Đứng thẳng người, đầu cao</td><td>Cúi từ hông, hạ cằm sát cơ.</td></tr>
          <tr><td>Cầu tay lắc khi đẩy</td><td>Ép lòng bàn tay, giữ yên như đóng đinh.</td></tr>
          <tr><td>Vung cả cánh tay</td><td>Chỉ cẳng tay đưa qua lại; vai và khuỷu đứng yên.</td></tr>
          <tr><td>Giật cơ, đẩy vội</td><td>Kéo chậm, dừng một nhịp, tăng tốc êm.</td></tr>
          <tr><td>Ngẩng đầu sớm</td><td>Giữ yên tư thế 1–2 giây sau cú đánh.</td></tr></table>`],
        setup(c) { c.layout(straightLayout); c.camera('stand'); },
      },
      {
        title: 'Tự kiểm tra (khi tập ở bàn thật)',
        body: () => [sp('Tích vào những ý bạn đã làm được. Tiến độ được lưu lại.')],
        setup(c) { c.layout(straightLayout); c.camera('stand'); c.checklist(); },
      },
      {
        title: 'Kết nối với quy trình một cú đánh',
        body: () => [sp('Bạn đã có đủ phần cơ thể. Ở bài <b>Quy trình một cú đánh</b> (bài 8), bạn sẽ ghép tất cả lại: đứng sau đường bắn → chọn bi → xuống bộ → ngắm → bắn êm → giữ tư thế.')],
        setup(c) { c.layout(straightLayout); c.camera('stand'); },
      },
    ],
  },
  // ------------------------------------------------------------ 3 how to shoot
  {
    id: 'shoot', title: 'Cách bắn: ngắm, lực, bắn', get summary() { return KT('Ngắm bằng chuột/phím, điều khiển lực bằng Space, bắn bi thẳng.', 'Ngắm bằng cách vuốt và nút ◀ ▶, điều khiển lực bằng nút BẮN, bắn bi thẳng.'); },
    steps: [
      {
        title: 'Ngắm hướng',
        body: () => [sp('Bi cái ở dưới, bi số 1 ở trên, lỗ giữa phía trên. Đây là cú <b>thẳng</b> dễ nhất: bi cái, bi mục tiêu và lỗ nằm trên một đường.'),
          sp('Ngắm bằng: ' + KT('<b>kéo chuột</b> để xoay hướng; phím <b>← →</b> chỉnh dần; giữ <b>Shift</b> khi bấm ← → để chỉnh <b>rất mịn</b>', '<b>vuốt một ngón</b> trên bàn để xoay hướng; nút <b>◀ ▶</b> chỉnh <b>rất mịn</b> (nhấn giữ để chỉnh liên tục)') + '. Hãy ngắm sao cho vạch ngắm đi qua tâm bi số 1.')],
        setup(c) {
          const a = analysisOf(straightLayout, 1, 1);
          c.layout(straightLayout); c.camera('stand'); c.pocket(1); c.guide('full'); c.lock({ power: true, shoot: true });
          c.game.setShot({ angle: a.aimAngle + 12 * DEG });
          c.highlight(1);
          c.buttons([btn('Ngắm giúp tôi', () => c.game.aimAt(a.ghost.x, a.ghost.z), 'small')]);
          const ok = (s) => Math.abs(wrapPi(s.angle - a.aimAngle)) < 1.2 * DEG;
          c.on('aim', (s) => { if (ok(s)) c.done('Chuẩn! Hướng ngắm đã đúng.'); else c.status(`Còn lệch ${Math.abs(wrapPi(s.angle - a.aimAngle) / DEG).toFixed(1)}° — chỉnh tiếp.`); });
        },
      },
      {
        title: 'Lực nhẹ',
        body: () => [sp('Lực điều khiển ' + KT('bằng <b>Space</b>: <b>giữ</b> = kéo cơ ra sau (thanh lực dâng lên), <b>thả</b> = bắn. Hãy bắn <b>nhẹ</b>: giữ Space ngắn', 'bằng nút <b>BẮN</b>: <b>nhấn giữ</b> = kéo cơ ra sau (thanh lực dâng lên), <b>thả</b> = bắn. Hãy bắn <b>nhẹ</b>: nhấn giữ nút BẮN ngắn') + ', thanh lực thấp.'),
          sp('Lực nhẹ cho bi đi chậm, dễ kiểm soát nhưng bi có thể không tới lỗ.')],
        setup(c) {
          const a = analysisOf(straightLayout, 1, 1);
          c.layout(straightLayout); c.camera('stance'); c.pocket(1); c.guide('full'); c.lock({ aim: true });
          c.game.aimAt(a.ghost.x, a.ghost.z);
          c.on('shoot', (s) => { if (s.power > 2.2) c.status('Hơi mạnh rồi — lần sau thử nhẹ hơn nữa.', 'bad'); });
          c.on('stopped', (ev) => {
            const got = ev.pocketed.some((p) => p.id === 1);
            c.status(got ? 'Bi vào lỗ! Lực nhẹ vẫn đủ nhờ bi thẳng và gần.' : 'Bi chưa vào lỗ (đã dừng lại). Lực nhẹ phải đủ tới lỗ mới vào được.', got ? 'ok' : 'bad');
            c.retryButton(); c.done();
          });
        },
      },
      {
        title: 'Lực mạnh',
        body: () => [sp('Bây giờ bắn <b>mạnh</b>: ' + KT('giữ Space lâu hơn', 'nhấn giữ nút BẮN lâu hơn') + ', thanh lực gần đầy. Quan sát bi cái và bi số 1 chạy nhanh thế nào.'),
          sp('Lực mạnh dễ làm bi nảy ra khỏi lỗ, bi cái chạy xa và khó kiểm soát vị trí cho cú sau.')],
        setup(c) {
          const a = analysisOf(straightLayout, 1, 1);
          c.layout(straightLayout); c.camera('stance'); c.pocket(1); c.guide('full'); c.lock({ aim: true });
          c.game.aimAt(a.ghost.x, a.ghost.z);
          c.on('shoot', (s) => { if (s.power < 4.5) c.status('Chưa đủ mạnh — thử lại với lực lớn hơn.', 'bad'); });
          c.on('stopped', (ev) => {
            c.status(`Bi cái dừng cách chỗ chạm khoảng ${cm(dist(ev.cueFinal, a.ghost))} cm. Lực mạnh → bi cái đi xa và khó kiểm soát; hãy dành nó cho cú cần thiết.`, 'ok');
            c.retryButton(); c.done();
          });
        },
      },
      {
        title: 'Tự bắn vào lỗ',
        body: () => [sp('Giờ tự làm: ngắm đúng (có vạch hướng dẫn), dùng lực <b>vừa</b>, đưa bi số 1 vào lỗ giữa phía trên. Có thể thử lại nhiều lần.')],
        setup(c) {
          const a = analysisOf(straightLayout, 1, 1);
          c.layout(straightLayout); c.camera('stance'); c.pocket(1); c.guide('full');
          c.game.setShot({ angle: a.aimAngle + 8 * DEG });
          c.goal({ analysis: a });
        },
      },
      {
        title: 'Nhịp điệu một cú bắn',
        body: () => [sp('Nhớ nhịp: <b>ngắm → tập cơ 2–3 lần → kéo chậm → dừng → đẩy êm → giữ yên</b>.'), sp('Bài sau: cách ngắm cho những cú không thẳng — dùng <b>bi ma</b>.')],
        setup(c) { c.layout(straightLayout); c.camera('stand'); },
      },
    ],
  },
  // ------------------------------------------------------------ 4 ghost ball
  {
    id: 'ghost', title: 'Bi ma & điểm chạm', summary: 'Cách tìm điểm cần ngắm cho mọi cú bi.',
    steps: [
      {
        title: 'Bi ma là gì?',
        body: () => [sp('Để đẩy bi mục tiêu vào lỗ, bi cái phải chạm nó ở <b>đúng một điểm</b> — điểm nằm đối diện với lỗ. Từ đó suy ra vị trí của bi cái lúc va chạm: gọi là <b>bi ma</b>.'),
          sp('Bi ma nằm <b>sau</b> bi mục tiêu, trên đường nối lỗ → bi mục tiêu kéo dài, cách tâm bi mục tiêu đúng <b>2 bán kính</b> (hai bi chạm nhau). Chỉ cần <b>ngắm tâm bi cái vào bi ma</b>.')],
        setup(c) {
          const a = analysisOf(straightLayout, 1, 1);
          c.layout(straightLayout); c.camera('top'); c.pocket(1);
          c.markers(markersFor(a, { cueLine: true }));
          c.buttons([btn('Ngắm giúp tôi', () => c.game.aimAt(a.ghost.x, a.ghost.z), 'small')]);
        },
      },
      {
        title: 'Cách tìm bi ma (cú xiên 20°)',
        body: () => [sp('<b>Bước 1</b>: kẻ đường từ lỗ qua tâm bi mục tiêu (đường xanh).'), sp('<b>Bước 2</b>: kéo dài đường ấy ra sau bi mục tiêu <b>2 bán kính</b> (đường vàng nét đứt). Điểm cuối là <b>bi ma</b>.'),
          sp('<b>Bước 3</b>: ngắm tâm bi cái vào bi ma. Điểm vàng nhỏ là điểm chạm trên bi mục tiêu.'), sp('Hãy ngắm (có thể nhờ nút) để vạch ngắm đi qua bi ma.')],
        setup(c) {
          const s = cutShot(2, 20);
          c.layout(s.layout); c.camera('top'); c.pocket(s.pocket); c.guide('ghost');
          c.markers(markersFor(s.analysis, { cueLine: true, extend: true }));
          const a = s.analysis;
          c.buttons([btn('Ngắm giúp tôi', () => c.game.aimAt(a.ghost.x, a.ghost.z), 'small')]);
          c.on('aim', (sh) => { if (Math.abs(wrapPi(sh.angle - a.aimAngle)) < 0.8 * DEG) c.done('Đúng! Tâm bi cái đang nhắm vào bi ma.'); });
        },
      },
      {
        title: 'Bắn cú xiên',
        body: () => [sp('Ngắm vào bi ma rồi bắn bằng lực vừa. Nếu trượt, đọc lời giải thích và thử lại.')],
        setup(c) {
          const s = cutShot(2, 20);
          c.layout(s.layout); c.camera('stance'); c.pocket(s.pocket); c.guide('full');
          c.markers(markersFor(s.analysis, { cueLine: true }));
          c.game.setShot({ angle: s.analysis.aimAngle + 3 * DEG, power: s.analysis.recommended.power });
          c.goal({ analysis: s.analysis });
        },
      },
      {
        title: 'Góc lớn hơn (35°), chỉ còn bi ma',
        body: () => [sp('Lần này chỉ còn <b>bi ma</b> làm dấu. Điểm chạm đã bị ẩn; hãy tự suy ra nó nằm ở phía đối diện lỗ.')],
        setup(c) {
          const s = cutShot(5, 35);
          c.layout(s.layout); c.camera('stance'); c.pocket(s.pocket); c.guide('ghost');
          c.game.setShot({ power: s.analysis.recommended.power });
          c.goal({ analysis: s.analysis });
        },
      },
      {
        title: 'Không còn hướng dẫn',
        body: () => [sp('Giờ chỉ có lỗ phát sáng. Hãy tự tưởng tượng bi ma. Nếu cần, bấm <b>Hiện bi ma</b> để kiểm tra (sẽ không tính điểm).')],
        setup(c) {
          const s = cutShot(0, 28);
          c.layout(s.layout); c.camera('stance'); c.pocket(s.pocket); c.guide('off');
          c.game.setShot({ power: s.analysis.recommended.power });
          c.buttons([btn('Hiện bi ma', () => c.markers(markersFor(s.analysis, { cueLine: true, extend: true })), 'small')]);
          c.goal({ analysis: s.analysis });
        },
      },
      {
        title: 'Điểm chạm',
        body: () => [sp('<b>Điểm chạm</b> là điểm trên bi mục tiêu nằm <b>đối diện hướng bạn muốn bi đi</b>. Bi bị đẩy theo hướng từ điểm chạm xuyên qua tâm bi.'),
          sp('Vậy muốn bi đi sang phải, bạn chạm vào bên trái của nó. Chấm vàng trên hình là điểm chạm. Đánh dày hay mỏng chỉ là chọn điểm chạm ở gần tâm hay gần mép: học ở bài sau.')],
        setup(c) {
          const s = cutShot(5, 30);
          c.layout(s.layout); c.camera('top'); c.pocket(s.pocket);
          c.markers(markersFor(s.analysis, { cueLine: true, extend: true }));
        },
      },
    ],
  },
  // ------------------------------------------------------------ 5 fractions
  {
    id: 'fraction', title: 'Độ dày bi (1/1, 3/4, 1/2, 1/4, mỏng)', summary: 'Nhìn là biết cú xiên bao nhiêu độ.',
    steps: [
      {
        title: 'Độ dày bi là gì?',
        body: () => [sp('Nhìn từ bi cái, hai bi chồng lên nhau một phần. <b>Phần chồng lên</b> ấy gọi là độ dày: đầy bi (thẳng), 3/4, 1/2, 1/4, mỏng.'),
          sp('Độ dày cho bạn biết <b>góc cắt</b>: càng mỏng, bi mục tiêu càng đi lệch xa khỏi đường bắn. Công thức: độ dày = 1 − sin(góc cắt).'),
          '<table class="tt-table"><tr><th>Độ dày</th><th>Góc cắt</th></tr><tr><td>Đầy bi</td><td>0°</td></tr><tr><td>3/4 bi</td><td>≈ 15°</td></tr><tr><td>1/2 bi</td><td>30°</td></tr><tr><td>1/4 bi</td><td>≈ 49°</td></tr><tr><td>Mỏng (1/8)</td><td>≈ 61°</td></tr></table>'],
        setup(c) { c.layout(straightLayout); c.camera('top'); },
      },
      ...fracCuts.map(([cut, label], i) => ({
        title: `Cú ${label}`,
        body: (lh, c) => {
          const a = fracState[cut] || cutShot([5, 2, 5, 2, 5][i], cut).analysis;
          return [sp(a.explanation[1]), sp('Nhìn vào dấu vàng (điểm chạm) và bi ma. Bắn thử nếu muốn.')];
        },
        setup(c) {
          const s = cutShot([5, 2, 5, 2, 5][i], cut);
          fracState[cut] = s.analysis;
          c.layout(s.layout); c.camera('top'); c.pocket(s.pocket); c.guide('ghost');
          c.markers(markersFor(s.analysis, { cueLine: true, extend: true }));
          c.game.aimAt(s.analysis.ghost.x, s.analysis.ghost.z);
          c.game.setShot({ power: s.analysis.recommended.power });
          c.goal({ analysis: s.analysis, optional: true });
          c.done();
          c.refreshBody();
        },
      })),
      ...[0, 1, 2].map((q) => ({
        title: `Kiểm tra ${q + 1}/3: đoán độ dày`,
        body: () => [sp('Không có đường hướng dẫn. Nhìn vị trí các bi và <b>chọn độ dày</b> theo bạn. Sau khi chọn đúng, bạn mới được bắn.')],
        setup(c) {
          const pick = fracCuts[Math.floor(Math.random() * fracCuts.length)];
          const pockets = [2, 5, 0, 3];
          const s = cutShot(pockets[Math.floor(Math.random() * pockets.length)], pick[0]);
          c.layout(s.layout); c.camera('stand'); c.pocket(s.pocket); c.guide('off'); c.lock({ shoot: true });
          let tries = 0; let solved = false;
          const row = FRACTION_LABELS.map((l) => btn(l, () => {
            if (solved) return;
            tries++;
            if (l === s.analysis.fraction.label) {
              solved = true; c.lock({}); c.status(`Đúng! Đây là cú ${l} (góc cắt ≈ ${Math.round(s.analysis.cutAngleDeg)}°). Bây giờ hãy bắn vào lỗ.`, 'ok');
              c.markers(markersFor(s.analysis, { cueLine: true, extend: true })); c.game.setShot({ power: s.analysis.recommended.power });
              c.goal({ analysis: s.analysis });
            } else {
              c.status(`Chưa đúng${tries >= 2 ? ` — thực ra là ${s.analysis.fraction.label}. ${s.analysis.explanation[1]}` : ' — thử lại. Gợi ý: ước lượng phần bi cái chồng lên bi mục tiêu.'}`, 'bad');
              if (tries >= 2) c.markers(markersFor(s.analysis, { cueLine: true, extend: true }));
            }
          }, 'small'));
          c.buttons(row);
        },
      })),
      {
        title: 'Tóm tắt',
        body: () => [sp('Chỉ cần nhớ ba mốc: <b>1/2 bi = 30°</b>, <b>đầy bi = 0°</b>, <b>1/4 bi ≈ 49°</b>. Các độ dày khác ở giữa.'), sp('Khi nhìn bàn, hãy hỏi: "Bi cái chồng lên bi mục tiêu khoảng bao nhiêu?" — đó là điểm ngắm.')],
        setup(c) { c.layout(straightLayout); c.camera('stand'); },
      },
    ],
  },
  // ------------------------------------------------------------ 6 spin up/down
  {
    id: 'spinY', title: 'Áp phê lên / xuống', summary: 'Theo bi, kéo bi, đánh trơn; quy tắc 90° và 30°.',
    steps: [
      {
        title: 'Áp phê là gì?',
        body: () => [sp('Áp phê là <b>điểm đầu cơ chạm bi cái</b>. Trên bảng áp phê (bên cạnh): chạm <b>giữa</b> = đánh trơn; chạm <b>trên</b> = theo bi (follow); chạm <b>dưới</b> = kéo bi (draw).'),
          sp('Hãy kéo chấm lên xuống trên bảng áp phê để thử.')],
        setup(c) {
          c.layout(straightLayout); c.camera('stance'); c.pocket(1); c.guide('full');
          c.on('aim', (s) => { if (Math.abs(s.spinY) > 0.25) c.done('Bạn đã chỉnh áp phê. Bi cái sẽ phản ứng khác nhau sau khi chạm.'); });
        },
      },
      {
        title: 'Đánh trơn (stun): bi cái đứng lại',
        body: () => [sp('Chạm <b>giữa</b> bi cái ở cú thẳng: bi cái <b>dừng gần như tại chỗ</b> sau khi va chạm vì nó truyền hết sức cho bi mục tiêu.'), sp('Áp phê đã được khóa ở giữa. Hãy bắn bi vào lỗ.')],
        setup(c) {
          const a = analysisOf(straightLayout, 1, 1);
          c.layout(straightLayout); c.camera('stance'); c.pocket(1); c.guide('full'); c.game.setShot({ spinX: 0, spinY: 0, power: 2.5 }); c.lock({ spin: true });
          c.markers([{ kind: 'zone', x: a.ghost.x, z: a.ghost.z, r: 0.12, color: COL.zone }]);
          c.goal({ analysis: a, after: (ev) => `Bi cái dừng cách chỗ chạm ${cm(dist(ev.cueFinal, a.ghost))} cm.` });
        },
      },
      {
        title: 'Theo bi (follow): bi cái chạy tiếp',
        body: () => [sp('Chạm <b>phía trên</b> bi cái: bi cái xoay về phía trước, sau khi chạm bi mục tiêu nó <b>lăn tiếp theo hướng cũ</b>.'), sp('Vòng xanh là nơi bi cái nên đi tới. Coi chừng: bi theo quá xa có thể rơi xuống lỗ cùng bi mục tiêu.')],
        setup(c) {
          const a = analysisOf(straightLayout, 1, 1);
          const z = { x: a.ghost.x + a.dir.x * 0.3, z: a.ghost.z + a.dir.z * 0.3, r: 0.17 };
          c.layout(straightLayout); c.camera('stance'); c.pocket(1); c.guide('full'); c.game.setShot({ spinX: 0, spinY: 0.6, power: 2.5 }); c.lock({ spin: true });
          c.markers([{ kind: 'zone', ...z, color: COL.zone }]);
          c.goal({ analysis: a, after: (ev) => { const fw = (ev.cueFinal.x - a.ghost.x) * a.dir.x + (ev.cueFinal.z - a.ghost.z) * a.dir.z; return fw > 0.03 ? `Bi cái lăn tiếp ${cm(fw)} cm về phía trước.` : 'Bi cái không đi tiếp được nhiều (có thể thiếu lực hoặc đã rơi xuống lỗ).'; } });
        },
      },
      {
        title: 'Kéo bi (draw): bi cái lùi lại',
        body: () => [sp('Chạm <b>phía dưới</b> bi cái: bi xoay ngược, sau khi chạm bi mục tiêu nó <b>quay lùi lại</b>. Cần lực vừa đủ và bi cái nên gần bi mục tiêu.')],
        setup(c) {
          const a = analysisOf(straightLayout, 1, 1);
          c.layout(straightLayout); c.camera('stance'); c.pocket(1); c.guide('full'); c.game.setShot({ spinX: 0, spinY: -0.7, power: 3.5 }); c.lock({ spin: true });
          c.markers([{ kind: 'zone', x: a.ghost.x - a.dir.x * 0.25, z: a.ghost.z - a.dir.z * 0.25, r: 0.17, color: COL.zone }]);
          c.goal({ analysis: a, after: (ev) => { const fw = (ev.cueFinal.x - a.ghost.x) * a.dir.x + (ev.cueFinal.z - a.ghost.z) * a.dir.z; return fw < -0.03 ? `Bi cái lùi ${cm(-fw)} cm so với chỗ chạm.` : 'Bi cái chưa lùi; thử đánh mạnh hơn một chút.'; } });
        },
      },
      {
        title: 'Quy tắc 90° (đánh trơn)',
        body: () => [sp('Với cú xiên và bi cái <b>đánh trơn</b>, sau khi chạm nó đi theo <b>đường tiếp tuyến</b>: vuông góc 90° với hướng bi mục tiêu đi (đường cam).'), sp('Biết quy tắc này, bạn đoán trước được bi cái sẽ dừng ở đâu.')],
        setup(c) {
          const s = cutShot(5, 35);
          c.layout(s.layout); c.camera('top'); c.pocket(s.pocket); c.guide('full'); c.game.setShot({ spinX: 0, spinY: 0, power: s.analysis.recommended.power }); c.lock({ spin: true });
          c.markers(markersFor(s.analysis, { cueLine: true, tangent: true }));
          const a = s.analysis;
          c.goal({ analysis: a, after: (ev) => {
            const v = { x: ev.cueFinal.x - a.ghost.x, z: ev.cueFinal.z - a.ghost.z };
            if (Math.hypot(v.x, v.z) < 0.05) return 'Bi cái dừng gần chỗ chạm.';
            const ang = Math.acos(clamp((v.x * a.tangentDir.x + v.z * a.tangentDir.z) / Math.hypot(v.x, v.z), -1, 1)) / DEG;
            return `Bi cái đi lệch ${ang.toFixed(0)}° so với đường tiếp tuyến cam.`;
          } });
        },
      },
      {
        title: 'Quy tắc 30° (bi cái đang lăn)',
        body: () => [sp('Khi bi cái <b>đang lăn</b> (áp phê trên nhẹ), nó không đi theo tiếp tuyến mà <b>lệch khoảng 30°</b> khỏi đường bắn ban đầu (đường xanh dương), nằm giữa đường cũ và tiếp tuyến cam.')],
        setup(c) {
          const s = cutShot(2, 40);
          c.layout(s.layout); c.camera('top'); c.pocket(s.pocket); c.guide('full'); c.game.setShot({ spinX: 0, spinY: 0.5, power: s.analysis.recommended.power }); c.lock({ spin: true });
          const a = s.analysis;
          c.markers([...markersFor(a, { cueLine: true, tangent: true, roll: true }), { kind: 'line', from: a.ghost, to: { x: a.ghost.x + (a.ghost.x - a.cuePos.x) * 0.8, z: a.ghost.z + (a.ghost.z - a.cuePos.z) * 0.8 }, color: '#ffffff', dashed: true }]);
          c.goal({ analysis: a });
        },
      },
      {
        title: 'Bài tập vị trí bi cái',
        body: () => [sp('Vào bi <b>và</b> dừng bi cái trong vòng xanh. Dùng kiến thức tiếp tuyến ở trên.')],
        setup(c) {
          const g = generatePositionLayout('cut');
          c.layout(g.layout); c.camera('stance'); c.pocket(g.pocket); c.guide('full'); c.game.setShot({ power: g.analysis.recommended.power });
          c.markers([{ kind: 'zone', ...g.zone, color: COL.zone }, ...markersFor(g.analysis, { tangent: true, line: false, contact: false })]);
          c.goal({ analysis: g.analysis, zone: g.zone, optional: false });
        },
      },
      {
        title: 'Tóm tắt áp phê lên/xuống',
        body: () => [`<table class="tt-table"><tr><th>Áp phê</th><th>Bi cái sau khi chạm</th></tr><tr><td>Giữa</td><td>Dừng / tiếp tuyến 90°</td></tr><tr><td>Trên (follow)</td><td>Chạy tiếp; lăn lệch ~30°</td></tr><tr><td>Dưới (draw)</td><td>Lùi lại</td></tr></table>`],
        setup(c) { c.layout(straightLayout); c.camera('stand'); },
      },
    ],
  },
  // ------------------------------------------------------------ 7 side spin
  {
    id: 'spinX', title: 'Áp phê trái / phải', summary: 'Tác dụng lên băng; vì sao người mới nên hạn chế.',
    steps: [
      {
        title: 'Áp phê trái/phải là gì?',
        body: () => [sp('Chạm bi cái lệch sang <b>trái</b> hoặc <b>phải</b> tâm làm bi <b>xoay quanh trục thẳng đứng</b>. Nhìn từ phía sau cơ: chạm phải = áp phê phải.'),
          sp('Tác dụng chính: sau khi chạm <b>băng</b>, bi nảy lệch hướng. Tác dụng phụ: bi cái bị đẩy lệch nhẹ khỏi đường ngắm, ngược bên với áp phê (gọi là <i>squirt</i>), và bi mục tiêu cũng đi lệch chút ít.')],
        setup(c) { c.layout([{ id: 0, x: -0.8, z: 0.3 }]); c.camera('top'); },
      },
      {
        title: 'Thí nghiệm 1: không áp phê',
        body: () => [sp('Bắn bi cái vào băng trên, áp phê giữa. Quan sát đường đi và chỗ dừng (đường dự đoán hiện sẵn).')],
        setup(c) { sideExp(c, 0, 'base'); },
      },
      {
        title: 'Thí nghiệm 2: áp phê phải',
        body: () => [sp('Cùng hướng bắn, cùng lực, nhưng áp phê <b>phải</b>. Sau khi chạm băng, bi lệch hướng khác hẳn.')],
        setup(c) { sideExp(c, 0.7, 'right'); },
      },
      {
        title: 'Thí nghiệm 3: áp phê trái',
        body: () => [sp('Giờ áp phê <b>trái</b>. Bi lệch sang phía ngược lại so với áp phê phải.')],
        setup(c) { sideExp(c, -0.7, 'left'); },
      },
      {
        title: 'Khi nào dùng? (hiếm!)',
        body: () => [sp('<b>Người mới nên tránh áp phê trái/phải.</b> Nó làm hướng bắn khó đoán (squirt), cú bi khó đoán hơn nhiều, và đường bi cái sau băng khó tính.'),
          sp('Chỉ dùng khi: (1) tránh hỏng bi cái ở sát lỗ, (2) đi bi cái đến vị trí đặc biệt, (3) thoát thế bị chặn. Còn lại, tập <b>50 cú liên tiếp không áp phê</b> trước.')],
        setup(c) { c.layout(straightLayout); c.camera('stand'); },
      },
    ],
  },
  // ------------------------------------------------------------ 8 routine
  {
    id: 'routine', title: 'Quy trình một cú đánh & đọc bàn', summary: 'Ghép tất cả: đứng, chọn, ngắm, xuống bộ, bắn, giữ tư thế.',
    steps: [
      {
        title: 'Quy trình 7 bước',
        body: () => [`<ol style="margin:6px 0;padding-left:20px"><li><b>Đứng sau đường bắn</b> (góc nhìn 1).</li><li><b>Chọn bi & lỗ</b>: cú dễ nhất trước.</li><li><b>Tìm điểm chạm</b> / bi ma.</li><li><b>Xuống bộ</b> ${KT('(phím 2)', '(nút Xuống bộ)')}.</li><li><b>Ngắm</b> kỹ, tập cơ 2–3 lần.</li><li><b>Bắn êm</b>: kéo chậm, đẩy suốt.</li><li><b>Giữ tư thế</b> 1–2 giây.</li></ol>`, sp('Lặp lại đúng quy trình mỗi cú: đó là cách để cú đánh đều tay.')],
        setup(c) { c.layout(straightLayout); c.camera('stand'); },
      },
      {
        title: 'Đọc bàn: chọn cú dễ nhất',
        body: () => [sp('Cú dễ: <b>góc nhỏ</b> (gần đầy bi), <b>gần</b>, <b>không bị chắn</b>, bi vào lỗ gần thẳng. Trên bàn có ba bi mục tiêu: <b>bi số 1</b> (vòng vàng), <b>bi số 2</b> (vòng xanh lá), <b>bi số 3</b> (vòng xanh dương). Chọn bi theo bạn là dễ nhất.')],
        setup(c) {
          const L = [{ id: 0, x: -0.8, z: 0.25 }, { id: 1, x: 0.55, z: -0.35 }, { id: 2, x: -0.1, z: 0.3 }, { id: 3, x: -0.45, z: -0.25 }, { id: 4, x: -0.35, z: -0.05 }];
          c.layout(L); c.camera('stand'); c.guide('off');
          const balls = layoutToBalls(L);
          const top = bestShots(balls, { legalIds: [1, 2, 3] });
          const best = top.length ? top[0] : null;
          const tag = { 1: COL.contact, 2: COL.obj, 3: COL.roll };
          c.markers([1, 2, 3].map((id) => { const b = L.find((x) => x.id === id); return { kind: 'zone', x: b.x, z: b.z, r: 0.055, color: tag[id] }; }));
          c.buttons([1, 2, 3].map((id) => { const bt = btn(`Bi số ${id}`, () => {
            if (!best) return c.done();
            if (id === best.targetId) {
              c.status(`Đúng! ${best.explanation[0]} ${best.explanation[1]}`, 'ok');
              c.markers([...markersFor(best, { cueLine: true }), { kind: 'zone', x: best.cueAfterPoint.x, z: best.cueAfterPoint.z, r: 0.25, color: COL.zone }]);
              c.highlight(best.targetId); c.pocket(best.pocket); c.done('Vòng xanh lớn: nơi bi cái sẽ dừng quanh đó.');
            } else c.status('Chưa phải dễ nhất. Hãy so sánh góc cắt, khoảng cách và xem có bị bi nào chắn không.', 'bad');
          }, 'small'); bt.style.borderLeft = `5px solid ${tag[id]}`; return bt; }));
        },
      },
      {
        title: 'Nghĩ trước vị trí bi cái',
        body: () => [sp('Người giỏi không chỉ nghĩ cú này mà còn nghĩ <b>bi cái sẽ dừng ở đâu</b> cho cú sau. Với cú xiên, bi cái đi theo tiếp tuyến (đánh trơn) hoặc lệch ~30° (đang lăn).'),
          sp('Vòng xanh là chỗ bi cái dừng dự kiến. Dùng <b>lực vừa phải</b> để bi cái không chạy lung tung.')],
        setup(c) {
          const s = cutShot(2, 35);
          c.layout(s.layout); c.camera('top'); c.pocket(s.pocket);
          c.markers([...markersFor(s.analysis, { cueLine: true, tangent: true }), { kind: 'zone', x: s.analysis.cueAfterPoint.x, z: s.analysis.cueAfterPoint.z, r: 0.25, color: COL.zone }]);
        },
      },
      {
        title: 'Thực hành: đứng quan sát (bước 1–3)',
        body: () => [sp('Đang ở góc <b>Đứng nhìn</b>. Chọn bi, tìm điểm chạm, nhờ nút để hiện bi ma khi cần.')],
        setup(c) {
          const s = cutShot(5, 25);
          c.layout(s.layout); c.camera('stand'); c.pocket(s.pocket); c.guide('off');
          c.buttons([btn('Hiện bi ma', () => c.markers(markersFor(s.analysis, { cueLine: true, extend: true })), 'small')]);
          c.done();
        },
      },
      {
        title: 'Xuống bộ (bước 4)',
        body: () => [sp(KT('Bấm phím <b>2</b> để xuống bộ.', 'Bấm nút <b>Xuống bộ</b>.'))],
        setup(c) {
          const s = cutShot(5, 25);
          c.layout(s.layout); c.camera('stand'); c.pocket(s.pocket); c.guide('off');
          c.buttons([btn(KT('Xuống bộ (2)', 'Xuống bộ'), () => c.game.setCameraMode('stance'), 'small')]); c.waitCamera('stance');
        },
      },
      {
        title: 'Ngắm và bắn êm (bước 5–6)',
        body: () => [sp('Đã xuống bộ. Ngắm vào bi ma, tập cơ vài lần, ' + KT('kéo chậm bằng Space rồi thả', 'nhấn giữ nút BẮN kéo chậm rồi thả') + '. Vào lỗ đã!')],
        setup(c) {
          const s = cutShot(5, 25);
          c.layout(s.layout); c.camera('stance'); c.pocket(s.pocket); c.guide('off'); c.game.setShot({ power: s.analysis.recommended.power });
          c.buttons([btn('Hiện bi ma', () => c.markers(markersFor(s.analysis, { cueLine: true, extend: true })), 'small')]);
          c.goal({ analysis: s.analysis });
        },
      },
      {
        title: 'Giữ tư thế (bước 7) & tiếp theo',
        body: () => [sp('Sau cú đánh, <b>giữ yên</b> 1–2 giây. Rồi đứng dậy, nhìn bàn, bắt đầu lại từ bước 1.'),
          sp('Bước kế: dùng <b>Gợi ý cú đánh</b> để so ý của bạn với huấn luyện viên, rồi vào <b>Luyện tập</b> để giảm dần hướng dẫn.')],
        setup(c) { c.layout(straightLayout); c.camera('stand'); },
      },
    ],
  },
];
const fracState = {};
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// ============================================================ extra diagrams (own viewBox)
const SVGW = (vb, inner) => `<svg viewBox="${vb}" role="img" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;
ILL.bank = () => SVGW('0 0 320 230', `
  <rect x="20" y="0" width="280" height="100" fill="none" stroke="#36434d" stroke-dasharray="4 4"/>
  <rect x="20" y="100" width="280" height="120" fill="#1d5a43" stroke="#2f7d5b"/>
  <line x1="20" y1="100" x2="300" y2="100" stroke="#8b5a2b" stroke-width="6"/>
  <circle cx="20" cy="220" r="11" fill="#0b0b0b" stroke="#ffd23f" stroke-width="2"/>
  <circle cx="20" cy="2" r="11" fill="none" stroke="#ffd23f" stroke-width="2" stroke-dasharray="3 3"/>
  <circle cx="210" cy="170" r="10" fill="#e8c23a" stroke="#222"/>
  <path d="M210 170 L147 100 L20 220" fill="none" stroke="#4fd1a5" stroke-width="2.5"/>
  <path d="M210 170 L20 2" fill="none" stroke="#ffd23f" stroke-width="2" stroke-dasharray="6 4"/>
  <circle cx="147" cy="100" r="4" fill="#ffd23f"/>`);
ILL.combo = () => SVGW('0 0 320 170', `
  <rect x="10" y="10" width="300" height="150" rx="6" fill="#1d5a43" stroke="#2f7d5b"/>
  <circle cx="300" cy="10" r="12" fill="#0b0b0b" stroke="#ffd23f" stroke-width="2"/>
  <circle cx="230" cy="62" r="10" fill="#d33" stroke="#222"/><circle cx="214" cy="80" r="10" fill="none" stroke="#fff" stroke-dasharray="3 3"/>
  <circle cx="150" cy="118" r="10" fill="#e8c23a" stroke="#222"/><circle cx="132" cy="134" r="10" fill="none" stroke="#fff" stroke-dasharray="3 3"/>
  <circle cx="60" cy="146" r="10" fill="#f4f4f0" stroke="#999"/>
  <path d="M230 62 L298 12" stroke="#4fd1a5" stroke-width="2.5"/><path d="M150 118 L214 80" stroke="#4fd1a5" stroke-width="2.5"/><path d="M60 146 L132 134" stroke="#fff" stroke-width="2" stroke-dasharray="5 4"/>`);
ILL.pattern = () => SVGW('0 0 320 170', `
  <rect x="10" y="10" width="300" height="150" rx="6" fill="#1d5a43" stroke="#2f7d5b"/>
  <circle cx="14" cy="14" r="11" fill="#0b0b0b"/><circle cx="306" cy="14" r="11" fill="#0b0b0b"/><circle cx="14" cy="156" r="11" fill="#0b0b0b"/><circle cx="306" cy="156" r="11" fill="#0b0b0b"/>
  <circle cx="60" cy="110" r="8" fill="#f4f4f0"/>
  <circle cx="130" cy="60" r="9" fill="#e8c23a" stroke="#222"/><text x="127" y="64" font-size="10" fill="#111">1</text>
  <circle cx="210" cy="100" r="9" fill="#2a6fd1" stroke="#222"/><text x="207" y="104" font-size="10" fill="#fff">2</text>
  <circle cx="260" cy="50" r="9" fill="#d33" stroke="#222"/><text x="257" y="54" font-size="10" fill="#fff">3</text>
  <circle cx="165" cy="88" r="20" fill="rgba(79,209,165,.2)" stroke="#4fd1a5" stroke-dasharray="4 3"/><circle cx="245" cy="75" r="18" fill="rgba(79,209,165,.2)" stroke="#4fd1a5" stroke-dasharray="4 3"/>
  <path d="M130 60 L14 14" stroke="#ffd23f" stroke-width="2"/><path d="M60 110 L125 66" stroke="#fff" stroke-width="2" stroke-dasharray="5 4"/><path d="M130 62 Q150 80 165 88" stroke="#4fd1a5" stroke-width="2" fill="none"/>
  <path d="M210 100 L306 156" stroke="#ffd23f" stroke-width="2"/><path d="M165 88 L205 100" stroke="#fff" stroke-width="2" stroke-dasharray="5 4"/>`);

// ---- position diagram (a "puzzle card" drawn in the panel; the 3D table stays free of guides)
const BALL_COL = ['#f4f4f0', '#e8c23a', '#2a6fd1', '#d33', '#6a3aa8', '#e87a2b', '#2a8a4a', '#8a2a2a', '#222', '#e8c23a'];
function miniTable(pos, opts = {}) {
  const s = 125, ox = 8, oy = 8, W = TABLE.L * s, H = TABLE.W * s;
  const X = (x) => (ox + (x + TABLE.L / 2) * s).toFixed(1), Z = (z) => (oy + (z + TABLE.W / 2) * s).toFixed(1);
  let g = `<rect x="${ox}" y="${oy}" width="${W}" height="${H}" rx="4" fill="#1d5a43" stroke="#6b4423" stroke-width="5"/>`;
  TABLE.pockets.forEach((p, i) => {
    const cx = X(clamp(p.x, -TABLE.L / 2, TABLE.L / 2)), cy = Z(clamp(p.z, -TABLE.W / 2, TABLE.W / 2));
    g += `<circle cx="${cx}" cy="${cy}" r="${i === pos.pocket ? 9 : 7}" fill="#0b0b0b" stroke="${i === pos.pocket ? '#ffd23f' : '#222'}" stroke-width="2"/>`;
  });
  if (pos.zone) g += `<circle cx="${X(pos.zone.x)}" cy="${Z(pos.zone.z)}" r="${(pos.zone.r * s).toFixed(1)}" fill="rgba(79,209,165,.22)" stroke="#4fd1a5" stroke-dasharray="4 3" stroke-width="1.5"/>`;
  const t = pos.targetId != null ? pos.layout.find((b) => b.id === pos.targetId) : null;
  if (t && pos.pocket != null && opts.arrow !== false) {
    const p = TABLE.pockets[pos.pocket];
    g += `<line x1="${X(t.x)}" y1="${Z(t.z)}" x2="${X(clamp(p.x, -TABLE.L / 2, TABLE.L / 2))}" y2="${Z(clamp(p.z, -TABLE.W / 2, TABLE.W / 2))}" stroke="#ffd23f" stroke-width="1.5" stroke-dasharray="5 4"/>`;
  }
  for (const b of pos.layout) {
    const isT = b.id === pos.targetId;
    g += `<circle cx="${X(b.x)}" cy="${Z(b.z)}" r="${isT ? 7 : 6}" fill="${BALL_COL[b.id % BALL_COL.length]}" stroke="${isT ? '#ffd23f' : '#333'}" stroke-width="${isT ? 2 : 1}"/>`;
    if (b.id) g += `<text x="${(+X(b.x) - 3).toFixed(1)}" y="${(+Z(b.z) + 3.5).toFixed(1)}" font-size="9" fill="${b.id === 1 || b.id === 9 ? '#111' : '#fff'}">${b.id}</text>`;
  }
  return SVGW(`0 0 ${W + 16} ${H + 16}`, g);
}
function spinDiagram(sx, sy) {
  const c = 60, r = 46;
  return SVGW('-24 0 168 130', `
    <circle cx="${c}" cy="${c + 4}" r="${r}" fill="#f4f4f0" stroke="#999"/>
    <line x1="${c - r}" y1="${c + 4}" x2="${c + r}" y2="${c + 4}" stroke="#bbb"/><line x1="${c}" y1="${c + 4 - r}" x2="${c}" y2="${c + 4 + r}" stroke="#bbb"/>
    <circle cx="${c + sx * r * 0.8}" cy="${c + 4 - sy * r * 0.8}" r="6" fill="#d33" stroke="#600"/>
    <text x="${c - 12}" y="10" font-size="9" fill="#8a97a0">Trên</text><text x="${c - 12}" y="128" font-size="9" fill="#8a97a0">Dưới</text>
    <text x="-12" y="${c + 7}" font-size="9" fill="#8a97a0">Trái</text><text x="124" y="${c + 7}" font-size="9" fill="#8a97a0">Phải</text>`);
}
const starStr = (n) => '★'.repeat(n) + '☆'.repeat(3 - n);
const solCache = new Map();
function solOf(pos) { if (!solCache.has(pos.id)) solCache.set(pos.id, solutionFor(pos)); return solCache.get(pos.id); }
/** Counts the rails the cue ball touches before its first ball, from the events of the running stroke. */
function railCounter(session) {
  let n = 0, met = false;
  session.on('shoot', () => { n = 0; met = false; });
  session.on('physics', (e) => { if (!e) return; if (e.type === 'ball' && (e.a === 0 || e.b === 0)) met = true; else if (e.type === 'cushion' && e.a === 0 && !met) n++; });
  return () => n;
}
const potOk = (pos, ev, railHit) => (pos.level !== 'jump' || ev.firstContact?.ballId === pos.targetId) && (!pos.railFirst || ev.railsBefore >= pos.railFirst) && (pos.targetId == null || ev.pocketed.some((p) => p.id === pos.targetId && p.pocket === pos.pocket))
  && (!pos.zone || dist(ev.cueFinal, pos.zone) <= pos.zone.r) && !ev.scratch && (!pos.needRail || railHit);

// ============================================================ lessons 9-12
const bankPos = () => positionById('bank-1');
function posStep(c, pos) {
  const sol = solOf(pos);
  c.layout(pos.layout); c.camera('stance'); if (pos.pocket != null) c.pocket(pos.pocket); c.guide('full');
  const m = [];
  if (pos.kind === 'bank') {
    const T = pos.layout.find((b) => b.id === pos.targetId); const P = TABLE.pockets[pos.pocket];
    const hz = TABLE.W / 2 - BALL_RR; const Pm = { x: P.x, z: pos.bankRail === 'N' ? -2 * hz - P.z : 2 * hz - P.z }; const t = (-hz * (pos.bankRail === 'N' ? 1 : -1) - T.z) / (Pm.z - T.z);
    const rp = { x: T.x + (Pm.x - T.x) * t, z: pos.bankRail === 'N' ? -hz : hz };
    m.push({ kind: 'line', from: T, to: rp, color: '#54a0ff', dashed: true }, { kind: 'line', from: rp, to: { x: P.x, z: P.z }, color: '#54a0ff', dashed: true }, { kind: 'point', x: rp.x, z: rp.z, color: COL.contact });
  }
  if (pos.zone) m.push({ kind: 'zone', ...pos.zone, color: COL.zone });
  if (pos.railFirst && sol && sol.result.res) for (const p of railsBefore(sol.result.res)) m.push({ kind: 'point', x: p.x, z: p.z, color: COL.contact });
  c.markers(m);
  if (sol) c.buttons([btn('Ngắm giúp tôi', () => c.game.setShot({ ...sol.shot }), 'small')]);
  c.goalPos(pos, sol);
}
/** The technique shown on the table: the path of the cue ball, and the stroke itself as often as wanted. */
function demoStep(c, pos) {
  const sol = solOf(pos);
  c.layout(pos.layout); c.camera('top'); c.pocket(pos.pocket); c.guide('full'); c.lock({ aim: true, spin: true, power: true, shoot: true });
  if (!sol) return;
  c.game.setShot({ ...sol.shot });
  const rails = pos.railFirst && sol.result.res ? railsBefore(sol.result.res) : [];
  const marks = [...rails.map((p) => ({ kind: 'point', x: p.x, z: p.z, color: COL.contact })), ...(pos.zone ? [{ kind: 'zone', ...pos.zone, color: COL.zone }] : [])];
  c.markers(marks);
  const show = btn('Xem đánh mẫu', () => { show.disabled = true; c.layout(pos.layout); c.refresh(); if (c.game.demoShot({ ...sol.shot }) === false) show.disabled = false; }, 'small');
  c.listen('demoDone', () => { show.disabled = false; c.game.setShot({ ...sol.shot }); c.refresh(); });
  c.buttons([show]);
}
const EXTRA_LESSONS = [
  {
    id: 'bank', title: 'Bắt băng & đường đi qua băng', summary: 'Phương pháp "soi gương" để đánh bi chạm băng rồi vào lỗ.',
    steps: [
      {
        title: 'Bi nảy khỏi băng như ánh sáng vào gương',
        fig: () => ILL.bank(),
        legend: () => [['good', 'Đường xanh: bi đi tới băng rồi nảy sang lỗ.'], ['', 'Đường vàng nét đứt: nếu "gập" bàn qua băng, lỗ có một <b>ảnh đối xứng</b>; bi đi thẳng tới ảnh đó.'], ['', 'Góc tới ≈ góc phản xạ (khi không áp phê, lực vừa).']],
        body: () => [sp('Bắt băng nghĩa là đánh bi mục tiêu chạm <b>băng</b> trước khi vào lỗ. Cách dễ nhất: <b>soi gương</b>. Tưởng tượng bàn được lật qua băng, lỗ đối xứng nằm ngoài bàn.')],
        setup(c) { c.layout(straightLayout); c.camera('top'); },
      },
      {
        title: 'Ba bước soi gương',
        body: () => [sp('<b>1.</b> Chọn băng mà bi sẽ chạm (băng trên hoặc dưới).'), sp('<b>2.</b> Tìm ảnh đối xứng của lỗ qua băng đó.'), sp('<b>3.</b> Nối bi mục tiêu với ảnh ấy: chỗ cắt qua băng là <b>điểm chạm băng</b>. Rồi tìm bi ma cho đường bi mục tiêu → điểm chạm băng như một cú thường.'), sp('Bi đi dài hơn, nên sai số hướng càng nhân lên: bắt băng khó hơn cú thường.')],
        setup(c) { c.layout(straightLayout); c.camera('top'); },
      },
      {
        title: 'Thử bắt băng đầu tiên',
        body: () => [sp('Đường xanh dương cho thấy bi mục tiêu đi tới băng rồi vào lỗ. Bấm "Ngắm giúp tôi" rồi bắn bằng lực vừa; sau đó thử tự ngắm.')],
        setup(c) { posStep(c, bankPos()); },
      },
      {
        title: 'Điều gì làm bi lệch?',
        body: () => [sp('<b>Lực</b>: đánh mạnh làm băng "nén" nhiều hơn và góc nảy hơi dài ra; đánh nhẹ thì góc ngắn lại.'), sp('<b>Áp phê trái/phải</b>: làm góc nảy đổi (bài Áp phê trái/phải): người mới nên tránh.'), sp('<b>Mặt nỉ ướt/bẩn</b> cũng đổi góc. Hãy luôn thử một cú trước khi vào thế quan trọng.')],
        setup(c) { c.layout(straightLayout); c.camera('stand'); },
      },
      {
        title: 'Bắt băng thứ hai',
        body: () => [sp('Cùng ý tưởng, lỗ khác. Hãy tự soi gương rồi bắn.')],
        setup(c) { posStep(c, positionById('bank-2')); },
      },
      {
        title: 'Kim cương trên băng',
        body: () => [sp('Trên băng có các chấm "kim cương" chia băng thành các phần đều nhau. Người chơi chuyên dùng chúng để <b>đếm</b> điểm chạm băng.'), sp('Người mới chưa cần hệ thống đếm. Cứ <b>soi gương</b> rồi dùng kim cương làm mốc để nhớ điểm chạm băng.'), sp('Tiếp theo: bi kết hợp, dùng hai bi ma liên tiếp.')],
        setup(c) { c.layout(straightLayout); c.camera('top'); },
      },
    ],
  },
  {
    id: 'combo', title: 'Bi kết hợp & bi chạm', summary: 'Dùng một bi đẩy bi khác vào lỗ; bi dính nhau.',
    steps: [
      {
        title: 'Bi kết hợp là gì?',
        fig: () => ILL.combo(),
        legend: () => [['', 'Bi cái → bi A → bi B → lỗ.'], ['good', 'Tìm <b>bi ma của B</b> (nơi A phải đến), rồi tìm <b>bi ma của A</b> trên đường tới đó.']],
        body: () => [sp('Khi bi cái không đánh trực tiếp được bi mục tiêu B (bị chắn), bạn dùng bi A làm "người đưa tin": bi cái đánh A, A đẩy B vào lỗ.')],
        setup(c) { c.layout(straightLayout); c.camera('top'); },
      },
      {
        title: 'Hai lần bi ma',
        body: () => [sp('Hai chấm trắng: bi ma của B (trên đường B → lỗ) và bi ma của A (trên đường A → bi ma của B). Ngắm tâm bi cái vào bi ma của A.')],
        setup(c) {
          const p = positionById('combo-1'); const sol = solOf(p);
          c.layout(p.layout); c.camera('top'); c.pocket(p.pocket); c.guide('off');
          const a = analyzeShot(layoutToBalls(p.layout), 3, p.pocket, { refine: false });
          const ref = sol && positionReference(p, sol);
          c.markers([{ kind: 'ghost', x: a.ghost.x, z: a.ghost.z }, ...(ref ? [{ kind: 'ghost', x: ref.ghost.x, z: ref.ghost.z }] : []), { kind: 'line', from: a.objPos, to: a.pocketTarget, color: COL.obj, dashed: false }]);
        },
      },
      {
        title: 'Bắn cú kết hợp',
        body: () => [sp('Bi số 3 vào lỗ góc dưới-phải. Lỗi nhỏ ở bi cái bị khuếch đại hai lần: ngắm thật kỹ.')],
        setup(c) { posStep(c, positionById('combo-1')); },
      },
      {
        title: 'Bi dính nhau',
        body: () => [sp('Hai bi chạm sát nhau trên đường tới lỗ: đánh bi trước <b>dọc theo đường nối hai bi</b>. Bi sau đi theo đường nối hai tâm.'), sp('Nếu đánh lệch, bi sau sẽ bị "ném" (throw) lệch khỏi hướng mong muốn.')],
        setup(c) { posStep(c, positionById('frozen')); },
      },
      {
        title: 'Tóm tắt',
        body: () => [sp('Kết hợp = hai bi ma nối tiếp. Chỉ dùng khi không còn cú trực tiếp tốt hơn.'), sp('Nhớ: nếu cú kết hợp chỉ vừa vặn, hãy nghĩ tới cú <b>phòng thủ</b> thay vì liều.')],
        setup(c) { c.layout(straightLayout); c.camera('stand'); },
      },
    ],
  },
  {
    id: 'pattern', title: 'Đọc bàn & chơi vị trí', summary: 'Lập kế hoạch 2–3 bi trước, đưa bi cái vào vùng dễ.',
    steps: [
      {
        title: 'Nghĩ trước ba bi',
        fig: () => ILL.pattern(),
        legend: () => [['', 'Vòng xanh: vùng bi cái nên dừng để cú sau dễ.'], ['good', 'Mỗi cú có hai mục tiêu: <b>vào bi</b> và <b>đưa bi cái đến chỗ tốt</b>.']],
        body: () => [sp('Người chơi giỏi nhìn bàn như đọc câu: bi 1 → bi 2 → bi 3. Họ luôn hỏi "sau cú này, bi cái ở đâu thì cú sau dễ?"')],
        setup(c) { c.layout(straightLayout); c.camera('top'); },
      },
      {
        title: 'Nguyên tắc chọn vùng đứng',
        body: () => [sp('<b>1.</b> Đưa bi cái về phía <b>có bi dễ</b> tiếp theo (góc nhỏ).'), sp('<b>2.</b> Tránh để bi cái sát băng hoặc sau bi khác.'), sp('<b>3.</b> Ưu tiên cú đánh lực nhẹ: bi cái dừng gần chỗ va chạm, ít lỗi.'), sp('<b>4.</b> Thà vào bi dễ rồi đứng đẹp, hơn vào bi khó mà đứng xấu.')],
        setup(c) { c.layout(straightLayout); c.camera('stand'); },
      },
      {
        title: 'Lập kế hoạch cho thế này',
        body: () => [sp('Trên bàn có ba bi. Chọn bi nào đánh <b>trước</b>.')],
        setup(c) {
          const L = [{ id: 0, x: -0.8, z: 0.2 }, { id: 1, x: -0.05, z: -0.3 }, { id: 2, x: 0.45, z: 0.25 }, { id: 3, x: 0.9, z: -0.35 }];
          c.layout(L); c.camera('stand'); c.guide('off');
          const plan = planPattern(L);
          c.markers([]);
          c.buttons([1, 2, 3].map((id) => btn(`Bi ${id}`, () => {
            if (plan.length && id === plan[0].targetId) {
              c.status([`Đúng! Thứ tự gợi ý: ${plan.map((a) => ballNameVi(a.targetId)).join(' → ')}.`, ...plan[0].explanation.slice(0, 2)], 'ok');
              c.highlight(plan[0].targetId);
              c.markers(plan.map((a) => ({ kind: 'zone', x: a.cueAfterPoint.x, z: a.cueAfterPoint.z, r: 0.2, color: COL.zone })));
              c.done();
            } else c.status('Chưa phải bi nên đánh đầu. Hãy chọn cú dễ nhất, và để bi cái đứng gần bi dễ tiếp theo.', 'bad');
          }, 'small')));
        },
      },
      {
        title: 'Chơi cú đầu và đưa bi cái vào vùng',
        body: () => [sp('Giờ đánh bi đầu tiên và để bi cái dừng trong vòng xanh.')],
        setup(c) {
          const L = [{ id: 0, x: -0.8, z: 0.2 }, { id: 1, x: -0.05, z: -0.3 }, { id: 2, x: 0.45, z: 0.25 }, { id: 3, x: 0.9, z: -0.35 }];
          const plan = planPattern(L); const a = plan[0] || analysisOf(L, 1, 2);
          const zone = { x: a.cueAfterPoint.x, z: a.cueAfterPoint.z, r: 0.28 };
          c.layout(L); c.camera('stance'); c.pocket(a.pocket); c.guide('ghost'); c.game.setShot({ power: a.recommended.power, spinY: a.recommended.spinY });
          c.markers([{ kind: 'zone', ...zone, color: COL.zone }]);
          c.goal({ analysis: a, zone });
        },
      },
      {
        title: 'Tóm tắt',
        body: () => [sp('Đọc bàn: <b>thứ tự</b> bi + <b>vùng dừng</b> của bi cái. Tập thường xuyên ở phần <b>Luyện thế bi</b>.')],
        setup(c) { c.layout(straightLayout); c.camera('stand'); },
      },
    ],
  },
  {
    id: 'mind', title: 'Tâm lý & kế hoạch luyện tập', summary: 'Giữ bình tĩnh, luyện có chủ đích, lịch tuần.', steps: [
      {
        title: 'Tâm lý trước cú đánh',
        body: () => [sp('Cú đánh tốt đến từ <b>quyết định rõ</b> trước khi xuống bộ. Khi đã xuống bộ, không đổi ý: nếu còn nghi ngờ, đứng dậy và bắt đầu lại.'), sp('Thở ra chậm một nhịp khi xuống bộ. Mắt nhìn điểm chạm lần cuối rồi nhìn bi mục tiêu khi bắn.')],
        setup(c) { c.layout(straightLayout); c.camera('stand'); },
      },
      {
        title: 'Chấp nhận sai và quy tắc 3 cú',
        body: () => [sp('Ai cũng trượt. Điều quan trọng là <b>học từ lần trượt</b>: dày hay mỏng, lực mạnh hay nhẹ.'), sp('Quy tắc 3 cú: nếu trượt ba lần liên tiếp, nghỉ 1 phút, quay lại quy trình, hoặc đổi sang thế dễ hơn. Đừng "đánh trả" bằng cú mạnh hơn.')],
        setup(c) { c.layout(straightLayout); c.camera('stand'); },
      },
      {
        title: 'Luyện có chủ đích',
        body: () => [sp('Mỗi buổi chọn <b>một</b> kỹ năng. Ghi lại số cú vào / tổng số cú. Khi đạt 70%, tăng độ khó (xa hơn, mỏng hơn, bớt hướng dẫn).'), sp('Dùng <b>Bài tập nhìn</b> để rèn mắt và <b>Luyện thế bi</b> để rèn tay: nhìn đúng trước, rồi đánh đúng.')],
        setup(c) { c.layout(straightLayout); c.camera('stand'); },
      },
      {
        title: 'Lịch luyện một tuần (30–45 phút/buổi)',
        body: () => [`<table class="tt-table"><tr><th>Ngày</th><th>Nội dung</th></tr>
          <tr><td>T2</td><td>Tư thế & cầm cơ (bài 2) + 20 cú thẳng</td></tr>
          <tr><td>T3</td><td>Bài tập nhìn: Đặt bi ma, Điểm chạm</td></tr>
          <tr><td>T4</td><td>Luyện thế bi: Cơ bản</td></tr>
          <tr><td>T5</td><td>Bài tập nhìn: Độ dày, Góc cắt</td></tr>
          <tr><td>T6</td><td>Luyện thế bi: Trung bình (kéo/theo/dừng)</td></tr>
          <tr><td>T7</td><td>Bắt băng & kết hợp (bài 9–10)</td></tr>
          <tr><td>CN</td><td>Chơi thật, đọc bàn (bài 11); nhìn lại tiến độ</td></tr></table>`],
        setup(c) { c.layout(straightLayout); c.camera('stand'); },
      },
      {
        title: 'Kế hoạch của bạn',
        body: () => [sp('Tích những mục bạn cam kết làm tuần này.')],
        setup(c) { c.layout(straightLayout); c.camera('stand'); c.planList(); },
      },
    ],
  },
  // ------------------------------------------------------------ advanced: one technique per lesson, each ends in positions of its own
  {
    id: 'kick', title: 'À băng: chạm băng trước, chạm bi sau', summary: 'Bi mục tiêu bị chắn? Cho bi cái đi vòng qua băng, một băng rồi hai băng.',
    steps: [
      {
        title: 'Khi nào cần à băng?',
        body: () => [sp('Bi mục tiêu bị bi khác chắn, hoặc nằm sát băng khó đánh thẳng. Lúc đó bi cái <b>chạm băng trước</b> rồi mới chạm bi.'), sp('Khác với bắt băng: ở bắt băng, <b>bi mục tiêu</b> chạm băng. Ở à băng, <b>bi cái</b> chạm băng.'), sp('Trên bàn, đường mẫu đi vòng qua bi số 8. Các chấm vàng là chỗ bi cái chạm băng.')],
        setup(c) { demoStep(c, positionById('kick-1')); },
      },
      {
        title: 'Soi gương cho bi cái',
        body: () => [sp('<b>1.</b> Tưởng tượng băng là tấm gương, bi mục tiêu có một ảnh ở phía bên kia.'), sp('<b>2.</b> Ngắm bi cái thẳng vào ảnh đó. Chỗ đường ngắm cắt băng là điểm cần chạm.'), sp('<b>3.</b> Đánh <b>giữa bi</b>, lực vừa. Áp phê ngang và lực mạnh đều làm góc bật khác đi.'), sp('Lưu ý: tâm bi chỉ tới cách băng nửa viên bi, nên hãy soi gương qua đường đó chứ không phải mép băng.')],
        setup(c) { demoStep(c, positionById('kick-2')); },
      },
      {
        title: 'Tự đánh: à một băng',
        body: () => [sp('Bi số 1 treo ở lỗ góc nên bạn có khá nhiều chỗ sai. Bấm "Ngắm giúp tôi" nếu muốn xem hướng mẫu.')],
        setup(c) { posStep(c, positionById('kick-1')); },
      },
      {
        title: 'À băng vào lỗ giữa',
        body: () => [sp('Băng nằm ở phía đối diện. Điểm chạm băng ở khoảng giữa bi cái và bi mục tiêu, tính theo chiều dài bàn.')],
        setup(c) { posStep(c, positionById('kick-2')); },
      },
      {
        title: 'À hai băng',
        body: () => [sp('Chạm hai băng kề nhau, bi cái quay về <b>gần song song</b> với đường đi ban đầu.'), sp('Cách tìm: vẽ đường về từ góc tới bi mục tiêu, rồi dời song song để có hướng đánh.')],
        setup(c) { posStep(c, positionById('kick-3')); },
      },
    ],
  },
  {
    id: 'retro', title: 'Trô: kéo bi cái lùi về', summary: 'Trô ngắn, trô dài và trô xiên: chạm thấp, đẩy suốt, giữ cơ ngang.',
    steps: [
      {
        title: 'Vì sao bi cái lùi được?',
        fig: () => spinDiagram(0, -0.6),
        body: () => [sp('Đầu cơ chạm <b>dưới tâm</b> làm bi cái xoáy ngược trong lúc vẫn trượt tới. Chạm bi mục tiêu, nó mất tốc độ tới nhưng <b>còn xoáy</b>, thế là lùi lại.'), sp('Mặt nỉ ăn dần xoáy trên đường đi. Bi cái càng xa bi mục tiêu thì càng phải chạm thấp hoặc đánh nhanh hơn.')],
        setup(c) { demoStep(c, positionById('retro-1')); },
      },
      {
        title: 'Ba lỗi làm mất trô',
        fig: () => spinDiagram(0, -0.6),
        body: () => [sp('<b>Giật cơ về:</b> đầu cơ rời bi quá sớm. Hãy đẩy suốt qua bi cái.'), sp('<b>Nâng cán cơ:</b> bi cái nảy lên thay vì xoáy. Giữ cơ gần như nằm ngang.'), sp('<b>Quên lơ:</b> chạm thấp mà đầu cơ trơn là trượt cơ. Lơ trước mỗi cú trô.')],
        setup(c) { demoStep(c, positionById('retro-1')); },
      },
      {
        title: 'Tự đánh: trô ngắn',
        body: () => [sp('Kéo bi cái lùi quá chỗ xuất phát một chút, vào vòng xanh.')],
        setup(c) { posStep(c, positionById('retro-1')); },
      },
      {
        title: 'Trô dài',
        fig: () => spinDiagram(0, -0.8),
        body: () => [sp('Cùng một thế, chạm thấp hơn và nhanh tay hơn. Tăng dần lực qua từng lần đánh để biết sức tay của mình.')],
        setup(c) { posStep(c, positionById('retro-2')); },
      },
      {
        title: 'Trô xiên',
        body: () => [sp('Có góc cắt, bi cái đi theo đường vuông góc một đoạn rồi mới bị xoáy bẻ về. Lực càng mạnh, đoạn đi thẳng càng dài.')],
        setup(c) { posStep(c, positionById('retro-3')); },
      },
    ],
  },
  {
    id: 'jump', title: 'Sút tê: cho bi cái nhảy', summary: 'Nâng gậy, đánh chúi xuống để bi cái nhảy qua bi chắn đường.',
    steps: [
      {
        title: 'Vì sao bi nhảy được?',
        body: () => [sp('Gậy nâng cao đánh <b>chúi xuống</b> bi cái. Mặt bàn đẩy bi bật lên, và bi cái <b>bay qua</b> bi chắn.'), sp('Đừng xúc dưới bi cho nó nảy lên: đó là <b>lỗi</b> trong luật thi đấu.')],
        setup(c) { demoStep(c, positionById('jump-1')); },
      },
      {
        title: 'Tự đánh: bi chắn ở gần',
        body: () => [sp('Bấm nút <b>sút tê</b> cạnh nút áp phê rồi kéo thanh góc tới <b>55°</b>. Ngắm thẳng như không có bi chắn, lực khoảng <b>67%</b>.')],
        setup(c) { posStep(c, positionById('jump-1')); },
      },
      {
        title: 'Nhảy xa',
        body: () => [sp('Gậy nâng <b>30°</b> bay thấp mà xa. Bi chắn phải cách bi cái ít nhất một gang tay, lực khoảng <b>70%</b>.'), sp('Đánh quá mạnh thì bi cái bay khỏi bàn, đối thủ được đặt bi.')],
        setup(c) { posStep(c, positionById('jump-2')); },
      },
    ],
  },
  {
    id: 'english', title: 'Áp phê ngang để điều bi', summary: 'Thuận chiều thì chạy dài, ngược chiều thì hãm lại. Bù hướng ngắm khi có xoáy ngang.',
    steps: [
      {
        title: 'Áp phê làm việc ở băng',
        fig: () => spinDiagram(0.7, 0.2),
        body: () => [sp('Áp phê trái/phải gần như <b>không đổi đường bi cái trước khi chạm băng</b>. Tới băng, xoáy bám vào cao su và đổi cả góc lẫn tốc độ.'), sp('<b>Thuận chiều</b> đường bật: bi cái chạy nhanh và xa hơn. <b>Ngược chiều</b>: bi cái chậm lại, bật ngắn hơn.')],
        setup(c) { demoStep(c, positionById('side-3')); },
      },
      {
        title: 'Phải ngắm bù',
        fig: () => spinDiagram(-0.7, 0.2),
        body: () => [sp('Có xoáy ngang, bi cái và bi mục tiêu đều lệch đi một chút, nên ngắm như cú thường sẽ trượt lỗ.'), sp('Cách học: đánh chậm, <b>ít áp phê</b> trước, ghi nhớ độ lệch, rồi mới tăng. Trong bài này, bấm "Ngắm giúp tôi" để thấy hướng đã bù.')],
        setup(c) { demoStep(c, positionById('side-1')); },
      },
      {
        title: 'Áp phê trái: hãm bi cái',
        fig: () => spinDiagram(-0.7, 0.2),
        body: () => [sp('Vào bi rồi để bi cái dừng gần giữa bàn. Không có áp phê, bi cái sẽ chạy quá xa.')],
        setup(c) { posStep(c, positionById('side-1')); },
      },
      {
        title: 'Áp phê phải: chạy dài',
        fig: () => spinDiagram(0.7, 0.2),
        body: () => [sp('Cùng lực đó nhưng áp phê thuận chiều đưa bi cái sang tận nửa bàn bên kia.')],
        setup(c) { posStep(c, positionById('side-3')); },
      },
      {
        title: 'Bẻ đường qua hai băng',
        fig: () => spinDiagram(-0.7, 0.2),
        body: () => [sp('Áp phê trái đổi góc bật ở băng đầu, nên băng thứ hai trả bi cái về giữa bàn.')],
        setup(c) { posStep(c, positionById('side-2')); },
      },
    ],
  },
  {
    id: 'lead', title: 'Điều bi: đánh một, tính hai', summary: 'Đưa bi cái qua một, hai, ba băng tới chỗ đánh dễ cho bi kế tiếp.',
    steps: [
      {
        title: 'Nghĩ ngược từ bi số 2',
        body: () => [sp('Người giỏi không hỏi "vào bi này thế nào" mà hỏi "<b>đứng đâu để đánh bi sau</b>".'), sp('<b>1.</b> Chọn lỗ cho bi số 2. <b>2.</b> Tìm vùng đứng có góc nhỏ. <b>3.</b> Chọn đường đưa bi cái tới đó. <b>4.</b> Lúc này mới đánh bi số 1.')],
        setup(c) { demoStep(c, positionById('lead-1')); },
      },
      {
        title: 'Đường tự nhiên và ba công cụ',
        body: () => [sp('Sau va chạm, bi cái có sẵn một đường đi. Hãy dùng nó trước: chỉ cần chỉnh <b>lực</b>.'), sp('Chưa đủ thì đổi <b>áp phê trên/dưới</b> để bẻ đường trước băng, rồi mới tới <b>áp phê ngang</b> để đổi đường sau băng.'), sp('Cố đi <b>dọc theo</b> vùng đích, đừng cắt ngang nó: sai lực vẫn còn chỗ đứng.')],
        setup(c) { demoStep(c, positionById('lead-3')); },
      },
      {
        title: 'Điều bi một băng',
        body: () => [sp('Góc cắt đưa bi cái ra băng rồi bật lại. Việc của bạn là lực.')],
        setup(c) { posStep(c, positionById('lead-1')); },
      },
      {
        title: 'Ra giữa bàn',
        body: () => [sp('Khi chưa chắc nên đứng đâu, giữa bàn luôn là lựa chọn tốt.')],
        setup(c) { posStep(c, positionById('lead-2')); },
      },
      {
        title: 'Điều bi hai băng',
        body: () => [sp('Bi cái qua góc bàn và dừng thẳng đường với bi số 2.')],
        setup(c) { posStep(c, positionById('lead-3')); },
      },
      {
        title: 'Điều bi ba băng',
        body: () => [sp('Đường dài nhất trong bài. Đánh mạnh mà vẫn phải vào bi, nên giữ tay thật lỏng.'), sp('Xong bài này, sang mục <b>Thế bi</b> để đánh lại cả 13 thế mà không có vạch ngắm.')],
        setup(c) { posStep(c, positionById('lead-4')); },
      },
    ],
  },
];
LESSONS.push(...EXTRA_LESSONS);

/** Greedy 3-ball plan from a layout: easiest shot, cue ball assumed to stop at cueAfterPoint, repeat. */
function planPattern(layout) {
  let balls = layoutToBalls(layout);
  const plan = [];
  for (let i = 0; i < 3; i++) {
    const legal = balls.filter((b) => b.id !== 0 && !b.pocketed).map((b) => b.id);
    if (!legal.length) break;
    const shots = bestShots(balls, { legalIds: legal, maxRefine: i === 0 ? 3 : 0 });
    const a = shots.find((x) => !x.blocked);
    if (!a) break;
    plan.push(a);
    balls = balls.filter((b) => b.id !== a.targetId).map((b) => (b.id === 0 ? { ...b, pos: { x: clamp(a.cueAfterPoint.x, -1.2, 1.2), z: clamp(a.cueAfterPoint.z, -0.58, 0.58) } } : b));
  }
  return plan;
}

// side-spin experiment: bounce off the north rail
const sideMem = {};
function sideExp(c, spinX, tag) {
  const L = [{ id: 0, x: -0.8, z: 0.3 }];
  c.layout(L); c.camera('top'); c.guide('full');
  c.game.aimAt(-0.1, -0.635); c.game.setShot({ spinX, spinY: 0, power: 3.5 }); c.lock({ aim: true, spin: true });
  c.on('stopped', (ev) => {
    sideMem[tag] = ev.cueFinal;
    let msg = `Bi cái dừng ở (${ev.cueFinal.x.toFixed(2)}; ${ev.cueFinal.z.toFixed(2)}).`;
    if (tag !== 'base' && sideMem.base) msg += ` Cách vị trí khi không áp phê ${cm(dist(ev.cueFinal, sideMem.base))} cm.`;
    c.status(msg, 'ok'); c.retryButton(); c.done();
  });
}

// ============================================================ step context
function makeStepCtx(game, session, ui, ctxSpots) {
  let markers = []; let pocket = null; let locks = {}; let hl = null;
  let retry = null; let shootLocked = false;
  const applyLocks = () => game.lockInput({ ...locks, place: true, ...(shootLocked ? { shoot: true } : {}) });
  const clearRetry = () => { if (retry) { retry.forEach((el) => el.remove()); retry = null; } };
  applyLocks();
  // "Đặt lại" (ours or the toolbar's) puts the step back to where it was before the shot
  session.on('reset', ({ reason }) => {
    if (reason !== 'undo' || !retry) return;
    clearRetry(); shootLocked = false; c.refresh(); ui.status('');
  });
  const c = {
    spots: () => ctxSpots({ pocket, markers, target: hl }),
    ownsShots: false,
    hasRetry: () => !!retry,
    game,
    on: (e, cb) => { ui.need(); return session.on(e, cb); },
    after: (ms, fn) => session.after(ms, fn),
    key: (fn) => session.key(fn),
    listen: (e, cb) => session.on(e, cb),
    need: () => ui.need(),
    cleanup: (fn) => session.cleanup(fn),
    layout(list) { game.setLayout(list); },
    rack(t) { game.setRack(t); },
    camera(m) { game.setCameraMode(m); },
    guide(l) { game.setGuide(l); },
    markers(list) { markers = list; game.showMarkers(list); },
    pocket(i) { pocket = i; game.highlightPocket(i); },
    highlight(id) { hl = id == null ? null : id; if (typeof game.highlightBall === 'function') game.highlightBall(hl); },
    aimLine(on) { if (game.setAimLine) game.setAimLine(!!on); },
    cameras(list) { if (game.allowCameras) game.allowCameras(list); },
    lock(f) { locks = f; applyLocks(); },
    refresh() { game.showMarkers(markers); game.highlightPocket(pocket); applyLocks(); if (typeof game.highlightBall === 'function') game.highlightBall(hl); },
    status: (t, kind) => ui.status(t, kind),
    done: (t) => ui.done(t),
    buttons: (list) => ui.buttons(list),
    refreshBody: () => ui.refreshBody(),
    handToggle: () => ui.handToggle(),
    checklist: () => ui.checklist(),
    planList: () => ui.planList(),
    goalPos(pos, sol) {
      ui.need(); let rail = false; const before = railCounter(session);
      session.on('physics', (e) => { if (e && e.type === 'cushion' && e.a === 0) rail = true; });
      session.on('shoot', () => { rail = false; });
      session.on('stopped', (e) => {
        const ev = { ...e, railsBefore: before() };
        const ok = potOk(pos, ev, rail);
        const d = sol ? diagnosePosition(pos, sol, ev) : { lines: [], cueLines: [] };
        ui.status(ok ? ['Đạt! ' + (pos.tips[0] || ''), ...d.cueLines.slice(0, 1)] : [...d.lines, ...d.cueLines], ok ? 'ok' : 'bad');
        if (ok) ui.done();
        c.retryButton();
      });
    },
    // lock: a scored attempt is over, so a second shot would be judged against a table that no longer matches the step
    retryButton(lock = true) {
      clearRetry();
      const prev = game.getShot();
      if (lock) { shootLocked = true; applyLocks(); }
      const b = btn('Thử lại', () => { game.undoShot(); game.setShot(prev); }, 'small');
      retry = [b];
      if (lock) retry.push(h('div', { class: 'tt-note' }, 'Đã khóa bắn. Bấm "Thử lại" hoặc "Đặt lại" để đánh tiếp.'));
      ui.buttons(retry, true);
    },
    waitCamera(mode) {
      ui.need();
      const names = { stand: 'Đứng nhìn', stance: 'Xuống bộ', top: 'Từ trên', free: 'Tự do', overlap: 'Nhìn độ chồng' };
      session.on('camera', (m) => { if (m === mode) ui.done(`Bạn đã chuyển sang góc nhìn "${names[m]}".`); });
    },
    /** wait for a shot at analysis.targetId. opts: analysis, zone, optional, after(ev)->string */
    goal(opts) {
      const a = opts.analysis;
      const retry = () => c.retryButton();
      ui.need();
      session.on('stopped', (ev) => {
        const fb = shotFeedback(game, a, ev);
        const lines = [...fb.lines];
        if (opts.after) lines.push(opts.after(ev));
        let ok = fb.made;
        if (opts.zone) {
          const inZone = dist(ev.cueFinal, opts.zone) <= opts.zone.r;
          lines.push(inZone ? 'Bi cái dừng trong vòng xanh. Hoàn hảo!' : `Bi cái dừng cách vòng xanh khoảng ${cm(Math.max(0, dist(ev.cueFinal, opts.zone) - opts.zone.r))} cm.`);
          ok = ok && inZone;
        }
        showTruth(game, a, opts.zone ? [{ kind: 'zone', ...opts.zone, color: COL.zone }] : []);
        if (!ok) lines.unshift(topFix(a, ev, fb, opts.zone ? { zone: opts.zone } : null));
        ui.status(lines, ok ? 'ok' : 'bad');
        if (ok) { ui.done(); }
        retry();
      });
    },
  };
  return c;
}

// ============================================================ DRILLS
const DRILLS = [
  { id: 'tier1', name: 'Góc nhỏ, gần', desc: 'Cú gần như thẳng, khoảng cách ngắn.', tier: 1, kind: 'pot' },
  { id: 'tier2', name: 'Góc vừa', desc: 'Góc cắt 12–32°.', tier: 2, kind: 'pot' },
  { id: 'tier3', name: 'Góc lớn', desc: 'Góc cắt 30–55°, có cả lỗ giữa.', tier: 3, kind: 'pot' },
  { id: 'tier4', name: 'Xa, nhiều góc', desc: 'Khoảng cách dài, mọi góc.', tier: 4, kind: 'pot' },
  { id: 'pos-stop', name: 'Dừng bi cái', desc: 'Vào bi và để bi cái dừng ngay chỗ va chạm.', tier: 2, kind: 'stop' },
  { id: 'pos-follow', name: 'Theo bi', desc: 'Vào bi và để bi cái lăn tiếp vào vòng.', tier: 2, kind: 'follow' },
  { id: 'pos-cut', name: 'Vị trí sau cú xiên', desc: 'Vào bi và đưa bi cái vào vòng xanh.', tier: 2, kind: 'cut' },
];
const GUIDE_LEVELS = [{ id: 'full', label: 'Có hướng dẫn' }, { id: 'ghost', label: 'Chỉ bi ma' }, { id: 'off', label: 'Không hướng dẫn' }];

function drillStats(id) {
  const d = STORE.drills[id] || (STORE.drills[id] = { shots: 0, made: 0, score: 0, streak: 0, best: 0, byLevel: {} });
  return d;
}
function statBlock(s) {
  const acc = s.shots ? Math.round((100 * s.made) / s.shots) : 0;
  return h('div', { class: 'tt-stats' }, h('div', null, h('b', null, s.score), h('span', null, 'Điểm')), h('div', null, h('b', null, `${acc}%`), h('span', null, `Chính xác (${s.made}/${s.shots})`)), h('div', null, h('b', null, s.best), h('span', null, 'Chuỗi tốt nhất')));
}

// ============================================================ AIM TRAINER (Tập ngắm): easier ways to "see" the ghost ball
const AIM_ERR_OK = 14; // mm of sideways error at the ghost that still counts as a good aim (pocket mouth is ~ +-15 mm for a cut shot)
const aimStore = () => (STORE.aim || (STORE.aim = { fadeIdx: 0, hiddenWins: 0, stats: {} }));
function aimStat(key) { const s = aimStore().stats || (aimStore().stats = {}); return s[key] || (s[key] = { rounds: 0, good: 0, best: 0, streak: 0 }); }
const ghostM = (p, opacity, outline = true) => ({ kind: 'ghost', x: p.x, z: p.z, opacity, outline });
const dotM = (p, color) => ({ kind: 'point', x: p.x, z: p.z, color });
const sideOf = (e) => (e > 0 ? 'phải' : 'trái');

/** realistic eye view: no guide, no aim line, only stand / stance cameras */
function realistic(c) { c.guide('off'); c.aimLine(false); c.lock({ guide: true }); c.cameras(['stand', 'stance']); c.camera('stand'); }
/** explanation view: no guide, any camera */
function explain(c) { c.guide('off'); c.aimLine(false); c.cameras(null); }
/** face the object ball like a player walking up to the shot (centre to centre) */
function faceObject(c, a) { c.game.aimAt(a.objPos.x, a.objPos.z); }
const camButtons = (c, a) => [
  btn('Nhìn từ trên', () => { c.cameras(null); c.camera('top'); }, 'small'),
  btn('Xuống bộ nhìn', () => { c.game.setShot({ angle: a.aimAngle }); c.camera('stance'); }, 'small'),
];
const AIM_DEMO = () => cutShot(2, 25);

// ---- illustrations (320x170, top views; the shooter is at the bottom-left)
function figGhostGeom(o = {}) {
  const r = 15; const d = { x: 0.8, z: -0.6 };
  const T = { x: 180, y: 100 }; const P = { x: T.x + d.x * 125, y: T.y + d.z * 125 };
  const ct = { x: T.x - d.x * r, y: T.y - d.z * r }; const gh = { x: T.x - d.x * 2 * r, y: T.y - d.z * 2 * r };
  const cue = { x: 52, y: 134 };
  return svg(`
    <circle class="pocket" cx="${P.x}" cy="${P.y}" r="13"/>
    <line class="ln dash gd" x1="${gh.x}" y1="${gh.y}" x2="${P.x}" y2="${P.y}"/>
    <line class="ln dash" x1="${cue.x}" y1="${cue.y}" x2="${gh.x}" y2="${gh.y}"/>
    <circle class="ball" cx="${cue.x}" cy="${cue.y}" r="${r}"/>
    <circle class="obj" cx="${T.x}" cy="${T.y}" r="${r}"/>
    <circle class="gh" cx="${gh.x}" cy="${gh.y}" r="${r}"/>
    <circle class="pk" cx="${ct.x}" cy="${ct.y}" r="${o.dot ? 4.5 : 3}"/>
    ${o.rule ? `<line class="ln ac thick" x1="${ct.x}" y1="${ct.y}" x2="${gh.x}" y2="${gh.y}"/>` : ''}
    <text x="${cue.x}" y="${cue.y + r + 13}">bi cái</text><text x="${T.x + 48}" y="${T.y + 5}">bi mục tiêu</text>`, false);
}
function figFractions() {
  const r = 10; const hs = [0, 0.5, 1, 1.5, 1.75]; const names = ['Đầy', '3/4', '1/2', '1/4', '1/8'];
  let inner = '';
  hs.forEach((h, i) => {
    const ox = 32 + 64 * i; const off = h * r; const cx = ox + off / 2 - 0; const tx = ox - off / 2;
    const eye = h <= 1 ? { x: tx + off, y: 52 } : { x: tx + off - r, y: 52 };
    inner += `<line class="ln dash ac" x1="${tx + off}" y1="124" x2="${tx + off}" y2="30"/>
      <circle class="obj" cx="${tx}" cy="52" r="${r}"/><circle class="ball" cx="${tx + off}" cy="108" r="${r}"/>
      <circle class="pk" cx="${eye.x}" cy="${eye.y}" r="2.6"/><text x="${ox}" y="150">${names[i]}</text>`;
  });
  return svg(inner, false);
}
function figFade() {
  const ops = [0.6, 0.4, 0.25, 0.12, 0];
  return svg(ops.map((o, i) => `<circle class="gh" style="fill:rgba(255,255,255,${o});${o ? '' : 'stroke:none'}" cx="${36 + 62 * i}" cy="70" r="18"/>
    <text x="${36 + 62 * i}" y="118">${o ? Math.round(o * 100) + '%' : 'ẩn'}</text>`).join('') + '<path class="ln ac" d="M20 148 H300 M290 142 L300 148 L290 154"/>', false);
}

// ---- shared practice-round runner ---------------------------------------------------------------------
/**
 * cfg: { key, need?, isDone?(), gen(), prompt(round)->string[], markers(round)->[] (while aiming), reveal(round,r)->[],
 *        head?()->string, onResult?(round,r), buttons?(round)->Button[], init?(api) }
 * A shot is "good" when the cue line passes within AIM_ERR_OK mm of the true ghost (the thing this stage trains).
 */
function aimRounds(c, cfg) {
  const game = c.game; const stat = aimStat(cfg.key);
  c.ownsShots = true;
  let round = null; let fired = false; let good = 0; let phase = 'aim'; let live = '';
  const isDone = cfg.isDone || (() => good >= cfg.need);
  const head = () => (cfg.head ? cfg.head() : `Đạt ${Math.min(good, cfg.need)}/${cfg.need} cú ngắm tốt (lệch tối đa ${AIM_ERR_OK} mm).`);
  const lines = () => [...cfg.prompt(round), live, head()].filter(Boolean);
  const api = {
    round: () => round, markers: (m) => c.markers(m), setLive(t) { live = t; if (phase === 'aim' && round) c.status(lines()); }, phase: () => phase,
    status: () => c.status(lines()),
  };
  function begin(fresh) {
    if (fresh || !round) {
      round = cfg.gen(); if (!round) { c.status('Không tạo được bài mới, thử lại.', 'bad'); return; }
      game.setLayout(round.layout);
    } else { game.undoShot(); return; } // the 'reset' listener runs setup()
    setup();
  }
  function setup() {
    fired = false; phase = 'aim'; live = '';
    realistic(c);
    faceObject(c, round.analysis);
    c.pocket(round.pocket); c.highlight(round.targetId);
    c.markers(cfg.markers(round));
    c.status(lines());
    c.buttons([...(cfg.buttons ? cfg.buttons(round, api) : []), btn('Bài khác', () => begin(true), 'small')]);
  }
  c.on('reset', ({ reason }) => { if (reason === 'undo' && round) setup(); });
  c.on('shoot', () => { if (round && phase === 'aim') { fired = true; c.markers([]); } });
  c.on('stopped', (ev) => {
    if (!fired || !round) return; fired = false; phase = 'result';
    const a = round.analysis; const err = aimErrorMm(a, ev.shot.angle);
    const made = ev.pocketed.some((p) => p.id === a.targetId) && !ev.scratch;
    const success = Math.abs(err) <= AIM_ERR_OK;
    stat.rounds++; if (success) { good++; stat.good++; stat.streak++; stat.best = Math.max(stat.best, stat.streak); } else stat.streak = 0;
    saveStore();
    const out = [];
    if (Math.abs(err) <= 6) out.push(`Rất chuẩn! Tâm bi cái đi qua bi ma chỉ lệch ${Math.abs(err).toFixed(0)} mm.`);
    else out.push(`Tâm bi cái đi lệch ${Math.abs(err).toFixed(0)} mm về bên ${sideOf(err)} so với bi ma. Lần sau xoay hướng ngắm sang ${sideOf(-err)} một chút.`);
    out.push(made ? `${ballNameVi(a.targetId)} vào lỗ!` : success ? 'Hướng ngắm tốt nhưng bi chưa vào: xem lại lực và áp phê.' : `${ballNameVi(a.targetId)} không vào lỗ.`);
    out.push('Bi trắng mờ trên bàn (nhìn từ trên) là vị trí bi ma đúng.');
    if (cfg.onResult) { const extra = cfg.onResult(round, { err, success, made }); if (extra) out.push(...[].concat(extra)); }
    c.markers(cfg.reveal(round, { err, success })); c.camera('top');
    if (isDone()) { c.done(); out.push('Hoàn thành bước này! Bấm Tiếp.'); }
    out.push(head());
    out.push('Bấm "Thử lại cú này" hoặc "Bài tiếp" để đánh tiếp.');
    c.lock({ guide: true, shoot: true });
    c.status(out, success ? 'ok' : 'bad');
    c.buttons([btn('Thử lại cú này', () => begin(false), 'small'), btn('Bài tiếp', () => begin(true), 'primary small')]);
  });
  c.need();
  if (cfg.init) cfg.init(api);
  begin(true);
}

const wordStep = (s) => s.map((t) => sp(t));

// ---- the five stages (same format as LESSONS, played by startLesson) --------------------------------------
const AIM_STAGES = [
  // ------------------------------------------------------------ 1
  {
    id: 'aim-why', title: 'Vì sao phải có bi ma?', summary: 'Hiểu bi cái phải lăn tới đâu.',
    steps: [
      {
        title: 'Bi cái phải lăn tới đâu?',
        body: () => wordStep(['Bi trắng mờ trên bàn là <b>bi ma</b>. Nó nằm đúng chỗ bi cái phải lăn tới để chạm bi mục tiêu (bi đang phát sáng).',
          '<b>Bi cái phải lăn tới đúng chỗ này</b>: tâm bi cái trùng tâm bi ma. Ngắm bi-a thực ra chỉ là tìm chỗ đó.']),
        setup(c) {
          const s = AIM_DEMO(); const a = s.analysis; explain(c);
          c.layout(s.layout); c.pocket(s.pocket); c.highlight(s.targetId);
          c.game.setShot({ angle: a.aimAngle }); c.camera('stance');
          c.markers([ghostM(a.ghost, 0.6, true)]);
          c.buttons(camButtons(c, a));
        },
      },
      {
        title: 'Vì sao đúng chỗ đó?',
        fig: () => figGhostGeom({ rule: true }),
        legend: () => [['', 'Vòng đứt nét: bi ma (bi cái khi vừa chạm).'], ['good', 'Đường xanh: bi mục tiêu lăn theo đường nối tâm hai bi, thẳng vào lỗ.'], ['', 'Chấm vàng: điểm chạm, đối diện lỗ.']],
        body: () => wordStep(['Bi mục tiêu luôn lăn theo đường nối <b>tâm hai bi</b> lúc chạm. Muốn nó vào lỗ, đường nối đó phải hướng vào lỗ.',
          'Nên tâm bi cái phải nằm trên đường <b>lỗ → tâm bi mục tiêu</b>, kéo ra phía sau, cách tâm bi mục tiêu đúng <b>2 bán kính</b> (1 đường kính bi).']),
        setup(c) {
          const s = AIM_DEMO(); const a = s.analysis; explain(c);
          c.layout(s.layout); c.pocket(s.pocket); c.highlight(s.targetId); c.game.setShot({ angle: a.aimAngle }); c.camera('top');
          c.markers([...markersFor(a, { cueLine: true, extend: true, ghost: false }), ghostM(a.ghost, 0.5, true)]);
        },
      },
      {
        title: 'Vì sao khó, và cách tập',
        body: () => wordStep(['Bi ma không có thật, bạn phải tự tưởng tượng ra nó. Ai cũng thấy khó lúc đầu, đó là bình thường.',
          'Các bước sau tập mắt từng chút một: <b>điểm chạm</b> → <b>độ dày bi</b> → <b>bi ma mờ dần</b> → <b>tự đặt bi ma</b>. Giờ xem một cú mẫu, ngắm đúng vào bi ma.']),
        setup(c) {
          const s = AIM_DEMO(); const a = s.analysis; explain(c);
          c.layout(s.layout); c.pocket(s.pocket); c.highlight(s.targetId); c.game.setShot({ angle: a.aimAngle }); c.camera('stance');
          c.markers([ghostM(a.ghost, 0.6, true)]);
          let busy = false;
          c.buttons([btn('Ngắm đúng và đánh thử', () => {
            if (busy || !c.game.demoShot) return;
            c.game.undoShot(); c.markers([]); c.game.setShot({ angle: a.aimAngle }); // the demo must start from the step's layout
            busy = c.game.demoShot({ angle: a.aimAngle, power: Math.max(2.4, a.recommended.power), spinX: 0, spinY: 0 }) !== false;
            if (!busy) c.markers([ghostM(a.ghost, 0.6, true)]);
          }, 'primary small')]);
          c.listen('demoDone', () => { busy = false; c.markers([ghostM(a.ghost, 0.6, true)]); c.status('Bi cái đi qua bi ma, bi mục tiêu vào lỗ. Giờ ta tập nhìn ra bi ma.', 'ok'); });
        },
      },
    ],
  },
  // ------------------------------------------------------------ 2
  {
    id: 'aim-contact', title: 'Cách 1: Điểm chạm', summary: 'Nhìn một chấm vàng thay cho bi ma.',
    steps: [
      {
        title: 'Chỉ nhìn một chấm',
        fig: () => figGhostGeom({ dot: true }),
        legend: () => [['', 'Chấm vàng: điểm chạm, ở mép sau bi mục tiêu (đối diện lỗ).']],
        body: () => wordStep(['Thay vì tưởng tượng cả quả bi ma, bạn chỉ nhìn <b>một chấm</b> trên bi mục tiêu: <b>điểm chạm</b>. Nó nằm ở mép bi, phía đối diện lỗ.',
          'Bi cái phải "ôm" đúng chấm đó. Dễ nhìn hơn nhiều so với một quả bi không có thật.']),
        setup(c) {
          const s = AIM_DEMO(); const a = s.analysis; explain(c);
          c.layout(s.layout); c.pocket(s.pocket); c.highlight(s.targetId);
          c.game.setShot({ angle: a.aimAngle }); c.camera('stance');
          c.markers([dotM(a.contactPoint, COL.contact)]);
          c.buttons(camButtons(c, a));
        },
      },
      {
        title: 'Từ chấm vàng ra bi ma',
        body: () => wordStep(['<b>Quy tắc dễ nhớ:</b> từ lỗ vẽ đường qua tâm bi mục tiêu, kéo ra sau bi. Chạm mép bi là <b>chấm vàng</b>; đi thêm đúng <b>1 bán kính bi</b> nữa là <b>tâm bi ma</b>.',
          'Khi ngắm: tâm bi cái phải đi qua chỗ cách chấm vàng nửa quả bi, trên đường thẳng đó.']),
        setup(c) {
          const s = AIM_DEMO(); const a = s.analysis; explain(c);
          c.layout(s.layout); c.pocket(s.pocket); c.highlight(s.targetId); c.game.setShot({ angle: a.aimAngle }); c.camera('top');
          const gl = ghostFromPocketLine(a.objPos, a.pocketTarget);
          let on = false;
          const draw = () => c.markers([{ kind: 'line', from: gl.ghost, to: a.pocketTarget, color: COL.obj, dashed: true }, dotM(gl.contact, COL.contact), ...(on ? [ghostM(gl.ghost, 0.5, true)] : [])]);
          draw();
          c.buttons([btn('Hiện / ẩn bi ma', () => { on = !on; draw(); }, 'small'), ...camButtons(c, a).slice(1)]);
        },
      },
      {
        title: 'Tập với chấm vàng',
        body: () => wordStep(['Chỉ có chấm vàng làm mốc, không có bi ma. Ngắm rồi đánh; sau cú đánh bi ma thật sẽ hiện ra để bạn so.',
          '' + KT('Bấm phím <b>2</b> để xuống bộ', 'Bấm nút <b>Xuống bộ</b> để xuống bộ') + ' cho mắt nằm trên đường cơ. Cần 3 cú ngắm tốt.']),
        setup(c) {
          let n = 0;
          aimRounds(c, {
            key: 'contact', need: 3,
            gen: () => generateLayout({ tier: 2, extras: n++ < 3 ? 0 : 1 }),
            prompt: (r) => [`Đánh ${ballNameVi(r.targetId)} vào ${pocketNameVi(r.pocket)}.`, 'Tâm bi cái phải đi qua điểm cách chấm vàng 1 bán kính bi, trên đường lỗ → chấm vàng.'],
            markers: (r) => [dotM(r.analysis.contactPoint, COL.contact)],
            reveal: (r) => [ghostM(r.analysis.ghost, 0.5, true), dotM(r.analysis.contactPoint, COL.contact)],
          });
        },
      },
    ],
  },
  // ------------------------------------------------------------ 3
  {
    id: 'aim-fraction', title: 'Cách 2: Độ dày bi', summary: 'Nhớ 5 điểm nhìn, không cần tưởng tượng bi ma.',
    steps: [
      {
        title: 'Nhìn độ dày bi',
        fig: () => figFractions(),
        legend: () => [['', 'Chấm vàng: điểm trên bi mục tiêu mà bạn nhìn vào. Đường đứt: đường đi của tâm bi cái.']],
        body: () => wordStep(['Nhìn từ sau bi cái, bi cái chồng lên bi mục tiêu một phần: <b>đầy bi, 3/4, 1/2, 1/4, 1/8</b>. Mỗi độ dày cho bi mục tiêu một góc xiên cố định.',
          'Bạn chỉ cần nhớ 5 điểm nhìn này, rồi tự chọn cái nào hợp với lỗ. Cách này hay được xem là dễ nhất cho người mới.']),
        setup(c) {
          const C = { x: -0.35, z: 0.05 }, T = { x: 0.2, z: -0.05 }; explain(c);
          c.layout([{ id: 0, ...C }, { id: 1, ...T }]); c.highlight(1);
          const l = aimReferenceLines(C, T).find((x) => x.key === '1/2' && x.side === 1);
          c.game.setShot({ angle: l.angle }); c.camera('stance');
          c.markers([dotM(l.eyeAim, COL.contact)]);
        },
      },
      {
        title: 'Năm điểm nhìn',
        body: () => wordStep(['<b>Đầy bi:</b> tâm bi cái nhắm tâm bi mục tiêu. <b>3/4:</b> tâm bi cái nhắm giữa tâm và mép. <b>1/2:</b> tâm bi cái nhắm đúng mép.',
          '<b>1/4:</b> <u>mép</u> bi cái nhắm giữa tâm và mép bi mục tiêu. <b>1/8:</b> mép bi cái nhắm gần mép bi mục tiêu. Bấm từng nút và nhìn ở góc xuống bộ.']),
        setup(c) {
          const C = { x: -0.35, z: 0.05 }, T = { x: 0.2, z: -0.05 }; explain(c); c.need();
          c.layout([{ id: 0, ...C }, { id: 1, ...T }]); c.highlight(1);
          const L = aimReferenceLines(C, T); const seen = new Set(); let side = 1;
          const show = (key) => {
            const l = L.find((x) => x.key === key && (key === 'full' || x.side === side)); if (!l) return;
            c.game.setShot({ angle: l.angle }); c.camera('stance');
            const m = [dotM(l.eyeAim, COL.contact), ghostM(l.ghost, 0.35, true)];
            if (l.eyeKind === 'edge') m.push(dotM(l.centreAim, '#ffffff'));
            c.markers(m);
            seen.add(key);
            const tip = { full: 'Bi mục tiêu đi thẳng theo đường cơ.', '3/4': 'Xiên khoảng 14°.', '1/2': 'Xiên đúng 30°, góc dễ nhớ nhất.', '1/4': 'Xiên khoảng 49°.', '1/8': 'Xiên khoảng 61°, rất mỏng.' }[key];
            const left = 5 - seen.size;
            if (left <= 0) c.done(`${l.label}: ${l.text} ${tip}`); else c.status([`${l.label}: ${l.text}`, tip, `Còn ${left} độ dày chưa xem.`], 'info');
          };
          const mk = (k, t) => btn(t, () => show(k), 'small');
          const sideBtn = btn('Phía: phải', () => { side = -side; sideBtn.textContent = side > 0 ? 'Phía: phải' : 'Phía: trái'; }, 'small');
          c.buttons([mk('full', 'Đầy'), mk('3/4', '3/4'), mk('1/2', '1/2'), mk('1/4', '1/4'), mk('1/8', '1/8'), sideBtn]);
          show('1/2'); seen.clear();
        },
      },
      {
        title: 'Tập chọn độ dày',
        body: () => wordStep(['Mỗi bài: chọn độ dày hợp với lỗ rồi đánh. ' + KT('Phím <b>N</b> = bắt hướng ngắm vào đường mẫu gần nhất; <b>[</b> và <b>]</b> = nhảy sang đường mẫu trước / sau.', 'Nút <b>Gần nhất</b> = bắt hướng ngắm vào đường mẫu gần nhất; nút <b>‹ Trước</b> và <b>Sau ›</b> = nhảy sang đường mẫu trước / sau.') + ' Sau đó tinh chỉnh bằng ' + KT('← →', 'nút ◀ ▶') + '.',
          'Bí quá thì bấm "Gợi ý độ dày". Cần 4 cú ngắm tốt.']),
        setup(c) {
          let n = 0;
          aimRounds(c, {
            key: 'fraction', need: 4,
            gen: () => generateLayout({ tier: n++ < 2 ? 2 : 3, extras: 0 }),
            prompt: (r) => [`Đánh ${ballNameVi(r.targetId)} vào ${pocketNameVi(r.pocket)}. Chọn độ dày (${KT('N, [, ]', 'nút Gần nhất / ‹ Trước / Sau ›')}) rồi tinh chỉnh.`],
            markers: () => [],
            reveal: (r) => [ghostM(r.analysis.ghost, 0.5, true), dotM(r.analysis.contactPoint, COL.contact)],
            buttons: (r, api) => [...(isTouch() && api.snap ? [btn('Gần nhất', api.snap.near, 'small'), btn('‹ Trước', api.snap.prev, 'small'), btn('Sau ›', api.snap.next, 'small')] : []), btn('Gợi ý độ dày', () => {
              const a = r.analysis; const L = aimReferenceLines(a.cuePos, a.objPos); const l = L[requiredAimLine(L, a)];
              api.markers([dotM(l.eyeAim, COL.contact)]);
              c.status([`Cú này cần khoảng ${a.fraction.label}, chạm bên ${a.signedCutDeg > 0 ? 'trái' : 'phải'} bi mục tiêu.`, l.text], 'info');
            }, 'small')],
            init: (api) => {
              const lineSet = () => { const a = api.round().analysis; return aimReferenceLines(a.cuePos, a.objPos); };
              const snap = (i) => {
                if (api.phase() !== 'aim') return;
                const L = lineSet(); const l = L[i];
                c.game.setShot({ angle: l.angle });
                const m = [dotM(l.eyeAim, COL.contact)]; if (l.eyeKind === 'edge') m.push(dotM(l.centreAim, '#ffffff'));
                api.markers(m); c.status([`${l.label}: ${l.text}`], 'info');
              };
              const snapBy = (mode) => { if (api.phase() !== 'aim' || !api.round()) return; const L = lineSet(); const ang = c.game.getShot().angle; snap(mode === 0 ? nearestAimLine(L, ang) : stepAimLine(L, ang, mode)); };
              api.snap = { near: () => snapBy(0), next: () => snapBy(1), prev: () => snapBy(-1) };
              c.key((e) => {
                if (keyIs(e, 'KeyN', 'n', 'N')) snapBy(0);
                else if (keyIs(e, 'BracketRight', ']')) snapBy(1);
                else if (keyIs(e, 'BracketLeft', '[')) snapBy(-1);
              });
              c.on('aim', (s) => {
                if (api.phase() !== 'aim' || !api.round()) return;
                const a = api.round().analysis; const o = aimOverlap(a.cuePos, a.objPos, s.angle);
                api.setLive(o.hit ? `Bạn đang ngắm chồng khoảng ${Math.round(o.value * 100)}% bi (gần ${fractionForCut(Math.asin(1 - o.value) / DEG).label}), ${Math.abs(o.h) < 0.002 ? 'chạm chính giữa' : `chạm bên ${o.side < 0 ? 'trái' : 'phải'}`} bi mục tiêu.` : 'Hướng này không chạm bi mục tiêu.');
              });
            },
          });
        },
      },
    ],
  },
  // ------------------------------------------------------------ 4
  {
    id: 'aim-fade', title: 'Bi ma mờ dần', summary: 'Giúp mắt tự nhớ: bi ma mờ đi sau mỗi cú đúng.',
    steps: [
      {
        title: 'Cách hoạt động',
        fig: () => figFade(),
        legend: () => [['', 'Bi ma hiện rõ 60%, mỗi cú ngắm tốt thì mờ bớt, cuối cùng ẩn hẳn.'], ['bad', 'Ngắm lệch thì bi ma rõ lại (lùi 2 mức).']],
        body: () => wordStep(['Bạn đã có điểm chạm và độ dày để so. Giờ tập bỏ dần nạng: bi ma hiện <b>rõ</b>, mỗi cú ngắm tốt thì <b>mờ bớt</b>; ngắm lệch thì nó <b>rõ trở lại</b>.',
          'Bước này hoàn thành khi bạn ngắm tốt <b>2 cú liên tiếp lúc bi ma đã ẩn hẳn</b>.']),
        setup(c) {
          const s = AIM_DEMO(); const a = s.analysis; explain(c);
          c.layout(s.layout); c.pocket(s.pocket); c.highlight(s.targetId); c.game.setShot({ angle: a.aimAngle }); c.camera('stance');
          let i = 0;
          const draw = () => { const o = fadeOpacity(i); c.markers(o > 0 ? [ghostM(a.ghost, o, true)] : []); c.status(`Độ rõ bi ma: ${o ? Math.round(o * 100) + '%' : 'ẩn hẳn'}`, 'info'); };
          draw();
          c.buttons([btn('Mờ bớt một mức', () => { i = Math.min(4, i + 1); draw(); }, 'small'), btn('Rõ lại', () => { i = 0; draw(); }, 'small')]);
        },
      },
      {
        title: 'Tập với bi ma mờ dần',
        body: () => wordStep(['Nhìn bi ma lúc còn thấy, ghi nhớ chỗ nó nằm, và ngắm cả khi nó đã mờ. Khi ẩn hẳn, dùng điểm chạm hoặc độ dày để tự tìm.',
          '' + KT('Bấm phím <b>2</b> để xuống bộ', 'Bấm nút <b>Xuống bộ</b> để xuống bộ') + '. Lệch tối đa 14 mm mới tính là ngắm tốt.']),
        setup(c) {
          const fs = aimStore(); let n = 0;
          const dots = () => { const i = fs.fadeIdx || 0; return `Độ rõ bi ma: ${'●'.repeat(5 - i)}${'○'.repeat(i)} ${fadeOpacity(i) ? Math.round(fadeOpacity(i) * 100) + '%' : '(ẩn hẳn)'}`; };
          aimRounds(c, {
            key: 'fade', isDone: () => (fs.hiddenWins || 0) >= 2,
            head: () => `Ngắm tốt khi bi ma ẩn: ${Math.min(fs.hiddenWins || 0, 2)}/2 · ${dots()}`,
            gen: () => generateLayout({ tier: (fs.fadeIdx || 0) >= 2 ? 3 : 2, extras: n++ ? 1 : 0 }),
            prompt: (r) => [`Đánh ${ballNameVi(r.targetId)} vào ${pocketNameVi(r.pocket)}.`],
            markers: (r) => { const o = fadeOpacity(fs.fadeIdx || 0); return o > 0 ? [ghostM(r.analysis.ghost, o, true)] : []; },
            reveal: (r) => [ghostM(r.analysis.ghost, 0.55, true), dotM(r.analysis.contactPoint, COL.contact)],
            onResult: (r, res) => {
              const idx = fs.fadeIdx || 0;
              fs.hiddenWins = idx === 4 ? (res.success ? (fs.hiddenWins || 0) + 1 : 0) : fs.hiddenWins || 0;
              fs.fadeIdx = nextFadeIndex(idx, res.success); saveStore();
              if (fs.fadeIdx === 4 && idx !== 4) return 'Lần sau bi ma sẽ ẩn hẳn.';
              return res.success ? (fs.fadeIdx > idx ? 'Bi ma sẽ mờ bớt ở bài sau.' : '') : 'Bi ma sẽ rõ lại ở bài sau.';
            },
            buttons: () => [btn('Bắt đầu lại từ rõ nhất', () => { fs.fadeIdx = 0; fs.hiddenWins = 0; saveStore(); c.status([dots()], 'info'); }, 'small')],
          });
        },
      },
    ],
  },
  // ------------------------------------------------------------ 5
  {
    id: 'aim-place', title: 'Tự đặt bi ma', summary: 'Bạn chỉ chỗ bi ma, app đánh cho xem hậu quả.',
    steps: [
      {
        title: 'Thử thách cuối',
        body: () => wordStep(['Không còn mốc nào cả. Bạn ' + KT('<b>bấm lên bàn</b>', '<b>chạm lên bàn</b>') + ' chỗ bạn nghĩ bi ma nằm. App sẽ ngắm đúng vào chỗ đó và đánh cho bạn xem.',
          'Sau cú đánh, bi ma thật hiện ra và app báo bạn lệch bao nhiêu mm. Cần 3 lần lệch không quá 14 mm.']),
        setup(c) { const s = AIM_DEMO(); explain(c); c.layout(s.layout); c.pocket(s.pocket); c.highlight(s.targetId); c.camera('stand'); },
      },
      {
        title: 'Đặt bi ma của bạn',
        body: () => wordStep(['Nhìn bàn, tưởng tượng chỗ bi cái chạm bi mục tiêu ' + KT('rồi bấm vào đó.', 'rồi chạm vào đó.') + ' Dời bao nhiêu lần cũng được trước khi "Chốt".']),
        setup(c) {
          const game = c.game; const stat = aimStat('place');
          let round = null; let chosen = null; let good = 0; let busy = false; let cancelPick = null;
          c.cleanup(() => { if (cancelPick) { try { cancelPick(); } catch (e) { /* ignore */ } cancelPick = null; } });
          c.need();
          const okBtn = btn('Chốt và xem', commit, 'primary small');
          const still = () => { realistic(c); c.lock({ guide: true, shoot: true, aim: true, power: true, spin: true }); };
          function pick() {
            if (cancelPick) { try { cancelPick(); } catch (e) { /* ignore */ } }
            let mine = null;
            cancelPick = game.placePoint((pt) => {
              if (busy) return;
              chosen = pt;
              if (mine) { for (const m of mine) Object.assign(m, pt); game.slideMarkers(pt.x, pt.z); return; }
              mine = [ghostM(pt, 0.5, true), dotM(pt, '#54a0ff')];
              okBtn.disabled = false;
              c.markers(mine);
              c.status([KT('Kéo chuột để dời, bấm chỗ khác để đặt lại.', 'Vuốt ở bất kỳ đâu để dời, vuốt chậm thì dời từng chút. Chạm chỗ khác để đặt lại.') + ' Xong thì bấm "Chốt và xem".', `Đạt ${good}/3.`], 'info');
            });
          }
          function begin() {
            round = generateLayout({ tier: 2, extras: 0 }); if (!round) { c.status('Không tạo được bài mới.', 'bad'); return; }
            game.setLayout(round.layout); still(); busy = false; chosen = null; okBtn.disabled = true;
            c.pocket(round.pocket); c.highlight(round.targetId); c.markers([]);
            c.status([`Đánh ${ballNameVi(round.targetId)} vào ${pocketNameVi(round.pocket)}. ${KT('Bấm', 'Chạm')} lên bàn chỗ bi ma.`, `Đạt ${good}/3.`], 'info');
            c.buttons([okBtn, btn('Bài khác', () => { if (!busy) begin(); }, 'small')]);
            pick();
          }
          function commit() {
            if (busy || !chosen || !round) return;
            busy = true; okBtn.disabled = true; if (cancelPick) { try { cancelPick(); } catch (e) { /* ignore */ } cancelPick = null; }
            const a = round.analysis; const pt = chosen;
            const shot = { angle: aimAngleTo(a.cuePos, pt), power: clamp(a.recommended.power, 2.2, 4), spinX: 0, spinY: 0 };
            const out = shotOutcome(round.layout, shot, round.targetId);
            c.camera('stance'); game.setShot({ angle: shot.angle });
            c.markers([ghostM(pt, 0.3, true)]);
            c.status('Đang đánh theo bi ma của bạn...', 'info');
            if (!game.demoShot) { reveal(out); return; }
            const done = () => { game.off('demoDone', done); reveal(out); };
            game.on('demoDone', done); c.cleanup(() => game.off('demoDone', done));
            if (game.demoShot(shot) === false) done();
          }
          function reveal(out) {
            const a = round.analysis; const r = scoreGhostPlacement(a, chosen);
            const success = r.errMm <= AIM_ERR_OK;
            stat.rounds++; if (success) { good++; stat.good++; }
            saveStore();
            c.markers([ghostM(a.ghost, 0.55, true), dotM(chosen, '#54a0ff'), { kind: 'line', from: chosen, to: a.ghost, color: '#ff6b6b', dashed: true }]); c.camera('top');
            const lines = [`Bi ma của bạn lệch ${r.errMm.toFixed(0)} mm so với bi ma đúng${r.errMm <= 6 ? ' — rất chuẩn!' : '.'}`];
            if (out) lines.push(out.potted ? `Với bi ma đó, ${ballNameVi(round.targetId)} vẫn vào lỗ.` : out.firstContactId == null ? 'Bi cái không chạm bi nào.' : `Với bi ma đó, ${ballNameVi(round.targetId)} không vào lỗ. Chấm xanh là chỗ bạn chọn, bi trắng là chỗ đúng.`);
            lines.push(`Đạt ${Math.min(good, 3)}/3.`);
            if (good >= 3) { c.done(); lines.push('Hoàn thành! Bấm Hoàn thành để kết thúc.'); }
            c.status(lines, success ? 'ok' : 'bad');
            c.buttons([btn('Thử lại bài này', () => { game.undoShot(); busy = false; chosen = null; okBtn.disabled = true; still(); c.markers([]); c.highlight(round.targetId); c.pocket(round.pocket); pick(); }, 'small'), btn('Bài tiếp', begin, 'primary small')]);
          }
          begin();
        },
      },
    ],
  },
];

// ============================================================ HUB DATA (the academy screen only shows these)
const CHAPTERS = [
  { id: 'base', title: 'Nền tảng', blurb: 'Làm quen bàn, đứng cho vững, đẩy cơ cho thẳng.', items: ['lessons:table', 'lessons:posture', 'lessons:shoot'] },
  { id: 'aim', title: 'Ngắm', blurb: 'Bi ma, độ dày bi và năm cách tập cho mắt tự thấy đường.', items: ['lessons:ghost', 'lessons:fraction', 'aim:aim-why', 'aim:aim-contact', 'aim:aim-fraction', 'aim:aim-fade', 'aim:aim-place'] },
  { id: 'cue', title: 'Kiểm soát bi cái', blurb: 'Áp phê quyết định bi cái đi đâu sau va chạm.', items: ['lessons:spinY', 'lessons:spinX'] },
  { id: 'table', title: 'Đọc bàn & chiến thuật', blurb: 'Ghép thành quy trình, tính trước vài cú và giữ đầu lạnh.', items: ['lessons:routine', 'lessons:bank', 'lessons:combo', 'lessons:pattern', 'lessons:mind'] },
  { id: 'pro', title: 'Kỹ thuật nâng cao', blurb: 'À băng, trô, sút tê, áp phê ngang và điều bi. Mỗi bài có thế bi riêng để tập tiếp.', items: ['lessons:kick', 'lessons:retro', 'lessons:jump', 'lessons:english', 'lessons:lead'] },
];
const PATH = CHAPTERS.flatMap((c) => c.items);
const SHORT_TITLE = { table: 'Bàn, bi, lỗ và góc nhìn', fraction: 'Độ dày bi', bank: 'Bắt băng', routine: 'Quy trình một cú đánh', kick: 'À băng', retro: 'Trô bi', jump: 'Sút tê', english: 'Áp phê ngang', lead: 'Điều bi' };
// only lessons with a picture that really shows their subject; the rest get a diagram
const LESSON_PHOTO = { table: 'rack-hands.jpg', posture: 'stance-side-full.jpg', shoot: 'stroke-tip-cueball.jpg', routine: 'stance-chin-side.jpg', mind: 'chalk-player.jpg' };
// where the subject sits, so a cropped card never cuts the face or the hands off
const PHOTO_POS = { 'rack-hands.jpg': '50% 70%', 'stance-side-full.jpg': '40% 30%', 'stroke-tip-cueball.jpg': '40% 50%', 'stance-chin-side.jpg': '35% 45%', 'chalk-player.jpg': '50% 22%', 'stance-front-pro.jpg': '45% 40%', 'bridge-open-near.jpg': '60% 55%', 'bridge-open-side.jpg': '50% 40%', 'bridge-open-v.jpg': '50% 60%' };
function photoInfo(file) {
  const p = PHOTOS && PHOTOS.find((x) => x && x.file === file);
  return p ? { src: 'assets/photos/' + p.file, alt: p.caption || '', credit: p.credit || 'không rõ', license: p.license || '', pos: PHOTO_POS[file] || '50% 40%' } : null;
}

// ---- diagrams for the cards: one visual language (320x180 cloth seen from above)
const RAIL = '<rect width="320" height="180" fill="#4a2f1b"/><rect x="11" y="11" width="298" height="158" rx="3" fill="#17563f"/>';
const pocketsSvg = (hot) => [[11, 11], [160, 8], [309, 11], [11, 169], [160, 172], [309, 169]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="10" fill="#070808"${i === hot ? ' stroke="#e9b949" stroke-width="2.5"' : ''}/>`).join('');
const dBall = (x, y, c = '#f4f4f0', r = 11) => `<circle cx="${x}" cy="${y + 2.5}" r="${r}" fill="#000" opacity=".28"/><circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/><circle cx="${x - r * 0.33}" cy="${y - r * 0.36}" r="${r * 0.24}" fill="#fff" opacity=".75"/>`;
const dGhost = (x, y, o = 1, r = 11) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" fill-opacity="${0.16 * o}" stroke="#fff" stroke-opacity="${o}" stroke-width="1.5" stroke-dasharray="3 3"/>`;
const dLine = (d, c = '#fff', dash = true) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"${dash ? ' stroke-dasharray="6 5"' : ''}/>`;
const Y = '#e9b949', G = '#5fe0ae', R = '#ff7b74', B = '#72b7ff';
const diag = (body, hot) => `<svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">${RAIL}${pocketsSvg(hot)}${body}</svg>`;
const bigPair = (dx, extra = '') => `<svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false"><rect width="320" height="180" fill="#17563f"/>${dBall(160 - dx / 2, 86, '#e9b949', 46)}<circle cx="${160 + dx / 2}" cy="86" r="46" fill="#f4f4f0" fill-opacity=".86"/>${extra}</svg>`;
const CARD_FIG = {
  ghost: () => diag(dLine('M224 66 L300 20', G, false) + dLine('M62 140 L205 78') + dGhost(205, 78) + dBall(224, 66, Y) + dBall(62, 140), 2),
  fraction: () => bigPair(46, dLine('M183 30 V142', Y)),
  'aim-why': () => diag(dLine('M250 56 L300 20', G, false) + dLine('M70 134 L229 71') + dGhost(232, 70) + dBall(250, 56, Y) + dBall(70, 134) + '<path d="M232 70 L250 56" stroke="#e9b949" stroke-width="2.5"/>', 2),
  'aim-contact': () => diag(dLine('M203 80 L300 19', G, false) + dLine('M58 138 L188 90') + dBall(206, 78, Y, 24) + dBall(58, 138) + '<circle cx="186" cy="91" r="6" fill="#ffd23f" stroke="#17563f" stroke-width="2"/>', 2),
  'aim-fraction': () => bigPair(0 + 70, dLine('M160 26 V148', '#fff') + dLine('M125 150 V166 M195 150 V166', Y, false)),
  'aim-fade': () => diag(dLine('M236 62 L300 20', G, false) + dGhost(96, 122, 0.25) + dGhost(146, 103, 0.55) + dGhost(216, 75, 1) + dBall(236, 62, Y) + dBall(52, 140), 2),
  'aim-place': () => diag(dLine('M222 66 L300 20', G, false) + dBall(222, 66, Y) + dBall(64, 134) + dGhost(203, 78, 1, 13) + '<path d="M203 52 V66 M203 90 V104 M177 78 H191 M215 78 H229" stroke="#72b7ff" stroke-width="2.5" stroke-linecap="round"/>', 2),
  spinY: () => diag(dLine('M50 90 H170', '#fff') + dLine('M170 90 C200 90 232 90 262 90', G, false) + dLine('M168 100 C150 108 122 108 96 108', B, false) + dBall(190, 90, Y) + dGhost(168, 90) + dBall(50, 90)),
  spinX: () => diag(dLine('M60 140 L170 22', '#fff') + dLine('M170 22 L280 140', '#fff', false) + dLine('M170 22 L236 156', R, false) + dLine('M170 22 L302 108', B, false) + dBall(60, 140)),
  bank: () => diag(dLine('M214 112 L150 17', G, false) + dLine('M150 17 L17 165', G, false) + dLine('M58 70 L206 118') + dBall(214, 112, Y) + dBall(58, 70) + '<circle cx="150" cy="17" r="5" fill="#ffd23f"/>', 3),
  combo: () => diag(dLine('M236 66 L300 19', G, false) + dLine('M166 112 L220 82', G, false) + dLine('M58 144 L148 122') + dGhost(219, 83) + dGhost(146, 123) + dBall(236, 66, '#d5443f') + dBall(166, 112, Y) + dBall(58, 144), 2),
  pattern: () => diag(`<circle cx="168" cy="98" r="24" fill="#5fe0ae" fill-opacity=".18" stroke="#5fe0ae" stroke-dasharray="4 4"/>` + dLine('M62 124 L122 66') + dLine('M130 60 C150 76 156 88 168 98', G, false) + dLine('M130 58 L18 18', Y) + dLine('M234 118 L300 162', Y) + dBall(130, 60, Y) + dBall(234, 118, '#2a6fd1') + dBall(266, 50, '#d5443f') + dBall(62, 124), 0),
  kick: () => diag(dLine('M60 70 L176 163 L272 88', '#fff') + dBall(272, 60, Y) + dBall(164, 66, '#222') + dGhost(268, 90) + dBall(60, 70) + '<circle cx="176" cy="163" r="5" fill="#ffd23f"/>' + dLine('M276 50 L300 19', G, false), 2),
  retro: () => diag(dLine('M226 74 L300 19', G, false) + dLine('M120 126 L200 86') + dLine('M196 98 C170 116 116 146 52 150', B, false) + '<circle cx="50" cy="146" r="20" fill="#5fe0ae" fill-opacity=".2" stroke="#5fe0ae" stroke-dasharray="4 4"/>' + dBall(218, 78, Y) + dBall(120, 126) + '<circle cx="120" cy="132" r="3" fill="#d5443f"/>', 2),
  jump: () => diag(dLine('M226 74 L300 19', G, false) + '<path d="M92 144 C116 84 150 70 178 96" fill="none" stroke="#fff" stroke-width="3" stroke-dasharray="7 6"/>' + dLine('M178 96 L206 84') + dBall(218, 78, Y) + dBall(136, 118, '#222') + dBall(92, 144), 2),
  english: () => diag(dLine('M214 128 L300 163', G, false) + dLine('M196 118 L250 17') + dLine('M250 17 L206 92', R, false) + dLine('M250 17 L70 84', B, false) + '<circle cx="66" cy="86" r="20" fill="#5fe0ae" fill-opacity=".2" stroke="#5fe0ae" stroke-dasharray="4 4"/>' + dBall(206, 126, Y) + dBall(120, 62) + '<circle cx="125" cy="61" r="3" fill="#d5443f"/>', 5),
  lead: () => diag(dLine('M70 126 L20 162', G, false) + dLine('M84 110 L190 17 L300 92 L232 104', '#fff', false) + '<circle cx="226" cy="104" r="21" fill="#5fe0ae" fill-opacity=".2" stroke="#5fe0ae" stroke-dasharray="4 4"/>' + dLine('M226 104 L300 163', Y) + dBall(74, 122, Y) + dBall(264, 134, '#2a6fd1') + dBall(100, 70), 3),
  coach: () => diag(dLine('M84 120 L176 66 L300 18', G, false) + dLine('M84 120 L226 128 L300 164', Y) + dLine('M84 120 L120 50 L19 17', B) + dBall(176, 66, Y) + dBall(226, 128, '#d5443f') + dBall(120, 50, '#2a6fd1') + dBall(84, 120), 2),
};
const DRILL_FIG = {
  tier1: () => diag(dLine('M96 128 L218 72 L300 19', Y) + dBall(218, 72, Y) + dBall(150, 103), 2),
  tier2: () => diag(dLine('M70 92 L207 80') + dLine('M222 72 L300 19', G, false) + dBall(222, 72, Y) + dBall(70, 92), 2),
  tier3: () => diag(dLine('M58 46 L182 112') + dLine('M196 116 L162 165', G, false) + dBall(196, 116, Y) + dBall(58, 46), 4),
  tier4: () => diag(dLine('M36 150 L252 62') + dLine('M262 52 L300 19', G, false) + dBall(266, 50, Y) + dBall(36, 150), 2),
  'pos-stop': () => diag(dLine('M70 128 L190 82') + dLine('M224 64 L300 19', G, false) + '<circle cx="197" cy="78" r="22" fill="#5fe0ae" fill-opacity=".2" stroke="#5fe0ae" stroke-dasharray="4 4"/>' + dBall(218, 68, Y) + dBall(70, 128), 2),
  'pos-follow': () => diag(dLine('M62 134 L190 82') + dLine('M224 64 L300 19', G, false) + '<circle cx="258" cy="44" r="20" fill="#5fe0ae" fill-opacity=".2" stroke="#5fe0ae" stroke-dasharray="4 4"/>' + dBall(212, 72, Y) + dBall(62, 134), 2),
  'pos-cut': () => diag(dLine('M60 96 L196 84') + dLine('M196 84 C184 116 148 134 112 138', B, false) + dLine('M212 72 L300 19', G, false) + '<circle cx="106" cy="138" r="22" fill="#5fe0ae" fill-opacity=".2" stroke="#5fe0ae" stroke-dasharray="4 4"/>' + dBall(212, 72, Y) + dBall(60, 96), 2),
};
const VISION_FIG = {
  ghost: CARD_FIG['aim-place'], contact: CARD_FIG['aim-contact'], fraction: () => bigPair(46), cuepath: CARD_FIG.spinY, choose: CARD_FIG.coach,
  angle: () => diag(dLine('M50 92 H196', '#fff') + dLine('M196 92 L292 28', G) + '<path d="M236 92 A40 40 0 0 0 229 70" fill="none" stroke="#e9b949" stroke-width="3"/>' + dBall(196, 92, Y) + dBall(50, 92), 2),
};

function keyRows(touch) {
  return touch
    ? [['Vuốt một ngón', 'Ngắm nhanh (vuốt nhanh xoay nhiều)'], ['Nút ◀ ▶', 'Ngắm chậm, chính xác (giữ để xoay dần)'], ['Chạm nút BẮN', 'Bắn ngay ở lực hiện tại'], ['Giữ nút BẮN', 'Kéo cơ ra sau, tăng lực; thả tay để bắn'],
      ['Thanh lực', 'Kéo để đặt lực trước'], ['Vòng áp phê', 'Kéo chấm để chọn điểm chạm bi cái'],
      ['Nút Đứng', 'Đứng nhìn (sau đường bắn)'], ['Nút Xuống bộ', 'Xuống bộ (ngang đường cơ)'], ['Nút Trên', 'Từ trên'], ['Nút Tự do', 'Tự do'], ['Nút Chồng', 'Nhìn độ chồng'],
      ['Chụm / mở hai ngón', 'Thu phóng camera'], ['Kéo hai ngón', 'Nghiêng / xoay camera'], ['Nút Hủy chọn', 'Thôi chọn bi hoặc chọn điểm'],
      ['Menu ☰', 'Xếp bi, Sắp bi, Đặt lại, Xem lại, Đường đi, Bi ma, Đường ngắm, Âm thanh, Hướng dẫn chạm']]
    : [['Kéo chuột', 'Xoay hướng ngắm'], [`${K('left', '←')}  ${K('right', '→')}`, 'Chỉnh hướng ngắm từng chút'], [`Shift + ${K('left', '←')}  ${K('right', '→')}`, 'Chỉnh rất mịn'],
      [`Giữ ${K('charge', 'Space')}`, 'Kéo cơ ra sau, tăng lực'], [`Thả ${K('charge', 'Space')}`, 'Bắn'], [K('shoot', 'Enter'), 'Bắn ngay ở lực hiện tại'],
      [['spinUp', 'spinLeft', 'spinDown', 'spinRight'].map((id, i) => K(id, 'WASD'[i])).join('  '), 'Chỉnh áp phê'],
      [K('cam1', '1'), 'Đứng nhìn (sau đường bắn)'], [K('cam2', '2'), 'Xuống bộ (ngang đường cơ)'], [K('cam3', '3'), 'Từ trên'], [K('cam4', '4'), 'Tự do'], [K('cam5', '5'), 'Nhìn độ chồng'],
      ['Kéo chuột phải', 'Nghiêng / xoay camera'], ['Lăn chuột', 'Thu phóng'], [K('resetView', 'R'), 'Đưa camera về mặc định'], [K('autoTop', 'V'), 'Tự về góc Từ trên sau cú đánh'],
      [K('guide', 'G'), 'Đổi mức đường đi / bi ma / tắt'], [K('aimLine', 'L'), 'Bật / tắt đường ngắm'], [K('place', 'P'), 'Sắp bi'], [K('mute', 'M'), 'Âm thanh'],
      ['T', 'Đặt lại (phòng tập tự do, luyện thế bi)'], ['N  [  ]', 'Đường ngắm mẫu (bài Độ dày bi)'],
      ['Esc', 'Đóng cửa sổ đang mở, hoặc về Học viện'], [K('help', '/'), 'Bảng trợ giúp']];
}
// which part of the hub an exercise belongs to
const SECTION = { lessons: 'path', aim: 'path', positions: 'positions', drills: 'drills', vision: 'vision', free: 'practice', coach: 'practice', keys: 'help' };
const lessonOf = (key) => {
  const [room, id] = key.split(':'); const set = room === 'aim' ? AIM_STAGES : LESSONS;
  const i = set.findIndex((l) => l.id === id);
  return { room, id, set, i, L: set[i], no: room === 'aim' ? `Ngắm ${i + 1}` : `Bài ${i + 1}` };
};

// ============================================================ MAIN
export function initTutorial(game, panelEl, { keys, cat = null } = {}) {
  if (keys) keyLabel = keys.label;
  onSaveFail = () => game.toast('Không lưu được tiến độ: bộ nhớ của ứng dụng đầy hoặc bị chặn.', 3600);
  panelEl.textContent = '';
  const root = h('div', { class: 'tt-root' });
  panelEl.appendChild(root);
  let dispose = null; // tears down the active mode
  let cur = null;     // {room, id} of what the card shows, null = no card
  const subs = { exit: [], progress: [], layout: [] };
  const fire = (evt, arg) => subs[evt].forEach((cb) => { try { cb(arg); } catch (e) { console.error(`tutorial '${evt}' listener failed:`, e); } });
  // with a hub listening, lists live there: the card only ever holds an exercise
  const wired = () => subs.exit.length > 0;
  const app = panelEl.closest('#app') || document.body;
  app.classList.add('academy-stage');
  let lh = !!STORE.leftHanded;
  // a mouse-clicked button keeps focus, and then Space (charge the shot) would press it again
  root.addEventListener('click', (e) => { if (e.detail > 0) { const el = e.target.closest('button, input[type=checkbox]'); if (el) el.blur(); } });

  const hlBall = (id) => { if (typeof game.highlightBall === 'function') game.highlightBall(id); };
  const leave = () => { if (dispose) { try { dispose(); } catch (e) { /* ignore */ } dispose = null; } };
  // ---------------------------------------------------------- the card: header, collapse to a pill, what it covers
  let userMin = false; let autoMin = false;
  // The side rooms (free table, shot coach) are a table first: their card is a drawer that folds to two buttons. Where it would
  // push the shoot button and the spin ball into the middle of the table, those hide while the drawer is open.
  let drawer = null;                    // { label, extra } while such a room is running
  const tight = () => document.documentElement.classList.contains('compact') || innerWidth < 1150;
  const tuck = () => { if (drawer && tight()) setMin(true); };
  function setDrawer(d, folded) { drawer = d; root.classList.add('tt-drawer'); root.querySelector('.tt-min-btn').before(...(d.extra || [])); setMin(folded); }
  window.addEventListener('resize', () => { if (drawer) paintMin(); });
  const panelShown = () => !panelEl.classList.contains('collapsed');
  function insets() {
    const stage = document.getElementById('stage');
    if (!cur || !stage || !panelShown() || userMin || autoMin || app.classList.contains('academy-cine')) return { right: 0 };
    return { right: Math.max(0, Math.round(stage.offsetLeft + stage.offsetWidth - panelEl.offsetLeft)) };
  }
  function paintMin() {
    const min = userMin || autoMin;
    app.classList.toggle('academy-min', min);
    app.classList.toggle('academy-setup', !!drawer && !min && tight());
    if (min) cat?.hide(); else speak?.();
    root.classList.toggle('tt-min', min);
    const b = root.querySelector('.tt-min-btn');
    if (b) { b.replaceChildren(...(drawer ? [min ? drawer.label : 'Vào đánh'] : [iconEl(min ? 'chevron-down' : 'chevron-up', 18)])); b.setAttribute('aria-label', drawer ? (min ? drawer.label : 'Vào đánh') : min ? 'Mở thẻ hướng dẫn' : 'Thu gọn thẻ để nhìn bàn'); b.setAttribute('aria-expanded', String(!min)); }
    fire('layout', insets());
  }
  function setMin(on) { userMin = !!on; autoMin = false; paintMin(); }
  function header(title, back, kicker) {
    const toggle = () => setMin(!(userMin || autoMin));
    const leaveBtn = wired() ? () => exit() : back;
    return h('div', { class: 'tt-head' },
      leaveBtn ? h('button', { class: 'tt-btn small tt-back', type: 'button', 'aria-label': wired() ? 'Về Học viện' : 'Quay lại', title: wired() ? 'Về Học viện' : 'Quay lại', onclick: leaveBtn }, iconEl('chevron-left', 20)) : null,
      h('div', { class: 'tt-titles', onclick: () => { if (userMin || autoMin) setMin(false); } }, kicker ? h('div', { class: 'tt-kicker' }, kicker) : null, h('div', { class: 'tt-title' }, title)),
      h('span', { class: 'tt-dot', 'aria-hidden': 'true' }),
      !wired() && back && back !== home ? h('button', { class: 'tt-btn small tt-home', type: 'button', 'aria-label': 'Trang chính', onclick: home }, iconEl('home', 18)) : null,
      h('button', { class: 'tt-btn small tt-min-btn', type: 'button', 'aria-label': 'Thu gọn thẻ để nhìn bàn', 'aria-expanded': 'true', onclick: toggle }, iconEl('chevron-up', 18)));
  }
  // ---------------------------------------------------------- lower third: captions over the picture, and the cat that shows what they mean
  let capPlace = null;                  // fits the caption into its strip
  new ResizeObserver(() => capPlace?.()).observe(document.getElementById('stage'));
  let speak = null;                     // sends the cat to the caption on the screen
  /**
   * Fills the root with: a box for pictures and long material (hidden while empty), the caption, and one row of controls.
   * spots(): the things on the table a caption may mean. Returns { box, line, row, say }.
   */
  function cinema(head, spots) {
    root.classList.add('tt-cine', 'tt-player'); app.classList.add('academy-cine');
    const box = h('div', { class: 'tt-box' }), line = h('div', { class: 'tt-line' }), row = h('div', { class: 'tt-row' }, head);
    root.append(box, line, row);
    let text = '';
    app.style.removeProperty('--cap-h');
    /** Between the power bar and the shoot button, wherever a camera cutout has moved them, and never longer than its place: the letters
     *  get a little smaller first, then the strip higher (it stays so for the lesson, or the table would jump with every caption). */
    const place = () => {
      const a = app.getBoundingClientRect(), side = (id, get) => { const e = document.getElementById(id); return e?.offsetWidth ? Math.max(0, Math.round(get(e.getBoundingClientRect()))) + 10 : null; };
      const l = side('power-panel', (r) => r.right - a.left), r = side('shoot-cluster', (q) => a.right - q.left);
      if (l !== null) app.style.setProperty('--cap-l', `${l}px`);
      if (r !== null) app.style.setProperty('--cap-r', `${r}px`);
      if (userMin || autoMin || !line.clientHeight) return;
      line.style.fontSize = '';
      const over = () => line.scrollHeight - line.clientHeight;
      for (let px = parseFloat(getComputedStyle(line).fontSize); over() > 1 && px > 12.5;) line.style.fontSize = `${px -= 0.5}px`;
      if (over() > 1) app.style.setProperty('--cap-h', `${Math.min(Math.round(innerHeight * 0.6), panelEl.offsetHeight + over() + 2)}px`);
    };
    capPlace = place;
    speak = () => {
      if (!cat || !text) return;
      const s = document.getElementById('stage').getBoundingClientRect(), p = panelEl.getBoundingClientRect(), b = box.getBoundingClientRect();
      cat.follow(text, spots(), { left: Math.max(p.left - s.left, b.width ? b.right - s.left : 0), right: s.right - p.right, top: 60, bottom: s.bottom - p.top });
    };
    return {
      box, line, row,
      /** html: a caption; kind: 'ok' | 'bad' for a verdict */
      say(html, kind) {
        line.className = `tt-line${kind ? ` tt-status ${kind}` : ''}`;
        line.innerHTML = html; line.scrollTop = 0;
        line.style.animation = 'none'; void line.offsetWidth; line.style.animation = '';
        text = line.textContent;
        place();
        cat?.mood(kind === 'ok' ? 'glad' : kind === 'bad' ? 'sorry' : '');
        if (!(userMin || autoMin)) speak();
      },
      fit() { box.hidden = ![...box.children].some((e) => e.childNodes.length); place(); fire('layout', insets()); },
    };
  }
  /** Ball, pocket and marker positions in the words of guide-cat.js. */
  function spotsOf({ pocket, markers = [], target }) {
    const on = (game.balls || []).filter((b) => !b.pocketed), ball = (id) => { const b = on.find((x) => x.id === id); return b && { x: b.pos.x, z: b.pos.z }; };
    const mark = (k) => markers.find((m) => m.kind === k), P = pocket != null && TABLE.pockets[pocket];
    return { cue: ball(0), ball: ball(target ?? on.find((b) => b.id !== 0)?.id), pocket: P && { x: P.x, z: P.z }, zone: mark('zone'), ghost: mark('ghost'), rail: mark('point') || { x: 0, z: -TABLE.W / 2 } };
  }
  document.getElementById('view')?.addEventListener('pointerdown', () => cat?.rest());   // nothing stands in the line of sight while aiming

  /** every screen starts here: ends the running mode, empties the card */
  function screen(player, what) {
    speak = null; capPlace = null; cat?.hide(); root.classList.remove('tt-cine'); app.classList.remove('academy-cine');
    leave(); root.textContent = ''; root.classList.toggle('tt-player', !!player); root.scrollTop = 0;
    delete root.dataset.result;
    if (what !== undefined) cur = what;
    app.classList.toggle('academy-live', !!cur);
    userMin = false; autoMin = false; drawer = null; root.classList.remove('tt-drawer'); paintMin();
  }
  /** nothing running, nothing shown */
  function idle() { screen(false, null); }
  /** the user leaves an exercise: back to the hub */
  function exit() {
    const was = cur || { room: 'lessons' };
    idle();
    if (game.setPanelOpen) game.setPanelOpen(false);
    fire('exit', { room: was.room, id: was.id, section: SECTION[was.room] || 'path' });
  }
  // on a phone the card steps aside while the balls roll, and comes back with the result
  let backTimer = 0;
  game.on('shoot', () => {
    clearTimeout(backTimer); cat?.rest();
    if (drawer) { tuck(); return; }
    if (app.classList.contains('academy-cine') || !cur || userMin || !panelShown() || !document.documentElement.classList.contains('compact')) return;
    autoMin = true; paintMin();
  });
  game.on('stopped', () => { if (autoMin) backTimer = setTimeout(() => { if (!autoMin) return; autoMin = false; paintMin(); const r = root.querySelector('.tt-status.ok, .tt-status.bad'); if (r) r.scrollIntoView({ block: 'nearest' }); }, 900); });
  game.on('panel', () => fire('layout', insets()));
  const item = ({ lead, title, sub, trail, onclick }) => h('button', { class: 'tt-item', type: 'button', onclick },
    lead != null ? h('span', { class: 'tt-lead' }, lead) : null,
    h('span', { class: 'tt-grow' }, h('span', { class: 'tt-item-t' }, title), sub ? h('span', { class: 'tt-sub' }, sub) : null),
    trail != null ? h('span', { class: 'tt-trail' }, trail) : null,
    h('span', { class: 'tt-chev' }, icon('chevron-right', 16)));
  const list = (...kids) => h('div', { class: 'tt-list' }, ...kids);
  const tick = (done, n) => h('span', { class: `tt-tick ${done ? 'done' : ''}` }, done ? '✓' : n);
  const doneCount = (set) => set.filter((l) => STORE.lessons[l.id] && STORE.lessons[l.id].done).length;
  const starCount = () => POSITIONS.reduce((s, p) => s + ((STORE.positions[p.id] && STORE.positions[p.id].stars) || 0), 0);

  // ---------------------------------------------------------- home
  function home() {
    if (wired()) { idle(); return; }
    screen(false, { room: 'lessons' });
    const done = doneCount(LESSONS);
    const next = LESSONS.findIndex((l) => !(STORE.lessons[l.id] && STORE.lessons[l.id].done));
    const L = LESSONS[next];
    const step = L ? ((STORE.lessons[L.id] || {}).step || 0) : 0;
    const started = done > 0 || step > 0;
    root.append(
      h('h1', null, 'Huấn luyện'),
      h('div', { class: 'tt-resume' },
        h('div', { class: 'tt-sub' }, L ? `Bài ${next + 1}/${LESSONS.length}${step ? ` · bước ${Math.min(step + 1, L.steps.length)}/${L.steps.length}` : ''}` : 'Đã học xong tất cả bài'),
        h('div', { class: 'tt-resume-t' }, L ? L.title : 'Thử sức với các thế bi kinh điển'),
        h('div', { class: 'tt-bar' }, h('i', { style: `width:${Math.round((100 * done) / LESSONS.length)}%` })),
        btn(L ? (started ? 'Tiếp tục học' : 'Bắt đầu học') : 'Luyện thế bi', L ? () => startLesson(next, step) : positionList, 'primary block')),
      list(
        item({ lead: icon('graduation-cap', 18), title: 'Bài học', sub: 'Từ cầm cơ đến đọc bàn', trail: `${done}/${LESSONS.length}`, onclick: lessonList }),
        item({ lead: icon('crosshair', 18), title: 'Tập ngắm', sub: 'Ba cách ngắm dễ hơn bi ma', trail: `${doneCount(AIM_STAGES)}/${AIM_STAGES.length}`, onclick: aimList }),
        item({ lead: icon('layout-grid', 18), title: 'Phòng tập tự do', sub: 'Tự bày bi, đánh thoải mái', onclick: freeRoom }),
        item({ lead: icon('eye', 18), title: 'Bài tập nhìn', sub: 'Chỉ dùng mắt, có chấm điểm', onclick: visionList }),
        item({ lead: icon('target', 18), title: 'Luyện thế bi', sub: `${POSITIONS.length} thế kinh điển, không vạch ngắm`, trail: `${starCount()}/${POSITIONS.length * 3} ★`, onclick: positionList }),
        item({ lead: icon('zap', 18), title: 'Luyện tập', sub: 'Cú ngẫu nhiên, có thống kê', onclick: drillList }),
        item({ lead: icon('sparkles', 18), title: 'Gợi ý cú đánh', sub: 'Ba cú tốt nhất trên bàn hiện tại', onclick: coachView }),
        item({ lead: icon('keyboard', 18), title: KT('Phím tắt', 'Thao tác chạm'), sub: 'Cách điều khiển', onclick: keysView })),
    );
  }

  // ---------------------------------------------------------- Phòng tập tự do (free practice room)
  const LAYOUT_KEY = 'billiard-trainer.layouts.v1';
  const loadLayouts = () => { try { return sanitizeSavedLayouts(JSON.parse(localStorage.getItem(LAYOUT_KEY) || '[]')); } catch (e) { return []; } };
  const storeLayouts = (list) => { try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(list)); return true; } catch (e) { return false; } };

  function freeRoom() {
    screen(false, { room: 'free' });
    const session = makeSession(game, true);
    const fs = STORE.free;
    let cancelPick = null; let hintShown = false;
    const stopPick = () => { if (cancelPick) { try { cancelPick(); } catch (e) { /* ignore */ } cancelPick = null; } showCancel(false); };
    dispose = () => { stopPick(); session.dispose(); };

    const msgEl = h('div', { class: 'tt-status tt-sticky', style: 'display:none' });
    let ready = false;                  // the set-up below also reports what it does
    const say = (t, kind) => {
      if (!t || (Array.isArray(t) && !t.length)) { msgEl.style.display = 'none'; return; }
      if (ready && userMin) game.toast([].concat(t).filter(Boolean).join(' '), 2600);   // the card is folded: say it over the table
      msgEl.style.display = ''; msgEl.className = `tt-status tt-sticky ${kind === 'ok' ? 'ok' : kind === 'bad' ? 'bad' : ''}`; msgEl.textContent = '';
      if (Array.isArray(t)) msgEl.append(h('ul', null, ...t.filter(Boolean).map((x) => h('li', null, x)))); else msgEl.append(t);
    };
    const layoutNow = () => (typeof game.getLayout === 'function' ? game.getLayout()
      : (game.balls || []).filter((b) => !b.pocketed).map((b) => ({ id: b.id, x: b.pos.x, z: b.pos.z })));
    const clearHint = () => { if (hintShown) { hintShown = false; game.showMarkers([]); game.highlightPocket(null); hlBall(null); hintEl.textContent = ''; } };
    const section = (title, ...kids) => h('div', { class: 'tt-sec' }, h('div', { class: 'tt-sec-t' }, title), ...kids);
    const row = (...kids) => h('div', { class: 'tt-actions tight' }, ...kids);

    // --- table
    const nSel = h('select', { class: 'tt-sel' }, ...Array.from({ length: FREE_MAX_BALLS - FREE_MIN_BALLS + 1 }, (_, i) => h('option', { value: i + FREE_MIN_BALLS }, `${i + FREE_MIN_BALLS} bi`)));
    nSel.value = String(clamp(fs.n || 5, FREE_MIN_BALLS, FREE_MAX_BALLS));
    nSel.addEventListener('change', () => { fs.n = Number(nSel.value); saveStore(); });
    const tableSec = section('Bàn',
      row(btn('Xếp 9 bi', () => { clearHint(); tuck(); game.setRack('9ball'); say('Đã xếp 9 bi.'); }, 'small'), btn('Xếp 8 bi', () => { clearHint(); tuck(); game.setRack('8ball'); say('Đã xếp 8 bi.'); }, 'small'),
        btn('Bàn trống', () => { clearHint(); tuck(); game.setRack('empty'); say('Bàn trống: chỉ còn bi cái.'); }, 'small')),
      row(nSel, btn('Bàn ngẫu nhiên', () => {
        clearHint(); const list = randomScatter(Number(nSel.value));
        if (!list) { say('Không rải được bi, thử lại.', 'bad'); return; }
        tuck(); game.setLayout(list); say(`Đã rải ${Number(nSel.value)} bi mục tiêu ngẫu nhiên.`);
      }, 'small')));

    // --- add / remove balls
    const idSel = h('select', { class: 'tt-sel' }, ...Array.from({ length: 15 }, (_, i) => h('option', { value: i + 1 }, `Bi số ${i + 1}`)));
    const syncId = () => { const f = nextFreeBallId(layoutNow()); if (f != null) idSel.value = String(f); };
    function startAdd() {
      stopPick();
      const id = Number(idSel.value);
      if (layoutNow().some((b) => b.id === id)) { say(`Bi số ${id} đã có trên bàn. Chọn số khác hoặc bỏ nó trước.`, 'bad'); return; }
      if (!game.pickPoint || typeof game.addBall !== 'function') { say('Bản này chưa hỗ trợ thêm bi.', 'bad'); return; }
      tuck();
      say(`${KT('Bấm vào chỗ trống trên bàn', 'Chạm vào chỗ trống trên bàn')} để đặt bi số ${id} (${KT('Esc để hủy', 'nút Hủy chọn để hủy')}).`);
      cancelPick = game.pickPoint((pt) => {
        cancelPick = null; showCancel(false); if (!pt) { say('Đã hủy.'); return; }
        const chk = canPlaceBall(layoutNow(), pt);
        if (!chk.ok) { say(chk.reason + ' Bấm "Thêm bi" để thử lại.', 'bad'); return; }
        clearHint();
        if (game.addBall(id, pt.x, pt.z)) { say(`Đã thêm bi số ${id}.`, 'ok'); syncId(); } else say('Không đặt được bi ở đó.', 'bad');
      });
      showCancel(true);
    }
    function startRemove() {
      stopPick();
      if (!game.pickBall || typeof game.removeBall !== 'function') { say('Bản này chưa hỗ trợ bỏ bi.', 'bad'); return; }
      tuck();
      say(`${KT('Bấm vào bi muốn bỏ (Esc để hủy)', 'Chạm vào bi muốn bỏ (nút Hủy chọn để hủy)')}. Bi cái không bỏ được.`);
      cancelPick = game.pickBall((id) => {
        cancelPick = null; showCancel(false); if (id == null) { say('Đã hủy.'); return; }
        if (id === 0) { say('Bi cái không bỏ được.', 'bad'); return; }
        clearHint(); game.removeBall(id); say(`Đã bỏ bi số ${id}.`, 'ok'); syncId();
      });
      showCancel(true);
    }
    // phones have no Esc key: an in-panel Hủy button while a point/ball pick is active (prefers the engine's game.cancelPick)
    const cancelBtn = btn('Hủy', () => { if (typeof game.cancelPick === 'function') game.cancelPick(); else { stopPick(); say('Đã hủy.'); } showCancel(false); }, 'small');
    cancelBtn.style.display = 'none';
    function showCancel(on) { cancelBtn.style.display = on && isTouch() ? '' : 'none'; }
    const ballSec = section('Thêm / bớt bi', row(idSel, btn('Thêm bi', startAdd, 'small'), btn('Bỏ bi', startRemove, 'small'), cancelBtn));

    // --- cue ball in hand
    const bih = h('input', { type: 'checkbox' });
    bih.addEventListener('change', () => {
      if (typeof game.setBallInHand !== 'function') { say('Bản này chưa hỗ trợ bóng trong tay.', 'bad'); bih.checked = false; return; }
      game.setBallInHand(bih.checked); tuck();
      if (!bih.checked || !userMin) say(bih.checked ? 'Bóng trong tay: kéo bi cái tới chỗ bạn muốn rồi thả.' : 'Đã tắt bóng trong tay.');   // folded: the table already says it
    });
    session.on('ballInHand', () => say('Đã đặt bi cái.', 'ok'));
    const handSec = section('Bi cái', h('label', { class: 'tt-toggle' }, bih, 'Bóng trong tay (đặt bi cái tự do)'));

    // --- guide / aim line / camera
    const gSeg = h('div', { class: 'tt-seg' });
    const paintG = () => { alCb.checked = fs.aimLine !== false; [...gSeg.children].forEach((b) => b.classList.toggle('on', b.dataset.g === fs.guide)); };
    [['full', 'Đường đi'], ['ghost', 'Bi ma'], ['off', 'Tắt']].forEach(([id, label]) => gSeg.append(h('button', { type: 'button', 'data-g': id, onclick: () => game.setGuide(id) }, label))); // the 'guide' listener paints and saves
    const alCb = h('input', { type: 'checkbox' }); alCb.checked = fs.aimLine !== false;
    alCb.addEventListener('change', () => { if (game.setAimLine) game.setAimLine(alCb.checked); });
    const camRow = row(...[['stand', 'Đứng nhìn'], ['stance', 'Xuống bộ'], ['top', 'Từ trên'], ['free', 'Tự do'], ['overlap', 'Độ chồng']].map(([m, t]) => btn(t, () => { game.setCameraMode(m); tuck(); }, 'small')));
    const viewSec = section('Hướng dẫn & góc nhìn', gSeg, h('label', { class: 'tt-toggle' }, alCb, KT('Vạch ngắm (phím L)', 'Vạch ngắm')), camRow);

    // --- reset + hint
    const hintEl = h('div');
    function hint() {
      stopPick(); clearHint();
      if (game.state === 'rolling' || game.state === 'replay') { say('Chờ bi dừng rồi hãy xin gợi ý.'); return; }
      const balls = layoutToBalls(layoutNow());
      if (!balls.some((b) => b.id === 0) || balls.length < 2) { say('Trên bàn chưa có bi mục tiêu. Hãy xếp hoặc thêm bi.', 'bad'); return; }
      const best = bestShots(balls, {}).find((a) => a.makeable && !a.blocked);
      if (!best) { say('Không có cú nào đánh được từ vị trí bi cái này (bị chắn hoặc góc quá lớn). Thử đổi chỗ bi cái.', 'bad'); return; }
      say('');
      hintShown = true;
      game.highlightPocket(best.pocket); hlBall(best.targetId);
      game.showMarkers([...markersFor(best, { cueLine: true, extend: true, tangent: best.recommended.spinY <= 0.1, roll: best.recommended.spinY > 0.1 }), { kind: 'zone', x: best.cueAfterPoint.x, z: best.cueAfterPoint.z, r: 0.2, color: COL.zone }]);
      hintEl.textContent = '';
      hintEl.append(h('div', { class: 'tt-card' }, h('b', null, `${ballNameVi(best.targetId)} → ${pocketNameVi(best.pocket)} (${best.fraction.label})`), h('ul', null, ...best.explanation.slice(0, 2).map((t) => h('li', null, t))),
        best.explanation.length > 2 ? h('details', null, h('summary', { class: 'tt-dim' }, 'Giải thích chi tiết'), h('ul', null, ...best.explanation.slice(2).map((t) => h('li', null, t)))) : null),
        row(btn('Ngắm giúp tôi', () => { tuck(); game.aimAt(best.ghost.x, best.ghost.z); game.setShot({ power: best.recommended.power, spinX: best.recommended.spinX, spinY: best.recommended.spinY }); game.toast(KT('Đã ngắm — bấm phím 2 để xuống bộ rồi bắn', 'Đã ngắm — bấm nút Xuống bộ rồi bắn'), 1600); }, 'primary small'),
          btn('Tắt gợi ý', clearHint, 'small')));
    }
    const actSec = section('Cú đánh', row(btn(KT('Đặt lại (T)', 'Đặt lại'), () => game.undoShot(), 'small primary'), btn('Gợi ý cú này', hint, 'small')), hintEl);
    session.key((e) => { if (!e.repeat && keyIs(e, 'KeyT', 't', 'T')) game.undoShot(); });
    session.on('reset', ({ reason }) => { stopPick(); clearHint(); say(reason === 'rack' ? 'Đã xếp bàn mới.' : 'Đã đặt lại bi như trước cú đánh.'); syncId(); });

    // --- saved layouts
    const nameIn = h('input', { type: 'text', class: 'tt-input', placeholder: 'Tên bàn (vd: thế khó 1)', maxlength: 40 });
    const listEl = h('div');
    function paintSaved() {
      listEl.textContent = '';
      const list = loadLayouts();
      if (!list.length) { listEl.append(h('div', { class: 'tt-dim' }, 'Chưa có bàn nào được lưu.')); return; }
      list.forEach((it) => listEl.append(h('div', { class: 'tt-saved' },
        h('div', { class: 'tt-grow' }, h('div', { style: 'font-weight:600' }, it.name), h('div', { class: 'tt-sub' }, `${it.balls.length - 1} bi`)),
        btn('Tải', () => { stopPick(); clearHint(); tuck(); game.setLayout(it.balls); say(`Đã tải bàn "${it.name}".`, 'ok'); syncId(); }, 'small primary'),
        btn('Xóa', () => { if (!storeLayouts(loadLayouts().filter((x) => x.name !== it.name))) say('Không xóa được (bộ nhớ không ghi được).', 'bad'); paintSaved(); }, 'small'))));
    }
    function saveCurrent() {
      const balls = layoutNow(); const nm = nameIn.value.trim();
      if (!balls.some((b) => b.id === 0)) { say('Không có bi cái để lưu.', 'bad'); return; }
      if (!nm) { say('Hãy gõ tên cho bàn trước khi lưu.', 'bad'); nameIn.focus(); return; }
      if (storeLayouts(upsertSavedLayout(loadLayouts(), nm, balls))) { say(`Đã lưu bàn "${nm}".`, 'ok'); nameIn.value = ''; } else say('Không lưu được: bộ nhớ của ứng dụng không ghi được.', 'bad');
      paintSaved();
    }
    nameIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') saveCurrent(); });
    const saveSec = section('Bàn đã lưu', row(nameIn, btn('Lưu bàn', saveCurrent, 'small primary')), listEl);

    session.on('shoot', () => { stopPick(); clearHint(); });
    session.on('stopped', (ev) => {
      const potted = (ev.pocketed || []).filter((p) => p.id !== 0).map((p) => p.id);
      say([potted.length ? `Vào bi: ${potted.map((i) => 'số ' + i).join(', ')}.` : 'Không vào bi nào.', ev.scratch ? 'Bi cái rơi lỗ (hỏng bi cái).' : '', 'Bấm "Đặt lại" để đánh lại cú này.'], potted.length ? 'ok' : '');
      syncId();
    });

    root.append(header('Phòng tập tự do', home, 'Phòng tập'),
      h('p', { class: 'tt-dim' }, 'Bàn của bạn: bày bi tùy ý, đánh bao nhiêu lần cũng được, đặt lại không giới hạn.'),
      msgEl, tableSec, ballSec, handSec, actSec, viewSec, saveSec);
    paintG(); paintSaved();
    setDrawer({ label: 'Bày bi', extra: [h('button', { class: 'tt-btn small tt-quick', type: 'button', onclick: () => game.undoShot() }, 'Đặt lại')] }, true);

    // initial state: a 9-ball rack, full guidance, every camera
    game.lockInput({}); if (game.allowCameras) game.allowCameras(null);
    game.setRack('9ball'); game.setGuide(fs.guide); if (game.setAimLine) game.setAimLine(fs.aimLine !== false);
    if (typeof game.setBallInHand === 'function') game.setBallInHand(false);
    game.setCameraMode('stand'); syncId(); ready = true;
    // only now: the setup above must not overwrite the saved choice with the previous mode's values
    session.on('guide', ({ level, aimLine }) => { fs.guide = level; fs.aimLine = aimLine; saveStore(); paintG(); });
  }

  // ---------------------------------------------------------- Tập ngắm (aim trainer) list
  function aimList() {
    if (wired()) { exit(); return; }
    screen(false, { room: 'aim' });
    root.append(header('Tập ngắm', home),
      h('p', { class: 'tt-dim' }, 'Ngắm bằng bi ma khó vì bi ma không có thật. Ở đây bạn tập mắt từng bước, từ dễ đến khó: mỗi bước dạy một cách ngắm và có bài tập chấm điểm.'));
    root.append(list(AIM_STAGES.map((l, i) => {
      const st = STORE.lessons[l.id] || {};
      return item({ lead: tick(st.done, i + 1), title: l.title, sub: `${l.summary} · ${l.steps.length} phần`, onclick: () => startLesson(i, st.done ? 0 : (st.step || 0), AIM_STAGES, aimList) });
    })));
    root.append(h('p', { class: 'tt-dim' }, 'Mẹo: làm lần lượt 1 → 5. Bạn có thể quay lại bước nào cũng được.'));
  }

  // ---------------------------------------------------------- keys
  function keysView() {
    screen(false, { room: 'keys' });
    root.append(header(KT('Phím tắt', 'Thao tác chạm'), home),
      h('table', { class: 'tt-keys' }, ...keyRows(isTouch()).map(([k, v]) => h('tr', null, h('td', null, k), h('td', null, v)))));
  }

  // ---------------------------------------------------------- lesson list
  function lessonList() {
    if (wired()) { exit(); return; }
    screen(false, { room: 'lessons' });
    root.append(header('Bài học', home), list(LESSONS.map((l, i) => {
      const st = STORE.lessons[l.id] || {};
      return item({ lead: tick(st.done, i + 1), title: l.title, sub: `${l.summary} · ${l.steps.length} bước`, onclick: () => startLesson(i, st.done ? 0 : (st.step || 0)) });
    })));
  }

  // ---------------------------------------------------------- lesson player
  function startLesson(li, si = 0, set = LESSONS, back = lessonList, label) {
    const room = set === AIM_STAGES ? 'aim' : 'lessons';
    const L = set[li];
    screen(true, { room, id: L.id });
    const chapter = CHAPTERS.find((c) => c.items.includes(`${room}:${L.id}`));
    const kicker = [room === 'aim' ? `Ngắm ${li + 1}` : `${label || 'Bài'} ${li + 1}`, chapter && chapter.title].filter(Boolean).join(' · ');
    STORE.last = `${room}:${L.id}`; saveStore();
    let dir = 'next';
    const lessonSession = makeSession(game, true);
    let stepSession = null;
    let stepIdx = clamp(si, 0, L.steps.length - 1);
    let stepDone = false;
    dispose = () => {
      if (stepSession) stepSession.dispose(); lessonSession.dispose();
    };

    function render() {
      if (autoMin) { autoMin = false; }
      if (stepSession) stepSession.dispose();
      stepSession = makeSession(game, false);
      stepDone = false;
      const step = L.steps[stepIdx];
      root.textContent = '';
      delete root.dataset.result;
      root.classList.add('tt-player');
      const btnEl = h('div', { class: 'tt-actions' });
      const bodyEl = h('div');
      const figEl = h('div', { class: 'tt-media' }); const legendEl = h('div'); const moreEl = h('div');
      const nextBtn = btn('', () => { if (page < pages.length - 1 && !verdict) { page++; tell(); } else next(); }, 'primary');
      let pages = [], page = 0, verdict = null;
      /** The caption: the verdict of the last shot, else the paragraph of the step that is being read. */
      function tell() {
        const more = !verdict && page < pages.length - 1, title = `<b class="tt-line-t">${step.title}</b>`;
        if (verdict) film.say(verdict.html, verdict.kind);
        else film.say((page === 0 ? title : '') + (pages[page] || (page === 0 ? '' : title)));
        nextBtn.textContent = more ? 'Đọc tiếp ›' : stepIdx === L.steps.length - 1 ? 'Hoàn thành ✓' : 'Tiếp ›';
        nextBtn.disabled = ready && !more && needs && !stepDone;
      }
      const skipBtn = btn('Bỏ qua bước', next, 'ghost');
      const ui = {
        status(t, kind = 'info') {
          if (!t || (Array.isArray(t) && !t.length)) { verdict = null; delete root.dataset.result; tell(); return; }
          if (kind !== 'info') root.dataset.result = kind;
          verdict = { kind: kind === 'info' ? '' : kind, html: h('div', null, ...(Array.isArray(t) ? t.filter(Boolean).map((x, i) => h(i ? 'span' : 'b', null, x, ' ')) : [t])).innerHTML };
          tell();
        },
        done(t) {
          stepDone = true; nextBtn.classList.add('good'); skipBtn.style.display = 'none';
          if (t) ui.status(t, 'ok'); else tell();
        },
        buttons(list, append) { if (!append) btnEl.textContent = ''; list.forEach((b) => btnEl.append(b)); },
        need() { needs = true; },
        refreshBody() { drawBody(); if (ready) { film.fit(); tell(); } },
        handToggle() { bodyEl.after(handToggleEl()); },
        checklist() { bodyEl.after(checklistEl()); },
        planList() { bodyEl.after(planEl()); },
      };
      let needs = false; let ready = false;
      function drawBody() {
        bodyEl.innerHTML = (step.body ? step.body(lh, null) : []).join('');
        // plain paragraphs are read out one by one; tables, lists and pictures go into the box
        const said = [...bodyEl.children].filter((e) => e.tagName === 'P' && !e.querySelector('img, svg, .tt-photos'));
        pages = said.map((e) => { e.remove(); return e.innerHTML; });
        page = Math.min(page, Math.max(0, pages.length - 1));
        fillPhotos(bodyEl);
        figEl.textContent = ''; legendEl.textContent = ''; moreEl.textContent = '';
        const drawing = () => h('div', { class: 'tt-fig', html: step.fig(lh) + (step.extraFig ? step.extraFig(lh) : '') });
        if (step.legend) legendEl.append(h('ul', { class: 'tt-legend', html: step.legend(lh).map(([cl, t]) => `<li class="${cl}">${t}</li>`).join('') }));
        if (step.photos) {
          // real people first; the drawing is one tap away unless the step needs its geometry (showFig)
          figEl.append(h('div', { class: 'tt-photos tt-hero', 'data-photos': step.photos }));
          fillPhotos(figEl);
          if (step.fig) moreEl.append(step.showFig ? drawing() : h('details', { class: 'tt-more' }, h('summary', null, 'Xem thêm hình vẽ'), drawing()));
        } else if (step.fig) figEl.append(drawing());
      }
      const ctx = makeStepCtx(game, stepSession, ui, spotsOf);
      ctx.lh = lh;
      const film = cinema(header(SHORT_TITLE[L.id] || L.title, () => { saveLesson(); back(); }, kicker), () => ctx.spots());
      const prevBtn = btn('‹ Trước', prev, '');
      prevBtn.disabled = stepIdx === 0;
      film.box.append(figEl, legendEl, bodyEl, moreEl);
      film.row.append(btnEl, h('div', { class: 'tt-nav' }, prevBtn, skipBtn, nextBtn));
      root.append(h('div', { class: 'tt-dots', 'aria-label': `Bước ${stepIdx + 1} trên ${L.steps.length}` }, ...L.steps.map((_, i) => h('i', { class: i < stepIdx ? 'past' : i === stepIdx ? 'on' : '' }))));
      drawBody();
      try { step.setup(ctx); } catch (e) { console.error('tutorial step setup failed', e); ui.status('Không thiết lập được bước này: ' + e.message, 'bad'); }
      // steps that wait for an action disable Next; steps that never call a waiter are free to continue
      if (stepDone || !needs) skipBtn.style.display = 'none';
      // steps without a scored goal still need a way back after a free shot
      stepSession.on('stopped', () => { if (!ctx.ownsShots && !ctx.hasRetry()) ctx.retryButton(false); });
      ready = true;
      film.fit(); paintMin(); tell();
      handLive = () => { drawBody(); film.fit(); tell(); };
    }
    function handToggleEl() {
      const cb = h('input', { type: 'checkbox' });
      cb.checked = lh;
      cb.addEventListener('change', () => { lh = cb.checked; STORE.leftHanded = lh; saveStore(); if (handLive) handLive(); });
      return h('label', { class: 'tt-toggle' }, cb, 'Thuận tay trái (đổi chiều hình và chữ)');
    }
    function planEl() {
      const items = ['Luyện 3 buổi, mỗi buổi 30 phút.', 'Làm ít nhất 2 bài tập nhìn mỗi tuần.', 'Hoàn thành 5 thế bi Cơ bản đủ 3 sao.', 'Ghi lại số cú vào / tổng số cú sau mỗi buổi.', 'Tập quy trình một cú đánh ở mọi cú.'];
      const wrap = h('div'); const ck = STORE.checks.plan || (STORE.checks.plan = {});
      items.forEach((t, i) => { const cb = h('input', { type: 'checkbox' }); cb.checked = !!ck[i]; const row = h('label', { class: `tt-check ${ck[i] ? 'on' : ''}` }, cb, h('span', null, t)); cb.addEventListener('change', () => { ck[i] = cb.checked; row.classList.toggle('on', cb.checked); saveStore(); }); wrap.append(row); });
      return wrap;
    }
    function checklistEl() {
      const items = ['Tôi nắm cơ lỏng bằng 3 ngón, cổ tay buông thẳng.', 'Tay cầm cơ nắm sau điểm cân bằng; cẳng tay thẳng đứng khi chạm bi.', `${cap(W(lh).backFoot)} đứng trên đường cơ; ${W(lh).frontFoot} chếch ra trước, rộng bằng vai.`,
        'Tôi cúi người từ hông, cằm thấp sát cơ, mắt nằm trên đường cơ.', 'Cầu tay cách bi cái 15–20 cm, bàn tay cầu đứng yên khi đẩy.', 'Tôi tập cơ 2–3 lần, kéo chậm, dừng, đẩy êm qua bi.', 'Sau cú đánh tôi giữ yên tư thế 1–2 giây.'];
      const wrap = h('div');
      const ck = STORE.checks.posture || (STORE.checks.posture = {});
      items.forEach((t, i) => {
        const cb = h('input', { type: 'checkbox' }); cb.checked = !!ck[i];
        const row = h('label', { class: `tt-check ${ck[i] ? 'on' : ''}` }, cb, h('span', null, t));
        cb.addEventListener('change', () => { ck[i] = cb.checked; row.classList.toggle('on', cb.checked); saveStore(); });
        wrap.append(row);
      });
      return wrap;
    }
    let handLive = null;
    function saveLesson() {
      const s = STORE.lessons[L.id] || (STORE.lessons[L.id] = {});
      s.step = stepIdx; saveStore();
    }
    function next() {
      if (stepIdx >= L.steps.length - 1) {
        const s = STORE.lessons[L.id] || (STORE.lessons[L.id] = {}); s.done = true; s.step = 0; saveStore();
        finished(); return;
      }
      dir = 'next'; stepIdx++; saveLesson(); render();
    }
    function prev() { if (stepIdx > 0) { dir = 'prev'; stepIdx--; saveLesson(); render(); } }
    // the end of a lesson is a moment of its own, with the next one a tap away
    function finished() {
      const at = PATH.indexOf(`${room}:${L.id}`);
      const after = [...PATH.slice(at + 1), ...PATH.slice(0, at)].find((k) => { const x = lessonOf(k); return !(STORE.lessons[x.id] && STORE.lessons[x.id].done); });
      const n = after ? lessonOf(after) : null;
      screen(false, { room, id: L.id });
      const done = doneCount(LESSONS) + doneCount(AIM_STAGES);
      const film = cinema(header(SHORT_TITLE[L.id] || L.title, back, kicker), () => ({}));
      film.row.append(h('div', { class: 'tt-nav tt-finish' },
        btn(wired() ? 'Về Học viện' : 'Về danh sách', () => (wired() ? exit() : back())),
        n ? btn(`Bài tiếp: ${SHORT_TITLE[n.id] || n.L.title} ›`, () => api.openItem(n.room, n.id), 'primary') : null));
      film.fit(); film.say(`<b class="tt-line-t">Hoàn thành!</b> Bạn đã xong ${done}/${PATH.length} bài trên lộ trình.`, 'ok');
    }
    render();
  }

  // ---------------------------------------------------------- drills
  function drillList() {
    if (wired()) { exit(); return; }
    screen(false, { room: 'drills' });
    root.append(header('Luyện tập', home), h('p', { class: 'tt-dim' }, 'Chọn mức hướng dẫn rồi chọn bài. Giảm dần hướng dẫn để rèn trực giác.'));
    const seg = h('div', { class: 'tt-seg' });
    GUIDE_LEVELS.forEach((g) => seg.append(h('button', { type: 'button', class: STORE.guide === g.id ? 'on' : '', onclick: () => { STORE.guide = g.id; saveStore(); drillList(); } }, g.label)));
    root.append(seg);
    root.append(list(DRILLS.map((d) => {
      const s = drillStats(d.id);
      return item({ title: d.name, sub: d.desc, trail: s.shots ? `${s.made}/${s.shots}` : null, onclick: () => startDrill(d) });
    })));
  }

  function startDrill(d) {
    screen(false, { room: 'drills', id: d.id });
    const session = makeSession(game, true);
    dispose = () => session.dispose();
    let round = null; let shotLevel = null; let feedbackEl; let statsEl; let infoEl; let seg;
    const level = () => STORE.guide;
    const paintSeg = () => [...seg.children].forEach((b) => b.classList.toggle('on', b.dataset.g === level()));

    function build() {
      feedbackEl = h('div'); statsEl = h('div'); infoEl = h('div');
      seg = h('div', { class: 'tt-seg' });
      GUIDE_LEVELS.forEach((g) => seg.append(h('button', { type: 'button', 'data-g': g.id, onclick: () => game.setGuide(g.id) }, g.label)));
      paintSeg();
      root.append(header(d.name, drillList, 'Luyện tập'), infoEl, seg,
        h('div', { class: 'tt-actions' }, btn('Thử lại', retry, ''), btn('Bài mới', newRound, 'primary')),
        feedbackEl, statsEl);
      renderStats();
    }
    function renderStats() { statsEl.textContent = ''; statsEl.append(statBlock(drillStats(d.id))); }

    function newRound() {
      const g = d.kind === 'pot' ? generateLayout({ tier: d.tier }) : generatePositionLayout(d.kind, {});
      if (!g) { game.toast('Không tạo được bài mới, thử lại', 1500); return; }
      round = { ...g, fired: false, finished: false };
      game.setLayout(g.layout);
      game.setCameraMode('stand');
      feedbackEl.textContent = '';
      applyRound(true);
    }
    function roundMarkers() {
      const a = round.analysis; const m = [];
      if (round.zone) m.push({ kind: 'zone', ...round.zone, color: COL.zone });
      if (level() === 'full') m.push({ kind: 'point', x: a.contactPoint.x, z: a.contactPoint.z, color: COL.contact });
      return m;
    }
    function applyRound(fresh) {
      if (!round) return;
      game.setGuide(level()); game.lockInput({ place: true, shoot: round.finished }); game.highlightPocket(round.pocket);
      if (!round.finished) game.showMarkers(roundMarkers());
      if (typeof game.highlightBall === 'function') game.highlightBall(round.targetId);
      if (fresh && level() === 'full') game.setShot({ power: round.analysis.recommended.power, spinX: round.analysis.recommended.spinX, spinY: round.analysis.recommended.spinY });
      infoEl.textContent = '';
      const a = round.analysis;
      infoEl.append(h('div', { class: 'tt-card' },
        h('div', null, `Đánh ${ballNameVi(round.targetId)} vào ${pocketNameVi(round.pocket)}.`),
        round.hint ? h('div', { class: 'tt-sub' }, round.hint) : h('div', { class: 'tt-sub' }, `Góc cắt khó đoán — tự tìm bi ma. Lực gợi ý: ${powerWord(a.recommended.power)}.`)));
    }
    function retry() {
      if (!round) return newRound();
      game.undoShot(); // state is reset by the 'reset' listener, same as the toolbar button
    }
    session.on('reset', ({ reason }) => {
      if (reason !== 'undo' || !round) return;
      round.fired = false; round.finished = false; feedbackEl.textContent = ''; applyRound(false);
    });
    session.on('guide', ({ level: lv }) => { if (lv !== STORE.guide) { STORE.guide = lv; saveStore(); paintSeg(); applyRound(false); } });
    session.on('shoot', () => { if (round) { round.fired = true; shotLevel = level(); } });
    session.on('stopped', (ev) => {
      if (!round || !round.fired || round.finished) return;
      round.finished = true;
      game.lockInput({ place: true, shoot: true });
      const a = round.analysis;
      const fb = shotFeedback(game, a, ev);
      const lines = [...fb.lines];
      let success = fb.made; let inZone = null;
      if (round.zone) {
        inZone = dist(ev.cueFinal, round.zone) <= round.zone.r;
        lines.push(inZone ? 'Bi cái dừng trong vòng xanh.' : `Bi cái dừng cách vòng xanh khoảng ${cm(Math.max(0, dist(ev.cueFinal, round.zone) - round.zone.r))} cm.`);
        success = success && inZone;
      }
      const s = drillStats(d.id);
      const lv = shotLevel;
      s.shots++; (s.byLevel[lv] || (s.byLevel[lv] = { shots: 0, made: 0 })).shots++;
      let pts = 0;
      if (fb.made) pts += 10 + (lv === 'ghost' ? 5 : lv === 'off' ? 10 : 0);
      if (inZone) pts += 10;
      if (success) { s.made++; s.byLevel[lv].made++; s.streak++; s.best = Math.max(s.best, s.streak); } else s.streak = 0;
      s.score += pts; saveStore(); renderStats();
      if (!success) lines.unshift(topFix(a, ev, fb, round.zone ? { zone: round.zone, kind: d.kind } : null));
      lines.push('Bấm "Thử lại" hoặc "Bài mới" để đánh tiếp.');
      feedbackEl.textContent = '';
      root.dataset.result = success ? 'ok' : 'bad';
      feedbackEl.append(h('div', { class: `tt-status ${success ? 'ok' : 'bad'}` }, h('b', null, success ? `Tốt! +${pts} điểm` : 'Chưa được'), h('ul', null, ...lines.filter(Boolean).map((x) => h('li', null, x)))));
      feedbackEl.scrollIntoView({ block: 'nearest' });
      showTruth(game, a, round.zone ? [{ kind: 'zone', ...round.zone, color: COL.zone }] : []);
      game.toast(success ? `+${pts}` : 'Xem phản hồi trên thẻ hướng dẫn', 1200);
    });
    build();
    newRound();
  }

  // ---------------------------------------------------------- coach (gợi ý cú đánh)
  function coachView() {
    screen(false, { room: 'coach' });
    const session = makeSession(game, true);
    dispose = () => session.dispose();
    const listEl = h('div', { class: 'tt-list' }); const detail = h('div');
    root.append(header('Gợi ý cú đánh', home, 'Phòng tập'),
      h('p', { class: 'tt-dim' }, 'Huấn luyện viên xem các bi còn trên bàn và chọn ba cú dễ nhất. Bấm một cú để xem chi tiết.'),
      h('div', { class: 'tt-actions' }, btn('Làm mới', refresh, 'small')), listEl, detail);
    setDrawer({ label: 'Xem gợi ý' }, false);
    let shots = [];
    function tag(a) {
      if (a.blocked) return h('span', { class: 'tt-tag blocked' }, 'Bị chắn');
      return a.difficulty < 0.35 ? h('span', { class: 'tt-tag easy' }, 'Dễ') : a.difficulty < 0.65 ? h('span', { class: 'tt-tag mid' }, 'Vừa') : h('span', { class: 'tt-tag hard' }, 'Khó');
    }
    function refresh() {
      listEl.textContent = ''; detail.textContent = '';
      game.showMarkers([]); game.highlightPocket(null); hlBall(null);
      const note = (t) => listEl.append(h('div', { class: 'tt-status' }, t));
      if (game.state === 'rolling' || game.state === 'replay') { note('Chờ bi dừng rồi bấm "Làm mới".'); return; }
      const balls = (game.balls || []).filter((b) => !b.pocketed);
      if (!balls.some((b) => b.id === 0) || balls.length < 2) { note('Trên bàn chưa có bi mục tiêu. Hãy bày bi hoặc làm bài học trước.'); return; }
      shots = bestShots(balls, {}).slice(0, 3);
      if (!shots.length) { note('Không có cú nào khả thi từ vị trí bi cái hiện tại.'); return; }
      shots.forEach((a, i) => listEl.append(item({ title: `${i + 1}. ${ballNameVi(a.targetId)} → ${pocketNameVi(a.pocket)}`, sub: `${a.fraction.label} · góc cắt ${Math.round(a.cutAngleDeg)}°`, trail: tag(a), onclick: () => pick(i) })));
    }
    function pick(i) {
      const a = shots[i];
      game.highlightPocket(a.pocket); hlBall(a.targetId);
      game.showMarkers([...markersFor(a, { cueLine: true, extend: true, tangent: a.recommended.spinY <= 0.1, roll: a.recommended.spinY > 0.1 }), { kind: 'zone', x: a.cueAfterPoint.x, z: a.cueAfterPoint.z, r: 0.2, color: COL.zone }]);
      detail.textContent = '';
      detail.append(h('div', { class: 'tt-card' }, h('b', null, `${ballNameVi(a.targetId)} → ${pocketNameVi(a.pocket)}`), h('ul', null, ...a.explanation.map((t) => h('li', null, t)))),
        h('div', { class: 'tt-actions' },
          btn('Ngắm giúp tôi', () => { tuck(); game.aimAt(a.ghost.x, a.ghost.z); game.setShot({ power: a.recommended.power, spinX: a.recommended.spinX, spinY: a.recommended.spinY }); game.toast(KT('Đã ngắm — xuống bộ (phím 2) và bắn', 'Đã ngắm — bấm nút Xuống bộ rồi bắn'), 1800); }, 'primary'),
          btn('Tự ngắm', () => { tuck(); game.toast('Dùng các điểm đánh dấu để tự ngắm', 1500); }, '')));
    }
    session.on('stopped', () => session.after(600, refresh));
    session.on('shoot', () => { detail.textContent = ''; listEl.textContent = ''; game.showMarkers([]); game.highlightPocket(null); hlBall(null); });
    session.on('reset', refresh);
    refresh();
  }

  // ---------------------------------------------------------- shared helpers for realistic (no-guide) sessions
  function enterRealistic(extraLocks = {}) {
    const prevAim = game.getAimLine ? game.getAimLine() : true;
    game.setGuide('off');
    if (game.setAimLine) game.setAimLine(false);
    game.lockInput({ guide: true, place: true, ...extraLocks });
    if (game.allowCameras) game.allowCameras(['stand', 'stance']);
    game.setCameraMode('stand');
    return () => {
      try { if (game.setAimLine) game.setAimLine(prevAim); if (game.allowCameras) game.allowCameras(null); } catch (e) { /* ignore */ }
    };
  }

  // ---------------------------------------------------------- Luyện thế bi (classic positions)
  function positionList() {
    if (wired()) { exit(); return; }
    screen(false, { room: 'positions' });
    const st = STORE.positions;
    root.append(header('Luyện thế bi', home),
      h('p', { class: 'tt-dim' }, 'Thế bi kinh điển. Khi vào thế: không có vạch ngắm, chỉ có góc nhìn thật. Trượt thì có gợi ý dần dần.'),
      h('p', null, `Đã đạt ${starCount()}/${POSITIONS.length * 3} sao`));
    POSITION_LEVELS.forEach((lv) => {
      root.append(h('h3', null, lv.name), list(POSITIONS.filter((p) => p.level === lv.id).map((p) => item({
        title: p.name, sub: p.goal, trail: h('span', { class: 'tt-stars' }, starStr((st[p.id] || {}).stars || 0)), onclick: () => startPosition(p),
      }))));
    });
  }

  function startPosition(pos) {
    screen(false, { room: 'positions', id: pos.id });
    const session = makeSession(game, true);
    let restoreRealistic = null;
    let sol = null;
    let misses = 0; let fired = false; let finished = false; let won = false; let demoing = false; let railHit = false; let persist = [];
    let epoch = 0; // a delayed "hide the hint ball" must not act on a later attempt
    dispose = () => { session.dispose(); if (restoreRealistic) restoreRealistic(); };

    sol = solOf(pos);
    const feedbackEl = h('div'); const promptEl = h('div', { class: 'tt-status' }); const actionsEl = h('div', { class: 'tt-actions' });
    const retryBtn = btn('Thử lại (T)', retry, 'primary');
    session.key((e) => { if (!e.repeat && keyIs(e, 'KeyT', 't', 'T') && retryBtn.parentNode) retry(); });
    const figEl = h('div', { class: 'tt-fig' }); figEl.innerHTML = miniTable(pos);
    const lvName = (POSITION_LEVELS.find((l) => l.id === pos.level) || {}).name;
    figEl.classList.add('tt-media');
    const film = cinema(header(pos.name, () => { positionList(); }, `${lvName} · ${starStr((STORE.positions[pos.id] || {}).stars || 0)}`),
      () => spotsOf({ pocket: pos.pocket, target: pos.targetId }));
    film.box.append(figEl, h('div', { class: 'tt-dim' }, pos.zone ? 'Vòng xanh trên hình là nơi bi cái cần dừng. Trên bàn không có dấu nào.' : 'Trên bàn không có dấu hay vạch ngắm.'), feedbackEl);
    film.row.append(actionsEl);
    // the prompt, or the first thing to change, is the caption; the full diagnosis is in the box
    const tell = () => {
      const bad = feedbackEl.querySelector('.tt-status.bad li'), t = document.createElement('i');
      t.textContent = bad ? bad.textContent : won ? 'Đạt thế bi! ' + pos.tips[0] : promptEl.textContent;
      const goal = !fired && !demoing ? `<b class="tt-line-t">Mục tiêu</b> ${pos.goal}<br>` : '';
      film.say(goal + t.innerHTML, bad ? 'bad' : won ? 'ok' : '');
      film.box.scrollTop = bad ? figEl.offsetHeight : 0;
    };
    let telling = 0;
    const watch = new MutationObserver(() => { clearTimeout(telling); telling = setTimeout(tell, 30); });
    for (const e of [promptEl, feedbackEl]) watch.observe(e, { childList: true, characterData: true, subtree: true });
    session.cleanup(() => { watch.disconnect(); clearTimeout(telling); });
    film.fit();

    function apply() {
      game.setGuide('off'); if (game.setAimLine) game.setAimLine(false); game.lockInput({ guide: true, place: true, shoot: finished });
      if (game.allowCameras) game.allowCameras(['stand', 'stance']);
      if (pos.pocket != null) game.highlightPocket(pos.pocket);
      game.showMarkers(persist);
    }
    function setPrompt() {
      promptEl.textContent = game.getCameraMode && game.getCameraMode() === 'stance'
        ? KT('Đã xuống bộ. Ngắm bằng mắt, giữ Space rồi thả để bắn.', 'Đã xuống bộ. Ngắm bằng mắt, nhấn giữ nút BẮN rồi thả để bắn.')
        : KT('Bạn đang ở góc Đứng nhìn: quan sát bàn, chọn đường đi. Khi sẵn sàng bấm phím 2 để xuống bộ.', 'Bạn đang ở góc Đứng nhìn: quan sát bàn, chọn đường đi. Khi sẵn sàng bấm nút Xuống bộ.');
    }
    function begin() {
      game.setLayout(pos.layout);
      // Face the object ball like a player walking up to the shot (centre-to-centre, not the solution).
      {
        // first object ball listed is the one the cue ball must contact (combos list ball 1 before the target).
        const tgt = pos.layout.find((b) => b.id !== 0);
        if (tgt) game.aimAt(tgt.x, tgt.z);
      }
      fresh();
    }
    function fresh() {
      persist = []; misses = 0; fired = false; finished = false; won = false; railHit = false; epoch++;
      if (!restoreRealistic) restoreRealistic = enterRealistic(); else apply();
      if (pos.pocket != null) game.highlightPocket(pos.pocket);
      game.showMarkers([]); feedbackEl.textContent = ''; actionsEl.textContent = '';
      setPrompt();
    }
    function retry() {
      if (!demoing) game.undoShot(); // state is reset by the 'reset' listener, same as the toolbar button
    }
    session.on('reset', ({ reason }) => {
      if (reason !== 'undo' || demoing) return;
      if (won) { fresh(); return; }
      fired = false; finished = false; railHit = false; epoch++;
      feedbackEl.textContent = ''; actionsEl.textContent = '';
      apply(); setPrompt();
    });
    session.on('camera', () => { if (!fired) setPrompt(); });   // the auto top view during a roll must not overwrite feedback
    session.on('shoot', () => { fired = true; railHit = false; epoch++; promptEl.textContent = 'Đang lăn...'; game.showMarkers([]); });
    session.on('physics', (e) => { if (e && e.type === 'cushion' && e.a === 0) railHit = true; });
    session.on('demoDone', () => { demoing = false; apply(); actionsEl.textContent = ''; showActions(true); promptEl.textContent = 'Đây là cách đánh đúng. Bấm "Thử lại" để tự đánh.'; });
    const before = railCounter(session);
    session.on('stopped', (e) => {
      if (!fired || finished || demoing) return;
      const ev = { ...e, railsBefore: before() };
      finished = true;
      apply(); // locks shooting until retry
      const ok = potOk(pos, ev, railHit);
      if (ok) return success(ev);
      miss(ev);
    });

    function success(ev) {
      won = true;
      const stars = misses === 0 ? 3 : misses === 1 ? 2 : 1;
      const rec = STORE.positions[pos.id] || (STORE.positions[pos.id] = { stars: 0, tries: 0 });
      rec.tries = (rec.tries || 0) + 1 + misses; rec.stars = Math.max(rec.stars || 0, stars); saveStore();
      promptEl.textContent = '';
      feedbackEl.textContent = '';
      root.dataset.result = 'ok';
      feedbackEl.append(h('div', { class: 'tt-status ok' },
        h('div', { class: 'tt-bigstars' }, ...[0, 1, 2].map((i) => h('span', { class: i < stars ? 'on' : '', style: `animation-delay:${140 + i * 130}ms` }, i < stars ? '★' : '☆'))),
        h('b', null, 'Đạt thế bi!'),
        h('ul', null, ...[misses === 0 ? 'Ngay lần đầu: 3 sao.' : misses === 1 ? 'Lần thứ hai: 2 sao.' : 'Hoàn thành: 1 sao. Thử lại để lấy đủ 3 sao.', ...pos.tips.map((t) => t)].map((t) => h('li', null, t)))));
      game.toast(starStr(stars), 1400);
      actionsEl.textContent = '';
      const idx = POSITIONS.indexOf(pos);
      const nxt = POSITIONS[idx + 1];
      actionsEl.append(btn('Chơi lại', begin, ''), nxt ? btn('Thế tiếp theo ›', () => startPosition(nxt), 'primary') : btn('Danh sách', positionList, 'primary'));
    }

    // the one thing to change first, ahead of the full diagnosis
    function posFix(ev, diag) {
      if (!sol) return 'Sửa trước: ngắm lại rồi thử thêm một lần.';
      const err = diag.angleErrDeg || 0; const pr = ev.shot.power / sol.shot.power;
      const turn = `xoay hướng ngắm sang ${err > 0 ? 'trái' : 'phải'} khoảng ${Math.abs(err).toFixed(1)}°`;
      let t;
      if (!ev.firstContact || Math.abs(err) > 0.35) t = turn;
      else if (pr < 0.85) t = 'đánh mạnh hơn (kéo cơ dài hơn)';
      else if (pr > 1.2) t = 'đánh nhẹ tay hơn';
      else if (Math.hypot(ev.shot.spinX - sol.shot.spinX, ev.shot.spinY - sol.shot.spinY) > 0.2) t = spinWords(sol.shot.spinX, sol.shot.spinY);
      else t = Math.abs(err) >= 0.05 ? turn : 'giữ nguyên cách đánh, chỉ cần đều tay hơn';
      return `Sửa trước: ${t}.`;
    }

    function cueExplain() {
      const L = [];
      if (pos.zone) {
        const d = dist(pos.layout[0], pos.zone);
        L.push(`Vị trí bi cái: dừng trong vòng xanh (cách chỗ xuất phát khoảng ${(d).toFixed(1)} m).`);
      } else L.push('Bi cái không có vùng bắt buộc, nhưng đừng để nó rơi lỗ và hãy giữ nó ở chỗ thuận lợi.');
      if (sol) L.push(`Muốn vậy: ${spinWords(sol.shot.spinX, sol.shot.spinY)}, lực ${powerWord(sol.shot.power)}.`);
      L.push(pos.tips[pos.tips.length - 1]);
      return L;
    }

    function miss(ev) {
      misses++;
      promptEl.textContent = '';
      const diag = sol ? diagnosePosition(pos, sol, ev) : { lines: ['Không có lời giải tham chiếu cho thế này.'], cueLines: [] };
      const ref = sol ? positionReference(pos, sol) : null;
      const items = [];
      const stat = h('div', { class: 'tt-status bad' }, h('b', null, `Chưa được (lần ${misses})`));
      items.push(posFix(ev, diag), ...diag.lines, ...diag.cueLines);
      items.push('Bấm "Thử lại" hoặc "Đặt lại" để đánh tiếp.');
      const ul = h('ul', null);
      items.forEach((t) => ul.append(h('li', null, t)));
      stat.append(ul);
      root.dataset.result = 'bad';
      feedbackEl.textContent = ''; feedbackEl.append(stat);
      const why = h('div', { class: 'tt-card' }, h('b', null, 'Bi cái nên đi thế nào'), h('ul', null, ...cueExplain().map((t) => h('li', null, t))));
      feedbackEl.append(why);
      if (misses >= 2 && sol) {
        if (ref) persist = [{ kind: 'point', x: ref.contactPoint.x, z: ref.contactPoint.z, color: COL.contact }];
        game.showMarkers(persist);
        const sd = h('div', { class: 'tt-fig' }); sd.innerHTML = spinDiagram(sol.shot.spinX, sol.shot.spinY);
        sd.append(h('div', { class: 'cap' }, `Điểm đầu cơ chạm bi cái: ${spinWords(sol.shot.spinX, sol.shot.spinY)} · lực ${powerWord(sol.shot.power)}`));
        feedbackEl.append(h('div', { class: 'tt-card' }, h('b', null, 'Gợi ý 2: điểm chạm & áp phê'), h('div', { class: 'tt-sub' }, 'Chấm vàng trên bi mục tiêu là điểm cần chạm (hiện sau khi bạn bấm Thử lại).'), sd));
      }
      if (misses >= 3 && sol && ref) flashGhost(ref);
      showActions(false);
    }
    function flashGhost(ref) {
      game.showMarkers([...persist, { kind: 'ghost', x: ref.ghost.x, z: ref.ghost.z }]);
      const at = ++epoch;
      session.after(3000, () => { if (at === epoch) game.showMarkers(persist); });
    }
    function showActions(afterDemo) {
      actionsEl.textContent = '';
      actionsEl.append(retryBtn);
      if (misses >= 3 && sol) {
        const ref = positionReference(pos, sol);
        if (ref) actionsEl.append(btn('Hiện bi ma 3 giây', () => flashGhost(ref), ''));
        actionsEl.append(btn('Xem cách đánh đúng', () => {
          if (demoing) return;
          demoing = true; epoch++; actionsEl.textContent = ''; promptEl.textContent = 'Đang trình diễn cú đúng...';
          game.undoShot(); // the demo must start from the position, not from where the missed shot left the balls
          game.showMarkers([]);
          if (game.demoShot({ ...sol.shot }) === false) { demoing = false; apply(); showActions(true); promptEl.textContent = 'Dừng xem lại rồi bấm trình diễn lần nữa.'; }
        }, ''));
      }
      actionsEl.append(btn('Bỏ qua', positionList, 'ghost'));
    }
    begin();
  }

  // ---------------------------------------------------------- Bài tập nhìn (vision training)
  function visionList() {
    if (wired()) { exit(); return; }
    screen(false, { room: 'vision' });
    root.append(header('Bài tập nhìn', home),
      h('p', { class: 'tt-dim' }, 'Không bắn, không vạch ngắm: chỉ dùng mắt. Mỗi vòng được chấm điểm; độ khó tăng khi bạn giỏi lên.'));
    root.append(list(VISION_TYPES.map((t) => {
      const s = STORE.vision[t.id] || {};
      const avg = s.rounds ? Math.round(s.total / s.rounds) : 0;
      return item({ title: t.name, sub: s.rounds ? `${s.rounds} vòng · tốt nhất ${s.best} · mức ${s.level || 1}` : t.desc, trail: s.rounds ? `TB ${avg}` : null, onclick: () => startVision(t) });
    })));
  }

  function startVision(type) {
    screen(false, { room: 'vision', id: type.id });
    const session = makeSession(game, true);
    let restore = null; let cancelPick = null; let layoutRes = null; let busy = false; let hiddenLayout = false;
    let roundNo = 0; let answered = false;
    dispose = () => { if (cancelPick) { try { cancelPick(); } catch (e) { /* ignore */ } } session.dispose(); if (restore) restore(); };
    const stats = () => STORE.vision[type.id] || (STORE.vision[type.id] = { rounds: 0, total: 0, best: 0, level: 1, recent: [] });
    const statsEl = h('div', { class: 'tt-stats' }); const promptEl = h('div', { class: 'tt-card' }); const areaEl = h('div'); const resultEl = h('div'); const nextEl = h('div', { class: 'tt-actions' });
    root.append(header(type.name, visionList, 'Bài tập nhìn'), promptEl, areaEl, resultEl, nextEl, statsEl);
    nextEl.classList.add('tt-dock');
    const rng = Math.random;
    function renderStats() {
      const s = stats(); statsEl.textContent = '';
      statsEl.append(h('div', null, h('b', null, s.rounds), h('span', null, 'Vòng')), h('div', null, h('b', null, s.rounds ? Math.round(s.total / s.rounds) : 0), h('span', null, 'Điểm TB')), h('div', null, h('b', null, s.level), h('span', null, 'Mức (1–3)')));
    }
    function record(score) {
      const s = stats(); s.rounds++; s.total += score; s.best = Math.max(s.best, score); s.recent = [...(s.recent || []), score].slice(-10);
      const nl = nextVisionLevel(s.level || 1, s.recent);
      let msg = null;
      if (nl !== (s.level || 1)) { msg = nl > s.level ? `Bạn giỏi lên! Lên mức ${nl}.` : `Hạ xuống mức ${nl} để luyện vững hơn.`; s.level = nl; s.recent = []; }
      saveStore(); renderStats();
      if (msg) game.toast(msg, 1800);
    }
    const freeze = () => areaEl.querySelectorAll('button, input[type=range]').forEach((el) => { el.disabled = true; });
    function verdict(score, lines) {
      if (answered) return;
      answered = true; freeze();
      if (cancelPick) { try { cancelPick(); } catch (e) { /* ignore */ } cancelPick = null; } // a late click must not redraw the answer
      resultEl.textContent = '';
      root.dataset.result = score >= 60 ? 'ok' : 'bad';
      resultEl.append(h('div', { class: `tt-status ${score >= 60 ? 'ok' : 'bad'}` }, h('div', { class: 'tt-score' }, h('b', null, score), h('span', null, '/100 điểm')), h('ul', null, ...lines.filter(Boolean).map((t) => h('li', null, t)))));
      nextEl.textContent = ''; nextEl.append(btn('Vòng tiếp ›', newRound, 'primary'));
      record(score);
      nextEl.scrollIntoView({ block: 'nearest' });
    }
    function pick(cb, opt) { cancelPick = game.placePoint((pt) => { if (!answered) cb(pt); }, opt); }
    function pocketLabel(a) { return pocketNameVi(a.pocket); }

    function base(layoutList, pocket) {
      game.setLayout(layoutList); game.showMarkers([]); if (pocket != null) game.highlightPocket(pocket); else game.highlightPocket(null);
      game.setCameraMode(type.id === 'choose' ? 'top' : 'stand'); hiddenLayout = false;   // choosing a shot needs every ball in sight
      hlBall(layoutRes && layoutRes.targetId != null && type.id !== 'choose' ? layoutRes.targetId : null);
    }
    function newRound() {
      if (cancelPick) { try { cancelPick(); } catch (e) { /* ignore */ } cancelPick = null; }
      resultEl.textContent = ''; nextEl.textContent = ''; areaEl.textContent = ''; busy = false; answered = false; roundNo++;
      const level = stats().level || 1;
      layoutRes = type.id === 'choose' ? null : visionLayout(level, rng);
      if (type.id !== 'choose' && !layoutRes) { promptEl.textContent = 'Không tạo được vòng mới.'; return; }
      ({ ghost, contact, fraction, cuepath, choose, angle })[type.id](level);
    }
    const A = () => layoutRes.analysis;
    const targetName = () => ballNameVi(layoutRes.targetId);

    // a) ghost ball placement
    function ghost() {
      base(layoutRes.layout, layoutRes.pocket);
      promptEl.textContent = '';
      promptEl.append(h('div', null, `Đánh ${targetName()} vào ${pocketLabel(A())}. Hãy ${KT('bấm', 'chạm')} vào bàn: ở đâu là tâm bi cái khi nó chạm ${targetName()} (vị trí bi ma)?`), h('div', { class: 'tt-sub' }, KT('Kéo chuột để dời, bấm chỗ khác để đặt lại.', 'Vuốt ở bất kỳ đâu để dời, vuốt chậm thì dời từng chút. Chạm chỗ khác để đặt lại.')), h('div', { class: 'tt-sub' }, KT('Dùng phím 2 để xem từ góc thấp nếu muốn.', 'Dùng nút Xuống bộ để xem từ góc thấp nếu muốn.')));
      let chosen = null;
      const ok = btn('Chốt', () => {
        if (!chosen) return; ok.disabled = true;
        const r = scoreGhostPlacement(A(), chosen);
        game.showMarkers([{ kind: 'ghost', x: A().ghost.x, z: A().ghost.z }, { kind: 'point', x: chosen.x, z: chosen.z, color: '#54a0ff' }, { kind: 'line', from: chosen, to: A().ghost, color: '#ff6b6b', dashed: true }]);
        verdict(r.score, [`Bi ma của bạn lệch ${r.errMm.toFixed(0)} mm so với vị trí đúng${r.good ? ' — rất tốt!' : '.'}`, 'Chấm xanh dương là chỗ bạn chọn; bi trong mờ là bi ma đúng.']);
      }, 'primary');
      ok.disabled = true;
      areaEl.append(h('div', { class: 'tt-actions' }, ok));
      pick((pt) => {
        if (chosen) game.slideMarkers(pt.x, pt.z); else game.showMarkers([ghostM(pt, 0.5, true), dotM(pt, '#54a0ff')]);
        chosen = pt; ok.disabled = false;
      });
    }
    // b) contact point
    function contact() {
      base(layoutRes.layout, layoutRes.pocket);
      promptEl.textContent = `Đánh ${targetName()} vào ${pocketLabel(A())}. ${KT('Bấm', 'Chạm')} vào điểm trên ${targetName()} mà bi cái phải chạm (gần bi, đúng hướng là đủ). ${KT('Kéo chuột để dời, bấm chỗ khác để đặt lại.', 'Vuốt ở bất kỳ đâu để dời, vuốt chậm thì dời từng chút. Chạm chỗ khác để đặt lại.')}`;
      let chosen = null;
      const ok = btn('Chốt', () => {
        if (!chosen) return; ok.disabled = true;
        const r = scoreContactPoint(A(), chosen);
        game.showMarkers([{ kind: 'point', x: A().contactPoint.x, z: A().contactPoint.z, color: COL.contact }, { kind: 'point', x: r.rim.x, z: r.rim.z, color: '#54a0ff' }, { kind: 'line', from: A().objPos, to: A().pocketTarget, color: COL.obj, dashed: true }]);
        verdict(r.score, [`Điểm chạm của bạn lệch ${r.angleErrDeg.toFixed(0)}° quanh bi (≈ ${(r.chordMm / 10).toFixed(1)} cm trên mặt bi).`, 'Chấm vàng: điểm chạm đúng (đối diện hướng lỗ); chấm xanh dương: điểm bạn chọn.']);
      }, 'primary');
      ok.disabled = true;
      areaEl.append(h('div', { class: 'tt-actions' }, ok));
      pick((pt) => {
        const { rim } = scoreContactPoint(A(), pt);
        if (chosen) game.slideMarkers(rim.x, rim.z); else game.showMarkers([dotM(rim, '#54a0ff')]);
        chosen = pt; ok.disabled = false;
      }, { solid: false });
    }
    // c) fraction (optional 3-second flash)
    function fraction() {
      base(layoutRes.layout, layoutRes.pocket);
      promptEl.textContent = '';
      const flash = h('input', { type: 'checkbox' }); flash.checked = !!stats().flash;
      flash.addEventListener('change', () => { stats().flash = flash.checked; saveStore(); newRound(); });
      promptEl.append(h('div', null, `Đánh ${targetName()} vào ${pocketLabel(A())}. Đây là cú độ dày nào?`), h('label', { class: 'tt-toggle' }, flash, 'Chế độ nhanh: chỉ xem 3 giây'));
      const mine = roundNo;
      if (flash.checked) session.after(3000, () => { if (mine === roundNo && !busy) { hiddenLayout = true; game.setLayout([layoutRes.layout[0]]); } });
      areaEl.append(h('div', { class: 'tt-actions' }, ...FRACTION_LABELS.map((l) => btn(l, () => {
        if (busy) return; busy = true;
        const r = scoreFraction(A().fraction.label, l);
        if (hiddenLayout) game.setLayout(layoutRes.layout);
        game.highlightPocket(layoutRes.pocket); game.showMarkers(markersFor(A(), { cueLine: true, extend: true }));
        verdict(r.score, [r.exact ? 'Chính xác!' : `Đáp án đúng: ${A().fraction.label} (góc cắt ≈ ${Math.round(A().cutAngleDeg)}°). Bạn chọn ${l}.`, A().explanation[1]]);
      }, 'small'))));
    }
    // d) where does the cue ball go?
    function cuepath() {
      base(layoutRes.layout, layoutRes.pocket);
      const a = A();
      const kinds = [{ n: 'đánh giữa bi cái (stun)', sy: 0 }, { n: 'áp phê trên (follow)', sy: 0.6 }, { n: 'áp phê dưới (kéo/draw)', sy: -0.6 }];
      const k = kinds[Math.floor(rng() * kinds.length)];
      const shot = { angle: a.aimAngle, power: clamp(Math.max(a.recommended.power, 2.4), 2.4, 4.2), spinX: 0, spinY: k.sy };
      const truth = cuePathTruth(layoutToBalls(layoutRes.layout), shot);
      promptEl.textContent = `Cú đánh: ${targetName()} vào ${pocketLabel(a)} (${a.fraction.label}), ${k.n}, lực ${powerWord(shot.power)}. Bi cái sẽ dừng ở đâu? ${KT('Bấm', 'Chạm')} vào bàn để chọn, rồi Chốt.`;
      let chosen = null;
      const ok = btn('Chốt và xem', () => {
        if (!chosen || busy) return; busy = true; freeze();
        if (cancelPick) { try { cancelPick(); } catch (e) { /* ignore */ } cancelPick = null; }
        promptEl.textContent = 'Đang chơi thử...';
        if (game.demoShot) {
          session.on('demoDone', function once() {
            game.off('demoDone', once);
            reveal();
          });
          if (game.demoShot(shot) === false) reveal();
        } else reveal();
      }, 'primary');
      function reveal() {
        const final = truth ? truth.final : null;
        if (!final) { verdict(0, ['Không tính được đường đi.']); return; }
        const r = scoreCuePath(final, chosen);
        game.highlightPocket(layoutRes.pocket);
        game.showMarkers([{ kind: 'zone', x: final.x, z: final.z, r: 0.06, color: COL.zone }, { kind: 'point', x: chosen.x, z: chosen.z, color: '#54a0ff' }, { kind: 'line', from: chosen, to: final, color: '#ff6b6b', dashed: true }]);
        verdict(r.score, [`Bi cái dừng cách chỗ bạn chọn ${r.errCm.toFixed(0)} cm${r.good ? ' — rất tốt!' : '.'}`, k.sy > 0 ? 'Áp phê trên: bi cái lăn tiếp về phía trước sau khi chạm.' : k.sy < 0 ? 'Áp phê dưới: bi cái bị kéo lùi.' : 'Đánh giữa: bi cái đi theo đường tiếp tuyến.', truth.scratch ? 'Lưu ý: ở cú này bi cái rơi xuống lỗ.' : '']);
      }
      ok.disabled = true;
      areaEl.append(h('div', { class: 'tt-actions' }, ok));
      pick((pt) => {
        if (chosen) game.slideMarkers(pt.x, pt.z); else game.showMarkers([ghostM(pt, 0.5, true), dotM(pt, '#54a0ff')]);
        chosen = pt; ok.disabled = false;
      });
    }
    // e) easiest shot of a scattered layout
    function choose() {
      const list = chooseLayout(rng);
      if (!list) { promptEl.textContent = 'Không tạo được thế bi.'; return; }
      layoutRes = { layout: list };
      base(list, null);
      promptEl.textContent = `Chọn cú dễ nhất: ${KT('bấm', 'chạm')} vào một bi, rồi chọn lỗ.`;
      let tid = null; let pk = null;
      const chosenEl = h('div', { class: 'tt-sub' }, 'Chưa chọn bi.');
      const pocketBtns = TABLE.pockets.map((p, i) => btn(pocketNameVi(i), () => { pk = i; game.highlightPocket(i); chosenEl.textContent = `Đã chọn: ${tid ? ballNameVi(tid) : '?'} → ${pocketNameVi(i)}`; ok.disabled = !(tid && pk != null); }, 'small'));
      const ok = btn('Chốt', () => {
        if (busy || tid == null || pk == null) return; busy = true;
        const r = scoreChooseShot(layoutToBalls(list), tid, pk);
        const m = r.best ? markersFor(r.best, { cueLine: true, extend: false }) : [];
        game.highlightPocket(r.best ? r.best.pocket : null); game.showMarkers(m);
        verdict(r.score, r.lines);
      }, 'primary');
      ok.disabled = true;
      // a cancel (Esc, Android Back, "Hủy chọn") must stick: only a click on the cue ball re-arms by itself
      const pickBallNow = () => { if (!game.pickBall) return; cancelPick = game.pickBall((id) => {
        cancelPick = null;
        if (id === 0) { pickBallNow(); return; }
        if (id == null) { chosenEl.textContent = 'Đã hủy chọn. Bấm "Chọn lại bi" để chọn tiếp.'; return; }
        tid = id; chosenEl.textContent = `Đã chọn ${ballNameVi(id)}. Giờ chọn lỗ.`; ok.disabled = !(tid && pk != null);
      }); };
      areaEl.append(chosenEl, h('div', { class: 'tt-actions' }, ...pocketBtns), h('div', { class: 'tt-actions' }, btn('Chọn lại bi', () => { pickBallNow(); chosenEl.textContent = `${KT('Bấm', 'Chạm')} vào một bi.`; }, ''), ok));
      pickBallNow();
    }
    // f) cut-angle estimate
    function angle() {
      base(layoutRes.layout, layoutRes.pocket);
      promptEl.textContent = `Đánh ${targetName()} vào ${pocketLabel(A())}. Ước lượng góc cắt (góc giữa đường bi cái đi và đường bi mục tiêu cần đi), từ 0° đến 80°.`;
      const val = h('b', null, '30°');
      const sl = h('input', { type: 'range', min: 0, max: 80, step: 1, value: 30, style: 'width:100%' });
      sl.addEventListener('input', () => { val.textContent = `${sl.value}°`; });
      const ok = btn('Chốt', () => {
        if (busy) return; busy = true;
        const r = scoreCutGuess(A().cutAngleDeg, Number(sl.value));
        game.showMarkers(markersFor(A(), { cueLine: true, extend: true }));
        verdict(r.score, [`Góc đúng: ${A().cutAngleDeg.toFixed(0)}° (${A().fraction.label}). Bạn đoán ${sl.value}°, lệch ${r.errDeg.toFixed(0)}°.`, 'Mẹo: 1/2 bi = 30°, 1/4 bi ≈ 49°, đầy bi = 0°.']);
      }, 'primary');
      areaEl.append(h('div', { class: 'tt-card' }, 'Góc của bạn: ', val, sl), h('div', { class: 'tt-actions' }, ok));
    }

    restore = enterRealistic({ shoot: true, aim: true, power: true, spin: true });
    if (type.id === 'choose' && game.allowCameras) game.allowCameras(['top', 'stand', 'stance']);
    renderStats();
    newRound();
  }

  // ---------------------------------------------------------- hub API
  function catalog() {
    const item = (key) => {
      const x = lessonOf(key); const st = STORE.lessons[x.id] || {}; const steps = x.L.steps.length;
      const step = Math.min(st.step || 0, steps - 1);
      const state = st.done ? 'done' : (step > 0 || STORE.last === key) ? 'doing' : 'new';
      return { room: x.room, id: x.id, no: x.no, title: SHORT_TITLE[x.id] || x.L.title, summary: x.L.summary, steps, step, state,
        progress: st.done ? 1 : step / steps, photo: photoInfo(LESSON_PHOTO[x.id]), figure: CARD_FIG[x.id] ? CARD_FIG[x.id]() : null };
    };
    const chapters = CHAPTERS.map((c) => ({ id: c.id, title: c.title, blurb: c.blurb, items: c.items.map(item) }));
    const all = chapters.flatMap((c) => c.items.map((it) => ({ ...it, chapter: c.title, chapterId: c.id })));
    const at = Math.max(0, PATH.indexOf(STORE.last));
    const next = [...all.slice(at), ...all.slice(0, at)].find((it) => it.state !== 'done') || null;
    const stars = starCount();
    const posItems = POSITIONS.map((p) => {
      const n = (STORE.positions[p.id] && STORE.positions[p.id].stars) || 0;
      return { room: 'positions', id: p.id, title: p.name, summary: p.goal, level: (POSITION_LEVELS.find((l) => l.id === p.level) || {}).name, stars: n, state: n ? 'done' : 'new', figure: miniTable(p) };
    });
    const drillItems = DRILLS.map((d) => {
      const s = STORE.drills[d.id] || {};
      return { room: 'drills', id: d.id, title: d.name, summary: d.desc, stat: s.shots ? `${s.made}/${s.shots} cú đạt` : '', state: 'new', figure: DRILL_FIG[d.id]() };
    });
    const visionItems = VISION_TYPES.map((t) => {
      const s = STORE.vision[t.id] || {};
      return { room: 'vision', id: t.id, title: t.name, summary: t.desc, stat: s.rounds ? `${s.rounds} vòng · tốt nhất ${s.best} · mức ${s.level || 1}` : '', state: 'new', figure: VISION_FIG[t.id]() };
    });
    const tried = (list) => list.filter((i) => i.stat).length;
    const rooms = [
      { room: 'positions', title: 'Luyện thế bi', summary: `${POSITIONS.length} thế kinh điển, không vạch ngắm. Đạt ngay lần đầu được ba sao.`, stat: `${stars}/${POSITIONS.length * 3} sao`, figure: miniTable(positionById('draw-shot') || POSITIONS[0]), photo: null, items: posItems },
      { room: 'drills', title: 'Luyện tập', summary: 'Cú ngẫu nhiên theo độ khó, có điểm, tỉ lệ vào và chuỗi.', stat: tried(drillItems) ? `Đã tập ${tried(drillItems)}/${drillItems.length} bài` : `${drillItems.length} bài`, photo: photoInfo('bridge-open-near.jpg'), figure: DRILL_FIG.tier2(), items: drillItems },
      { room: 'vision', title: 'Bài tập nhìn', summary: 'Không bắn, chỉ dùng mắt. Mỗi vòng được chấm trên 100.', stat: tried(visionItems) ? `Đã tập ${tried(visionItems)}/${visionItems.length} bài` : `${visionItems.length} bài`, photo: photoInfo('stance-front-pro.jpg'), figure: VISION_FIG.angle(), items: visionItems },
      { room: 'free', title: 'Phòng tập tự do', summary: 'Tự bày bi, đánh lại bao nhiêu lần cũng được, lưu thế hay.', stat: '', photo: photoInfo('bridge-open-side.jpg'), figure: CARD_FIG.pattern() },
      { room: 'coach', title: 'Gợi ý cú đánh', summary: 'Huấn luyện viên chỉ ba cú dễ nhất trên bàn hiện tại.', stat: '', photo: null, figure: CARD_FIG.coach() },
    ];
    return {
      chapters, next, rooms,
      totals: { lessonsDone: doneCount(LESSONS), lessonsTotal: LESSONS.length, aimDone: doneCount(AIM_STAGES), aimTotal: AIM_STAGES.length, stars, starsTotal: POSITIONS.length * 3 },
      // a player at the table for the hero when the next lesson only has a diagram
      heroPhoto: (next && next.photo) || photoInfo({ aim: 'stance-chin-side.jpg', cue: 'bridge-open-v.jpg', table: 'bridge-open-side.jpg' }[next ? next.chapterId : 'table'] || 'stance-front-pro.jpg'),
      help: { title: KT('Phím tắt', 'Thao tác chạm'), rows: keyRows(isTouch()) },
      photosReady: !!PHOTOS, whenPhotos: new Promise((res) => loadPhotos(() => res())),
    };
  }
  function openItem(room, id) {
    let run = null;
    if (room === 'lessons' || room === 'aim') {
      const set = room === 'aim' ? AIM_STAGES : LESSONS;
      const i = set.findIndex((l) => l.id === id); const st = STORE.lessons[id] || {};
      if (i >= 0) run = () => startLesson(i, st.done ? 0 : (st.step || 0), set, room === 'aim' ? aimList : lessonList);
    } else if (room === 'positions') { const p = positionById(id); if (p) run = () => startPosition(p); }
    else if (room === 'drills') { const d = DRILLS.find((x) => x.id === id); if (d) run = () => startDrill(d); }
    else if (room === 'vision') { const t = VISION_TYPES.find((x) => x.id === id); if (t) run = () => startVision(t); }
    else run = { free: freeRoom, coach: coachView, keys: keysView }[room] || null;
    if (!run) return false;
    if (game.setPanelOpen) game.setPanelOpen(true);
    run();
    fire('layout', insets());
    return true;
  }

  onSaved = () => fire('progress', api.progress());
  loadPhotos(() => {});

  const ROOMS = { home, aim: aimList, free: freeRoom, positions: positionList, vision: visionList, lessons: lessonList, drills: drillList, coach: coachView };
  const api = {
    open(room) {
      if (wired() && room !== 'free' && room !== 'coach') {
        // open('home') only ends the exercise; a list asks the hub for that section
        const section = SECTION[room];
        idle();
        if (section && room !== 'keys') { if (game.setPanelOpen) game.setPanelOpen(false); fire('exit', { room, section }); }
        return;
      }
      (ROOMS[room] || home)();
    },
    openItem,
    exit,
    running: () => !!cur,
    catalog,
    insets,
    on(evt, cb) { if (subs[evt]) { subs[evt].push(cb); if (evt === 'exit' && subs.exit.length === 1) idle(); } },
    progress: () => ({ lessonsDone: doneCount(LESSONS), lessonsTotal: LESSONS.length, stars: starCount(), starsTotal: POSITIONS.length * 3 }),
  };
  home();
  return api;
}
