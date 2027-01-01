// Self-update of the Windows game: electron-update.js (find, download, unpack, hand over) and electron-update-apply.js (swap).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import childProcess from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { createRequire } from 'node:module';
import { LATEST_API, REPO } from '../src/update-core.js';

const require = createRequire(import.meta.url);
const { attachUpdate } = require('../electron-update.js');
const apply = require('../electron-update-apply.js');
const { DIR, TOP, EXE } = apply;
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

function temp(t, prefix = 'upd-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  return dir;
}
function write(root, files) {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
}
/** Every file under root (without .update) -> content. */
function snapshot(root, rel = '') {
  const out = {};
  for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
    const name = rel ? `${rel}/${e.name}` : e.name;
    if (name === DIR) continue;
    if (e.isDirectory()) Object.assign(out, snapshot(root, name));
    else out[name] = fs.readFileSync(path.join(root, name), 'utf8');
  }
  return out;
}

const OLD = { [EXE]: 'old exe', 'ffmpeg.dll': 'old dll', 'resources/app.asar': 'old asar', 'locales/vi.pak': 'old vi' };
const NEW = { [EXE]: 'new exe', 'ffmpeg.dll': 'new dll', 'resources/app.asar': 'new asar', 'locales/vi.pak': 'new vi', 'added.dll': 'added' };
const FOREIGN = { 'my memes/cat.mp4': 'meow', 'notes.txt': 'mine' };

function installed(t) {
  const appDir = temp(t);
  write(appDir, { ...OLD, ...FOREIGN });
  return appDir;
}
const unpacked = (appDir) => path.join(appDir, DIR, 'files', TOP);
/** A file system whose copy of one file fails, as a full disk or a stubborn antivirus would. */
const failingCopy = (name, code = 'ENOSPC') => ({
  ...fs,
  copyFileSync(from, to) {
    if (path.basename(to) === name) throw Object.assign(new Error(code), { code });
    return fs.copyFileSync(from, to);
  },
});

test('swap replaces the app files and keeps the player\'s own', async (t) => {
  const appDir = installed(t);
  write(unpacked(appDir), NEW);
  await apply.swap(appDir, unpacked(appDir));
  assert.deepEqual(snapshot(appDir), { ...NEW, ...FOREIGN });
  assert.ok(fs.existsSync(path.join(appDir, DIR, 'done')));
  assert.ok(!fs.existsSync(path.join(appDir, DIR, 'journal.json')));
  assert.deepEqual(snapshot(unpacked(appDir)), NEW, 'copied, not moved: the helper runs from there');
});

test('a failure in the middle rolls everything back byte for byte', async (t) => {
  for (const [name, code] of [['ffmpeg.dll', 'ENOSPC'], ['vi.pak', 'EBUSY'], [EXE, 'EACCES']]) {
    const appDir = installed(t);
    write(unpacked(appDir), NEW);
    await assert.rejects(apply.swap(appDir, unpacked(appDir), { io: failingCopy(name, code), retryMs: 30 }), { code });
    assert.deepEqual(snapshot(appDir), { ...OLD, ...FOREIGN }, name);
    assert.ok(!fs.existsSync(path.join(appDir, DIR, 'journal.json')));
    assert.ok(!fs.existsSync(path.join(appDir, DIR, 'done')));
  }
});

test('nothing of the game is touched before every new file is on the disk, and a failed rename is undone', async (t) => {
  for (const name of Object.keys(NEW).map((n) => n.split('/')[0])) {
    const appDir = installed(t);
    write(unpacked(appDir), NEW);
    let moved = false;
    const io = { ...fs,
      copyFileSync(from, to) { assert.ok(!moved, 'copied after the first rename'); return fs.copyFileSync(from, to); },
      renameSync(from, to) {
        moved = true;
        if (from === path.join(appDir, DIR, 'put', name)) throw Object.assign(new Error('EIO'), { code: 'EIO' });
        return fs.renameSync(from, to);
      } };
    await assert.rejects(apply.swap(appDir, unpacked(appDir), { io, retryMs: 30 }), { code: 'EIO' });
    assert.deepEqual(snapshot(appDir), { ...OLD, ...FOREIGN }, name);
  }
});

