// Pairing lobby for a match between two devices (docs/CONTRACT.md, Round 8).
// Two layers: createLobby() is the DOM-free state machine (tested with fake links), createOnline() draws it.
import { icon } from './icons.js';
import { createRack, TABLE, BALL_R } from './physics.js';

export const VERSION = 1;
export const DEFAULT_PORT = 47821;
const NAME_MAX = 20;
const ROOMS_MAX = 24;                       // a hostile network must not be able to grow the list without end
const HELLO_MS = 10000, OP_MS = 8000, DROP_MS = 200;
const CONNECT_MS = { wifi: 15000, bluetooth: 45000 };   // Bluetooth waits for the system pairing dialog
const GAMES = ['8ball', '9ball', '3cushion'];

// ------------------------------------------------------------------ pure: everything from the peer is untrusted
export function cleanName(s, fallback = '') {
  if (typeof s !== 'string') return fallback;
  // control and bidi-override characters could disguise a name or break the line
  const t = s.slice(0, 200).replace(/[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, ' ')
    .replace(/\s+/g, ' ').trim();
  return Array.from(t).slice(0, NAME_MAX).join('').trim() || fallback;
}

export function parsePort(s) {
  const t = String(s ?? '').trim();
  if (!t) return DEFAULT_PORT;
  if (!/^\d{1,5}$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= 65535 ? n : null;
}

// Accepts "a.b.c.d" or "a.b.c.d:port" (a comma works as a dot: Vietnamese number pads). null = not usable.
export function parseAddress(ipText, portText = '') {
  if (typeof ipText !== 'string') return null;
  let t = ipText.trim().replace(/,/g, '.');
  let inline = null;
  const c = t.indexOf(':');
  if (c >= 0) { inline = t.slice(c + 1); t = t.slice(0, c).trim(); if (!inline.trim()) return null; }
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(t);
  if (!m) return null;
  const o = m.slice(1).map(Number);
  // 0.x, multicast and broadcast are never another phone
  if (o.some((n) => n > 255) || o[0] === 0 || o[0] >= 224) return null;
  const port = parsePort(inline ?? portText);
  return port == null ? null : { address: o.join('.'), port };
}

export function parsePeer(p, kind) {
  if (!p || typeof p !== 'object' || p.kind !== kind) return null;
  if (typeof p.id !== 'string' || !p.id || p.id.length > 100) return null;
  const address = typeof p.address === 'string' ? p.address.slice(0, 64) : '';
  const port = Number.isInteger(p.port) && p.port > 0 && p.port <= 65535 ? p.port : DEFAULT_PORT;
  if (kind === 'wifi' && !address) return null;
  return { kind, id: p.id, name: cleanName(p.name, 'Phòng không tên'), address, port };
}

export function parseLobby(m) {
  return m && GAMES.includes(m.game) && (m.breaker === 0 || m.breaker === 1) ? { game: m.game, breaker: m.breaker } : null;
}

// Both tables must be the same table: exactly the balls of the game, on the cloth, not inside one another.
export function parseStart(m) {
  const lobby = parseLobby(m);
  if (!lobby || !Array.isArray(m.balls)) return null;
  const n = { '8ball': 16, '9ball': 10, '3cushion': 3 }[lobby.game];
  if (m.balls.length !== n) return null;
  const maxX = TABLE.L / 2 - BALL_R + 0.001, maxZ = TABLE.W / 2 - BALL_R + 0.001, min = 2 * BALL_R - 0.001;
  const balls = [], seen = new Set();
  for (const b of m.balls) {
    if (!b || !Number.isInteger(b.id) || b.id < 0 || b.id >= n || seen.has(b.id)) return null;
    if (!Number.isFinite(b.x) || !Number.isFinite(b.z) || Math.abs(b.x) > maxX || Math.abs(b.z) > maxZ) return null;
    if (balls.some((o) => Math.hypot(o.x - b.x, o.z - b.z) < min)) return null;
    seen.add(b.id);
    balls.push({ id: b.id, x: b.x, z: b.z });
  }
  return { ...lobby, balls };
}

const ERRORS = {
  permission: 'Chưa được cấp quyền. Mở Cài đặt của máy, chọn Billiard 3D VipProMax, bật quyền (iPhone: Mạng cục bộ) rồi thử lại.',
  'bt-off': 'Bluetooth đang tắt. Bật Bluetooth trên cả hai máy rồi thử lại.',
  'no-network': 'Máy chưa vào mạng Wi-Fi. Nối hai máy cùng một Wi-Fi, hoặc bật điểm phát sóng trên một máy rồi cho máy kia nối vào.',
  refused: 'Máy kia không nhận kết nối: phòng đã đóng hoặc đang có người. Nhờ bạn bấm Tạo phòng lại rồi thử lại.',
  timeout: 'Không thấy máy kia trả lời. Kiểm tra hai máy cùng một mạng, IP gõ đúng, và tường lửa cho phép ứng dụng.',
  failed: 'Kết nối không thành công. Kiểm tra mạng rồi thử lại.',
  version: 'Hai máy đang chạy hai phiên bản khác nhau. Cập nhật ứng dụng trên cả hai máy rồi thử lại.',
  data: 'Máy kia gửi dữ liệu trận không hợp lệ. Cập nhật ứng dụng trên cả hai máy rồi thử lại.',
};
export const errorText = (code, kind) => {
  if (code === 'permission' && kind === 'bluetooth') return 'Chưa được cấp quyền Bluetooth. Mở Cài đặt của máy → Ứng dụng → Billiard 3D VipProMax → Quyền, bật "Thiết bị ở gần" rồi thử lại.';
  if (code === 'timeout' && kind === 'bluetooth') return 'Không thấy máy kia trả lời. Để hai máy gần nhau, bấm Đồng ý khi máy hỏi ghép đôi, rồi thử lại.';
  if (code === 'failed' && kind === 'bluetooth') return 'Kết nối không thành công. Kiểm tra Bluetooth đã bật trên cả hai máy rồi thử lại.';
  return Object.hasOwn(ERRORS, code) ? ERRORS[code] : ERRORS.failed;
};

export function unavailableReason(kind, caps, android) {
  if (!caps) return 'Đang kiểm tra…';
  if (caps[kind]) return '';
  if (!caps.wifi && !caps.bluetooth && !android) return 'Bản này không đấu được giữa hai máy';
  if (kind === 'bluetooth') return android ? 'Máy này không dùng được Bluetooth' : 'Bluetooth chỉ dùng được giữa 2 điện thoại Android';
  return 'Máy này không dùng được Wi-Fi';
}

// ------------------------------------------------------------------ state machine
const CONNECTED = new Set(['pairing', 'request', 'waiting', 'room']);

export function createLobby(link, hooks = {}) {
  const set = hooks.setTimeout || ((f, ms) => setTimeout(f, ms));
  const clear = hooks.clearTimeout || ((t) => clearTimeout(t));
  const s = {
    phase: 'start', kind: 'wifi', caps: null, name: '', role: null, peerName: '', rooms: [], host: null,
    game: '8ball', breaker: 0, notice: '', stalled: false, error: null,
  };
  let open = false;
  let run = 0;             // bumped on every phase change: late answers of an older step are dropped
  let timer = null;
  let drop = null;         // a delayed link.close() that must still happen if the user leaves first
  let target = null;       // last peer we tried, for "Thử lại"
  let queue = Promise.resolve();
  let greeted = false;     // one hello per connection

  const emit = () => { if (open) hooks.onChange?.(s); };
  const myName = () => cleanName(s.name, cleanName(s.caps?.deviceName, 'Người chơi'));

  // host / scan / stop run one after another, so a cancel can never be overtaken by the step it cancels
  function op(fn) {
    const p = queue.then(() => {
      let t;
      return Promise.race([
        new Promise((res) => res(fn())),
        new Promise((_, rej) => { t = set(() => rej(Object.assign(new Error('timeout'), { code: 'timeout' })), OP_MS); }),
      ]).finally(() => clear(t));
    });
    queue = p.catch(() => {});
    return p;
  }
  const stop = () => { op(() => link.stop()).catch(() => {}); };
  const hangUp = () => { try { Promise.resolve(link.close()).catch(() => {}); } catch { /* already gone */ } };
  const flushDrop = () => { if (!drop) return; clear(drop.t); drop = null; hangUp(); };
  const send = (o) => { try { return link.send(o) !== false; } catch { return false; } };

  function go(phase, extra) {
    run++;
    clear(timer);
    timer = null;
    s.phase = phase;
    s.notice = '';
    s.stalled = false;
    s.error = null;
    Object.assign(s, extra);
    emit();
  }

  function fail(code, from) {
    const was = s.phase;
    const c = typeof code === 'string' && Object.hasOwn(ERRORS, code) ? code : 'failed';
    go('error', { error: { code: c, text: errorText(c, s.kind), from } });
    // connected state is already set aside, so a synchronous 'closed' from here is ignored
    if (CONNECTED.has(was) || was === 'connecting') hangUp();
    if (was === 'hosting' || was === 'searching' || was === 'manual') stop();
  }

  function home(extra) {
    s.role = null;
    s.rooms = [];
    s.host = null;
    s.peerName = '';
    go('start', extra);
  }

  function startHost(notice = '') {
    s.role = 'host';
    s.host = null;
    s.peerName = '';
    stop();
    go('hosting', { notice });
    const id = run;
    const kind = s.kind;
    op(() => (id === run && !drop ? link.host({ kind, name: myName() }) : undefined)).then((info) => {
      if (id !== run || !info) return;
      s.host = {
        addresses: Array.isArray(info.addresses) ? info.addresses.filter((a) => typeof a === 'string' && a).slice(0, 3) : [],
        port: info.port > 0 ? info.port : DEFAULT_PORT,
      };
      emit();
    }, (e) => { if (id === run) fail(e?.code, 'host'); });
  }

  function startSearch(notice = '') {
    s.role = 'guest';
    s.rooms = [];
    s.peerName = '';
    stop();
    go('searching', { notice });
    const id = run;
    const kind = s.kind;
    // manual entry keeps the same scan running, so only leaving both screens invalidates it
    const live = () => id === run || (open && s.phase === 'manual');
    op(() => (live() ? link.scan({ kind }) : undefined)).catch((e) => { if (live()) fail(e?.code, 'search'); });
  }

  function connectTo(peer) {
    target = peer;
    s.role = 'guest';
    stop();
    go('connecting', { peerName: peer.name || '' });
    const id = run;
    timer = set(() => { if (id === run) fail('timeout', 'connect'); }, CONNECT_MS[peer.kind]);
    queue.then(() => {
      if (id !== run) return;
      const { kind, address, port } = peer;
      new Promise((res) => res(link.connect({ kind, id: peer.id, address, port })))
        .catch((e) => { if (id === run) fail(e?.code, 'connect'); });
    });
  }

  // the other side left, or we dropped it: go back to waiting for players
  function lostPeer(text) {
    if (s.role === 'host') startHost(text);
    else startSearch(text);
  }

  // ---------------------------------------------------------------- link events
  const onFound = (p) => {
    if (s.phase !== 'searching' && s.phase !== 'manual') return;
    const peer = parsePeer(p, s.kind);
    if (!peer) return;
    const i = s.rooms.findIndex((r) => r.id === peer.id);
    if (i >= 0) {
      const o = s.rooms[i];
      if (o.name === peer.name && o.address === peer.address && o.port === peer.port) return;
      s.rooms = s.rooms.map((r, j) => (j === i ? peer : r));
    } else if (s.rooms.length < ROOMS_MAX) s.rooms = [...s.rooms, peer];
    else return;
    emit();
  };
  const onLost = (p) => {
    const n = s.rooms.filter((r) => r.id !== p?.id);
    if (n.length === s.rooms.length) return;
    s.rooms = n;
    emit();
  };
  const onConnected = (c) => {
    const role = c?.role;
    if (s.phase === 'hosting' && role !== 'guest' && !drop) {
      stop();
      go('pairing');
    } else if (s.phase === 'connecting' && role !== 'host') {
      go('waiting', { peerName: s.peerName });
    } else {
      // late answer to something the user already cancelled
      if (!CONNECTED.has(s.phase) && s.phase !== 'started') { hangUp(); if (s.phase === 'hosting') startHost(); }
      return;
    }
    const id = run;
    // a silent or foreign program must not end the host's room
    timer = set(() => {
      if (id !== run) return;
      if (s.role === 'host') startHostAfterDrop('Máy vừa vào không trả lời. Đang chờ lại.');
      else fail('timeout', 'connect');
    }, HELLO_MS);
    greeted = false;
    send({ t: 'hello', v: VERSION, name: myName() });
  };

  const onMessage = (m) => {
    if (!CONNECTED.has(s.phase) || !m || typeof m !== 'object') return;
    const host = s.role === 'host';
    if (m.t === 'hello') {
      if (greeted) return;
      if (m.v !== VERSION) { fail('version', host ? 'host' : 'connect'); return; }
      greeted = true;
      if (host) {
        if (s.phase === 'pairing') go('request', { peerName: cleanName(m.name, 'Khách') });
      } else if (s.phase === 'waiting') {
        clear(timer);      // from here a person has to answer: no time limit
        s.peerName = cleanName(m.name, 'Chủ phòng');
        emit();
      }
      return;
    }
    if (host) return;      // only the host drives the lobby
    if (m.t === 'accept' && s.phase === 'waiting') go('room', { peerName: cleanName(m.name, s.peerName || 'Chủ phòng') });
    else if (m.t === 'reject' && s.phase === 'waiting') {
      const who = s.peerName || 'Chủ phòng';
      startSearch(`${who} đã từ chối lời mời.`);
      hangUp();
    } else if (m.t === 'lobby' && s.phase === 'room') {
      const l = parseLobby(m);
      if (l) { Object.assign(s, l); emit(); }
    } else if (m.t === 'start' && s.phase === 'room') {
      const d = parseStart(m);
      if (d) begin(d);
      else fail('data', 'connect');
    }
  };
  const onStalled = (v) => {
    if (!CONNECTED.has(s.phase)) return;
    s.stalled = !!v;
    emit();
  };
  const onClosed = (c) => {
    if (!CONNECTED.has(s.phase)) {
      // a connection that closes before 'connected' never happened
      // ('left' here is the echo of a connection we closed ourselves a moment ago)
      if (s.phase === 'connecting' && c?.reason !== 'left') fail('refused', 'connect');
      return;
    }
    const who = s.peerName || 'Máy kia';
    lostPeer(c?.reason === 'left' ? `${who} đã rời phòng.` : c?.reason === 'error' ? `Lỗi kết nối với ${who}.` : `Mất kết nối với ${who}. Kiểm tra mạng của hai máy.`);
  };
  const onError = (e) => {
    const from = { hosting: 'host', searching: 'search', manual: 'search', connecting: 'connect' }[s.phase];
    if (from) fail(e?.code, from);       // while connected, 'closed' follows and says what happened
  };
  const EVENTS = [['found', onFound], ['lost', onLost], ['connected', onConnected], ['message', onMessage],
    ['stalled', onStalled], ['closed', onClosed], ['error', onError]];
  let listening = false;
  const listen = (on) => {
    if (on === listening) return;
    listening = on;
    for (const [e, f] of EVENTS) link[on ? 'on' : 'off'](e, f);
  };

  function begin({ game, breaker, balls }) {
    const names = s.role === 'host' ? [myName(), s.peerName] : [s.peerName, myName()];
    const me = s.role === 'host' ? 0 : 1;
    go('started', { game, breaker });
    listen(false);       // every message from now on belongs to the match
    try {
      hooks.onStart?.({ link, me, names, game, breaker, balls: balls.map((b) => ({ ...b })) });
    } catch (e) {
      console.error('onStart failed', e);
      listen(true);
      hangUp();
      go('error', { error: { code: 'failed', text: 'Không mở được trận đấu. Thử lại, hoặc khởi động lại ứng dụng.', from: 'search' } });
    }
  }

  const sendLobby = () => send({ t: 'lobby', game: s.game, breaker: s.breaker });

  function leave() {
    const was = s.phase;
    flushDrop();
    if (was === 'started') return;
    if (CONNECTED.has(was) || was === 'connecting') hangUp();
    stop();
  }

  const api = {
    state: s,
    isOpen: () => open,
    open() {
      if (open) return;
      open = true;
      s.name = cleanName(hooks.getName?.() ?? '');
      s.caps = null;
      if (link.connected) hangUp();     // a leftover connection would block the new room
      listen(true);
      home();
      const id = run;
      new Promise((res) => res(link.caps())).then((c) => c, () => null).then((c) => {
        if (!open) return;
        s.caps = { wifi: !!c?.wifi, bluetooth: !!c?.bluetooth, deviceName: cleanName(c?.deviceName) };
        if (id === run && !s.caps[s.kind]) s.kind = s.caps.bluetooth ? 'bluetooth' : 'wifi';
        emit();
      });
    },
    close({ keepLink = false } = {}) {
      if (!open) return;
      open = false;
      run++;
      clear(timer);
      listen(false);
      if (keepLink) { if (drop) flushDrop(); stop(); return; }
      if (s.phase === 'started') hangUp();
      else leave();
    },
    back() {
      if (!open) return false;
      switch (s.phase) {
        case 'start': return false;
        case 'hosting': case 'searching': flushDrop(); stop(); home(); break;
        case 'manual': go('searching'); break;
        case 'connecting': case 'waiting': startSearch(); hangUp(); break;
        case 'pairing': case 'request': api.reject(); break;
        case 'room': { const h = s.role === 'host'; if (h) startHostAfterDrop(); else { startSearch(); hangUp(); } break; }
        case 'error':
          if (s.error.from === 'connect') startSearch();
          else { stop(); home(); }
          break;
        default: break;
      }
      return true;
    },
    setName(v) {
      s.name = String(v ?? '').slice(0, 60);
      hooks.setName?.(cleanName(s.name));
    },
    setKind(k) {
      if (s.phase !== 'start' || (k !== 'wifi' && k !== 'bluetooth') || !s.caps?.[k]) return;
      s.kind = k;
      emit();
    },
    host() { if (open && s.phase === 'start' && s.caps?.[s.kind]) startHost(); },
    search() { if (open && s.phase === 'start' && s.caps?.[s.kind]) startSearch(); },
    manual() { if (open && s.phase === 'searching' && s.kind === 'wifi') go('manual'); },
    connectRoom(id) {
      if (!open || s.phase !== 'searching') return;
      const p = s.rooms.find((r) => r.id === id);
      if (p) connectTo(p);
    },
    // returns false when the text is not an address
    connectAddress(ipText, portText) {
      if (!open || s.phase !== 'manual') return true;
      const a = parseAddress(ipText, portText);
      if (!a) return false;
      connectTo({ kind: 'wifi', id: `${a.address}:${a.port}`, name: '', ...a });
      return true;
    },
    retry() {
      if (!open || s.phase !== 'error') return;
      const from = s.error.from;
      if (from === 'host') startHost();
      else if (from === 'connect' && target && s.error.code !== 'version' && s.error.code !== 'data') connectTo(target);
      else startSearch();
    },
    accept() {
      if (!open || s.phase !== 'request') return;
      if (!send({ t: 'accept', name: myName() })) { startHostAfterDrop('Không gửi được lời đồng ý. Đang chờ lại.'); return; }
      go('room', { peerName: s.peerName });
      sendLobby();
    },
    reject() {
      if (!open || (s.phase !== 'request' && s.phase !== 'pairing')) return;
      send({ t: 'reject' });
      startHostAfterDrop();
    },
    setGame(g) {
      if (s.phase !== 'room' || s.role !== 'host' || !GAMES.includes(g) || g === s.game) return;
      s.game = g;
      sendLobby();
      emit();
    },
    setBreaker(b) {
      if (s.phase !== 'room' || s.role !== 'host' || (b !== 0 && b !== 1) || b === s.breaker) return;
      s.breaker = b;
      sendLobby();
      emit();
    },
    start() {
      if (!open || s.phase !== 'room' || s.role !== 'host' || s.stalled) return;
      const balls = createRack(s.game).map((b) => ({ id: b.id, x: b.pos.x, z: b.pos.z }));
      const data = { game: s.game, breaker: s.breaker, balls };
      if (!send({ t: 'start', ...data })) { s.notice = 'Chưa gửi được lệnh bắt đầu. Thử lại.'; emit(); return; }
      begin(data);
    },
  };

  // the line we just wrote (reject, ...) needs a moment to leave before the socket closes
  function startHostAfterDrop(notice) {
    flushDrop();
    drop = { t: null };
    drop.t = set(() => {
      drop = null;
      hangUp();
      if (open && s.phase === 'hosting') startHost(s.notice);
    }, DROP_MS);
    s.role = 'host';
    s.host = null;
    s.peerName = '';
    go('hosting', { notice: notice || '' });
  }

  return api;
}

// ------------------------------------------------------------------ view
const svg = (body, size = 24) => {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="ic" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
  return t.content.firstChild;
};
const WIFI = '<path d="M12 20h.01"/><path d="M2 8.82a15 15 0 0 1 20 0"/><path d="M5 12.86a10 10 0 0 1 14 0"/><path d="M8.5 16.43a5 5 0 0 1 7 0"/>';
const BLUETOOTH = '<path d="m7 7 10 10-5 5V2l5 5L7 17"/>';
const kindSvg = (k, size) => svg(k === 'bluetooth' ? BLUETOOTH : WIFI, size);
const KIND_NAME = { wifi: 'Wi-Fi', bluetooth: 'Bluetooth' };
const DEPTH = { start: 0, hosting: 1, searching: 1, manual: 2, connecting: 3, pairing: 3, request: 4, waiting: 4, error: 4, room: 5, started: 6 };
const EXIT_MS = 200, ARM_MS = 300;

function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const k in attrs || {}) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat().filter((c) => c != null && c !== false));
  return e;
}
const text = (e, v) => { if (e.textContent !== v) e.textContent = v; };
const attr = (e, k, v) => { if (e.getAttribute(k) !== v) e.setAttribute(k, v); };

