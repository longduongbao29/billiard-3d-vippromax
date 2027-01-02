// Main menu: a title screen over the live table, and its sub pages (see docs/CONTRACT.md, Round 6).
import { TIPS, RULES } from './content.js';
import { icon } from './icons.js';
import { rangeRow } from './view-editor.js';
import { createRack, TABLE } from './physics.js';
import { poolColor as ballColor } from './looks.js';
import { ACTIONS, codeOf, canBind } from './keys.js';
import { updateText, updateWord } from './update.js';

const PLAY_KEY = 'bt.play';
const NAME_MAX = 14;
const MODES = [{ id: 'match', name: 'Thi đấu' }, { id: 'fun', name: 'Giải trí' }];
const FUN = [
  { id: '8ball', name: '8 bi kỹ năng', desc: 'Phá bi, hút lỗ, thổi gió, che lỗ đối thủ' },
  { id: '9ball', name: '9 bi kỹ năng', desc: 'Ăn bi 9 giữa gió và tay che lỗ' },
  { id: 'cards', name: 'Bi-a bài', desc: 'Mỗi người 7 lá, ăn bi nào hạ lá đó' },
];
const GAMES = [
  { id: '8ball', name: '8 bi', desc: 'Trơn đấu sọc, bi 8 chốt ván' },
  { id: '9ball', name: '9 bi', desc: 'Đánh theo thứ tự, ăn bi 9 là thắng' },
  { id: '3cushion', name: '3 băng', desc: 'Không lỗ, đủ ba băng mới có điểm' },
  { id: 'free', name: 'Bàn tự do', desc: 'Một mình, không tính luật' },
];
const OPPONENTS = [
  { id: 'human', name: '2 người chung máy', desc: 'Thay nhau đánh trên máy này', ic: 'users' },
  { id: 'ai', name: 'Đấu với máy', desc: 'Ba mức sức mạnh', ic: 'bot' },
];
const ONLINE_DESC = 'Wi-Fi nội bộ hoặc Bluetooth';
const TARGETS = [10, 15, 25].map((n) => ({ id: String(n), name: `${n} điểm` }));
const FREE_TABLES = [{ id: 'pool', name: 'Bàn lỗ' }, { id: 'carom', name: 'Bàn 3 băng' }];
const LEVELS = [{ id: 'easy', name: 'Dễ' }, { id: 'medium', name: 'Vừa' }, { id: 'hard', name: 'Khó' }];
// listed in the order a beginner should try them
const ROOMS = [
  { id: 'lessons', name: 'Bài học', desc: 'Đi từng bước từ cầm cơ, tư thế đến áp phê và đọc bàn.', fig: { balls: [[40, 82, 0], [92, 52, 1], [140, 70, 2]], lines: [[40, 82, 92, 52, 'alt'], [92, 52, 140, 70, 'alt']], labels: [[34, 100, '1'], [90, 40, '2'], [140, 90, '3']] } },
  { id: 'aim', name: 'Tập ngắm', desc: 'Học bi ma, điểm chạm và độ dày bi, rồi mờ dần gợi ý.', fig: { balls: [[48, 82, 0, [[132, 60], [132, 60]]], [140, 55, 1, [[206, 12], [206, 12]]]], ghost: [132.4, 59.9], lines: [[140, 55, 209, 11, 'obj'], [48, 82, 132.4, 59.9, 'aim']] } },
  { id: 'vision', name: 'Bài tập nhìn', desc: 'Không bắn, chỉ dùng mắt: đoán điểm chạm, góc cắt, đường bi.', fig: 'vision' },
  { id: 'free', name: 'Phòng tập tự do', desc: 'Tự bày bi, đặt bi cái tùy ý, lưu lại thế muốn luyện.', fig: { balls: [[52, 40, 0], [96, 76, 3], [126, 34, 5], [158, 80, 11], [180, 46, 8]], zone: [52, 40, 11] } },
  { id: 'positions', name: 'Luyện thế bi', desc: 'Thế kinh điển, không vạch ngắm: vào lỗ và đưa bi cái đúng chỗ.', fig: { balls: [[50, 80, 0, [[118, 38], [150, 76]]], [128, 34, 2, [[128, 34], [206, 12]]]], lines: [[50, 80, 118, 38, 'aim'], [118, 38, 150, 76, 'cue']], zone: [150, 76, 13] } },
  { id: 'drills', name: 'Luyện tập', desc: 'Cú ngẫu nhiên, giảm dần hướng dẫn, có thống kê.', fig: { balls: [[110, 66, 0], [60, 36, 1], [164, 38, 4], [150, 92, 6]], lines: [[60, 36, 13, 13, 'obj'], [164, 38, 207, 13, 'obj'], [150, 92, 207, 107, 'obj'], [110, 66, 66, 40, 'alt']] } },
  { id: 'coach', name: 'Gợi ý cú đánh', desc: 'Huấn luyện viên chọn ba cú dễ nhất trên bàn hiện tại.', fig: { balls: [[104, 64, 0], [54, 34, 2], [170, 46, 5], [128, 94, 7]], lines: [[104, 64, 54, 34, 'aim'], [104, 64, 170, 46, 'alt'], [104, 64, 128, 94, 'alt']], labels: [[54, 56, '1'], [170, 70, '2'], [148, 100, '3']] } },
];

// ------------------------------------------------------------------ tiny DOM helpers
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
const LEAVE_MS = 240, EXIT_MS = 320;
// the order each child of a list enters in (CSS: --i)
const stagger = (els) => [...els].forEach((e, i) => e.style.setProperty('--i', Math.min(i, 8)));
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const isTouch = () => document.documentElement.classList.contains('touch');

// ------------------------------------------------------------------ drawings (all markup below is built from constants)
function ball(x, y, r, id, number = false) {
  const col = ballColor(id);
  let s = `<circle cx="${x}" cy="${y}" r="${r}" fill="${id > 8 ? '#f4f1e8' : col}"/>`;
  if (id > 8) {
    const b = r * 0.62, a = Math.sqrt(r * r - b * b);
    s += `<path d="M${x - a} ${y - b}A${r} ${r} 0 0 0 ${x - a} ${y + b}H${x + a}A${r} ${r} 0 0 0 ${x + a} ${y - b}Z" fill="${col}"/>`;
  }
  if (number && id) {
    s += `<circle cx="${x}" cy="${y}" r="${r * 0.46}" fill="#f4f1e8"/><text x="${x}" y="${y + r * 0.22}" font-size="${r * 0.62}" font-weight="700" text-anchor="middle" fill="#111">${id}</text>`;
  }
  return s + `<circle cx="${x - r * 0.32}" cy="${y - r * 0.38}" r="${r * 0.22}" fill="#fff" opacity=".6"/>`;
}

const svg = (box, body, label) => `<svg viewBox="${box}" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'} focusable="false">${body}</svg>`;

