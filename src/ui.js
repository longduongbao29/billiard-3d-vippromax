// DOM UI: top bar and its popovers, the full-screen pause menu (☰), power slider, shoot cluster, spin picker, status pill, toast, help overlay.
// No game logic here: it calls handlers. The bottom centre of the stage stays empty on purpose: the player's cue is drawn there.
import { icon, iconHtml } from './icons.js';
import { rackSvg, BACK_VIEWS } from './menu.js';
import { rangeRow, viewEditorButton } from './view-editor.js';

const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else e.setAttribute(k, v);
  }
  e.append(...kids);
  return e;
};

const HELP = [
  ['Ngắm', [
    ['Kéo chuột trái ngang', 'Xoay hướng ngắm (giữ Shift để chỉnh tinh, chậm 10 lần)'],
    ['{left} / {right}', 'Xoay hướng ngắm từng bước (Shift = bước nhỏ)'],
    ['Nhấp lên mặt bàn (góc nhìn Từ trên)', 'Ngắm thẳng vào điểm đó'],
  ]],
  ['Lực & đánh bi', [
    ['Giữ {charge}', 'Lực tăng dần (gậy kéo lùi); thả phím để đánh'],
    ['Kéo thanh Lực (góc trái dưới)', 'Kéo cây cơ xuống để tăng lực; khi thanh đang được chọn, ↑ / ↓ chỉnh từng 1%'],
    ['{shoot} / nút Bắn', 'Đánh với lực đang đặt; giữ nút Bắn để tăng lực, thả để đánh'],
  ]],
  ['Áp phê (xoáy bi)', [
    ['Biểu tượng bi cái (góc phải dưới)', 'Mở bảng áp phê lớn; kéo đầu cơ để đặt điểm chạm'],
    ['Về giữa / nhấp đúp', 'Trả điểm chạm về đúng tâm bi'],
    ['{spinUp} / {spinDown}', 'Theo (trên) / Kéo (dưới)'],
    ['{spinLeft} / {spinRight}', 'Trái / Phải'],
  ]],
  ['Góc nhìn', [
    ['{cam1} — Đứng nhìn', 'Đứng sau bi cái, nhìn xuống cú đánh'],
    ['{cam2} — Xuống bộ', 'Cúi xuống bộ, mắt nằm trên đường ngắm (góc ngắm chính)'],
    ['{cam3} — Từ trên', 'Nhìn toàn bàn từ trên xuống'],
    ['{cam4} — Tự do', 'Chuột trái xoay, chuột phải kéo, lăn chuột zoom'],
    ['{cam5} — Nhìn độ chồng', 'Nhìn từ xa dọc đường cơ, ngang tầm bi: bi cái che mất bao nhiêu phần bi mục tiêu = độ chồng (lăn chuột zoom)', 'overlap'],
    ['Lăn chuột', 'Đổi độ cao + khoảng cách trong góc Đứng / Xuống bộ'],
    ['Chuột phải + kéo', 'Nghiêng / xoay nhẹ tầm nhìn'],
    ['Kéo khi bi đang lăn', 'Đi vòng quanh bàn để xem (góc Đứng / Xuống bộ)'],
    ['{resetView}', 'Đặt lại góc nhìn mặc định'],
    ['{autoTop}', 'Bật / tắt Tự về Trên: chuyển sang góc Từ trên khi bi lăn và ở lại đó sau khi bi dừng (muốn tự rời đi thì chọn góc ở mục Bi dừng thì về)'],
  ]],
  ['Hỗ trợ ngắm', [
    ['{guide}', 'Đổi mức gợi ý: Đường đi → Bi ma → Tắt', 'guide'],
    ['{aimLine}', 'Bật / tắt đường ngắm (tia từ bi cái)', 'guide'],
  ], 'guide'],
  ['Khác', [
    ['{place}', 'Sắp bi: kéo bi bất kỳ trên mặt bàn (Esc để thoát)', 'place'],
    ['Đặt lại', 'Khôi phục thế bi trước cú đánh', 'undo'],
    ['Xem lại', 'Xem lại cú vừa đánh', 'replay'],
    ['{mute}', 'Bật / tắt âm thanh'],
    ['Esc', 'Đóng bảng đang mở, hủy chọn, thoát sắp bi'],
    ['{emotes}', 'Meme có tiếng'],
    ['{help}', 'Hiện / ẩn bảng này'],
  ]],
];

const HELP_ICON = { 'Ngắm': 'crosshair', 'Lực & đánh bi': 'zap', 'Áp phê (xoáy bi)': 'target-dot', 'Góc nhìn': 'eye', 'Hỗ trợ ngắm': 'route', 'Khác': 'keyboard' };

const TOUCH_HELP = [
  ['Vuốt một ngón trên bàn', 'Ngắm nhanh: vuốt chậm xoay ít, vuốt nhanh xoay nhiều (góc Từ trên: chạm để ngắm thẳng vào điểm đó)'],
  ['Nút ◀ ▶', 'Ngắm chậm, chính xác: mỗi chạm 0,05°; giữ để xoay chậm khoảng 1°/giây, giữ lâu sẽ nhanh dần'],
  ['Chạm nút Bắn', 'Đánh ngay với lực đang đặt'],
  ['Giữ nút Bắn', 'Lực tăng dần (gậy kéo lùi); thả tay để đánh'],
  ['Kéo thanh Lực (góc trái dưới)', 'Kéo cây cơ xuống để tăng lực rồi chạm Bắn'],
  ['Chạm biểu tượng bi cái', 'Mở bảng áp phê lớn; kéo đầu cơ, bấm mũi tên để nhích, chạm Giữa để trả về tâm bi'],
  ['Chụm / mở hai ngón', 'Zoom gần / xa (góc Đứng, Xuống bộ, Từ trên)'],
  ['Kéo hai ngón', 'Nghiêng / xoay nhẹ tầm nhìn'],
  ['Góc Tự do', 'Một ngón xoay, hai ngón zoom và kéo bàn'],
  ['Góc Nhìn độ chồng', 'Nhìn dọc đường cơ ngang tầm bi: phần bi mục tiêu bị bi cái che = độ chồng. Vuốt / ◀ ▶ để ngắm, chụm hai ngón để zoom', 'overlap'],
  ['Nút ☰', 'Tạm dừng: tiếp tục, cài đặt, hướng dẫn, về menu chính'],
  ['Nút Học viện', 'Bài học và bài tập'],
];

const SNAP_CENTRE = 0.09, SNAP_AXIS = 0.06;
const POWER_REACH = 0.9;           // full force is a little above the lower end of the slot
const SPIN_STEP = 0.1;             // one press on the pad of the spin picker

