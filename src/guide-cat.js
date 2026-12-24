// "Lơ", the academy's guide: a cream cat with charcoal patches in a referee's waistcoat. It runs over the picture to whatever the
// caption is talking about and points at it with its cue. Drawn here, no files. It never takes a touch and leaves when the player aims.
const HEAD = `<g class="gc-head">
  <path d="M-19-10-23-31-5-21Z" fill="#3a3431"/><path d="M19-10 23-31 5-21Z" fill="#f3e6cf"/><path d="M17-14 20-26 9-20Z" fill="#d99a8c"/>
  <ellipse rx="23" ry="19.5" fill="#f3e6cf"/><path d="M-22.500-4C-22-16-10-20-2-19.400-3-9-9-3-22.500-4Z" fill="#3a3431"/>
  <g class="gc-open"><ellipse cx="-3" cy="-1" rx="3.600" ry="4.800" fill="#fff"/><ellipse cx="13" cy="-1" rx="3.600" ry="4.800" fill="#fff"/><circle cx="-1.800" cy="-.5" r="2.600" fill="#241c17"/><circle cx="14.200" cy="-.5" r="2.600" fill="#241c17"/></g>
  <g class="gc-glad" fill="none" stroke="#241c17" stroke-width="2.200" stroke-linecap="round"><path d="M-7 1q4-6 8 0M9 1q4-6 8 0"/></g>
  <g class="gc-sorry" fill="none" stroke="#241c17" stroke-width="2.200" stroke-linecap="round"><path d="M-7-1q4 4 8 1M9 0q4 3 8-1"/></g>
  <path d="M4 5h5l-2.500 3Z" fill="#c96f63"/><path d="M6.500 8v2m0 0q-3 3-6 .6m6-.6q3 3 6 .6" fill="none" stroke="#241c17" stroke-width="1.300" stroke-linecap="round"/>
  <path d="M19 6l10-2M19 9l10 2M-6 7l-11 0M-6 10l-10 3" stroke="#fff" stroke-opacity=".6" stroke-width=".9" stroke-linecap="round"/></g>`;
const CUE = '<path d="M-26-1.900 60-.9V.9L-26 1.900Z" fill="#d9a55e"/><path d="M-26-2 2-1.600V1.600L-26 2Z" fill="#5b1912"/><path d="M56-.9h4V.9h-4Z" fill="#6fae9a"/>';
const leg = (n, x, y, c) => `<g transform="translate(${x} ${y})"><path class="gc-leg gc-l${n}" d="M0 0V17q0 3 5 3" fill="none" stroke="${c}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></g>`;
const BOW = '<path d="M0 0-8-5V5ZM0 0 8-5V5Z" fill="#f2c65a"/><circle r="2" fill="#b98a27"/>';
const CAT = `<svg viewBox="0 0 120 120" aria-hidden="true">
<ellipse class="gc-shade" cx="58" cy="116" rx="36" ry="4" fill="#000" fill-opacity=".38"/>
<g class="gc-run"><g class="gc-bob">
  <path class="gc-tail" d="M26 78Q8 74 8 54q0-9 7-10" fill="none" stroke="#3a3431" stroke-width="8" stroke-linecap="round"/>
  ${leg(1, 36, 90, '#d9c9ad')}${leg(2, 78, 90, '#d9c9ad')}
  <path d="M22 80Q24 64 46 65H78Q92 68 88 88 84 98 70 97H38Q22 96 22 80Z" fill="#f3e6cf"/><path d="M24 74q10-12 24-8-2 14-22 16Z" fill="#3a3431"/>
  <path d="M52 65H78Q92 68 88 88 84 98 70 97H54Q48 82 52 65Z" fill="#7c2417"/><circle cx="62" cy="92" r="1.800" fill="#f2c65a"/><circle cx="72" cy="92" r="1.800" fill="#f2c65a"/>
  ${leg(3, 32, 90, '#3a3431')}${leg(4, 82, 90, '#f3e6cf')}
  <g transform="translate(50 62) rotate(-14)">${CUE}</g>
  <g transform="translate(88 72)">${BOW}</g><g transform="translate(92 52)">${HEAD}</g></g></g>
<g class="gc-sit">
  <path class="gc-tail" d="M40 108Q14 112 12 92q-1-12 9-13" fill="none" stroke="#3a3431" stroke-width="8" stroke-linecap="round"/>
  <path d="M38 112Q30 84 46 62H72Q86 84 80 112Z" fill="#f3e6cf"/><path d="M45 64Q36 78 37 99L58 104 80 98Q81 78 73 64Z" fill="#7c2417"/>
  <path d="M59 66V103" stroke="#5b1912" stroke-width="1.500"/><circle cx="63" cy="80" r="1.900" fill="#f2c65a"/><circle cx="63" cy="89" r="1.900" fill="#f2c65a"/>
  <ellipse cx="48" cy="112" rx="10" ry="5" fill="#3a3431"/><ellipse cx="72" cy="112" rx="10" ry="5" fill="#f3e6cf"/>
  <g transform="translate(59 64)">${BOW}</g><g transform="translate(58 42)">${HEAD}</g>
  <g transform="translate(70 74)"><g class="gc-arm">${CUE}<path d="M-2 0H8" stroke="#f3e6cf" stroke-width="9" stroke-linecap="round"/></g></g>
</g></svg>`;