// the balls move: aim, hold at contact, run on, rest, and start again
function motion(x, y, way) {
  if (!way || still()) return '';
  const p = way.map(([tx, ty]) => `${tx - x} ${ty - y}`);
  return `<animateTransform attributeName="transform" type="translate" dur="3.6s" repeatCount="indefinite" values="0 0;0 0;${p[0]};${p[1]};${p[1]}" keyTimes="0;.12;.45;.8;1"/>`;
}

const STYLES = { aim: 'stroke="#fff" stroke-width="1.2" stroke-dasharray="4 3"', obj: 'stroke="var(--accent)" stroke-width="1.6"', cue: 'stroke="#fff" stroke-width="1.6"', alt: 'stroke="#fff" stroke-width="1" stroke-opacity=".45" stroke-dasharray="3 3"', bad: 'stroke="var(--bad)" stroke-width="1.6" stroke-dasharray="4 2"' };

function tableSvg(f) {
  let s = '<rect x="1" y="1" width="218" height="118" rx="9" fill="#4a2c18"/><rect x="10" y="10" width="200" height="100" rx="2" fill="#186343"/>';
  for (const [x, y] of [[11, 11], [110, 9], [209, 11], [11, 109], [110, 111], [209, 109]]) s += `<circle cx="${x}" cy="${y}" r="6.5" fill="#07090a"/>`;
  if (f.zone) s += `<circle cx="${f.zone[0]}" cy="${f.zone[1]}" r="${f.zone[2]}" fill="var(--accent)" fill-opacity=".18" stroke="var(--accent)" stroke-dasharray="3 2"/>`;
  for (const [x1, y1, x2, y2, k] of f.lines || []) s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke-linecap="round" ${STYLES[k]}/>`;
  if (f.ghost) s += `<circle cx="${f.ghost[0]}" cy="${f.ghost[1]}" r="4.5" fill="#fff" fill-opacity=".2" stroke="#fff" stroke-width=".9"/>`;
  for (const [x, y, id, way] of f.balls || []) s += `<g>${ball(x, y, 4.5, id)}${motion(x, y, way)}</g>`;
  for (const [x, y, t] of f.labels || []) s += `<text x="${x}" y="${y}" font-size="8" fill="#fff" text-anchor="middle">${t}</text>`;
  return svg('0 0 220 120', s);
}

const DRAWINGS = {
  // feet and body seen from above, the back foot on the line of the shot
  stance: () => svg('0 0 220 120', '<line x1="8" y1="70" x2="212" y2="70" stroke="#fff" stroke-opacity=".45" stroke-dasharray="4 3"/>'
    + '<line x1="30" y1="70" x2="160" y2="70" stroke="#c99a55" stroke-width="4" stroke-linecap="round"/>' + ball(176, 70, 8, 0)
    + '<ellipse cx="42" cy="78" rx="8" ry="17" fill="var(--accent)" transform="rotate(48 42 78)"/><ellipse cx="90" cy="40" rx="8" ry="17" fill="var(--accent)" transform="rotate(72 90 40)"/>'
    + '<text x="42" y="112" font-size="9" fill="var(--dim)" text-anchor="middle">chân sau</text><text x="90" y="18" font-size="9" fill="var(--dim)" text-anchor="middle">chân trước</text>'),
  // side view: still elbow, swinging forearm, level cue
  stroke: () => svg('0 0 220 120', '<line x1="8" y1="100" x2="212" y2="100" stroke="#186343" stroke-width="6"/>' + ball(184, 88, 9, 0)
    + '<path d="M148 97L154 86L160 97" fill="none" stroke="var(--ink)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>'
    + '<path d="M26 22L58 34" fill="none" stroke="var(--dim)" stroke-width="7" stroke-linecap="round"/>'
    + `<g><g><line x1="58" y1="34" x2="58" y2="84" stroke="var(--ink)" stroke-width="7" stroke-linecap="round"/>${still() ? '' : '<animateTransform attributeName="transform" type="rotate" values="0 58 34;14 58 34;14 58 34;-13 58 34;0 58 34" keyTimes="0;.35;.5;.72;1" dur="3s" repeatCount="indefinite"/>'}</g></g>`
    + `<g><line x1="34" y1="86" x2="170" y2="86" stroke="#c99a55" stroke-width="4" stroke-linecap="round"/>${still() ? '' : '<animateTransform attributeName="transform" type="translate" values="0 0;-12 0;-12 0;11 0;0 0" keyTimes="0;.35;.5;.72;1" dur="3s" repeatCount="indefinite"/>'}</g>`
    + '<circle cx="58" cy="34" r="5" fill="var(--accent)"/><text x="58" y="18" font-size="9" fill="var(--dim)" text-anchor="middle">khuỷu tay đứng yên</text>'),
  vision: () => svg('0 0 220 120', '<rect x="1" y="1" width="218" height="118" rx="9" fill="#186343"/>' + ball(128, 62, 28, 3) + ball(100, 62, 28, 0)
    + '<line x1="100" y1="18" x2="100" y2="106" stroke="var(--accent)" stroke-dasharray="4 3"/>'),
};
const figure = (f, cls = 'mn-fig') => {
  const d = h('div', { class: cls });
  d.innerHTML = typeof f === 'string' ? DRAWINGS[f]() : tableSvg(f);
  return d;
};

// Real photos of a tip (content.js). A missing file removes its own frame, never leaving a broken-image icon;
// when none is left, fallback() replaces the whole picture.
function photoBox(t, cls, fallback) {
  const two = t.photoMode === 'swap' && t.photos.length > 1;
  const list = t.photos.slice(0, two ? 2 : 1);
  const box = h('div', { class: `${cls} mn-photo${two ? ' mn-phases' : ''}` });
  const shots = list.map((p) => {
    const img = h('img', { src: p.src, alt: p.alt || '', draggable: 'false' });
    if (p.pos) img.style.objectPosition = p.pos;
    const shot = h('div', { class: 'mn-shot' }, img);
    img.addEventListener('error', () => {
      shot.remove();
      box.classList.remove('mn-phases');
      if (!box.children.length) { const alt = fallback(); if (alt) box.replaceWith(alt); else box.remove(); }
    });
    return shot;
  });
  box.append(...shots);
  return box;
}
const hasPhotos = (t) => !!(t.photos && t.photos.length);

// the real rack positions, apex towards the viewer, so the picture cannot disagree with the game.
// Also used by the pause menu (ui.js), where the balls are too small for numbers.
export function rackSvg(type, numbers = true) {
  if (type === 'free') {
    return svg('-60 -48 120 96', '<line x1="-52" y1="42" x2="-24" y2="20" stroke="#c99a55" stroke-width="3.5" stroke-linecap="round"/>'
      + ball(-16, 14, 9, 0) + ball(10, -18, 9, 3, numbers) + ball(34, 16, 9, 11, numbers) + ball(-30, -22, 9, 8, numbers) + ball(38, -28, 9, 5, numbers));
  }
  if (type === '3cushion') {
    const dot = (x, y, c) => `<circle cx="${x}" cy="${y}" r="8.5" fill="${c}"/><circle cx="${x - 2.7}" cy="${y - 3.2}" r="1.9" fill="#fff" opacity=".6"/>`;
    return svg('-74 -56 148 112', '<path d="M-44 26L4 -40L46 14L18 41L-20 -8" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="1.8" stroke-dasharray="5 4" stroke-linejoin="round"/>'
      + [[4, -41], [47, 14], [18, 42]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.6" fill="var(--accent)"/>`).join('') + dot(-44, 26, ballColor(0)) + dot(-24, -13, ballColor(1)) + dot(-22, 1, ballColor(3)).replace('cx="-22"', 'cx="-9"').replace('cx="-24.7"', 'cx="-11.7"'));
  }
  if (type === 'cards') {
    const one = (x, a, rank, suit, red, id) => `<g transform="rotate(${a} 0 60)"><rect x="${x - 15}" y="-30" width="30" height="44" rx="4" fill="#fbf7ea" stroke="#b9b2a2"/><text x="${x - 11}" y="-17" font-size="12" font-weight="700" fill="${red ? '#b3201b' : '#16181c'}">${rank}</text><text x="${x + 2}" y="-17" font-size="11" fill="${red ? '#b3201b' : '#16181c'}">${suit}</text>${ball(x, 2, 8.5, id, numbers)}</g>`;
    return svg('-74 -58 148 118', one(0, -34, 'A', '♠', false, 1) + one(0, -12, '7', '♥', true, 7) + one(0, 12, '10', '♣', false, 10) + one(0, 34, 'K', '♦', true, 13));
  }
  if (type === 'empty') return svg('-60 -48 120 96', ball(0, 0, 17, 0));
  if (type === 'place') {
    return svg('-60 -48 120 96', '<circle cx="-30" cy="14" r="15" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="2.5" stroke-dasharray="5 5"/>'
      + '<path d="M-10 4Q8 -20 24 -12" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linecap="round"/><path d="M15 -20L26 -11L13 -7" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'
      + ball(34, 8, 15, 3));
  }
  const balls = createRack(type).filter((b) => b.id);
  const foot = TABLE.L / 4, k = 320;
  const pts = balls.map((b) => [b.pos.z * k, -(b.pos.x - foot) * k, b.id]);
  const ys = pts.map((p) => p[1]);
  const mid = (Math.min(...ys) + Math.max(...ys)) / 2;
  return svg('-60 -48 120 96', pts.map(([x, y, id]) => ball(+x.toFixed(2), +(y - mid).toFixed(2), 9, id, numbers)).join(''));
}

