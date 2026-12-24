// Wi-Fi side of PeerLink for the desktop app (main process): TCP lines plus a UDP beacon, see docs/CONTRACT.md
// Round 8. Nothing here requires 'electron', so test/link.test.mjs drives it over real loopback sockets.
const net = require('node:net');
const dgram = require('node:dgram');
const os = require('node:os');
const crypto = require('node:crypto');

const TCP_PORT = 47821;
const UDP_PORT = 47820;
const APP = 'billiard-trainer';
const MAX_LINE = 65536;
const MAX_QUEUED = 1 << 20; // unsent bytes: a peer this far behind is gone
const MAX_PEERS = 32;
const CONNECT_MS = 6000;
const BEACON_MS = 1000;
const PEER_TTL_MS = 4000;
const FLUSH_MS = 1000;
const SWEEP_EVERY = 3; // beacons
const DEVICE_NAME = 'Máy tính'; // never the OS user or host name

class LinkError extends Error {
  constructor(code, message) {
    super(message || code);
    this.code = code;
  }
}

const cutName = (s) => Array.from(String(s ?? '')).slice(0, 20).join('');

function socketError(e) {
  if (e.code === 'ECONNREFUSED') return new LinkError('refused', e.message);
  if (e.code === 'ETIMEDOUT') return new LinkError('timeout', e.message);
  if (['ENETUNREACH', 'EHOSTUNREACH', 'ENETDOWN', 'EADDRNOTAVAIL'].includes(e.code)) return new LinkError('no-network', e.message);
  if (e.code === 'EACCES' || e.code === 'EPERM') return new LinkError('permission', e.message);
  return new LinkError('failed', e.message);
}

/** Splits a byte stream into '\n' lines; returns false as soon as one is longer than MAX_LINE. */
function createFramer(onLine) {
  let parts = [];
  let size = 0;
  return (chunk) => {
    let start = 0;
    while (start < chunk.length) {
      const nl = chunk.indexOf(10, start);
      const stop = nl < 0 ? chunk.length : nl;
      size += stop - start;
      if (size > MAX_LINE) return false;
      parts.push(chunk.subarray(start, stop));
      if (nl < 0) break;
      const line = Buffer.concat(parts, size).toString('utf8');
      parts = [];
      size = 0;
      onLine(line);
      start = nl + 1;
    }
    return true;
  };
}

const VIRTUAL_NAME = /vethernet|wsl|virtualbox|vmware|vmnet|hyper-v|default switch|docker|veth|virbr|tailscale|zerotier|loopback|\btun|\btap/i;
const VIRTUAL_MAC = /^(0a:00:27|00:50:56|00:0c:29|00:05:69|00:15:5d|02:42)/i; // VirtualBox, VMware, Hyper-V, Docker

const isPrivate = (a) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a);
const toInt = (a) => a.split('.').reduce((n, p) => (n * 256) + Number(p), 0);
const toIp = (n) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.');

/** Every other address of the /24 around one. iPhones do not get broadcasts, and some routers drop them. */
function neighbours(address) {
  const cut = address.lastIndexOf('.') + 1;
  return Array.from({ length: 254 }, (_, i) => address.slice(0, cut) + (i + 1)).filter((a) => a !== address);
}

/** Non-internal IPv4 interfaces, best first: real private, real public, virtual, then link-local. */
function ipv4Interfaces(all = os.networkInterfaces()) {
  const out = [];
  for (const [name, list] of Object.entries(all)) {
    for (const i of list || []) {
      if ((i.family !== 'IPv4' && i.family !== 4) || i.internal) continue;
      const virtual = VIRTUAL_NAME.test(name) || VIRTUAL_MAC.test(i.mac || '') || i.address.startsWith('192.168.56.');
      const rank = i.address.startsWith('169.254.') ? 4 : (virtual ? 2 : 0) + (isPrivate(i.address) ? 0 : 1);
      const broadcast = i.netmask ? toIp((toInt(i.address) | ~toInt(i.netmask)) >>> 0) : null;
      out.push({ name, address: i.address, broadcast, rank });
    }
  }
  return out.sort((a, b) => a.rank - b.rank);
}

function parseBeacon(buf) {
  if (buf.length > 1024) return null;
  let m;
  try { m = JSON.parse(buf.toString('utf8')); } catch { return null; }
  if (!m || m.app !== APP || m.v !== 1) return null;
  if (typeof m.id !== 'string' || !m.id || m.id.length > 64 || typeof m.name !== 'string') return null;
  if (!Number.isInteger(m.port) || m.port < 1 || m.port > 65535) return null;
  return { id: m.id, name: cutName(m.name), port: m.port };
}

function requireWifi(o) {
  if (o?.kind !== 'wifi') throw new LinkError('failed', 'only Wi-Fi is available on this device');
}

/**
 * The PeerLink primitive. `emit(event, data)` receives found/lost/connected/line/closed/error.
 * Options other than emit are for tests.
 */
