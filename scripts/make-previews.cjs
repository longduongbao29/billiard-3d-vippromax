// Pictures of the collection (cues, ball sets, tables): node_modules/.bin/electron scripts/make-previews.cjs  -> assets/looks/*.webp
// With names, only those: ... scripts/make-previews.cjs scene. Run it again after a change of cues.js, looks.js or how scene.js draws them. Sizes: SHELVES in src/menu.js.
const { app, BrowserWindow } = require('electron');
const { mkdirSync, writeFileSync } = require('node:fs'), { join } = require('node:path');
const root = join(__dirname, '..'), out = join(root, 'assets', 'looks');
const SIZES = { cue: [[1800, 320], [600, 108]], balls: [[1800, 450], [720, 144]], table: [[1600, 900], [720, 300]], scene: [[1600, 900], [720, 300]] };
app.commandLine.appendSwitch('mute-audio');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');   // behind another window no picture would ever be decoded
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1600, height: 900, useContentSize: true, webPreferences: { backgroundThrottling: false } });
  await win.loadFile(join(root, 'index.html'));
  const js = (c) => win.webContents.executeJavaScript(c), pause = (ms) => new Promise((r) => setTimeout(r, ms));
  while (await js("!!document.querySelector('#boot-splash')")) await pause(100);   // the club room is in by then
  await pause(2000);                               // and the scans of the table
  mkdirSync(out, { recursive: true });
  const ids = await win.webContents.executeJavaScript('Promise.all([import("./src/cues.js"), import("./src/looks.js")]).then(([c, l]) => ({ cue: c.CUES.map((x) => x.id), balls: l.BALL_SETS.map((x) => x.id), table: l.TABLE_STYLES.map((x) => x.id) }))');
  const only = process.argv.slice(2).filter((a) => /^(cue|balls|table|scene)$/.test(a));
  if (only.length) for (const k in ids) if (!only.includes(k)) delete ids[k];
  for (const kind in ids) for (const id of ids[kind]) for (const [w, h] of SIZES[kind]) {
    const b64 = await win.webContents.executeJavaScript(`(async () => { const i = new Image(); i.src = game.picture('${kind}', '${id}', ${w}, ${h}); await i.decode();
      const c = document.createElement('canvas'); c.width = ${w}; c.height = ${h}; c.getContext('2d').drawImage(i, 0, 0); return c.toDataURL('image/webp', 0.88).split(',')[1]; })()`);
    writeFileSync(join(out, `${kind}-${id}-${w}.webp`), Buffer.from(b64, 'base64'));
  }
  // the places: seen in the game itself, from where a player stands, with nothing of the interface on top
  if (!only.length || only.includes('scene')) for (const { id } of await js('import("./src/scenes.js").then((m) => m.SCENES)')) {
    await js(`localStorage.setItem('bt.scene', '${id}'); localStorage.setItem('bt.quality', 'ultra'); localStorage.setItem('bt.play', JSON.stringify({ mode: 'match', game: 'free' })); 0`);
    await win.loadFile(join(root, 'index.html'));
    while (await js("!!document.querySelector('#boot-splash')")) await pause(100);
    await pause(2500);
    await js("document.body.classList.add('no-hud'); [...document.querySelectorAll('.mn-tile, button')].find((b) => /Chơi ngay/.test(b.innerText))?.click(); 0");
    await pause(600);
    await js("document.querySelector('.mn-start').click(); 0");
    await pause(1500);
    await js("[...document.querySelectorAll('canvas')].sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0].classList.add('the-view'); 0");
    await win.webContents.insertCSS('.the-view { visibility: visible !important; } body *:not(.the-view) { visibility: hidden !important; } ::-webkit-scrollbar { display: none; }');
    await js("game.setCameraMode('stance'); game.setShot({ angle: 0.16 }); game.setGuide('off'); game.setAimLine(false); 0");
    await pause(2500);
    const url = 'data:image/png;base64,' + (await win.webContents.capturePage()).toPNG().toString('base64');
    for (const [w, h] of SIZES.scene) {
      const b64 = await js(`(async () => { const i = new Image(); i.src = '${url}'; await i.decode(); const c = document.createElement('canvas'); c.width = ${w}; c.height = ${h};
        const k = i.width / ${w}, H = ${h} * k; c.getContext('2d').drawImage(i, 0, (i.height - H) * 0.12, i.width, H, 0, 0, ${w}, ${h}); return c.toDataURL('image/webp', 0.88).split(',')[1]; })()`);
      writeFileSync(join(out, `scene-${id}-${w}.webp`), Buffer.from(b64, 'base64'));
    }
  }
  app.exit(0);
}).catch((e) => { console.error(e); app.exit(1); });
