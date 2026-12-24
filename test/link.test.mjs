import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import dgram from 'node:dgram';
import net from 'node:net';
import { createLink, nativeAdapter, MAX_LINE } from '../src/link.js';

const require = createRequire(import.meta.url);
const { createPeerCore, attachPeerLink, createFramer, neighbours, ipv4Interfaces, parseBeacon } = require('../electron-link.js');

/* ---------------- link.js against a fake native and a fake clock ---------------- */

function fakeNative() {
  const handlers = {};
  const calls = [];
  const fail = {};
  const method = (name) => async (arg) => {
    calls.push([name, arg]);
    if (fail[name]) throw fail[name];
    if (name === 'caps') return { wifi: true, bluetooth: false, deviceName: 'x' };
    if (name === 'host') return { addresses: ['192.168.1.2'], port: 47821 };
  };
  const native = Object.fromEntries(['caps', 'host', 'scan', 'stop', 'connect', 'send', 'disconnect'].map((n) => [n, method(n)]));
  native.on = (evt, cb) => { handlers[evt] = cb; return () => delete handlers[evt]; };
  return {
    native, calls, fail,
    fire: (evt, data) => handlers[evt]?.(data),
    line: (obj) => handlers.line({ line: typeof obj === 'string' ? obj : JSON.stringify(obj) }),
    sent: () => calls.filter((c) => c[0] === 'send').map((c) => JSON.parse(c[1].line)),
    count: (name) => calls.filter((c) => c[0] === name).length,
  };
}

function rig() {
  const f = fakeNative();
  let t = 1000;
  let tick = null;
  const link = createLink(f.native, {
    now: () => t,
    setInterval: (fn) => { tick = fn; return 1; },
    clearInterval: () => { tick = null; },
  });
  const events = [];
  for (const e of ['found', 'lost', 'connected', 'message', 'stalled', 'closed', 'error']) link.on(e, (d) => events.push([e, d]));
  const advance = (ms) => { for (let i = 0; i < ms; i += 1000) { t += 1000; tick?.(); } };
  return {
    ...f, link, events, advance,
    jump: (ms) => { t += ms; tick?.(); },
    of: (name) => events.filter((e) => e[0] === name).map((e) => e[1]),
    running: () => tick !== null,
  };
}

test('no native primitive: nothing available, calls reject, nothing throws', async () => {
  const link = createLink(null);
  assert.deepEqual(await link.caps(), { wifi: false, bluetooth: false, deviceName: '' });
  await assert.rejects(link.host({ kind: 'wifi', name: 'a' }), { code: 'failed' });
  await assert.rejects(link.scan({ kind: 'wifi' }), { code: 'failed' });
  assert.equal(link.send({ t: 'x' }), false);
  link.close();
  assert.equal(createLink().connected, false);
});

test('roles, junk lines, bad messages, size limit', async () => {
  const r = rig();
  await r.link.host({ kind: 'wifi', name: 'abcdefghijklmnopqrstuvwxyz' });
  assert.equal(r.calls[0][1].name, 'abcdefghijklmnopqrst');
  r.fire('connected', {});
  assert.deepEqual(r.of('connected'), [{ role: 'host' }]);
  for (const junk of ['', 'nope', '[1]', '5', 'null', '{"a":1}', '{"t":7}', '{"t":"ping"}']) r.line(junk);
  r.fire('line', {});
  r.fire('line', { line: 7 });
  r.line({ t: 'aim', angle: 1 });
  assert.deepEqual(r.of('message'), [{ t: 'aim', angle: 1 }]);
  assert.equal(r.link.send({ t: 'aim' }), true);
  assert.equal(r.link.send({ t: 'ping' }), false);
  assert.equal(r.link.send({ no: 't' }), false);
  assert.equal(r.link.send({ t: 'x', s: 'é'.repeat(MAX_LINE / 2) }), false);

  const g = rig();
  await g.link.connect({ kind: 'wifi', address: ' 192.168.1.2 ' });
  assert.deepEqual(g.calls[0][1], { kind: 'wifi', id: '192.168.1.2', address: '192.168.1.2', port: 47821 });
  g.fire('connected', {});
  assert.deepEqual(g.of('connected'), [{ role: 'guest' }]);
});

