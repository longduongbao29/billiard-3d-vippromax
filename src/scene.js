// three.js scene: table, balls, cue stick, guides, markers.
import * as THREE from 'three';
import { BALL_R as R, TABLE } from './physics.js';
import { CUES } from './cues.js';
import { OVERHEAD } from './camera.js';
import { ballColor, tableStyle, ballSet, setCurrentSet, setSwapped, caromColor } from './looks.js';
import { loadPicture, picTexture, flatTexture, clothShader, railUniforms, setRailColours, railShader, tableSeen, ballUniforms, ballShader } from './materials.js';
export { ballColor };

// the dark balls would draw paths that vanish into a deep cloth: lines use a lifted version of the ball colour
const pathColor = (id) => (id === 0 ? '#ffffff' : id === 8 ? '#c3c9d0' : `#${new THREE.Color(ballColor(id)).lerp(new THREE.Color(0xffffff), id % 8 === 1 ? 0.1 : 0.38).getHexString()}`);

const NBALLS = 16;
const SNAP = 8; // floats per ball in a snapshot: present (1 + height),x,z,qx,qy,qz,qw,pocketed

// ---------------------------------------------------------------- textures
function canvasTex(w, h, draw, srgb = true, readback = false) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d', readback ? { willReadFrequently: true } : undefined), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
// seeded noise so the table looks the same every launch
function prng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// The cloth's map is not a colour (see materials.js): r = brightness of the weave around 0.8, g and b = its slope (here: none).
// This one stands in until the scanned-size picture of assets/table is decoded, and stays if that is missing.
function clothTexture() {
  return canvasTex(512, 512, (g, w, h) => {
    const rnd = prng(7), img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const weave = ((x >> 1) + (y >> 1)) % 2 ? 7 : -7;   // low contrast: strong per-texel contrast shimmers as the camera moves
        const i = (y * w + x) * 4;
        img.data[i] = 204 + weave + (rnd() - 0.5) * 32; img.data[i + 1] = img.data[i + 2] = 128; img.data[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
  }, false);
}

// what painted and metal rails carry in place of wood grain: fine brushing along the rail
function brushedTexture() {
  return canvasTex(512, 256, (g, w, h) => {
    const rnd = prng(13);
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = rnd() < 0.5 ? '#fff' : '#000'; g.globalAlpha = 0.03 + rnd() * 0.12;
      const x = rnd() * w, y = rnd() * h, l = 30 + rnd() * 180;
      g.fillRect(x, y, l, 1); g.fillRect(x - w, y, l, 1);
    }
    g.globalAlpha = 1;
  }, false);
}
// which scanned veneer each wooden style is cut from (tools/table/CREDITS.md); the style's colours tint it
const VENEER = { classic: 'straight', midnight: 'straight', royal: 'flow', oak: 'flow', desert: 'burl' };

// grain runs along u and repeats seamlessly: every wave has a whole number of periods across the canvas
function woodTex(base, dark, light, { w = 2048, h = 512, lines = 240, seed = 3, srgb = true } = {}) {
  return canvasTex(w, h, (g) => {
    const rnd = prng(seed);
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    const wave = (y0, a1, k1, p1, a2, k2, p2) => (x) => y0 + a1 * Math.sin((2 * Math.PI * k1 * x) / w + p1) + a2 * Math.sin((2 * Math.PI * k2 * x) / w + p2);
    for (let i = 0; i < lines; i++) {
      const broad = i < lines * 0.14;
      const f = wave(rnd() * h, 2 + rnd() * 9, 1 + Math.floor(rnd() * 3), rnd() * 7, rnd() * 2.5, 4 + Math.floor(rnd() * 8), rnd() * 7);
      g.strokeStyle = rnd() < 0.72 ? dark : light;
      g.globalAlpha = broad ? 0.07 + rnd() * 0.1 : 0.1 + rnd() * 0.3;
      g.lineWidth = broad ? 8 + rnd() * 26 : 0.7 + rnd() * 2.2;
      for (const oy of [-h, 0, h]) {
        g.beginPath();
        for (let x = 0; x <= w; x += 24) g.lineTo(x, f(x) + oy);
        g.lineTo(w, f(w) + oy);
        g.stroke();
      }
    }
    g.globalAlpha = 0.28; g.fillStyle = dark;
    for (let i = 0; i < 2600; i++) g.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 7, 1);   // pores
    g.globalAlpha = 1;
  }, srgb);
}