function createPeerCore({
  emit, tcpPort = TCP_PORT, udpPort = UDP_PORT, targets = null, interfaces = () => ipv4Interfaces(),
  connectMs = CONNECT_MS, peerTtlMs = PEER_TTL_MS, beaconMs = BEACON_MS,
} = {}) {
  let hosting = null; // {server, udp, timer}
  let scanning = null; // {udp, timer, peers}
  let conn = null; // the one connection
  let pending = null; // cancel() of a connect in progress
  let hostGen = 0;
  let scanGen = 0;
  const sockets = new Set(); // every TCP socket still open, including ones flushing after disconnect

  function track(socket) {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  }

  function finish(c, reason) {
    if (conn !== c) return false;
    conn = null;
    if (reason !== 'left') c.socket.destroy();
    emit('closed', { reason });
    return true;
  }

  function adopt(socket) {
    const c = { socket };
    conn = c;
    socket.setNoDelay(true);
    const push = createFramer((line) => {
      if (conn === c) emit('line', { line: line.endsWith('\r') ? line.slice(0, -1) : line });
    });
    emit('connected', {});
    socket.on('data', (chunk) => {
      if (conn === c && !push(chunk)) finish(c, 'error');
    });
    socket.on('end', () => finish(c, 'lost'));
    socket.on('error', () => finish(c, 'lost'));
    socket.on('close', () => finish(c, 'lost'));
  }

  function stopHost() {
    hostGen++;
    const h = hosting;
    hosting = null;
    if (!h) return;
    clearInterval(h.timer);
    h.server.close();
    try { h.udp.close(); } catch { /* already closed */ }
  }

  function stopScan() {
    scanGen++;
    const s = scanning;
    scanning = null;
    if (!s) return;
    clearInterval(s.timer);
    try { s.udp.close(); } catch { /* already closed */ }
  }

  function listen(server, port) {
    return new Promise((resolve, reject) => {
      const fail = (e) => { server.removeListener('listening', ok); reject(e); };
      const ok = () => { server.removeListener('error', fail); resolve(); };
      server.once('error', fail);
      server.once('listening', ok);
      server.listen({ port, host: '0.0.0.0', exclusive: true });
    });
  }

  function bind(udp, port) {
    return new Promise((resolve, reject) => {
      const fail = (e) => { udp.removeListener('listening', ok); reject(e); };
      const ok = () => { udp.removeListener('error', fail); resolve(); };
      udp.once('error', fail);
      udp.once('listening', ok);
      udp.bind(port);
    });
  }

  async function host(o) {
    requireWifi(o);
    stopHost();
    stopScan();
    const gen = hostGen;
    if (!interfaces().length) throw new LinkError('no-network', 'not connected to any network');
    const server = net.createServer((socket) => {
      track(socket);
      socket.on('error', () => {});
      // One peer only: anyone else is dropped at once and the match is not touched.
      if (conn || pending) socket.destroy();
      else adopt(socket);
    });
    const udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    try {
      try { await listen(server, tcpPort); } catch (e) {
        if (e.code !== 'EADDRINUSE' && e.code !== 'EACCES') throw e;
        await listen(server, 0);
      }
      await bind(udp, 0);
      udp.setBroadcast(true);
    } catch (e) {
      server.close();
      try { udp.close(); } catch { /* never bound */ }
      throw socketError(e);
    }
    if (gen !== hostGen) { // stop() arrived while the ports were opening
      server.close();
      udp.close();
      throw new LinkError('failed', 'hosting was cancelled');
    }
    server.on('error', (e) => emit('error', { code: socketError(e).code, message: e.message }));
    udp.on('error', (e) => emit('error', { code: socketError(e).code, message: e.message }));

    const port = server.address().port;
    const beacon = Buffer.from(JSON.stringify({ app: APP, v: 1, id: crypto.randomBytes(8).toString('hex'), name: cutName(o.name), port }));
    let round = 0;
    const send = () => {
      if (conn) return; // a busy room is not advertised
      const nets = targets ? [] : interfaces();
      const to = targets || ['255.255.255.255', ...nets.map((i) => i.broadcast).filter(Boolean)];
      if (round++ % SWEEP_EVERY === 0) for (const i of nets) if (i.rank === 0) to.push(...neighbours(i.address));
      // Some adapters refuse broadcast; the others still carry it.
      for (const address of new Set(to)) udp.send(beacon, udpPort, address, () => {});
    };
    hosting = { server, udp, timer: setInterval(send, beaconMs) };
    send();
    return { addresses: interfaces().map((i) => i.address), port };
  }

  async function scan(o) {
    requireWifi(o);
    stopHost();
    stopScan();
    const gen = scanGen;
    const udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const peers = new Map();
    udp.on('message', (buf, from) => {
      if (scanning?.udp !== udp) return;
      const b = parseBeacon(buf);
      if (!b) return;
      const old = peers.get(b.id);
      // One host is heard on several of its addresses: keep the first until it falls silent.
      if (old && old.address !== from.address) return;
      if (!old && peers.size >= MAX_PEERS) return;
      peers.set(b.id, { ...b, address: from.address, seen: Date.now() });
      if (!old || old.name !== b.name || old.port !== b.port) {
        emit('found', { kind: 'wifi', id: b.id, name: b.name, address: from.address, port: b.port });
      }
    });
    try { await bind(udp, udpPort); } catch (e) {
      try { udp.close(); } catch { /* never bound */ }
      throw socketError(e);
    }
    if (gen !== scanGen) {
      udp.close();
      throw new LinkError('failed', 'scan was cancelled');
    }
    udp.on('error', (e) => emit('error', { code: socketError(e).code, message: e.message }));
    const timer = setInterval(() => {
      for (const [id, p] of peers) {
        if (Date.now() - p.seen < peerTtlMs) continue;
        peers.delete(id);
        emit('lost', { id });
      }
    }, Math.min(500, peerTtlMs));
    scanning = { udp, timer, peers };
  }

  async function connect(o) {
    requireWifi(o);
    const { address, port } = o;
    if (typeof address !== 'string' || !net.isIPv4(address) || address === '0.0.0.0' || Number(address.split('.')[0]) >= 224) {
      throw new LinkError('failed', 'not a device address');
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new LinkError('failed', 'bad port');
    if (conn) throw new LinkError('failed', 'already connected');
    pending?.();
    await new Promise((resolve, reject) => {
      const socket = net.connect({ host: address, port });
      track(socket);
      const done = (error) => {
        if (pending !== abort) return;
        pending = null;
        clearTimeout(timer);
        socket.removeListener('error', onError);
        socket.removeListener('connect', onConnect);
        if (error) {
          socket.on('error', () => {});
          socket.destroy();
          reject(error);
        } else {
          adopt(socket);
          resolve();
        }
      };
      const abort = () => done(new LinkError('failed', 'connect was cancelled'));
      const onError = (e) => done(socketError(e));
      const onConnect = () => done();
      const timer = setTimeout(() => done(new LinkError('timeout', 'the other device did not answer')), connectMs);
      pending = abort;
      socket.once('error', onError);
      socket.once('connect', onConnect);
    });
  }

  function send(o) {
    const line = o?.line;
    if (typeof line !== 'string' || line.includes('\n') || Buffer.byteLength(line) > MAX_LINE) {
      throw new LinkError('failed', 'bad line');
    }
    const c = conn;
    if (!c) throw new LinkError('failed', 'not connected');
    c.socket.write(`${line}\n`); // the socket keeps write order, so lines never interleave
    if (c.socket.writableLength > MAX_QUEUED) finish(c, 'lost');
  }

  function disconnect() {
    pending?.();
    const c = conn;
    if (!c || !finish(c, 'left')) return;
    c.socket.end(); // flush what is queued (the 'bye'), then close
    const timer = setTimeout(() => c.socket.destroy(), FLUSH_MS);
    c.socket.once('close', () => clearTimeout(timer));
  }

  function stop() {
    stopHost();
    stopScan();
  }

  const methods = {
    caps: () => ({ wifi: true, bluetooth: false, deviceName: DEVICE_NAME }),
    host, scan, stop, connect, send, disconnect,
  };

  return {
    ...methods,
    methods,
    /** Everything down now: window closed or page reloaded. */
    destroy() {
      stop();
      disconnect();
      for (const s of sockets) s.destroy();
    },
  };
}

/** Wire one window to a core. `ipcMain` is passed in so this file never requires 'electron'. */
function attachPeerLink(ipcMain, win, options = {}) {
  const contents = win.webContents;
  const core = createPeerCore({
    ...options,
    emit: (name, data) => { if (!contents.isDestroyed()) contents.send('peerlink:event', name, data); },
  });
  ipcMain.removeHandler('peerlink:call');
  ipcMain.handle('peerlink:call', async (event, method, arg) => {
    try {
      const frame = event.senderFrame;
      if (event.sender !== contents || !frame || !frame.url.startsWith('file:')) throw new LinkError('permission', 'not allowed');
      if (!Object.hasOwn(core.methods, method)) throw new LinkError('failed', 'unknown method');
      return { ok: true, value: await core.methods[method](arg) };
    } catch (e) {
      return { ok: false, code: e instanceof LinkError ? e.code : 'failed', message: String(e?.message || e) };
    }
  });
  contents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) core.destroy();
  });
  contents.on('render-process-gone', () => core.destroy());
  contents.on('destroyed', () => core.destroy());
  win.on('closed', () => core.destroy());
  return core;
}

module.exports = { createPeerCore, attachPeerLink, createFramer, neighbours, ipv4Interfaces, parseBeacon, LinkError };
