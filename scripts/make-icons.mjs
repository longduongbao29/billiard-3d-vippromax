// Regenerates every raster logo asset from assets/logo.svg (mark) using an
// offscreen Electron window (no ImageMagick/sharp needed).
//   npx electron scripts/make-icons.mjs
import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const res = path.join(root, 'android/app/src/main/res');
const iconsDir = path.join(root, 'assets/icons');
const SPLASH_BG = '#10151b';
const ADAPTIVE_BG = '#0b2a1c'; // adaptive-icon background colour (felt, dark)

const logo = fs.readFileSync(path.join(root, 'assets/logo.svg'), 'utf8');
const part = (n) => logo.match(new RegExp(`<!--${n}-->([\\s\\S]*)<!--/${n}-->`))[1];
const defs = logo.match(/<defs>[\s\S]*<\/defs>/)[0];
// Foreground layer for adaptive icons: mark only, scaled into the 66/108 safe zone.
const fgSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${defs}` +
  `<g transform="translate(256 256) scale(0.8) translate(-256 -256)">${part('mark')}</g></svg>`;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const b64 = (s) => Buffer.from(s).toString('base64');

async function render(win, { svg, w, h, bg = 'transparent', round = false, iconPx = null }) {
  const img = iconPx ?? Math.min(w, h);
  const html = `<!doctype html><html><body style="margin:0;width:${w}px;height:${h}px;background:${bg};` +
    `display:flex;align-items:center;justify-content:center;overflow:hidden">` +
    `<img style="width:${img}px;height:${img}px;display:block;${round ? 'border-radius:50%;' : ''}" ` +
    `src="data:image/svg+xml;base64,${b64(svg)}"></body></html>`;
  win.setContentSize(w, h);
  await win.loadURL('data:text/html;base64,' + b64(html));
  await win.webContents.executeJavaScript('new Promise(r => { const i = document.querySelector("img"); (i.decode ? i.decode() : Promise.resolve()).then(r, r); })');
  await wait(120);
  let image = await win.webContents.capturePage();
  const s = image.getSize();
  if (s.width !== w || s.height !== h) image = image.resize({ width: w, height: h, quality: 'best' });
  return image.toPNG();
}

function makeIco(entries) { // entries: [{size, png}]
  const n = entries.length;
  const head = Buffer.alloc(6 + 16 * n);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(n, 4);
  let off = head.length;
  entries.forEach((e, i) => {
    const p = 6 + 16 * i;
    head[p] = e.size >= 256 ? 0 : e.size; head[p + 1] = e.size >= 256 ? 0 : e.size;
    head[p + 2] = 0; head[p + 3] = 0;
    head.writeUInt16LE(1, p + 4); head.writeUInt16LE(32, p + 6);
    head.writeUInt32LE(e.png.length, p + 8); head.writeUInt32LE(off, p + 12);
    off += e.png.length;
  });
  return Buffer.concat([head, ...entries.map((e) => e.png)]);
}

const out = [];
function save(file, buf) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, buf); out.push(file); }

app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
process.on("uncaughtException", (e) => { console.error(e); process.exit(1); });
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 512, height: 512, show: false, frame: false, transparent: true,
    useContentSize: true, webPreferences: { offscreen: true, zoomFactor: 1 } });
  try {
    // Desktop icons
    const ico = [];
    for (const s of [16, 32, 48, 256]) ico.push({ size: s, png: await render(win, { svg: logo, w: s, h: s }) });
    save(path.join(iconsDir, 'app.ico'), makeIco(ico));
    save(path.join(iconsDir, 'app-256.png'), ico[3].png);
    save(path.join(iconsDir, 'app-512.png'), await render(win, { svg: logo, w: 512, h: 512 }));
    save(path.join(iconsDir, 'app-1024.png'), await render(win, { svg: logo, w: 1024, h: 1024 }));
    // Android launcher
    const dens = { mdpi: [48, 108], hdpi: [72, 162], xhdpi: [96, 216], xxhdpi: [144, 324], xxxhdpi: [192, 432] };
    for (const [d, [l, f]] of Object.entries(dens)) {
      const dir = path.join(res, `mipmap-${d}`);
      save(path.join(dir, 'ic_launcher.png'), await render(win, { svg: logo, w: l, h: l }));
      save(path.join(dir, 'ic_launcher_round.png'), await render(win, { svg: logo, w: l, h: l, round: true }));
      save(path.join(dir, 'ic_launcher_foreground.png'), await render(win, { svg: fgSvg, w: f, h: f }));
    }
    fs.writeFileSync(path.join(res, 'values/ic_launcher_background.xml'),
      `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${ADAPTIVE_BG}</color>\n</resources>\n`);
    out.push(path.join(res, 'values/ic_launcher_background.xml'));
    // Capacitor native splash: mark on #10151b, mark = 1/4 of the short side
    const splash = {
      'drawable': [480, 320],
      'drawable-land-mdpi': [480, 320], 'drawable-land-hdpi': [800, 480], 'drawable-land-xhdpi': [1280, 720],
      'drawable-land-xxhdpi': [1600, 960], 'drawable-land-xxxhdpi': [1920, 1280],
      'drawable-port-mdpi': [320, 480], 'drawable-port-hdpi': [480, 800], 'drawable-port-xhdpi': [720, 1280],
      'drawable-port-xxhdpi': [960, 1600], 'drawable-port-xxxhdpi': [1280, 1920],
    };
    for (const [d, [w, h]] of Object.entries(splash)) {
      save(path.join(res, d, 'splash.png'), await render(win, { svg: logo, w, h, bg: SPLASH_BG, iconPx: Math.round(Math.min(w, h) / 4) }));
    }
  } catch (e) { console.error('FAILED', e); process.exitCode = 1; }
  win.destroy();
  for (const f of out) { const b = fs.readFileSync(f); console.log(path.relative(root, f), f.endsWith('.png') ? `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}` : `${b.length}B`); }
  app.quit();
});
