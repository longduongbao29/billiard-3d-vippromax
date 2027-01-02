// Pictures of the collection (cues, ball sets, tables): node_modules/.bin/electron scripts/make-previews.cjs  -> assets/looks/*.webp
// Run it again after a change of cues.js, looks.js or how scene.js draws them. Sizes: SHELVES in src/menu.js.
const { app, BrowserWindow } = require('electron');
const { mkdirSync, writeFileSync } = require('node:fs'), { join } = require('node:path');
const root = join(__dirname, '..'), out = join(root, 'assets', 'looks');
const SIZES = { cue: [[1800, 320], [600, 108]], balls: [[1800, 450], [720, 144]], table: [[1600, 900], [720, 300]] };
app.commandLine.appendSwitch('mute-audio');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');   // behind another window no picture would ever be decoded
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1400, height: 860, webPreferences: { backgroundThrottling: false } });
  await win.loadFile(join(root, 'index.html'));
  const js = (c) => win.webContents.executeJavaScript(c), pause = (ms) => new Promise((r) => setTimeout(r, ms));
  while (await js("!!document.querySelector('#boot-splash')")) await pause(100);   // the club room is in by then
  await pause(2000);                               // and the scans of the table
  mkdirSync(out, { recursive: true });
  const ids = await win.webContents.executeJavaScript('Promise.all([import("./src/cues.js"), import("./src/looks.js")]).then(([c, l]) => ({ cue: c.CUES.map((x) => x.id), balls: l.BALL_SETS.map((x) => x.id), table: l.TABLE_STYLES.map((x) => x.id) }))');
  for (const kind in ids) for (const id of ids[kind]) for (const [w, h] of SIZES[kind]) {
    const b64 = await win.webContents.executeJavaScript(`(async () => { const i = new Image(); i.src = game.picture('${kind}', '${id}', ${w}, ${h}); await i.decode();
      const c = document.createElement('canvas'); c.width = ${w}; c.height = ${h}; c.getContext('2d').drawImage(i, 0, 0); return c.toDataURL('image/webp', 0.88).split(',')[1]; })()`);
    writeFileSync(join(out, `${kind}-${id}-${w}.webp`), Buffer.from(b64, 'base64'));
  }
  app.exit(0);
}).catch((e) => { console.error(e); app.exit(1); });