// Radio group with one tab stop; arrows move and select.
function segment(label, options, onPick, cls = 'ol-seg') {
  const group = h('div', { class: cls, role: 'radiogroup', 'aria-label': label });
  const btns = options.map((o) => h('button', { type: 'button', role: 'radio', class: 'ol-choice', 'data-id': String(o.id) }, o.body));
  btns.forEach((b, i) => b.addEventListener('click', () => { if (b.getAttribute('aria-disabled') !== 'true') onPick(options[i].id); }));
  group.append(...btns);
  group.paint = (value, disabled = () => false) => btns.forEach((b, i) => {
    const on = options[i].id === value;
    attr(b, 'aria-checked', String(on));
    attr(b, 'aria-disabled', String(!!disabled(options[i].id)));
    b.tabIndex = on ? 0 : -1;
  });
  return group;
}

export function createOnline(root, link, { onStart, onClose, getName, setName } = {}) {
  const android = () => !!window.Capacitor?.getPlatform?.() === 'android';
  let screen = null, key = '', depth = 0, shownAt = 0, exitTimer = 0, said = '';

  const backBtn = h('button', { type: 'button', class: 'ol-back', onclick: () => goBack() }, icon('chevron-left', 20), h('span', null, 'Quay lại'));
  const title = h('h1', { class: 'ol-title' });
  const chip = h('span', { class: 'ol-chip', hidden: true });
  const notice = h('p', { class: 'ol-notice', hidden: true });
  const body = h('div', { class: 'ol-body' });
  const foot = h('footer', { class: 'ol-foot' });
  const live = h('div', { class: 'ol-sr', role: 'status', 'aria-live': 'polite' });
  const el = h('div', { class: 'ol-root', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Đấu hai máy', tabindex: '-1' },
    h('header', { class: 'ol-head' }, backBtn, title, chip), notice, body, foot, live);
  root.appendChild(el);
  // the game listens below this node
  el.addEventListener('pointerdown', (e) => e.stopPropagation());
  el.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  // a double tap must not press the button that appears under the finger on the next screen
  el.addEventListener('click', (e) => { if (e.detail > 1 || (e.detail > 0 && performance.now() - shownAt < ARM_MS)) { e.stopPropagation(); e.preventDefault(); } }, true);
  el.addEventListener('focusin', (e) => { if (e.target.tagName === 'INPUT') setTimeout(() => e.target.scrollIntoView({ block: 'nearest' }), 300); });

  const lobby = createLobby(link, { onStart: (o) => onStart?.(o), getName, setName, onChange: render });

  function goBack() {
    if (lobby.back()) return true;
    close();
    onClose?.();
    return false;
  }

  // on window, capture: while the lobby is up no key may reach the game's shortcuts, wherever the focus is
  function onKey(e) {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); if (!e.repeat) goBack(); return; }
    if (e.key === 'Enter') {
      const t = e.target;
      if (e.repeat) { e.preventDefault(); return; }
      if (el.contains(t) && t.tagName === 'BUTTON') return;
      e.preventDefault();
      el.querySelector('.ol-primary:not(:disabled)')?.click();
      return;
    }
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (d && e.target.classList?.contains('ol-choice')) {
      e.preventDefault();
      const all = [...e.target.parentElement.children];
      const n = all[(all.indexOf(e.target) + d + all.length) % all.length];
      if (n.getAttribute('aria-disabled') !== 'true') { n.focus(); n.click(); }
      return;
    }
    if (e.key === 'Tab') {
      const f = [...el.querySelectorAll('button, input')].filter((x) => !x.disabled && x.tabIndex >= 0 && x.offsetParent);
      if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      if (i < 0 || (e.shiftKey && i === 0) || (!e.shiftKey && i === f.length - 1)) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); }
    }
  }
  // keyboards that cover the page instead of resizing it
  function onViewport() {
    const v = window.visualViewport;
    el.style.setProperty('--ol-kb', `${v ? Math.max(0, Math.round(window.innerHeight - v.height - v.offsetTop)) : 0}px`);
  }

  // ---------------------------------------------------------------- screens: { title, say, body, foot?, focus?, paint(s) }
  const button = (cls, label, onclick, ic) => h('button', { type: 'button', class: cls, onclick }, ic || null, h('span', null, label));
  const cancel = (label = 'Hủy') => button('ol-btn', label, () => goBack(), icon('x', 18));
  const spinner = (k) => h('div', { class: 'ol-radar', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('b', null, kindSvg(k, 30)));
  const centre = (...kids) => h('div', { class: 'ol-centre' }, kids);

  const SCREENS = {
    start(s) {
      const input = h('input', {
        type: 'text', class: 'ol-input', maxlength: NAME_MAX, value: s.name, autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'done',
        oninput: (e) => lobby.setName(e.target.value),
      });
      const reason = {};
      const kinds = segment('Cách kết nối', ['wifi', 'bluetooth'].map((k) => {
        reason[k] = h('small');
        return { id: k, body: [kindSvg(k, 26), h('span', { class: 'ol-kind-text' }, h('b', null, KIND_NAME[k]), reason[k])] };
      }), (k) => lobby.setKind(k), 'ol-kinds');
      const hostBtn = button('ol-primary', 'Tạo phòng', () => lobby.host(), icon('users', 20));
      const findBtn = button('ol-btn ol-big', 'Tìm phòng', () => lobby.search(), svg('<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>', 20));
      return {
        title: 'Đấu 2 máy',
        say: 'Chọn cách kết nối, rồi tạo phòng hoặc tìm phòng.',
        body: [h('div', { class: 'ol-start' },
          h('p', { class: 'ol-lead' }, 'Mỗi người một máy, đứng gần nhau. Không cần internet, không cần tài khoản.'),
          h('label', { class: 'ol-field' }, h('span', null, 'Tên của bạn'), input),
          kinds)],
        foot: [h('p', { class: 'ol-hint' }, 'Một máy tạo phòng, máy kia tìm phòng.'), findBtn, hostBtn],
        focus: hostBtn,
        paint(st) {
          input.placeholder = cleanName(st.caps?.deviceName, 'Người chơi');
          for (const k of ['wifi', 'bluetooth']) {
            const why = unavailableReason(k, st.caps, android());
            text(reason[k], why || (k === 'wifi' ? 'Cùng mạng Wi-Fi hoặc điểm phát sóng' : 'Hai điện thoại đặt gần nhau'));
          }
          kinds.paint(st.kind, (k) => !st.caps?.[k]);
          hostBtn.disabled = findBtn.disabled = !st.caps?.[st.kind];
        },
      };
    },

    hosting(s) {
      const room = h('p', { class: 'ol-room-name' });
      const addr = h('div', { class: 'ol-addr' });
      const help = h('p', { class: 'ol-dim' });
      let shown = null;
      return {
        title: 'Phòng của bạn',
        say: 'Đã tạo phòng. Đang chờ bạn chơi vào.',
        body: [h('div', { class: 'ol-split' }, spinner(s.kind),
          h('div', { class: 'ol-words' }, h('h2', null, 'Đang chờ bạn chơi vào…'), room, addr, help))],
        foot: [cancel('Đóng phòng')],
        paint(st) {
          // over Bluetooth the other phone lists this one under its Bluetooth name, not the player's
          const shownAs = (st.kind === 'bluetooth' && cleanName(st.host?.addresses[0])) || cleanName(st.name, cleanName(st.caps?.deviceName, 'Người chơi'));
          text(room, `Máy kia bấm "Tìm phòng" và chọn "${shownAs}"`);
          text(help, st.kind === 'wifi'
            ? 'Hai máy phải cùng một Wi-Fi. Không có Wi-Fi: bật điểm phát sóng trên một máy, máy kia nối vào.'
            : 'Bật Bluetooth trên cả hai máy. Khi máy hỏi ghép đôi, bấm Đồng ý.');
          if (st.host === shown && addr.childElementCount) return;
          shown = st.host;
          if (st.kind !== 'wifi') { addr.replaceChildren(); return; }
          if (!st.host) addr.replaceChildren(h('span', { class: 'ol-dim' }, 'Đang mở phòng…'));
          else if (!st.host.addresses.length) addr.replaceChildren(h('span', { class: 'ol-dim' }, 'Chưa thấy địa chỉ IP. Kiểm tra máy đã vào Wi-Fi chưa.'));
          else {
            addr.replaceChildren(h('span', { class: 'ol-dim' }, 'Không thấy phòng? Máy kia chọn "Nhập IP" rồi gõ:'),
              ...st.host.addresses.map((a) => h('code', null, `${a}:${st.host.port}`)));
          }
        },
      };
    },

    searching(s) {
      const list = h('ul', { class: 'ol-list', 'aria-label': 'Phòng tìm thấy' });
      const items = new Map();
      const empty = h('div', { class: 'ol-empty' }, spinner(s.kind),
        h('div', { class: 'ol-words' }, h('h2', null, 'Đang tìm phòng…'),
          h('ul', { class: 'ol-tips' }, (s.kind === 'wifi' ? [
            'Máy kia bấm "Tạo phòng".',
            'Hai máy phải cùng một Wi-Fi.',
            'Không có Wi-Fi: bật điểm phát sóng trên một máy, máy kia nối vào.',
            'Vẫn không thấy: chọn "Nhập IP" bên dưới.',
          ] : [
            'Máy kia bấm "Tạo phòng" và để màn hình sáng.',
            'Bật Bluetooth trên cả hai máy, để gần nhau.',
            'Khi máy hỏi quyền hoặc ghép đôi, bấm Đồng ý.',
          ]).map((t) => h('li', null, t)))));
      const ip = s.kind === 'wifi' ? button('ol-btn', 'Nhập IP', () => lobby.manual(), icon('keyboard', 18)) : null;
      return {
        title: 'Tìm phòng',
        say: 'Đang tìm phòng.',
        body: [empty, list],
        foot: [h('p', { class: 'ol-hint' }, h('i', { class: 'ol-pulse', 'aria-hidden': 'true' }), 'Đang quét…'), ip],
        paint(st) {
          const ids = new Set(st.rooms.map((r) => r.id));
          for (const [id, it] of items) {
            if (ids.has(id)) continue;
            const had = it.li.contains(document.activeElement);
            it.li.remove();
            items.delete(id);
            if (had) el.focus();
          }
          for (const r of st.rooms) {
            let it = items.get(r.id);
            if (!it) {
              const name = h('b'), sub = h('small');
              const btn = h('button', { type: 'button', class: 'ol-item', onclick: () => lobby.connectRoom(r.id) },
                kindSvg(st.kind, 24), h('span', null, name, sub), h('em', null, 'Vào', icon('chevron-right', 18)));
              it = { li: h('li', null, btn), name, sub };
              items.set(r.id, it);
              list.append(it.li);
              if (items.size === 1 && (document.activeElement === el || !el.contains(document.activeElement))) btn.focus({ preventScroll: true });
              text(live, `Thấy phòng ${r.name}`);
            }
            text(it.name, r.name);
            text(it.sub, st.kind === 'wifi' ? r.address : 'Bluetooth');
          }
          empty.hidden = st.rooms.length > 0;
          list.hidden = !st.rooms.length;
        },
      };
    },

    manual() {
      const err = h('p', { class: 'ol-bad', role: 'alert' });
      const field = (label, attrs) => {
        const input = h('input', { type: 'text', class: 'ol-input', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'go', oninput: () => { err.textContent = ''; input.removeAttribute('aria-invalid'); }, ...attrs });
        return { input, node: h('label', { class: 'ol-field' }, h('span', null, label), input) };
      };
      const ip = field('Địa chỉ IP trên máy tạo phòng', { inputmode: 'decimal', maxlength: 21, placeholder: '192.168.1.5' });
      const port = field('Cổng', { inputmode: 'numeric', maxlength: 5, placeholder: String(DEFAULT_PORT) });
      const connect = () => {
        if (lobby.connectAddress(ip.input.value, port.input.value)) return;
        text(err, 'Địa chỉ chưa đúng. IP gồm 4 số cách nhau bằng dấu chấm, ví dụ 192.168.1.5; cổng để trống hoặc 1–65535.');
        ip.input.setAttribute('aria-invalid', 'true');
        ip.input.focus();
      };
      const go = button('ol-primary', 'Kết nối', connect, icon('play', 18));
      return {
        title: 'Nhập IP',
        say: 'Nhập địa chỉ IP của máy tạo phòng.',
        body: [h('div', { class: 'ol-manual' }, h('div', { class: 'ol-fields' }, ip.node, port.node), err,
          h('p', { class: 'ol-dim' }, 'Địa chỉ hiện trên màn hình "Phòng của bạn" của máy kia.'))],
        foot: [go],
        focus: document.documentElement.classList.contains('touch') ? null : ip.input,
        paint() {},
      };
    },

    connecting(s) {
      const t = h('h2');
      return {
        title: 'Đang kết nối',
        say: 'Đang kết nối.',
        body: [centre(spinner(s.kind), t, h('p', { class: 'ol-dim' }, s.kind === 'bluetooth' ? 'Nếu máy hỏi ghép đôi, bấm Đồng ý trên cả hai máy.' : 'Chỉ mất vài giây.'))],
        foot: [cancel()],
        paint(st) { text(t, st.peerName ? `Đang kết nối tới ${st.peerName}…` : st.role === 'host' ? 'Có người đang vào phòng…' : 'Đang kết nối…'); },
      };
    },

    waiting(s) {
      const t = h('h2');
      return {
        title: 'Xin vào phòng',
        say: 'Đã kết nối. Đang chờ chủ phòng đồng ý.',
        body: [centre(spinner(s.kind), t, h('p', { class: 'ol-dim' }, 'Chủ phòng cần bấm "Chấp nhận" trên máy của họ.'))],
        foot: [cancel()],
        paint(st) { text(t, `Đang chờ ${st.peerName || 'chủ phòng'} đồng ý…`); },
      };
    },

    request(s) {
      const t = h('h2', { class: 'ol-ask' });
      const av = h('span', { class: 'ol-avatar ol-xl', 'aria-hidden': 'true' });
      const yes = button('ol-primary', 'Chấp nhận', () => lobby.accept(), icon('check', 20));
      return {
        title: 'Có người vào phòng',
        say: `${s.peerName} muốn đấu với bạn.`,
        body: [centre(av, t, h('p', { class: 'ol-dim' }, 'Chỉ chấp nhận người bạn quen.'))],
        foot: [button('ol-btn ol-big', 'Từ chối', () => lobby.reject(), icon('x', 18)), yes],
        focus: yes,
        paint(st) { text(t, `${st.peerName} muốn đấu với bạn`); text(av, initial(st.peerName)); },
      };
    },

    room(s) {
      const host = s.role === 'host';
      const player = (role) => {
        const av = h('span', { class: 'ol-avatar', 'aria-hidden': 'true' }), name = h('b'), sub = h('small');
        return { av, name, sub, node: h('div', { class: 'ol-player' }, av, h('span', null, name, sub)) };
      };
      const a = player(), b = player();
      const games = segment('Kiểu chơi', [{ id: '8ball', body: '8 bi' }, { id: '9ball', body: '9 bi' }, { id: '3cushion', body: '3 băng' }], (g) => lobby.setGame(g));
      const who = [h('span'), h('span')];
      const breaker = segment('Ai phá bi', [{ id: 0, body: who[0] }, { id: 1, body: who[1] }], (v) => lobby.setBreaker(v));
      const startBtn = host ? button('ol-primary', 'Bắt đầu', () => lobby.start(), icon('play', 20)) : null;
      const hint = h('p', { class: 'ol-hint' });
      return {
        title: 'Phòng đấu',
        say: host ? 'Đã vào phòng. Chọn kiểu chơi rồi bắt đầu.' : 'Đã vào phòng. Chờ chủ phòng bắt đầu.',
        body: [h('div', { class: 'ol-lobby' },
          h('div', { class: 'ol-players' }, a.node, h('span', { class: 'ol-vs' }, 'đấu'), b.node),
          h('div', { class: `ol-options${host ? '' : ' ol-readonly'}` },
            h('div', { class: 'ol-block' }, h('h3', null, 'Kiểu chơi'), games),
            h('div', { class: 'ol-block ol-wide' }, h('h3', null, 'Ai phá bi'), breaker)))],
        foot: [hint, host ? startBtn : cancel('Rời phòng')],
        focus: startBtn,
        paint(st) {
          const me = cleanName(st.name, cleanName(st.caps?.deviceName, 'Người chơi'));
          const names = host ? [me, st.peerName] : [st.peerName, me];
          [a, b].forEach((p, i) => {
            text(p.av, initial(names[i]));
            text(p.name, names[i]);
            text(p.sub, `${i === 0 ? 'Chủ phòng' : 'Khách'}${(i === 0) === host ? ' · bạn' : ''}`);
            text(who[i], (i === 0) === host ? 'Bạn' : names[i]);
          });
          games.paint(st.game, () => !host);
          breaker.paint(st.breaker, () => !host);
          if (startBtn) startBtn.disabled = st.stalled;
          text(hint, host ? '' : `Đợi ${st.peerName} bắt đầu…`);
          hint.classList.toggle('ol-wait', !host);
        },
      };
    },

    error(s) {
      const again = button('ol-primary', 'Thử lại', () => lobby.retry(), icon('rotate-cw', 18));
      return {
        title: 'Chưa kết nối được',
        say: s.error.text,
        body: [centre(h('span', { class: 'ol-warn', 'aria-hidden': 'true' }, svg('<path d="m21.7 18-8-14a2 2 0 0 0-3.5 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>', 40)),
          h('p', { class: 'ol-error' }, s.error.text))],
        foot: [button('ol-btn ol-big', 'Quay lại', () => goBack(), icon('chevron-left', 18)), again],
        focus: again,
        paint() {},
      };
    },
  };
  SCREENS.pairing = SCREENS.connecting;
  const initial = (n) => (Array.from(n || '?')[0] || '?').toLocaleUpperCase('vi');

  function render(s) {
    if (s.phase === 'started') return;        // the caller closes us; keep the room on screen meanwhile
    const k = s.phase === 'error' ? `error:${s.error.code}` : s.phase === 'pairing' ? 'connecting' : s.phase;
    if (k !== key) {
      const d = DEPTH[s.phase];
      el.dataset.dir = !key ? 'none' : d < depth ? 'back' : 'fwd';
      depth = d;
      key = k;
      screen = SCREENS[s.phase](s);
      const page = h('div', { class: 'ol-page' }, screen.body);
      body.replaceChildren(page);
      body.scrollTop = 0;
      foot.replaceChildren(...(screen.foot || []).filter(Boolean));
      text(title, screen.title);
      screen.paint(s);
      shownAt = performance.now();
      (screen.focus && !screen.focus.disabled ? screen.focus : el).focus({ preventScroll: true });
      said = '';
    } else {
      screen.paint(s);
      // caps arrive after the first paint; the primary button can only take focus then
      if (screen.focus && !screen.focus.disabled && document.activeElement === el) screen.focus.focus({ preventScroll: true });
    }
    chip.hidden = s.phase === 'start';
    if (!chip.hidden && chip.dataset.kind !== s.kind) { chip.dataset.kind = s.kind; chip.replaceChildren(kindSvg(s.kind, 16), h('span', null, KIND_NAME[s.kind])); }
    const msg = s.stalled ? `Chưa nghe thấy ${s.peerName || 'máy kia'}. Đang chờ phản hồi…` : s.notice;
    notice.hidden = !msg;
    text(notice, msg);
    const say = msg || screen.say;
    if (say !== said) { said = say; text(live, say); }
  }

  function open() {
    if (lobby.isOpen()) return;
    clearTimeout(exitTimer);
    el.classList.remove('ol-closing');
    el.inert = false;
    el.hidden = false;
    key = '';
    window.addEventListener('keydown', onKey, true);
    window.visualViewport?.addEventListener('resize', onViewport);
    onViewport();
    lobby.open();
  }

  function close(opts) {
    if (!lobby.isOpen()) return;
    lobby.close(opts);
    window.removeEventListener('keydown', onKey, true);
    window.visualViewport?.removeEventListener('resize', onViewport);
    el.classList.add('ol-closing');
    el.inert = true;
    exitTimer = setTimeout(() => { el.hidden = true; body.replaceChildren(); foot.replaceChildren(); }, EXIT_MS);
  }

  return { open, close, back: () => lobby.back(), isOpen: () => lobby.isOpen() };
}