test('bye gives left once; close() closes once; late native events are ignored', () => {
  const r = rig();
  r.fire('connected', {});
  r.line({ t: 'bye' });
  r.fire('closed', { reason: 'lost' });
  r.line({ t: 'aim' });
  assert.deepEqual(r.of('closed'), [{ reason: 'left' }]);
  assert.equal(r.of('message').length, 0);
  assert.equal(r.count('disconnect'), 1);
  assert.equal(r.running(), false);

  const c = rig();
  c.fire('connected', {});
  c.link.close();
  c.link.close();
  c.fire('closed', { reason: 'left' });
  assert.deepEqual(c.of('closed'), [{ reason: 'left' }]);
  assert.deepEqual(c.calls.map((x) => x[0]).slice(0, 2), ['send', 'disconnect']);
  assert.deepEqual(c.sent(), [{ t: 'bye' }]);

  const n = rig();
  n.fire('connected', {});
  n.fire('closed', { reason: 'error' });
  n.fire('closed', { reason: 'error' });
  assert.deepEqual(n.of('closed'), [{ reason: 'error' }]);
});

test('heartbeat: ping every 2 s, stalled after 6 s and back, lost after 25 s', () => {
  const r = rig();
  r.fire('connected', {});
  r.advance(6000);
  assert.equal(r.sent().filter((m) => m.t === 'ping').length, 3);
  assert.deepEqual(r.of('stalled'), [true]);
  r.line({ t: 'ping' });
  assert.deepEqual(r.of('stalled'), [true, false]);
  r.advance(24000);
  assert.equal(r.of('closed').length, 0);
  r.advance(1000);
  assert.deepEqual(r.of('closed'), [{ reason: 'lost' }]);
  assert.equal(r.count('disconnect'), 1);
});

test('resumed timers give the peer a fresh period', () => {
  const r = rig();
  r.fire('connected', {});
  r.jump(120000);
  assert.equal(r.of('closed').length, 0);
  assert.equal(r.of('stalled').length, 0);
  r.advance(24000);
  assert.equal(r.of('closed').length, 0);
  r.advance(1000);
  assert.equal(r.of('closed').length, 1);
});

test('found is validated; failures carry a known code', async () => {
  const r = rig();
  r.fire('found', { kind: 'wifi', id: 'a', name: 'n'.repeat(50), address: '10.0.0.1', port: 5 });
  r.fire('found', { kind: 'usb', id: 'a' });
  r.fire('found', { kind: 'wifi' });
  r.fire('lost', { id: 'a' });
  r.fire('error', { code: 'weird', message: 'm' });
  assert.equal(r.of('found').length, 1);
  assert.equal(r.of('found')[0].name.length, 20);
  assert.deepEqual(r.of('lost'), [{ id: 'a' }]);
  assert.deepEqual(r.of('error'), [{ code: 'failed', message: 'm' }]);
  r.fail.scan = { code: 'bt-off', message: 'off' };
  await assert.rejects(r.link.scan({ kind: 'bluetooth' }), { code: 'bt-off', message: 'off' });
});

test('Capacitor plugin is adapted: events, payload shapes, unsubscribe', async () => {
  const listeners = {};
  let removed = 0;
  const plugin = {
    addListener: async (evt, cb) => { listeners[evt] = cb; return { remove: () => { removed++; } }; },
    caps: async () => ({ wifi: true, bluetooth: true, deviceName: 'Model' }),
    send: async () => {}, disconnect: async () => {},
  };
  const native = nativeAdapter({ Capacitor: { Plugins: { PeerLink: plugin } } });
  const link = createLink(native);
  const got = [];
  link.on('message', (m) => got.push(m));
  assert.equal((await link.caps()).bluetooth, true);
  listeners.connected({});
  listeners.line({ line: '{"t":"a"}' });
  listeners.line({ data: { line: '{"t":"b"}' } });
  assert.deepEqual(got, [{ t: 'a' }, { t: 'b' }]);
  link.close();
  native.on('lost', () => {})();
  await new Promise((r) => setImmediate(r));
  assert.equal(removed, 1);
  assert.equal(nativeAdapter({}), null);
});

/* ---------------- electron-link.js over real loopback sockets ---------------- */

