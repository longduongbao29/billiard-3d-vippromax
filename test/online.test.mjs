import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createLobby, cleanName, parseAddress, parsePort, parsePeer, parseLobby, parseStart,
  errorText, unavailableReason, DEFAULT_PORT,
} from '../src/online.js';
import { createRack } from '../src/physics.js';
import { createLink } from '../src/link.js';

const rack = (g) => createRack(g).map((b) => ({ id: b.id, x: b.pos.x, z: b.pos.z }));
const tick = async (n = 30) => { for (let i = 0; i < n; i++) await null; };

// Fake of src/link.js. Deliveries are queued as microtasks, like real events: never inside send().
function fakeNet(caps = { wifi: true, bluetooth: false, deviceName: 'Máy' }) {
  const links = [];
  return () => {
    const ev = new Map();
    const l = {
      calls: [], sent: [], peer: null, hosting: false, connected: false, fail: {},
      on: (e, f) => { if (!ev.has(e)) ev.set(e, new Set()); ev.get(e).add(f); },
      off: (e, f) => { ev.get(e)?.delete(f); },
      emit: (e, v) => { for (const f of [...(ev.get(e) || [])]) f(v); },
      listeners: () => [...ev.values()].reduce((n, s) => n + s.size, 0),
      caps: async () => caps,
      async host(o) { l.calls.push(['host', o]); if (l.fail.host) throw { code: l.fail.host }; l.hosting = true; return { addresses: ['192.168.1.9'], port: 47821 }; },
      async scan(o) { l.calls.push(['scan', o]); if (l.fail.scan) throw { code: l.fail.scan }; },
      async stop() { l.calls.push(['stop']); l.hosting = false; },
      async connect(p) {
        l.calls.push(['connect', p]);
        if (l.fail.connect) throw { code: l.fail.connect };
        const host = links.find((x) => x !== l && x.hosting);
        if (!host) return;                 // hangs: the lobby's own time limit has to end it
        l.peer = host; host.peer = l; l.connected = host.connected = true;
        queueMicrotask(() => host.emit('connected', { role: 'host' }));
        queueMicrotask(() => l.emit('connected', { role: 'guest' }));
      },
      send(obj) {
        if (!l.connected) return false;
        l.sent.push(obj);
        const to = l.peer;
        const line = JSON.stringify(obj);
        queueMicrotask(() => { if (to.peer === l) to.emit('message', JSON.parse(line)); });
        return true;
      },
      close() {
        l.calls.push(['close']);
        const to = l.peer;
        l.peer = null; l.connected = false;
        if (to && to.peer === l) queueMicrotask(() => { if (to.peer !== l) return; to.peer = null; to.connected = false; to.emit('closed', { reason: 'left' }); });
      },
    };
    links.push(l);
    return l;
  };
}

function side(make, name) {
  const link = make();
  const timers = new Map();
  let id = 0;
  const starts = [];
  const lobby = createLobby(link, {
    onStart: (o) => starts.push(o),
    getName: () => name,
    setName: () => {},
    setTimeout: (f, ms) => { timers.set(++id, { f, ms }); return id; },
    clearTimeout: (t) => { timers.delete(t); },
  });
  const fire = async (ms) => { for (const [k, t] of [...timers]) if (t.ms === ms) { timers.delete(k); t.f(); } await tick(); };
  return { link, lobby, s: lobby.state, starts, fire };
}

async function pair(caps) {
  const make = fakeNet(caps);
  const h = side(make, 'An'), g = side(make, 'Bình');
  h.lobby.open(); g.lobby.open(); await tick();
  return { h, g };
}
async function connected() {
  const { h, g } = await pair();
  h.lobby.host(); g.lobby.search(); await tick();
  g.link.emit('found', { kind: 'wifi', id: 'x', name: 'An', address: '192.168.1.9', port: 47821 });
  g.lobby.connectRoom('x'); await tick();
  return { h, g };
}
async function inRoom() {
  const p = await connected();
  p.h.lobby.accept(); await tick();
  return p;
}