// ------------------------------------------------------------------ stored play choice
function loadPlay() {
  const d = { mode: 'match', fun: '8ball', cardSkills: false, game: '8ball', opponent: 'human', level: 'medium', target: '15', freeTable: 'pool', names: ['', ''] };
  try {
    const o = JSON.parse(localStorage.getItem(PLAY_KEY)) || {};
    if (GAMES.some((x) => x.id === o.game)) d.game = o.game;
    if (o.mode === 'fun') d.mode = 'fun';
    if (FUN.some((x) => x.id === o.fun)) d.fun = o.fun;
    d.cardSkills = o.cardSkills === true;
    if (OPPONENTS.some((x) => x.id === o.opponent)) d.opponent = o.opponent;
    if (LEVELS.some((x) => x.id === o.level)) d.level = o.level;
    if (TARGETS.some((x) => x.id === o.target)) d.target = o.target;
    if (FREE_TABLES.some((x) => x.id === o.freeTable)) d.freeTable = o.freeTable;
    if (Array.isArray(o.names)) d.names = [0, 1].map((i) => (typeof o.names[i] === 'string' ? o.names[i].slice(0, NAME_MAX) : ''));
  } catch { /* storage unavailable or damaged: keep defaults */ }
  return d;
}
const savePlay = (p) => { try { localStorage.setItem(PLAY_KEY, JSON.stringify(p)); } catch { /* ignore */ } };

// Radio group with one tab stop; arrows move and select (the platform pattern).
/** Where the camera goes once the balls have stopped: [id, short name, in full]. */
export const BACK_VIEWS = [
  ['off', 'Ở yên', 'Ở yên góc đang xem'], ['last', 'Góc vừa ngắm', 'Về góc nhìn trước khi đánh'], ['stand', 'Đứng nhìn', 'Luôn về Đứng nhìn'],
  ['stance', 'Xuống bộ', 'Luôn về Xuống bộ'], ['free', 'Tự do', 'Luôn về Tự do'], ['overlap', 'Độ chồng', 'Luôn về Nhìn độ chồng'],
];
function choices(label, cls, options, value, onPick, render) {
  const group = h('div', { class: cls, role: 'radiogroup', 'aria-label': label });
  const btns = options.map((o) => h('button', { type: 'button', role: 'radio', class: 'mn-choice', 'data-id': o.id }, render ? render(o) : o.name));
  const select = (i, focus) => {
    btns.forEach((b, j) => { b.setAttribute('aria-checked', String(i === j)); b.tabIndex = i === j ? 0 : -1; });
    if (focus) btns[i].focus();
  };
  btns.forEach((b, i) => {
    b.addEventListener('click', () => { select(i); onPick(options[i].id); });
    b.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      const n = (i + d + btns.length) % btns.length;
      select(n, true); onPick(options[n].id);
    });
  });
  select(Math.max(0, options.findIndex((o) => o.id === value)));
  group.append(...btns);
  return group;
}