test('recover undoes an interrupted swap, also in two goes', async (t) => {
  const appDir = installed(t);
  // Killed while copying resources: added.dll is in, ffmpeg.dll replaced, resources half there, the rest untouched.
  const old = path.join(appDir, DIR, 'old');
  fs.mkdirSync(old, { recursive: true });
  const entries = [['added.dll', false], ['ffmpeg.dll', true], ['locales', true], ['resources', true], [EXE, true]].map(([name, existed]) => ({ name, existed }));
  write(appDir, { [`${DIR}/journal.json`]: JSON.stringify({ entries }) });
  fs.renameSync(path.join(appDir, 'ffmpeg.dll'), path.join(old, 'ffmpeg.dll'));
  fs.renameSync(path.join(appDir, 'resources'), path.join(old, 'resources'));
  write(appDir, { 'added.dll': 'added', 'ffmpeg.dll': 'new dll', 'resources/app.asar': 'new' });
  const stuck = { ...fs, renameSync(from, to) { if (from === path.join(appDir, 'ffmpeg.dll')) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); fs.renameSync(from, to); } };
  assert.deepEqual((await apply.recover(appDir, { io: stuck, retryMs: 0 })).failed, ['ffmpeg.dll']);
  assert.ok(fs.existsSync(path.join(appDir, DIR, 'journal.json')), 'kept for another try');
  assert.deepEqual((await apply.recover(appDir)).failed, []);
  assert.deepEqual(snapshot(appDir), { ...OLD, ...FOREIGN });
  assert.equal(await apply.recover(appDir), null);
});

test('waitForExit gives up on a process that stays', async () => {
  assert.equal(await apply.waitForExit(1, 40, { alive: () => true, interval: 5 }), false);
  let n = 3;
  assert.equal(await apply.waitForExit(1, 1000, { alive: () => --n > 0, interval: 5 }), true);
});

test('the helper counts the attempt, swaps and starts the game; a game that stays is left alone', async (t) => {
  const appDir = installed(t);
  write(unpacked(appDir), NEW);
  const ready = path.join(appDir, DIR, 'ready.json');
  fs.writeFileSync(ready, '{"version":"3.0.0","attempts":0}');
  const started = [];
  const start = (dir) => started.push(dir);
  assert.equal(await apply.main([appDir, String(process.pid), '1'], { start, wait: 20 }), false);
  assert.deepEqual([snapshot(appDir), started], [{ ...OLD, ...FOREIGN }, []]);
  assert.equal(await apply.main([appDir, '999999999', '1'], { start, io: failingCopy(EXE), retryMs: 0 }), false);
  assert.deepEqual([snapshot(appDir), started], [{ ...OLD, ...FOREIGN }, [appDir]], 'the player still gets the game');
  assert.equal(apply.readJson(ready).attempts, 1);
  assert.match(fs.readFileSync(path.join(appDir, DIR, 'log.txt'), 'utf8'), /ENOSPC/);
  assert.equal(await apply.main([appDir, '999999999', '0'], { start }), true);
  assert.deepEqual([snapshot(appDir), started.length], [{ ...NEW, ...FOREIGN }, 1]);
  assert.ok(!fs.existsSync(path.join(appDir, DIR, 'lock')));
});

// ---- electron-update.js ----

const ZIP = crypto.randomBytes(5000);
const URL_ = `https://github.com/${REPO}/releases/download/v3.0.0/Billiard3D-Windows.zip`;
const release = (over = {}, tag = 'v3.0.0') => ({
  tag_name: tag,
  assets: [{ name: 'Billiard3D-Windows.zip', state: 'uploaded', size: ZIP.length, digest: `sha256:${sha(ZIP)}`, browser_download_url: URL_, ...over }],
});
const body = (chunks, signal) => new Response(new ReadableStream({
  async pull(c) {
    const next = chunks.shift();
    if (next === 'stall') return new Promise(() => {});
    if (typeof next === 'number') { await new Promise((r) => setTimeout(r, next)); return this.pull(c); }
    if (next) c.enqueue(new Uint8Array(next));
    else c.close();
  },
}));
const fakeUnpack = async (_zip, into) => write(path.join(into, TOP), NEW);