test('two lobbies go through the whole flow and start the same match', async () => {
  const { h, g } = await connected();
  assert.equal(h.s.phase, 'request');
  assert.equal(h.s.peerName, 'Bình');
  assert.equal(g.s.phase, 'waiting');
  assert.equal(g.s.peerName, 'An');
  h.lobby.accept(); await tick();
  assert.deepEqual([h.s.phase, g.s.phase], ['room', 'room']);
  h.lobby.setGame('9ball'); h.lobby.setBreaker(1); await tick();
  assert.deepEqual([g.s.game, g.s.breaker], ['9ball', 1]);
  h.lobby.start(); h.lobby.start(); await tick();
  assert.equal(h.starts.length, 1);
  assert.equal(g.starts.length, 1);
  const [a, b] = [h.starts[0], g.starts[0]];
  assert.deepEqual([a.me, b.me], [0, 1]);
  assert.deepEqual(a.names, ['An', 'Bình']);
  assert.deepEqual(b.names, ['An', 'Bình']);
  assert.deepEqual([b.game, b.breaker], ['9ball', 1]);
  assert.deepEqual(a.balls, b.balls);
  assert.equal(b.balls.length, 10);
  assert.equal(a.link, h.link);
  assert.equal(h.link.sent.filter((m) => m.t === 'start').length, 1);
  assert.equal(h.link.listeners() + g.link.listeners(), 0, 'the match owns the link now');
  h.lobby.close({ keepLink: true }); g.lobby.close({ keepLink: true }); await tick();
  assert.ok(h.link.connected && g.link.connected);
  assert.ok(!h.link.calls.some((c) => c[0] === 'close'));
});

test('refusing sends the guest back to searching and keeps hosting', async () => {
  const { h, g } = await connected();
  h.lobby.reject(); h.lobby.reject(); h.lobby.accept(); await tick();
  assert.equal(h.s.phase, 'hosting');
  assert.equal(g.s.phase, 'searching');
  assert.match(g.s.notice, /An đã từ chối/);
  await h.fire(200);
  assert.ok(h.link.hosting && !h.link.connected);
});

test('the peer leaving at each step gives a message and a usable screen', async () => {
  let p = await connected();
  p.g.lobby.back(); await tick();
  assert.equal(p.g.s.phase, 'searching');
  assert.equal(p.h.s.phase, 'hosting');
  assert.match(p.h.s.notice, /Bình đã rời/);
  assert.ok(p.h.link.hosting);

  p = await inRoom();
  p.h.lobby.back(); await p.h.fire(200);
  assert.equal(p.g.s.phase, 'searching');
  assert.match(p.g.s.notice, /An đã rời/);
  assert.equal(p.h.s.phase, 'hosting');

  p = await inRoom();
  p.g.link.emit('closed', { reason: 'lost' });
  await tick();
  assert.match(p.g.s.notice, /Mất kết nối/);
});

test('back goes one step up and is false only on the first screen; everything is cleaned up', async () => {
  const { h, g } = await pair();
  assert.equal(h.lobby.back(), false);
  g.lobby.search(); g.lobby.manual(); await tick();
  assert.equal(g.lobby.back(), true);
  assert.equal(g.s.phase, 'searching');
  assert.equal(g.lobby.back(), true);
  assert.equal(g.s.phase, 'start');
  assert.equal(g.lobby.back(), false);
  await tick();
  assert.equal(g.link.calls.at(-1)[0], 'stop');
  h.lobby.host(); h.lobby.close(); await tick();
  assert.equal(h.link.hosting, false);
  assert.equal(h.link.listeners(), 0);
  assert.equal(h.lobby.isOpen(), false);
  assert.equal(h.lobby.back(), false);
});

test('pressing twice and cancelling at once leaves nothing running', async () => {
  const { h } = await pair();
  h.lobby.host(); h.lobby.host(); h.lobby.search();
  h.lobby.back(); await tick();
  assert.equal(h.s.phase, 'start');
  assert.equal(h.link.hosting, false);
  assert.ok(h.link.calls.filter((c) => c[0] === 'host').length <= 1);
});

