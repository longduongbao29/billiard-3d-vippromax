// Puts an unpacked release in place of the installed one (docs/CONTRACT.md, Updates). It runs after the game has exited, from
// the NEW exe with ELECTRON_RUN_AS_NODE=1, out of a copy of this file in <appDir>/.update - so it may require nothing of ours.
// electron-update.js requires it too, for the names and file helpers both sides must agree on.
process.noAsar = process.noAsar || require.main === module; // Electron's fs would treat app.asar as a folder

const path = require('node:path');
const { spawn } = require('node:child_process');
const fs = (() => { try { return require('original-fs'); } catch { return require('node:fs'); } })(); // plain node in tests

const DIR = '.update';
const TOP = 'Billiard3D-VipProMax-win32-x64';
const EXE = 'Billiard3D-VipProMax.exe';
const MAX_ATTEMPTS = 2;
const RETRY_MS = 20000; // antivirus scanning a new exe, or a second copy of the game being closed
const LOCK_MS = 10 * 60 * 1000; // an older lock is a dead one, whoever has its pid now

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function exists(file, io = fs) {
  try { io.lstatSync(file); return true; } catch { return false; }
}
function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}
/** tmp + flush + rename: these files decide what gets deleted or restored, half of one must never be read. */
function writeAtomic(file, text) {
  const tmp = file + '.tmp';
  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeFileSync(fd, text);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
}

// Own copy and remove instead of cpSync/rmSync: their native versions have broken on non-ASCII Windows paths, and players
// unzip into folders with Vietnamese names. Neither follows a link or junction out of the tree.
async function removeTree(file) {
  let stat;
  try { stat = await fs.promises.lstat(file); } catch (e) { if (e.code === 'ENOENT') return; throw e; }
  if (!stat.isDirectory()) return fs.promises.unlink(file);
  for (const name of await fs.promises.readdir(file)) await removeTree(path.join(file, name));
  await fs.promises.rmdir(file);
}

async function retry(op, ms) {
  const end = Date.now() + ms;
  for (;;) {
    try { return op(); } catch (e) {
      if (!['EBUSY', 'EPERM', 'EACCES'].includes(e.code) || Date.now() >= end) throw e;
      await sleep(200);
    }
  }
}

async function copyTree(from, to, o) {
  if (!o.io.lstatSync(from).isDirectory()) return retry(() => o.io.copyFileSync(from, to), o.retryMs);
  await retry(() => o.io.mkdirSync(to, { recursive: true }), o.retryMs);
  for (const name of o.io.readdirSync(from)) await copyTree(path.join(from, name), path.join(to, name), o);
}

const isEntry = (name) => typeof name === 'string' && name !== '' && path.basename(name) === name && name !== '.' && name !== '..' && name.toLowerCase() !== DIR;

/**
 * Brings back the files from before a swap that did not finish; also the rollback of one that fails. null when there is
 * nothing to do. Every step is a rename, so an entry is either old or new, never half removed, and running it again is safe.
 * What cannot be moved (in use) is listed in `failed` and the journal stays for a later try.
 */
async function recover(appDir, { io = fs, retryMs = RETRY_MS } = {}) {
  const dir = path.join(appDir, DIR);
  const journalFile = path.join(dir, 'journal.json');
  if (!exists(journalFile)) return null;
  if (exists(path.join(dir, 'done'))) { io.unlinkSync(journalFile); return null; } // the swap had finished
  const journal = readJson(journalFile);
  if (!Array.isArray(journal?.entries)) return { failed: ['journal.json'] };
  const trash = path.join(dir, 'trash');
  io.mkdirSync(trash, { recursive: true });
  const stamp = `${Date.now()}-${process.pid}`;
  const failed = [];
  for (let i = journal.entries.length - 1; i >= 0; i--) {
    const { name, existed } = journal.entries[i] ?? {};
    if (!isEntry(name)) continue;
    const target = path.join(appDir, name);
    const saved = path.join(dir, 'old', name);
    try {
      if (!exists(saved, io) && existed) continue; // never moved away: it is still the old one
      if (exists(target, io)) await retry(() => io.renameSync(target, path.join(trash, `${stamp}-${i}`)), retryMs);
      if (existed) await retry(() => io.renameSync(saved, target), retryMs);
    } catch {
      failed.push(name);
    }
  }
  if (!failed.length) io.unlinkSync(journalFile);
  return { failed };
}

/**
 * Replaces, one top-level entry at a time, what the new package holds; anything else in appDir is the player's and stays.
 * The new files are COPIED to .update/put first (this helper runs out of newDir, so they cannot be moved): that takes seconds and
 * touches nothing of the game. Then only renames are left, milliseconds in all: a player who closes the game and switches the
 * computer off at once must not be left with half of one. Throws after rolling back.
 */
