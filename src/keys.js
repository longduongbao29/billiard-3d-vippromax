// Keyboard shortcuts the player can change (Settings on a PC). Bindings are physical keys (event.code): a Vietnamese layout or
// IME reports 'ă', 'ư' or 'Process' in event.key and would break every shortcut.
const KEY = 'bt.keys';
export const ACTIONS = [
  { group: 'Đánh bi', items: [
    ['charge', 'Giữ để tụ lực, thả để đánh', 'Space'], ['shoot', 'Đánh với lực đang chọn', 'Enter'],
    ['left', 'Xoay cơ sang trái', 'ArrowLeft'], ['right', 'Xoay cơ sang phải', 'ArrowRight'],
    ['spinUp', 'Áp phê lên', 'KeyW'], ['spinDown', 'Áp phê xuống', 'KeyS'], ['spinLeft', 'Áp phê trái', 'KeyA'], ['spinRight', 'Áp phê phải', 'KeyD'], ['jump', 'Sút tê (nâng gậy)', 'KeyJ']] },
  { group: 'Góc nhìn', items: [
    ['cam1', 'Đứng nhìn', 'Digit1'], ['cam2', 'Xuống bộ', 'Digit2'], ['cam3', 'Từ trên', 'Digit3'], ['cam4', 'Tự do', 'Digit4'], ['cam5', 'Chồng bi', 'Digit5'],
    ['resetView', 'Đặt lại góc nhìn', 'KeyR'], ['autoTop', 'Tự về góc nhìn trên', 'KeyV']] },
  { group: 'Kỹ năng (chế độ giải trí)', items: [
    ['sight', 'Đường ngắm', 'KeyZ'], ['guard', 'Chặn lỗ', 'KeyK'], ['magnet', 'Lỗ hút', 'KeyX'], ['blast', 'Phá bi', 'KeyC'], ['wind', 'Thổi gió', 'KeyB'], ['hand', 'Che lỗ', 'KeyH'], ['shake', 'Rung tay', 'KeyN']] },
  { group: 'Khác', items: [
    ['guide', 'Đổi mức gợi ý', 'KeyG'], ['aimLine', 'Đường ngắm khi tập', 'KeyL'], ['place', 'Sắp bi', 'KeyP'],
    ['emotes', 'Meme', 'KeyE'], ['mute', 'Bật, tắt âm thanh', 'KeyM'], ['help', 'Bảng trợ giúp', 'Slash']] },
];
const LIST = ACTIONS.flatMap((g) => g.items);
const DEFAULTS = Object.fromEntries(LIST.map(([id, , code]) => [id, code]));
const FIXED = /^(Escape|Tab|F\d+|Shift.*|Control.*|Alt.*|Meta.*|ContextMenu|CapsLock)$/;   // they have a job in every window
/** Digits and Enter of the number pad count as the ones above the letters. */
export const codeOf = (e) => (e.code || '').replace(/^Numpad(\d)$/, 'Digit$1').replace('NumpadEnter', 'Enter');
export const canBind = (code) => /^\w{2,20}$/.test(code) && !FIXED.test(code);

const NAMES = { Space: 'Space', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Slash: '/', Comma: ',', Period: '.', Semicolon: ';', Quote: '\'', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Minus: '-', Equal: '=', Backquote: '`' };
export const codeName = (code) => NAMES[code] || code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num ');

export function createKeys(storage = globalThis.localStorage) {
  let map = { ...DEFAULTS };
  try {
    const saved = JSON.parse(storage.getItem(KEY)) || {}, merged = { ...DEFAULTS };
    for (const id in DEFAULTS) if (typeof saved[id] === 'string' && canBind(saved[id])) merged[id] = saved[id];
    // two actions on one key (a damaged or older file): the defaults are always usable
    if (new Set(Object.values(merged)).size === LIST.length) map = merged;
  } catch { /* unreadable: defaults */ }
  const watchers = [];
  const changed = () => {
    try { storage.setItem(KEY, JSON.stringify(map)); } catch { /* private mode: until the app closes */ }
    for (const f of watchers) f();
  };
  return {
    action: (e) => { const c = codeOf(e); return LIST.find(([id]) => map[id] === c)?.[0] || null; },
    code: (id) => map[id],
    label: (id) => codeName(map[id]),
    /** Gives the key to an action. The action that had it gets the old key in exchange; its id is returned. false = not a usable key. */
    bind(id, code) {
      if (!(id in map) || !canBind(code)) return false;
      const other = Object.keys(map).find((k) => k !== id && map[k] === code) || null;
      if (other) map[other] = map[id];
      map[id] = code;
      changed();
      return other || true;
    },
    reset() { map = { ...DEFAULTS }; changed(); },
    isDefault: () => LIST.every(([id]) => map[id] === DEFAULTS[id]),
    onChange(f) { watchers.push(f); },
  };
}
