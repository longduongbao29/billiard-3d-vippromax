// electron tools/table/make.cjs <dir with the Poly Haven scans: <id>/Diffuse.jpg, <id>/nor_gl.jpg>
// Makes everything in assets/table (see CREDITS.md). Electron only because its canvas reads JPG and writes WebP.
const { app, BrowserWindow } = require('electron'), path = require('path');
const src = path.resolve(process.argv.at(-1)), out = path.resolve(__dirname, '../../assets/table');
app.commandLine.appendSwitch('mute-audio');
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { nodeIntegration: true, contextIsolation: false, backgroundThrottling: false } });
  await win.loadURL('about:blank');
  win.webContents.on('console-message', (e) => console.log(e.message));
  await win.webContents.executeJavaScript(`(${page})(${JSON.stringify(src)}, ${JSON.stringify(out)})`);
  app.exit(0);
}).catch((e) => { console.error(e); app.exit(1); });

async function page(src, out) {
  const fs = require('fs'), path = require('path');
  fs.mkdirSync(out, { recursive: true });
  const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = (c) => { const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; return g; };
  const load = (f) => createImageBitmap(new Blob([fs.readFileSync(path.join(src, f))]));
  const save = async (c, name, q) => {
    const blob = await new Promise((r) => c.toBlob(r, 'image/webp', q));
    fs.writeFileSync(path.join(out, name), Buffer.from(await blob.arrayBuffer()));
    console.log(name, (blob.size / 1024).toFixed(0) + ' kB');
  };
  const half = async (c, w, h, name, q) => { const s = canvas(w, h); ctx(s).drawImage(c, 0, 0, w, h); await save(s, name, q); };
  const fromData = (w, h, fill) => {
    const c = canvas(w, h), g = ctx(c), img = g.createImageData(w, h);
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { fill(img.data, i, x, y); img.data[i + 3] = 255; }
    g.putImageData(img, 0, 0);
    return c;
  };

  // ---- cloth: a napped worsted, made here (no scan of one is free to use). R = albedo around 0.8, G and B = surface slope.
  {
    const N = 1024, M = N - 1;   // one tile is 20 cm of cloth, 5 px to the millimetre
    let a = 20261;
    const rnd = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const noise = (cell) => {                     // tileable value noise, -1..1
      const n = N / cell, v = Float32Array.from({ length: n * n }, () => rnd() * 2 - 1), o = new Float32Array(N * N);
      const s = (t) => t * t * (3 - 2 * t);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const fx = x / cell, fy = y / cell, x0 = fx | 0, y0 = fy | 0, u = s(fx - x0), w = s(fy - y0), x1 = (x0 + 1) % n, y1 = (y0 + 1) % n;
        const top = v[y0 * n + x0] * (1 - u) + v[y0 * n + x1] * u, bot = v[y1 * n + x0] * (1 - u) + v[y1 * n + x1] * u;
        o[y * N + x] = top * (1 - w) + bot * w;
      }
      return o;
    };
    const n2 = noise(2), n4 = noise(4), n16 = noise(16), n64 = noise(64), wob = noise(32);
    const fib = new Float32Array(N * N);          // short fibres lying mostly one way
    for (let i = 0; i < 52000; i++) {
      let x = rnd() * N, y = rnd() * N;
      const ang = 1.25 + (rnd() - 0.5) * (rnd() < 0.8 ? 1.0 : 3.1), len = 5 + rnd() * rnd() * 26, dx = Math.cos(ang), dy = Math.sin(ang), k = (rnd() - 0.46) * 0.9;
      let bend = (rnd() - 0.5) * 0.08;
      for (let t = 0, px = dx, py = dy; t < len; t++) {
        const taper = Math.sin(Math.PI * (t + 0.5) / len), ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
        for (const [ox, oy, w] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) fib[((iy + oy) & M) * N + ((ix + ox) & M)] += k * taper * w;
        const c = Math.cos(bend), s = Math.sin(bend); [px, py] = [px * c - py * s, px * s + py * c];
        x += px; y += py;
      }
    }
    const h = new Float32Array(N * N), al = new Float32Array(N * N);
    const TAU = 2 * Math.PI;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x, f = Math.max(-1.2, Math.min(1.2, fib[i]));
      // twill: diagonal ribs about a millimetre apart, bent a little so that they never read as a ruled grid
      const twill = Math.sin(TAU * (150 * x + 138 * y) / N + wob[i] * 2.2), cross = Math.sin(TAU * (-118 * x + 128 * y) / N + wob[(i + 517 * N) % (N * N)] * 2.2);
      h[i] = 0.34 * twill + 0.14 * cross + 0.8 * f + 0.35 * n4[i];
      al[i] = 0.8 + 0.028 * twill + 0.012 * cross + 0.1 * f + 0.045 * n2[i] + 0.03 * n4[i] + 0.022 * n16[i] + 0.012 * n64[i];
    }
    let mean = 0; for (const v of al) mean += v / al.length;
    const byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
    const c = fromData(N, N, (d, o, x, y) => {
      const i = y * N + x;
      d[o] = byte(al[i] + 0.8 - mean);
      d[o + 1] = byte(0.5 - (h[y * N + ((x + 1) & M)] - h[y * N + ((x - 1) & M)]) * 0.3);
      d[o + 2] = byte(0.5 + (h[((y + 1) & M) * N + x] - h[((y - 1) & M) * N + x]) * 0.3);   // image rows run against v
    });
    await save(c, 'cloth-1024.webp', 1);          // quality 1 is lossless: the three channels are unrelated
    await half(c, 512, 512, 'cloth-512.webp', 1);
  }

  // ---- veneer: grey grain, 0.5 = the style's base colour, below = its dark, above = its light. Grain runs along u.
  for (const [name, id, turn] of [['straight', 'dark_wood', false], ['flow', 'smoked_walnut_veneer', false], ['burl', 'rosewood_veneer1', true]]) {
    const img = await load(id + '/Diffuse.jpg'), S = img.width;
    const full = canvas(S, S), g = ctx(full);
    if (turn) { g.translate(S, 0); g.rotate(Math.PI / 2); }
    g.drawImage(img, 0, 0);
    // a strip of the shape of one texture repeat on the rail (1.82 m by 0.53 m), closed on itself from top to bottom
    const W = 2048, H = 592, B = 96, tall = ctx(full).getImageData(0, Math.round(S * 0.3), S, H + B).data;
    const lum = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const L = (yy) => { const o = (yy * S + Math.floor(x * S / W)) * 4; return 0.2126 * tall[o] + 0.7152 * tall[o + 1] + 0.0722 * tall[o + 2]; };
      const k = y < B ? y / B : 1;
      lum[y * W + x] = k < 1 ? L(y) * k + L(y + H) * (1 - k) : L(y);
    }
    // take the slow unevenness of the photograph out: it would show as patches on a rail
    const tiny = fromData(W, H, (d, o, x, y) => { d[o] = d[o + 1] = d[o + 2] = lum[y * W + x]; });
    const low = canvas(12, 6); ctx(low).drawImage(tiny, 0, 0, 12, 6);
    const back = canvas(W, H); ctx(back).drawImage(low, 0, 0, W, H);
    const bl = ctx(back).getImageData(0, 0, W, H).data;
    let m = 0, q = 0;
    for (let i = 0; i < lum.length; i++) { lum[i] -= 0.75 * bl[i * 4]; m += lum[i]; }
    m /= lum.length;
    for (let i = 0; i < lum.length; i++) q += (lum[i] - m) ** 2;
    const sd = Math.sqrt(q / lum.length);
    const c = fromData(W, H, (d, o, x, y) => { d[o] = d[o + 1] = d[o + 2] = Math.max(0, Math.min(255, 128 + (lum[y * W + x] - m) / sd * 46)); });
    const big = canvas(2048, 512); ctx(big).drawImage(c, 0, 0, 2048, 512);
    await save(big, `wood-${name}-2048.webp`, 0.9);
    await half(big, 1024, 256, `wood-${name}-1024.webp`, 0.9);
  }

  // ---- leather: grey grain near white (the style tints it) and its normals
  {
    const img = await load('brown_leather/Diffuse.jpg'), c = canvas(512, 512), g = ctx(c);
    g.drawImage(img, 0, 0, 512, 512);
    const d = g.getImageData(0, 0, 512, 512), p = d.data;
    let m = 0, q = 0;
    for (let i = 0; i < p.length; i += 4) { p[i] = 0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2]; m += p[i]; }
    m /= p.length / 4;
    for (let i = 0; i < p.length; i += 4) q += (p[i] - m) ** 2;
    const sd = Math.sqrt(q / (p.length / 4));
    for (let i = 0; i < p.length; i += 4) p[i] = p[i + 1] = p[i + 2] = Math.max(0, Math.min(255, 214 + (p[i] - m) / sd * 22));
    g.putImageData(d, 0, 0);
    await save(c, 'leather-512.webp', 0.9);
    await half(c, 256, 256, 'leather-256.webp', 0.9);
    const nor = await load('brown_leather/nor_gl.jpg'), n = canvas(512, 512); ctx(n).drawImage(nor, 0, 0, 512, 512);
    await save(n, 'leather-nor-512.webp', 0.94);
    await half(n, 256, 256, 'leather-nor-256.webp', 0.94);
  }
}
