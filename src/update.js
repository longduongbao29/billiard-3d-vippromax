// Self-update as the player sees it: one small state for the menu, whatever the platform can do (docs/CONTRACT.md, Updates).
import { LATEST_API, RELEASES_PAGE, isNewer, readRelease } from './update-core.js';

const KEY = 'bt.autoUpdate';
const FIRST = 4000, EVERY = 6 * 3600e3, RETRY = 15 * 60e3, BUSY = 20e3;
const AUTO_TRIES = 2;            // a file that keeps failing is 168 MB each time: after that only the player starts it again

async function latest(platform, current) {
  const r = await fetch(LATEST_API, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('http ' + r.status);
  const found = readRelease(await r.json(), platform);
  return found && isNewer(found.version, current) ? found : null;
}

/** -> {version, can, check(), download(onShare), install()}: can = the app installs it itself; null where there is nothing to update. */
async function backend(win) {
  const desk = win.appUpdate, cap = win.Capacitor;
  if (desk) {
    const i = await desk.info();
    return { version: i.version, can: i.can, restarts: true, check: () => desk.check(), install: () => desk.apply(),
      async download(onShare) { const off = desk.on((s) => { if (s.state === 'downloading') onShare(s.share); }); try { await desk.download(); } finally { off(); } } };
  }
  if (!cap?.isNativePlatform?.()) return null;
  const platform = cap.getPlatform(), plugin = platform === 'android' ? cap.Plugins.AppUpdate : null;
  const { version } = await cap.Plugins.App.getInfo();
  let found = null;
  return { version, can: !!plugin, restarts: false, install: () => plugin.install(),
    async check() { found = await latest(platform, version); return found; },
    async download(onShare) {
      const sub = await plugin.addListener('progress', (e) => onShare(e.share));
      try { await plugin.download({ ...found.file, version: found.version }); } finally { sub.remove(); }
    } };
}

/** idle() -> is this a good moment to use the network and the disk (no match is being played)? */
export function createUpdates({ idle = () => true, win = window, store = win.localStorage } = {}) {
  const s = { state: 'none', version: null, share: 0, current: null, can: false, restarts: false, checking: false, message: '' };
  const subs = new Set();
  const set = (o) => { Object.assign(s, o); for (const f of subs) f(s); };
  let auto = true, api = null, timer = 0, tries = { version: null, n: 0 };
  try { auto = store.getItem(KEY) !== '0'; } catch { /* storage unavailable: keep the default */ }
  const ready = backend(win).then((b) => { api = b; if (b) set({ current: b.version, can: b.can, restarts: b.restarts }); })
    .catch((e) => console.warn('update', e));

  async function check() {
    await ready;
    if (!api || s.checking || s.state === 'downloading' || s.state === 'ready') return;
    set({ checking: true, message: '' });
    try {
      const v = await api.check();
      set({ checking: false, state: v ? 'found' : 'none', version: v?.version ?? null, message: v ? '' : 'Bạn đang dùng bản mới nhất.' });
    } catch (e) {                                     // offline is normal for this game: only someone who asked reads it
      set({ checking: false, message: 'Không kiểm tra được, hãy xem lại mạng.' });
      throw e;
    }
  }
  async function download() {
    if (!api?.can || !['found', 'error'].includes(s.state)) return;
    set({ state: 'downloading', share: 0, message: '' });
    try { await api.download((share) => set({ share })); set({ state: 'ready', share: 1 }); }
    catch (e) { console.warn('update', e); set({ state: 'error', message: e?.message || '' }); }
  }
  /** What a tap on the notice does: always the next step. */
  async function act() {
    if (s.state === 'none' || s.state === 'downloading') return;
    if (!s.can) { win.open(RELEASES_PAGE, '_blank'); return; }
    if (s.state !== 'ready') { await download(); return; }
    try { await api.install(); } catch (e) { console.warn('update', e); set({ message: e?.message || 'Chưa cài được, hãy thử lại.' }); }
  }
  async function fetchQuietly() {
    if (tries.version !== s.version) tries = { version: s.version, n: 0 };
    if (tries.n++ < AUTO_TRIES) await download();
  }
  async function tick() {
    let next = EVERY;
    if (!idle()) next = BUSY;
    else {
      try { await check(); if (auto && s.state === 'found') await fetchQuietly(); if (s.state === 'error') next = RETRY; } catch { next = RETRY; }
    }
    clearTimeout(timer);
    timer = setTimeout(tick, next);
  }
  return {
    get: () => s,
    tick,
    stop: () => clearTimeout(timer),
    start() { clearTimeout(timer); timer = setTimeout(tick, FIRST); },
    check: () => check().catch(() => {}),
    act,
    isAuto: () => auto,
    setAuto(on) { auto = !!on; try { store.setItem(KEY, auto ? '1' : '0'); } catch { /* ignore */ } if (auto && s.state === 'found') download(); },
    on(f) { subs.add(f); return () => subs.delete(f); },
  };
}

/** The same in the top corner of a phone, where there is room for a word. */
export const updateWord = (s) => ({ found: `Bản ${s.version}`, downloading: `${Math.round(s.share * 100)}%`, ready: `Cài ${s.version}`, error: 'Thử lại' })[s.state] || '';
/** One line for the notice in the menu, or '' when there is nothing to say. */
export function updateText(s) {
  switch (s.state) {
    case 'found': return `Có bản ${s.version}: ${s.can ? 'tải về' : 'mở trang tải'}`;
    case 'downloading': return `Đang tải bản ${s.version}: ${Math.round(s.share * 100)}%`;
    case 'ready': return s.restarts ? `Mở lại để lên bản ${s.version}` : `Cài bản ${s.version}`;
    case 'error': return `Tải bản ${s.version} bị lỗi, thử lại`;
    default: return '';
  }
}