test('a late found or connected after cancel does nothing harmful', async () => {
  const { h, g } = await pair();
  g.lobby.search(); g.lobby.back(); await tick();
  g.link.emit('found', { kind: 'wifi', id: 'x', name: 'n', address: '1.2.3.4' });
  assert.equal(g.s.rooms.length, 0);
  g.link.emit('connected', { role: 'guest' }); await tick();
  assert.equal(g.s.phase, 'start');
  assert.equal(g.link.calls.at(-1)[0], 'close');

  g.lobby.search(); g.lobby.manual();
  assert.equal(g.lobby.connectAddress('10.0.0.2', ''), true);   // nobody is hosting: hangs
  await tick();
  g.lobby.back(); await tick();
  assert.equal(g.s.phase, 'searching');
  g.link.emit('closed', { reason: 'left' });
  g.link.emit('connected', { role: 'guest' }); await tick();
  assert.equal(g.s.phase, 'searching');
  h.lobby.host(); await tick();
  h.link.emit('connected', { role: 'guest' }); await tick();
  assert.equal(h.s.phase, 'hosting');
});

test('connect failures and time limits end on an error screen that can be retried', async () => {
  const { g } = await pair();
  g.lobby.search(); g.lobby.manual();
  g.link.fail.connect = 'refused';
  g.lobby.connectAddress('10.0.0.2'); await tick();
  assert.equal(g.s.phase, 'error');
  assert.equal(g.s.error.code, 'refused');
  delete g.link.fail.connect;
  g.lobby.retry(); g.lobby.retry(); await tick();
  assert.equal(g.s.phase, 'connecting');
  await g.fire(15000);
  assert.equal(g.s.error.code, 'timeout');
  assert.equal(g.lobby.back(), true);
  assert.equal(g.s.phase, 'searching');
});

test('host errors, rejected calls and error events', async () => {
  const { h, g } = await pair();
  h.link.fail.host = 'no-network';
  h.lobby.host(); await tick();
  assert.equal(h.s.error.code, 'no-network');
  h.lobby.back();
  assert.equal(h.s.phase, 'start');
  g.lobby.search(); await tick();
  g.link.emit('error', { code: 'permission', message: '<img src=x>' });
  assert.equal(g.s.error.code, 'permission');
  assert.doesNotMatch(g.s.error.text, /<img/);
  g.link.emit('error', { code: 'failed' });
  assert.equal(g.s.error.code, 'permission', 'the first error stays');
});

test('the host ignores accept, lobby and start from the guest; wrong order is harmless', async () => {
  const { h, g } = await connected();
  const balls = rack('8ball');
  g.link.send({ t: 'accept', name: 'x' });
  g.link.send({ t: 'lobby', game: '9ball', breaker: 1 });
  g.link.send({ t: 'start', game: '8ball', breaker: 0, balls });
  g.link.send({ t: 'hello', v: 1, name: 'Đổi tên' });
  await tick();
  assert.equal(h.s.phase, 'request');
  assert.equal(h.s.peerName, 'Bình');
  assert.equal(h.starts.length, 0);
  // the guest cannot be started before being accepted
  h.link.send({ t: 'start', game: '8ball', breaker: 0, balls });
  h.link.send({ t: 'lobby', game: '9ball', breaker: 1 });
  for (const m of [null, 5, 'x', [], { t: 'nope' }]) h.link.send(m);
  await tick();
  assert.equal(g.s.phase, 'waiting');
  assert.equal(g.s.game, '8ball');
  g.lobby.setGame('9ball'); g.lobby.start(); g.lobby.accept(); g.lobby.reject();
  assert.equal(g.s.phase, 'waiting');
});

test('a hostile host cannot start a broken match or slip in a long name', async () => {
  const { h, g } = await inRoom();
  h.link.send({ t: 'lobby', game: 'chess', breaker: 7 }); await tick();
  assert.deepEqual([g.s.game, g.s.breaker], ['8ball', 0]);
  h.link.send({ t: 'start', game: '8ball', breaker: 0, balls: rack('9ball') }); await tick();
  assert.equal(g.starts.length, 0);
  assert.equal(g.s.phase, 'error');
  assert.equal(g.s.error.code, 'data');
  assert.equal(h.s.phase, 'hosting');

  const q = await connected();
  q.h.link.send({ t: 'accept', name: `  <b>${'x'.repeat(5000)}` }); await tick();
  assert.equal(q.g.s.peerName, `<b>${'x'.repeat(17)}`);
});

test('a different protocol version says to update, on both sides', async () => {
  const { h, g } = await pair();
  h.lobby.host(); g.lobby.search(); g.lobby.manual(); await tick();
  const send = g.link.send;
  g.link.send = (m) => send(m.t === 'hello' ? { ...m, v: 2 } : m);
  g.lobby.connectAddress('10.0.0.2'); await tick();
  assert.equal(h.s.error.code, 'version');
  assert.match(h.s.error.text, /Cập nhật/);
});