// flat number disc, mapped onto the sphere by ballTexture
function badgeCanvas(id, set) {
  const S = 512, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d', { willReadFrequently: true });
  const [disc, number, ring] = set.badge;
  g.fillStyle = disc; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2); g.fill();
  if (ring) { g.strokeStyle = ring; g.lineWidth = 14; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 26, 0, Math.PI * 2); g.stroke(); }
  g.fillStyle = number;
  g.font = `bold ${id > 9 ? 270 : 330}px "Segoe UI", Arial, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  const m = g.measureText(String(id));
  g.fillText(String(id), S / 2, S / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  if (id === 6 || id === 9) g.fillRect(S / 2 - 70, S * 0.79, 140, 24);
  return c;
}

// An equirect texture squeezes anything drawn flat on it. Each texel is projected back onto the tangent disc instead, so the
// badge stays a true circle with an undistorted number. centre longitude u (0..1) on the equator.
// Where each texel looks is the same for every ball and both badges (u * W is whole), so it is worked out once per size:
// that was most of the start-up time of a PC.
let stampMap = null;
function stampLookup(W, H, S, angle) {
  const key = `${W}|${H}|${S}|${angle}`;
  if (stampMap?.key === key) return stampMap;
  const hw = Math.ceil((angle * 1.25 / (2 * Math.PI)) * W), hh = Math.ceil((angle * 1.08 / Math.PI) * H), y0 = (H >> 1) - hh;
  const px = angle / (S / 2);   // radians per source pixel
  const at = new Int32Array(hw * 2 * hh * 2 * 4);   // 2x2 samples: the source is larger than the destination. -1 = beside it
  let n = 0;
  for (let j = 0; j < hh * 2; j++) {
    const lat = Math.PI / 2 - ((y0 + j + 0.5) / H) * Math.PI, y = Math.sin(lat), cl = Math.cos(lat);
    for (let i = 0; i < hw * 2; i++) {
      const lon = ((i + 0.5 - hw) / W) * 2 * Math.PI, x = cl * Math.sin(lon), z = cl * Math.cos(lon);
      const a = Math.acos(Math.min(1, z)), k = a > 1e-6 ? a / Math.sin(a) : 1;
      for (let q = 0; q < 4; q++) {
        const sx = Math.floor(S / 2 + (x * k) / px + (q < 2 ? -0.6 : 0.6)), sy = Math.floor(S / 2 - (y * k) / px + (q & 1 ? 0.6 : -0.6));
        at[n++] = sx < 0 || sy < 0 || sx >= S || sy >= S ? -1 : (sy * S + sx) * 4;
      }
    }
  }
  return (stampMap = { key, hw, hh, y0, at });
}
function stampDisc(g, W, H, u, angle, src) {
  const S = src.width, sd = src.getContext('2d').getImageData(0, 0, S, S).data;
  const { hw, hh, y0, at } = stampLookup(W, H, S, angle), x0 = Math.round(u * W) - hw;
  const img = g.getImageData(x0, y0, hw * 2, hh * 2), d = img.data;
  for (let o = 0; o < at.length; o += 4) {
    let r = 0, gg = 0, b = 0, al = 0;
    for (let q = o; q < o + 4; q++) {
      const s = at[q];
      if (s < 0) continue;
      const w = sd[s + 3] / 255;
      r += sd[s] * w; gg += sd[s + 1] * w; b += sd[s + 2] * w; al += w;
    }
    if (!al) continue;
    const t = al / 4;
    d[o] = d[o] * (1 - t) + (r / al) * t; d[o + 1] = d[o + 1] * (1 - t) + (gg / al) * t; d[o + 2] = d[o + 2] * (1 - t) + (b / al) * t;
  }
  g.putImageData(img, x0, y0);
  return [x0, y0, hw * 2, hh * 2];
}

// what covers the plain colour of a ball. Waves have whole periods across the canvas, so no seam shows at the back.
function paintFinish(g, W, H, finish, rnd) {
  const k = W / 2048;
  if (finish === 'marble' || finish === 'galaxy') {
    const sky = finish === 'galaxy';
    if (sky) {
      for (let i = 0; i < 26; i++) {   // clouds of light and dark
        const x = rnd() * W, y = H * (0.15 + rnd() * 0.7), r = (120 + rnd() * 260) * k;
        for (const ox of [-W, 0, W]) {
          const c = g.createRadialGradient(x + ox, y, 0, x + ox, y, r);
          c.addColorStop(0, i % 3 ? 'rgba(4,5,20,0.5)' : 'rgba(255,255,255,0.2)'); c.addColorStop(1, 'rgba(0,0,0,0)');
          g.fillStyle = c; g.fillRect(x + ox - r, y - r, 2 * r, 2 * r);
        }
      }
      g.fillStyle = '#fff';
      for (let i = 0; i < 420; i++) { g.globalAlpha = 0.25 + rnd() * 0.75; g.beginPath(); g.arc(rnd() * W, rnd() * H, (0.8 + rnd() * rnd() * 4.5) * k, 0, 6.3); g.fill(); }
    } else {
      for (let i = 0; i < 34; i++) {
        const y0 = rnd() * H, a1 = (30 + rnd() * 90) * k, a2 = (8 + rnd() * 26) * k, k1 = 1 + Math.floor(rnd() * 3), k2 = 4 + Math.floor(rnd() * 7), p1 = rnd() * 7, p2 = rnd() * 7;
        g.strokeStyle = rnd() < 0.55 ? '#fff' : '#000';
        g.globalAlpha = 0.1 + rnd() * 0.28; g.lineWidth = (1 + rnd() * rnd() * 16) * k;
        g.beginPath();
        for (let x = 0; x <= W; x += 8 * k) g.lineTo(x, y0 + a1 * Math.sin((6.2832 * k1 * x) / W + p1) + a2 * Math.sin((6.2832 * k2 * x) / W + p2));
        g.stroke();
      }
    }
  } else if (finish === 'metal' || finish === 'speckle') {
    const fine = finish === 'metal';
    for (let i = 0; i < (fine ? 26000 : 2600); i++) {
      g.fillStyle = rnd() < 0.6 ? '#fff' : '#000'; g.globalAlpha = (fine ? 0.05 : 0.08) + rnd() * (fine ? 0.22 : 0.2);
      const r = (fine ? 1.5 : 2 + rnd() * 5) * k;
      g.fillRect(rnd() * W, rnd() * H, r * 1.4, r);
    }
  } else if (finish === 'carbon') {
    const c = 16 * k;
    for (let j = 0; j * c < H; j++) for (let i = 0; i * c < W; i++) {
      g.globalAlpha = 0.13; g.fillStyle = (i + j) % 4 < 2 ? '#fff' : '#000'; g.fillRect(i * c, j * c, c, c);
    }
  }
  g.globalAlpha = 1;
}

/** plain: a ball of the carom table (0 white, 1 yellow, 2 red), without a number. */
function ballTexture(id, W, set = ballSet(), plain = false) {
  const H = W / 2;
  return canvasTex(W, H, (g) => {
    const col = plain ? caromColor(id, set) : set.colors[id > 8 ? id - 8 : id], rnd = prng(100 + id);
    const stripe = !plain && id >= 9;
    g.fillStyle = stripe ? set.body : col;
    g.fillRect(0, 0, W, H);
    // the ball that is aimed with stays calm: its marks have to be read
    const quiet = plain || id === 0;
    if (stripe) {
      if (set.finish === 'carbon' || set.finish === 'galaxy') paintFinish(g, W, H, set.finish, rnd);
      g.fillStyle = col; g.fillRect(0, H * 0.245, W, H * 0.51);
    }
    if (!quiet && !(stripe && set.finish === 'carbon')) paintFinish(g, W, H, set.finish, rnd);
    if (!quiet) {
      // the second badge is projected only once and copied when nothing but plain colour lies under it (startup time)
      const badge = badgeCanvas(id, set), [x, y, w, h] = stampDisc(g, W, H, 0.25, 0.45, badge);
      if (set.finish === 'plain') g.drawImage(g.canvas, x, y, w, h, x + W / 2, y, w, h); else stampDisc(g, W, H, 0.75, 0.45, badge);
    } else {
      // small dots on the six axes so spin is visible
      g.fillStyle = plain && id ? (id === 1 ? '#8c1016' : '#f7efdf') : set.dots;
      const r = W * 0.017;   // 0.107 rad
      for (const u of [0, 0.25, 0.5, 0.75, 1]) { g.beginPath(); g.arc(u * W, H / 2, r, 0, Math.PI * 2); g.fill(); }
      g.fillRect(0, 0, W, r); g.fillRect(0, H - r, W, r);
    }
  }, true, true);
}

// What the glossy surfaces reflect: a dim lounge with the table lamp's softboxes overhead. Colours vary smoothly with
// height because any hard edge in here shows up as a band across every ball.
function lampEnvironment() {
  const env = new THREE.Scene();
  const geo = new THREE.SphereGeometry(10, 48, 32);
  const pos = geo.attributes.position, col = [];
  const stops = [[-1, 0.016, 0.052, 0.034], [-0.35, 0.018, 0.04, 0.03], [0.02, 0.1, 0.082, 0.064], [0.35, 0.06, 0.06, 0.064], [1, 0.022, 0.025, 0.032]];
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) / 10;
    let k = 1; while (k < stops.length - 1 && t > stops[k][0]) k++;
    const a = stops[k - 1], b = stops[k], f = Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0])));
    col.push(a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  env.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const box = (w, h, x, y, z, r, g, b) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m);
  };
  for (const x of [-2.6, 0, 2.6]) box(1.9, 1.25, x, 5, 0, 13, 12, 10.2);
  box(3.5, 0.5, 0, 2.2, -7, 0.9, 0.8, 0.66);      // dim side fills give the lower half a rim of light
  box(3.5, 1.2, 0, 2.4, 7, 0.26, 0.27, 0.3);
  box(0.6, 1.6, -7, 1.6, 2, 1.1, 0.75, 0.45);
  box(0.6, 1.6, 7, 1.6, -2, 0.55, 0.6, 0.75);
  return env;
}

// ---------------------------------------------------------------- ornaments inlaid in the rails
const INLAY_L = 0.17, INLAY_W = 0.07;                // metres; short enough to stay clear of the sights and the pockets
/** One motif, white on black (used as an alpha map). Only the left half is drawn; the right half is its mirror image. */
const INLAYS = {
  vine(g) {                                          // scrolls with leaves, running out from a small rosette
    g.beginPath(); g.moveTo(250, 105); g.bezierCurveTo(205, 40, 150, 45, 128, 95); g.bezierCurveTo(110, 145, 165, 165, 178, 125); g.bezierCurveTo(182, 105, 158, 98, 152, 114); g.stroke();
    g.beginPath(); g.moveTo(138, 78); g.bezierCurveTo(110, 45, 60, 60, 52, 104); g.bezierCurveTo(48, 145, 96, 152, 98, 118); g.bezierCurveTo(98, 102, 78, 100, 75, 113); g.stroke();
    g.beginPath(); g.moveTo(56, 90); g.quadraticCurveTo(36, 78, 14, 105); g.stroke();
    for (const [x, y, a, l] of [[204, 62, -2.1, 34], [212, 92, 2.4, 30], [120, 52, -2.3, 30], [118, 132, 2.1, 26], [40, 84, -2.4, 26], [36, 100, 2.3, 24]]) leaf(g, x, y, a, l);
    g.beginPath(); g.arc(256, 105, 9, 0, 7); g.fill();
    for (const a of [-1.57, 1.57, 3.14]) leaf(g, 256, 105, a, 34);
  },
  lotus(g) {                                         // an open lotus between two waves
    for (const [a, l] of [[-1.57, 78], [-2.05, 76], [-2.5, 72], [-2.95, 66]]) petal(g, 256, 140, a, l);
    g.beginPath(); g.moveTo(256, 156); g.lineTo(178, 156); g.bezierCurveTo(130, 156, 128, 92, 92, 92); g.bezierCurveTo(62, 92, 62, 132, 88, 130); g.stroke();
    g.beginPath(); g.moveTo(150, 142); g.bezierCurveTo(118, 168, 60, 172, 16, 112); g.stroke();
    leaf(g, 122, 108, -2.2, 34); leaf(g, 44, 142, -2.2, 34);
    g.beginPath(); g.arc(152, 88, 5, 0, 7); g.arc(24, 92, 5, 0, 7); g.fill();
  },
  lattice(g) {                                       // woven diamonds
    for (const x of [256, 192, 128, 64]) { const r = 52 - (256 - x) * 0.14; rhomb(g, x, 105, r, r); g.stroke(); rhomb(g, x, 105, r * 0.36, r * 0.36); g.fill(); }
    g.beginPath(); g.moveTo(38, 105); g.lineTo(12, 105); g.stroke();
  },
  star(g) {                                          // eight-pointed stars on a line, as in tiled courtyards
    for (const [x, r] of [[256, 62], [138, 44], [48, 28]]) {
      for (const t of [0, Math.PI / 4]) { g.beginPath(); for (let i = 0; i < 4; i++) g[i ? 'lineTo' : 'moveTo'](x + Math.cos(t + i * Math.PI / 2) * r, 105 + Math.sin(t + i * Math.PI / 2) * r); g.closePath(); g.stroke(); }
      g.beginPath(); g.arc(x, 105, r * 0.24, 0, 7); g.fill();
    }
  },
  chevron(g) {                                       // arrows that thin out towards the ends
    rhomb(g, 256, 105, 30, 44); g.fill();
    [206, 168, 130, 92, 54].forEach((x, i) => { const r = 48 - i * 7; g.lineWidth = 11 - i * 1.7; g.beginPath(); g.moveTo(x, 105 - r); g.lineTo(x - r * 0.62, 105); g.lineTo(x, 105 + r); g.stroke(); });
  },
  circuit(g) {                                       // traces and pads
    for (const [y0, x1, y1, x2] of [[105, 40, 105, 40], [88, 150, 52, 78], [122, 150, 158, 78], [72, 196, 34, 140], [138, 196, 176, 140]]) {
      g.beginPath(); g.moveTo(256, y0); g.lineTo(x1 + Math.abs(y1 - y0), y0); g.lineTo(x1, y1); g.lineTo(x2, y1); g.stroke();
      g.beginPath(); g.arc(x2 - 9, y1, 9, 0, 7); g.stroke();
    }
    rhomb(g, 256, 105, 34, 34); g.fill();
  },
};
function leaf(g, x, y, a, l) {
  g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(l * 0.5, -l * 0.34, l, 0); g.quadraticCurveTo(l * 0.5, l * 0.34, 0, 0); g.fill(); g.restore();
}
function petal(g, x, y, a, l) {
  g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.moveTo(8, 0); g.bezierCurveTo(l * 0.4, -l * 0.3, l * 0.8, -l * 0.16, l, 0); g.bezierCurveTo(l * 0.8, l * 0.16, l * 0.4, l * 0.3, 8, 0);
  g.fillStyle = '#000'; g.fill(); g.stroke(); g.restore();
}
function rhomb(g, x, y, rx, ry) { g.beginPath(); g.moveTo(x - rx, y); g.lineTo(x, y - ry); g.lineTo(x + rx, y); g.lineTo(x, y + ry); g.closePath(); }
function inlayTex(kind) {
  return canvasTex(512, 211, (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    for (const side of [0, 1]) {
      g.save();
      if (side) { g.translate(w, 0); g.scale(-1, 1); }
      g.beginPath(); g.rect(0, 0, w / 2 + (side ? 0 : 1), h); g.clip();
      g.strokeStyle = g.fillStyle = '#fff'; g.lineWidth = 7; g.lineCap = g.lineJoin = 'round';
      INLAYS[kind](g);
      g.restore();
    }
  }, false);
}
/** Flat quads, each { p: centre, u: half length vector, v: half width vector }, as one geometry. */
function quads(list) {
  const pos = [], nor = [], uv = [], idx = [], n = new THREE.Vector3();
  for (const { p, u, v } of list) {
    const k = pos.length / 3;
    n.crossVectors(u, v).normalize();
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      pos.push(p.x + a * u.x + b * v.x, p.y + a * u.y + b * v.y, p.z + a * u.z + b * v.z);
      nor.push(n.x, n.y, n.z); uv.push((a + 1) / 2, (b + 1) / 2);
    }
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

// ---------------------------------------------------------------- table geometry
const CUSHION = 0.06, RAILW = 0.115;
let HL, HW, IX, IZ, OX, OZ;                          // bed, wooden rail inner opening, outer edge; they follow the kind of table
function measure() {
  HL = TABLE.L / 2; HW = TABLE.W / 2;
  IX = HL + CUSHION; IZ = HW + CUSHION;
  OX = IX + RAILW; OZ = IZ + RAILW;
}
measure();
const TOP = 0.045;                                   // back of the cushion
const WOOD_TOP = TOP + 0.006;

/** Visual mouth of each pocket, in TABLE.pockets order: r = hole cut in the cloth, ci/co = leather collar radii.
 *  The centres sit behind the physics capture centre so the hole opens between the cushion facings, not on the bed. */
const POCKETS = TABLE.pockets.map((p) => {
  const sx = Math.sign(p.x), sz = Math.sign(p.z);
  return p.name.startsWith('corner')
    ? { corner: true, sx, sz, x: sx * (HL + 0.022), z: sz * (HW + 0.022), r: 0.062, ci: 0.056, co: 0.079 }
    : { corner: false, sx: 0, sz, x: 0, z: sz * IZ, r: 0.06, ci: 0.047, co: 0.07 };
});

// angles (in x,z) where the circle (p, r) leaves the wooden opening, and the sweep that passes outside it
function outsideArc(p, r) {
  if (!p.corner) return p.sz > 0 ? [0, Math.PI] : [Math.PI, 2 * Math.PI];
  const dx = IX - Math.abs(p.x), dz = IZ - Math.abs(p.z);
  const a = Math.atan2(p.sz * dz, -p.sx * Math.sqrt(r * r - dz * dz));   // on the long rail line z = ±IZ
  const b = Math.atan2(-p.sz * Math.sqrt(r * r - dx * dx), p.sx * dx);   // on the short rail line x = ±IX
  const out = Math.atan2(p.sz, p.sx);
  const wrap = (v) => Math.atan2(Math.sin(v), Math.cos(v));
  const da = wrap(a - out), db = wrap(b - out);
  return [out + da, out + db];
}
const arcPts = (p, r, a0, a1, n = 24) => Array.from({ length: n + 1 }, (_, i) => {
  const a = a0 + (a1 - a0) * (i / n);
  return { x: p.x + Math.cos(a) * r, z: p.z + Math.sin(a) * r };
});
// world (x, z) outline -> Shape; extruded along +y after rotateX(-90°), hence y = -z
const shapeOf = (pts) => new THREE.Shape(pts.map((q) => new THREE.Vector2(q.x, -q.z)));
const flatShape = (pts, y0, depth, bevel = 0) => {
  // ExtrudeGeometry adds the bevel on top of the depth: `depth` here is the total height
  const g = new THREE.ExtrudeGeometry(shapeOf(pts), { depth: depth - 2 * bevel, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 3 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0 + bevel, 0);
  return g;
};

/** Cloth outline: the wooden opening with every pocket mouth bitten out, so no cloth can show beyond a pocket. */
function clothOutline() {
  if (!TABLE.pockets.length) return [{ x: -IX, z: -IZ }, { x: IX, z: -IZ }, { x: IX, z: IZ }, { x: -IX, z: IZ }];
  const pts = [];
  // pockets walked NW -> NE -> SE -> SW; each bite runs inside the opening from the rail line we arrive on to the next one
  for (const [i, from] of [[0, 1], [1, 0], [2, 0], [5, 1], [4, 1], [3, 0]]) {
    const p = POCKETS[i], ends = outsideArc(p, p.r);
    const a0 = ends[from], a1 = ends[1 - from];
    const sweep = -(((a0 - a1) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI));
    pts.push(...arcPts(p, p.r, a0, a0 + sweep, 40));
  }
  return pts;
}

/** Cushion along one rail: nose exactly on TABLE.rails, ends mitred back into the pockets. */
function cushionGeometry(rail) {
  const H = TABLE.cushionHeight, E = 0.0045;
  const toward = (p, q) => { const k = E / Math.hypot(q[0] - p[0], q[1] - p[1]); return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]; };
  const foot = [-0.018, 0], nose = [0, H], back = [-CUSHION, TOP];
  // two points just below and above the nose carry normals that turn smoothly over it: it reads as rounded rubber under cloth
  const prof = [foot, toward(nose, foot), nose, toward(nose, back), back, [-CUSHION, 0]];   // [towards the bed, height]
  const shade = [0.5, 0.93, 1.06, 1, 0.9, 0.5];
  const out = prof.map((p, k) => { const q = prof[(k + 1) % prof.length], d = [q[0] - p[0], q[1] - p[1]], l = Math.hypot(...d); return [d[1] / l, -d[0] / l]; });   // of edge k
  const mid = (a, b) => { const l = Math.hypot(a[0] + b[0], a[1] + b[1]); return [(a[0] + b[0]) / l, (a[1] + b[1]) / l]; };
  const lower = out[0], upper = out[3], round = mid(lower, upper);
  const ends = { 0: [out[0], out[0]], 1: [lower, round], 2: [round, upper], 3: [out[3], out[3]], 4: [out[4], out[4]], 5: [out[5], out[5]] };
  const ax = rail.a.x, az = rail.a.z;
  const dx = rail.b.x - ax, dz = rail.b.z - az, len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
  // how far the facing runs past the nose end per metre of depth: 45° at corners, about 70° at the side pockets
  const slope = (q) => (Math.abs(q.x) < 0.2 && Math.abs(rail.n.z) > 0.5 ? 1 / Math.tan(THREE.MathUtils.degToRad(70)) : 1);
  const vert = (end, k) => {
    const [n, y] = prof[k];
    const q = end ? rail.b : rail.a;
    const shift = (end ? 1 : -1) * -n * slope(q);
    return [q.x + rail.n.x * n + ux * shift, y, q.z + rail.n.z * n + uz * shift, (end ? len + shift : shift), y - n];
  };
  const pos = [], uv = [], nor = [], col = [];
  const put = (v, n, c) => { pos.push(v[0], v[1], v[2]); uv.push(v[3], v[4]); nor.push(...n); col.push(c, c, c); };
  // winding depends on which way a->b runs relative to the inward normal
  const flip = ux * rail.n.z - uz * rail.n.x > 0;
  const tri = (a, b, c) => { for (const v of flip ? [a, c, b] : [a, b, c]) put(...v); };
  const wide = (p) => [rail.n.x * p[0], p[1], rail.n.z * p[0]];
  for (let k = 0; k < prof.length; k++) {
    const j = (k + 1) % prof.length, n0 = wide(ends[k][0]), n1 = wide(ends[k][1]);
    const a = [vert(0, k), n0, shade[k]], b = [vert(0, j), n1, shade[j]], c = [vert(1, j), n1, shade[j]], d = [vert(1, k), n0, shade[k]];
    tri(a, b, c); tri(a, c, d);
  }
  // the facings: flat, dull and darker than the nose, darkest deep under it
  for (const end of [0, 1]) {
    const s = end ? 1 : -1, t = slope(end ? rail.b : rail.a);
    const fx = s * ux + rail.n.x * s * s * t, fz = s * uz + rail.n.z * s * s * t, l = Math.hypot(fx, fz);
    const n = [fx / l, 0, fz / l];
    const v = (k) => [vert(end, k), n, 0.34 + 0.36 * prof[k][1] / TOP];
    for (let k = 1; k < prof.length - 1; k++) { if (end) tri(v(0), v(k), v(k + 1)); else tri(v(0), v(k + 1), v(k)); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** One side of the wooden frame (four pieces, mitred on the corner diagonals so the grain follows each rail). */
function railPiece(long, s) {
  const notch = (i) => { const p = POCKETS[i]; const [a0, a1] = outsideArc(p, p.co); return { p, a0, a1 }; };
  const pts = [];
  const R0 = 0.07;   // rounded outer corner, half of it belongs to each neighbour
  const outerArc = (cx, cz, from, to) => {
    for (let i = 0; i <= 6; i++) { const a = from + (to - from) * (i / 6); pts.push({ x: cx + Math.cos(a) * R0, z: cz + Math.sin(a) * R0 }); }
  };
  if (long) {
    const [w, mid, e] = s < 0 ? [0, 1, 2] : [3, 4, 5];
    const A = (deg) => s * deg * Math.PI / 180;
    outerArc(-(OX - R0), s * (OZ - R0), A(135), A(90));
    outerArc(OX - R0, s * (OZ - R0), A(90), A(45));
    if (!TABLE.pockets.length) pts.push({ x: IX, z: s * IZ }, { x: -IX, z: s * IZ });
    else {
    const ne = notch(e), nm = notch(mid), nw = notch(w);
    pts.push(...arcPts(ne.p, ne.p.co, Math.atan2(ne.p.sz, ne.p.sx), ne.a0, 14));
    const side = arcPts(nm.p, nm.p.co, nm.a0, nm.a1, 20);
    pts.push(...side.sort((a, b) => b.x - a.x));
    pts.push(...arcPts(nw.p, nw.p.co, nw.a0, Math.atan2(nw.p.sz, nw.p.sx), 14));
    }
  } else {
    const [n, so] = s < 0 ? [0, 3] : [2, 5];
    const base = s < 0 ? Math.PI : 0;
    outerArc(s * (OX - R0), -(OZ - R0), s < 0 ? base + Math.PI / 4 : -Math.PI / 4, base);
    outerArc(s * (OX - R0), OZ - R0, base, s < 0 ? base - Math.PI / 4 : Math.PI / 4);
    if (!TABLE.pockets.length) pts.push({ x: s * IX, z: IZ }, { x: s * IX, z: -IZ });
    else {
    const a = notch(so), b = notch(n);
    pts.push(...arcPts(a.p, a.p.co, Math.atan2(a.p.sz, a.p.sx), a.a1, 14));
    pts.push(...arcPts(b.p, b.p.co, b.a1, Math.atan2(b.p.sz, b.p.sx), 14));
    }
  }
  const g = flatShape(pts, -0.036, WOOD_TOP + 0.036, 0.006);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    uv.setXY(i, (long ? x : z) * 0.55 + (s > 0 ? 0.31 : 0), ((long ? z : x) + y) * 1.9);
  }
  return g;
}

// soft occlusion strip: opaque along edge a-b, fading towards `n`
function shadeStrip(a, b, n, width, y) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([a.x, y, a.z, b.x, y, b.z, b.x + n.x * width, y, b.z + n.z * width, a.x + n.x * width, y, a.z + n.z * width], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

// ---------------------------------------------------------------- cue stick
const CUE_PARTS = [   // [name, length, radius at the tip end, radius at the butt end]; total length 1.46 m
  ['tip', 0.01, 0.0062, 0.0064], ['ferrule', 0.026, 0.0064, 0.0066], ['shaft', 0.70, 0.0066, 0.0104], ['joint', 0.022, 0.0107, 0.0108],
  ['forearm', 0.30, 0.0106, 0.0126], ['ringA', 0.012, 0.0127, 0.0127], ['wrap', 0.22, 0.0126, 0.0139], ['ringB', 0.012, 0.0141, 0.0141],
  ['sleeve', 0.128, 0.014, 0.0156], ['cap', 0.012, 0.0158, 0.0158], ['bumper', 0.018, 0.0152, 0.0138],
];
const CUE_LEN = CUE_PARTS.reduce((s, p) => s + p[1], 0);

// canvas: x = around the stick, y = 0 at the butt end of the part, y = h at its tip end
function cueCanvas(len, draw) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = Math.max(16, Math.min(1536, Math.round(len * 2048)));
  draw(c.getContext('2d'), c.width, c.height);
  return c;
}
function paintWood(g, w, h, wd, rnd) {
  g.fillStyle = wd.base; g.fillRect(0, 0, w, h);
  g.strokeStyle = wd.grain; g.fillStyle = wd.grain;
  if (wd.figure === 'carbon') {
    for (let y = 0; y < h; y += 8) {
      for (let x = 0; x < w; x += 16) { g.globalAlpha = 0.55; g.fillRect(x + (((y / 8) % 4) * 4), y, 8, 7); }
    }
  } else {
    const n = wd.figure === 'straight' ? 34 : 22;
    for (let i = 0; i < n; i++) {
      const x = rnd() * w, amp = wd.figure === 'burl' ? 6 + rnd() * 18 : 1 + rnd() * 4, k = (wd.figure === 'burl' ? 3 : 1) + rnd() * 3, ph = rnd() * 7;
      g.globalAlpha = 0.14 + rnd() * (wd.figure === 'burl' ? 0.4 : 0.34);
      g.lineWidth = 0.8 + rnd() * (wd.figure === 'burl' ? 5 : 2.4);
      const k2 = k * (2.3 + rnd()), ph2 = rnd() * 7, amp2 = wd.figure === 'burl' ? amp * 0.5 : 0;
      for (const ox of [-w, 0, w]) {
        g.beginPath();
        for (let y = 0; y <= h + 6; y += 6) g.lineTo(x + ox + amp * Math.sin((y / h) * k * 6.28 + ph) + amp2 * Math.sin((y / h) * k2 * 6.28 + ph2), y);
        g.stroke();
      }
    }
    if (wd.figure === 'birdseye') {
      for (let i = 0; i < h * 0.16; i++) {
        const x = rnd() * w, y = rnd() * h, r = 2 + rnd() * 4;
        g.globalAlpha = 0.75; g.beginPath(); g.ellipse(x, y, r * 0.8, r, 0, 0, 6.3); g.fill();
        g.globalAlpha = 0.35; g.lineWidth = 1.5; g.beginPath(); g.ellipse(x, y, r * 1.9, r * 2.3, 0, 0, 6.3); g.stroke();
      }
    }
  }
  g.globalAlpha = 1;
}
// inlays pointing from the butt end of the forearm towards the joint
function paintPoints(g, w, h, pt) {
  if (!pt) return;
  const n = 4, cell = w / n;
  const layers = [...pt.veneer, pt.color];
  for (let i = 0; i < n; i++) {
    const cx = (i + 0.5) * cell;
    layers.forEach((c, k) => {
      const inset = k * 6;
      g.fillStyle = c; g.beginPath();
      if (pt.style === 'diamond') {
        for (const [cy, hw, hh] of [[h * 0.3, 24, h * 0.14], [h * 0.62, 17, h * 0.09]]) {
          const a = Math.max(0, hw - inset), b = Math.max(0, hh - inset * 3);
          g.moveTo(cx, cy - b); g.lineTo(cx + a, cy); g.lineTo(cx, cy + b); g.lineTo(cx - a, cy); g.closePath();
        }
      } else {
        const hw = cell * (pt.style === 'splice' ? 0.5 : 0.4) - inset, tip = h * 0.82 - inset * 7;
        if (hw <= 0) return;
        g.moveTo(cx - hw, 0); g.lineTo(cx, tip); g.lineTo(cx + hw, 0); g.closePath();
      }
      g.fill();
    });
  }
}
function paintWrap(g, w, h, wr, rnd) {
  g.fillStyle = wr.base; g.fillRect(0, 0, w, h);
  g.fillStyle = wr.fleck; g.strokeStyle = wr.fleck;
  if (wr.type === 'linen') {
    for (let y = 0; y < h; y += 4) {
      g.globalAlpha = 0.25; g.fillStyle = '#000'; g.fillRect(0, y, w, 1);
      g.fillStyle = wr.fleck;
      for (let x = 0; x < w; x += 3) if (rnd() < 0.34) { g.globalAlpha = 0.35 + rnd() * 0.6; g.fillRect(x, y + 1, 3 + rnd() * 4, 2); }
    }
  } else {
    for (let i = 0; i < w * h * 0.03; i++) { g.globalAlpha = rnd() * 0.45; g.fillRect(rnd() * w, rnd() * h, 2, 2); }
    g.globalAlpha = 0.9; g.setLineDash([6, 5]); g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(w * 0.25, 4); g.lineTo(w * 0.25, h - 4); g.stroke();   // seam stitching
    g.setLineDash([]);
  }
  g.globalAlpha = 1;
}
function paintRings(g, w, h, base, colors) {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  const band = h / (colors.length * 2 + 1);
  colors.forEach((c, i) => { g.fillStyle = c; g.fillRect(0, band * (2 * i + 1), w, band); });
}

/** Cue along +x from the tip at the origin. Every material is returned so the caller can fade the whole stick. */
// The stick is one mesh with one material: the parts are painted into one strip of texture, one below the other, and a second
// strip carries what used to be separate materials (red = reflections, green = roughness, blue = metal). Eleven transparent
// meshes, each drawn again for its shadow, cost a phone more than the balls did.
function buildCue(style, segments, envMap, fine = true) {
  const group = new THREE.Group();
  const rnd = prng([...style.id].reduce((s, c) => s * 31 + c.charCodeAt(0), 7));
  const mat = (o) => ({ envMapIntensity: 0.9, roughness: 0.3, metalness: 0, ...o });
  const tex = (len, draw, o) => mat({ paint: cueCanvas(len, draw), ...o });
  const metalRing = style.joint.metal > 0.5;
  const material = {
    tip: () => mat({ color: '#8a6440', roughness: 0.9 }),
    ferrule: () => mat({ color: style.ferrule, roughness: 0.25 }),
    shaft: (len) => tex(len, (g, w, h) => paintWood(g, w, h, style.shaft, rnd), { roughness: style.shaft.figure === 'carbon' ? 0.22 : 0.34 }),
    joint: (len) => tex(len, (g, w, h) => paintRings(g, w, h, style.joint.color, [style.rings[0]]), { metalness: style.joint.metal, roughness: metalRing ? 0.22 : 0.3 }),
    forearm: (len) => tex(len, (g, w, h) => { paintWood(g, w, h, style.forearm, rnd); paintPoints(g, w, h, style.points); }, { roughness: 0.2 }),
    ringA: (len) => tex(len, (g, w, h) => paintRings(g, w, h, style.forearm.grain, style.rings), { metalness: metalRing ? 0.6 : 0.1 }),
    wrap: (len) => (style.wrap.type === 'none'
      ? tex(len, (g, w, h) => paintWood(g, w, h, style.forearm, rnd), { roughness: 0.2 })
      : tex(len, (g, w, h) => paintWrap(g, w, h, style.wrap, rnd), { roughness: style.wrap.type === 'linen' ? 0.85 : 0.55, envMapIntensity: 0.4 })),
    ringB: (len) => material.ringA(len),
    sleeve: (len) => tex(len, (g, w, h) => {
      paintWood(g, w, h, style.sleeve, rnd);
      if (style.points) paintPoints(g, w, h, { ...style.points, style: 'diamond' });
    }, { roughness: 0.2 }),
    cap: () => mat({ color: style.cap, roughness: 0.25 }),
    bumper: () => mat({ color: style.bumper, roughness: 0.85 }),
  };
  let off = 0, H = 0;
  const px = fine ? 2048 : 1400, parts = [];
  const part = (g, look, len) => { const h = Math.max(12, Math.round(len * px)); parts.push({ g, look, y: H, h }); H += h; };
  for (const [name, len, rTip, rButt] of CUE_PARTS) {
    const g = new THREE.CylinderGeometry(rButt, rTip, len, segments, 1);
    g.rotateZ(-Math.PI / 2); g.translate(off + len / 2, 0, 0);
    part(g, material[name](len), len); off += len;
  }
  // chalked dome on the leather tip
  part(new THREE.SphereGeometry(0.0062, segments, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1).rotateZ(Math.PI / 2), mat({ color: style.tip, roughness: 1, envMapIntensity: 0.2 }), 0);
  const map = canvasTex(256, H, (g, w) => {
    for (const p of parts) {
      if (p.look.paint) g.drawImage(p.look.paint, 0, p.y, w, p.h);
      else { g.fillStyle = p.look.color; g.fillRect(0, p.y, w, p.h); }
    }
  });
  const orm = canvasTex(4, H, (g, w) => {
    for (const { look, y, h } of parts) {
      g.fillStyle = `rgb(${Math.round(look.envMapIntensity / 0.9 * 255)},${Math.round(look.roughness * 255)},${Math.round(look.metalness * 255)})`;
      g.fillRect(0, y, w, h);
    }
  }, false);
  map.wrapS = orm.wrapS = THREE.RepeatWrapping;
  for (const p of parts) {   // v = 1 is the top row of the canvas; half a pixel is kept clear of the neighbours
    const uv = p.g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (p.y + 0.5 + (1 - uv.getY(i)) * (p.h - 1)) / H);
  }
  const m = new THREE.Mesh(joined(parts.map((p) => p.g)), new THREE.MeshStandardMaterial({
    transparent: true, map, envMap, envMapIntensity: 0.9, roughness: 1, metalness: 1, roughnessMap: orm, metalnessMap: orm, aoMap: orm,
  }));
  m.castShadow = true;
  group.add(m);
  return { group, mats: [m.material] };
}

// ---------------------------------------------------------------- geometry helpers
/** One non-indexed geometry out of several; keeps the attributes they all have. The parts are consumed. */
function joined(parts) {
  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g)), out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv', 'color']) {
    if (!flat.every((g) => g.attributes[name])) continue;
    const size = flat[0].attributes[name].itemSize, all = new Float32Array(flat.reduce((n, g) => n + g.attributes[name].count, 0) * size);
    let o = 0;
    for (const g of flat) { all.set(g.attributes[name].array, o); o += g.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(all, size));
  }
  for (const g of [...parts, ...flat]) g.dispose();
  return out;
}
/** Things that never move and share a material become one mesh: every separate mesh costs the processor a draw call and three's
 *  bookkeeping on every frame, which is what a phone runs out of first. */
function fuse(group) {
  const sets = new Map();
  for (const m of group.children) {
    m.updateMatrix(); m.matrixAutoUpdate = false;
    if (!m.isMesh) continue;
    const key = [m.material.uuid, m.castShadow, m.receiveShadow, m.renderOrder].join();
    if (sets.has(key)) sets.get(key).push(m); else sets.set(key, [m]);
  }
  for (const list of sets.values()) {
    if (list.length < 2) continue;
    const m = new THREE.Mesh(joined(list.map((x) => x.geometry.clone().applyMatrix4(x.matrix))), list[0].material);
    m.castShadow = list[0].castShadow; m.receiveShadow = list[0].receiveShadow; m.renderOrder = list[0].renderOrder; m.matrixAutoUpdate = false;
    for (const x of list) { x.geometry.dispose(); group.remove(x); }
    group.add(m);
  }
}
function ribbonGeometry(pts, width, y, dash = 0, gap = 0) {
  const pos = [], idx = [];
  const hw = width / 2;
  let on = true, rem = dash || Infinity;
  const quad = (ax, az, bx, bz, nx, nz, ay = 0, by = 0) => {
    const o = pos.length / 3;
    pos.push(ax - nx, y + ay, az - nz, ax + nx, y + ay, az + nz, bx + nx, y + by, bz + nz, bx - nx, y + by, bz - nz);
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  };
  for (let i = 0; i + 1 < pts.length; i++) {
    const p = pts[i], q = pts[i + 1];
    const dx = q.x - p.x, dz = q.z - p.z, len = Math.hypot(dx, dz);
    if (len < 1e-7) continue;
    const ux = dx / len, uz = dz / len, nx = -uz * hw, nz = ux * hw;
    if (!dash) { quad(p.x, p.z, q.x, q.z, nx, nz, p.y, q.y); continue; }
    let s = 0;
    while (s < len - 1e-9) {
      const seg = Math.min(rem, len - s);
      if (on) quad(p.x + ux * s, p.z + uz * s, p.x + ux * (s + seg), p.z + uz * (s + seg), nx, nz);
      s += seg; rem -= seg;
      if (rem <= 1e-9) { on = !on; rem = on ? dash : gap; }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

function simplify(points, minDist = 0.012) {
  if (!points || points.length < 2) return points || [];
  const out = [points[0]];
  let last = points[0];
  for (let i = 1; i < points.length - 1; i++) {
    if (Math.hypot(points[i].x - last.x, points[i].z - last.z) >= minDist) { out.push(points[i]); last = points[i]; }
  }
  out.push(points[points.length - 1]);
  return out;
}

function disposeObject(o) {
  o.traverse((n) => {
    if (n.geometry && !n.geometry.userData.shared) n.geometry.dispose();
    if (n.material) {
      const ms = Array.isArray(n.material) ? n.material : [n.material];
      for (const m of ms) if (!m.userData.shared) { m.map?.dispose(); m.roughnessMap?.dispose(); m.dispose(); }
    }
  });
}

// ---------------------------------------------------------------- the lounge around the table
// Nothing here is lit at run time: light is baked into vertex colours once, so the whole room costs a dozen flat draw calls
// and the only real lighting stays on the table. No flat walls: arcs of curtain, columns and furniture stand in the dark.
const FLOOR_Y = -0.8;
const polar = (deg, r) => ({ x: Math.cos(deg * Math.PI / 180) * r, z: Math.sin(deg * Math.PI / 180) * r });
const lin = (hex) => new THREE.Color(hex);

/** Collects transformed, baked geometry into one buffer. */
function batch() {
  const pos = [], col = [], uv = [];
  const n = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
  return {
    /** paint(point, normal, outColour, uv) fills the colour of each vertex; geometry is consumed */
    add(geo, matrix, paint) {
      const g = geo.index ? geo.toNonIndexed() : geo;
      if (matrix) g.applyMatrix4(matrix);
      const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
      for (let i = 0; i < P.count; i++) {
        p.fromBufferAttribute(P, i); n.fromBufferAttribute(N, i);
        paint(p, n, c.setRGB(0, 0, 0), U ? { x: U.getX(i), y: U.getY(i) } : null);
        pos.push(p.x, p.y, p.z); col.push(c.r, c.g, c.b);
        if (U) uv.push(U.getX(i), U.getY(i));
      }
      if (g !== geo) g.dispose();
      geo.dispose();
    },
    mesh(material, order = 0) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      if (uv.length * 3 === pos.length * 2) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      const m = new THREE.Mesh(g, material);
      m.renderOrder = order; m.matrixAutoUpdate = false;
      return m;
    },
  };
}
const at = (x, y, z, ry = 0, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(
  new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(sx, sy, sz));
// rotation that turns local +z towards the table
const faceIn = (x, z) => Math.atan2(-x, -z);

// practical lamps that paint the room: [x, y, z, colour, strength, reach]
function roomLights() {
  const L = [];
  const add = (x, y, z, hex, i, reach) => L.push({ x, y, z, c: lin(hex), i, reach });
  // warm uplights washing the curtains from the floor
  for (const [a0, a1] of CURTAINS) for (let a = a0 + 6; a < a1 - 2; a += 13) { const q = polar(a, 5.92); add(q.x, FLOOR_Y + 0.12, q.z, '#ff9a48', 1.5, 0.62); }
  for (const a of COLUMNS) { const q = polar(a, 5.3); add(q.x, FLOOR_Y + 0.1, q.z, '#ffb468', 1.25, 0.55); }
  for (const s of [-1, 0, 1]) { const q = polar(BAR_AZ + s * 15, 4.85); add(q.x, 0.82, q.z, '#ffb45e', 0.85, 0.75); }
  { const q = polar(BAR_AZ, 5.55); add(q.x, 0.55, q.z, '#ff9c3c', 1.1, 1.0); }
  for (const l of FLOOR_LAMPS) { const q = polar(l[0], l[1]); add(q.x, 0.42, q.z, '#ffbe72', 1.5, 0.85); }
  { const q = polar(TABLE2[0], TABLE2[1]); add(q.x, 0.85, q.z, '#ffdcaa', 2.2, 0.8); }
  return L;
}
const BAR_AZ = -137;
const TABLE2 = [-31, 5.1];                        // azimuth (deg), radius
const FLOOR_LAMPS = [[38, 4.9], [128, 5.1]];
const CURTAINS = [[-102, -56], [-14, 24], [58, 108], [150, 196]];
const COLUMNS = [-108, -52, -18, 29, 53, 113, 145, 201];

/** Baked light at a point: a cool dusk ambient, the warm practicals and a little spill from the table lamp. */
function makeBaker(lights) {
  const amb = lin('#2b3644'), lamp = lin('#ffd9a6');
  return (p, n, albedo, out) => {
    let r = amb.r * 0.55, g = amb.g * 0.55, b = amb.b * 0.55;
    for (const l of lights) {
      const dx = l.x - p.x, dy = l.y - p.y, dz = l.z - p.z, d2 = dx * dx + dy * dy + dz * dz;
      const q = 1 + d2 / (l.reach * l.reach);
      if (q > 60) continue;
      const nd = n ? (n.x * dx + n.y * dy + n.z * dz) / (Math.sqrt(d2) + 1e-6) : 0.7;
      const k = l.i * (Math.max(0, nd) * 0.9 + 0.1) / (q * q);
      r += l.c.r * k; g += l.c.g * k; b += l.c.b * k;
    }
    // the pendant: whatever faces the middle of the room catches some of it
    const d2 = p.x * p.x + (1.6 - p.y) * (1.6 - p.y) + p.z * p.z, d = Math.sqrt(d2);
    const nd = n ? Math.max(0, (-n.x * p.x + n.y * (1.6 - p.y) - n.z * p.z) / d) : 0.7;
    const k = 2.2 * nd / (4 + d2);
    r += lamp.r * k; g += lamp.g * k; b += lamp.b * k;
    return out.setRGB(albedo.r * r, albedo.g * g, albedo.b * b);
  };
}
// the room sinks into the dusk with height: towards the backdrop's own colour, so nothing ends in a visible top edge
const DUSK = new THREE.Color('#08090d');
const falloff = (c, p, top = 2.4) => {
  const h = Math.min(1, Math.max(0, (p.y - 0.4) / (top - 0.4)));
  return c.lerp(DUSK, h * h * (3 - 2 * h));
};

function curtainGeometry(a0, a1, seed, fine) {
  const rnd = prng(seed), R0 = 6.2, len = (a1 - a0) * Math.PI / 180 * R0;
  const nx = Math.round(len * (fine ? 26 : 14)), ny = fine ? 18 : 10, y1 = 2.6;
  const g = new THREE.PlaneGeometry(1, 1, nx, ny), P = g.attributes.position;
  const ph = rnd() * 7;
  for (let i = 0; i < P.count; i++) {
    const u = P.getX(i) + 0.5, v = P.getY(i) + 0.5, s = u * len;
    const fold = 0.11 * Math.sin(s * 17 + 1.6 * Math.sin(s * 3.1 + ph)) + 0.035 * Math.sin(s * 41 + ph + v * 2);
    const a = (a0 + (a1 - a0) * u) * Math.PI / 180, r = R0 + fold * (1.25 - v * 0.5);
    P.setXYZ(i, Math.cos(a) * r, FLOOR_Y + v * (y1 - FLOOR_Y), Math.sin(a) * r);
  }
  g.computeVertexNormals();
  return g;
}

function columnGeometry(fine) {
  const pts = [[0.19, 0], [0.19, 0.09], [0.15, 0.13], [0.115, 0.2], [0.11, 0.3], [0.105, 0.55], [0.1, 0.9], [0.097, 1.35], [0.095, 1.8], [0.094, 2.3], [0.092, 2.9], [0.09, 3.4]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  const seg = fine ? 40 : 18, g = new THREE.LatheGeometry(pts, seg), P = g.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i), a = Math.atan2(z, x);
    if (y > 0.18) { const k = 1 - 0.1 * Math.pow(Math.abs(Math.sin(a * 8)), 0.6); P.setXYZ(i, x * k, y, z * k); }   // flutes
  }
  g.computeVertexNormals();
  return g;
}

// back bar: an amber light box with shelves of bottles in silhouette
function barShelfTexture() {
  return canvasTex(1024, 384, (g, w, h) => {
    const rnd = prng(41);
    g.fillStyle = '#0c0807'; g.fillRect(0, 0, w, h);
    const rows = [118, 224, 330];
    for (const y of rows) {
      const glow = g.createLinearGradient(0, y - 100, 0, y);
      glow.addColorStop(0, 'rgba(120,52,14,0.12)'); glow.addColorStop(0.65, 'rgba(214,118,38,0.55)'); glow.addColorStop(1, 'rgba(255,190,96,0.95)');
      g.fillStyle = glow; g.fillRect(20, y - 100, w - 40, 100);
      for (let x = 34; x < w - 50; x += 24 + rnd() * 22) {
        const bw = 13 + rnd() * 13, bh = 44 + rnd() * 42, neck = 3 + rnd() * 3;
        g.fillStyle = ['rgba(26,10,4,0.92)', 'rgba(8,26,16,0.9)', 'rgba(70,30,6,0.82)', 'rgba(14,14,20,0.94)'][Math.floor(rnd() * 4)];
        g.beginPath();
        g.moveTo(x, y); g.lineTo(x, y - bh * 0.6); g.quadraticCurveTo(x, y - bh * 0.72, x + bw / 2 - neck, y - bh * 0.76);
        g.lineTo(x + bw / 2 - neck, y - bh); g.lineTo(x + bw / 2 + neck, y - bh); g.lineTo(x + bw / 2 + neck, y - bh * 0.76);
        g.quadraticCurveTo(x + bw, y - bh * 0.72, x + bw, y - bh * 0.6); g.lineTo(x + bw, y); g.fill();
        g.fillStyle = 'rgba(255,214,150,0.55)'; g.fillRect(x + 2, y - bh * 0.56, 2, bh * 0.45);
        if (rnd() < 0.6) { g.fillStyle = 'rgba(214,186,130,0.45)'; g.fillRect(x + 1, y - bh * 0.4, bw - 2, bh * 0.18); }
      }
      g.fillStyle = '#ffd69a'; g.fillRect(16, y, w - 32, 3);
      g.fillStyle = '#1a100a'; g.fillRect(16, y + 3, w - 32, 9);
    }
    g.fillStyle = '#120b07';
    for (let x = 0; x <= w; x += 256) g.fillRect(Math.min(w - 12, Math.max(0, x - 6)), 0, 12, h);
    const fade = g.createLinearGradient(0, 0, w, 0);
    fade.addColorStop(0, 'rgba(8,6,6,0.85)'); fade.addColorStop(0.18, 'rgba(8,6,6,0)'); fade.addColorStop(0.82, 'rgba(8,6,6,0)'); fade.addColorStop(1, 'rgba(8,6,6,0.85)');
    g.fillStyle = fade; g.fillRect(0, 0, w, h);
  });
}

function rugTexture() {
  return canvasTex(1024, 704, (g, w, h) => {
    const rnd = prng(5);
    g.fillStyle = '#4a1c1e'; g.fillRect(0, 0, w, h);
    const frame = (m, lw, col) => { g.strokeStyle = col; g.lineWidth = lw; g.strokeRect(m, m, w - 2 * m, h - 2 * m); };
    frame(30, 34, '#1d2433'); frame(12, 5, '#8d6a3a'); frame(52, 4, '#8d6a3a'); frame(78, 2, '#8d6a3a');
    const motif = (x, y, r, col) => { g.fillStyle = col; g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r * 0.7, y); g.lineTo(x, y + r); g.lineTo(x - r * 0.7, y); g.fill(); };
    for (let x = 62; x < w - 30; x += 36) for (const y of [30, h - 30]) motif(x, y, 11, '#9c7843');
    for (let y = 66; y < h - 40; y += 36) for (const x of [30, w - 30]) motif(x, y, 11, '#9c7843');
    for (let y = 130; y < h - 110; y += 74) for (let x = 140; x < w - 110; x += 74) { motif(x, y, 17, 'rgba(160,118,70,0.32)'); motif(x, y, 7, 'rgba(20,28,44,0.7)'); }
    for (let i = 0; i < 26000; i++) { g.fillStyle = rnd() < 0.55 ? 'rgba(0,0,0,0.22)' : 'rgba(255,220,180,0.05)'; g.fillRect(rnd() * w, rnd() * h, 2, 2); }
  });
}

function buildRoom(scene, opts, maxAniso) {
  const fine = !opts.compact;
  const room = new THREE.Group();
  scene.add(room);
  const lights = roomLights(), bake = makeBaker(lights);
  const rnd = prng(23);
  const flat = (o) => new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, dithering: true, fog: false, ...o });
  const solid = batch(), emissive = batch(), shelf = batch(), mirror = batch();
  const paint = (hex, gain = 1, top) => { const a = lin(hex); return (p, n, c) => { falloff(bake(p, n, a, c), p, top).multiplyScalar(gain); }; };
  const glow = (hex, gain = 1) => { const a = lin(hex).multiplyScalar(gain); return (p, n, c) => c.copy(a); };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const cyl = (rt, rb, h, seg = fine ? 20 : 10, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);

  // ---- backdrop: a dome, so there is no corner or horizon line anywhere
  {
    const g = new THREE.SphereGeometry(13, 40, 24);
    const stops = [[-1, '#030304'], [-0.08, '#050506'], [0.01, '#0c0e13'], [0.09, '#0d0c11'], [0.22, '#08090d'], [0.5, '#050608'], [1, '#030305']].map(([t, h]) => [t, lin(h)]);
    const b = batch();
    b.add(g, null, (p, n, c) => {
      const t = p.y / 13;
      let k = 1; while (k < stops.length - 1 && t > stops[k][0]) k++;
      const lo = stops[k - 1], hi = stops[k];
      c.copy(lo[1]).lerp(hi[1], Math.min(1, Math.max(0, (t - lo[0]) / (hi[0] - lo[0]))));
      // a warmer and a cooler side give the darkness a direction
      const w = 0.5 + 0.5 * Math.cos(Math.atan2(p.z, p.x) - 0.9);
      c.r *= 0.75 + 0.55 * w; c.b *= 1.25 - 0.4 * w;
    });
    room.add(b.mesh(flat({ side: THREE.BackSide }), 9));
  }

  // ---- floor: dark boards, a soft pool under the pendant, black long before its edge
  {
    const tex = woodTex('#5a3d2a', '#1c0f08', '#8a6444', { w: 1024, h: 1024, lines: 300, seed: 11 });
    const g2 = tex.image.getContext('2d');
    for (let y = 0; y < 1024; y += 128) {   // board joints
      g2.fillStyle = 'rgba(0,0,0,0.6)'; g2.fillRect(0, y, 1024, 3);
      g2.fillStyle = 'rgba(255,220,180,0.1)'; g2.fillRect(0, y + 3, 1024, 2);
      g2.fillStyle = 'rgba(0,0,0,0.55)'; g2.fillRect((y * 7) % 1024, y, 3, 128);
    }
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = maxAniso;
    const g = new THREE.RingGeometry(0.001, 9, fine ? 128 : 72, fine ? 56 : 36);
    g.rotateX(-Math.PI / 2);
    const uv = g.attributes.uv, P = g.attributes.position;
    for (let i = 0; i < P.count; i++) uv.setXY(i, P.getX(i) * 0.55, P.getZ(i) * 0.55);
    const white = lin('#ffffff'), pool = lin('#ffd3a0'), tmp = new THREE.Vector3(0, 1, 0);
    const b = batch();
    b.add(g, at(0, FLOOR_Y, 0), (p, n, c) => {
      const r = Math.hypot(p.x, p.z);
      bake(p, tmp, white, c).multiplyScalar(0.55);
      const k = 1.15 * Math.exp(-(p.x * p.x / 6.5 + p.z * p.z / 4.2));
      c.r += pool.r * k; c.g += pool.g * k; c.b += pool.b * k;
      // the table's own occlusion
      const ex = Math.max(0, Math.abs(p.x) - 1.05), ez = Math.max(0, Math.abs(p.z) - 0.45);
      c.multiplyScalar(0.22 + 0.78 * Math.min(1, Math.hypot(ex, ez) / 0.75));
      c.multiplyScalar(1 - Math.min(1, Math.max(0, (r - 5.6) / 2.8)));
    });
    room.add(b.mesh(flat({ map: tex }), 7));
  }
  {
    const g = new THREE.PlaneGeometry(4.5, 3.1, 36, 26).rotateX(-Math.PI / 2);
    const tex = rugTexture(); tex.anisotropy = maxAniso;
    const white = lin('#ffffff'), pool = lin('#ffd9ae'), up = new THREE.Vector3(0, 1, 0);
    const b = batch();
    b.add(g, at(0, FLOOR_Y + 0.006, 0), (p, n, c) => {
      bake(p, up, white, c).multiplyScalar(0.45);
      const k = 0.62 * Math.exp(-(p.x * p.x / 5 + p.z * p.z / 3));
      c.r += pool.r * k; c.g += pool.g * k; c.b += pool.b * k;
      const ex = Math.max(0, Math.abs(p.x) - 1.05), ez = Math.max(0, Math.abs(p.z) - 0.45);
      c.multiplyScalar(0.25 + 0.75 * Math.min(1, Math.hypot(ex, ez) / 0.6));
    });
    room.add(b.mesh(flat({ map: tex }), 8));
  }

  // ---- architecture
  CURTAINS.forEach(([a0, a1], i) => solid.add(curtainGeometry(a0, a1, 60 + i, fine), null, (p, n, c) => {
    if (n.x * p.x + n.z * p.z > 0) n.negate();   // lit from the room side
    falloff(bake(p, n, lin('#7a1f22'), c), p, 2.3);
  }));
  for (const a of COLUMNS) {
    const q = polar(a, 5.55);
    solid.add(columnGeometry(fine), at(q.x, FLOOR_Y, q.z), paint('#5b4a3c', 1, 2.3));
    for (const y of [0.14, 1.55]) emissive.add(cyl(0.122, 0.122, 0.014, fine ? 28 : 14, true), at(q.x, FLOOR_Y + y, q.z), (p, n, c) => {
      const lit = 0.18 + 0.82 * Math.max(0, -(n.x * q.x + n.z * q.z) / 5.55);
      c.copy(lin('#c79a4e')).multiplyScalar(lit * lit * (y > 1 ? 0.3 : 0.7));
    });
  }

  // ---- bar
  {
    const R0 = 5.0;
    for (let i = -5; i <= 5; i++) {   // counter built from panels along the arc
      const a = BAR_AZ + i * 4.2, q = polar(a, R0), ry = faceIn(q.x, q.z);
      solid.add(box(0.37, 0.98, 0.34), at(q.x, FLOOR_Y + 0.49, q.z, ry), paint('#4a2616'));
      for (const s of [-0.09, 0.09]) {
        const m = at(q.x, FLOOR_Y + 0.52, q.z, ry).multiply(at(s, 0, 0.176));
        solid.add(box(0.045, 0.72, 0.012), m, paint('#8a4a28'));
      }
      solid.add(box(0.385, 0.05, 0.47), at(q.x, FLOOR_Y + 1.005, q.z, ry), paint('#6b3a20', 1.3));
      const lip = (y, z, t, gain) => emissive.add(box(0.385, t, t), at(q.x, FLOOR_Y + y, q.z, ry).multiply(at(0, 0, z)), glow('#d9a552', gain));
      lip(0.975, 0.24, 0.012, 0.75); lip(0.16, 0.24, 0.022, 0.32);
    }
    const g = new THREE.PlaneGeometry(1, 1, 24, 1), P = g.attributes.position;
    for (let i = 0; i < P.count; i++) {
      const q = polar(BAR_AZ - 24 * (P.getX(i) * 2), 5.75);
      P.setXYZ(i, q.x, P.getY(i) > 0 ? 1.12 : -0.12, q.z);
    }
    g.computeVertexNormals();
    shelf.add(g, null, (p, n, c) => c.setRGB(0.8, 0.8, 0.8));
    for (let i = -9; i <= 9; i++) {
      const q = polar(BAR_AZ + i * 2.55, 5.66), ry = faceIn(q.x, q.z);
      solid.add(box(0.27, 0.68, 0.2), at(q.x, FLOOR_Y + 0.34, q.z, ry), paint('#2a170e'));
      solid.add(box(0.27, 0.09, 0.14), at(q.x, 1.17, q.z, ry), paint('#2a170e'));
    }
    for (let i = 0; i < 9; i++) {   // bottles and glasses standing on the counter
      const q = polar(BAR_AZ - 19 + i * 4.6 + rnd() * 2, 4.95 + rnd() * 0.1), tall = 0.16 + rnd() * 0.12;
      solid.add(cyl(0.024, 0.03, tall, 10), at(q.x, FLOOR_Y + 1.03 + tall / 2, q.z), paint(['#3d5a2a', '#7a4612', '#24302c'][i % 3], 1.6));
      solid.add(cyl(0.009, 0.012, 0.07, 8), at(q.x, FLOOR_Y + 1.06 + tall, q.z), paint('#8a7a5a', 1.4));
      emissive.add(box(0.004, tall * 0.6, 0.004), at(q.x * 0.994, FLOOR_Y + 1.03 + tall / 2, q.z * 0.994), glow('#ffd9a0', 0.35));
    }
    for (const s of [-1, 0, 1]) {   // three little pendants over the counter
      const q = polar(BAR_AZ + s * 13, 4.92);
      solid.add(cyl(0.035, 0.11, 0.11, 18, true), at(q.x, 0.9, q.z), paint('#1d1a18'));
      emissive.add(new THREE.CircleGeometry(0.096, 18).rotateX(Math.PI / 2), at(q.x, 0.848, q.z), glow('#ffd39a'));
      emissive.add(cyl(0.112, 0.112, 0.012, 24, true), at(q.x, 0.848, q.z), glow('#e0a552'));
      solid.add(cyl(0.004, 0.004, 1.3, 6), at(q.x, 1.6, q.z), paint('#6a5432'));
    }
    for (const da of [-17, -6.5, 5, 16]) {   // stools
      const q = polar(BAR_AZ + da, 4.52 + rnd() * 0.08);
      solid.add(cyl(0.17, 0.16, 0.08), at(q.x, FLOOR_Y + 0.73, q.z), paint('#5c1d1c', 1.3));
      solid.add(cyl(0.022, 0.028, 0.66, 10), at(q.x, FLOOR_Y + 0.36, q.z), paint('#9a7a46', 1.4));
      solid.add(cyl(0.16, 0.19, 0.03), at(q.x, FLOOR_Y + 0.02, q.z), paint('#3a2f20'));
      emissive.add(new THREE.TorusGeometry(0.12, 0.008, 6, 24).rotateX(Math.PI / 2), at(q.x, FLOOR_Y + 0.26, q.z), glow('#b4863e', 0.6));
      emissive.add(new THREE.TorusGeometry(0.167, 0.005, 6, 32).rotateX(Math.PI / 2), at(q.x, FLOOR_Y + 0.77, q.z), glow('#b4863e', 0.45));
    }
  }

  // ---- lounge corners: floor lamp, two club chairs, a drinks table
  FLOOR_LAMPS.forEach(([az, rad], i) => {
    const q = polar(az, rad);
    solid.add(cyl(0.14, 0.16, 0.025), at(q.x, FLOOR_Y + 0.012, q.z), paint('#4a3a22'));
    solid.add(cyl(0.012, 0.012, 1.18, 8), at(q.x, FLOOR_Y + 0.6, q.z), paint('#a5834a', 1.5));
    emissive.add(cyl(0.13, 0.22, 0.26, fine ? 28 : 14, true), at(q.x, 0.52, q.z), (p, n, c) => {
      c.copy(lin('#c8813c')).lerp(lin('#ffe0ae'), Math.min(1, Math.max(0, (0.65 - p.y) / 0.26)));
    });
    for (const s of [-1, 1]) {
      const c2 = polar(az + s * 9.5, rad - 0.25), ry = faceIn(c2.x, c2.z) + s * 0.7;
      const part = (geo, x, y, z, hex) => solid.add(geo, at(c2.x, FLOOR_Y, c2.z, ry).multiply(at(x, y, z)), paint(hex));
      const col = i ? '#24403a' : '#5a2a1c';
      part(new THREE.CapsuleGeometry(0.09, 0.42, 4, 12).rotateZ(Math.PI / 2), 0, 0.3, 0.02, col);
      part(box(0.56, 0.18, 0.5), 0, 0.18, 0, col);
      part(new THREE.CapsuleGeometry(0.11, 0.4, 4, 12).rotateZ(Math.PI / 2), 0, 0.62, -0.24, col);
      part(box(0.56, 0.36, 0.14), 0, 0.44, -0.26, col);
      for (const x of [-0.31, 0.31]) {
        part(new THREE.CapsuleGeometry(0.085, 0.4, 4, 12).rotateX(Math.PI / 2), x, 0.43, -0.02, col);
        part(box(0.15, 0.34, 0.54), x, 0.24, -0.02, col);
      }
    }
    const t = polar(az, rad - 0.55);
    solid.add(cyl(0.2, 0.2, 0.025), at(t.x, FLOOR_Y + 0.5, t.z), paint('#6b3a20', 1.4));
    solid.add(cyl(0.02, 0.06, 0.5, 10), at(t.x, FLOOR_Y + 0.25, t.z), paint('#9a7a46'));
    emissive.add(cyl(0.028, 0.022, 0.07, 12), at(t.x + 0.05, FLOOR_Y + 0.55, t.z - 0.03), glow('#8a4a12'));
  });

  // ---- a second table, far off
  {
    const q = polar(TABLE2[0], TABLE2[1]), ry = 0.95;
    const part = (geo, x, y, z) => [geo, at(q.x, 0, q.z, ry).multiply(at(x, y, z))];
    solid.add(...part(box(1.9, 0.2, 1.02), 0, -0.12, 0), paint('#4a2314'));
    solid.add(...part(new THREE.PlaneGeometry(1.66, 0.78, 20, 10).rotateX(-Math.PI / 2), 0, -0.016, 0), paint('#1d8a62', 0.85));
    for (const sz of [-1, 1]) solid.add(...part(box(1.9, 0.05, 0.12), 0, 0, sz * 0.45), paint('#5a2c18', 1.2));
    for (const sx of [-1, 1]) solid.add(...part(box(0.12, 0.05, 0.78), sx * 0.89, 0, 0), paint('#5a2c18', 1.2));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) solid.add(...part(cyl(0.085, 0.06, 0.58, 4), sx * 0.76, -0.51, sz * 0.36), paint('#3a1b10'));
    for (let i = 0; i < 7; i++) emissive.add(...part(new THREE.SphereGeometry(0.028, 12, 8), rnd() * 1.3 - 0.65, 0.012, rnd() * 0.6 - 0.3), glow(ballSet().colors[i], 0.45));
    solid.add(...part(cyl(0.13, 0.19, 0.11, 4), 0, 0.98, 0), paint('#22201c'));
    for (const s of [-1, 1]) {
      solid.add(...part(box(0.55, 0.1, 0.24), s * 0.42, 0.98, 0), paint('#22201c'));
      emissive.add(...part(new THREE.PlaneGeometry(0.5, 0.2).rotateX(Math.PI / 2), s * 0.42, 0.928, 0), glow('#ffe6bc'));
      emissive.add(...part(box(0.55, 0.012, 0.25), s * 0.42, 0.935, 0), glow('#b4863e', 0.8));
    }
    solid.add(...part(cyl(0.004, 0.004, 1.3, 6), 0, 1.68, 0), paint('#6a5432'));
  }

  // ---- what the polished floor gives back: a smear from each lamp towards the middle of the room
  {
    const smear = (az, rad, wid, len, hex, gain) => {
      const q = polar(az, rad), g = new THREE.PlaneGeometry(wid, len).rotateX(-Math.PI / 2).translate(0, 0, len / 2 - 0.15);
      const col = lin(hex).multiplyScalar(gain);
      mirror.add(g, at(q.x, FLOOR_Y + 0.009, q.z, faceIn(q.x, q.z)), (p, n, c) => c.copy(col));
    };
    for (const s of [-1, 0, 1]) smear(BAR_AZ + s * 13, 4.75, 0.3, 1.6, '#ffae54', 0.3);
    smear(BAR_AZ, 4.8, 2.2, 1.0, '#c8701e', 0.2);
    for (const [az, rad] of FLOOR_LAMPS) smear(az, rad, 0.5, 1.8, '#ffb866', 0.3);
    smear(TABLE2[0], TABLE2[1], 0.9, 1.7, '#ffdcaa', 0.2);
    for (const [a0, a1] of CURTAINS) for (let a = a0 + 6; a < a1 - 2; a += 13) smear(a, 5.95, 0.34, 0.9, '#ff8a34', 0.22);
  }
  const smearTex = canvasTex(64, 256, (g, w, h) => {
    const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w * 2 - 1, v = y / h, i = (y * w + x) * 4;
      const a = Math.pow(Math.max(0, 1 - u * u), 2.2) * Math.pow(Math.max(0, 1 - v), 1.7) * Math.min(1, v * 9);
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255 * a; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, false);

  room.add(solid.mesh(flat({ side: THREE.DoubleSide }), 1));
  room.add(emissive.mesh(flat(), 2));
  const shelfTex = barShelfTexture(); shelfTex.anisotropy = maxAniso;
  room.add(shelf.mesh(flat({ map: shelfTex, side: THREE.DoubleSide })));
  room.add(mirror.mesh(flat({ map: smearTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), 0));
  return room;
}

// ---------------------------------------------------------------- air: lamp halos, far bokeh, haze, the pendant's cone, dust
function buildAtmosphere(scene, opts) {
  const rnd = prng(91);
  const list = [];   // kind 0 = out-of-focus disc, 1 = halo round a lamp, 2 = haze
  const sprite = (x, y, z, s, hex, a, k) => list.push([x, y, z, s, hex, a, k]);
  // colours here are what reaches the screen, so the discs add softly on top of the dark
  const tones = ['#ffb254', '#ffb254', '#ffd49a', '#ff8a34', '#e8c070', '#66b0a4'];
  for (const [az, spread, n] of [[-34, 16, 16], [16, 14, 10], [44, 20, 16], [128, 22, 14], [178, 26, 16], [-78, 24, 14], [-160, 12, 8]]) {
    for (let i = 0; i < n * (opts.compact ? 0.6 : 1); i++) {
      const q = polar(az + (rnd() - 0.5) * spread * 1.5, 7.2 + rnd() * 3.2), big = rnd();
      sprite(q.x, -0.15 + Math.pow(rnd(), 1.4) * 1.9, q.z, 0.025 + big * big * 0.11, tones[Math.floor(rnd() * tones.length)], 0.16 + rnd() * 0.42 * (1 - big * 0.5), 0);
    }
  }
  for (const s of [-1, 0, 1]) { const q = polar(BAR_AZ + s * 13, 4.9); sprite(q.x, 0.85, q.z, 0.34, '#ffb45e', 0.42, 1); }
  for (const [az, rad] of FLOOR_LAMPS) { const q = polar(az, rad - 0.05); sprite(q.x, 0.52, q.z, 0.75, '#ffa850', 0.33, 1); }
  { const q = polar(TABLE2[0], TABLE2[1] - 0.1); sprite(q.x, 0.9, q.z, 0.85, '#ffd49a', 0.24, 1); }
  for (let a = 0; a < 360; a += 36) { const q = polar(a + rnd() * 20, 5.1); sprite(q.x, 0.15 + rnd() * 0.7, q.z, 1.7 + rnd(), a % 72 ? '#8a5a34' : '#3c5a6c', 0.085, 2); }
  const g = spriteGeometry(list);
  const u = { uBokeh: { value: 1 }, uHaze: { value: 1 }, uFar: { value: 1 }, uCone: { value: 0.1 }, uDust: { value: 1 }, uTime: { value: 0 }, uScale: { value: 1000 } };
  const additive = (o) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, ...o });
  const sprites = new THREE.Mesh(g, additive({
    uniforms: { uHaze: u.uHaze, uFar: u.uFar, uBokeh: u.uBokeh },
    vertexShader: `attribute vec2 corner; attribute float aSize; attribute vec3 color; attribute float kind; uniform float uHaze; uniform float uFar; uniform float uBokeh;
      varying vec2 vC; varying vec3 vCol; varying float vK;
      void main(){ vC = corner; vK = kind; vec4 mv = modelViewMatrix*vec4(position,1.0); mv.xy += corner*aSize;
        float f = uFar * smoothstep(0.7, 2.6, -mv.z) * (kind > 1.5 ? uHaze : kind < 0.5 ? uBokeh : 1.0);
        vCol = pow(color, vec3(1.0/2.2)) * f; gl_Position = projectionMatrix*mv;
        if (kind < 0.5 && uBokeh < 0.005) gl_Position = vec4(0.0, 0.0, 2.0, 1.0); }`,   // discs that are off cost no pixels
    fragmentShader: `varying vec2 vC; varying vec3 vCol; varying float vK;
      void main(){ float d = length(vC); if (d > 1.0) discard;
        // a disc with a slightly brighter rim, like a fast lens out of focus; halos and haze are plain soft falloffs
        float a = vK < 0.5 ? (1.0 - smoothstep(0.66, 1.0, d)) * (0.72 + 0.28*smoothstep(0.45, 0.85, d)) : pow(1.0 - d, vK < 1.5 ? 2.4 : 1.6);
        float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898,78.233)))*43758.5453) - 0.5;
        gl_FragColor = vec4(max(vCol*a + n/255.0*step(0.002, a), 0.0), 1.0); }`,
  }));
  sprites.renderOrder = 8; sprites.frustumCulled = false;

  // the pendant's light in the air: an open skirt from the shade down towards the cloth, soft at every edge
  const cg = new THREE.CylinderGeometry(1, 1, 1, 64, 12, true), P = cg.attributes.position, tt = [];
  for (let i = 0; i < P.count; i++) {
    const t = 0.5 - P.getY(i), x = P.getX(i), z = P.getZ(i);
    P.setXYZ(i, x * (0.76 + 0.66 * t), 1.695 - t * 1.66, z * (0.16 + 0.72 * t));
    tt.push(t);
  }
  cg.setAttribute('aT', new THREE.Float32BufferAttribute(tt, 1));
  cg.computeVertexNormals();
  const cone = new THREE.Mesh(cg, additive({
    uniforms: { uCone: u.uCone },
    vertexShader: `attribute float aT; varying float vT; varying vec3 vN; varying vec3 vV;
      void main(){ vT = aT; vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform float uCone; varying float vT; varying vec3 vN; varying vec3 vV;
      void main(){ float f = pow(clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0), 1.8);
        float a = uCone * f * smoothstep(0.0, 0.05, vT) * pow(1.0 - vT, 1.15);
        float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898,78.233)))*43758.5453) - 0.5;
        gl_FragColor = vec4(max(vec3(1.0, 0.83, 0.58)*a + n/255.0*step(0.004, a), 0.0), 1.0); }`,
  }));
  cone.renderOrder = 9;

  const n = opts.compact ? 110 : 260, dp = [], ds = [];
  for (let i = 0; i < n; i++) {
    const t = 0.05 + rnd() * 0.72, a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 0.95;
    dp.push(Math.cos(a) * r * (0.76 + 0.66 * t), 1.68 - t * 1.62, Math.sin(a) * r * (0.16 + 0.72 * t));
    ds.push(rnd());
  }
  const dg = new THREE.BufferGeometry();
  dg.setAttribute('position', new THREE.Float32BufferAttribute(dp, 3));
  dg.setAttribute('aSeed', new THREE.Float32BufferAttribute(ds, 1));
  const dust = new THREE.Points(dg, additive({
    uniforms: { uTime: u.uTime, uScale: u.uScale, uDust: u.uDust },
    vertexShader: `attribute float aSeed; uniform float uTime; uniform float uScale; uniform float uDust; varying float vA;
      void main(){ vec3 p = position; float s = aSeed*6.2831;
        p += vec3(sin(uTime*0.13 + s*3.0), sin(uTime*0.09 + s*5.0), cos(uTime*0.11 + s*7.0)) * 0.07;
        vec4 mv = modelViewMatrix*vec4(p,1.0); float px = uScale * (0.0022 + 0.0028*aSeed) / -mv.z;
        vA = uDust * (0.1 + 0.25*aSeed) * (0.55 + 0.45*sin(uTime*0.7 + s*11.0)) * smoothstep(0.35, 1.0, -mv.z);
        gl_PointSize = clamp(px, 1.0, 9.0); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `varying float vA; void main(){ float d = length(gl_PointCoord - 0.5)*2.0; gl_FragColor = vec4(vec3(1.0,0.86,0.62) * vA * (1.0 - smoothstep(0.3, 1.0, d)), 1.0); }`,
  }));
  dust.renderOrder = 10; dust.frustumCulled = false;
  scene.add(sprites, cone, dust);
  /** halos of another room, each { x, y, z, size, color, strength }: they replace the lamps, haze and discs of this one. */
  const setHalos = (halos) => {
    sprites.geometry.dispose();
    sprites.geometry = spriteGeometry(halos.map((h) => [h.x, h.y, h.z, h.size ?? 0.5, h.color ?? '#ffb45e', h.strength ?? 0.35, 1]));
  };
  return { u, sprites, cone, dust, setHalos };
}
function spriteGeometry(list) {
  const pos = [], corner = [], size = [], col = [], kind = [], idx = [];
  for (const [x, y, z, s, hex, a, k] of list) {
    const o = pos.length / 3, c = new THREE.Color(hex).multiplyScalar(a);
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(x, y, z); corner.push(u, v); size.push(s); col.push(c.r, c.g, c.b); kind.push(k); }
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('corner', new THREE.Float32BufferAttribute(corner, 2));
  g.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 1));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('kind', new THREE.Float32BufferAttribute(kind, 1));
  g.setIndex(idx);
  return g;
}