export function createUI(stage, hd) {
  const root = document.documentElement;
  const appEl = document.getElementById('app');
  const aside = document.getElementById('side-panel');
  // a control can sit in a top bar popover and in the pause menu: each name keeps every copy so they never disagree
  const buttons = { reset: [], replay: [], place: [], aimLine: [], mute: [], autoTop: [], back: {}, help: [], cam: {}, guide: {}, quality: {} };
  const keep = (list, b) => { list.push(b); return b; };
  let pauseOpen = false, returnFocus = null;
  let curLocks = {}, allowedCams = null, curState = 'aiming', canReplay = false, compact = false;
  let inHand = false;             // the state is placing, and only because the rules gave ball in hand

  // shortcut hints show the keys the player has chosen (keys.js)
  const hints = [];
  const hint = (b, set, act) => { const f = () => { if (b) set(hd.keys.label(act)); }; hints.push(f); f(); };
  hd.keys.onChange(() => hints.forEach((f) => f()));
  const mkBtn = ({ label, ic, title = label, key, lock, cls = '', onClick }) => {
    const b = h('button', { class: ('btn ' + cls).trim(), type: 'button', 'aria-label': title, title });
    if (key) hint(b, (k) => { b.title = `${title} (${k})`; }, key);
    if (ic) b.append(h('span', { class: 'ico' }, icon(ic, 18)));
    if (label) b.append(h('span', { class: 'lbl', text: label }));
    if (lock) b.dataset.lock = lock;
    // blur: Space / Enter belong to the cue. Inside the open pause menu the keyboard stays where it is.
    if (onClick) b.addEventListener('click', (e) => { onClick(e); if (!pauseOpen) b.blur(); });
    return b;
  };
  const mkSwitch = ({ label, ic, key, lock, note = '', onClick }) => {
    const text = h('span', { class: 'sw-text' }, h('span', { class: 'lbl', text: label }));
    if (note) text.append(h('small', { text: note }));
    const b = h('button', { class: 'row-btn switch', type: 'button', role: 'switch', 'aria-checked': 'false', 'aria-label': label, title: label },
      h('span', { class: 'ico' }, icon(ic, 18)), text, h('span', { class: 'knob' }));
    if (key) hint(b, (k) => { b.title = `${label} (${k})`; }, key);
    if (lock) b.dataset.lock = lock;
    b.addEventListener('click', () => { onClick(); if (!pauseOpen) b.blur(); });
    return b;
  };
  const section = (title, ...kids) => h('div', { class: 'sec' }, h('div', { class: 'sec-title', text: title }), ...kids);

  // ---------- top bar controls
  const goHome = () => { setMenu(false); hd.home(); };
  const mkReset = (opts) => keep(buttons.reset, mkBtn({ label: 'Đặt lại', ic: 'rotate-ccw', title: 'Đặt lại thế bi trước cú đánh', lock: 'undo', onClick: () => { setMenu(false); hd.reset(); }, ...opts }));
  const mkReplay = (opts) => keep(buttons.replay, mkBtn({ label: 'Xem lại', ic: 'history', title: 'Xem lại cú vừa đánh', lock: 'replay', onClick: () => { setMenu(false); hd.replay(); }, ...opts }));
  buttons.home = mkBtn({ label: 'Menu', ic: 'home', title: 'Menu chính', onClick: goHome });
  const tableBtn = mkBtn({ label: 'Bàn', ic: 'triangle', title: 'Bàn: xếp bi, sắp bi', lock: 'place', cls: 'has-pop' });

  const camDefs = [['stand', 'Đứng nhìn', 'cam1', 'eye'], ['stance', 'Xuống bộ', 'cam2', 'person-standing'], ['top', 'Từ trên', 'cam3', 'layout-grid'], ['free', 'Tự do', 'cam4', 'orbit'], ['overlap', 'Nhìn độ chồng', 'cam5', 'balls-overlap']];
  for (const [m, label, key, ic] of camDefs) buttons.cam[m] = [mkBtn({ label, ic, key, lock: 'camera', cls: 'cam-btn', onClick: () => hd.camera(m) })];

  const guideBtn = mkBtn({ label: 'Gợi ý', ic: 'route', title: 'Gợi ý ngắm', lock: 'guide', cls: 'has-pop' });
  const trainBtn = mkBtn({ label: 'Học viện', ic: 'graduation-cap', onClick: () => { setMenu(false); if (hd.academy) hd.academy(); else hd.panelToggle(); } });
  trainBtn.id = 'train-btn';
  const moreBtn = mkBtn({ label: '', title: 'Tạm dừng và cài đặt' });
  moreBtn.append(h('span', { class: 'burger', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')));
  moreBtn.id = 'menu-btn';
  moreBtn.setAttribute('aria-haspopup', 'dialog');
  moreBtn.setAttribute('aria-expanded', 'false');

  // no toolbar: icon buttons float on the picture. A custom tooltip (data-tip) replaces the grey native one.
  const tip = (b, text, key) => { b.removeAttribute('title'); b.dataset.tip = text; if (key) hint(b, (k) => { b.removeAttribute('title'); b.dataset.tip = `${text}  ·  ${k}`; }, key); b.classList.add('hud-btn'); return b; };
  const tbReset = tip(mkReset(), 'Đặt lại'), tbReplay = tip(mkReplay(), 'Xem lại');
  tip(buttons.home, 'Menu chính'); buttons.home.classList.add('round');
  tip(tableBtn, 'Bàn: xếp bi, sắp bi'); tip(guideBtn, 'Gợi ý ngắm', 'guide'); tip(trainBtn, 'Học viện');
  tip(moreBtn, 'Tạm dừng và cài đặt'); moreBtn.classList.add('round');
  for (const [m, label, key] of camDefs) tip(buttons.cam[m][0], label, key);
  const camInd = h('span', { class: 'cam-ind', 'aria-hidden': 'true' });
  const tbLeft = h('div', { class: 'tb-group', id: 'tb-left' }, buttons.home, tableBtn, tbReset, tbReplay);
  const tbCam = h('div', { class: 'tb-group', id: 'tb-cam', role: 'group', 'aria-label': 'Góc nhìn' }, camInd, ...Object.values(buttons.cam).flat());
  const tbRight = h('div', { class: 'tb-group', id: 'tb-right' }, guideBtn, trainBtn, moreBtn);
  const bar = h('div', { id: 'topbar' }, tbLeft, tbCam, tbRight);
  const scrim = h('div', { id: 'hud-scrim', 'aria-hidden': 'true' });

  // ---------- settings controls, built once per place they appear
  const RACKS = [['8 bi', '8ball', 'triangle'], ['9 bi', '9ball', 'triangle'], ['3 băng', '3cushion', 'circle'], ['Chỉ bi cái', 'empty', 'circle']];
  const art = (type) => { const e = h('span', { class: 'pm-art' }); e.innerHTML = rackSvg(type, false); return e; };
  const mkRack = ([label, type, ic], drawn) => {
    const b = mkBtn({ label, ic: drawn ? null : ic, lock: 'place', cls: drawn ? 'pm-rack' : 'tile', onClick: () => { setMenu(false); hd.rack(type); } });
    if (drawn) b.prepend(art(type));
    return b;
  };
  const mkPlace = (drawn) => {
    const b = keep(buttons.place, mkBtn({ label: 'Sắp bi', ic: drawn ? null : 'hand', title: 'Sắp bi (kéo bi trên bàn)', key: 'place', lock: 'place',
      cls: drawn ? 'pm-rack' : 'wide-btn', onClick: () => { setMenu(false); hd.place(); } }));
    if (drawn) b.prepend(art('place'));
    return b;
  };
  const mkGuideSeg = () => h('div', { class: 'seg' }, ...[['full', 'Đường đi'], ['ghost', 'Bi ma'], ['off', 'Tắt']]
    .map(([g, label]) => keep(buttons.guide[g] ||= [], mkBtn({ label, lock: 'guide', onClick: () => hd.guide(g) }))));
  const mkAimLine = () => keep(buttons.aimLine, mkSwitch({ label: 'Đường ngắm', ic: 'crosshair', key: 'aimLine', lock: 'guide', onClick: () => hd.aimLine() }));

  const mkPop = (id, label) => h('div', { id, class: 'pop', role: 'dialog', 'aria-label': label });
  const popTable = mkPop('pop-table', 'Bàn'), popGuide = mkPop('pop-guide', 'Gợi ý ngắm');
  popTable.append(section('Xếp bi', h('div', { class: 'grid2' }, ...RACKS.map((r) => mkRack(r, false))), mkPlace(false)));
  popGuide.append(section('Gợi ý ngắm (G)', mkGuideSeg(), mkAimLine()));
  stage.append(scrim, bar, popTable, popGuide);

  // ---------- camera capsule: a brass pill slides under the current view; the cells make room for its name (FLIP)
  const camCells = Object.values(buttons.cam).flat();
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let indPlaced = false;
  function placeInd() {
    const a = camCells.find((b) => b.classList.contains('active') && !b.hidden);
    camInd.style.opacity = a && a.offsetWidth ? '1' : '0';
    if (!a || !a.offsetWidth) return;
    camInd.style.width = a.offsetWidth + 'px';
    camInd.style.transform = `translateX(${a.offsetLeft}px)`;
    // the first placement must not slide in from the left edge
    if (!indPlaced) { indPlaced = true; void camInd.offsetWidth; camInd.classList.add('live'); }
  }
  function flipCam(change) {
    const before = camCells.map((b) => (b.offsetWidth ? b.getBoundingClientRect().left : null));
    change();
    for (const b of camCells) for (const an of b.getAnimations()) if (an.id === 'flip') an.cancel();
    if (!reduced()) camCells.forEach((b, i) => {
      if (before[i] === null || !b.offsetWidth) return;
      const dx = before[i] - b.getBoundingClientRect().left;
      if (Math.abs(dx) > 1) b.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { id: 'flip', duration: 320, easing: 'cubic-bezier(.34, 1.25, .5, 1)' });
    });
    placeInd();
  }
  new ResizeObserver(placeInd).observe(tbCam);

  // ---------- pause menu: the whole app, above the side panel too. Actions left, settings right, the table faintly between.
  const act = (label, ic, cls, onClick) => mkBtn({ label, ic, cls: ('pm-act ' + cls).trim(), onClick });
  const resumeBtn = act('Tiếp tục', 'play', 'pm-primary', () => setMenu(false));
  const helpBtn = keep(buttons.help, act('Hướng dẫn', 'circle-help', '', () => hd.help()));
  const pmLeft = h('nav', { class: 'pm-actions', 'aria-label': 'Tạm dừng' },
    h('h2', { class: 'pm-title', text: 'Tạm dừng' }), resumeBtn,
    mkReset({ cls: 'pm-act' }), mkReplay({ cls: 'pm-act' }), ...(hd.looks ? [act('Đổi gậy, bi, bàn, cảnh', 'cue', '', () => hd.looks())] : []), helpBtn, act('Về menu chính', 'home', 'pm-home', goHome));
  const group = (cls, title, ...kids) => h('section', { class: 'pm-group ' + cls }, ...(title ? [h('h3', { text: title })] : []), ...kids);
  const pmTable = group('pm-table', 'Xếp bi', h('div', { class: 'pm-racks' }, ...RACKS.map((r) => mkRack(r, true)), mkPlace(true)));
  const pmNote = h('p', { class: 'pm-note', text: 'Đang thi đấu: gợi ý ngắm, đặt lại và xếp bi được tắt.' });
  const pmGuide = group('pm-guide', 'Gợi ý ngắm', h('div', { class: 'pm-pair' }, mkGuideSeg(), mkAimLine()));
  const volRow = hd.volume && rangeRow({ label: 'Tiếng bàn bi-a', min: 0, max: hd.volume.max, step: 0.05, value: hd.volume.get(), format: (v) => Math.round(v * 100) + '%', onInput: (v) => hd.volume.set(v) });
  volRow?.addEventListener('change', () => hd.volume.sample());
  const sensRow = hd.sens && rangeRow({ label: 'Độ nhạy vuốt ngắm', min: hd.sens.min, max: hd.sens.max, step: 0.05, value: hd.sens.get(), format: (v) => Math.round(v * 100) + '%', onInput: (v) => hd.sens.set(v) });
  const pmSys = group('pm-sys', '',
    ...[volRow, sensRow].filter(Boolean),
    h('div', { class: 'pm-pair pm-switches' },
      keep(buttons.mute, mkSwitch({ label: 'Âm thanh', ic: 'volume-2', key: 'mute', onClick: () => hd.mute() })),
      keep(buttons.autoTop, mkSwitch({ label: 'Tự về Trên', ic: 'circle-play', key: 'autoTop', note: 'Đánh xong chuyển sang góc Từ trên', onClick: () => hd.autoTop() }))),
    ...(hd.autoBack ? [h('div', { class: 'pm-gfx pm-back' }, h('span', { text: 'Bi dừng thì về' }), h('div', { class: 'seg' }, ...BACK_VIEWS
      .map(([to, label, full]) => keep(buttons.back[to] ||= [], mkBtn({ label, title: full, onClick: () => hd.autoBack(to) })))))] : []),
    h('div', { class: 'pm-gfx' }, h('span', { text: 'Đồ họa' }), h('div', { class: 'seg' }, ...[['lite', 'Máy yếu'], ['smooth', 'Mượt'], ['sharp', 'Nét'], ['ultra', 'Rất nét']]
      .map(([q, label]) => keep(buttons.quality[q] ||= [], mkBtn({ label, title: 'Đồ họa: ' + label, onClick: () => hd.quality(q) }))))),
    ...(hd.viewEditor ? [viewEditorButton(() => hd.viewEditor())] : []));
  const pause = h('div', { id: 'menu', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Tạm dừng và cài đặt' },
    pmLeft, h('div', { class: 'pm-settings' }, pmTable, pmNote, pmGuide, pmSys));
  // nothing pressed or scrolled here may swing the aim or zoom the table underneath
  pause.addEventListener('pointerdown', (e) => e.stopPropagation());
  pause.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  appEl.append(pause);

  moreBtn.addEventListener('click', (e) => {
    volRow?.set(hd.volume.get()); sensRow?.set(hd.sens.get());   // may have been changed in the main menu
    if (e.detail) moreBtn.blur();   // a mouse / touch opener gets no focus back; a keyboard one does
    setMenu(true);
  });

  function setPause(on) {
    if (on === pauseOpen) return;
    pauseOpen = on;
    moreBtn.setAttribute('aria-expanded', String(on));
    appEl.classList.toggle('paused', on);   // the HUD fades away: only the table shows between the columns
    if (on) {
      returnFocus = document.activeElement !== document.body ? document.activeElement : null;
      applyState();
      pause.classList.add('show');
      resumeBtn.focus({ preventScroll: true });
    } else {
      const inside = pause.contains(document.activeElement);
      pause.classList.remove('show');
      if (inside) { document.activeElement.blur(); returnFocus?.focus({ preventScroll: true }); }
    }
    hd.menuOpen?.(on);
  }

  // Focus can fall to <body> (a press on blank space), from where Space would charge a shot behind the menu: so the
  // keys are stopped at the window, before app.js sees them. Esc and ? pass: app.js closes the menu / the help.
  window.addEventListener('keydown', (e) => {
    if (!pauseOpen || e.key === 'Escape' || e.key === '?') return;
    e.stopPropagation();
    const scope = overlay.classList.contains('show') ? overlay : pause;
    if (e.key === 'Tab') {
      const list = [...scope.querySelectorAll('button')].filter((b) => !b.disabled && b.offsetParent);
      if (!list.length) return;
      e.preventDefault();
      const i = list.indexOf(document.activeElement), d = e.shiftKey ? -1 : 1;
      list[i < 0 ? 0 : (i + d + list.length) % list.length].focus();
    } else if ((e.key === ' ' || e.key === 'Enter') && !scope.contains(document.activeElement)) e.preventDefault();
  }, true);

  // ---------- power: one vertical bar that is the slider. It only ever draws what setPower() was told.
  const powerPct = h('b', { text: '0%' }), powerSpeed = h('span', { text: '—' });
  const powerFill = h('div', { id: 'power-fill' }), powerCue = h('img', { alt: '', draggable: 'false' }), powerThumb = h('div', { id: 'power-thumb' }, powerCue), powerLast = h('div', { id: 'power-last', title: 'Lực cú trước' });
  const powerTrack = h('div', { id: 'power-track' }, h('div', { class: 'rail' }, powerFill, powerThumb), powerLast);
  const powerHit = h('div', { id: 'power-slider', role: 'slider', tabindex: '0', 'aria-label': 'Lực đánh', 'aria-orientation': 'vertical', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' }, powerTrack);
  const powerPanel = h('div', { id: 'power-panel', class: 'ctl-box' }, h('div', { class: 'next-hint', text: 'Chỉnh cho cú sau' }),
    h('div', { id: 'power-label' }, powerPct, powerSpeed), powerHit, h('div', { class: 'cap', text: 'Lực' }));
  powerPanel.dataset.lock = 'power';
  stage.append(powerPanel);
  let powerF = 0, powerKey = '', powerDrag = null;
  const powerFromEvent = (e) => {
    const rc = powerTrack.getBoundingClientRect();
    hd.powerSlider(Math.min(1, Math.max(0, (e.clientY - rc.top) / rc.height / POWER_REACH)));
  };
  powerHit.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || powerDrag !== null) return;
    e.preventDefault();
    powerDrag = e.pointerId; powerHit.setPointerCapture(e.pointerId);
    powerFromEvent(e);
  });
  powerHit.addEventListener('pointermove', (e) => { if (powerDrag === e.pointerId) powerFromEvent(e); });
  const endPower = (e) => { if (powerDrag === e.pointerId) powerDrag = null; };
  powerHit.addEventListener('pointerup', endPower);
  powerHit.addEventListener('pointercancel', endPower);
  powerHit.addEventListener('lostpointercapture', endPower);
  powerHit.addEventListener('keydown', (e) => {
    const d = { ArrowUp: 0.01, ArrowDown: -0.01, PageUp: 0.1, PageDown: -0.1 }[e.key];
    if (!d) return;
    e.preventDefault(); e.stopPropagation();
    hd.powerSlider(Math.min(1, Math.max(0, powerF + d)));
  });

  // ---------- bottom right: aim readout, spin icon, ◀ ▶ (touch), Bắn
  // press-and-hold button: down() on press, up() on release / cancel / lost capture (exactly once per press)
  const holdBtn = (b, down, up) => {
    let id = null;
    const end = (e) => { if (id !== null && (!e || e.pointerId === id)) { id = null; b.classList.remove('down'); up(); } };
    b.addEventListener('pointerdown', (e) => {
      if (id !== null || b.disabled || e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      id = e.pointerId; b.classList.add('down');
      try { b.setPointerCapture(id); } catch (_) { /* ignore */ }
      down();
    });
    b.addEventListener('pointerup', end); b.addEventListener('pointercancel', end); b.addEventListener('lostpointercapture', end);
  };
  const mkArrow = (ic, dir) => {
    const name = dir < 0 ? 'Ngắm sang trái' : 'Ngắm sang phải';
    const b = h('button', { class: 'tc-btn tc-arrow', type: 'button', 'aria-label': name, title: name }, icon(ic, 26));
    b.dataset.lock = 'aim';
    holdBtn(b, () => hd.nudgeStart(dir), () => hd.nudgeEnd());
    return b;
  };
  const aimOut = h('div', { id: 'aim-readout', title: 'Hướng ngắm' });
  const miniSpin = h('canvas', { 'aria-hidden': 'true' });
  const spinBtn = h('button', { id: 'spin-btn', type: 'button', 'aria-label': 'Áp phê (xoáy bi)', title: 'Áp phê (xoáy bi)', 'aria-expanded': 'false' }, miniSpin);
  spinBtn.dataset.lock = 'spin';
  const shootBtn = h('button', { class: 'tc-btn', id: 'shoot-btn', type: 'button', 'aria-label': 'Bắn', title: 'Bắn (Enter) — giữ để tăng lực' }, icon('cue', 22), h('span', { text: 'Bắn' }));
  shootBtn.dataset.lock = 'shoot';
  holdBtn(shootBtn, () => hd.shootPress(), () => hd.shootRelease());
  const jumpBtn = h('button', { id: 'jump-btn', type: 'button', 'aria-label': 'Sút tê: nâng gậy cho bi cái nhảy', title: 'Sút tê: nâng gậy cho bi cái nhảy qua bi chắn (J)', 'aria-expanded': 'false' }, icon('jump', 24), h('b'));
  jumpBtn.dataset.lock = 'spin';
  jumpBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
  jumpBtn.addEventListener('click', () => { if (!popJump.classList.contains('show')) hd.jumpOpen(); });
  const cluster = h('div', { id: 'shoot-cluster', class: 'ctl-box' }, aimOut, h('div', { id: 'tip-row' }, jumpBtn, spinBtn),
    h('div', { id: 'arrows' }, mkArrow('chevron-left', -1), mkArrow('chevron-right', 1)), shootBtn);
  stage.append(cluster);

  // ---------- spin picker
  const spinCanvas = h('canvas', { id: 'spin-canvas', 'aria-label': 'Kéo đầu cơ để chọn điểm chạm đầu cơ' });
  const spinLabel = h('div', { id: 'spin-label', 'aria-live': 'polite', text: 'Giữa bi' });
  const spinClose = h('button', { class: 'btn icon-only', type: 'button', 'aria-label': 'Đóng', title: 'Đóng (Esc)' }, icon('x', 18));
  const spinHint = h('div', { id: 'spin-hint' });
  // one round pad: the sides move the point a step, the middle brings it back
  const nudge = (dx, dy) => {
    let x = spin.x + dx * SPIN_STEP, y = spin.y + dy * SPIN_STEP;
    const n = Math.max(1, Math.hypot(x, y));
    hd.spin(Math.round(x / n * 100) / 100 + 0, Math.round(y / n * 100) / 100 + 0);
  };
  const pad = h('div', { class: 'spin-pad' }, ...[['up', 'Theo thêm', 0, 1], ['left', 'Trái thêm', -1, 0], ['right', 'Phải thêm', 1, 0], ['down', 'Kéo thêm', 0, -1]].map(([dir, label, dx, dy]) => {
    const b = h('button', { type: 'button', class: `sp-${dir}`, 'aria-label': label, title: label }, icon('chevron-right', 20));
    b.addEventListener('click', () => nudge(dx, dy));
    return b;
  }));
  const recentre = h('button', { id: 'spin-centre', type: 'button', 'aria-label': 'Về giữa bi', title: 'Về giữa bi' }, 'Giữa');
  recentre.addEventListener('click', () => hd.spin(0, 0));
  pad.append(recentre);
  const popSpin = mkPop('pop-spin', 'Áp phê');
  popSpin.append(h('div', { class: 'spin-head' }, h('b', { text: 'Áp phê' }), h('span', { class: 'next-hint', text: 'Chỉnh cho cú sau' }), spinClose),
    spinCanvas, h('div', { class: 'spin-side' }, h('div', { class: 'spin-read' }, spinLabel, spinHint), pad));
  popSpin.dataset.lock = 'spin';
  stage.append(popSpin);
  spinClose.addEventListener('click', () => { setMenu(false); spinClose.blur(); });

  let spin = { x: 0, y: 0 }, ballPx = 240, spinDrag = null;
  const css = getComputedStyle(root);
  const token = (n, fallback) => css.getPropertyValue(n).trim() || fallback;
  // drawn in CSS px on a devicePixelRatio backing store so the ball stays crisp on phones
  function paintBall(canvas, size, big) {
    const dpr = window.devicePixelRatio || 1, px = Math.round(size * dpr);
    if (canvas.width !== px) { canvas.width = canvas.height = px; }
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size, size);
    const c = size / 2, r = size / 2 - 1.5;
    const disc = (x, y, rad) => { g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); };
    // an ivory ball under a lamp: light from the upper left, a darker rim, a little light back from the cloth
    const grad = g.createRadialGradient(c - r * 0.3, c - r * 0.42, r * 0.04, c, c, r);
    grad.addColorStop(0, '#ffffff'); grad.addColorStop(0.35, '#f7f3e8'); grad.addColorStop(0.75, '#d9d2c0'); grad.addColorStop(1, '#8f8874');
    g.fillStyle = grad; disc(c, c, r); g.fill();
    const back = g.createRadialGradient(c, c + r * 1.15, r * 0.2, c, c + r * 1.15, r * 0.8);
    back.addColorStop(0, 'rgba(60,150,105,.32)'); back.addColorStop(1, 'rgba(60,150,105,0)');
    g.fillStyle = back; disc(c, c, r); g.fill();
    if (big) {
      g.lineWidth = 1; g.strokeStyle = 'rgba(70,58,34,.2)';
      for (const k of [1 / 3, 2 / 3]) { disc(c, c, r * k); g.stroke(); }
      const line = (x0, y0, x1, y1) => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
      g.strokeStyle = 'rgba(70,58,34,.28)';
      line(c - r * 0.92, c, c + r * 0.92, c); line(c, c - r * 0.92, c, c + r * 0.92);
      g.fillStyle = 'rgba(58,48,28,.62)'; g.font = '600 12px "Segoe UI", system-ui, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'center';
      const word = (t, x, y) => { const w = g.measureText(t).width; g.save(); g.fillStyle = 'rgba(226,220,205,.95)'; g.beginPath(); g.roundRect(x - w / 2 - 5, y - 9, w + 10, 18, 9); g.fill(); g.restore(); g.fillText(t, x, y + 0.5); };
      word('Theo', c, c - r * 0.84); word('Kéo', c, c + r * 0.84); word('Trái', c - r * 0.8, c); word('Phải', c + r * 0.8, c);
    }
    // the chalked tip of the cue where it will meet the ball
    const tip = big ? r * 0.13 : r * 0.2, x = c + spin.x * (r - tip), y = c - spin.y * (r - tip);
    if (big && (spin.x || spin.y)) { g.strokeStyle = 'rgba(28,98,148,.55)'; g.lineWidth = 2; g.beginPath(); g.moveTo(c, c); g.lineTo(x, y); g.stroke(); }
    g.save();
    g.shadowColor = 'rgba(30,20,0,.5)'; g.shadowBlur = tip * 0.7; g.shadowOffsetY = tip * 0.2;
    g.fillStyle = '#b98a4e'; disc(x, y, tip); g.fill();
    g.restore();
    const chalk = g.createRadialGradient(x - tip * 0.3, y - tip * 0.35, 0, x, y, tip * 0.84);
    chalk.addColorStop(0, '#6cc3f2'); chalk.addColorStop(1, '#1d6fa8');
    g.fillStyle = chalk; disc(x, y, tip * 0.82); g.fill();
    if (big) { g.fillStyle = '#fff'; disc(x, y, 2); g.fill(); }
  }
  const paintSpin = () => {
    paintBall(miniSpin, 52, false);
    if (popSpin.classList.contains('show')) paintBall(spinCanvas, ballPx, true);
  };
  const pct = (v) => Math.round(Math.abs(v) * 100) + '%';
  function setSpin(x, y, force) {
    if (!force && x === spin.x && y === spin.y) return;
    spin = { x, y };
    const parts = [];
    if (Math.abs(y) >= 0.005) parts.push(`${y > 0 ? 'Theo' : 'Kéo'} ${pct(y)}`);
    if (Math.abs(x) >= 0.005) parts.push(`${x > 0 ? 'Phải' : 'Trái'} ${pct(x)}`);
    spinLabel.textContent = parts.length ? parts.join(' · ') : 'Giữa bi';
    const told = [];
    if (y >= 0.15) told.push('Bi cái chạy theo sau khi chạm'); else if (y <= -0.15) told.push('Bi cái lùi lại sau khi chạm');
    if (Math.abs(x) >= 0.15) told.push(`${told.length ? 'dội' : 'Dội'} băng lệch ${x > 0 ? 'phải' : 'trái'}`);
    spinHint.textContent = told.join(', ') || 'Đánh thẳng, không xoáy';
    recentre.classList.toggle('active', !x && !y);
    paintSpin();
  }
  const spinFromEvent = (e) => {
    const rc = spinCanvas.getBoundingClientRect(), r = rc.width / 2 - 1.5;
    let x = (e.clientX - rc.left - rc.width / 2) / r, y = -(e.clientY - rc.top - rc.height / 2) / r;
    const n = Math.hypot(x, y);
    // finding the exact centre or a pure follow / draw / side hit by hand is hopeless without snapping
    if (n < SNAP_CENTRE) return [0, 0];
    if (n > 1) { x /= n; y /= n; }
    if (Math.abs(x) < SNAP_AXIS) x = 0;
    if (Math.abs(y) < SNAP_AXIS) y = 0;
    return [Math.round(x * 100) / 100 + 0, Math.round(y * 100) / 100 + 0];
  };
  spinCanvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    spinDrag = e.pointerId; spinCanvas.setPointerCapture(e.pointerId);
    hd.spin(...spinFromEvent(e));
  });
  spinCanvas.addEventListener('pointermove', (e) => { if (spinDrag === e.pointerId) hd.spin(...spinFromEvent(e)); });
  const endSpin = (e) => { if (spinDrag === e.pointerId) spinDrag = null; };
  spinCanvas.addEventListener('pointerup', endSpin);
  spinCanvas.addEventListener('pointercancel', endSpin);
  spinCanvas.addEventListener('lostpointercapture', endSpin);
  spinCanvas.addEventListener('dblclick', () => hd.spin(0, 0));

  // ---------- the angle of the raised cue
  const JUMP_MAX = 55, popJump = mkPop('pop-jump', 'Sút tê');
  const jumpClose = h('button', { class: 'btn icon-only', type: 'button', 'aria-label': 'Đóng', title: 'Đóng (Esc)' }, icon('x', 18));
  const jumpRow = rangeRow({ label: 'Góc nâng gậy', min: 0, max: JUMP_MAX, step: 1, value: 0, format: (v) => v + '°', onInput: (v) => hd.jump(v / JUMP_MAX) });
  const jumpText = h('p', { 'aria-live': 'polite' });
  const jumpStep = (d, label) => { const b = h('button', { class: 'btn', type: 'button', 'aria-label': label }, d < 0 ? '−1°' : '+1°'); b.addEventListener('click', () => hd.jump(Math.min(JUMP_MAX, Math.max(0, jumpDeg + d)) / JUMP_MAX)); return b; };
  const jumpFlat = h('button', { class: 'btn', type: 'button' }, 'Hạ gậy');
  jumpFlat.addEventListener('click', () => { hd.jump(0); closePops(); });
  popJump.append(h('div', { class: 'spin-head' }, h('b', { text: 'Sút tê' }), h('span', { class: 'next-hint', text: 'Chỉnh cho cú sau' }), jumpClose),
    jumpRow, jumpText, h('div', { class: 'jump-steps' }, jumpStep(-1, 'Hạ một độ'), jumpStep(1, 'Nâng một độ'), jumpFlat));
  popJump.dataset.lock = 'spin';
  stage.append(popJump);
  jumpClose.addEventListener('click', () => { closePops(); jumpClose.blur(); });
  let jumpDeg = 0;

  // ---------- popovers: at most one open
  const pops = [[popTable, tableBtn], [popGuide, guideBtn], [popSpin, spinBtn], [popJump, jumpBtn]];
  const openPop = () => pops.find(([p]) => p.classList.contains('show'));
  const isMenuOpen = () => pauseOpen || !!openPop();
  function placePop(pop, anchor) {
    const W = stage.clientWidth, H = stage.clientHeight;
    const s = stage.getBoundingClientRect(), a = anchor.getBoundingClientRect();
    if (pop === popSpin) {
      // short screens put the controls beside the ball; its size keeps the picker off the cue ball at the screen centre if it can
      const wide = H < 540;
      popSpin.classList.toggle('wide', wide);
      const room = wide ? Math.min(H - 42, W / 2 - 176) : Math.min(H - 300, 240);
      ballPx = Math.round(Math.max(200, Math.min(wide ? 250 : 240, room)));
      popSpin.style.setProperty('--ball', ballPx + 'px');
      paintSpin();
    } else if (pop !== popJump) {
      const left = anchor === tableBtn ? a.left - s.left : a.right - s.left - pop.offsetWidth;
      pop.style.left = Math.max(8, Math.min(W - pop.offsetWidth - 8, left)) + 'px';
    }
    // grow out of the button (offset* ignores the scale the popover is still animating from)
    pop.style.transformOrigin = `${a.left + a.width / 2 - s.left - pop.offsetLeft}px ${a.top + a.height / 2 - s.top - pop.offsetTop}px`;
  }
  function closePops() {
    for (const [p, a] of pops) {
      if (!p.classList.contains('show')) continue;
      p.classList.remove('show');
      a.classList.remove('open'); a.setAttribute('aria-expanded', 'false');
    }
    spinDrag = null;
  }
  let jumpSay = null;
  function paintJump(text) { jumpRow.set(jumpDeg); jumpText.textContent = text; }
  function showPop(pop, anchor) {
    setMenu(false);
    if (pop === popJump && jumpSay) paintJump(jumpSay());
    pop.classList.add('show');
    anchor.classList.add('open'); anchor.setAttribute('aria-expanded', 'true');
    placePop(pop, anchor);
  }
  // setMenu(false) closes whatever is open; setMenu(true) opens the pause menu
  function setMenu(on) {
    closePops();
    setPause(!!on);
  }
  for (const [p, a] of pops) {
    a.setAttribute('aria-expanded', 'false');
    a.addEventListener('click', () => { if (p.classList.contains('show')) closePops(); else showPop(p, a); a.blur(); });
  }
  document.addEventListener('pointerdown', (e) => {
    const cur = openPop();
    if (!cur || cur[0].contains(e.target) || cur[1].contains(e.target)) return;
    closePops();
    // a press on the table only dismisses: it must not also swing the aim
    if (e.target.closest && e.target.closest('#view')) { e.stopPropagation(); e.preventDefault(); }
  }, true);
  new ResizeObserver(() => { const cur = openPop(); if (cur) placePop(...cur); paintSpin(); }).observe(stage);

  function setCompact(on) {
    on = !!on;
    if (on === compact) return;
    closePops();   // the layout only changes under the popovers; the pause menu adapts in CSS
    compact = on;
  }

  // ---------- status pill, toast, cancel picker
  const hud = h('div', { id: 'hud', 'aria-live': 'polite' });
  const toastEl = h('div', { id: 'toast', role: 'status' });
  const cancelPickBtn = h('button', { class: 'btn', id: 'cancel-pick', type: 'button' }, icon('x', 18), h('span', { text: 'Hủy chọn' }));
  cancelPickBtn.addEventListener('click', () => { hd.cancelPick(); cancelPickBtn.blur(); });
  stage.append(hud, toastEl, cancelPickBtn);
  let toastTimer = 0, hudText = '', hudFade = 0, aimText = '', aimAt = 0;

  // ---------- help
  const card = h('div', { id: 'help-card' });
  const closeBtn = h('button', { class: 'btn', id: 'help-close', type: 'button', 'aria-label': 'Đóng', title: 'Đóng (Esc)' }, icon('x', 18), h('span', { text: 'Đóng' }));
  const needs = (el, need) => { if (need) el.dataset.need = need; return el; };
  const touchTable = h('table', {}, ...TOUCH_HELP.map(([k, d, need]) => needs(h('tr', {}, h('td', { text: k }), h('td', { text: d })), need)));
  card.append(h('div', { class: 'help-head' }, h('h2', { text: 'Điều khiển' }), closeBtn),
    h('div', { class: 'help-touch' }, h('h3', {}, icon('hand', 16), 'Điều khiển cảm ứng'), touchTable));
  const helpKey = (text) => { const e = h('kbd'); const f = () => { e.textContent = text.replace(/\{(\w+)\}/g, (_, id) => hd.keys.label(id)); }; hints.push(f); f(); return e; };
  for (const [title, rows, need] of HELP) {
    const table = h('table', {}, ...rows.map(([k, d, n]) => needs(h('tr', {}, h('td', {}, helpKey(k)), h('td', { text: d })), n)));
    card.append(needs(h('div', { class: 'help-kb' }, h('h3', {}, icon(HELP_ICON[title] || 'keyboard', 16), title), table), need));
  }
  const overlay = h('div', { id: 'help-overlay' }, card);
  overlay.addEventListener('pointerdown', (e) => { if (e.target === overlay) setHelp(false); });
  closeBtn.addEventListener('click', () => setHelp(false));
  overlay.addEventListener('pointerdown', (e) => e.stopPropagation());
  appEl.append(overlay);
  // the help lies over the pause menu (which stays, so a match stays paused) as well as over the table
  function setHelp(on) {
    on = !!on;
    if (on === overlay.classList.contains('show')) return;
    if (on) closePops();
    overlay.classList.toggle('show', on);
    for (const b of buttons.help) b.classList.toggle('active', on);
    if (pauseOpen) (on ? closeBtn : helpBtn).focus({ preventScroll: true });
  }

  // ---------- the top HUD steps back while the shot plays or the player drags to aim; near the pointer it returns
  let dragFrom = null, aiming = false;
  function paintDim() { stage.classList.toggle('hud-dim', curState === 'rolling' || aiming); }
  const view = stage.querySelector('#view');
  view?.addEventListener('pointerdown', (e) => { dragFrom = [e.clientX, e.clientY]; }, true);
  const near = (e) => stage.classList.toggle('hud-near', e.clientY - stage.getBoundingClientRect().top < bar.offsetTop + bar.offsetHeight + 40);
  window.addEventListener('pointermove', (e) => {
    near(e);
    if (dragFrom && !aiming && Math.hypot(e.clientX - dragFrom[0], e.clientY - dragFrom[1]) > 6) { aiming = true; paintDim(); }
  }, { capture: true, passive: true });
  stage.addEventListener('pointerdown', near, true);
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, (e) => {
    dragFrom = null;
    if (e.pointerType === 'touch') stage.classList.remove('hud-near');
    if (aiming) { aiming = false; paintDim(); }
  }, true);

  // ---------- HUD entrance / exit: each group leaves towards its own screen edge (CSS, .hud-off)
  const hudGroups = [scrim, tbLeft, tbCam, tbRight, powerPanel, cluster, hud, toastEl, cancelPickBtn];
  function setHudVisible(on, { animate = true } = {}) {
    on = !!on;
    if (!animate) stage.classList.add('hud-still');
    else stage.classList.remove('hud-still');
    if (!on) {
      closePops();
      if (hudGroups.some((g) => g.contains(document.activeElement))) document.activeElement.blur();
    }
    stage.classList.toggle('hud-off', !on);
    for (const g of hudGroups) g.inert = !on;
    // hud-still stays while hidden (app.css uses it to hide the HUD at once under the main menu); flush so nothing transitions
    if (!animate) { void stage.offsetWidth; if (on) stage.classList.remove('hud-still'); }
  }

  // ---------- floating panel (academy): no column of its own; the right-hand side and the camera keep clear of it
  let floating = false;
  const panelCover = () => (floating && aside && !aside.classList.contains('collapsed') && !appEl.classList.contains('academy-min') && !appEl.classList.contains('academy-cine') && aside.offsetWidth
    ? Math.max(0, stage.offsetLeft + stage.clientWidth - aside.offsetLeft) : 0);   // offset*: ignores the card's own animation
  const paintCover = () => stage.style.setProperty('--panel-cover', panelCover() + 'px');
  if (aside) new ResizeObserver(paintCover).observe(aside);
  function setPanelFloating(on = floating) {
    floating = !!on;
    appEl.classList.toggle('academy-stage', floating);
    paintCover();
  }

  // ---------- side panel (the aside itself is never written to)
  const isPanelOpen = () => !!aside && !aside.classList.contains('collapsed');
  function setPanelOpen(open) {
    if (!aside) return false;
    open = !!open;
    const changed = open !== isPanelOpen();
    aside.classList.toggle('collapsed', !open);
    appEl.classList.toggle('panel-collapsed', !open);
    trainBtn.classList.toggle('active', open);
    trainBtn.setAttribute('aria-expanded', String(open));
    paintCover();
    return changed;
  }
  setPanelOpen(false);   // hidden until the user taps 'Huấn luyện': the table gets the whole screen

  // ---------- enabled / disabled
  function applyState() {
    for (const el of [stage, pause].flatMap((r) => [...r.querySelectorAll('[data-lock]')])) {
      const on = !!curLocks[el.dataset.lock];
      el.classList.toggle('locked', on);
      if (el.tagName === 'BUTTON') el.disabled = on;
    }
    for (const [m, list] of Object.entries(buttons.cam)) {
      const off = !!curLocks.camera || !!(allowedCams && !allowedCams.includes(m));
      // a view the rules do not allow is gone; a camera the lesson merely holds is greyed out
      for (const b of list) { b.disabled = off; b.classList.toggle('locked', off); b.hidden = !!(allowedCams && !allowedCams.includes(m)); }
    }
    const replaying = curState === 'replay';
    // ball in hand: the button strikes from where the cue ball lies. Greyed out, it left phone players stuck after every foul
    shootBtn.disabled = !!curLocks.shoot || !(curState === 'aiming' || (curState === 'placing' && inHand));
    for (const b of buttons.replay) b.disabled = !!curLocks.replay || !canReplay || curState === 'rolling' || replaying;
    tbReplay.classList.toggle('unavail', tbReplay.disabled);   // on the picture it is absent until it is useful
    paintDim();
    spinBtn.disabled = !!curLocks.spin || replaying;
    powerPanel.classList.toggle('locked', !!curLocks.power || replaying);
    powerHit.setAttribute('aria-disabled', String(!!curLocks.power || replaying));
    // what is locked disappears from the pause menu, heading and all
    pmTable.hidden = !!curLocks.place;
    pmGuide.hidden = !!curLocks.guide;
    pmNote.hidden = !(curLocks.place && appEl.classList.contains('match-on'));
    // no rule above the first thing actually shown
    const groups = [pmTable, pmNote, pmGuide, pmSys];
    const first = groups.find((g) => !g.hidden);
    for (const g of groups) g.classList.toggle('pm-first', g === first);
    const gone = { guide: !!curLocks.guide, place: !!curLocks.place, undo: !!curLocks.undo, replay: !!curLocks.replay, overlap: !!allowedCams && !allowedCams.includes('overlap') };
    for (const el of overlay.querySelectorAll('[data-need]')) el.hidden = gone[el.dataset.need];
    const open = openPop();
    if (open && (open[1].classList.contains('locked') || open[1].disabled)) closePops();
  }
  const setActive = (map, key) => {
    for (const [k, list] of Object.entries(map)) for (const b of list) { b.classList.toggle('active', k === key); b.setAttribute('aria-pressed', String(k === key)); }
  };
  const aids = { level: 'full', line: true };   // the toolbar button carries a brass dot while any aim aid is on
  const paintAids = () => guideBtn.classList.toggle('aids', aids.level !== 'off' || aids.line);
  const setSwitch = (list, on) => { for (const b of list) b.setAttribute('aria-checked', String(!!on)); };

  // ---------- how much of the stage the permanent HUD covers (the 'top' camera fits the table into the rest)
  function getInsets() {
    const match = stage.querySelector('#match-bar');
    let top = bar.offsetHeight ? bar.offsetTop + bar.offsetHeight : 0;
    if (match && match.offsetHeight) {
      // the score plates stand beside the corner buttons (home on a PC, ☰ everywhere), whatever those measure; they push the
      // table down only if they are taller than the top bar
      stage.style.setProperty('--plate-l', (tbLeft.offsetWidth ? bar.offsetLeft + tbLeft.offsetLeft + tbLeft.offsetWidth + 6 : 6) + 'px');
      stage.style.setProperty('--plate-r', stage.clientWidth - (bar.offsetLeft + tbRight.offsetLeft) + 6 + 'px');
      top = Math.max(top, match.offsetTop + match.offsetHeight);
      stage.style.setProperty('--hud-y', Math.round(bar.offsetTop + bar.offsetHeight + 6) + 'px');   // status pill, toast, foul notice
    } else stage.style.removeProperty('--hud-y');
    // the captions of the academy take a strip along the bottom, their pictures one along the left
    const cine = appEl.classList.contains('academy-cine') && aside.offsetHeight ? aside.getBoundingClientRect() : null, s0 = stage.getBoundingClientRect();
    const box = cine && aside.querySelector('.tt-box'), boxRight = box && box.offsetWidth ? box.getBoundingClientRect().right - s0.left + 4 : 0;
    return {
      top: Math.round(top),
      right: Math.round(Math.max(panelCover(), cluster.offsetWidth ? stage.clientWidth - cluster.offsetLeft + 4 : 0)),
      bottom: cine ? Math.round(s0.bottom - cine.top) : (() => { const d = stage.querySelector('#fun-dock'); return d && d.offsetHeight ? stage.clientHeight - d.offsetTop + 4 : 0; })(),
      left: Math.max(Math.round(boxRight), powerPanel.offsetWidth ? Math.round(powerPanel.offsetLeft + powerPanel.offsetWidth + 4) : 0),
    };
  }

  setSpin(0, 0, true);
  applyState();

  return {
    setCameraMode: (m) => flipCam(() => setActive(buttons.cam, m)),
    setGuide: (g) => { setActive(buttons.guide, g); aids.level = g; paintAids(); },
    setAimLine: (on) => { setSwitch(buttons.aimLine, on); aids.line = !!on; paintAids(); },
    setAutoTop: (on) => setSwitch(buttons.autoTop, on),
    setAutoBack: (to) => setActive(buttons.back, to),
    setQuality: (id) => setActive(buttons.quality, id),
    /** The picture of the player's cue, tip upwards, for the force slot. */
    setCueImage: (url) => { powerCue.src = url; },
    setMuted: (m) => {
      setSwitch(buttons.mute, !m);
      for (const b of buttons.mute) b.querySelector('.ico').innerHTML = iconHtml(m ? 'volume-x' : 'volume-2', 18);
    },
    setPlacing: (on) => { for (const b of buttons.place) b.classList.toggle('active', !!on); },
    setSpin,
    /** info(): what this angle and force do, in words; asked for only while it is shown. */
    setJump(j, info) {
      jumpDeg = Math.round(j * JUMP_MAX);
      jumpBtn.classList.toggle('on', j > 0); jumpBtn.lastChild.textContent = j > 0 ? `${jumpDeg}°` : '';
      if (popJump.classList.contains('show')) paintJump(info()); else jumpSay = info;
    },
    setPower(f, speed) {
      powerF = f;
      const p = Math.round(f * 100), v = speed.toFixed(1).replace('.', ',') + ' m/s';
      const key = f.toFixed(3) + v;
      if (key === powerKey) return;
      powerKey = key;
      powerFill.style.height = powerThumb.style.top = (f * POWER_REACH * 100).toFixed(1) + '%';
      shootBtn.style.setProperty('--f', f.toFixed(3));
      powerPct.textContent = p + '%';
      powerSpeed.textContent = v;
      powerHit.setAttribute('aria-valuenow', String(p));
      powerHit.setAttribute('aria-valuetext', `${p}%, ${v}`);
    },
    setLastPower(f) {
      powerLast.style.display = f == null ? 'none' : 'block';
      if (f != null) powerLast.style.top = `${f * POWER_REACH * 100}%`;
    },
    setLocks(flags) { curLocks = flags || {}; applyState(); },
    setAllowedCameras(list) { allowedCams = list; flipCam(applyState); },
    setState(state, opts) {
      const can = !!(opts && opts.canReplay);
      const hand = !!(opts && opts.inHand);
      if (state === curState && can === canReplay && hand === inHand && stage.dataset.state) return;
      curState = state; canReplay = can; inHand = hand;
      stage.dataset.state = state;
      applyState();
    },
    setHud(t) {
      if (t === hudText) return;
      hud.textContent = hudText = t;
      // a phone has no room for a pill that stays: once read it leaves (style.css); the replay one says how to get out
      clearTimeout(hudFade); hud.classList.remove('faded');
      if (t && !t.startsWith('Đang xem lại')) hudFade = setTimeout(() => hud.classList.add('faded'), 4500);
    },
    setAim(deg) {
      const t = deg.toFixed(1).replace('.', ',') + '°';
      // Called every drawn frame, so a value skipped here is written by a later call.
      const now = performance.now();
      if (t === aimText || now - aimAt < 80) return;
      aimAt = now; aimOut.textContent = aimText = t;
    },
    getInsets,
    toast(text, ms = 2200) {
      toastEl.textContent = text; toastEl.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
    },
    setHelp, setHudVisible, setPanelFloating,
    isHelpOpen: () => overlay.classList.contains('show'),
    setCompact, setMenu, isMenuOpen, isPaused: () => pauseOpen, setPanelOpen, isPanelOpen,
    setPickerActive: (on) => cancelPickBtn.classList.toggle('show', !!on),
  };
}
