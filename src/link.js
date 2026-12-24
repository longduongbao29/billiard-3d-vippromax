// JSON messages over a two-device line link (see docs/CONTRACT.md, Round 8). The native side only moves lines of
// text: window.peerLink (Electron preload) or the Capacitor plugin PeerLink. Everything from the wire is untrusted.

export const MAX_LINE = 65536; // bytes, without the '\n'
export const PING_MS = 2000;
export const STALL_MS = 6000;
export const LOST_MS = 25000;
const TICK_MS = 1000;
const GAP_MS = 5000; // a tick this late means the timers were paused (phone in the background)
const DEFAULT_PORT = 47821;
const NAME_MAX = 20;
const KINDS = ['wifi', 'bluetooth'];
const CODES = ['permission', 'bt-off', 'no-network', 'refused', 'timeout', 'failed'];
const EVENTS = ['found', 'lost', 'connected', 'line', 'closed', 'error'];

const encoder = new TextEncoder();
const cut = (s) => Array.from(String(s ?? '')).slice(0, NAME_MAX).join('');
const code = (c) => (CODES.includes(c) ? c : 'failed');

function linkError(e) {
  const err = new Error(typeof e?.message === 'string' && e.message ? e.message : 'link failed');
  err.code = code(e?.code);
  return err;
}

/** The platform's native primitive behind one shape (methods return promises, on() returns an unsubscribe), or null. */
export function nativeAdapter(win = globalThis.window) {
  if (win?.peerLink) return win.peerLink;
  const plugin = win?.Capacitor?.Plugins?.PeerLink;
  if (!plugin) return null;
  const call = (name) => (arg) => plugin[name](arg ?? {});
  return {
    caps: call('caps'), host: call('host'), scan: call('scan'), stop: call('stop'),
    connect: call('connect'), send: call('send'), disconnect: call('disconnect'),
    on(evt, cb) {
      // Without a bundler addListener may give the handle directly or as a promise.
      const handle = plugin.addListener(evt, (e) => cb(e?.data && typeof e.data === 'object' ? e.data : e || {}));
      return () => { Promise.resolve(handle).then((h) => h?.remove?.()).catch(() => {}); };
    },
  };
}

/**
 * createLink(native?) - `env` only exists so tests can drive the clock.
 * 'closed' fires exactly once per connection on both ends: the side calling close() also gets reason 'left'.
 */