// ---------------------------------------------------------------- grade, bloom, lens
/** Own minimal passes (the Android build does not ship three/addons/postprocessing). The scene is drawn into an MSAA target
 *  flagged as an "XR" target, which makes three tone map and encode exactly as it does for the screen: 8 bit is enough, no
 *  float support needed, and the colours are those of the direct render. */
function createPost(renderer) {
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const quad = new THREE.Mesh(tri, null);
  quad.frustumCulled = false;
  const stage = new THREE.Scene();
  stage.add(quad);
  const VERT = 'varying vec2 vUv; void main(){ vUv = position.xy*0.5+0.5; gl_Position = vec4(position.xy,0.0,1.0); }';
  const mat = (uniforms, fragmentShader, defines = {}) => new THREE.ShaderMaterial({ uniforms, defines, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false });
  const down = mat({ tSrc: { value: null }, uPx: { value: new THREE.Vector2() }, uCut: { value: 0 } },
    `uniform sampler2D tSrc; uniform vec2 uPx; uniform float uCut; varying vec2 vUv;
     void main(){ vec3 c = (texture2D(tSrc, vUv+uPx*vec2(-1,-1)).rgb + texture2D(tSrc, vUv+uPx*vec2(1,-1)).rgb + texture2D(tSrc, vUv+uPx*vec2(-1,1)).rgb + texture2D(tSrc, vUv+uPx*vec2(1,1)).rgb)*0.25;
       if (uCut > 0.0) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(uCut, 1.02, l); }
       gl_FragColor = vec4(c, 1.0); }`);
  const blur = mat({ tSrc: { value: null }, uDir: { value: new THREE.Vector2() } },
    `uniform sampler2D tSrc; uniform vec2 uDir; varying vec2 vUv;
     void main(){ vec3 c = texture2D(tSrc, vUv).rgb*0.227;
       c += (texture2D(tSrc, vUv+uDir*1.385).rgb + texture2D(tSrc, vUv-uDir*1.385).rgb)*0.316;
       c += (texture2D(tSrc, vUv+uDir*3.231).rgb + texture2D(tSrc, vUv-uDir*3.231).rgb)*0.070;
       gl_FragColor = vec4(c, 1.0); }`);
  const uniforms = {
    tSrc: { value: null }, tBloom: { value: null }, tSoft: { value: null }, tDepth: { value: null },
    uVig: { value: 0.2 }, uGrade: { value: 0.5 }, uCentre: { value: 0.5 }, uFade: { value: 0 }, uBloom: { value: 0.5 },
    uDof: { value: 0 }, uFocus: { value: 2 }, uNear: { value: 0.02 }, uFar: { value: 30 }, uAspect: { value: 1.6 },
  };
  const FRAG = `uniform sampler2D tSrc; uniform float uVig; uniform float uGrade; uniform float uCentre; uniform float uFade; uniform float uAspect; varying vec2 vUv;
    #ifdef FULL
    uniform sampler2D tBloom; uniform sampler2D tSoft; uniform sampler2D tDepth; uniform float uBloom; uniform float uDof; uniform float uFocus; uniform float uNear; uniform float uFar;
    #endif
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
    void main(){
      vec3 c = texture2D(tSrc, vUv).rgb;
      #ifdef FULL
      if (uDof > 0.001) {   // menu only: what is off the focal distance melts into the blurred copy
        float z = texture2D(tDepth, vUv).x*2.0-1.0;
        float d = 2.0*uNear*uFar/(uFar+uNear - z*(uFar-uNear));
        float coc = clamp(abs(d-uFocus)/d*1.9 - 0.22, 0.0, 1.0);
        c = mix(c, texture2D(tSoft, vUv).rgb, coc*uDof);
      }
      vec3 bl = texture2D(tBloom, vUv).rgb*uBloom;
      c += bl*(1.0 - c);
      #endif
      // gentle S curve, then cool shadows against warm highlights
      vec3 s = c*c*(3.0-2.0*c);
      c = mix(c, s, 0.16*uGrade);
      float l = dot(c, vec3(0.2126,0.7152,0.0722));
      c += vec3(-0.008, 0.004, 0.012)*uGrade*(1.0-smoothstep(0.0, 0.4, l))*smoothstep(0.0, 0.06, l);
      c *= mix(vec3(1.0), vec3(1.04, 1.0, 0.93), uGrade*smoothstep(0.35, 0.9, l));
      vec2 q = (vUv - vec2(uCentre, 0.5))*vec2(uAspect, 1.0)/max(uAspect*0.62, 1.0);
      c *= 1.0 - uVig*smoothstep(0.36, 1.0, length(q));
      c *= 1.0 - uFade;
      c += (hash(gl_FragCoord.xy) + hash(gl_FragCoord.xy+17.31) - 1.0)/255.0;
      gl_FragColor = vec4(c, 1.0);
    }`;
  const combine = mat(uniforms, FRAG), combineFull = mat(uniforms, FRAG, { FULL: 1 });
  const fadeMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });

  // for a picture without a post pass: the corners of the PC's 'play' look (as in FRAG below), a touch warm, multiplied onto it
  const vigMat = new THREE.ShaderMaterial({
    uniforms: { uAspect: uniforms.uAspect }, depthTest: false, depthWrite: false, toneMapped: false,
    transparent: true, premultipliedAlpha: true, blending: THREE.MultiplyBlending,
    vertexShader: 'uniform float uAspect; varying vec2 vQ; void main(){ vQ = position.xy*0.5*vec2(uAspect, 1.0)/max(uAspect*0.62, 1.0); gl_Position = vec4(position.xy,0.0,1.0); }',
    fragmentShader: 'varying vec2 vQ; void main(){ gl_FragColor = vec4(vec3(1.0, 0.99, 0.97)*(1.0 - 0.24*smoothstep(0.36, 1.0, length(vQ))), 1.0); }',
  });

  let main = null, level = -1, half = null, quarter = [], w = 0, h = 0;
  const size = new THREE.Vector2();
  /** One triangle over the finished frame on screen. */
  const over = (material) => {
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    pass(material, null);
    renderer.autoClear = auto;
  };
  const target = (tw, th, extra) => new THREE.WebGLRenderTarget(tw, th, { depthBuffer: false, ...extra });
  function dispose() {
    if (main) { main.depthTexture?.dispose(); main.dispose(); }
    half?.dispose();
    for (const t of quarter) t.dispose();
    main = half = null; quarter = [];
  }
  function build(lv) {
    dispose();
    level = lv;
    renderer.getDrawingBufferSize(size);
    w = size.x; h = size.y;
    main = target(w, h, { depthBuffer: true, samples: 4, colorSpace: THREE.SRGBColorSpace });
    main.isXRRenderTarget = true;
    main.texture.internalFormat = 'RGBA8';   // the values are already encoded: an sRGB format would convert them again
    if (lv < 2) { main.resolveDepthBuffer = false; return; }
    main.depthTexture = new THREE.DepthTexture(w, h);
    const hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1), qw = Math.max(1, w >> 2), qh = Math.max(1, h >> 2);
    half = target(hw, hh);
    quarter = [target(qw, qh), target(qw, qh), target(qw, qh), target(qw, qh)];   // bloom a/b, soft a/b
  }
  const pass = (material, to) => { quad.material = material; renderer.setRenderTarget(to); renderer.render(stage, cam); };
  // src -> half -> quarter, blurred in place; returns the texture
  function pyramid(src, a, b, cut) {
    down.uniforms.tSrc.value = src; down.uniforms.uPx.value.set(0.5 / w, 0.5 / h); down.uniforms.uCut.value = cut; pass(down, half);
    down.uniforms.tSrc.value = half.texture; down.uniforms.uPx.value.set(1 / half.width, 1 / half.height); down.uniforms.uCut.value = 0; pass(down, a);
    blur.uniforms.tSrc.value = a.texture; blur.uniforms.uDir.value.set(1 / a.width, 0); pass(blur, b);
    blur.uniforms.tSrc.value = b.texture; blur.uniforms.uDir.value.set(0, 1 / a.height); pass(blur, a);
    return a.texture;
  }
  return {
    uniforms,
    render(scene, camera, lv) {
      renderer.getDrawingBufferSize(size);
      if (lv !== level || !main || size.x !== w || size.y !== h) build(lv);
      renderer.setRenderTarget(main);
      renderer.render(scene, camera);
      uniforms.tSrc.value = main.texture;
      uniforms.uAspect.value = w / h;
      if (lv >= 2) {
        uniforms.tBloom.value = pyramid(main.texture, quarter[0], quarter[1], 0.88);
        uniforms.tSoft.value = uniforms.uDof.value > 0.001 ? pyramid(main.texture, quarter[2], quarter[3], 0) : quarter[0].texture;
        uniforms.tDepth.value = main.depthTexture;
        uniforms.uNear.value = camera.near; uniforms.uFar.value = camera.far;
      }
      pass(lv >= 2 ? combineFull : combine, null);
    },
    // without a post pass the dip to black is one translucent triangle over the finished frame
    fade(k) { fadeMat.opacity = k; over(fadeMat); },
    vignette(aspect) { uniforms.uAspect.value = aspect; over(vigMat); },
    release() { dispose(); level = -1; },
  };
}