function rig(t, { appDir = installed(t), version = '2.9.3', json = release(), chunks = () => [ZIP], ...options } = {}) {
  const app = Object.assign(new EventEmitter(), { isPackaged: true, getVersion: () => version, quits: 0, quit() { this.quits++; } });
  const calls = [], events = [], spawned = [];
  const net = { fetch: async (url, o) => { calls.push({ url, ...o }); return url === LATEST_API ? Response.json(json) : body(chunks()); } };
  const spawn = (exe, args, o) => {
    spawned.push({ exe, args, o });
    return Object.assign(new EventEmitter(), { pid: process.pid, unref() {} });
  };
  let handler;
  const ipcMain = { handle: (channel, fn) => { assert.equal(channel, 'update:call'); handler = fn; } };
  const getWindow = () => ({ isDestroyed: () => false, webContents: { send: (channel, s) => { assert.equal(channel, 'update:event'); events.push(s); } } });
  const u = attachUpdate(ipcMain, { app, net, getWindow, appDir, platform: 'win32', spawn, unpack: fakeUnpack, cleanupDelays: [0, 20], retryMs: 20, ...options });
  return { appDir, app, calls, events, spawned, u, call: (method) => handler({}, method) };
}
const nothingLeft = (appDir) => assert.deepEqual(['new.zip', 'files', 'ready.json', 'lock'].filter((n) => fs.existsSync(path.join(appDir, DIR, n))), []);

test('info, check, and unknown methods', async (t) => {
  const r = rig(t);
  assert.deepEqual(await r.call('info'), { ok: true, value: { version: '2.9.3', can: true } });
  assert.deepEqual(await r.call('check'), { ok: true, value: { version: '3.0.0' } });
  assert.equal(r.calls[0].credentials, 'omit');
  for (const method of ['__proto__', 'constructor', 'install', undefined, {}]) assert.equal((await r.call(method)).ok, false);
  assert.equal((await r.call('apply')).code, 'none');
  assert.equal(r.spawned.length, 0);
});

test('not newer is null and nothing can be downloaded', async (t) => {
  const r = rig(t, { version: '3.0.0' });
  assert.deepEqual(await r.call('check'), { ok: true, value: null });
  assert.equal((await r.call('download')).code, 'none');
});

test('no answer from GitHub is a message, not a crash', async (t) => {
  const appDir = installed(t);
  let handler;
  attachUpdate({ handle: (_c, fn) => { handler = fn; } }, {
    app: Object.assign(new EventEmitter(), { isPackaged: true, getVersion: () => '2.9.3' }),
    net: { fetch: async () => { throw new Error('offline'); } }, getWindow: () => null, appDir, platform: 'win32',
  });
  const answer = await handler({}, 'check');
  assert.deepEqual([answer.ok, answer.code], [false, 'network']);
  assert.match(answer.message, /mạng/);
});

test('can is false when not packaged, not on Windows or not writable', async (t) => {
  assert.equal((await rig(t, { platform: 'linux' }).call('info')).value.can, false);
  const appDir = installed(t);
  fs.writeFileSync(path.join(appDir, DIR), 'in the way');
  const r = rig(t, { appDir });
  assert.equal((await r.call('info')).value.can, false);
  assert.equal((await r.call('download')).code, 'unsupported');
});

test('download checks, unpacks, reports progress, and a second call joins', async (t) => {
  const r = rig(t, { chunks: () => [ZIP.subarray(0, 1000), 300, ZIP.subarray(1000, 2000), 300, ZIP.subarray(2000)] });
  const answers = await Promise.all([r.call('download'), r.call('download')]);
  assert.deepEqual(answers.map((a) => a.value), [{ version: '3.0.0' }, { version: '3.0.0' }]);
  assert.equal(r.calls.filter((c) => c.url === URL_).length, 1);
  assert.equal(r.calls.at(-1).redirect, 'follow');
  assert.deepEqual(r.events[0], { state: 'downloading', version: '3.0.0', share: 0 });
  assert.ok(r.events.some((e) => e.share > 0 && e.share < 1), 'progress in between');
  assert.deepEqual(r.events.at(-1), { state: 'ready', version: '3.0.0', share: 1 });
  assert.deepEqual(apply.readJson(path.join(r.appDir, DIR, 'ready.json')), { version: '3.0.0', attempts: 0 });
  assert.ok(!fs.existsSync(path.join(r.appDir, DIR, 'new.zip')));
  assert.deepEqual(snapshot(r.appDir), { ...OLD, ...FOREIGN }, 'nothing installed yet');
});