export function createLink(native = nativeAdapter(), env = {}) {
  const now = env.now || (() => Date.now());
  const every = env.setInterval || ((fn, ms) => setInterval(fn, ms));
  const cancel = env.clearInterval || ((t) => clearInterval(t));

  const listeners = new Map();
  let connected = false;
  let role = 'host';
  let timer = null;
  let lastRx = 0;
  let lastTick = 0;
  let lastPing = 0;
  let stalled = false;

  const on = (evt, cb) => {
    if (!listeners.has(evt)) listeners.set(evt, new Set());
    listeners.get(evt).add(cb);
    return () => off(evt, cb);
  };
  const off = (evt, cb) => { listeners.get(evt)?.delete(cb); };
  const emit = (evt, data) => {
    for (const cb of [...(listeners.get(evt) || [])]) {
      try { cb(data); } catch (e) { console.error(`link '${evt}' listener failed`, e); }
    }
  };

  async function invoke(name, arg) {
    if (!native) throw linkError({ message: 'no link on this platform' });
    try { return await native[name](arg); } catch (e) { throw linkError(e); }
  }
  const quiet = (name, arg) => invoke(name, arg).catch(() => {});

  function write(obj) {
    let line;
    try { line = JSON.stringify(obj); } catch { return false; }
    if (typeof line !== 'string' || encoder.encode(line).length > MAX_LINE) return false;
    // A failed write means the connection is gone; the native side reports that as 'closed'.
    quiet('send', { line });
    return true;
  }

  function stopTimer() {
    if (timer !== null) cancel(timer);
    timer = null;
  }

  function end(reason) {
    if (!connected) return false;
    connected = false;
    stalled = false;
    stopTimer();
    emit('closed', { reason });
    return true;
  }

  function tick() {
    if (!connected) return;
    const t = now();
    if (t - lastTick > GAP_MS) { // resumed: give the peer a fresh period and tell it we are back
      lastRx = t;
      lastPing = 0;
    }
    lastTick = t;
    if (t - lastRx >= LOST_MS) {
      quiet('disconnect');
      end('lost');
      return;
    }
    if (!stalled && t - lastRx >= STALL_MS) {
      stalled = true;
      emit('stalled', true);
    }
    if (connected && t - lastPing >= PING_MS) {
      lastPing = t;
      write({ t: 'ping' });
    }
  }

  function onConnected() {
    if (connected) return;
    connected = true;
    stalled = false;
    lastRx = lastTick = lastPing = now();
    timer = every(tick, TICK_MS);
    emit('connected', { role });
  }

  function onLine(e) {
    const line = e?.line;
    if (!connected || typeof line !== 'string' || line.length > MAX_LINE) return;
    lastRx = now();
    if (stalled) {
      stalled = false;
      emit('stalled', false);
    }
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.t !== 'string') return;
    if (msg.t === 'ping') return;
    if (msg.t === 'bye') {
      if (end('left')) quiet('disconnect');
      return;
    }
    emit('message', msg);
  }

  function onFound(p) {
    if (!p || !KINDS.includes(p.kind) || typeof p.id !== 'string' || !p.id) return;
    emit('found', {
      kind: p.kind,
      id: p.id.slice(0, 64),
      name: cut(p.name),
      address: typeof p.address === 'string' ? p.address.slice(0, 64) : '',
      port: Number.isInteger(p.port) && p.port >= 0 && p.port <= 65535 ? p.port : 0,
    });
  }

  if (native) {
    const handlers = {
      found: onFound,
      lost: (e) => { if (typeof e?.id === 'string') emit('lost', { id: e.id }); },
      connected: onConnected,
      line: onLine,
      closed: (e) => end(e?.reason === 'error' ? 'error' : e?.reason === 'left' ? 'left' : 'lost'),
      error: (e) => emit('error', { code: code(e?.code), message: String(e?.message ?? '').slice(0, 200) }),
    };
    for (const evt of EVENTS) native.on(evt, handlers[evt]);
  }

  return {
    on,
    off,
    get connected() { return connected; },

    async caps() {
      const c = native ? await invoke('caps') : null;
      return { wifi: !!c?.wifi, bluetooth: !!c?.bluetooth, deviceName: String(c?.deviceName ?? '').slice(0, 40) };
    },

    async host({ kind, name } = {}) {
      role = 'host';
      const r = await invoke('host', { kind, name: cut(name) });
      return { addresses: Array.isArray(r?.addresses) ? r.addresses.map(String) : [], port: Number(r?.port) || 0 };
    },

    async scan({ kind } = {}) { await invoke('scan', { kind }); },

    async stop() { await invoke('stop'); },

    /** peer: a 'found' entry, or {kind:'wifi', address, port?} typed by hand. */
    async connect(peer = {}) {
      const previous = role;
      role = 'guest';
      const address = String(peer.address ?? '').trim();
      try {
        await invoke('connect', {
          kind: peer.kind,
          id: String(peer.id ?? address),
          address,
          port: Number(peer.port) || (peer.kind === 'wifi' ? DEFAULT_PORT : 0),
        });
      } catch (e) {
        role = previous;
        throw e;
      }
    },

    /** false when not connected or the message cannot go on the wire. */
    send(obj) {
      if (!connected || !obj || typeof obj.t !== 'string' || obj.t === 'ping' || obj.t === 'bye') return false;
      return write(obj);
    },

    /** Leave the connection (also cancels a pending connect). Hosting/scanning is ended by stop(). */
    close() {
      if (connected) write({ t: 'bye' }); // queued before the disconnect, so it is flushed first
      if (native) quiet('disconnect');
      end('left');
    },
  };
}