export function createMenu(host, api) {
  const root = h('div', { class: 'mn-root', hidden: true, role: 'dialog', 'aria-label': 'Menu chính' });
  host.appendChild(root);
  // Game input listens above this node; Escape must still reach app.js, which calls back().
  root.addEventListener('pointerdown', (e) => e.stopPropagation());
  root.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  root.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });

  let current = 'home';
  let timers = [];
  let tipId = null;          // tip shown on the tips page
  let rulesId = '8ball';
  const clearTimers = () => { timers.forEach(clearTimeout); timers = []; };
  let leaveTimer = 0, exitTimer = 0, closing = false;
  const dropLeaving = () => { clearTimeout(leaveTimer); root.querySelectorAll(':scope > .mn-leave').forEach((e) => e.remove()); };

  function show(name, fresh = false) {
    clearTimers();
    dropLeaving();
    // home is the root: going to it is 'back', anything else is 'forward'
    root.dataset.dir = fresh ? 'none' : name === 'home' ? 'back' : 'fwd';
    const old = fresh ? null : root.firstElementChild;
    current = name;
    const page = PAGES[name]();
    page.tabIndex = -1;
    root.dataset.page = name;
    // the new page goes first in the DOM (queries find it); the old one is painted over it only while it leaves
    if (old) {
      old.inert = true;
      old.classList.add('mn-leave');
      root.prepend(page);
      leaveTimer = setTimeout(dropLeaving, LEAVE_MS);
    } else root.replaceChildren(page);
    for (const sel of ['.mn-games > *', '.mn-rooms > *', '.mn-cues > *', '.mn-list > *']) stagger(page.querySelectorAll(sel));
    page.focus({ preventScroll: true });
  }

  function hide() {
    clearTimeout(exitTimer);
    clearTimers();
    closing = false;
    root.classList.remove('mn-closing');
    root.inert = false;
    root.hidden = true;
    root.replaceChildren();   // stops the looping drawings while playing
  }

  let direct = null;
  const goBack = () => { if (direct) direct(); else show('home'); };
  function sub(name, title, body, footer) {
    return h('section', { class: `mn-page mn-sub mn-p-${name}`, 'aria-label': title },
      h('header', { class: 'mn-head' },
        h('button', { type: 'button', class: 'mn-back', onclick: () => goBack() }, icon('chevron-left', 20), direct ? 'Về bàn' : 'Quay lại'),
        h('h1', null, title)),
      h('div', { class: 'mn-body' }, body),
      footer && h('footer', { class: 'mn-foot' }, footer));
  }

  // ---------------------------------------------------------------- home
  function progressLine() {
    let p;
    try { p = api.progress() || {}; } catch { return null; }
    const parts = [];
    if (p.lessonsDone > 0) parts.push(`Đã học ${p.lessonsDone}/${p.lessonsTotal} bài`);
    if (p.stars > 0) parts.push(`${p.stars}/${p.starsTotal} sao thế bi`);
    if (p.played > 0) parts.push(`Thắng máy ${p.won || 0}/${p.played} trận`);
    return parts.length ? h('p', { class: 'mn-progress' }, parts.join(' · ')) : null;
  }

  function tipCard() {
    const shots = TIPS.filter(hasPhotos);
    const pool = shots.length ? shots : TIPS.filter((t) => t.figure);
    let i = Math.floor(Math.random() * pool.length);
    const card = h('button', { type: 'button', class: 'mn-tipcard', onclick: () => { tipId = pool[i].id; show('tips'); } });
    const paint = () => {
      const t = pool[i];
      const photo = hasPhotos(t);
      const fig = () => (t.figure ? figure(t.figure) : null);
      card.classList.toggle('has-photo', photo);
      card.replaceChildren(h('div', { class: 'mn-swap' },
        photo ? photoBox(t, 'mn-tip-pic', () => { card.classList.remove('has-photo'); return fig(); }) : fig(),
        h('span', { class: 'mn-tip-words' },
          h('span', { class: 'mn-tip-k' }, 'Mẹo cho người mới'),
          h('span', { class: 'mn-tip-t' }, t.title, icon('chevron-right', 16)))));
    };
    const next = () => {
      timers.push(setTimeout(() => {
        if (!card.matches(':hover, :focus')) { i = (i + 1) % pool.length; paint(); }
        next();
      }, 9000));
    };
    paint();
    if (!still()) next();
    return card;
  }

  /** paint() on every change for as long as the page holding the node is shown: one such node per page. */
  let watched = [];
  function watchUpdate(node, paint) { watched = watched.filter((w) => w.node.isConnected); watched.push({ node, paint }); paint(api.updates.get()); }
  api.updates?.on((s) => { for (const w of watched) if (w.node.isConnected) w.paint(s); });
  /** A newer version: says how far it is, a tap takes the next step. Hidden when there is none. */
  function updateTag(cls) {
    const words = h('span');
    const b = h('button', { type: 'button', class: `${cls} mn-update`, onclick: () => api.updates.act() }, icon('download', cls === 'mn-item' ? 20 : 18), words);
    watchUpdate(b, (s) => {
      const text = updateText(s);
      words.textContent = cls === 'mn-corner' ? updateWord(s) : text;
      b.hidden = !text; b.disabled = s.state === 'downloading'; b.title = s.message || text;
      b.setAttribute('aria-label', text);
    });
    return b;
  }

  const i0Name = () => (api.getName?.() || '').slice(0, NAME_MAX);
  /** The player's name on the first screen: a tap edits it on the spot. */
  function nameTag() {
    const old = loadPlay().names[0].trim();
    if (!i0Name() && old) api.setName?.(old);          // given earlier on the 'play' page
    const input = h('input', { type: 'text', maxlength: NAME_MAX, value: i0Name(), placeholder: 'Đặt tên của bạn', 'aria-label': 'Tên của bạn', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'done',
      onkeydown: (e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') input.blur(); },
      onfocus: () => input.select(),
      oninput: () => {
        const v = input.value.trim(), p = loadPlay();
        p.names[0] = v; savePlay(p); api.setName?.(v);
      } });
    return h('label', { class: 'mn-nametag', title: 'Đổi tên' }, icon('user', 18), input, icon('pencil', 14));
  }

  /** Phones: a lobby. The whole screen is cut into slanted frames, one per mode, each with its own scene (made from the game's own table). */
  function lobby() {
    const resume = api.canResume();
    const corner = (ic, label, go) => h('button', { type: 'button', class: 'mn-corner', onclick: go }, icon(ic, 18), h('span', null, label));
    const art = (name) => h('img', { src: `./assets/lobby/${name}.jpg`, alt: '', decoding: 'sync', draggable: 'false' });
    const frame = (name, title, desc, go) => h('button', { type: 'button', class: 'lb-frame', onclick: go }, art(name),
      h('span', { class: 'lb-words' }, h('b', null, title), h('small', null, desc)));
    const to = (mode) => () => { const p = loadPlay(); p.mode = mode; savePlay(p); show('play'); };
    return h('section', { class: 'mn-page mn-home mn-lobby', 'aria-label': 'Menu chính' },
      h('div', { class: 'lb-frames' },
        h('div', { class: 'lb-frame lb-hero' }, art('play'),
          h('button', { type: 'button', class: 'lb-all', 'aria-label': 'Chơi ngay', onclick: to('match') }),
          h('div', { class: 'lb-words' },
            h('b', null, 'Chơi ngay'),
            h('small', null, '8 bi, 9 bi, 3 băng, bàn tự do'),
            resume && h('button', { type: 'button', class: 'lb-new', onclick: () => api.resume() }, icon('circle-play', 16), h('span', null, `Tiếp tục: ${resume.label}`)))),
        frame('fun', 'Giải trí', 'Kỹ năng, bi-a bài', to('fun')),
        api.openOnline && frame('versus', 'Đấu 2 máy', 'Wi-Fi, Bluetooth', () => api.openOnline()),
        frame('academy', 'Học viện', progressLine()?.textContent || 'Bài học, thế bi', () => (api.openAcademy ? api.openAcademy() : show('train'))),
        frame('cues', 'Bộ sưu tập', 'Gậy, bi, bàn', () => show('cues'))),
      h('img', { class: 'mn-logo', src: './assets/logo-full.svg', alt: 'Billiard 3D VipProMax', draggable: 'false' }),
      h('div', { class: 'mn-corners' },
        nameTag(),
        api.updates && updateTag('mn-corner'),
        corner('lightbulb', 'Mẹo', () => show('tips')),
        corner('book-open', 'Luật', () => show('rules')),
        corner('settings', 'Cài đặt', () => show('settings'))));
  }

  function home() {
    if (document.documentElement.classList.contains('compact') && innerWidth > innerHeight) return lobby();
    const resume = api.canResume();
    const item = (ic, label, go) => h('button', { type: 'button', class: 'mn-item', onclick: go }, icon(ic, 20), h('span', null, label));
    const logo = h('img', { class: 'mn-logo', src: './assets/logo-full.svg', alt: 'Billiard 3D VipProMax', draggable: 'false' });
    return h('section', { class: 'mn-page mn-home', 'aria-label': 'Menu chính' },
      h('div', { class: 'mn-rail' },
        logo,
        nameTag(),
        h('button', { type: 'button', class: 'mn-primary mn-hero', onclick: () => show('play') },
          icon('circle-play', 24), h('span', null, 'Chơi ngay')),
        h('nav', { class: 'mn-nav' },
          resume && item('rotate-ccw', `Tiếp tục: ${resume.label}`, () => api.resume()),
          api.updates && updateTag('mn-item'),
          api.openOnline && item('wifi', 'Đấu 2 máy', () => api.openOnline()),
          item('graduation-cap', 'Học viện', () => (api.openAcademy ? api.openAcademy() : show('train'))),
          item('cue', 'Bộ sưu tập', () => show('cues')),
          item('lightbulb', 'Mẹo cho người mới', () => show('tips')),
          item('book-open', 'Luật chơi', () => show('rules')),
          item('settings', 'Cài đặt', () => show('settings'))),
        progressLine()),
      tipCard());
  }

  // ---------------------------------------------------------------- play
  function play() {
    const p = loadPlay();
    const extra = h('div', { class: 'mn-setup' });
    const startText = h('span');
    const pick = (key) => (v) => { p[key] = v; savePlay(p); paint(); };
    if (i0Name()) p.names[0] = i0Name();
    const nameField = (i, label, fallback) => h('label', { class: 'mn-field' }, h('span', null, label),
      h('input', {
        type: 'text', maxlength: NAME_MAX, value: p.names[i], placeholder: fallback, autocomplete: 'off', spellcheck: 'false',
        oninput: (e) => { p.names[i] = e.target.value; savePlay(p); if (i === 0) api.setName?.(e.target.value.trim()); },
        onkeydown: (e) => { if (e.key === 'Enter') start(); },
      }));
    const block = (title, node) => h('div', { class: 'mn-block' }, h('h2', null, title), node);
    const oppText = (ic, name, desc) => [icon(ic, 22), h('span', { class: 'mn-grow' }, h('span', { class: 'mn-name' }, name), h('span', { class: 'mn-desc' }, desc))];
    const opps = choices('Đối thủ', 'mn-opps-pick', OPPONENTS, p.opponent, pick('opponent'), (o) => oppText(o.ic, o.name, o.desc));
    const soloNote = h('p', { class: 'mn-dim mn-solo' }, 'Đánh, đặt lại và sắp bi tùy thích, có đường ngắm.');
    // the third choice leaves this page at once, so it is a button, not a radio; it is there whatever is picked above
    const online = api.openOnline && h('button', { type: 'button', class: 'mn-online', onclick: () => api.openOnline() },
      ...oppText('wifi', 'Đấu 2 máy', ONLINE_DESC), icon('chevron-right', 18));
    const oppRow = h('div', { class: online ? 'mn-opps' : 'mn-opps mn-two' }, opps, soloNote, online);
    const paint = () => {
      const fun = p.mode === 'fun', free = !fun && p.game === 'free', ai = p.opponent === 'ai';
      opps.hidden = free;
      soloNote.hidden = !free;
      if (online) online.hidden = fun;
      oppRow.classList.toggle('mn-two', !online || fun);
      startText.textContent = free ? 'Vào bàn tự do' : 'Bắt đầu trận';
      // keep focus on the radio that caused the repaint
      const f = extra.contains(document.activeElement) ? document.activeElement.dataset.id : null;
      extra.replaceChildren(...(free ? [block('Bàn', choices('Bàn', 'mn-seg', FREE_TABLES, p.freeTable, pick('freeTable')))] : [
        fun && p.fun === 'cards' && block('Kỹ năng', choices('Kỹ năng', 'mn-seg', [{ id: 'no', name: 'Đúng luật' }, { id: 'yes', name: 'Thêm kỹ năng' }], p.cardSkills ? 'yes' : 'no', (v) => { p.cardSkills = v === 'yes'; savePlay(p); })),
        !fun && p.game === '3cushion' && block('Điểm thắng', choices('Điểm thắng', 'mn-seg', TARGETS, p.target, pick('target'))),
        ai && block('Sức máy', choices('Sức máy', 'mn-seg', LEVELS, p.level, pick('level'))),
        h('div', { class: 'mn-names' },
          nameField(0, ai ? 'Tên của bạn' : 'Người chơi 1', ai ? 'Bạn' : 'Người chơi 1'),
          !ai && nameField(1, 'Người chơi 2', 'Người chơi 2')),
      ].filter(Boolean)));
      if (f) extra.querySelector(`[data-id="${f}"]`)?.focus();
    };
    const start = () => {
      savePlay(p);
      const fun = p.mode === 'fun';
      if (!fun && p.game === 'free') { api.startFree(p.freeTable === 'carom' ? '3cushion' : '8ball'); return; }
      const ai = p.opponent === 'ai';
      const name = (i, d) => p.names[i].trim().slice(0, NAME_MAX) || d;
      api.startMatch({ game: fun ? p.fun : p.game, skills: fun && (p.fun !== 'cards' || p.cardSkills), opponent: p.opponent, level: p.level, target: Number(p.target), names: ai ? [name(0, 'Bạn'), 'Máy'] : [name(0, 'Người chơi 1'), name(1, 'Người chơi 2')] });
    };
    const gamesOf = () => choices('Kiểu chơi', 'mn-games', p.mode === 'fun' ? FUN : GAMES, p.mode === 'fun' ? p.fun : p.game, pick(p.mode === 'fun' ? 'fun' : 'game'), (g) => {
      const pic = p.mode !== 'fun' ? `g-${g.id}` : g.id === '8ball' ? 'fun' : `f-${g.id}`;
      const art = h('span', { class: 'mn-art' }, h('img', { src: `./assets/lobby/${pic}.jpg`, alt: '', decoding: 'sync', draggable: 'false' }));
      return [art, h('span', { class: 'mn-name' }, g.name), h('span', { class: 'mn-desc' }, g.desc)];
    });
    let games = gamesOf();
    stagger(games.children);
    const modes = choices('Chế độ', 'mn-seg mn-modes', MODES, p.mode, (v) => { p.mode = v; savePlay(p); const g = gamesOf(); stagger(g.children); games.replaceWith(g); games = g; paint(); });
    paint();
    const resume = api.canResume();
    return sub('play', 'Chơi', [modes, games, oppRow, extra], [
      resume && h('span', { class: 'mn-dim' }, `Đang dở: ${resume.label}. Bắt đầu mới sẽ bỏ ván này.`),
      h('button', { type: 'button', class: 'mn-primary mn-start', onclick: start }, icon('circle-play', 20), startText),
    ]);
  }

  // ---------------------------------------------------------------- train
  function train() {
    return sub('train', 'Tập luyện', [
      h('p', { class: 'mn-dim mn-lead' }, 'Mới chơi? Đi theo thứ tự từ 1.'),
      h('div', { class: 'mn-rooms' }, ROOMS.map((r, i) => h('button', { type: 'button', class: 'mn-room', onclick: () => api.startTraining(r.id) },
        figure(r.fig),
        h('span', { class: 'mn-name' }, `${i + 1}. ${r.name}`),
        h('span', { class: 'mn-desc' }, r.desc)))),
    ]);
  }

  // ---------------------------------------------------------------- collection: cues, balls, tables
  // big, small: size of the large picture and of the ones in the list
  const SHELVES = {
    cue: { tab: 'Gậy', items: () => api.cues, get: () => api.getCue(), set: (id) => api.setCue(id), big: [1800, 320], small: [600, 108], note: 'Gậy chỉ đổi hình dáng, không đổi cách bi chạy.' },
    balls: { tab: 'Bi', items: () => api.looks.balls, big: [1800, 450], small: [720, 144], note: 'Màu theo số giữ nguyên họ màu. Bàn 3 băng lấy màu trắng, vàng, đỏ của bộ này.' },
    table: { tab: 'Bàn', items: () => api.looks.tables, big: [1600, 900], small: [720, 300], note: 'Dùng cho cả bàn lỗ lẫn bàn 3 băng, không đổi cách bi chạy.' },
    scene: { tab: 'Cảnh', items: () => api.looks.scenes, big: [1600, 900], small: [720, 300], note: 'Cảnh đổi ngay phía sau trang này, lần đầu có thể mất vài giây.' },
  };
  for (const k of ['balls', 'table', 'scene']) Object.assign(SHELVES[k], { get: () => api.looks.get(k), set: (id) => api.looks.set(k, id) });
  let shelf = 'cue';
  function picture(kind, id, [w]) {
    return `./assets/looks/${kind}-${id}-${w}.webp`;   // made by scripts/make-previews.cjs: drawing them here stopped a phone for seconds
  }

  function cues() {
    const hold = h('div', { class: 'mn-shelf' });
    const fill = () => {
      clearTimers();
      const S = SHELVES[shelf], items = S.items();
      let sel = S.get();
      const big = h('img', { class: `mn-cue-img mn-of-${shelf}`, alt: '' });
      const name = h('h2'), desc = h('p', { class: 'mn-dim' });
      const paint = () => {
        const c = items.find((x) => x.id === sel) || items[0];
        big.src = picture(shelf, c.id, S.big);
        big.alt = `${S.tab} ${c.name}`;
        name.textContent = c.name;
        desc.textContent = c.desc || '';
      };
      const group = choices(`Chọn ${S.tab.toLowerCase()}`, `mn-cues mn-of-${shelf}`, items, sel, (id) => { sel = id; S.set(id); paint(); }, (c) =>
        [h('img', { alt: '', 'data-look': c.id, src: picture(shelf, c.id, S.small) }), h('span', { class: 'mn-name' }, c.name), h('span', { class: 'mn-mark' }, 'Đang dùng')]);
      stagger(group.children);
      paint();
      hold.replaceChildren(h('div', { class: `mn-split mn-of-${shelf}` },
        h('div', { class: 'mn-preview' }, big, name, desc, h('p', { class: 'mn-dim mn-note' }, S.note)),
        h('div', { class: 'mn-cuelist' }, group)));
    };
    const tabs = choices('Bộ sưu tập', 'mn-seg mn-modes', Object.keys(SHELVES).map((id) => ({ id, name: SHELVES[id].tab })), shelf, (id) => { shelf = id; fill(); });
    fill();
    return sub('cues', 'Bộ sưu tập', [tabs, hold]);
  }

  // ---------------------------------------------------------------- tips
  function tips() {
    let id = TIPS.some((t) => t.id === tipId) ? tipId : TIPS[0].id;
    const detail = h('article', { class: 'mn-detail' });
    const paint = () => {
      const t = TIPS.find((x) => x.id === id);
      const room = t.room && ROOMS.find((r) => r.id === t.room);
      detail.replaceChildren(h('div', { class: 'mn-swap' },
        h('h2', null, t.title),
        h('p', { class: 'mn-level' }, t.level),
        // a photo of a real player beats the diagram
        hasPhotos(t)
          ? h('div', { class: 'mn-picture' }, photoBox(t, 'mn-pic', () => (t.figure ? figure(t.figure) : null)),
            h('p', { class: 'mn-credit' }, [...new Set(t.photos.map((p) => p.credit).filter(Boolean))].join(' · ')))
          : t.figure && figure(t.figure),
        ...t.body.map((s) => h('p', null, s)),
        room && h('button', { type: 'button', class: 'mn-primary', onclick: () => api.startTraining(t.room) }, icon('target', 18), `Tập ngay: ${room.name}`)));
      detail.scrollTop = 0;
    };
    const list = choices('Danh sách mẹo', 'mn-list', TIPS.map((t) => ({ id: t.id, name: t.title })), id, (v) => { id = v; tipId = v; paint(); });
    paint();
    // bring a tip opened from the home screen into view
    timers.push(setTimeout(() => list.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: 'nearest' }), 0));
    return sub('tips', 'Mẹo cho người mới', h('div', { class: 'mn-split' }, list, detail));
  }

  // ---------------------------------------------------------------- rules
  function rules() {
    const content = h('div', { class: 'mn-rules' });
    const paint = () => {
      const r = RULES.find((x) => x.id === rulesId) || RULES[0];
      content.replaceChildren(h('div', { class: 'mn-swap' },
        h('p', { class: 'mn-summary' }, r.summary),
        ...r.sections.map((s) => h('section', null, h('h2', null, s.title), h('ul', null, s.items.map((i) => h('li', null, i)))))));
      content.scrollTop = 0;
    };
    const tabs = choices('Bộ luật', 'mn-seg', RULES.map((r) => ({ id: r.id, name: r.title })), rulesId, (v) => { rulesId = v; paint(); });
    paint();
    return sub('rules', 'Luật chơi', [tabs, content]);
  }

  // ---------------------------------------------------------------- keyboard shortcuts
  function shortcuts(keys) {
    const info = h('p', { class: 'mn-dim mn-keyinfo', 'aria-live': 'polite' });
    const say = (t) => { info.textContent = t || 'Bấm vào một phím để đổi. Phím đang dùng cho việc khác sẽ được tráo.'; };
    const name = (id) => ACTIONS.flatMap((g) => g.items).find((a) => a[0] === id)[1];
    const btns = new Map();
    let waiting = null;
    const paint = () => { for (const [id, b] of btns) { b.classList.toggle('wait', id === waiting); b.textContent = id === waiting ? 'Nhấn phím…' : keys.label(id); b.setAttribute('aria-label', `${name(id)}: ${b.textContent}`); } reset.disabled = keys.isDefault(); };
    const key = (id) => {
      const b = h('button', { type: 'button', class: 'mn-key', 'data-action': id,
        onclick: () => { waiting = waiting === id ? null : id; b.focus(); say(waiting && 'Nhấn phím mới, Esc để thôi.'); paint(); },
        onblur: () => { if (waiting === id) { waiting = null; say(); paint(); } },
        onkeydown: (e) => {
          if (waiting !== id || e.key === 'Tab') return;
          e.preventDefault(); e.stopPropagation();
          if (e.repeat || /^(Shift|Control|Alt|Meta)$/.test(e.key)) return;
          if (e.key === 'Escape') { waiting = null; say(); paint(); return; }
          const code = codeOf(e);
          if (!canBind(code)) { say('Phím này không dùng được, hãy chọn phím khác.'); return; }
          const other = keys.bind(id, code);
          waiting = null;
          say(typeof other === 'string' ? `"${name(other)}" chuyển sang phím ${keys.label(other)}.` : 'Đã lưu.');
          paint();
        },
      });
      btns.set(id, b);
      return b;
    };
    const reset = h('button', { type: 'button', class: 'mn-textbtn', onclick: () => { keys.reset(); say('Đã trở về phím mặc định.'); paint(); } }, 'Khôi phục mặc định');
    const box = h('div', { class: 'mn-shortcuts' }, h('div', { class: 'mn-keyhead' }, h('h2', null, 'Phím tắt'), reset), info,
      ...ACTIONS.map((g) => h('section', null, h('h3', null, g.group), h('div', { class: 'mn-keygrid' }, g.items.map(([id, label]) => h('div', { class: 'mn-keyrow' }, h('span', null, label), key(id)))))));
    say(); paint();
    return box;
  }

  // ---------------------------------------------------------------- donation: the maker's own bank code (assets/donate-qr.png).
  // It stays: the game is free, and this is the maker's wish.
  const ACCOUNT = '1907 3408 2150 11';
  function donate() {
    const copy = h('button', { type: 'button', class: 'st-copy', onclick: async () => {
      let ok = true;
      try { await navigator.clipboard.writeText(ACCOUNT.replace(/ /g, '')); } catch {                                           // an older WebView, or a window without the focus
        const t = h('textarea', { readonly: '' });
        t.value = ACCOUNT.replace(/ /g, '');
        copy.after(t); t.select();
        ok = document.execCommand('copy');
        t.remove();
      }
      copy.textContent = ok ? 'Đã sao chép' : 'Chưa sao chép được, hãy nhập tay';
      setTimeout(() => { copy.textContent = 'Sao chép số tài khoản'; }, 2200);
    } }, 'Sao chép số tài khoản');
    return [h('div', { class: 'st-donate' },
      h('img', { src: './assets/donate-qr.png', alt: 'Mã VietQR chuyển khoản tới DUONG BAO LONG, Techcombank', width: '582', height: '582', draggable: 'false' }),
      h('div', { class: 'st-give' },
        h('b', null, 'Ủng hộ người làm game'),
        h('p', null, 'Nếu bạn thích game, có thể quét mã bằng app ngân hàng để ủng hộ. Bao nhiêu cũng quý, không ủng hộ vẫn chơi đủ mọi thứ.'),
        h('dl', null, h('dt', null, 'Ngân hàng'), h('dd', null, 'Techcombank'), h('dt', null, 'Chủ tài khoản'), h('dd', null, 'DUONG BAO LONG'), h('dt', null, 'Số tài khoản'), h('dd', { class: 'num' }, ACCOUNT)),
        copy, isTouch() && h('small', null, 'Trên cùng điện thoại này: chụp màn hình rồi chọn ảnh trong app ngân hàng.')))];
  }

  // ---------------------------------------------------------------- free and open source
  const REPO = 'https://github.com/longduongbao29/billiard-3d-vippromax';
  function about() {
    return [h('div', { class: 'st-give' },
      h('b', null, 'Miễn phí 100%, mã nguồn mở'),
      h('p', null, 'Không bán gì, không quảng cáo, không cần tài khoản, chơi không cần mạng. Có bản cho Windows, Android và iPhone; toàn bộ mã nguồn nằm trên GitHub.'),
      h('p', null, 'Thấy hay thì cho xin 1 sao trên GitHub.'),
      h('button', { type: 'button', class: 'st-copy', onclick: () => window.open(REPO, '_blank') }, 'Mở GitHub'),
      h('small', { class: 'num' }, REPO.replace('https://', '')))];
  }

  // ---------------------------------------------------------------- new versions
  function updates() {
    const U = api.updates, note = h('small', { 'aria-live': 'polite' }), title = h('b');
    const act = h('button', { type: 'button', class: 'st-copy', onclick: () => (updateText(U.get()) ? U.act() : U.check()) });
    const row = h('div', { class: 'st-give' }, title, note, act);
    watchUpdate(row, (s) => {
      title.textContent = s.current ? `Phiên bản ${s.current}` : 'Phiên bản';
      act.textContent = updateText(s) || (s.checking ? 'Đang kiểm tra…' : 'Kiểm tra bản mới');
      act.disabled = s.checking || s.state === 'downloading';
      note.textContent = s.message || (s.state === 'ready' && s.restarts ? 'Không cần bấm: bản mới tự được cài khi bạn đóng app.' : '');
      note.hidden = !note.textContent;
    });
    const auto = h('button', { type: 'button', class: 'st-row', role: 'switch', 'aria-checked': String(U.isAuto()),
      onclick: () => { U.setAuto(!U.isAuto()); auto.setAttribute('aria-checked', String(U.isAuto())); } },
    h('span', { class: 'st-words' }, h('b', null, 'Tự tải bản mới'), h('small', null, U.get().restarts ? 'Tải ngầm khi ở menu, cài khi đóng app' : 'Tải ngầm khi ở menu, máy sẽ hỏi trước khi cài')), h('i', { class: 'st-knob', 'aria-hidden': 'true' }));
    return [row, U.get().can && auto];
  }

  // ---------------------------------------------------------------- settings
  // one subject at a time, each fits a phone screen; the subject stays picked while the app runs
  let topic = 'gfx';
  function settings() {
    const S = api.settings, s = S.get();
    const toggle = (key, label, hint) => h('button', {
      type: 'button', class: 'st-row', role: 'switch', 'aria-checked': String(!!s[key]),
      onclick: (e) => {
        S.set(key, !s[key]);
        Object.assign(s, S.get());
        e.currentTarget.setAttribute('aria-checked', String(!!s[key]));
      },
    }, h('span', { class: 'st-words' }, h('b', null, label), hint && h('small', null, hint)), h('i', { class: 'st-knob', 'aria-hidden': 'true' }));
    const percent = (v) => Math.round(v * 100) + '%';
    const slide = (o) => { const r = rangeRow({ step: 0.05, format: percent, ...o }); r.classList.add('st-row'); return r; };
    const volume = (k, label, hint) => {
      const r = slide({ label, hint, min: 0, max: S.volume.max, value: S.volume.get(k), onInput: (v) => S.volume.set(k, v) });
      if (k === 'game') r.addEventListener('change', () => S.volume.sample());
      return r;
    };
    const levels = [
      { id: 'lite', name: 'Máy yếu', desc: 'Nhẹ nhất: bỏ bóng đổ và khử răng cưa' }, { id: 'smooth', name: 'Mượt', desc: 'Đủ bóng đổ, hình hơi mềm' },
      { id: 'sharp', name: 'Nét', desc: 'Cân bằng, hợp đa số máy' }, { id: 'ultra', name: 'Rất nét', desc: 'Cho máy mạnh' },
    ];
    const guide = isTouch() ? [
      ['Vuốt một ngón', 'Ngắm'], ['Nút ◀ ▶', 'Chỉnh hướng thật nhỏ'], ['Kéo cây cơ bên trái', 'Kéo xuống để tăng lực'],
      ['Nút Bắn', 'Chạm để đánh, giữ để tụ lực'], ['Chạm bi trắng', 'Chọn điểm đánh trên bi cái'],
      ['Chụm hai ngón', 'Phóng to, thu nhỏ'], ['Kéo hai ngón', 'Xoay góc nhìn'],
      ['Vuốt khi bi đang lăn', 'Đi vòng quanh bàn để xem'],
    ] : [
      ['Kéo chuột', 'Ngắm'], ['Chuột phải, con lăn', 'Xoay và phóng to'], ['Kéo khi bi đang lăn', 'Đi vòng quanh bàn để xem'], ['Giữ Shift', 'Chỉnh hướng mịn hơn'], ['Esc', 'Quay lại, đóng bảng đang mở'],
    ];
    const TOPICS = [
      ['gfx', 'chart', 'Đồ họa', () => [
        choices('Chất lượng đồ họa', 'st-levels', levels, s.quality, (v) => { S.set('quality', v); s.quality = v; }, (o) => h('span', { class: 'st-words' }, h('b', null, o.name), h('small', null, o.desc))),
        toggle('autoFx', 'Tự giảm khi giật', 'Hạ độ nét rồi đến hiệu ứng, chỉ khi máy không theo kịp'),
        toggle('fps', 'Hiện số khung hình', 'Tốc độ và độ phân giải thật, ở góc màn hình'),
        h('p', { class: 'st-note' }, 'Bật hoặc rời mức Máy yếu có tác dụng đầy đủ sau khi mở lại app.'),
      ]],
      ['sound', 'volume-2', 'Âm thanh', () => [
        toggle('sound', 'Âm thanh', 'Bật hoặc tắt toàn bộ tiếng'),
        S.volume && volume('game', 'Tiếng bàn bi-a', 'Cơ, bi chạm nhau, bi rơi lỗ'),
        S.volume && volume('meme', 'Tiếng meme'),
      ]],
      ['aim', 'eye', 'Ngắm và góc nhìn', () => [
        S.sens && slide({ label: 'Độ nhạy vuốt ngắm', hint: 'Thấp: ngắm mịn. Cao: xoay nhanh', min: S.sens.min, max: S.sens.max, value: S.sens.get(), onInput: (v) => S.sens.set(v) }),
        toggle('autoTop', 'Tự về góc nhìn trên', 'Sau khi đánh, xem bi lăn từ trên xuống'),
        h('div', { class: 'st-row st-pick' }, h('span', { class: 'st-words' }, h('b', null, 'Bi dừng thì về'), h('small', null, 'Góc nhìn khi đến lượt ngắm tiếp')),
          choices('Bi dừng thì về', 'mn-seg st-back', BACK_VIEWS.map(([id, name]) => ({ id, name })), s.autoBack, (v) => { S.set('autoBack', v); s.autoBack = v; })),
        S.openViews && h('button', { type: 'button', class: 'st-row', onclick: () => S.openViews() }, h('span', { class: 'st-words' }, h('b', null, 'Góc nhìn mặc định'), h('small', null, 'Chỉnh Đứng nhìn và Xuống bộ ngay trên bàn')), icon('chevron-right', 20)),
      ]],
      ['keys', isTouch() ? 'hand' : 'keyboard', isTouch() ? 'Cách điều khiển' : 'Phím và chuột', () => [
        h('dl', { class: 'st-guide' }, guide.flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)])),
        !isTouch() && api.keys && shortcuts(api.keys),
      ]],
      api.updates && ['update', 'download', 'Cập nhật', updates],
      ['donate', 'heart', 'Ủng hộ', donate],
      ['about', 'star', 'Mã nguồn mở', about],
    ].filter(Boolean);
    const pane = h('div', { class: 'st-pane', role: 'tabpanel' });
    const tabs = TOPICS.map(([id, ic, name]) => h('button', { type: 'button', role: 'tab', class: 'st-tab', 'data-id': id, onclick: () => open(id) }, icon(ic, 20), h('span', null, name)));
    const open = (id) => {
      topic = id;
      for (const t of tabs) t.setAttribute('aria-selected', String(t.dataset.id === id));
      pane.replaceChildren(...TOPICS.find((t) => t[0] === id)[3]().filter(Boolean));
      pane.scrollTop = 0;
    };
    open(topic);
    return sub('settings', 'Cài đặt', h('div', { class: 'st' }, h('div', { class: 'st-tabs', role: 'tablist', 'aria-label': 'Mục cài đặt' }, tabs), pane));
  }

  const PAGES = { home, play, train, cues, tips, rules, settings };

  return {
    /** onBack: where 'back' leads from this page instead of the home page. */
    open(page = 'home', onBack = null) {
      hide();   // an exit still running is dropped
      direct = onBack;
      root.hidden = false;
      show(PAGES[page] ? page : 'home', true);
    },
    // animate: the pages leave over the already running game, which gets input at once
    close({ animate = true } = {}) {
      if (!animate) { hide(); return; }
      if (root.hidden || closing) return;
      clearTimers();
      dropLeaving();
      closing = true;
      if (root.contains(document.activeElement)) document.activeElement.blur();
      root.inert = true;
      root.classList.add('mn-closing');
      exitTimer = setTimeout(hide, EXIT_MS);
    },
    isOpen: () => !root.hidden && !closing,
    /** The phone lobby hides the table completely: no need to draw it. */
    covers: () => !root.hidden && !closing && !!root.querySelector('.mn-lobby:not(.mn-leave)'),
    back() {
      if (root.hidden || closing || current === 'home') return false;
      goBack();
      return true;
    },
  };
}