test('a wrong size, a wrong hash, too many bytes and a silent server are refused and leave nothing', async (t) => {
  const cases = [
    ['size', { chunks: () => [ZIP.subarray(1)] }],
    ['checksum', { chunks: () => [Buffer.alloc(ZIP.length)] }],
    ['size', { chunks: () => [ZIP, Buffer.from('x'), 'stall'] }], // refused at once, not at the end
    ['network', { chunks: () => [ZIP.subarray(0, 100), 'stall'], idleMs: 50 }],
    ['unpack', { unpack: async (_z, into) => write(into, { 'other/readme': '' }) }],
  ];
  for (const [code, options] of cases) {
    const r = rig(t, options);
    const answer = await r.call('download');
    assert.deepEqual([answer.ok, answer.code], [false, code], code);
    assert.deepEqual([r.events.at(-1).state, r.events.at(-1).message], ['error', answer.message]);
    nothingLeft(r.appDir);
  }
});

test('a version already unpacked is used without downloading; a spent one and leftovers are deleted', async (t) => {
  const first = rig(t);
  await first.call('download');
  const again = rig(t, { appDir: first.appDir });
  await again.u.ready;
  assert.deepEqual(again.u.state(), { state: 'ready', version: '3.0.0', share: 1 });
  await again.call('info');
  assert.deepEqual([again.events.length, again.events[1]], [2, again.u.state()], 'told again to the page that only now listens');
  assert.deepEqual((await again.call('download')).value, { version: '3.0.0' });
  assert.equal(again.calls.filter((c) => c.url === URL_).length, 0);

  for (const leftover of [{ version: '3.0.0' }, { version: '3.1.0' }]) { // already running it; running a later one
    const r = rig(t, { appDir: first.appDir, version: leftover.version });
    await r.u.ready;
    assert.equal(r.u.state().state, 'idle');
    await new Promise((done) => setTimeout(done, 100));
    assert.ok(!fs.existsSync(path.join(r.appDir, DIR)), 'all of .update is gone');
    assert.deepEqual(snapshot(r.appDir), { ...OLD, ...FOREIGN });
  }
  write(first.appDir, { [`${DIR}/new.zip`]: 'half', [`${DIR}/files/${TOP}/${EXE}`]: 'no mark' });
  await rig(t, { appDir: first.appDir }).u.ready;
  await new Promise((done) => setTimeout(done, 100));
  assert.ok(!fs.existsSync(path.join(first.appDir, DIR)));
});

test('a version that could not be installed twice is dropped', async (t) => {
  const first = rig(t);
  await first.call('download');
  write(first.appDir, { [`${DIR}/ready.json`]: '{"version":"3.0.0","attempts":2}' });
  const r = rig(t, { appDir: first.appDir });
  await r.u.ready;
  assert.equal(r.u.state().state, 'error');
  await new Promise((done) => setTimeout(done, 100));
  nothingLeft(r.appDir);
  r.app.emit('will-quit');
  assert.equal(r.spawned.length, 0);
});

test('at start an interrupted swap is undone when there is no package left to redo it from', async (t) => {
  const appDir = installed(t);
  fs.mkdirSync(path.join(appDir, DIR, 'old'), { recursive: true });
  fs.renameSync(path.join(appDir, 'ffmpeg.dll'), path.join(appDir, DIR, 'old', 'ffmpeg.dll'));
  write(appDir, { [`${DIR}/journal.json`]: JSON.stringify({ entries: [{ name: 'ffmpeg.dll', existed: true }] }), 'ffmpeg.dll': 'half' });
  await rig(t, { appDir }).u.ready;
  await new Promise((done) => setTimeout(done, 100));
  assert.deepEqual(snapshot(appDir), { ...OLD, ...FOREIGN });
  assert.ok(!fs.existsSync(path.join(appDir, DIR)));
});

test('an interrupted swap with its package still there is left to the helper', async (t) => {
  const first = rig(t);
  await first.call('download');
  fs.mkdirSync(path.join(first.appDir, DIR, 'old'));
  write(first.appDir, { [`${DIR}/journal.json`]: '{"entries":[{"name":"ffmpeg.dll","existed":true}]}' });
  const r = rig(t, { appDir: first.appDir, version: '3.0.0' }); // the new app.asar is already in place
  await r.u.ready;
  assert.equal(r.u.state().state, 'ready');
  assert.deepEqual((await r.call('download')).value, { version: '3.0.0' });
  assert.ok(fs.existsSync(path.join(first.appDir, DIR, 'journal.json')));
});