test('a silent visitor does not end the room; stalled blocks start', async () => {
  const { h } = await pair();
  h.lobby.host(); await tick();
  h.link.emit('connected', { role: 'host' }); await tick();
  assert.equal(h.s.phase, 'pairing');
  await h.fire(10000);
  await h.fire(200);
  assert.equal(h.s.phase, 'hosting');
  assert.match(h.s.notice, /không trả lời/);

  const p = await inRoom();
  p.h.link.emit('stalled', true);
  p.h.lobby.start();
  assert.equal(p.h.starts.length, 0);
  p.h.link.emit('stalled', false);
  p.h.lobby.start();
  assert.equal(p.h.starts.length, 1);
});

test('found rooms are cleaned, updated, lost and capped', async () => {
  const { g } = await pair();
  g.lobby.search(); await tick();
  g.link.emit('found', { kind: 'wifi', id: 'a', name: '\u202eA\n\nB', address: '1.2.3.4', port: 'x' });
  assert.deepEqual(g.s.rooms, [{ kind: 'wifi', id: 'a', name: 'A B', address: '1.2.3.4', port: DEFAULT_PORT }]);
  g.link.emit('found', { kind: 'wifi', id: 'a', name: 'C', address: '1.2.3.4' });
  assert.equal(g.s.rooms.length, 1);
  assert.equal(g.s.rooms[0].name, 'C');
  g.link.emit('lost', { id: 'a' });
  assert.equal(g.s.rooms.length, 0);
  for (let i = 0; i < 100; i++) g.link.emit('found', { kind: 'wifi', id: `r${i}`, address: '1.2.3.4' });
  assert.equal(g.s.rooms.length, 24);
});

test('an unavailable kind cannot be chosen or used', async () => {
  const { h } = await pair();
  h.lobby.setKind('bluetooth');
  assert.equal(h.s.kind, 'wifi');
  const bt = await pair({ wifi: false, bluetooth: true });
  assert.equal(bt.h.s.kind, 'bluetooth');
  const none = await pair({ wifi: false, bluetooth: false });
  none.h.lobby.host(); none.h.lobby.search();
  assert.equal(none.h.s.phase, 'start');
});

test('names', () => {
  assert.equal(cleanName('  Long   Dương  '), 'Long Dương');
  assert.equal(cleanName('a'.repeat(50)).length, 20);
  assert.equal(Array.from(cleanName('🎱'.repeat(50))).length, 20);
  assert.equal(cleanName('\u0000\u202e\u200b', 'Khách'), 'Khách');
  for (const bad of [null, undefined, 5, {}, []]) assert.equal(cleanName(bad, 'x'), 'x');
});