function freeUdpPort() {
  return new Promise((resolve) => {
    const s = dgram.createSocket('udp4');
    s.bind(0, () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

function peer(options = {}) {
  const events = [];
  const waiters = [];
  const core = createPeerCore({
    tcpPort: 0,
    targets: ['127.0.0.1'],
    interfaces: () => [{ name: 'lo', address: '127.0.0.1', broadcast: null, rank: 0 }],
    beaconMs: 30,
    ...options,
    emit: (name, data) => {
      events.push([name, data]);
      for (const w of [...waiters]) w();
    },
  });
  const next = (name, n = 1) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no '${name}' #${n}`)), 3000);
    const check = () => {
      const all = events.filter((e) => e[0] === name);
      if (all.length < n) return;
      clearTimeout(timer);
      waiters.splice(waiters.indexOf(check), 1);
      resolve(all[n - 1][1]);
    };
    waiters.push(check);
    check();
  });
  return { core, events, next, of: (name) => events.filter((e) => e[0] === name).map((e) => e[1]) };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('discovery: found once, address from the sender, lost after silence', async (t) => {
  const udpPort = await freeUdpPort();
  const host = peer({ udpPort });
  const guest = peer({ udpPort, peerTtlMs: 200 });
  t.after(() => { host.core.destroy(); guest.core.destroy(); });
  await guest.core.scan({ kind: 'wifi' });
  const { port } = await host.core.host({ kind: 'wifi', name: 'Phòng A' });
  const found = await guest.next('found');
  assert.deepEqual({ ...found, id: '' }, { kind: 'wifi', id: '', name: 'Phòng A', address: '127.0.0.1', port });
  await sleep(150);
  assert.equal(guest.of('found').length, 1);
  host.core.stop();
  assert.deepEqual(await guest.next('lost'), { id: found.id });
});

test('lines both ways, second peer turned away, one closed event each, host accepts again', async (t) => {
  const udpPort = await freeUdpPort();
  const host = peer({ udpPort });
  const guest = peer({ udpPort });
  const other = peer({ udpPort });
  t.after(() => { for (const p of [host, guest, other]) p.core.destroy(); });
  const { port } = await host.core.host({ kind: 'wifi', name: 'h' });
  const target = { kind: 'wifi', address: '127.0.0.1', port };
  await guest.core.connect(target);
  await host.next('connected');

  const big = 'é'.repeat(MAX_LINE / 2);
  guest.core.send({ line: 'xin chào' });
  guest.core.send({ line: big });
  assert.equal((await host.next('line', 2)).line, big);
  host.core.send({ line: 'ok' });
  assert.equal((await guest.next('line')).line, 'ok');
  assert.throws(() => guest.core.send({ line: `${big}x` }), { code: 'failed' });
  assert.throws(() => guest.core.send({ line: 'a\nb' }), { code: 'failed' });

  await other.core.connect(target);
  await other.next('closed');
  guest.core.send({ line: 'still here' });
  assert.equal((await host.next('line', 3)).line, 'still here');
  assert.equal(host.of('closed').length, 0);
  assert.equal(host.of('connected').length, 1);

  guest.core.send({ line: 'bye-line' });
  guest.core.disconnect();
  guest.core.disconnect();
  assert.deepEqual(await host.next('closed'), { reason: 'lost' });
  assert.equal(host.of('line').at(-1).line, 'bye-line');
  await sleep(100);
  assert.equal(host.of('closed').length, 1);
  assert.deepEqual(guest.of('closed'), [{ reason: 'left' }]);

  await guest.core.connect(target);
  await host.next('connected', 2);
  host.core.stop(); // stop keeps the connection
  guest.core.send({ line: 'after stop' });
  assert.equal((await host.next('line', 5)).line, 'after stop');
});

test('an over-long line from a hostile peer closes with error', async (t) => {
  const host = peer({ udpPort: await freeUdpPort() });
  t.after(() => host.core.destroy());
  const { port } = await host.core.host({ kind: 'wifi', name: 'h' });
  const raw = net.connect({ host: '127.0.0.1', port });
  raw.on('error', () => {});
  await host.next('connected');
  raw.write('a'.repeat(MAX_LINE + 1));
  assert.deepEqual(await host.next('closed'), { reason: 'error' });
  assert.equal(host.of('line').length, 0);
  raw.destroy();
});

test('connect errors and argument checks', async (t) => {
  const p = peer();
  t.after(() => p.core.destroy());
  const server = net.createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  await new Promise((r) => server.close(r));
  await assert.rejects(p.core.connect({ kind: 'wifi', address: '127.0.0.1', port }), (e) => ['refused', 'timeout'].includes(e.code));
  for (const bad of [{ address: 'example.com', port: 1 }, { address: '255.255.255.255', port: 1 }, { address: '127.0.0.1', port: 0 }, {}]) {
    await assert.rejects(p.core.connect({ kind: 'wifi', ...bad }), { code: 'failed' });
  }
  await assert.rejects(p.core.host({ kind: 'bluetooth' }), { code: 'failed' });
  assert.throws(() => p.core.send({ line: 'x' }), { code: 'failed' });
  const pending = p.core.connect({ kind: 'wifi', address: '127.0.0.1', port });
  p.core.disconnect();
  await assert.rejects(pending);
  assert.equal(p.events.length, 0);
  assert.equal(p.core.caps().deviceName, 'Máy tính');
});

test('a taken TCP port falls back to a free one', async (t) => {
  const blocker = net.createServer();
  await new Promise((r) => blocker.listen(0, '0.0.0.0', r));
  const taken = blocker.address().port;
  const host = peer({ tcpPort: taken, udpPort: await freeUdpPort() });
  t.after(() => { host.core.destroy(); blocker.close(); });
  const { port } = await host.core.host({ kind: 'wifi', name: 'h' });
  assert.notEqual(port, taken);
});

test('IPC wrapper: only the local page may call, only known methods', async () => {
  let handler;
  const listeners = {};
  const contents = { isDestroyed: () => false, send() {}, on: (e, f) => { listeners[e] = f; } };
  const ipc = { removeHandler() {}, handle: (_c, f) => { handler = f; } };
  const core = attachPeerLink(ipc, { webContents: contents, on() {} });
  const ok = { sender: contents, senderFrame: { url: 'file:///x/index.html' } };
  assert.equal((await handler(ok, 'caps')).value.wifi, true);
  assert.equal((await handler(ok, 'destroy')).ok, false);
  assert.equal((await handler(ok, 'toString')).ok, false);
  assert.equal((await handler({ sender: contents, senderFrame: { url: 'https://x' } }, 'caps')).code, 'permission');
  listeners['did-start-navigation']({ isMainFrame: true, isSameDocument: false });
  core.destroy();
});

test('framer, beacon parsing and interface order', () => {
  const lines = [];
  const push = createFramer((l) => lines.push(l));
  const bytes = Buffer.from('a\nbé\nc');
  for (const b of bytes) assert.equal(push(Buffer.from([b])), true);
  assert.deepEqual(lines, ['a', 'bé']);
  const beacon = (o) => parseBeacon(Buffer.from(JSON.stringify({ app: 'billiard-trainer', v: 1, id: 'i', name: 'n', port: 5, ...o })));
  assert.deepEqual(beacon({}), { id: 'i', name: 'n', port: 5 });
  for (const bad of [{ app: 'x' }, { v: 2 }, { id: 3 }, { port: 0 }, { port: 1.5 }]) assert.equal(beacon(bad), null);
  assert.equal(parseBeacon(Buffer.from('{')), null);
  const v4 = (address, mac = 'aa:bb:cc:00:00:01') => [{ family: 'IPv4', address, netmask: '255.255.255.0', mac, internal: false }];
  const order = ipv4Interfaces({
    'vEthernet (WSL)': v4('172.20.0.1'), 'Wi-Fi': v4('192.168.1.7'), 'Ethernet 3': v4('169.254.1.1'),
    'Ethernet 2': v4('192.168.56.1'), Public: v4('8.8.4.4'),
  });
  assert.deepEqual(order.map((i) => i.name), ['Wi-Fi', 'Public', 'vEthernet (WSL)', 'Ethernet 2', 'Ethernet 3']);
  assert.equal(order[0].broadcast, '192.168.1.255');
});

test('the beacon also goes to each address of the /24, without the own one', () => {
  const all = neighbours('192.168.1.7');
  assert.equal(all.length, 253);
  assert.ok(!all.includes('192.168.1.7'));
  assert.deepEqual([all[0], all.at(-1)], ['192.168.1.1', '192.168.1.254']);
});