test('a copy of the game started while the helper works touches nothing', async (t) => {
  const appDir = installed(t);
  const other = childProcess.spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)']);
  t.after(() => other.kill());
  write(appDir, { [`${DIR}/lock`]: String(other.pid), [`${DIR}/journal.json`]: '{"entries":[{"name":"ffmpeg.dll","existed":false}]}' });
  const r = rig(t, { appDir });
  await r.u.ready;
  assert.deepEqual(snapshot(appDir), { ...OLD, ...FOREIGN });
  assert.equal((await r.call('download')).code, 'busy');
});

test('apply starts the new exe as node, once, then quits', async (t) => {
  const r = rig(t);
  await r.call('download');
  assert.deepEqual(await r.call('apply'), { ok: true, value: null });
  await new Promise((done) => setImmediate(done));
  r.app.emit('will-quit');
  assert.equal(r.app.quits, 1);
  assert.equal(r.spawned.length, 1);
  const [{ exe, args, o }] = r.spawned;
  assert.equal(exe, path.join(unpacked(r.appDir), EXE));
  assert.deepEqual(args, [path.join(r.appDir, DIR, 'apply.js'), r.appDir, String(process.pid), '1']);
  assert.deepEqual([o.detached, o.stdio, o.windowsHide, o.cwd, o.env.ELECTRON_RUN_AS_NODE], [true, 'ignore', true, os.tmpdir(), '1']);
  assert.equal(fs.readFileSync(args[0], 'utf8'), fs.readFileSync(new URL('../electron-update-apply.js', import.meta.url), 'utf8'));
});

test('closing the game installs without starting it again', async (t) => {
  const r = rig(t);
  await r.call('download');
  r.app.emit('will-quit');
  assert.equal(r.spawned[0].args[3], '0');
});

test('a helper that cannot be started leaves the game working, in state error', async (t) => {
  for (const spawn of [() => { throw new Error('EACCES'); }, () => Object.assign(new EventEmitter(), { unref() {} })]) {
    const r = rig(t, { spawn });
    await r.call('download');
    assert.equal((await r.call('apply')).code, 'start');
    assert.equal(r.u.state().state, 'error');
    assert.equal(r.app.quits, 0);
    assert.deepEqual((await r.call('download')).value, { version: '3.0.0' }, 'still unpacked');
  }
});

// The real tar.exe, a real zip and the real helper as a process of its own, in a folder named in Vietnamese.
test('for real: zip -> tar.exe -> helper process -> installed', { skip: process.platform !== 'win32' }, async (t) => {
  const root = temp(t, 'cập nhật thử ạ-');
  const appDir = path.join(root, 'Trò chơi');
  write(appDir, { ...OLD, ...FOREIGN });
  write(path.join(root, 'build', TOP), NEW);
  const tar = path.join(process.env.SystemRoot, 'System32', 'tar.exe');
  childProcess.execFileSync(tar, ['-a', '-cf', '../release.zip', TOP], { cwd: path.join(root, 'build') });
  const zip = fs.readFileSync(path.join(root, 'release.zip'));
  const parent = childProcess.spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)']);
  t.after(() => parent.kill());
  let helper;
  const r = rig(t, {
    appDir, unpack: undefined, chunks: () => [zip], json: release({ size: zip.length, digest: `sha256:${sha(zip)}` }),
    spawn: (_exe, args, o) => { // plain node stands in for the exe, a process of its own for the game
      helper = childProcess.spawn(process.execPath, [args[0], args[1], String(parent.pid), '0'], o);
      return helper;
    },
  });
  assert.deepEqual(await r.call('download'), { ok: true, value: { version: '3.0.0' } });
  r.app.emit('will-quit');
  const exit = once(helper, 'exit');
  helper.ref();
  parent.kill();
  assert.equal((await exit)[0], 0);
  assert.deepEqual(snapshot(appDir), { ...NEW, ...FOREIGN });
  const next = rig(t, { appDir, version: '3.0.0' });
  await next.u.ready;
  await new Promise((done) => setTimeout(done, 300));
  assert.ok(!fs.existsSync(path.join(appDir, DIR)));
});
