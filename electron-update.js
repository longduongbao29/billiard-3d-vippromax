// Self-update of the unzipped Windows game (docs/CONTRACT.md, Updates): finds a newer GitHub release, downloads and checks
// it, unpacks it into <appDir>/.update, and has electron-update-apply.js put it in place after the game has exited.
// Everything it writes or deletes is inside <appDir>/.update. Nothing here requires 'electron': test/update-win.test.mjs.
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const childProcess = require('node:child_process');
const asarFs = require('node:fs'); // only to read our own files, which are inside app.asar
const fs = (() => { try { return require('original-fs'); } catch { return require('node:fs'); } })(); // everything else
const apply = require('./electron-update-apply');

const { DIR, TOP, EXE, MAX_ATTEMPTS, exists, readJson, writeAtomic, removeTree } = apply;
const METHODS = ['info', 'check', 'download', 'apply'];
const CHECK_MS = 15000;
const IDLE_MS = 60000; // no total limit: 168 MB on a slow line takes long and is fine while bytes keep coming
const PROGRESS_MS = 250;
const LEFTOVERS = ['ready.json', 'ready.json.tmp', 'new.zip', 'files', 'apply.js', 'lock'];
const SWAP_LEFTOVERS = ['old', 'put', 'trash', 'done', 'journal.json', 'journal.json.tmp', 'done.tmp'];

const MESSAGES = {
  unsupported: 'Không thể tự cập nhật ở đây. Hãy tải bản mới trên trang GitHub.',
  network: 'Không kết nối được GitHub. Hãy kiểm tra mạng rồi thử lại.',
  none: 'Chưa có bản mới để cài.',
  size: 'Tệp tải về sai kích thước. Hãy thử lại.',
  checksum: 'Tệp tải về bị hỏng. Hãy thử lại.',
  space: 'Ổ đĩa không đủ chỗ trống để cập nhật.',
  unpack: 'Không giải nén được bản mới.',
  busy: 'Một cửa sổ game khác đang cập nhật.',
  start: 'Không khởi động được trình cài đặt. Game vẫn chơi bình thường.',
  install: 'Không cài được bản mới. Hãy tải bản mới trên trang GitHub.',
  failed: 'Cập nhật không thành công. Hãy thử lại.',
};
class UpdateError extends Error {
  constructor(code, cause) {
    super(MESSAGES[code], { cause });
    this.code = code;
  }
}
const asUpdateError = (e, code = 'failed') => (e instanceof UpdateError ? e : new UpdateError(e?.code === 'ENOSPC' ? 'space' : code, e));

/** Windows' own bsdtar. Only relative paths on its command line: it garbles names outside the system code page, cwd does not. */
function untar(zip, into) {
  const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  return new Promise((done, fail) => {
    childProcess.execFile(tar, ['-xf', path.relative(into, zip)], { cwd: into, windowsHide: true, timeout: 10 * 60 * 1000 },
      (e) => (e ? fail(e) : done()));
  });
}

/** Rejects as soon as signal aborts, even if the promise itself never settles. */
function abortable(promise, signal) {
  return new Promise((done, fail) => {
    const stop = () => fail(signal.reason);
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
    promise.then(done, fail).finally(() => signal.removeEventListener('abort', stop));
  });
}

/** Streams file.url into `to`, refusing it unless size and sha256 are exactly those of the release. */
async function fetchFile(fetch, file, to, { idleMs, onBytes }) {
  const abort = new AbortController();
  let timer;
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => abort.abort(new UpdateError('network')), idleMs);
  };
  const hash = crypto.createHash('sha256');
  let handle, reader, got = 0;
  try {
    alive();
    // Redirects are followed (GitHub sends the file from another host): the checksum is what protects the content.
    const r = await abortable(fetch(file.url, { signal: abort.signal, redirect: 'follow', credentials: 'omit' }), abort.signal);
    if (!r.ok || !r.body) throw new UpdateError('network', new Error('http ' + r.status));
    reader = r.body.getReader();
    handle = await fs.promises.open(to, 'w');
    for (;;) {
      alive();
      const { done, value } = await abortable(reader.read(), abort.signal).catch((e) => { throw asUpdateError(e, 'network'); });
      if (done) break;
      got += value.byteLength;
      if (got > file.size) throw new UpdateError('size');
      hash.update(value);
      clearTimeout(timer); // a slow disk is not a silent server
      await handle.writeFile(value); // one chunk at a time: the next is not read before this one is on its way to disk
      onBytes(got);
    }
    if (got !== file.size) throw new UpdateError('size');
    if (hash.digest('hex') !== file.sha256) throw new UpdateError('checksum');
    await handle.sync();
  } catch (e) {
    abort.abort(e);
    throw asUpdateError(e, handle ? 'failed' : 'network');
  } finally {
    clearTimeout(timer);
    reader?.cancel().catch(() => {});
    await handle?.close().catch(() => {});
  }
}