test('addresses', () => {
  assert.deepEqual(parseAddress(' 192.168.1.5 '), { address: '192.168.1.5', port: DEFAULT_PORT });
  assert.deepEqual(parseAddress('192.168.1.5:5000'), { address: '192.168.1.5', port: 5000 });
  assert.deepEqual(parseAddress('192,168,001,005', '80'), { address: '192.168.1.5', port: 80 });
  for (const bad of ['', 'abc', '1.2.3', '1.2.3.4.5', '256.1.1.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '1.2.3.4:', '1.2.3.4:0', '1.2.3.4:70000', '1.2.3.4:1:2', 'fe80::1', '-1.2.3.4']) {
    assert.equal(parseAddress(bad), null, bad);
  }
  assert.equal(parseAddress('1.2.3.4', 'abc'), null);
  assert.equal(parseAddress(null), null);
  assert.equal(parsePort(''), DEFAULT_PORT);
  assert.equal(parsePort('65536'), null);
});

test('peer, lobby and start validation reject hostile input', () => {
  for (const bad of [null, {}, { kind: 'bluetooth', id: 'a' }, { kind: 'wifi', id: '', address: '1' }, { kind: 'wifi', id: 'a' }, { kind: 'wifi', id: 'a'.repeat(200), address: '1' }]) {
    assert.equal(parsePeer(bad, 'wifi'), null);
  }
  for (const bad of [null, { game: '8ball' }, { game: '8ball', breaker: '0' }, { game: 'free', breaker: 0 }]) assert.equal(parseLobby(bad), null);
  for (const g of ['8ball', '9ball']) assert.ok(parseStart({ game: g, breaker: 0, balls: rack(g) }));
  const good = rack('8ball');
  const edit = (f) => { const balls = structuredClone(good); f(balls); return parseStart({ game: '8ball', breaker: 0, balls }); };
  assert.equal(edit((b) => b.pop()), null);
  assert.equal(edit((b) => { b[1].id = b[2].id; }), null);
  assert.equal(edit((b) => { b[1].id = 16; }), null);
  assert.equal(edit((b) => { b[1].id = 1.5; }), null);
  assert.equal(edit((b) => { b[0].x = NaN; }), null);
  assert.equal(edit((b) => { b[0].x = '0'; }), null);
  assert.equal(edit((b) => { b[0].x = 5; }), null);
  assert.equal(edit((b) => { b[0].z = -0.7; }), null);
  assert.equal(edit((b) => { b[0].x = b[1].x; b[0].z = b[1].z; }), null);
  assert.equal(edit((b) => { b[0] = null; }), null);
  assert.equal(parseStart({ game: '8ball', breaker: 0, balls: 'x' }), null);
  assert.deepEqual(Object.keys(edit((b) => { b[0].evil = 1; }).balls[0]), ['id', 'x', 'z']);
});

test('every error code has its own sentence; unknown codes fall back', () => {
  const codes = ['permission', 'bt-off', 'no-network', 'refused', 'timeout', 'failed'];
  assert.equal(new Set(codes.map((c) => errorText(c, 'wifi'))).size, codes.length);
  assert.equal(errorText('__proto__'), errorText('failed'));
  assert.equal(errorText(undefined), errorText('failed'));
  assert.match(unavailableReason('bluetooth', { wifi: true, bluetooth: false }, false), /2 điện thoại Android/);
  assert.equal(unavailableReason('wifi', { wifi: true }, false), '');
});

test('the whole flow also works through the real link.js on fake native wires', async () => {
  const natives = [];
  const native = () => {
    const ev = {};
    const n = {
      peer: null, hosting: false,
      on: (e, f) => { ev[e] = f; },
      emit: (e, v) => queueMicrotask(() => ev[e]?.(v)),
      caps: async () => ({ wifi: true, bluetooth: false, deviceName: 'Máy' }),
      host: async () => { n.hosting = true; return { addresses: ['10.0.0.1'], port: 47821 }; },
      scan: async () => {},
      stop: async () => { n.hosting = false; },
      connect: async () => {
        const h = natives.find((x) => x !== n && x.hosting);
        n.peer = h; h.peer = n;
        h.emit('connected', {}); n.emit('connected', {});
      },
      send: async ({ line }) => { n.peer?.emit('line', { line }); },
      disconnect: async () => { const p = n.peer; n.peer = null; if (p?.peer === n) { p.peer = null; p.emit('closed', { reason: 'lost' }); } },
    };
    natives.push(n);
    return n;
  };
  const clock = { setInterval: () => 0, clearInterval: () => {} };
  const one = (name) => {
    const link = createLink(native(), clock);
    const starts = [];
    const lobby = createLobby(link, { onStart: (o) => starts.push(o), getName: () => name, setTimeout: () => 0, clearTimeout: () => {} });
    lobby.open();
    return { link, lobby, s: lobby.state, starts };
  };
  const h = one('An'), g = one('Bình');
  const settle = () => new Promise((r) => setImmediate(r));
  await settle();
  h.lobby.host(); g.lobby.search(); g.lobby.manual(); await settle();
  g.lobby.connectAddress('10.0.0.1'); await settle();
  assert.deepEqual([h.s.phase, g.s.phase], ['request', 'waiting']);
  h.lobby.accept(); await settle();
  // leaving closes the other side through link.js's own bye
  g.lobby.back(); await settle();
  assert.match(h.s.notice, /Bình đã rời/);
  await settle();
  g.lobby.manual(); g.lobby.connectAddress('10.0.0.1'); await settle();
  h.lobby.accept(); await settle();
  h.lobby.start(); await settle();
  assert.deepEqual([h.starts.length, g.starts.length], [1, 1]);
  assert.ok(h.link.connected && g.link.connected);
});
