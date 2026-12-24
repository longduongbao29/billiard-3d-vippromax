// Meme reactions with sound. The picker shows the well-known clips of meme-catalog.js and the player's own files (a GIF, picture
// or video plus its sound), all kept on this device. Without a network and without own memes, a few real cats that come with the
// app take their place (photos and recordings under free licences, assets/memes/credits.json).
// A green-screen video loses its background and the empty space around the cat by itself.
import { audio } from './audio.js';
import { icon } from './icons.js';
import { MEME_SOUNDS } from './meme-sounds.js';
import { CATALOG, fetchClip } from './meme-catalog.js';
import { drawFrame } from './video-key.js';

export const EMOTES = [
  { id: 'huh', name: 'Huh?' }, { id: 'laugh', name: 'Cười xỉu' }, { id: 'scream', name: 'Áaaaa' }, { id: 'shock', name: 'Ôi trời' },
  { id: 'argue', name: 'Cãi nhau' }, { id: 'angry', name: 'Khè!' }, { id: 'cry', name: 'Tổn thương' }, { id: 'cool', name: 'Quá ngầu' },
  { id: 'tongue', name: 'Lêu lêu' }, { id: 'sleep', name: 'Buồn ngủ' }, { id: 'noel', name: 'Giáng sinh' },
];
const BUILT_IN = new Map(EMOTES.map((e) => [e.id, e]));
const OWN_ID = /^u-[0-9a-f]{16}$/;
const CLIPS = new Map(CATALOG.map(([key, name, url, voice]) => [`c-${key}`, { name, url, voice }]));
/** Ids a network message may carry. An own meme is named after its content, so two devices that added the same file agree on it. */
export const isEmote = (id) => typeof id === 'string' && (BUILT_IN.has(id) || CLIPS.has(id) || OWN_ID.test(id));

const STEP = 80, FRAMES = 30;                          // moving pictures of the picker: ms per frame, frames
const COOLDOWN = 1100, SHOWN = 2600, MAX_SHOWN = 8000;
const MAX_FILE = 25e6, MAX_OWN = 40, NAME_MAX = 20;
const HIDDEN_KEY = 'bt.emotesHidden';

// ---------------------------------------------------------------- green screen
/** Clears green pixels of RGBA data in place, with a soft edge and without the green rim. */
export function keyOut(d) {
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2], m = r > b ? r : b, over = g - m;
    if (over <= 12 || g < 60) continue;
    if (over >= 60) d[i + 3] = 0;
    else { d[i + 3] = Math.round(d[i + 3] * (1 - (over - 12) / 48)); d[i + 1] = m; }
  }
}
/** What lies on a green screen in one frame: { green: share of green pixels, box: [x0, y0, x1, y1] or null }. Black bars do not count. */
export function findSubject(d, w, h) {
  const cols = new Uint32Array(w), rows = new Uint32Array(h);
  let green = 0, lit = 0;
  for (let y = 0; y < h; y++) {
    let black = 0;
    for (let x = 0, i = y * w * 4; x < w; x++, i += 4) if (d[i] < 24 && d[i + 1] < 24 && d[i + 2] < 24) black++;
    if (black > w * 0.92) continue;
    lit += w;
    for (let x = 0, i = y * w * 4; x < w; x++, i += 4) {
      const m = Math.max(d[i], d[i + 2]);
      if (d[i + 1] >= 60 && d[i + 1] - m > 36) green++; else { cols[x]++; rows[y]++; }
    }
  }
  const span = (a, min) => { let s = 0, e = a.length - 1; while (s <= e && a[s] < min) s++; while (e > s && a[e] < min) e--; return s > e ? null : [s, e + 1]; };
  const X = span(cols, Math.max(2, h * 0.015)), Y = span(rows, Math.max(2, w * 0.015));
  return { green: lit ? green / lit : 0, box: X && Y ? [X[0], Y[0], X[1], Y[1]] : null };
}

// ---------------------------------------------------------------- storage of the player's own memes
let dbp = null;
const db = () => (dbp ||= new Promise((ok, no) => {
  const q = indexedDB.open('bt-emotes', 1);
  q.onupgradeneeded = () => q.result.createObjectStore('items', { keyPath: 'id' });
  q.onsuccess = () => ok(q.result);
  q.onerror = () => { dbp = null; no(q.error); };
}));
async function tx(mode, fn) {
  const d = await db();
  return new Promise((ok, no) => {
    const t = d.transaction('items', mode), r = fn(t.objectStore('items'));
    t.oncomplete = () => ok(r.result);                // only then is it really on the disk
    t.onabort = t.onerror = () => no(t.error || r.error);
  });
}
const store = { all: () => tx('readonly', (s) => s.getAll()), put: (x) => tx('readwrite', (s) => s.put(x)), del: (id) => tx('readwrite', (s) => s.delete(id)) };