// What a sentence talks about, in the words the lessons use. The earliest one that can be seen on the screen wins.
const TOPICS = [
  ['ghost', /bi ma/i], ['rail', /băng|gương/i], ['zone', /vòng xanh|vùng|chỗ đứng|giữa bàn/i], ['pocket', /lỗ/i],
  ['spin', /áp phê|xoáy|đầu cơ|giữa bi|điểm chạm thấp|tâm bi/i], ['power', /lực|nhẹ tay|mạnh/i], ['shoot', /nút BẮN|bấm bắn|Space/],
  ['camera', /góc nhìn|Xuống bộ|Đứng nhìn|Từ trên/], ['cue', /bi cái/i], ['ball', /bi mục tiêu|bi số/i],
];
const UI = { spin: '#spin-btn', power: '#power-slider', shoot: '#shoot-btn', camera: '#tb-cam' };
export const topicsOf = (text) => TOPICS.map(([k, re]) => [k, text.search(re)]).filter(([, i]) => i >= 0).sort((a, b) => a[1] - b[1]).map(([k]) => k);

/** stage: positioned element the cat lives in. project({x, z}) -> {x, y} in px of the stage, or null when it is behind the camera. */
export function createGuideCat(stage, { project }) {
  const el = document.createElement('div');
  el.className = 'gc'; el.hidden = true; el.innerHTML = CAT;
  stage.append(el);
  const arm = el.querySelector('.gc-arm');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let goal = null, at = null, raf = 0, timer = 0, last = 0, moodTimer = 0;

  /** The place of a subject in px of the stage. null: not on the screen. */
  function place(s) {
    const W = stage.clientWidth, H = stage.clientHeight;
    let p;
    if (s.sel) {
      const e = stage.querySelector(s.sel), r = e && e.getBoundingClientRect(), o = stage.getBoundingClientRect();
      if (!r || !r.width) return null;
      p = { x: r.left - o.left + r.width / 2, y: r.top - o.top + r.height / 2, pad: r.width / 2 };
    } else p = project(s);
    return p && p.x > 0 && p.x < W && p.y > 0 && p.y < H ? p : null;
  }
  /** Where the cat stands to point at the goal, inside the free part of the picture. */
  function stand() {
    const W = stage.clientWidth, H = stage.clientHeight, w = el.offsetWidth || 80, k = w / 120, b = goal?.box || {};
    const x0 = (b.left || 0) + w / 2, x1 = W - (b.right || 0) - w / 2, y0 = (b.top || 0) + w, y1 = H - (b.bottom || 0) - 2;
    const fit = (v, lo, hi) => Math.max(lo, Math.min(Math.max(lo, hi), v));
    const t = goal?.subject && place(goal.subject);
    if (!t) return { x: x0, y: y1, dir: 1, aim: 0.5 };
    const dir = t.x > W / 2 ? 1 : -1, reach = 74 * k + (t.pad || 8);
    const x = fit(t.x - dir * reach, x0, x1), y = fit(t.y + 34 * k, y0, y1), face = t.x >= x ? 1 : -1;
    return { x, y, dir: face, aim: Math.atan2(t.y - (y - 46 * k), Math.abs(t.x - x) - 10 * k) };
  }
  function draw(run, dir, aim) {
    const w = el.offsetWidth;
    el.classList.toggle('running', run);
    el.style.transform = `translate3d(${(at.x - w / 2).toFixed(1)}px, ${(at.y - w).toFixed(1)}px, 0) scaleX(${dir})`;
    if (!run) arm.setAttribute('transform', `rotate(${(aim * 180 / Math.PI).toFixed(1)})`);
  }
  function tick(now) {
    raf = 0;
    if (el.hidden || !goal) return;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016), to = stand();
    last = now;
    const dx = to.x - at.x, dy = to.y - at.y, d = Math.hypot(dx, dy), v = Math.max(420, stage.clientWidth * 0.6) * dt;
    if (d > 3 && !calm.matches) {
      const f = Math.min(1, v / d);
      at = { x: at.x + dx * f, y: at.y + dy * f };
      draw(d > 24 || el.classList.contains('running'), Math.abs(dx) > 3 ? Math.sign(dx) : to.dir, to.aim);
      raf = requestAnimationFrame(tick);
    } else { at = to; draw(false, to.dir, to.aim); }
  }
  const go = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } };

  return {
    /**
     * Runs to the first thing `text` mentions that is on the screen. spots: { cue, ball, pocket, zone, rail, ghost } as {x, z};
     * box: { left, top, right, bottom }, the px along the edges that are taken.
     */
    follow(text, spots = {}, box = {}) {
      let subject = null;
      for (const k of topicsOf(text)) {
        const s = UI[k] ? { sel: UI[k] } : spots[k];
        if (s && place(s)) { subject = s; break; }
      }
      goal = { subject, box };
      if (el.hidden) { el.hidden = false; at = { x: -60, y: stand().y }; }
      clearInterval(timer);
      timer = setInterval(go, 250);                  // the camera moves, and so does what is being pointed at
      go();
    },
    /** Out of the way, to its corner. */
    rest() { if (goal) { goal.subject = null; go(); } },
    mood(m) {                                        // 'glad' | 'sorry'
      clearTimeout(moodTimer);
      el.classList.remove('glad', 'sorry'); void el.offsetWidth;
      if (m) { el.classList.add(m); moodTimer = setTimeout(() => el.classList.remove(m), 3500); }
    },
    hide() { clearInterval(timer); cancelAnimationFrame(raf); raf = 0; goal = null; el.hidden = true; el.classList.remove('glad', 'sorry'); },
  };
}
