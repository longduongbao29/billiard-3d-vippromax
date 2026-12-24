// Settings that need more than a switch: a labelled slider, and the editor for the two aiming views. The editor works on the
// live table: every change is seen at once, so nobody has to guess what "height 0.98 m" looks like.
import { icon } from './icons.js';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function button(cls, text, onClick) {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

/** A slider row. Returns the element; its .set(v) moves the slider without calling onInput. */
export function rangeRow({ label, hint, min, max, step, value, format = String, onInput }) {
  const row = el('label', 'rg-row');
  const out = el('output', 'rg-val');
  const input = el('input', 'rg-input');
  input.type = 'range';
  Object.assign(input, { min, max, step });
  const paint = () => {
    const v = Number(input.value);
    out.textContent = format(v);
    input.setAttribute('aria-valuetext', format(v));
    input.style.setProperty('--p', `${((v - min) / (max - min)) * 100}%`);
  };
  input.addEventListener('input', () => { paint(); onInput(Number(input.value)); });
  row.set = (v) => { input.value = v; paint(); };
  row.set(value);
  const top = el('span', 'rg-top');
  top.append(el('span', 'rg-label', label), out);
  row.append(top, input);
  if (hint) row.append(el('span', 'rg-hint', hint));
  return row;
}

const MODES = [['stand', 'Đứng nhìn'], ['stance', 'Xuống bộ']];
const cm = (v) => `${Math.round(v * 100)} cm`;
const FIELDS = [
  ['h', 'Độ cao mắt'], ['dist', 'Lùi sau bi cái'], ['look', 'Nhìn tới trước bi cái'],
];

/** createViewEditor(root, { limits, defaults, get(mode), set(mode, view), show(mode), onClose() }) */
export function createViewEditor(root, { limits, defaults, get, set, show, onClose }) {
  let mode = 'stand', open = false, drag = null;
  const layer = el('div', 've-layer');
  layer.hidden = true;
  const card = el('div', 've-card');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', 'Chỉnh góc nhìn mặc định');
  const tabs = el('div', 've-tabs');
  tabs.setAttribute('role', 'radiogroup');
  const tabBtns = MODES.map(([id, label]) => {
    const b = button('ve-tab', label, () => pick(id));
    b.setAttribute('role', 'radio');
    tabs.append(b);
    return [id, b];
  });
  const rows = el('div', 've-rows');
  const actions = el('div', 've-actions');
  const done = button('ve-done', 'Xong', () => close());
  actions.append(button('ve-reset', 'Về mặc định', () => { set(mode, { ...defaults[mode] }); pick(mode); }), done);
  const hint = el('p', 've-hint', 'Kéo lên xuống trên bàn để đổi độ cao, lăn chuột hoặc chụm hai ngón để lùi ra, tiến vào.');
  card.append(tabs, rows, actions, hint);
  layer.append(card);
  root.append(layer);
  let sliders = {};

  const clampTo = (key, v) => Math.min(limits[mode][key][1], Math.max(limits[mode][key][0], v));
  function change(key, v) {
    set(mode, { ...get(mode), [key]: clampTo(key, v) });
    sliders[key].set(get(mode)[key]);
  }
  function pick(id) {
    mode = id;
    for (const [m, b] of tabBtns) { b.classList.toggle('on', m === id); b.setAttribute('aria-checked', String(m === id)); }
    sliders = {};
    rows.replaceChildren(...FIELDS.map(([key, label]) => (sliders[key] = rangeRow({
      label, min: limits[id][key][0], max: limits[id][key][1], step: 0.01, value: get(id)[key], format: cm, onInput: (v) => change(key, v),
    }))));
    show(id);
  }

  // the picture itself is a handle too; the layer keeps these gestures away from aiming and from the free camera
  const touches = new Map();
  const spread = () => { const [a, b] = [...touches.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
  layer.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    if (card.contains(e.target)) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    layer.setPointerCapture(e.pointerId);
    drag = { y: e.clientY, d: touches.size === 2 ? spread() : 0 };
  });
  layer.addEventListener('pointermove', (e) => {
    if (!touches.has(e.pointerId) || !drag) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2) {
      const d = spread();
      if (drag.d) change('dist', get(mode).dist * (drag.d / d));
      drag.d = d;
    } else if (touches.size === 1) {
      const span = limits[mode].h[1] - limits[mode].h[0];
      change('h', get(mode).h - ((e.clientY - drag.y) / Math.max(layer.clientHeight, 1)) * span * 1.4);
      drag.y = e.clientY;
    }
  });
  const up = (e) => {
    if (!touches.delete(e.pointerId)) return;
    const [rest] = touches.values();
    drag = rest ? { y: rest.y, d: 0 } : null;       // the finger that stays goes on from where it is, without a jump
  };
  layer.addEventListener('pointerup', up);
  layer.addEventListener('pointercancel', up);
  layer.addEventListener('wheel', (e) => {
    e.stopPropagation();
    if (card.contains(e.target)) return;
    e.preventDefault();
    change('dist', get(mode).dist * Math.exp(e.deltaY * 0.0008));
  }, { passive: false });

  function close() {
    if (!open) return;
    open = false;
    touches.clear(); drag = null;
    layer.hidden = true;
    onClose();
  }
  return {
    open(id = 'stand') { open = true; layer.hidden = false; pick(id === 'stance' ? 'stance' : 'stand'); done.focus({ preventScroll: true }); },
    close, isOpen: () => open,
  };
}

/** The row that opens the editor, for the settings pages. */
export function viewEditorButton(onClick) {
  const b = button('rg-open', undefined, onClick);
  const text = el('span', 'rg-open-text');
  text.append(el('span', 'rg-label', 'Góc nhìn mặc định'), el('span', 'rg-hint', 'Chỉnh Đứng nhìn và Xuống bộ ngay trên bàn'));
  b.append(icon('eye', 20), text, icon('chevron-right', 18));
  return b;
}
