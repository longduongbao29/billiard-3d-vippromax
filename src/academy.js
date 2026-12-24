// Học viện: the learning hub. Full screen, over the main menu. It only shows and navigates: lessons, scoring and stored
// progress belong to tutorial.js, which hands over everything on this screen through catalog().
import { icon } from './icons.js';

const TABS = [['path', 'Lộ trình'], ['positions', 'Thế bi'], ['drills', 'Luyện tập'], ['vision', 'Luyện mắt'], ['practice', 'Phòng tập'], ['help', '']];
const EXIT_MS = 320;

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'html') el.innerHTML = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter((x) => x != null && x !== false));
  return el;
}

/** data() = tutorial.catalog(); openItem(room, id) starts an exercise; onClose() = the user leaves the hub. */
export function createAcademy(root, { data, openItem, onClose }) {
  const tabs = h('div', { class: 'ac-tabs', role: 'tablist' });
  const body = h('div', { class: 'ac-body', role: 'tabpanel', tabindex: '-1' });
  const el = h('section', { class: 'ac-root', 'aria-label': 'Học viện', hidden: true },
    h('header', { class: 'ac-top' },
      h('button', { class: 'ac-back', type: 'button', 'aria-label': 'Quay lại', onclick: () => back() }, icon('arrow-left', 22)),
      h('h1', null, 'Học viện'), tabs),
    body);
  root.append(el);
  let section = 'path', open = false, hideTimer = 0;
  const scrolls = {};                              // where each tab was left: coming back from lesson 12 lands on lesson 12

  // a mouse-clicked button must not keep the focus: Space would press it again
  el.addEventListener('click', (e) => { if (e.detail > 0) e.target.closest('button')?.blur(); });
  body.addEventListener('scroll', () => { if (open) scrolls[section] = body.scrollTop; el.classList.toggle('scrolled', body.scrollTop > 8); }, { passive: true });

  const picture = (it) => h('span', { class: 'ac-pic' }, it.photo
    ? h('img', { src: it.photo.src, alt: '', loading: 'lazy', draggable: 'false', style: `object-position:${it.photo.pos}` })
    : h('span', { class: 'ac-fig', html: it.figure || '' }));
  const stars = (n) => h('span', { class: 'ac-stars', role: 'img', 'aria-label': `${n} trên 3 sao` }, [1, 2, 3].map((i) => h('i', { class: i <= n ? 'on' : '' }, icon('star', 14))));

  function card(it, isNext) {
    const pic = picture(it);
    if (it.state === 'done' && it.stars == null) pic.append(h('span', { class: 'ac-done' }, icon('check', 15)));
    if (it.state === 'doing') pic.append(h('span', { class: 'ac-bar' }, h('i', { style: `width:${Math.max(6, Math.round(it.progress * 100))}%` })));
    const meta = it.stars != null ? stars(it.stars)
      : it.steps ? h('span', { class: 'ac-meta' }, it.state === 'done' ? 'Đã học xong' : it.state === 'doing' ? `Đang học, bước ${it.step + 1}/${it.steps}` : `${it.steps} bước`)
        : h('span', { class: 'ac-meta' }, it.stat || 'Chưa tập');
    return h('button', { class: `ac-card${isNext ? ' next' : ''}`, type: 'button', onclick: () => openItem(it.room, it.id) },
      pic, h('span', { class: 'ac-t' }, it.title), h('span', { class: 'ac-s' }, it.summary), meta);
  }
  const grid = (items, next) => h('div', { class: 'ac-grid' }, items.map((it) => card(it, next && next.room === it.room && next.id === it.id)));
  const intro = (title, text, stat) => h('div', { class: 'ac-intro' }, h('h2', null, title), h('p', null, text), stat && h('p', { class: 'ac-stat' }, stat));

  // ---------------------------------------------------------- sections
  function path(d) {
    const n = d.next, t = d.totals, done = t.lessonsDone + t.aimDone, all = t.lessonsTotal + t.aimTotal, p = d.heroPhoto;
    const credits = new Map();
    for (const x of [p, ...d.chapters.flatMap((c) => c.items.map((i) => i.photo))]) if (x) credits.set(`${x.credit} (${x.license})`, 1);
    return [
      h('div', { class: 'ac-hero' },
        p && h('img', { class: 'ac-hero-img', src: p.src, alt: p.alt, draggable: 'false', style: `object-position:${p.pos}` }),
        h('div', { class: 'ac-hero-words' },
          h('p', { class: 'ac-kicker' }, n ? `${n.no}, chương ${n.chapter}` : 'Lộ trình đã xong'),
          h('h2', null, n ? n.title : 'Bạn đã học hết các bài'),
          h('p', { class: 'ac-lead' }, n ? n.summary : 'Giờ là lúc luyện các thế bi kinh điển, không có vạch ngắm.'),
          h('button', { class: 'ac-primary', type: 'button', onclick: () => (n ? openItem(n.room, n.id) : show('positions')) }, icon('play', 19),
            !n ? 'Luyện thế bi' : n.state === 'doing' ? `Học tiếp bước ${n.step + 1}/${n.steps}` : done ? 'Học bài này' : 'Bắt đầu học'),
          h('div', { class: 'ac-total' }, h('span', { class: 'ac-track' }, h('i', { style: `width:${Math.round((100 * done) / all)}%` })), h('span', null, `${done}/${all} bài`)))),
      ...d.chapters.map((c) => h('section', { class: 'ac-chapter' },
        h('div', { class: 'ac-chapter-h' }, h('h3', null, c.title), h('p', null, c.blurb),
          h('p', { class: 'ac-stat' }, `${c.items.filter((i) => i.state === 'done').length}/${c.items.length} bài`)),
        grid(c.items, n))),
      credits.size ? h('p', { class: 'ac-credits' }, `Ảnh: ${[...credits.keys()].join('; ')}. Các ảnh đã được cắt khung.`) : null,
    ];
  }
  function room(d, id) {
    const r = d.rooms.find((x) => x.room === id), groups = [];
    for (const it of r.items) {                    // positions come in levels, the others in one list
      const g = groups.find((x) => x.name === it.level) || (groups.push({ name: it.level, items: [] }), groups[groups.length - 1]);
      g.items.push(it);
    }
    return [intro(r.title, r.summary, r.stat), ...groups.map((g) => h('section', { class: 'ac-group' }, g.name && h('h3', null, g.name), grid(g.items)))];
  }
  function practice(d) {
    return [intro('Phòng tập', 'Không có bài, không chấm điểm. Bạn tự chọn thế bi và đánh theo ý mình.'),
      h('div', { class: 'ac-rooms' }, ['free', 'coach'].map((id) => {
        const r = d.rooms.find((x) => x.room === id);
        return h('button', { class: 'ac-room', type: 'button', onclick: () => openItem(id) }, picture(r), h('span', { class: 'ac-room-w' }, h('span', { class: 'ac-t' }, r.title), h('span', { class: 'ac-s' }, r.summary)));
      }))];
  }
  function help(d) {
    return [intro(d.help.title, 'Mọi cách điều khiển bàn trong bài học và khi chơi.'),
      h('dl', { class: 'ac-keys' }, d.help.rows.map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, v))))];
  }

  // ---------------------------------------------------------- navigation
  function render(top) {
    const d = data();
    tabs.replaceChildren(...TABS.map(([id, label]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(id === section), onclick: () => show(id) }, label || d.help.title)));
    body.replaceChildren(...(section === 'path' ? path(d) : section === 'practice' ? practice(d) : section === 'help' ? help(d) : room(d, section)).filter(Boolean));
    body.scrollTop = top;
    el.classList.toggle('scrolled', top > 8);
    tabs.querySelector('[aria-selected="true"]').scrollIntoView({ block: 'nearest', inline: 'center' });
    if (!d.photosReady) d.whenPhotos.then(() => { if (open) refresh(); });   // the first paint may come before the photo list
  }
  function show(id) {
    section = TABS.some(([t]) => t === id) ? id : 'path';
    scrolls[section] = 0;
    render(0);
    body.classList.remove('swap'); void body.offsetWidth; body.classList.add('swap');
  }
  function refresh() { if (open) render(body.scrollTop); }
  function openAt(id) {
    if (id && !TABS.some(([t]) => t === id)) id = 'path';
    clearTimeout(hideTimer);
    if (id) section = id;
    open = true;
    el.hidden = false; el.classList.remove('leaving');
    render(scrolls[section] || 0);
    body.focus({ preventScroll: true });
  }
  function close({ animate = true } = {}) {
    if (!open) return;
    open = false;
    clearTimeout(hideTimer);
    const end = () => { el.hidden = true; el.classList.remove('leaving'); body.replaceChildren(); };
    if (!animate) { end(); return; }
    el.classList.add('leaving');
    hideTimer = setTimeout(end, EXIT_MS);
  }
  /** One level up: another tab goes to the path, the path leaves the hub. */
  function back() {
    if (!open) return false;
    if (section !== 'path') show('path'); else { close(); onClose(); }
    return true;
  }
  return { open: openAt, close, back, refresh, isOpen: () => open };
}