// ---------------------------------------------------------------- scene
export function createScene(container, opts = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: opts.antialias !== false, powerPreference: 'high-performance' });
  // render resolution: app.js picks it from the user's graphics setting (opts.pixelRatio); 1.5x on phones, 2x on desktop
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, opts.pixelRatio || (opts.compact ? 1.5 : 2)));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // neutral keeps the ball colours true; filmic curves wash the yellow and orange out to pastels
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // The shadow map is a whole second render of every caster. Most frames nothing that casts a shadow moves (the user is
  // looking / aiming), so it is redrawn only when a ball or the cue actually moved — see render() below.
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050506);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.02, 30);
  camera.position.set(-1.7, 0.75, 0);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = lampEnvironment();
  let envRT = pmrem.fromScene(envScene, 0, 0.1, 30), envTex = envRT.texture;   // both replaced by setRoom
  disposeObject(envScene);
  pmrem.dispose();
  scene.environment = envTex;
  scene.environmentIntensity = 0.6;

  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  // ---- lights
  const hemi = new THREE.HemisphereLight(0xbcc8dc, 0x2c5242, 0.6);
  scene.add(hemi);
  const spot = new THREE.SpotLight(0xfff0d6, 11, 0, 0.98, 0.85, 2);
  spot.position.set(0, 1.7, 0);
  spot.target.position.set(0, 0, 0);
  spot.castShadow = true;
  spot.shadow.mapSize.set(opts.compact ? 1024 : 2048, opts.compact ? 1024 : 2048);
  spot.shadow.camera.near = 0.6;
  spot.shadow.camera.far = 3.2;
  // normalBias used to be 0.012 (12 mm): the shadow lookup point was pushed that far off the cloth, so the ball's shadow
  // detached from its contact point and the balls looked like they hovered. Keep it ~1 texel (1.3 mm at this resolution).
  spot.shadow.bias = -0.0002;
  spot.shadow.normalBias = 0.0025;
  spot.shadow.radius = 3;
  scene.add(spot, spot.target);

  const still = (g) => { g.updateMatrixWorld(true); g.traverse((o) => { o.matrixAutoUpdate = false; o.matrixWorldAutoUpdate = false; }); };   // it never moves: its matrices are made once
  let room = new THREE.Group();      // empty until setRoom() or, when there is nothing to put in, plainRoom()
  scene.add(room);
  const air = buildAtmosphere(scene, opts);
  if (!opts.compact) {   // a low, cool edge light from behind separates the dark table from the dark room
    const rim = new THREE.DirectionalLight(0x8496b4, 0.22);
    rim.position.set(3, 0.7, -2.4);
    scene.add(rim);
  }

  // lamp (visual only): a slim linear pendant with brass trim
  const lamp = new THREE.Group();
  let lampOn = true;
  {
    const body = new THREE.MeshStandardMaterial({ color: 0x121417, roughness: 0.45, metalness: 0.6 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xb8904a, roughness: 0.3, metalness: 0.9 });
    const prof = new THREE.Shape([[-0.17, 0], [0.17, 0], [0.09, 0.11], [-0.09, 0.11]].map(([a, b]) => new THREE.Vector2(a, b)));
    const shade = new THREE.Mesh(new THREE.ExtrudeGeometry(prof, { depth: 1.55, bevelEnabled: false }).rotateY(Math.PI / 2).translate(-0.775, 0, 0), body);
    lamp.add(shade);
    for (const sz of [-1, 1]) { const t = new THREE.Mesh(new THREE.BoxGeometry(1.57, 0.012, 0.012), brass); t.position.set(0, 0.004, sz * 0.17); lamp.add(t); }
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.3), new THREE.MeshBasicMaterial({ color: 0xffefd2, toneMapped: false }));
    glow.rotation.x = Math.PI / 2; glow.position.y = -0.001;
    lamp.add(glow);
    for (const sx of [-0.6, 0.6]) {
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 1.2, 8), brass);
      cord.position.set(sx, 0.7, 0); lamp.add(cord);
    }
    fuse(lamp);
    lamp.position.set(0, 1.7, 0);
    scene.add(lamp);
  }

  // ---- table
  const table = new THREE.Group();
  scene.add(table);

  const weave = clothTexture();
  weave.wrapS = weave.wrapT = THREE.RepeatWrapping; weave.repeat.set(5, 5); weave.anisotropy = maxAniso;   // UVs are metres: one tile per 20 cm
  // colours and the rail's grain come from setTableStyle
  // The cloth fills most of the screen and has no gloss to speak of: phones get the plain matt material, which looks the same
  // and leaves out the reflections, the dearest part of every pixel.
  const matt = (o) => (opts.compact ? new THREE.MeshLambertMaterial({ map: weave }) : new THREE.MeshStandardMaterial({ map: weave, metalness: 0, envMapIntensity: 0.35, ...o }));
  // What the lamp and the room give back from the fuller materials, for a plain matt one (linear light, measured against the PC
  // picture: much the same for every cloth colour). Without it the cloth is cold and far too saturated.
  const SHEEN = new THREE.Color(0.030, 0.026, 0.020);
  const addSheen = (c, k) => c.setRGB(c.r + SHEEN.r * k, c.g + SHEEN.g * k, c.b + SHEEN.b * k);
  const FUZZ = 0.75;   // how much paler the cloth turns at a glancing angle
  const clothMat = clothShader(matt({ roughness: 0.96 }), { bump: true, sheen: FUZZ });
  // emissive: the undercut faces no light and reads as a black stripe; vertex colours shade it and the facings
  const cushionMat = clothShader(matt({ roughness: 0.92 }), { sheen: FUZZ * 0.6 });
  cushionMat.vertexColors = true;
  const grain = { brushed: brushedTexture(), wood: woodTex('#808080', '#101010', '#f0f0f0', { srgb: false }) };
  for (const t of Object.values(grain)) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = maxAniso; }
  const railU = railUniforms();
  const woodMat = railShader(opts.compact
    ? new THREE.MeshStandardMaterial({ map: grain.brushed, roughness: 0.45, metalness: 0, envMap: envTex, envMapIntensity: 0.7 })
    : new THREE.MeshPhysicalMaterial({ map: grain.brushed, roughness: 0.55, metalness: 0, specularIntensity: 0.3, clearcoat: 0.24, clearcoatRoughness: 0.22, envMap: envTex, envMapIntensity: 0.7 }), railU);
  // leather grain and its relief: flat until the scan is in
  const leatherMat = new THREE.MeshStandardMaterial({ color: 0x0d0b0a, map: flatTexture(214, 214, 214, true), normalMap: flatTexture(128, 128, 255), roughness: 0.52, metalness: 0, envMap: envTex, envMapIntensity: 0.45 });
  const stitchMat = new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0, envMap: envTex, envMapIntensity: 0.2 });
  // the leather liner going down into the dark: lit by nothing, its depth is in the vertex colours
  const holeMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const voidMat = new THREE.MeshBasicMaterial({ color: 0x010101 });
  // the cloth rolling over the edge of a pocket: a soft dark rim instead of a cut
  const lipMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });

  const sightMat = new THREE.MeshStandardMaterial({ roughness: 0.18, metalness: 0.25, envMap: envTex, envMapIntensity: 1 });
  // the ornament lies in the surface of the wood: no depth of its own, a little duller than the sights
  const inlayMat = new THREE.MeshStandardMaterial({ roughness: 0.34, metalness: 0.35, envMap: envTex, envMapIntensity: 0.8, transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const envMats = [woodMat, leatherMat, stitchMat, sightMat, inlayMat];   // everything that holds envTex itself
  const inlayMaps = new Map();
  let tableStyleId = null;
  // weak machines: matt stand-ins for the materials that fill the screen, with the same colours and textures
  const plain = new Map([clothMat, cushionMat, woodMat].filter((m) => !m.isMeshLambertMaterial).map((m) => [m, new THREE.MeshLambertMaterial({ map: m.map, vertexColors: m.vertexColors })]));
  for (const [full, lite] of plain) { if (full === woodMat) railShader(lite, railU); else clothShader(lite); }
  let economy = false;
  const seen = tableSeen();          // what the balls reflect of the table
  function dressTable() {
    for (const [full, lite] of plain) {
      lite.map = full.map; lite.color.copy(full.color); lite.emissive.copy(full.emissive);
      if (full === clothMat) lite.emissive.add(SHEEN); else if (full === cushionMat) addSheen(lite.emissive, 0.75);
    }
    const back = new Map([...plain].map(([a, b]) => [b, a]));
    table.traverse((o) => { const m = (economy ? plain : back).get(o.material); if (m) o.material = m; });
  }
  function setTableStyle(id) {
    const st = tableStyle(id);
    if (st.id === tableStyleId) return;
    tableStyleId = st.id;
    clothMat.color.set(st.cloth);
    if (opts.compact) clothMat.emissive.copy(SHEEN);
    cushionMat.color.set(st.cushion);
    cushionMat.emissive.set(st.cushion).multiplyScalar(0.12);
    if (opts.compact) addSheen(cushionMat.emissive, 0.75);
    hemi.groundColor.set(st.cloth).lerp(new THREE.Color(0x6a6a6a), 0.25);
    dressRail(st);
    sightMat.color.set(st.sight);
    if (!inlayMaps.has(st.inlay)) { const t = inlayTex(st.inlay); t.anisotropy = maxAniso; inlayMaps.set(st.inlay, t); }
    inlayMat.alphaMap = inlayMaps.get(st.inlay);
    inlayMat.color.set(st.sight);
    leatherMat.color.set(st.leather).multiplyScalar(1.5);
    stitchMat.color.set(st.leather).lerp(new THREE.Color('#a8947a'), 0.22);
    holeMat.color.set(st.leather).multiplyScalar(0.7).addScalar(0.004);
    seen.btCloth.value.set(st.cloth).multiplyScalar(0.78);
    seen.btCushion.value.set(st.cushion).multiplyScalar(0.78);
    seen.btRail.value.set(st.rail.wood ? st.rail.wood[0] : st.rail.paint);
    dressTable();
  }
  const veneers = {};                // the scanned grain, once it is in
  function dressRail(st) {
    const { wood, paint, rough, metal } = st.rail, steely = metal > 0.5;
    woodMat.map = wood ? veneers[VENEER[st.id]] || grain.wood : grain.brushed;
    if (wood) setRailColours(railU, ...wood, 0.35);
    else {
      const shade = (k) => `#${new THREE.Color(paint).multiplyScalar(k).getHexString()}`;
      setRailColours(railU, paint, metal ? shade(0.72) : paint, metal ? shade(1.3) : paint, metal ? 0.3 : 0.12);
    }
    // brushed metal mirrors the lamp at the grazing angle of the near rail: kept broad and quiet, or it is a white slab
    woodMat.roughness = steely ? 0.58 : opts.compact ? rough * 0.82 : rough * 0.9;
    woodMat.metalness = metal;
    woodMat.envMapIntensity = steely ? 0.42 : wood ? 0.6 : 0.5;
    if (!opts.compact) { woodMat.clearcoat = steely ? 0.06 : 0.24; woodMat.clearcoatRoughness = wood ? 0.22 : 0.28; }
  }
  setTableStyle();

  /** What is painted on the cloth: the head string (the cue ball is broken from behind it), the head and the foot spot. */
  function markings() {
    const x = TABLE.L / 4, w = TABLE.pockets.length ? 0.006 : 0, shapes = [-x, x].map((cx) => new THREE.Shape().absarc(cx, 0, 0.0085, 0, Math.PI * 2));
    if (w) {
      const line = new THREE.Shape();
      line.moveTo(-x - w / 2, -TABLE.W / 2); line.lineTo(-x + w / 2, -TABLE.W / 2); line.lineTo(-x + w / 2, TABLE.W / 2); line.lineTo(-x - w / 2, TABLE.W / 2);
      shapes[0] = line;                                  // the spot in the middle of it is drawn over the line
      shapes.push(new THREE.Shape().absarc(-x, 0, 0.0085, 0, Math.PI * 2));
    }
    const g = new THREE.ShapeGeometry(shapes, 20);
    g.rotateX(-Math.PI / 2); g.translate(0, 0.0003, 0);
    return g;
  }
  const lineMat = new THREE.MeshLambertMaterial({ color: 0xf4f1e6, transparent: true, opacity: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });

  function buildTable() {
  // cloth
  {
    const g = new THREE.ShapeGeometry(shapeOf(clothOutline()));
    g.rotateX(-Math.PI / 2);
    const cloth = new THREE.Mesh(g, clothMat);
    cloth.receiveShadow = true;
    cloth.renderOrder = 1;           // after everything standing on it: pixels already covered are not shaded twice
    table.add(cloth);
    table.add(new THREE.Mesh(markings(), lineMat));
  }

  // pockets: leather-lined hole with a collar on the outer side
  if (TABLE.pockets.length) for (const p of POCKETS) {
    const wallG = new THREE.CylinderGeometry(p.r, p.r * 0.86, 0.16, 40, 8, true), P = wallG.attributes.position, shade = [];
    for (let i = 0; i < P.count; i++) { const k = Math.max(0, 1 - (0.08 - P.getY(i)) / 0.075) ** 1.6; shade.push(k, k, k); }
    wallG.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3));
    const wall = new THREE.Mesh(wallG, holeMat);
    wall.position.set(p.x, -0.0805, p.z);
    const bottom = new THREE.Mesh(new THREE.CircleGeometry(p.r, 32), voidMat);
    bottom.rotation.x = -Math.PI / 2; bottom.position.set(p.x, -0.16, p.z);
    table.add(wall, bottom);
    const [a0, a1] = outsideArc(p, p.co);
    const collar = new THREE.Mesh(flatShape([...arcPts(p, p.co + 0.004, a0, a1, 32), ...arcPts(p, p.ci, a1, a0, 32)], -0.03, WOOD_TOP + 0.031, 0.005), leatherMat);
    collar.castShadow = collar.receiveShadow = true;
    // the inner face of the collar, above the cloth: leather that loses the light as it goes down
    const faceG = new THREE.CylinderGeometry(p.ci - 0.0003, p.ci - 0.0003, WOOD_TOP + 0.004, 32, 6, true, Math.PI / 2 - Math.max(a0, a1), Math.abs(a1 - a0)), F = faceG.attributes.position, lit = [];
    for (let i = 0; i < F.count; i++) { const k = 0.25 + 2.2 * Math.max(0, F.getY(i) / (WOOD_TOP + 0.004) + 0.5) ** 2; lit.push(k, k, k); }
    faceG.setAttribute('color', new THREE.Float32BufferAttribute(lit, 3));
    const face = new THREE.Mesh(faceG, holeMat);
    face.position.set(p.x, (WOOD_TOP - 0.004) / 2, p.z);
    table.add(face);
    // a rolled piping along the mouth and a row of stitches behind it
    const piping = new THREE.Mesh(new THREE.TorusGeometry(p.ci + 0.0032, 0.0026, 8, 40, Math.abs(a1 - a0)).rotateX(Math.PI / 2).rotateY(-Math.min(a0, a1)), leatherMat);
    piping.position.set(p.x, WOOD_TOP + 0.0004, p.z);
    piping.receiveShadow = true;
    const row = ribbonGeometry(arcPts(p, p.ci + 0.0105, a0, a1, 48), 0.0015, WOOD_TOP + 0.0016, 0.0052, 0.0034);
    row.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: row.attributes.position.count * 3 }, (_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    table.add(collar, piping, new THREE.Mesh(row, stitchMat));
    // the dark rim on the cloth: only the corner mouths are bitten out of it (the cloth runs unbroken past the side pockets)
    if (!p.corner) continue;
    const [b0, b1] = outsideArc(p, p.r), span = 2 * Math.PI - Math.abs(b1 - b0), from = Math.max(b0, b1), N = 28;
    const pos = [], rgba = [], idx = [];
    for (let i = 0; i <= N; i++) {
      const a = from + span * (i / N), fade = Math.min(1, Math.min(i, N - i) / 4);
      for (const [r, al] of [[p.r - 0.0005, 0.75], [p.r + 0.005, 0.32], [p.r + 0.016, 0]]) {
        pos.push(p.x + Math.cos(a) * r, 0.0005, p.z + Math.sin(a) * r); rgba.push(0, 0, 0, al * fade);
      }
      if (i) for (let k = 0; k < 2; k++) { const o = (i - 1) * 3 + k; idx.push(o, o + 3, o + 1, o + 1, o + 3, o + 4); }
    }
    const lipG = new THREE.BufferGeometry();
    lipG.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    lipG.setAttribute('color', new THREE.Float32BufferAttribute(rgba, 4));
    lipG.setIndex(idx);
    const lipRim = new THREE.Mesh(lipG, lipMat);
    lipRim.renderOrder = 2;
    table.add(lipRim);
  }

  // cushions following TABLE.rails (nose at cushionHeight), each with the soft shade it casts on the bed
  {
    const shadeTex = canvasTex(256, 64, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, 'rgba(0,0,0,0.45)'); gr.addColorStop(0.35, 'rgba(0,0,0,0.18)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = 'destination-in';
      const ends = g.createLinearGradient(0, 0, w, 0);
      ends.addColorStop(0, 'rgba(0,0,0,0)'); ends.addColorStop(0.09, '#000'); ends.addColorStop(0.91, '#000'); ends.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = ends; g.fillRect(0, 0, w, h);
    }, false);
    const shadeMat = new THREE.MeshBasicMaterial({ map: shadeTex, color: 0x000000, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });   // without forceSinglePass three draws both sides apart and looks its shader up again each time
    for (const r of TABLE.rails) {
      const m = new THREE.Mesh(cushionGeometry(r), cushionMat);
      m.castShadow = true; m.receiveShadow = true;
      table.add(m);
      const foot = (q) => ({ x: q.x - r.n.x * 0.018, z: q.z - r.n.z * 0.018 });
      table.add(new THREE.Mesh(shadeStrip(foot(r.a), foot(r.b), r.n, 0.06, 0.0004), shadeMat));
    }
  }

  // wooden rail frame
  {
    for (const [long, s] of [[true, -1], [true, 1], [false, -1], [false, 1]]) {
      const piece = new THREE.Mesh(railPiece(long, s), woodMat);
      piece.castShadow = true; piece.receiveShadow = true;
      table.add(piece);
    }

    // diamond sights: inlaid mother-of-pearl lozenges, long axis across the rail
    const dgeo = new THREE.CircleGeometry(0.0085, 4).rotateX(-Math.PI / 2).scale(0.55, 1, 1);
    const step = TABLE.L / 8;
    const place = (x, z, turn) => { const d = new THREE.Mesh(dgeo, sightMat); d.rotation.y = turn; d.position.set(x, WOOD_TOP + 0.0003, z); table.add(d); };
    for (const zs of [-1, 1]) for (const i of TABLE.pockets.length ? [-3, -2, -1, 1, 2, 3] : [-4, -3, -2, -1, 0, 1, 2, 3, 4]) place(i * step, zs * (IZ + RAILW / 2), 0);
    for (const xs of [-1, 1]) for (const i of TABLE.pockets.length ? [-1, 0, 1] : [-2, -1, 0, 1, 2]) place(xs * (IX + RAILW / 2), i * step, Math.PI / 2);
  }

  // ornaments: one motif between every two sights, larger ones on the sides of the table, and a thin line along the outer edge
  {
    const V = (x, y, z) => new THREE.Vector3(x, y, z), step = TABLE.L / 8, list = [], y = WOOD_TOP + 0.0004;
    const l = INLAY_L / 2, w = INLAY_W / 2, k = 1.45, ay = -0.128;
    for (const s of [-1, 1]) {
      for (let i = -4; i < 4; i++) {
        const x = (i + 0.5) * step;
        list.push({ p: V(x, y, s * (IZ + RAILW / 2)), u: V(s * l, 0, 0), v: V(0, 0, -s * w) });
        list.push({ p: V(x, ay, s * (OZ - 0.0192)), u: V(s * l * k, 0, 0), v: V(0, w * k, 0) });
      }
      for (let i = -2; i < 2; i++) {
        const z = (i + 0.5) * step;
        list.push({ p: V(s * (IX + RAILW / 2), y, z), u: V(0, 0, -s * l), v: V(-s * w, 0, 0) });
        list.push({ p: V(s * (OX - 0.0192), ay, z), u: V(0, 0, -s * l * k), v: V(0, w * k, 0) });
      }
    }
    const m = new THREE.Mesh(quads(list), inlayMat);
    m.receiveShadow = true;
    table.add(m);
    const ring = (inset) => {
      const x = OX - inset, z = OZ - inset, r = 0.07 - inset, pts = [];
      for (const [cx, cz, a] of [[x - r, z - r, 0], [r - x, z - r, 90], [r - x, r - z, 180], [x - r, r - z, 270]]) for (let i = 0; i <= 8; i++) { const t = (a + i * 11.25) * Math.PI / 180; pts.push(new THREE.Vector2(cx + Math.cos(t) * r, cz + Math.sin(t) * r)); }
      return pts;
    };
    const shape = new THREE.Shape(ring(0.0115));
    shape.holes.push(new THREE.Path(ring(0.0143)));
    const line = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2).translate(0, WOOD_TOP + 0.0003, 0), sightMat);
    line.receiveShadow = true;
    table.add(line);
  }

  // apron + legs
  {
    const T = 0.03;    // a thin ring set outside the pocket holes, so they look into darkness rather than onto its top edge
    for (const sz of [-1, 1]) {
      const a = new THREE.Mesh(new THREE.BoxGeometry(2 * OX - 0.06, 0.19, T), woodMat);
      a.position.set(0, -0.133, sz * (OZ - T / 2 - 0.02)); a.castShadow = a.receiveShadow = true; table.add(a);
    }
    for (const sx of [-1, 1]) {
      const a = new THREE.Mesh(new THREE.BoxGeometry(T, 0.19, 2 * OZ - 2 * T - 0.04), woodMat);
      a.position.set(sx * (OX - T / 2 - 0.02), -0.133, 0); a.castShadow = a.receiveShadow = true; table.add(a);
    }
    const legH = -FLOOR_Y - 0.228;
    const legG = new THREE.CylinderGeometry(0.135, 0.09, legH, 4, 1).rotateY(Math.PI / 4);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(legG, woodMat);
      leg.position.set(sx * (OX - 0.22), -0.228 - legH / 2, sz * (OZ - 0.2));
      leg.castShadow = true; leg.receiveShadow = true;
      table.add(leg);
    }
  }
  fuse(table);
  }
  buildTable();

  // ---- balls
  const ballGeo = opts.compact ? new THREE.SphereGeometry(R, 32, 24) : new THREE.SphereGeometry(R, 64, 48);
  ballGeo.userData.shared = true;
  const ballMeshes = [];
  const root = new THREE.Group();
  scene.add(root);
  const ballMats = [];
  for (let id = 0; id < NBALLS; id++) {
    // clearcoat roughly doubles the per-pixel lighting cost of every ball; on phones a glossy standard material looks
    // nearly the same and keeps the frame rate up
    const mat = opts.compact
      ? new THREE.MeshStandardMaterial({ roughness: 0.1, metalness: 0, envMap: envTex, envMapIntensity: 1 })
      : new THREE.MeshPhysicalMaterial({
        roughness: 0.3, metalness: 0, specularIntensity: 0.35, clearcoat: 1, clearcoatRoughness: 0.035, envMap: envTex, envMapIntensity: 1,
      });
    // mirrored table, neighbours and the cloth's bounced light (materials.js); the weakest phones do without
    if (!opts.weak) ballShader(mat, opts.compact ? 4 : 6, ballUniforms(opts.compact ? 4 : 6), seen);
    envMats.push(mat);
    ballMats.push(mat);
    const m = new THREE.Mesh(ballGeo, mat);
    m.receiveShadow = true;
    m.visible = false;
    m.userData = { pocketed: false, dropT: 0, id };
    m.position.set(0, R, 0);
    ballMeshes.push(m);
    root.add(m);
  }

  // the balls' shadows: all of them in one draw, coarse, and only while the shadow map is drawn
  const ballCaster = new THREE.InstancedMesh(new THREE.SphereGeometry(R, 20, 14), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), NBALLS);
  ballCaster.castShadow = true; ballCaster.frustumCulled = false;
  let casting = 0;
  ballCaster.onBeforeShadow = () => { ballCaster.count = casting; };
  ballCaster.onBeforeRender = () => { ballCaster.count = 0; };
  root.add(ballCaster);
  function placeCasters() {
    casting = 0;
    for (const m of ballMeshes) if (m.visible) { m.updateMatrix(); ballCaster.setMatrixAt(casting++, m.matrix); }
    ballCaster.instanceMatrix.needsUpdate = true;
  }

  const dressed = [];                // what each material shows: 'set|kind'
  let seenDirty = true;              // the balls' picture of each other needs making again
  let set = null, cueSwapped = false;
  /** most: how many to paint at the most; true = all of them are done. */
  function dressBalls(most = Infinity) {
    const plain = TABLE.kind === 'carom', key = `${set.id}|${plain}`;
    for (let id = 0; id < (plain ? 3 : NBALLS); id++) {
      const mat = ballMats[id];
      if (dressed[id] === key) continue;
      if (most-- <= 0) return false;
      dressed[id] = key;
      const own = plain ? caromColor(id, set) : set.colors[id > 8 ? id - 8 : id], stripe = !plain && id >= 9;
      mat.userData.paint = { color: new THREE.Color(own), edge: stripe ? 0.72 : 2 };   // stripe: body beyond that height of the ball's axis
      seenDirty = true;
      const first = !mat.map;
      mat.map?.dispose();
      mat.map = ballTexture(id, opts.weak ? 512 : opts.compact ? 1024 : 2048, set, plain);
      mat.map.anisotropy = maxAniso;
      const metal = set.finish === 'metal' && !plain && id > 0;
      mat.metalness = metal ? 0.55 : 0;
      if (!opts.compact) mat.roughness = metal ? 0.4 : 0.3;
      if (first) mat.needsUpdate = true;
    }
    return true;
  }
  /** gently: one ball at a time, for a choice made in the menu. All at once stop the picture for half a second. */
  function setBallSet(id, gently = false) {
    const next = ballSet(id);
    if (next === set) return;
    set = next;
    setCurrentSet(set);
    if (!gently) { dressBalls(); return; }
    const go = () => { if (set !== next) return; fresh = 3; if (!dressBalls(1)) setTimeout(go, 24); };
    setTimeout(go, 60);
  }
  /** Three-cushion: ball 0 is always the shooter's. on = the yellow ball's owner is at the table. */
  function swapCueBall(on) {
    cueSwapped = !!on;
    setSwapped(cueSwapped);
    const [a, b] = ballMeshes, was = a.material;
    a.material = ballMats[cueSwapped ? 1 : 0]; b.material = ballMats[cueSwapped ? 0 : 1];
    seenDirty = true;
    if (was !== a.material) { const q = a.quaternion.clone(); a.quaternion.copy(b.quaternion); b.quaternion.copy(q); }
  }
  setBallSet();

  // contact shadows: a soft dark blob right under every ball (ambient-occlusion look) so the ball visibly sits ON the cloth.
  // Cloth top is exactly y=0 and ball centres are at y=R; the blob lives at y=0.0006 (polygonOffset keeps it from z-fighting).
  // the profile is the share of the room's light a ball keeps from the cloth around its contact point: (1 + (d/R)^2)^-1.5
  const blobTex = canvasTex(128, 128, (g, w, h) => {
    const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const d = Math.hypot((x + 0.5) / w * 2 - 1, (y + 0.5) / h * 2 - 1), q = d * 2, i = (y * w + x) * 4;   // q: distance in ball radii
      const fade = 1 - Math.min(1, Math.max(0, (d - 0.6) / 0.4));
      img.data[i + 3] = 255 * Math.min(1, Math.pow(1 + q * q, -1.5) + 0.22 * Math.max(0, 1 - q / 0.5)) * fade * fade * (3 - 2 * fade);
    }
    g.putImageData(img, 0, 0);
  }, false);
  const blobGeo = new THREE.PlaneGeometry(R * 4, R * 4).rotateX(-Math.PI / 2); blobGeo.userData.shared = true;
  const blobMesh = new THREE.InstancedMesh(blobGeo, new THREE.MeshBasicMaterial({
    map: blobTex, color: 0x000000, transparent: true, opacity: 0.78, depthWrite: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  }), NBALLS);
  blobMesh.renderOrder = 1; blobMesh.frustumCulled = false; root.add(blobMesh);
  const blobs = Array.from({ length: NBALLS }, () => ({ visible: false, position: new THREE.Vector3(), k: 1 }));   // k: shrinks to nothing as the ball drops
  const _bm = new THREE.Matrix4();
  function placeBlobs() {
    let n = 0;
    for (const b of blobs) if (b.visible && b.k > 0) blobMesh.setMatrixAt(n++, _bm.makeScale(b.k, 1, b.k).setPosition(b.position.x, 0.0006, b.position.z));
    blobMesh.count = n; blobMesh.visible = n > 0;
    blobMesh.instanceMatrix.needsUpdate = true;
  }

  // target-ball rim light: fresnel shell slightly larger than the ball, additive, child of the highlighted ball
  const rimMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color(1.0, 0.78, 0.3) }, uK: { value: 1 } },
    vertexShader: `varying vec3 vN; varying vec3 vV;
      void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uK; varying vec3 vN; varying vec3 vV;
      void main(){ float f = pow(1.0 - clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0), 2.6); gl_FragColor = vec4(uColor*f*uK, f*uK); }`,
  });
  const rimShell = new THREE.Mesh(ballGeo, rimMat);
  rimShell.scale.setScalar(1.012); rimShell.renderOrder = 6;
  // glow ring on the cloth around the target ball
  const HLB_OUT = R * 2.5;
  const hlBallMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    uniforms: { uColor: { value: new THREE.Color(1.0, 0.78, 0.3) }, uK: { value: 1 }, uOut: { value: HLB_OUT }, uR: { value: R } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform vec3 uColor; uniform float uK; uniform float uOut; uniform float uR; varying vec2 vUv;
      void main(){ float d = length(vUv-0.5)*2.0*uOut; float c = uR*1.45;
        float soft = smoothstep(uR*0.9, c, d)*(1.0-smoothstep(c, uOut, d));
        float line = 1.0 - smoothstep(0.0, 0.0035, abs(d-c));
        float a = (soft*0.5 + line*0.75)*uK; gl_FragColor = vec4(uColor*a, a); }`,
  });
  const hlBallRing = new THREE.Mesh(new THREE.PlaneGeometry(HLB_OUT * 2, HLB_OUT * 2).rotateX(-Math.PI / 2), hlBallMat);
  hlBallRing.position.y = 0.0014; hlBallRing.visible = false; hlBallRing.renderOrder = 2;
  root.add(hlBallRing);
  let hlBallId = null, hlBallPos = null;
  /** id|null: which ball carries the target effect. pos {x,z}|null: where the ring is drawn (null = hide, e.g. while rolling). */
  function setBallHighlight(id, pos) {
    if (id !== hlBallId) {
      rimShell.removeFromParent();
      hlBallId = id;
      if (id != null && ballMeshes[id]) ballMeshes[id].add(rimShell);
    }
    hlBallPos = id == null ? null : pos;
  }

  // Each ball gets the few others near enough to show in it or to shade it. Done only when something moved or changed.
  const nearby = [], _up = new THREE.Vector3();
  let seenSig = NaN;
  function seeBalls() {
    if (opts.weak) return;
    let sig = 0;
    for (let i = 0; i < NBALLS; i++) {
      const m = ballMeshes[i];
      if (!m.visible) continue;
      const p = m.position, q = m.quaternion;
      sig += (i + 1.37) * (p.x * 3.1 + p.y * 7.3 + p.z * 5.7 + q.x + q.y * 1.9 + q.z * 2.7 + m.scale.x);
    }
    if (sig === seenSig && !seenDirty) return;
    seenSig = sig; seenDirty = false;
    seen.btBed.value.set(HL, HW, TABLE.cushionHeight, R);
    // 1 on the table; fades as a ball drops into a pocket or flies off
    const on = (m) => {
      const p = m.position;
      if (!m.visible || Math.abs(p.x) > HL + 0.04 || Math.abs(p.z) > HW + 0.04) return 0;
      return Math.max(0, Math.min(1, 1 - (R - p.y) / 0.03, 1 - (p.y - R) / 0.25));
    };
    for (const m of ballMeshes) {
      const u = m.material.userData.bt, k = economy ? 0 : on(m);
      u.btSelf.value.set(m.position.x, m.position.y, m.position.z, k);
      if (!k) continue;
      nearby.length = 0;
      for (const o of ballMeshes) {
        if (o === m || !on(o)) continue;
        const d = o.position.distanceToSquared(m.position);
        if (d < 0.25) nearby.push([d, o]);
      }
      nearby.sort((a, b) => a[0] - b[0]);
      const n = Math.min(nearby.length, u.btP.value.length);
      u.btNum.value = n;
      for (let i = 0; i < n; i++) {
        const o = nearby[i][1], { color, edge } = o.material.userData.paint;
        u.btP.value[i].set(o.position.x, o.position.y, o.position.z, R * o.scale.x);
        u.btC.value[i].set(color.r, color.g, color.b, 1);
        _up.set(0, 1, 0).applyQuaternion(o.quaternion);
        u.btA.value[i].set(_up.x, _up.y, _up.z, edge);
      }
    }
  }

  const _axis = new THREE.Vector3(), _dq = new THREE.Quaternion();
  /** A ball that climbed the rail ({a, x, z, vx, vz} of the physics event): up, down to the floor, two bounces, and it rolls out. */
  function flyOff({ a, x, z, vx, vz }) {
    const m = ballMeshes[a];
    if (!m) return;
    m.visible = true; m.scale.setScalar(1);
    Object.assign(m.userData, { pocketed: true, dropT: 1, fly: { t: 0, x, z, y: R, vx: vx * 0.2, vz: vz * 0.2, vy: 1.7 } });
  }
  function fly(m, dt) {
    const f = m.userData.fly, down = FLOOR_Y + R;
    f.t += dt;
    if (f.t > 3.2) { m.visible = false; return; }
    for (let left = Math.min(dt, 0.1); left > 0; left -= 0.005) {
      const h = Math.min(left, 0.005);
      f.vy -= 9.81 * h; f.y += f.vy * h; f.x += f.vx * h; f.z += f.vz * h;
      if (f.y < down) { f.y = down; f.vy = f.vy < -0.6 ? -0.35 * f.vy : 0; f.vx *= 0.8; f.vz *= 0.8; }
      if (Math.hypot(f.x, f.z) > 4.4) { f.vx *= -0.3; f.vz *= -0.3; const k = 4.4 / Math.hypot(f.x, f.z); f.x *= k; f.z *= k; }   // the furniture
    }
    m.position.set(f.x, f.y, f.z);
    const s = Math.hypot(f.vx, f.vz);
    if (s > 0.01) m.quaternion.premultiply(_dq.setFromAxisAngle(_axis.set(f.vz / s, 0, -f.vx / s), s / R * dt)).normalize();
  }
  function placeBall(m, x, z, pocketed, dt, y = 0) {
    const u = m.userData;
    if (pocketed && u.fly) fly(m, dt);
    else if (pocketed) {
      if (!u.pocketed) { u.pocketed = true; u.dropT = 0; m.visible = true; }
      if (u.dropT < 0.4) {
        u.dropT += dt;
        const k = Math.min(u.dropT / 0.4, 1);
        // slide into the visible mouth while falling, else the ball sinks through the cloth where it was captured
        let h = POCKETS[0];
        for (const q of POCKETS) if (Math.hypot(x - q.x, z - q.z) < Math.hypot(x - h.x, z - h.z)) h = q;
        const t = Math.min(1, k * 1.8);
        m.position.set(x + (h.x - x) * t, R - 0.14 * k * k, z + (h.z - z) * t);
        m.scale.setScalar(1 - 0.25 * k);
      } else m.visible = false;
    } else {
      if (u.pocketed) { u.pocketed = false; u.fly = null; m.scale.setScalar(1); }
      m.visible = true;
      m.position.set(x, R + y, z);
    }
  }

  function syncBalls(balls, dt, integrate = true) {
    const seen = new Array(NBALLS).fill(false);
    for (const b of balls) {
      const m = ballMeshes[b.id];
      if (!m) continue;
      seen[b.id] = true;
      placeBall(m, b.pos.x, b.pos.z, b.pocketed, dt, b.y || 0);
      if (integrate) {
        const w = b.w, wl = Math.hypot(w.x, w.y, w.z);
        if (wl > 1e-6) {
          _axis.set(w.x / wl, w.y / wl, w.z / wl);
          _dq.setFromAxisAngle(_axis, wl * dt);
          m.quaternion.premultiply(_dq).normalize();
        }
      }
    }
    for (let i = 0; i < NBALLS; i++) if (!seen[i]) { ballMeshes[i].visible = false; ballMeshes[i].userData.pocketed = false; ballMeshes[i].scale.setScalar(1); }
  }

  function snapshot() {
    const a = new Float32Array(NBALLS * SNAP);
    for (let i = 0; i < NBALLS; i++) {
      const m = ballMeshes[i], o = i * SNAP;
      a[o] = m.visible ? 1 + (m.userData.pocketed ? 0 : Math.max(0, m.position.y - R)) : 0;   // and how high it flies
      a[o + 1] = m.position.x; a[o + 2] = m.position.z;
      a[o + 3] = m.quaternion.x; a[o + 4] = m.quaternion.y; a[o + 5] = m.quaternion.z; a[o + 6] = m.quaternion.w;
      a[o + 7] = m.userData.pocketed ? 1 : 0;
    }
    return a;
  }
  // a snapshot taken at the moment the ball is "present" (visible or mid-drop)
  function applyFrame(a, dt) {
    for (let i = 0; i < NBALLS; i++) {
      const m = ballMeshes[i], o = i * SNAP;
      if (!a[o]) { m.visible = false; m.userData.pocketed = !!a[o + 7]; m.userData.fly = null; continue; }
      placeBall(m, a[o + 1], a[o + 2], !!a[o + 7], dt, Math.max(0, a[o] - 1));
      m.quaternion.set(a[o + 3], a[o + 4], a[o + 5], a[o + 6]);
    }
  }
  // balls already potted in the given list are marked as dropped, so they stay hidden instead of dropping again
  function resetBallState(balls) {
    stopRackIn();
    for (const m of ballMeshes) { m.userData.pocketed = false; m.userData.fly = null; m.userData.dropT = 0; m.scale.setScalar(1); }
    for (const b of balls || []) {
      const m = ballMeshes[b.id];
      if (m && b.pocketed) { m.userData.pocketed = true; m.userData.dropT = 1; m.visible = false; }
    }
  }

  // ---- cue stick
  const cueSegments = opts.compact ? 24 : 40;
  const cue = new THREE.Group();
  cue.visible = false;
  let cueModel = null, cueStyleId = null, cueAlpha = 1;
  const styleOf = (id) => CUES.find((c) => c.id === id) || CUES[0];
  function setCueStyle(id) {
    const style = styleOf(id);
    if (style.id === cueStyleId) return;
    if (cueModel) { cue.remove(cueModel.group); disposeObject(cueModel.group); }
    cueStyleId = style.id;
    cueModel = buildCue(style, cueSegments, envTex, !opts.compact);
    for (const m of cueModel.mats) m.opacity = cueAlpha;
    cue.add(cueModel.group);
    shadowDirty();
  }
  scene.add(cue);
  const CUE_ELEV = THREE.MathUtils.degToRad(4);
  // above this the stick would cross the eye line of the down-on-the-cue camera and hide the cue ball
  const CUE_MAX_ELEV = THREE.MathUtils.degToRad(15);
  const _back = new THREE.Vector3(), _cx = new THREE.Vector3(1, 0, 0);
  // smallest elevation at which the stick, leaving (x, y, z) backwards, passes over the cushion nose and the wooden rail
  function cueElevation(x, y, z, bx, bz, gap) {
    let elev = CUE_ELEV;
    const exit = (hx, hz) => Math.max(0, Math.min(
      Math.abs(bx) > 1e-6 ? (hx - x * Math.sign(bx)) / Math.abs(bx) : Infinity,
      Math.abs(bz) > 1e-6 ? (hz - z * Math.sign(bz)) / Math.abs(bz) : Infinity,
    ));
    for (const [s, h] of [[exit(HL, HW), TABLE.cushionHeight], [exit(IX, IZ), WOOD_TOP]]) {
      if (s + 0.01 < gap) continue;   // the tip has not reached that far back
      const need = h + 0.011 - y;     // stick radius there plus a hair
      if (need > 0) elev = Math.max(elev, Math.atan2(need, Math.max(s, 0.02)));
    }
    elev = Math.min(elev, CUE_MAX_ELEV);
    let lift = 0;
    for (const [s, h] of [[exit(HL, HW), TABLE.cushionHeight], [exit(IX, IZ), WOOD_TOP]]) {
      if (s + 0.01 >= gap) lift = Math.max(lift, h + 0.008 - (y + Math.max(s, 0.02) * Math.tan(elev)));
    }
    return { elev, lift: Math.min(lift, 0.018) };
  }
  /** p: {visible, x, z, angle, spinX, spinY, tilt, gap, alpha}; tilt: the cue raised for a jump (radians) */
  function setCue(p) {
    if (!p.visible || p.alpha <= 0.01) { cue.visible = false; return; }
    cue.visible = true;
    const ca = Math.cos(p.angle), sa = Math.sin(p.angle);
    const ox = p.spinX * 0.5 * R, oy = p.spinY * 0.5 * R;
    const depth = Math.sqrt(Math.max(R * R - ox * ox - oy * oy, 0));
    // right vector as seen from behind the cue: (-sin, 0, cos)
    const cx = p.x + (-sa) * ox - ca * depth;
    const cy = R + oy;
    const cz = p.z + ca * ox - sa * depth;
    if (p.tilt > 0) {
      const e = Math.max(p.tilt, cueElevation(cx, cy, cz, -ca, -sa, p.gap).elev), c = Math.cos(e), s = Math.sin(e), k = depth + p.gap;
      _back.set(-ca * c, s, -sa * c);
      cue.quaternion.setFromUnitVectors(_cx, _back);
      cue.position.set(p.x - sa * ox + _back.x * k + ca * s * oy, R + s * k + c * oy, p.z + ca * ox + _back.z * k + sa * s * oy);
      cueAlpha = p.alpha;
      for (const m of cueModel.mats) m.opacity = p.alpha;
      return;
    }
    const { elev, lift } = cueElevation(cx, cy, cz, -ca, -sa, p.gap);
    _back.set(-ca * Math.cos(elev), Math.sin(elev), -sa * Math.cos(elev));
    cue.quaternion.setFromUnitVectors(_cx, _back);
    cue.position.set(cx + _back.x * p.gap, cy + lift + _back.y * p.gap, cz + _back.z * p.gap);
    cueAlpha = p.alpha;
    for (const m of cueModel.mats) m.opacity = p.alpha;
  }

  // transparent PNG of the whole stick lying flat (butt left, tip right) for the cue picker
  const previews = new Map();
  function renderCuePreview(id, w, h) {
    w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
    const style = styleOf(id), key = `${style.id}|${w}x${h}`;
    const hit = previews.get(key);
    if (hit) return hit;
    const model = buildCue(style, 40, envTex);
    // a real cue is 46 times longer than thick: fatten it so the design can be read at card size
    const spanY = (CUE_LEN * 1.02 * h) / w;
    const fat = Math.min(3.2, Math.max(1, (spanY * 0.8) / 0.0316));
    model.group.scale.set(1, fat, fat);
    model.group.position.x = -CUE_LEN / 2;
    const stage = new THREE.Scene();
    stage.environment = envTex;
    const key1 = new THREE.DirectionalLight(0xfff2dc, 1.6); key1.position.set(0.3, 1, -0.8);
    stage.add(model.group, key1, new THREE.HemisphereLight(0xdfe6f2, 0x443a30, 1.1));
    const cam = new THREE.OrthographicCamera(-CUE_LEN * 0.51, CUE_LEN * 0.51, spanY / 2, -spanY / 2, 0.1, 5);
    cam.position.set(0, 0, -2); cam.lookAt(0, 0, 0);   // looking along +z puts +x (the butt) on the left
    let url;
    try { url = snap(stage, cam, w, h); } finally { disposeObject(model.group); }
    previews.set(key, url);
    return url;
  }
  /** One picture of a scene as a PNG data URL; what is not covered stays transparent. */
  function snap(stage, cam, w, h) {
    const rt = new THREE.WebGLRenderTarget(w, h, { samples: 4, colorSpace: THREE.SRGBColorSpace });
    const prevTarget = renderer.getRenderTarget(), prevColor = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
    const px = new Uint8Array(w * h * 4);
    try {
      renderer.setRenderTarget(rt);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(stage, cam);
      renderer.readRenderTargetPixels(rt, 0, 0, w, h, px);
    } finally {
      renderer.setRenderTarget(prevTarget);
      renderer.setClearColor(prevColor, prevAlpha);
      rt.dispose();
    }
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d'), img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      const src = (h - 1 - y) * w * 4;   // GL rows run bottom-up
      for (let x = 0; x < w * 4; x += 4) {
        const a = px[src + x + 3];
        for (let k = 0; k < 3; k++) img.data[y * w * 4 + x + k] = a ? Math.min(255, (px[src + x + k] * 255) / a) : 0;
        img.data[y * w * 4 + x + 3] = a;
      }
    }
    g.putImageData(img, 0, 0);
    return c.toDataURL('image/png');
  }
  /** kind 'table': a corner of the real table in that style; 'balls': a few balls of the set. */
  function renderLookPreview(kind, id, w, h) {
    w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
    const key = `${kind}|${id}|${w}x${h}|${TABLE.kind}`;
    if (previews.has(key)) return previews.get(key);
    let url;
    if (kind === 'table') {
      const was = tableStyleId, hide = [cue, pocketHL, guideGroup, root, air.cone, air.dust, air.sprites], seen = hide.map((o) => o.visible);
      const cam = new THREE.PerspectiveCamera(33, w / h, 0.05, 30);
      cam.position.set(HL + 0.62, 0.62, HW + 0.85); cam.lookAt(HL - 0.4, -0.05, HW - 0.3);
      try {
        setTableStyle(id);
        hide.forEach((o) => { o.visible = false; });
        shadowDirty();                             // the hidden balls must not leave their shadows in the picture
        url = snap(scene, cam, w, h);
      } finally { setTableStyle(was); hide.forEach((o, i) => { o.visible = seen[i]; }); shadowDirty(); }
    } else {
      const s = ballSet(id), stage = new THREE.Scene(), group = new THREE.Group();
      stage.environment = envTex;
      const light = new THREE.DirectionalLight(0xfff2dc, 1.5); light.position.set(-0.4, 1, 0.8);
      stage.add(group, light, new THREE.HemisphereLight(0xdfe6f2, 0x3a3a3a, 0.9));
      const ids = [0, 1, 10, 3, 12, 8], geo = new THREE.SphereGeometry(1, 48, 32);
      ids.forEach((n, i) => {
        const map = ballTexture(n, 512, s); map.anisotropy = 4;
        const metal = s.finish === 'metal' && n > 0;
        const m = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ map, roughness: metal ? 0.4 : 0.3, metalness: metal ? 0.55 : 0, specularIntensity: 0.35, clearcoat: 1, clearcoatRoughness: 0.035 }));
        m.position.x = (i - (ids.length - 1) / 2) * 2.12;
        // number towards the viewer, turned a little so that the stripe shows
        m.rotation.set(0.22, (i % 2 ? 0.2 : -0.22), i % 2 ? 0.16 : -0.14);
        group.add(m);
      });
      const hw = ids.length * 1.06 + 0.15, hh = (hw * h) / w, z = Math.max(1, 1.12 / hh);
      const cam = new THREE.OrthographicCamera(-hw * z, hw * z, hh * z, -hh * z, 0.1, 20);
      cam.position.set(0, 0, 8);
      try { url = snap(stage, cam, w, h); } finally { disposeObject(group); }
    }
    previews.set(key, url);
    return url;
  }

  setCueStyle(CUES[0].id);

  // ---- guides (paths, ghost ball, aim line)
  const guideGroup = new THREE.Group();
  scene.add(guideGroup);
  const pathGroup = new THREE.Group(), aimGroup = new THREE.Group(), ghostGroup = new THREE.Group();
  guideGroup.add(pathGroup, aimGroup, ghostGroup);

  const ghostSphereGeo = new THREE.SphereGeometry(R, 24, 16); ghostSphereGeo.userData.shared = true;
  const ringGeo = new THREE.RingGeometry(R * 0.93, R * 1.04, 40); ringGeo.rotateX(-Math.PI / 2); ringGeo.userData.shared = true;
  const ghostMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.28, depthWrite: false });
  const ghostRingMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false });
  function makeGhost(color, opacity, outline) {
    const g = new THREE.Group();
    const custom = !!color || typeof opacity === 'number';
    const op = typeof opacity === 'number' ? Math.min(1, Math.max(0, opacity)) : 0.28;
    const m = new THREE.Mesh(ghostSphereGeo, custom ? new THREE.MeshBasicMaterial({ color: color || 0xffffff, transparent: true, opacity: op, depthWrite: false }) : ghostMat);
    m.position.y = R;
    const r = new THREE.Mesh(ringGeo, custom ? new THREE.MeshBasicMaterial({ color: color || 0xffffff, transparent: true, opacity: Math.min(1, 0.45 + op), depthWrite: false }) : ghostRingMat);
    r.position.y = 0.0025;
    g.add(m, r);
    if (outline) {   // crisp silhouette so a faint ghost stays readable
      const o = new THREE.Mesh(ghostSphereGeo, new THREE.ShaderMaterial({
        transparent: true, depthWrite: false,
        uniforms: { uColor: { value: new THREE.Color(color || '#ffffff') } },
        vertexShader: `varying vec3 vN; varying vec3 vV;
          void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
        fragmentShader: `uniform vec3 uColor; varying vec3 vN; varying vec3 vV;
          void main(){ float f = 1.0 - clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0); gl_FragColor = vec4(uColor, smoothstep(0.62, 0.92, f)*0.95); }`,
      }));
      o.position.y = R; o.scale.setScalar(1.004); o.renderOrder = 5;
      g.add(o);
    }
    return g;
  }
  const ghostBall = makeGhost();
  ghostBall.visible = false;
  ghostGroup.add(ghostBall);

  function clearGroup(g) { for (const c of [...g.children]) { g.remove(c); disposeObject(c); } }
  // The lines are made anew on every frame of aiming: their materials are kept (disposeObject leaves `shared` ones), so that
  // three does not look the shader up again each time.
  const guideMats = new Map();
  function guideMat(color, order, opts) {
    const key = `${color}|${order}`;
    let m = guideMats.get(key);
    if (!m) { guideMats.set(key, m = new THREE.MeshBasicMaterial({ color, toneMapped: false, depthWrite: false, ...opts })); m.userData.shared = true; }
    return m;
  }
  const LINE_OFFSET = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
  function lineMesh(pts, color, width, y, order, dash = 0, gap = 0) {
    const m = new THREE.Mesh(ribbonGeometry(pts, width, y, dash, gap), guideMat(color, order, LINE_OFFSET));
    m.renderOrder = order;
    return m;
  }
  const guides = {
    setPaths(paths, cueId = 0) {
      clearGroup(pathGroup);
      if (!paths) return;
      for (const id of Object.keys(paths)) {
        const pts = simplify(paths[id]);
        if (pts.length < 2) continue;
        const nid = Number(id);
        const color = pathColor(nid);
        pathGroup.add(lineMesh(pts, color, nid === cueId ? 0.0045 : 0.0055, 0.0022, 3));
      }
    },
    setGhost(p) {
      if (!p) { ghostBall.visible = false; return; }
      ghostBall.visible = true; ghostBall.position.set(p.x, 0, p.z);
    },
    setAimLine(pts, endPt) {
      clearGroup(aimGroup);
      if (!pts) return;
      aimGroup.add(lineMesh(pts, '#ffe9a8', 0.0024, 0.0032, 4, 0.025, 0.016));
      if (endPt) { const r = new THREE.Mesh(ringGeo, guideMat(0xffe9a8, 'end')); r.position.set(endPt.x, 0.0035, endPt.z); r.scale.setScalar(0.6); aimGroup.add(r); }
    },
  };

  // ---- markers (tutorial drawings) & pocket highlight
  const markerGroup = new THREE.Group();
  scene.add(markerGroup);
  const pulsers = [];
  const dotGeo = new THREE.CircleGeometry(0.0085, 20); dotGeo.rotateX(-Math.PI / 2); dotGeo.userData.shared = true;
  const dotSphereGeo = new THREE.SphereGeometry(0.0065, 16, 12); dotSphereGeo.userData.shared = true;
  const haloTex = canvasTex(64, 64, (g, w, h) => {
    g.lineWidth = 6; g.strokeStyle = 'rgba(255,255,255,1)';
    g.beginPath(); g.arc(w / 2, h / 2, w / 2 - 6, 0, Math.PI * 2); g.stroke();
    g.fillStyle = 'rgba(255,255,255,1)'; g.beginPath(); g.arc(w / 2, h / 2, 7, 0, Math.PI * 2); g.fill();
  }, false);

  function labelSprite(text) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 128;
    const g = c.getContext('2d');
    g.font = 'bold 44px "Segoe UI", Arial, sans-serif';
    const w = Math.min(500, g.measureText(text).width + 40);
    g.fillStyle = 'rgba(8,12,16,0.82)';
    const x = 256 - w / 2;
    g.beginPath(); g.roundRect ? g.roundRect(x, 20, w, 88, 22) : g.rect(x, 20, w, 88); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.4)'; g.lineWidth = 3; g.stroke();
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 256, 66, 470);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, depthWrite: false, toneMapped: false, transparent: true }));
    s.scale.set(0.36, 0.09, 1);
    s.renderOrder = 1000;
    return s;
  }

  function showMarkers(list, balls = []) {
    clearGroup(markerGroup);
    pulsers.length = 0;
    for (const mk of list || []) {
      const color = mk.color || '#ffd54a';
      if (mk.kind === 'ghost') {
        const g = makeGhost(mk.color || null, typeof mk.opacity === "number" ? mk.opacity : 0.45, !!mk.outline); g.position.set(mk.x, 0, mk.z); markerGroup.add(g);
      } else if (mk.kind === 'point') {
        const onBall = balls.some((b) => !b.pocketed && Math.abs(Math.hypot(b.pos.x - mk.x, b.pos.z - mk.z) - R) < 0.006);
        const mat = new THREE.MeshBasicMaterial({ color, toneMapped: false, depthTest: !onBall });
        const m = onBall ? new THREE.Mesh(dotSphereGeo, mat) : new THREE.Mesh(dotGeo, mat);
        m.position.set(mk.x, onBall ? R : 0.003, mk.z); m.renderOrder = 5;
        markerGroup.add(m);
        // screen-space halo so the dot stays readable from the stance view ~1 m away (a 6 mm sphere is a speck there)
        const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color, toneMapped: false, depthTest: false, transparent: true, sizeAttenuation: false }));
        halo.scale.setScalar(0.03); halo.position.copy(m.position); halo.renderOrder = 6; halo.geometry.userData.shared = true;
        markerGroup.add(halo);
      } else if (mk.kind === 'line') {
        markerGroup.add(lineMesh([mk.from, mk.to], color, 0.0045, 0.0028, 2, mk.dashed ? 0.03 : 0, 0.02));
      } else if (mk.kind === 'zone') {
        const g = new THREE.Group();
        const ring = new THREE.Mesh(new THREE.RingGeometry(Math.max(mk.r - 0.008, 0.001), mk.r, 48).rotateX(-Math.PI / 2),
          new THREE.MeshBasicMaterial({ color, toneMapped: false, transparent: true, opacity: 0.95, depthWrite: false }));
        const fill = new THREE.Mesh(new THREE.CircleGeometry(mk.r, 48).rotateX(-Math.PI / 2),
          new THREE.MeshBasicMaterial({ color, toneMapped: false, transparent: true, opacity: 0.18, depthWrite: false }));
        ring.position.y = 0.0026; fill.position.y = 0.0022;
        g.add(fill, ring); g.position.set(mk.x, 0, mk.z);
        markerGroup.add(g);
      } else if (mk.kind === 'label') {
        const s = labelSprite(String(mk.text ?? ''));
        s.position.set(mk.x, 0.1, mk.z);
        markerGroup.add(s);
      }
    }
  }

  function slideMarkers(x, z) { for (const m of markerGroup.children) { m.position.x = x; m.position.z = z; } }

  // ---- pocket highlight: everything sits on real geometry around/inside the pocket, nothing floats over the hole.
  //  1) lip ring on the wooden rail top (y = wood top) hugging the notch, clipped to the wood by a shader so it never hangs over the playing area
  //  2) halo on the cloth just outside the metal rim
  //  3) soft vertical glow on the inside wall of the pocket liner (below the cloth)
  const pocketHL = new THREE.Group();
  pocketHL.visible = false;
  scene.add(pocketHL);
  const hlUniforms = { uK: { value: 1 } };
  const ringVert = `varying vec2 vUv; varying vec2 vW; void main(){ vUv = uv; vec4 w = modelMatrix*vec4(position,1.0); vW = w.xz; gl_Position = projectionMatrix*viewMatrix*w; }`;
  function glowRingMat(inner, outer, clip, strength) {   // clip: 1 = wood only, -1 = bed only
    return new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, 
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      uniforms: { uK: hlUniforms.uK, uIn: { value: inner }, uOut: { value: outer }, uClip: { value: new THREE.Vector2(IX, IZ) }, uSide: { value: clip }, uS: { value: strength } },
      vertexShader: ringVert,
      fragmentShader: `uniform float uK; uniform float uIn; uniform float uOut; uniform vec2 uClip; uniform float uSide; uniform float uS; varying vec2 vUv; varying vec2 vW;
        void main(){
          bool bed = abs(vW.x) < uClip.x && abs(vW.y) < uClip.y;
          if (bed ? uSide > 0.0 : uSide < 0.0) discard;
          float d = length(vUv-0.5)*2.0*uOut;
          if (d < uIn || d > uOut) discard;
          float t = clamp((d-uIn)/(uOut-uIn), 0.0, 1.0);
          float edge = 1.0 - smoothstep(0.0, 0.12, t);              // bright inner line hugging the rim
          float glow = pow(1.0 - t, 1.7);
          float a = (edge*0.9 + glow*0.7)*uK*uS;
          gl_FragColor = vec4(vec3(1.0,0.8,0.3), min(a, 1.0));
        }`,
    });
  }
  const linerGlowMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uK: hlUniforms.uK },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform float uK; varying vec2 vUv;
      void main(){ float a = pow(vUv.y, 2.4)*0.6*uK; gl_FragColor = vec4(vec3(1.0,0.72,0.2)*a, a); }`,
  });
  const pocketHLParts = POCKETS.map((p) => {
    const g = new THREE.Group();
    g.visible = false;
    const lipOut = p.co + 0.045;
    const lip = new THREE.Mesh(new THREE.PlaneGeometry(lipOut * 2, lipOut * 2).rotateX(-Math.PI / 2), glowRingMat(p.co, lipOut, 1, 1));
    lip.position.set(p.x, WOOD_TOP + 0.0032, p.z); lip.renderOrder = 7;
    const haloOut = p.r + 0.05;
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(haloOut * 2, haloOut * 2).rotateX(-Math.PI / 2), glowRingMat(p.r, haloOut, -1, 1));
    halo.position.set(p.x, 0.0035, p.z); halo.renderOrder = 7;
    const H = 0.1, k = 0.14 / 0.16;       // liner: radius r at the top, 0.86*r at 0.16 m depth
    const glowGeo = new THREE.CylinderGeometry(p.r - 0.002, p.r * (1 - k * H) - 0.002, H, 28, 1, true);
    const wall = new THREE.Mesh(glowGeo, linerGlowMat);
    wall.position.set(p.x, -H / 2 - 0.002, p.z); wall.renderOrder = 7;
    g.add(lip, halo, wall);
    pocketHL.add(g);
    return g;
  });
  let hlIndex = null;
  function highlightPocket(i) {
    hlIndex = i == null || !TABLE.pockets[i] ? null : i;
    pocketHL.visible = hlIndex != null;
    pocketHLParts.forEach((g, j) => { g.visible = j === hlIndex; });
  }

  // placement hover ring
  // everything made to the size of a ball is resized in place; the numbers that depend on R are read when they are used
  let builtR = R;
  function setTableKind() {
    measure();
    const kept = new Set([clothMat, lineMat, cushionMat, woodMat, leatherMat, stitchMat, holeMat, voidMat, lipMat, sightMat, inlayMat, ...plain.values()]);
    table.traverse((o) => {
      o.geometry?.dispose();
      if (o.material && !kept.has(o.material)) { o.material.map?.dispose(); o.material.dispose(); }
    });
    table.clear();
    buildTable();
    dressTable();
    const k = R / builtR;
    builtR = R;
    if (k !== 1) {
      for (const g of [ballGeo, ballCaster.geometry, blobGeo, ghostSphereGeo, ringGeo, placeRing.geometry, hlBallRing.geometry]) g.scale(k, k, k);
      hlBallMat.uniforms.uR.value = R; hlBallMat.uniforms.uOut.value = R * 2.5;
      for (const m of ghostBall.children) if (m.geometry === ghostSphereGeo) m.position.y = R;
    }
    swapCueBall(false);
    dressBalls();
    highlightPocket(null);
    seenDirty = true;
    shadowDirty();
  }
  const placeRing = new THREE.Mesh(new THREE.RingGeometry(R * 1.1, R * 1.3, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x7fffd4, toneMapped: false, transparent: true, opacity: 0.9, depthWrite: false }));
  placeRing.position.y = 0.004; placeRing.visible = false;
  scene.add(placeRing);
  function setPlaceRing(p) { if (!p) placeRing.visible = false; else { placeRing.visible = true; placeRing.position.set(p.x, 0.004, p.z); } }

  // ---- rack-in: a purely visual offset on top of the live positions. It is added just before a frame is drawn and taken
  // off right after, so snapshot(), replays and the physics never see it.
  const calm = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  let rack = null;
  const easeOut = (t) => 1 - (1 - t) ** 3;
  function stopRackIn() {
    if (!rack) return;
    rack = null;
    shadowDirty();
  }
  // the meshes are read at the next update(), so a layout set in the same tick has reached them
  function playRackIn(ms = 900) {
    stopRackIn();
    if (!calm.matches && ms > 0) rack = { ms, t: 0, end: ms / 1000, items: null };
  }
  function buildRackIn(ms) {
    const live = ballMeshes.filter((m) => m.visible && !m.userData.pocketed);
    if (!live.length) { rack = null; return; }
    const obj = live.filter((m) => m.userData.id !== 0);
    let cx = 0, cz = 0;
    for (const m of obj) { cx += m.position.x / obj.length; cz += m.position.z / obj.length; }
    const far = Math.max(...obj.map((m) => Math.hypot(m.position.x - cx, m.position.z - cz)), 0.001);
    const rnd = prng(17), D = ms / 1000, bx = HL - R, bz = HW - R;
    const items = live.map((m) => {
      const { x, z } = m.position;
      let dx, dz, delay;
      if (m.userData.id === 0) {                       // the cue ball rolls up from the head rail, last
        dx = Math.max(-bx, x - 0.4) - x; dz = 0; delay = 0.36;
      } else {                                         // the pack closes in from all sides, its heart first
        const near = Math.hypot(x - cx, z - cz) / far;
        dx = (x - cx) * 1.6 + 0.06; dz = (z - cz) * 1.6;
        delay = 0.3 * near + 0.06 * rnd();
      }
      dx = Math.min(bx, Math.max(-bx, x + dx)) - x; dz = Math.min(bz, Math.max(-bz, z + dz)) - z;
      const len = Math.hypot(dx, dz);
      return { m, x, z, dx, dz, len, delay: delay * D, dur: 0.6 * D, drop: m.userData.id === 0 ? 0 : 0.07 + rnd() * 0.03, axis: len > 1e-5 ? new THREE.Vector3(-dz / len, 0, dx / len) : null };
    });
    rack.items = items;
    rack.end = Math.max(...items.map((i) => i.delay + i.dur));
  }
  const saved = [];
  const _rq = new THREE.Quaternion();
  function applyRackOffsets() {
    saved.length = 0;
    if (!rack || !rack.items) return;
    // the game took a ball away (shot, drag, new layout): the show is over
    for (const i of rack.items) {
      if (!i.m.visible || i.m.userData.pocketed || Math.abs(i.m.position.x - i.x) > 1e-4 || Math.abs(i.m.position.z - i.z) > 1e-4) { stopRackIn(); return; }
    }
    for (const i of rack.items) {
      const m = i.m, b = blobs[m.userData.id];
      const k = Math.min(1, Math.max(0, (rack.t - i.delay) / i.dur));
      saved.push({ m, b, x: m.position.x, y: m.position.y, z: m.position.z, q: m.quaternion.clone(), vis: b.visible, k: b.k });
      if (k <= 0) { m.visible = false; b.visible = false; continue; }
      const left = 1 - easeOut(k);
      // falls for two thirds of the way, then one small bounce
      const y = k < 0.62 ? i.drop * (1 - (k / 0.62) ** 2) : k < 0.86 ? i.drop * 0.6 * ((k - 0.62) / 0.24) * (1 - (k - 0.62) / 0.24) : 0;
      m.position.set(i.x + i.dx * left, m.position.y + y, i.z + i.dz * left);
      if (i.axis) m.quaternion.premultiply(_rq.setFromAxisAngle(i.axis, (i.len * left) / R));
      b.position.x = m.position.x; b.position.z = m.position.z;
      b.k *= 1 - Math.min(1, y / 0.08) * 0.75;
    }
  }
  function removeRackOffsets() {
    for (const o of saved) {
      o.m.position.set(o.x, o.y, o.z); o.m.quaternion.copy(o.q); o.m.visible = true;
      o.b.position.x = o.x; o.b.position.z = o.z; o.b.visible = o.vis; o.b.k = o.k;
    }
    saved.length = 0;
  }

  // ---- pocket accent: a ring of warm light that runs out from the mouth when a ball drops
  const PULSE = 0.7;
  const pulses = POCKETS.map((p) => {
    const reach = p.co + 0.11;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(reach * 2, reach * 2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uT: { value: 0 }, uIn: { value: p.r / reach }, uGrow: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: `uniform float uT; uniform float uIn; uniform float uGrow; varying vec2 vUv;
        void main(){ float d = length(vUv-0.5)*2.0; if (d < uIn || d > 1.0) discard;
          float e = 1.0 - pow(1.0 - uT, 3.0);
          float r = mix(uIn, mix(uIn, 0.94, e), uGrow);
          float ring = exp(-pow((d - r)/0.055, 2.0));
          float wash = (1.0 - smoothstep(uIn, max(r, uIn + 0.01) + 0.08, d))*0.45;
          float a = (ring + wash) * smoothstep(0.0, 0.08, uT) * pow(1.0 - uT, 1.6);
          gl_FragColor = vec4(vec3(1.0, 0.76, 0.34)*a, 1.0); }`,
    }));
    m.position.set(p.x, WOOD_TOP + 0.004, p.z); m.visible = false; m.renderOrder = 7;
    scene.add(m);
    return { m, t: 0 };
  });
  function pulsePocket(i) {
    const q = pulses[i];
    if (!q) return;
    q.t = 1e-4; q.m.visible = true;
    q.m.material.uniforms.uT.value = 0;
    q.m.material.uniforms.uGrow.value = calm.matches ? 0 : 1;
  }

  // ---- fun mode: a hand over a pocket, gusts of wind and shock waves
  const cover = new THREE.Group();
  let coverAt = null, coverK = 0;
  function buildHand() {
    const skin = new THREE.MeshStandardMaterial({ color: 0xd9a07a, roughness: 0.62 }), cloth = new THREE.MeshStandardMaterial({ color: 0x20304e, roughness: 0.9 }), cuff = new THREE.MeshStandardMaterial({ color: 0xf1ede2, roughness: 0.8 });
    const add = (geo, mat, x, y, z, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(0, ry, rz, 'YXZ'); m.castShadow = true; cover.add(m); return m; };
    // a capsule lies along x; the fingers point at the table
    const bone = (r, len) => new THREE.CapsuleGeometry(r, len, 6, 14).rotateZ(Math.PI / 2);
    add(new THREE.SphereGeometry(1, 28, 18).scale(0.052, 0.017, 0.046), skin, -0.03, 0.017, 0);
    [[-0.034, 0.046, 0.12], [-0.012, 0.056, 0.03], [0.011, 0.053, -0.04], [0.033, 0.04, -0.14]].forEach(([z, len, ry], i) => {
      const r = i === 3 ? 0.0088 : 0.0102;
      add(bone(r, len * 0.55), skin, 0.022 + len * 0.28, 0.019, z, ry, -0.05);
      add(bone(r * 0.93, len * 0.6), skin, 0.022 + len * 0.86, 0.0135, z - Math.sin(ry) * len * 0.62, ry, -0.24);
    });
    add(bone(0.0115, 0.036), skin, -0.004, 0.016, -0.056, 0.85, -0.05);
    add(new THREE.CylinderGeometry(0.029, 0.026, 0.07, 20).rotateZ(Math.PI / 2).scale(1, 0.8, 1), skin, -0.1, 0.024, 0);
    add(new THREE.CylinderGeometry(0.036, 0.036, 0.028, 24).rotateZ(Math.PI / 2), cuff, -0.142, 0.03, 0);
    add(new THREE.CylinderGeometry(0.058, 0.041, 0.26, 24).rotateZ(Math.PI / 2), cloth, -0.285, 0.036, 0, 0, -0.12);
  }
  function showHand(i) {
    const p = TABLE.pockets[i];
    if (!p) { coverAt = null; return; }
    if (!cover.children.length) { buildHand(); scene.add(cover); }
    if (coverAt !== i) coverK = 0;
    coverAt = i;
    cover.visible = true;
    // from outside the table, fingers towards the middle
    const side = Math.abs(p.x) < 0.1, ang = side ? Math.atan2(-p.z, 0) : Math.atan2(-p.z, -p.x * 0.72);
    cover.userData = { x: p.x, z: p.z, dx: Math.cos(ang), dz: Math.sin(ang) };
    cover.rotation.y = -ang;
  }
  // the pocket that is shut for the cue ball: a golden lid with a cross of light, the other balls fall through it
  const lid = new THREE.Group();
  function showGuard(i) {
    const p = TABLE.pockets[i];
    lid.visible = !!p;
    if (!p) return;
    if (!lid.children.length) {
      const mat = (opacity) => new THREE.MeshBasicMaterial({ color: 0xffc861, transparent: true, opacity, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
      const flat = (g, o) => { const m = new THREE.Mesh(g.rotateX(-Math.PI / 2), mat(o)); m.renderOrder = 6; lid.add(m); };
      flat(new THREE.CircleGeometry(1, 40), 0.3); flat(new THREE.RingGeometry(0.86, 1, 48), 0.95);
      for (const a of [0.25, 0.75]) flat(new THREE.PlaneGeometry(1.72, 0.12).rotateZ(a * Math.PI), 0.8);
      scene.add(lid);
    }
    lid.position.set(p.x, 0.004, p.z); lid.scale.set(p.r, 1, p.r);
  }
  function moveHand(dt) {
    if (!cover.visible) return;
    const k = coverAt === null ? 0 : 1;
    if (coverK !== k) { coverK = calm.matches ? k : Math.max(0, Math.min(1, coverK + (k ? dt : -dt) / 0.35)); shadowDirty(); }
    if (!coverK && !k) { cover.visible = false; shadowDirty(); return; }
    const u = 1 - (1 - coverK) ** 3, back = (1 - u) * 0.5, d = cover.userData;
    cover.position.set(d.x - d.dx * back, WOOD_TOP + 0.001 + (1 - u) * 0.12, d.z - d.dz * back);
  }
  const airGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), waveGeo = new THREE.RingGeometry(0.93, 1, 64).rotateX(-Math.PI / 2), effectsOn = [];
  const airMat = (color) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending });
  const addEffect = (mesh, life, tick) => { mesh.renderOrder = 8; scene.add(mesh); effectsOn.push({ mesh, life, t: 0, tick }); tick(mesh, 0); };
  function wave(x, z, color, radius, life, delay = 0) {
    const m = new THREE.Mesh(waveGeo, airMat(color));
    m.position.set(x, 0.006, z);
    addEffect(m, life + delay, (o, t) => { const u = Math.max(0, (t - delay) / life); o.scale.setScalar(0.03 + radius * (1 - (1 - u) ** 2)); o.material.opacity = t < delay ? 0 : 0.8 * (1 - u); });
  }
  /** dx, dz: unit direction, or both 0 for a puff away from the point. */
  function gust(x, z, dx, dz) {
    const puff = !dx && !dz;
    if (puff) wave(x, z, 0xcfe8ff, 0.5, 0.55);
    for (let i = 0; i < 22; i++) {
      const a = puff ? i / 22 * Math.PI * 2 : Math.atan2(dz, dx), m = new THREE.Mesh(airGeo, airMat(0xd8ecff));
      const off = puff ? 0.06 : (Math.random() - 0.5) * 0.9, along = puff ? 0 : (Math.random() - 0.7) * 0.6, delay = Math.random() * 0.15, len = 0.1 + Math.random() * 0.16;
      const x0 = x + Math.cos(a) * (along + (puff ? off : 0)) - (puff ? 0 : Math.sin(a) * off), z0 = z + Math.sin(a) * (along + (puff ? off : 0)) + (puff ? 0 : Math.cos(a) * off);
      m.rotation.y = -a; m.scale.set(len, 1, 0.0035 + Math.random() * 0.003);
      addEffect(m, 0.65, (o, t) => { const u = Math.max(0, Math.min(1, (t - delay) / 0.5)); o.position.set(x0 + Math.cos(a) * u * 0.5, 0.05, z0 + Math.sin(a) * u * 0.5); o.material.opacity = 0.75 * Math.sin(Math.PI * u); });
    }
  }
  function shock(x, z) { wave(x, z, 0xffc45a, 0.45, 0.5); wave(x, z, 0xff7a3c, 0.32, 0.45, 0.08); }
  function tickEffects(dt) {
    for (let i = effectsOn.length - 1; i >= 0; i--) {
      const e = effectsOn[i];
      e.t += dt;
      if (e.t < e.life) e.tick(e.mesh, e.t);
      else { scene.remove(e.mesh); e.mesh.material.dispose(); effectsOn.splice(i, 1); }
    }
  }

  // ---- mood and post effects
  const post = createPost(renderer);
  const MOODS = {   // vignette, grade, vignette centre (x), bloom, lens blur, haze, cone, dust
    // no bokeh at the table: sharp-edged discs in front of the furniture read as spots on the lens
    play: { vig: 0.24, grade: 0.55, centre: 0.5, bloom: 0.25, dof: 0, haze: 0.8, cone: 0.04, dust: 0.6, bokeh: 0 },
    menu: { vig: 0.52, grade: 1, centre: 0.62, bloom: 0.8, dof: 1, haze: 1.5, cone: 0.22, dust: 1, bokeh: 1 },
  };
  const mood = { ...MOODS.play };
  let moodName = 'play', effects = 0, fadeK = 0;
  /** Without moving shadows (every ball keeps the soft one under it), haze and glossy reflections on the table. */
  function setEconomy(on) {
    if (economy === !!on) return;
    economy = !!on;
    spot.castShadow = !economy;
    seenDirty = true;
    dressTable(); shadowDirty();
  }
  function setMood(name) { if (MOODS[name]) moodName = name; }
  function setEffects(lv) {
    effects = opts.compact ? 0 : Math.max(0, Math.min(2, lv | 0));   // phones: every extra pass over the picture costs more than it shows
    if (!effects) post.release();
  }
  function setFade(k) { fadeK = Math.min(1, Math.max(0, k || 0)); }

  let time = 0;
  function update(dt) {
    time += dt;
    if (rack) {
      if (!rack.items) buildRackIn(rack.ms);
      else { rack.t += dt; if (rack.t >= rack.end) stopRackIn(); }
    }
    for (const q of pulses) {
      if (!q.m.visible) continue;
      q.t += dt;
      if (q.t >= PULSE) q.m.visible = false;
      else q.m.material.uniforms.uT.value = q.t / PULSE;
    }
    moveHand(dt); tickEffects(dt);
    const s = 1 - Math.exp(-6 * dt), want = MOODS[moodName];
    for (const k in mood) mood[k] += (want[k] - mood[k]) * s;
    if (!calm.matches) air.u.uTime.value = time;
    const pulse = 0.5 + 0.5 * Math.sin(time * 3.6);   // gentle ~1.7 s breathing
    if (hlIndex != null) hlUniforms.uK.value = 0.55 + 0.45 * pulse;
    // contact shadows follow their balls (and fade while a ball drops into a pocket)
    for (let i = 0; i < NBALLS; i++) {
      const m = ballMeshes[i], b = blobs[i];
      b.visible = m.visible;
      if (!m.visible) continue;
      b.position.x = m.position.x; b.position.z = m.position.z;
      b.k = Math.min(1, Math.max(0, 1 - (R - m.position.y) / 0.03));
    }
    // target ball: ring on the cloth (hidden while it rolls) + rim light
    const hm = hlBallId != null ? ballMeshes[hlBallId] : null;
    const show = !!hm && hm.visible && !!hlBallPos;
    hlBallRing.visible = show;
    rimShell.visible = !!hm && hm.visible;
    if (show) {
      hlBallRing.position.x = hlBallPos.x; hlBallRing.position.z = hlBallPos.z;
      hlBallMat.uniforms.uK.value = 0.6 + 0.4 * pulse;
    }
    rimMat.uniforms.uK.value = 0.35 + 0.35 * pulse;
  }

  // cheap signature of everything that casts a moving shadow (balls + cue); changed -> redraw the shadow map this frame
  const shadowSig = new Float32Array(NBALLS * 5 + 8);
  function shadowDirty() { renderer.shadowMap.needsUpdate = true; }
  function shadowCastersMoved() {
    let i = 0, changed = false;
    const put = (v) => { if (shadowSig[i] !== v) { shadowSig[i] = v; changed = true; } i++; };
    for (const m of ballMeshes) {
      put(m.visible ? 1 : 0); put(m.position.x); put(m.position.y); put(m.position.z); put(m.scale.x);
    }
    put(cue.visible ? 1 : 0); put(cue.position.x); put(cue.position.y); put(cue.position.z);
    put(cue.quaternion.x); put(cue.quaternion.y); put(cue.quaternion.z); put(cue.quaternion.w);
    return changed;
  }

  const bufSize = new THREE.Vector2();
  // the air depends on where we look from: nothing of it in the telephoto view, no light cone seen from above
  function dressAir() {
    const tele = camera.fov < 20, y = camera.position.y;
    const above = 1 - Math.min(1, Math.max(0, (y - 1.05) / 0.85));
    // seen from over it the lamp hides the table: on the way down from 'top' it comes back only once the eye has passed it
    lamp.visible = lampOn && y < OVERHEAD;
    // the down-the-line view reads silhouettes: give it a plain backdrop instead of furniture magnified behind the balls
    const plain = camera.fov < 12;
    room.visible = !plain;
    scene.background.set(plain ? 0x12161c : 0x050506);
    air.sprites.visible = !tele && !economy;
    air.u.uBokeh.value = mood.bokeh;
    // the shaft of light and its dust are layers over the whole table: phones keep them for the menu, where they can be seen
    air.cone.visible = !tele && lampOn && above > 0.01 && !economy && !(opts.compact && moodName === 'play');
    air.dust.visible = air.cone.visible;
    air.u.uHaze.value = mood.haze;
    air.u.uCone.value = mood.cone * above;
    air.u.uDust.value = mood.dust * above;
    air.u.uScale.value = renderer.getDrawingBufferSize(bufSize).y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  }
  function draw() {
    if (!effects) {
      renderer.render(scene, camera);
      if (opts.compact && !economy) post.vignette(camera.aspect);
      if (fadeK > 0.002) post.fade(fadeK);
      return;
    }
    const u = post.uniforms;
    u.uVig.value = mood.vig; u.uGrade.value = mood.grade; u.uCentre.value = mood.centre;
    u.uBloom.value = mood.bloom; u.uFade.value = fadeK;
    u.uDof.value = mood.dof > 0.01 && camera.userData.focus && camera.fov >= 20 ? mood.dof : 0;
    u.uFocus.value = camera.userData.focus || 2;
    post.render(scene, camera, effects);
  }

  // ---- the scans of assets/table. They are decoded off the frame and uploaded one by one while the menu stands still;
  // every one takes the place of a procedural texture of the same kind, so no shader is made anew.
  let fresh = 0;                     // frames still to be drawn because a picture changed
  const pause = () => new Promise((r) => setTimeout(r, 40));
  async function bring(name, options, use) {
    const image = await loadPicture(name);
    if (!image) return;
    const t = picTexture(image, { anisotropy: maxAniso, ...options });
    renderer.initTexture(t);
    use(t);
    for (const key of [...previews.keys()]) if (key.startsWith('table|')) previews.delete(key);
    fresh = 3;
    await pause();
  }
  async function loadScans() {
    const small = opts.compact;
    await bring(`cloth-${small ? 512 : 1024}.webp`, { repeat: 5 }, (t) => { clothMat.map.dispose(); clothMat.map = cushionMat.map = t; dressTable(); });
    for (const kind of ['straight', 'flow', 'burl']) {
      await bring(`wood-${kind}-${small ? 1024 : 2048}.webp`, {}, (t) => {
        veneers[kind] = t;
        if (VENEER[tableStyleId] === kind) { woodMat.map = t; dressTable(); }
      });
    }
    const L = small ? 256 : 512;
    await bring(`leather-${L}.webp`, { srgb: true, repeat: 7 }, (t) => { leatherMat.map.dispose(); leatherMat.map = t; });
    await bring(`leather-nor-${L}.webp`, { repeat: 7 }, (t) => { leatherMat.normalMap.dispose(); leatherMat.normalMap = t; });
  }
  loadScans().catch((e) => console.warn('table textures', e));

  /**
   * A baked room instead of the built one. group: its meshes (takes the place of the procedural room, which is freed);
   * env: equirectangular DataTexture of what it reflects; halos: [{ x, y, z, size, color, strength }] round its lamps.
   * Any of them may be left out. May be called at any time.
   */
  function setRoom({ group, env, halos } = {}) {
    if (group && group !== room) {
      group.visible = room.visible;
      scene.remove(room); disposeObject(room);
      room = group; scene.add(room); still(room);
    }
    if (env) {
      env.mapping = THREE.EquirectangularReflectionMapping;
      env.needsUpdate = true;
      const gen = new THREE.PMREMGenerator(renderer), next = gen.fromEquirectangular(env);
      gen.dispose(); env.dispose();
      const old = envRT;
      envRT = next; envTex = next.texture;
      scene.environment = envTex;
      for (const m of [...envMats, ...(cueModel?.mats || [])]) m.envMap = envTex;
      old.dispose();
      previews.clear();
    }
    if (halos) air.setHalos(halos);
    warmUp();
    fresh = 3;
    shadowDirty();
  }

  /** The room built by this file, for when the baked one cannot be read or takes too long. It costs a quarter of a second to make. */
  function plainRoom() {
    if (room.children.length) return;
    scene.remove(room);
    room = buildRoom(scene, opts, maxAniso);
    still(room);
    fresh = 3;
  }

  // Shaders compile beside the page if nobody asks for them too early: the first picture waits until they are there, behind the
  // start cover. Drawing at once used to hold up everything for half a second.
  let ready = false;
  const compiled = Promise.race([renderer.compileAsync(scene, camera), new Promise((r) => setTimeout(r, 4000))])
    .catch((e) => console.warn('shaders', e)).then(() => { ready = true; fresh = 3; });

  /** Shaders and textures of everything that can appear at the table: made now, not when it first shows up in the middle of a stroke. */
  function warmUp() {
    renderer.compile(scene, camera);
    for (const p of renderer.info.programs) p.getUniforms();   // what three does when one is first drawn with, a tenth of a second for all
    scene.traverse((o) => { for (const m of [o.material].flat()) for (const k of ['map', 'normalMap', 'roughnessMap', 'alphaMap']) if (m?.[k]?.image) renderer.initTexture(m[k]); });
  }

  function resize(w, h) {
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = w + 'px';
    renderer.domElement.style.height = h + 'px';
    camera.aspect = w / Math.max(h, 1);
    camera.updateProjectionMatrix();
  }

  return {
    renderer, scene, camera, ballMeshes,
    setLampVisible(v) { lampOn = v; },
    warmUp, compiled, setRoom, plainRoom, setMood, setEffects, setEconomy, setFade, playRackIn, stopRackIn, pulsePocket, showHand, showGuard, gust, shock,
    get rackInActive() { return !!rack; },
    /** Something drawn here is still running, although neither the balls nor the camera move. */
    get busy() { return fresh > 0 || !!rack || effectsOn.length > 0 || pulses.some((q) => q.m.visible) || (cover.visible && coverK < 1) || fadeK > 0.002; },
    resize, syncBalls, snapshot, applyFrame, resetBallState, flyOff, setCue, setCueStyle, renderCuePreview,
    setTableKind, setTableStyle, setBallSet, swapCueBall, renderLookPreview,
    guides, showMarkers, slideMarkers, highlightPocket, pocketMouth: (i) => ({ x: POCKETS[i].x, z: POCKETS[i].z }), setBallHighlight, setPlaceRing, update,
    render() {
      if (!ready) return;
      applyRackOffsets();
      if (shadowCastersMoved()) renderer.shadowMap.needsUpdate = true;
      if (renderer.shadowMap.needsUpdate && !economy) placeCasters();
      placeBlobs();
      seeBalls();
      dressAir();
      draw();
      if (fresh > 0) fresh--;
      removeRackOffsets();
    },
    getPixelRatio() { return renderer.getPixelRatio(); },
    setPixelRatio(pr) { renderer.setPixelRatio(pr); },   // three re-applies the current size itself
  };
}