/** The options after getWindow are for tests. Returns {ready, state(), install({relaunch})}. */
function attachUpdate(ipcMain, {
  app, net, getWindow, appDir = path.dirname(process.execPath), platform = process.platform,
  spawn = childProcess.spawn, unpack = untar, idleMs = IDLE_MS, cleanupDelays = [0, 2000, 5000, 20000], retryMs = 1000,
}) {
  const dir = path.join(appDir, DIR);
  const at = (...names) => path.join(dir, ...names);
  const newDir = at('files', TOP);
  let state = { state: 'idle', version: null, share: 0 };
  let latest = null; // {version, file} of the last check
  let downloading = null;
  let launched = false;
  let cleaning = Promise.resolve();
  let stopCleaning = false;
  let core = null;
  const loadCore = () => (core ??= import('./src/update-core.js'));

  function setState(name, version, share = name === 'ready' ? 1 : 0, message) {
    state = { state: name, version, share, ...(message ? { message } : {}) };
    send();
  }
  function send() {
    const win = getWindow?.();
    if (win && !win.isDestroyed()) win.webContents.send('update:event', state);
  }

  let writable = null;
  function can() {
    if (writable === null) writable = app.isPackaged && platform === 'win32' && probe();
    return writable;
  }
  function probe() {
    const file = at(`probe-${process.pid}`);
    try {
      fs.mkdirSync(dir, { recursive: true });
      if (!fs.lstatSync(dir).isDirectory()) return false; // a junction would take our deletes somewhere else
      fs.writeFileSync(file, '');
      fs.unlinkSync(file);
      return true;
    } catch {
      return false;
    }
  }

  /** A completely unpacked version, or null: ready.json is written last, and the files may have been removed since. */
  function readReady() {
    const ready = readJson(at('ready.json'));
    if (typeof ready?.version !== 'string' || !exists(path.join(newDir, EXE)) || !exists(path.join(newDir, 'resources', 'app.asar'))) return null;
    return ready;
  }

  /** Deletes those names of .update in the background, trying again: the helper that started us may still hold its exe. */
  function cleanUp(names) {
    const pass = async (i) => {
      if (stopCleaning) return;
      let left = false;
      for (const name of names) await removeTree(at(name)).catch(() => { left = true; });
      if (!left) return void (await fs.promises.rmdir(dir).catch(() => {})); // only when empty
      if (i + 1 < cleanupDelays.length) later(i + 1);
    };
    const later = (i) => setTimeout(() => { cleaning = cleaning.then(() => pass(i)); }, cleanupDelays[i]).unref();
    if (cleanupDelays[0]) later(0);
    else cleaning = cleaning.then(() => pass(0));
  }

  async function start() {
    const { isNewer } = await loadCore();
    if (!can() || apply.lockedByOther(appDir)) return; // another copy is downloading or swapping: hands off
    if (exists(at('done'))) { // installed: everything here is spent
      await removeTree(at('ready.json')).catch(() => {});
      return cleanUp([...LEFTOVERS, ...SWAP_LEFTOVERS, 'log.txt']);
    }
    const interrupted = exists(at('journal.json'));
    const ready = readReady();
    const newer = ready && isNewer(ready.version, app.getVersion());
    // After an interrupted swap the version number may already be the new one: keep the package and let the helper, which
    // holds none of the game's files open, undo and redo it.
    if (ready && (ready.attempts || 0) < MAX_ATTEMPTS && (newer || interrupted)) {
      setState('ready', ready.version);
      return cleanUp(['new.zip']);
    }
    let restored = true;
    if (interrupted) {
      const result = await apply.recover(appDir, { retryMs }).catch(() => ({ failed: [DIR] }));
      restored = !result?.failed.length;
    }
    if (newer) setState('error', ready.version, 0, MESSAGES.install); // tried and failed too often
    // While a journal is left, .update/old holds the only copy of some files: never delete it then.
    if (exists(dir)) cleanUp(restored ? [...LEFTOVERS, ...SWAP_LEFTOVERS] : LEFTOVERS);
  }

  async function check() {
    const { LATEST_API, readRelease, isNewer } = await loadCore();
    let json;
    try {
      const r = await net.fetch(LATEST_API, { signal: AbortSignal.timeout(CHECK_MS), credentials: 'omit', headers: { accept: 'application/vnd.github+json' } });
      if (r.status === 404) return null; // no release yet
      if (!r.ok) throw new Error('http ' + r.status);
      json = await r.json();
    } catch (e) {
      throw new UpdateError('network', e);
    }
    const release = readRelease(json, 'windows');
    latest = release && isNewer(release.version, app.getVersion()) ? release : null;
    return latest && { version: latest.version };
  }

  async function fetchVersion() {
    const { isNewer, isDownloadUrl } = await loadCore();
    if (!can()) throw new UpdateError('unsupported');
    stopCleaning = true; // it must not delete what is about to be written
    await cleaning;
    if (apply.lockedByOther(appDir)) throw new UpdateError('busy');
    if (!latest) await check().catch((e) => { if (!readReady()) throw e; }); // offline, but already unpacked
    const ready = readReady();
    const interrupted = exists(at('journal.json')) && !exists(at('done'));
    // An unpacked version is used as it is, unless GitHub has a later one by now.
    if (ready && (isNewer(ready.version, app.getVersion()) || interrupted) && !(latest && isNewer(latest.version, ready.version)) && (ready.attempts || 0) < MAX_ATTEMPTS) {
      setState('ready', ready.version);
      return { version: ready.version };
    }
    if (!latest) throw new UpdateError('none');
    // A swap that was interrupted needs .update/old: nothing here may be thrown away before it is undone.
    if (interrupted) throw new UpdateError('failed');
    const { version, file } = latest;
    if (!isDownloadUrl(file.url)) throw new UpdateError('failed');
    setState('downloading', version);
    const discard = () => Promise.all(['ready.json', 'new.zip', 'files'].map((n) => removeTree(at(n)).catch(() => {})));
    try {
      for (const name of ['ready.json', 'done', 'new.zip', 'files', 'old', 'put', 'trash']) await removeTree(at(name));
      fs.mkdirSync(at('files'), { recursive: true });
      apply.lock(appDir);
      let told = Date.now();
      await fetchFile((url, o) => net.fetch(url, o), file, at('new.zip'), {
        idleMs,
        onBytes: (got) => {
          if (Date.now() - told < PROGRESS_MS) return;
          told = Date.now();
          apply.lock(appDir); // keeps it fresh through a long download
          setState('downloading', version, got / file.size);
        },
      });
      apply.lock(appDir);
      try {
        await unpack(at('new.zip'), at('files'));
        const tops = fs.readdirSync(at('files'));
        if (tops.length !== 1 || tops[0] !== TOP || !exists(path.join(newDir, EXE)) || !exists(path.join(newDir, 'resources', 'app.asar'))) {
          throw new Error('unexpected content');
        }
      } catch (e) {
        throw asUpdateError(e, 'unpack');
      }
      await removeTree(at('new.zip'));
      writeAtomic(at('ready.json'), JSON.stringify({ version, attempts: 0 }));
    } catch (e) {
      const error = asUpdateError(e);
      await discard();
      setState('error', version, 0, error.message);
      throw error;
    } finally {
      apply.unlock(appDir);
    }
    setState('ready', version);
    return { version };
  }

  function download() { // one at a time: a second call gets the first one's answer
    downloading ??= fetchVersion().finally(() => { downloading = null; });
    return downloading;
  }

  /** Starts the helper out of the new version. It waits for us to exit; false if it could not be started. */
  function install({ relaunch }) {
    if (launched) return true;
    if (state.state !== 'ready') return false;
    const failed = () => {
      launched = false;
      apply.unlock(appDir);
      setState('error', state.version, 0, MESSAGES.start);
    };
    try {
      if (!readReady()) throw new Error('unpacked files are gone');
      // Out of app.asar (which is about to be replaced) into a plain file.
      fs.writeFileSync(at('apply.js'), asarFs.readFileSync(path.join(__dirname, 'electron-update-apply.js')));
      const child = spawn(path.join(newDir, EXE), [at('apply.js'), appDir, String(process.pid), relaunch ? '1' : '0'],
        { detached: true, stdio: 'ignore', windowsHide: true, cwd: os.tmpdir(), env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
      child.on('error', failed);
      child.on('exit', () => { launched = false; }); // it gave up while we are still here: may be started again
      if (!child.pid) { failed(); return false; }
      launched = true;
      apply.lock(appDir, child.pid); // from now on, before the helper has said so itself
      child.unref();
      return true;
    } catch {
      failed();
      return false;
    }
  }

  const ready = start().catch(() => {}); // an updater that cannot tidy up must not keep the game from starting

  const calls = {
    info: () => {
      if (state.state !== 'idle') send(); // a version found at start was announced before the page listened
      return { version: app.getVersion(), can: can() };
    },
    check,
    download,
    apply: () => {
      if (!can()) throw new UpdateError('unsupported');
      if (state.state !== 'ready') throw new UpdateError('none');
      if (!install({ relaunch: true })) throw new UpdateError('start');
      setImmediate(() => app.quit()); // after the answer has left
      return null;
    },
  };
  ipcMain.handle('update:call', async (_e, method) => {
    try {
      if (!METHODS.includes(method)) throw new UpdateError('failed');
      await ready;
      return { ok: true, value: await calls[method]() };
    } catch (e) {
      const error = asUpdateError(e);
      return { ok: false, code: error.code, message: error.message };
    }
  });
  // Closing the game installs a version that is ready, without starting it again. After apply() the helper is already there.
  app.on('will-quit', () => { install({ relaunch: false }); });

  return { ready, state: () => state, install };
}

module.exports = { attachUpdate, untar };