async function swap(appDir, newDir, { io = fs, retryMs = RETRY_MS } = {}) {
  const o = { io, retryMs };
  const dir = path.join(appDir, DIR);
  const old = path.join(dir, 'old'), put = path.join(dir, 'put');
  const before = await recover(appDir, o);
  if (before?.failed.length) throw new Error('could not undo an earlier swap: ' + before.failed.join(', '));
  // The exe goes last: an interruption before it leaves as little mixed as possible.
  const names = io.readdirSync(newDir).filter(isEntry).sort((a, b) => (a === EXE) - (b === EXE));
  if (!names.length) throw new Error('nothing to install');
  await removeTree(old);
  await removeTree(path.join(dir, 'done'));
  await removeTree(put);
  io.mkdirSync(old, { recursive: true });
  io.mkdirSync(put, { recursive: true });
  for (const name of names) await copyTree(path.join(newDir, name), path.join(put, name), o);
  const entries = names.map((name) => ({ name, existed: exists(path.join(appDir, name), io) }));
  writeAtomic(path.join(dir, 'journal.json'), JSON.stringify({ entries }));
  try {
    for (const { name, existed } of entries) {
      const target = path.join(appDir, name);
      if (existed) await retry(() => io.renameSync(target, path.join(old, name)), retryMs);
      await retry(() => io.renameSync(path.join(put, name), target), retryMs);
    }
    writeAtomic(path.join(dir, 'done'), '');
  } catch (e) {
    const back = await recover(appDir, o).catch((err) => ({ failed: [err.message] }));
    if (back?.failed.length) e.message += ` (not restored: ${back.failed.join(', ')})`;
    throw e;
  }
  io.unlinkSync(path.join(dir, 'journal.json'));
}

function isAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}
/** true once the process is gone, false if it is still there after timeout ms. */
async function waitForExit(pid, timeout, { alive = isAlive, interval = 200 } = {}) {
  const end = Date.now() + timeout;
  while (alive(pid)) {
    if (Date.now() >= end) return false;
    await sleep(interval);
  }
  return true;
}

// .update/lock: the pid of whoever is writing in .update now (a download or this helper), so that a copy of the game
// started meanwhile neither deletes nor "recovers" under its feet.
const lock = (appDir, pid = process.pid) => fs.writeFileSync(path.join(appDir, DIR, 'lock'), String(pid));
const unlock = (appDir) => { try { fs.unlinkSync(path.join(appDir, DIR, 'lock')); } catch { /* already gone */ } };
function lockedByOther(appDir) {
  const file = path.join(appDir, DIR, 'lock');
  try {
    const pid = Number(fs.readFileSync(file, 'utf8'));
    return pid > 0 && pid !== process.pid && isAlive(pid) && Date.now() - fs.statSync(file).mtimeMs < LOCK_MS;
  } catch {
    return false;
  }
}

function startGame(appDir) {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE; // or the game starts as plain node and shows nothing
  const child = spawn(path.join(appDir, EXE), [], { cwd: appDir, env, detached: true, stdio: 'ignore' });
  child.on('error', () => {});
  child.unref();
}

async function main([appDir, parentPid, relaunch], { start = startGame, wait = 60000, ...o } = {}) {
  const dir = path.join(appDir, DIR);
  const log = (text) => {
    try { fs.writeFileSync(path.join(dir, 'log.txt'), `${new Date().toISOString()} ${String(text).slice(0, 2000)}\n`); } catch { /* nothing to do */ }
  };
  lock(appDir);
  if (!(await waitForExit(Number(parentPid), wait))) { // still running: change nothing, and do not start a second one
    log('the game did not close, nothing was changed');
    unlock(appDir);
    return false;
  }
  let ok = false;
  try {
    const ready = readJson(path.join(dir, 'ready.json'));
    if (!ready) throw new Error('no unpacked version');
    // Counted before trying: a swap that kills the helper must count too, or it would be repeated for ever.
    writeAtomic(path.join(dir, 'ready.json'), JSON.stringify({ ...ready, attempts: (ready.attempts || 0) + 1 }));
    await swap(appDir, path.join(dir, 'files', TOP), o);
    ok = true;
  } catch (e) {
    log(e.stack || e);
  }
  unlock(appDir); // before the game starts: it cleans up at once
  if (relaunch === '1') {
    try { start(appDir); } catch (e) { log(e.stack || e); }
  }
  return ok;
}

module.exports = { DIR, TOP, EXE, MAX_ATTEMPTS, exists, readJson, writeAtomic, removeTree, recover, swap, waitForExit, lock, unlock, lockedByOther, main };
if (require.main === module) main(process.argv.slice(2)).then((ok) => { process.exitCode = ok ? 0 : 1; });
