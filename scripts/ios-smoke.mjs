// macOS only (CI): builds the app for the simulator with a small driver script in the page, then plays the desktop side of
// the two-player link against it: the app finds a room, joins, talks; then it hosts and the desktop joins. Ends with screenshots.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';

const { createPeerCore } = createRequire(import.meta.url)('../electron-link.js');
const run = (cmd, args, o = {}) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1 << 28, ...o }).toString();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const APP = 'com.billiardtrainer.app', PUB = 'ios/App/App/public';
mkdirSync('smoke-out', { recursive: true });

const driver = `
const errors = []; addEventListener('error', (e) => errors.push(String(e.message))); addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
addEventListener('load', () => go().catch((e) => console.log('SMOKE', 'stopped:', e.code, e.message)));
async function go() {
  await wait(4000);
  const P = window.Capacitor.Plugins.PeerLink, on = (e) => new Promise((r) => { const h = P.addListener(e, (d) => { Promise.resolve(h).then((x) => x.remove()); r(d); }); });
  const say = (o) => P.send({ line: JSON.stringify(o) });
  const found = on('found'); await P.scan({ kind: 'wifi' }); const peer = await found;
  await P.connect(peer);
  const gl = document.createElement('canvas').getContext('webgl2');
  const long = 'ă'.repeat(20000), echo = on('line');
  await say({ caps: await P.caps(), peer, long, webgl2: !!gl, text: document.body.innerText.slice(0, 80), view: [innerWidth, innerHeight], errors });
  const back = JSON.parse((await echo).line); if (back.long !== long) throw Error('echo differs');
  const closed = on('closed'); await say({ step: 'echo ok' }); await P.disconnect(); await closed; await P.stop(); await wait(3000); // until the desktop has closed its own room, which has the same port here
  const joined = on('connected'), first = on('line'); console.log('SMOKE', 'hosting'); const room = await P.host({ kind: 'wifi', name: 'iPhone' }); console.log('SMOKE', JSON.stringify(room));
  await joined; const hi = JSON.parse((await first).line); await say({ step: 'host ok', room, hi, errors }); await wait(1000); await P.disconnect(); await P.stop(); await wait(1500);
  const press = async (t) => { for (let i = 0; i < 40; i++) { const b = [...document.querySelectorAll('button')].find((x) => x.getClientRects().length && (x.innerText + ' ' + (x.getAttribute('aria-label') || '')).includes(t)); if (b) { b.click(); return true; } await wait(250); } return false; };
  const a = await press('Chơi ngay'); await wait(2000); const b = await press('Bắt đầu trận'); await wait(7000);
  console.log('SMOKE', JSON.stringify({ step: 'match', a, b, text: document.body.innerText.slice(0, 200), errors }));
}`;

run('xcodebuild', ['-workspace', 'App.xcworkspace', '-scheme', 'App', '-configuration', 'Debug', '-sdk', 'iphonesimulator', '-derivedDataPath', 'build/sim',
  'CODE_SIGNING_ALLOWED=NO', 'build'], { cwd: 'ios/App' });
const app = 'ios/App/build/sim/Build/Products/Debug-iphonesimulator/App.app';
writeFileSync(`${app}/public/smoke.js`, driver);
writeFileSync(`${app}/public/index.html`, readFileSync(`${PUB}/index.html`, 'utf8').replace('</head>', '<script src="./smoke.js"></script></head>'));

const devices = Object.entries(JSON.parse(run('xcrun', ['simctl', 'list', 'devices', 'available', '-j'])).devices)
  .filter(([os]) => /iOS/.test(os)).flatMap(([, d]) => d).filter((d) => /^iPhone \d+( Pro)?$/.test(d.name));
const sim = devices.at(-1);
console.log('simulator', sim.name);
spawnSync('xcrun', ['simctl', 'boot', sim.udid]);
run('xcrun', ['simctl', 'bootstatus', sim.udid, '-b']);
run('xcrun', ['simctl', 'install', sim.udid, app]);

const got = [];
let wake;
const events = { connected: 0, closed: [] };
const core = createPeerCore({
  targets: ['127.0.0.1'],
  emit: (e, d) => {
    if (e === 'connected') events.connected++;
    if (e === 'closed') events.closed.push(d.reason);
    if (e === 'line') { const m = JSON.parse(d.line); got.push(m); console.log('app says', JSON.stringify({ ...m, long: m.long?.length })); if (m.long) core.send({ line: JSON.stringify({ long: m.long }) }); }
    wake?.();
  },
});
const until = async (test, what, ms = 120000) => {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) { shot('failed'); throw new Error(`nothing after ${ms / 1000} s: ${what}`); }
    await Promise.race([new Promise((r) => { wake = r; }), wait(500)]);
  }
};
const shot = (name) => run('xcrun', ['simctl', 'io', sim.udid, 'screenshot', `smoke-out/${name}.png`]);

let ok = false;
let room = 0; // the port of the app's own room: not always 47821, the desktop on the same machine may still hold that one
try {
  await core.host({ kind: 'wifi', name: 'Máy tính' });
  const app = spawn('xcrun', ['simctl', 'launch', '--console-pty', sim.udid, APP], { stdio: ['ignore', 'pipe', 'inherit'] });
  app.stdout.on('data', (d) => {
    for (const l of String(d).split('\n')) {
      const m = /SMOKE (\{.*\})/.exec(l);
      if (m) { const o = JSON.parse(m[1]); if (o.port) room = o.port; else got.push(o); wake?.(); }
      if (/SMOKE|error/i.test(l)) console.log('  app log:', l.slice(0, 400));
    }
  });
  await until(() => got.some((m) => m.long), 'the app joins the desktop room');
  shot('menu');
  await until(() => got.some((m) => m.step === 'echo ok') && events.closed.length, 'long line both ways, then the app leaves');
  core.stop();
  await until(() => room, 'the app opens a room');
  await core.connect({ kind: 'wifi', address: '127.0.0.1', port: room });
  core.send({ line: JSON.stringify({ hello: 'chào' }) });
  await until(() => got.some((m) => m.step === 'host ok'), 'the desktop joins the room of the app');
  await until(() => got.some((m) => m.step === 'match'), 'a match opens');
  shot('match');
  const last = got.find((m) => m.step === 'match'), first = got.find((m) => m.long);
  if (!last.a || !last.b || last.errors.length || !first.webgl2 || got.find((m) => m.hi).hi.hello !== 'chào') throw new Error('wrong result');
  ok = true;
} finally {
  core.destroy();
  rmSync('ios/App/build/sim', { recursive: true, force: true });
}
console.log(ok ? 'iOS smoke test passed' : 'failed');
process.exit(ok ? 0 : 1);