// ---------------------------------------------------------------- reading files
const once = (target, good, ms = 8000) => new Promise((ok, no) => {
  const end = (f, v) => { clearTimeout(t); target.removeEventListener(good, a); target.removeEventListener('error', b); f(v); };
  const a = () => end(ok), b = () => end(no, new Error('unreadable')), t = setTimeout(() => end(no, new Error('timeout')), ms);
  target.addEventListener(good, a); target.addEventListener('error', b);
});
const EXT = { image: /\.(gif|webp|png|jpe?g|avif|apng)$/i, video: /\.(mp4|webm|mov|m4v|ogv)$/i, audio: /\.(mp3|wav|ogg|oga|m4a|aac|flac|opus)$/i };
const kindOf = (f) => ['image', 'video', 'audio'].find((k) => f.type.startsWith(k + '/')) || Object.keys(EXT).find((k) => EXT[k].test(f.name)) || null;
const baseName = (f) => f.name.replace(/\.[^.]+$/, '');
async function idOf(blob) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
  return 'u-' + [...h.slice(0, 8)].map((v) => v.toString(16).padStart(2, '0')).join('');
}
const toBlob = (c) => new Promise((ok) => c.toBlob(ok, 'image/webp', 0.85));

/** Looks through a video once: length, whether it is a green screen, where the cat is, and a still for the picker. */
async function readVideo(blob, greenest = 0.3) {
  const url = URL.createObjectURL(blob), v = document.createElement('video');
  try {
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
    await once(v, 'loadeddata');
    const k = Math.min(1, 240 / Math.max(v.videoWidth, v.videoHeight)), w = Math.max(1, Math.round(v.videoWidth * k)), h = Math.max(1, Math.round(v.videoHeight * k));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    const dur = Number.isFinite(v.duration) ? v.duration : 3, seen = [];
    let green = 0, box = null, n = 0;
    for (const u of [0.05, 0.25, 0.45, 0.65, 0.85]) {
      v.currentTime = Math.min(dur, MAX_SHOWN / 1000) * u;
      await once(v, 'seeked');
      if (!drawFrame(g, v, [0, 0, 1, 1], w, h, false)) g.drawImage(v, 0, 0, w, h);
      const s = findSubject(g.getImageData(0, 0, w, h).data, w, h);
      green += s.green; n++;
      if (s.box && s.green > greenest * 0.66) { seen.push(u); box = box ? [Math.min(box[0], s.box[0]), Math.min(box[1], s.box[1]), Math.max(box[2], s.box[2]), Math.max(box[3], s.box[3])] : s.box; }
    }
    const key = green / n > greenest && !!box;
    // stored as shares of the frame, with a little air around the cat
    const crop = key ? [Math.max(0, box[0] / w - 0.02), Math.max(0, box[1] / h - 0.02), Math.min(1, box[2] / w + 0.02), Math.min(1, box[3] / h + 0.02)] : null;
    v.currentTime = Math.min(dur, MAX_SHOWN / 1000) * (key ? seen[Math.floor(seen.length / 2)] : 0.25);
    await once(v, 'seeked');
    const [x0, y0, x1, y1] = crop || [0, 0, 1, 1], W = (x1 - x0) * v.videoWidth, H = (y1 - y0) * v.videoHeight, q = Math.min(1, 160 / Math.max(W, H));
    c.width = Math.max(1, Math.round(W * q)); c.height = Math.max(1, Math.round(H * q));
    if (!drawFrame(g, v, crop || [0, 0, 1, 1], c.width, c.height, key)) g.drawImage(v, x0 * v.videoWidth, y0 * v.videoHeight, W, H, 0, 0, c.width, c.height);
    if (key) { const im = g.getImageData(0, 0, c.width, c.height); keyOut(im.data); g.putImageData(im, 0, 0); }
    return { dur, green: key, key, crop, thumb: await toBlob(c) };
  } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); }
}
async function checkImage(blob) {
  const url = URL.createObjectURL(blob), i = new Image();
  try { const p = once(i, 'load'); i.src = url; await p; } finally { URL.revokeObjectURL(url); }
}

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
function button(cls, text, onClick) { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', onClick); return b; }

const FACE = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 11.5L4 4l4.8 3.1a10 10 0 0 1 6.4 0L20 4l-.5 7.5c.6 5.3-2.8 9-7.5 9s-8.1-3.7-7.5-9z"/><path d="M9 12.5v.6M15 12.5v.6M10 16.2q1 1.2 2 0q1 1.2 2 0"/></svg>';

/** createEmotes(stage, { onSend(id), toast(text, ms) }) -> { play(id, side), addFiles(files), toggle(), close(), isOpen() }; side: 'left' | 'right' */
export function createEmotes(stage, { onSend = () => {}, toast = () => {} } = {}) {
  const own = new Map();                               // id -> stored item
  const urls = new Map();                              // object URLs of pictures and stills, one per blob
  const hidden = new Set((() => { try { const v = JSON.parse(localStorage.getItem(HIDDEN_KEY)); return Array.isArray(v) ? v : []; } catch { return []; } })());
  const saveHidden = () => { try { localStorage.setItem(HIDDEN_KEY, JSON.stringify([...hidden])); } catch { /* ignore */ } };
  const urlOf = (key, blob) => { if (!urls.has(key)) urls.set(key, URL.createObjectURL(blob)); return urls.get(key); };
  const dropUrls = (id) => { for (const k of [id, `${id}-t`, `${id}-s`]) if (urls.has(k)) { URL.revokeObjectURL(urls.get(k)); urls.delete(k); } };

  const btn = button('', undefined, () => setOpen(pop.hidden));
  btn.id = 'emote-btn'; btn.innerHTML = FACE; btn.title = 'Meme mèo';
  btn.setAttribute('aria-label', 'Meme mèo'); btn.setAttribute('aria-expanded', 'false');
  const pop = el('div');
  pop.id = 'emote-pop'; pop.hidden = true; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Chọn meme mèo');
  const grid = el('div', 'em-grid'), foot = el('div', 'em-foot'), panel = el('div', 'em-edit');
  const picker = el('input'); picker.type = 'file'; picker.multiple = true; picker.hidden = true; picker.accept = 'image/*,video/*,audio/*';
  const sounder = el('input'); sounder.type = 'file'; sounder.hidden = true; sounder.accept = 'audio/*,video/*';
  pop.append(grid, panel, foot, picker, sounder);
  const air = el('div');
  air.id = 'emote-air'; air.setAttribute('aria-live', 'polite');
  stage.append(btn, pop, air);
  let last = -Infinity, editing = false, chosen = null, busy = false;

  // ------------------------------------------------------------ picker
  function setOpen(on) {
    pop.hidden = !on;
    if (!on) freeze();
    if (!on) { editing = false; chosen = null; } else render();
    btn.classList.toggle('open', on); btn.setAttribute('aria-expanded', String(on));
  }
  function cell(id, name, src) {
    const b = button(`em em-${id}`, undefined, () => (editing ? choose(id) : send(id)));
    b.dataset.emote = id;
    if (chosen === id) b.classList.add('on');
    const pic = el('span', 'em-pic');
    if (src) { const i = el('img'); i.src = src; i.alt = ''; i.draggable = false; pic.append(i); } else pic.classList.add(broken.has(id) ? 'none' : 'wait');
    b.setAttribute('aria-label', name);
    b.append(pic);
    return b;
  }
  function render() {
    if (pop.hidden) return;
    freeze();
    const still = (e) => (e.thumb ? urlOf(`${e.id}-t`, e.thumb) : urlOf(e.id, e.media));
    const mine = [...own.values()].filter((e) => !CLIPS.has(e.id)).sort((a, b) => a.at - b.at).map((e) => cell(e.id, e.name, still(e)));
    const known = [...CLIPS].filter(([id]) => !hidden.has(id)).map(([id, c]) => { const e = own.get(id); return cell(id, e?.name || c.name, e && still(e)); });
    const at = grid.scrollTop;
    grid.replaceChildren(...mine, ...known, ...EMOTES.filter((e) => !hidden.has(e.id) && offline && !own.size).map((e) => cell(e.id, e.name, `./assets/memes/${e.id}.webp`)));
    grid.scrollTop = at;
    for (const b of grid.children) seen.observe(b);
    if (!grid.children.length) grid.append(el('p', 'em-hint', 'Chưa có meme nào. Bấm "Thêm meme" để chọn file.'));
    const add = button('em-add', busy ? 'Đang xử lý…' : 'Thêm meme', () => picker.click());
    add.disabled = busy; add.prepend(icon('plus', 16));
    foot.replaceChildren(add, button('em-mode', editing ? 'Xong' : 'Sửa', () => { editing = !editing; chosen = null; render(); }));
    if (editing && hidden.size) foot.append(button('em-mode', 'Hiện lại meme đã ẩn', () => { hidden.clear(); saveHidden(); render(); }));
    renderPanel();
  }
  // ------------------------------------------------------------ living pictures: what is in sight moves, and is fetched if it must be
  // A video plays once for real; the frames of that run are kept as a strip, so a full grid costs no video decoders afterwards.
  const moving = new Map(), broken = new Set(), loading = new Map();
  let offline = false;
  const freeze = () => { seen.disconnect(); for (const stop of moving.values()) stop(); moving.clear(); };
  const seen = new IntersectionObserver((list) => {
    for (const { target, isIntersecting } of list) {
      const id = target.dataset.emote;
      if (!isIntersecting) { moving.get(id)?.(); moving.delete(id); continue; }
      if (own.has(id)) animate(target, own.get(id));
      else if (CLIPS.has(id)) fetchKnown(id).then((e) => { if (e && target.isConnected && !pop.hidden) { target.querySelector('.em-pic').classList.remove('wait', 'none'); animate(target, e); } });
    }
  }, { root: pop, rootMargin: '30px' });
  function animate(target, e) {
    if (!e.video || moving.has(e.id)) return;
    const pic = target.querySelector('.em-pic');
    if (e.strip) {
      const s = el('span', 'em-strip'), m = Math.max(e.strip.w, e.strip.h);
      s.style.cssText = `width:${e.strip.w / m * 100}%;height:${e.strip.h / m * 100}%;background-image:url(${urlOf(`${e.id}-s`, e.strip.blob)});background-size:${e.strip.n * 100}% 100%;animation:em-strip ${e.strip.n * STEP}ms steps(${e.strip.n}, jump-none) infinite`;
      pic.append(s); pic.classList.add('live');
      moving.set(e.id, () => { s.remove(); pic.classList.remove('live'); });
      return;
    }
    if (e.thumb && !pic.firstChild) { const i = el('img'); i.src = urlOf(`${e.id}-t`, e.thumb); i.alt = ''; pic.append(i); }
    const job = { e, target, pic };
    waiting.push(job);
    moving.set(e.id, () => { job.off = true; job.stop?.(); });
    filmNext();
  }
  const waiting = [];
  let filming = 0;
  function filmNext() {
    while (filming < 3 && waiting.length) {
      const job = waiting.shift();
      if (job.off) continue;
      filming++;
      film(job).catch((err) => { console.warn('meme strip', job.e.id, err); return null; }).then((strip) => {
        filming--;
        const e = own.get(job.e.id);
        if (strip && e && e.key === job.e.key) {
          const kept = { ...e, strip };
          own.set(e.id, kept);
          store.put(kept).catch((err) => console.warn('meme not kept', e.id, err));
          if (!job.off && job.target) { moving.delete(e.id); animate(job.target, kept); }
        }
        job.done?.();
        filmNext();
      });
    }
  }
  /** Plays the video in its cell and collects the frames. null when the cell went out of sight first. */
  function film(job) {
    return new Promise((ok, no) => {
      const s = videoSticker(job.e, 120, true), n = Math.max(2, Math.min(FRAMES, Math.floor((job.e.dur || 2) * 1000 / STEP)));
      const strip = el('canvas'), g = strip.getContext('2d');
      let k = 0, next = 0;
      const t = setTimeout(() => end(no, new Error('timeout')), n * STEP + 6000);
      const end = (f, v) => { if (!job.stop) return; job.stop = null; clearTimeout(t); s.stop(); s.node.remove(); job.pic.classList.remove('live'); f(v); };
      job.stop = () => end(ok, null);
      s.onFrame = (c, at) => {
        if (at * 1000 < next || !job.stop) return;
        if (!k) { strip.width = c.width * n; strip.height = c.height; }
        g.drawImage(c, k * c.width, 0);
        next = Math.max(next + STEP, at * 1000);
        if (++k < n) return;
        const w = c.width, h = c.height;
        s.stop();
        toBlob(strip).then((blob) => end(ok, blob && { blob, n, w, h }), (err) => end(no, err));
      };
      job.pic.append(s.node); job.pic.classList.add('live');
      s.start();
    });
  }

  /** A clip of the catalogue, from this device or else from its site. null = not reachable (tried again the next time it is seen). */
  const wanted = [];
  let fetching = 0;
  function fetchKnown(id, now = false) {
    if (own.has(id)) return Promise.resolve(own.get(id));
    let job = loading.get(id);
    if (!job) {
      job = { id };
      job.done = new Promise((ok) => { job.ok = ok; });
      loading.set(id, job); wanted.push(job);
    }
    if (now) { job.now = true; const i = wanted.indexOf(job); if (i > 0) { wanted.splice(i, 1); wanted.unshift(job); } }
    fetchNext();
    return job.done;
  }
  function fetchNext() {
    while (fetching < 4 && wanted.length) {
      const job = wanted.shift();
      // the picker was closed: do not spend the player's data on what nobody looks at
      if (pop.hidden && !job.now) { loading.delete(job.id); job.ok(null); continue; }
      fetching++;
      fetchOne(job.id).then((e) => { fetching--; loading.delete(job.id); job.ok(e); fetchNext(); });
    }
  }
  async function fetchOne(id) {
    try {
      const { name, url } = CLIPS.get(id), media = await fetchClip(url), e = { id, name, media, video: true, sound: null, at: 0, ...(await readVideo(media, 0.05)) };
      own.set(id, e);
      offline = false; broken.delete(id);
      store.put(e).catch((err) => console.warn('meme not kept', id, err));
      return e;
    } catch (err) {
      console.warn('meme unavailable', id, err?.message);
      broken.add(id);
      grid.querySelector(`[data-emote="${id}"] .em-pic`)?.classList.replace('wait', 'none');
      if (!offline && !own.size) { offline = true; render(); }
      return null;
    }
  }
  /** Gets the known clips ready one by one while the player is not at the table (idle() says so), so that the picker opens finished.
   *  Only where it costs nothing: not on mobile data, and not on a phone that cannot tell. */
  async function prepare(idle) {
    const net = navigator.connection, pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
    const free = () => !net?.saveData && (window.Capacitor?.isNativePlatform?.() ? ['wifi', 'ethernet'].includes(net?.type) : net?.type !== 'cellular');
    await loaded;
    for (const id of CLIPS.keys()) {
      if (hidden.has(id) || own.get(id)?.strip) continue;
      while (!idle() || !pop.hidden) await pause(1000);
      if (!own.has(id) && !free()) return;
      const e = await fetchKnown(id, true);
      if (!e) { if (offline) return; continue; }
      while (!idle() || !pop.hidden) await pause(1000);
      if (!own.get(id).strip) await new Promise((done) => { waiting.push({ e, target: null, pic: el('span'), done }); filmNext(); });
      await pause(200);
    }
  }
  const choose = (id) => { chosen = chosen === id ? null : id; render(); };
  function renderPanel() {
    const e = own.get(chosen);
    panel.hidden = !editing;
    if (!editing) return;
    if (!chosen) {
      panel.replaceChildren(el('p', 'em-hint', 'Chọn một meme để đổi tiếng, ẩn hoặc xoá.'));
      return;
    }
    const hide = button('em-mode', 'Ẩn đi', () => { hidden.add(chosen); chosen = null; saveHidden(); render(); });
    if (!e) {
      panel.replaceChildren(hide);
      return;
    }
    const row = [button('em-mode', e.sound || e.video ? 'Đổi tiếng' : 'Thêm tiếng', () => sounder.click()), button('em-mode', 'Xem thử', () => play(e.id, 'right'))];
    if (e.green) row.push(button(`em-mode${e.key ? ' on' : ''}`, e.key ? 'Nền xanh: đã xoá' : 'Nền xanh: giữ nguyên', () => { dropUrls(e.id); save({ ...e, key: !e.key, strip: null }); }));
    if (CLIPS.has(e.id)) { panel.replaceChildren(...row, hide); return; }
    const del = button('em-mode em-del', 'Xoá', () => {
      if (!del.dataset.sure) { del.dataset.sure = '1'; del.textContent = 'Bấm lần nữa để xoá'; return; }
      store.del(e.id).then(() => { own.delete(e.id); dropUrls(e.id); audio.forget(e.id); chosen = null; render(); }, failed);
    });
    panel.replaceChildren(...row, del);
  }
  const failed = (err) => { console.error('emote storage', err); toast('Không lưu được: bộ nhớ của máy có thể đã đầy', 3000); };
  async function save(e) {
    const old = own.get(e.id);
    own.set(e.id, e);                                  // in force at once: it may be sent before the disk is done
    render();
    try { await store.put(e); return true; } catch (err) {
      if (old) own.set(e.id, old); else own.delete(e.id);
      render(); failed(err);
      return false;
    }
  }
  picker.addEventListener('change', () => { const f = [...picker.files]; picker.value = ''; addFiles(f); });
  sounder.addEventListener('change', async () => {
    const f = sounder.files[0], e = own.get(chosen);
    sounder.value = '';
    if (!f || !e) return;
    if (f.size > MAX_FILE || !(await audio.canDecode(f))) { toast('Không đọc được tiếng trong file này', 2600); return; }
    audio.forget(e.id);
    if (await save({ ...e, sound: f })) play(e.id, 'right');
  });

  /** Adds memes. A sound with the same file name as a picture belongs to it; one picture and one sound picked together also pair up. */
  async function addFiles(files) {
    if (busy || !files.length) return;
    busy = true; render();
    const bad = [], media = [], sounds = [];
    for (const f of files) { const k = kindOf(f); if (!k || f.size > MAX_FILE) bad.push(f.name); else (k === 'audio' ? sounds : media).push({ f, k }); }
    let added = 0, silent = 0, lastId = null;
    for (const { f, k } of media) {
      if ([...own.keys()].filter((k) => !CLIPS.has(k)).length >= MAX_OWN) { toast(`Tối đa ${MAX_OWN} meme: hãy xoá bớt trước`, 3000); break; }
      try {
        const at = media.length === 1 && sounds.length === 1 ? 0 : sounds.findIndex((s) => baseName(s.f).toLowerCase() === baseName(f).toLowerCase());
        let sound = at >= 0 ? sounds.splice(at, 1)[0].f : null;
        if (sound && !(await audio.canDecode(sound))) { bad.push(sound.name); sound = null; }
        const v = k === 'video' ? await readVideo(f) : (await checkImage(f), {});
        const hasSound = !!sound || (k === 'video' && await audio.canDecode(f));
        const id = await idOf(f);
        audio.forget(id); dropUrls(id);
        if (!(await save({ id, name: Array.from(baseName(f).replace(/[_-]+/g, ' ').trim()).slice(0, NAME_MAX).join('') || 'Meme', media: f, video: k === 'video', sound, at: Date.now() + added, ...v }))) break;
        added++; lastId = id;
        if (!hasSound) silent++;
      } catch (err) { console.warn('emote file', f.name, err); bad.push(f.name); }
    }
    for (const s of sounds) bad.push(s.f.name);        // a sound without a picture
    busy = false;
    if (added === 1 && silent) { editing = true; chosen = lastId; }   // the 'add a sound' button is right there
    render();
    if (bad.length) toast(`Không dùng được: ${bad.slice(0, 3).join(', ')}${bad.length > 3 ? '…' : ''}`, 4000);
    else if (added) toast(`Đã thêm ${added} meme${silent ? ` (${silent} chưa có tiếng)` : ''}`, 2400);
    if (added && pop.hidden) setOpen(true);
  }
  // files dropped anywhere on the window (PC); without this Electron would leave the game and open the file
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer?.files.length) addFiles([...e.dataTransfer.files]); });

  // a tap elsewhere closes the picker; taps inside must not aim the cue
  for (const x of [btn, pop]) x.addEventListener('pointerdown', (e) => e.stopPropagation());
  stage.addEventListener('pointerdown', (e) => { if (!pop.hidden && !pop.contains(e.target) && !btn.contains(e.target)) setOpen(false); }, true);
  pop.addEventListener('wheel', (e) => e.stopPropagation());

  function send(id) {
    const t = performance.now();
    if (t - last < COOLDOWN) return;
    last = t;
    setOpen(false);
    btn.blur();
    onSend(id);
  }

  // ------------------------------------------------------------ showing one
  /** A video as a moving sticker: green removed and cropped to the cat when asked, else as it is. */
  function videoSticker(e, size = 340, frames = false) {
    const v = el('video');
    v.muted = true; v.playsInline = true; v.loop = true;      // its sound is played by audio.js: one volume, one mute switch
    v.src = urlOf(e.id, e.media);
    if (!frames && (!e.key || !e.crop)) return { node: v, video: v, start: () => v.play().catch(() => {}), stop: () => v.pause() };
    const c = el('canvas', 'cut'), g = c.getContext('2d'), box = (e.key && e.crop) || [0, 0, 1, 1], [x0, y0, x1, y1] = box;
    let raf = 0, at = -1;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      if (v.readyState < 2 || v.currentTime === at) return;
      at = v.currentTime;
      const W = (x1 - x0) * v.videoWidth, H = (y1 - y0) * v.videoHeight, q = Math.min(1, size / Math.max(W, H)), w = Math.max(1, Math.round(W * q)), h = Math.max(1, Math.round(H * q));
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      if (!drawFrame(g, v, box, w, h, e.key)) {
        g.drawImage(v, x0 * v.videoWidth, y0 * v.videoHeight, W, H, 0, 0, w, h);
        if (e.key) { const im = g.getImageData(0, 0, w, h); keyOut(im.data); g.putImageData(im, 0, 0); }
      }
      s.onFrame?.(c, at);
    };
    const s = { node: c, video: v, start: () => { v.play().catch(() => {}); draw(); }, stop: () => { cancelAnimationFrame(raf); v.pause(); if (frames) { v.removeAttribute('src'); v.load(); } } };
    return s;
  }
  const showing = { left: null, right: null };
  const turn = { left: 0, right: 0 };
  async function play(id, side = 'left') {
    const n = ++turn[side];
    // a file of the other player that this device does not have: a cat that asks the same question
    const e = own.get(id) || (CLIPS.has(id) && await fetchKnown(id, true)) || BUILT_IN.get(id) || BUILT_IN.get('huh');
    const voice = !e.sound && CLIPS.get(e.id)?.voice, donor = voice && await fetchKnown(`c-${voice.clip}`, true);
    const stock = (k) => Uint8Array.from(atob(MEME_SOUNDS[k]), (c) => c.charCodeAt(0)).buffer;
    // without the other clip the "huh?" that comes with the app: never the clip's own meow
    const clip = voice ? (donor && await audio.load(`${e.id}-voice`, () => donor.media.arrayBuffer(), voice)) || await audio.load('huh', () => stock('huh'))
      : await audio.load(e.id, async () => (e.media ? (e.sound || (e.video ? e.media : null))?.arrayBuffer() : stock(e.id)));
    if (n !== turn[side]) return;                      // a newer one was sent while this one was being read
    showing[side]?.();
    const box = el('div', `em-show em em-${e.media ? 'own' : e.id} ${side}`);
    let s = null;
    if (e.video) { s = videoSticker(e); box.append(s.node); } else { const i = el('img'); i.alt = ''; i.src = e.media ? urlOf(e.id, e.media) : `./assets/memes/${e.id}.webp`; box.append(i); }
    box.setAttribute('aria-label', e.name);
    // begins where there is something to hear, and does not stay on in silence
    const ear = clip && audio.hearing(clip), from = ear && ear.from > 0.3 ? ear.from - 0.15 : 0;
    const life = Math.min(MAX_SHOWN, Math.max(SHOWN, ear ? (ear.to - from) * 1000 + 400 : (e.dur || 0) * 1000));
    box.style.setProperty('--life', `${life - 350}ms`);
    air.append(box);
    if (s && (voice || from) && !e.sound) s.video.currentTime = voice ? voice.picture : from;
    // a WebView that cannot decode the sound track by itself can still play it with the picture
    if (s && !clip && !voice && !e.sound && !audio.isMuted()) { s.video.muted = false; s.video.volume = Math.min(1, 0.6 * audio.getVolume('meme')); }
    s?.start();
    const hush = clip ? audio.playClip(clip, life / 1000, from) : null;
    const end = () => { clearTimeout(t); s?.stop(); hush?.(); box.remove(); if (showing[side] === end) showing[side] = null; };
    const t = setTimeout(end, life);
    showing[side] = end;
  }

  const loaded = store.all().then((list) => { for (const e of list) own.set(e.id, e); render(); }, (err) => console.warn('own memes unavailable', err));
  return { play, addFiles, prepare, toggle: () => setOpen(pop.hidden), isOpen: () => !pop.hidden, close: () => setOpen(false) };
}
