// Fun mode on the table: the skill bar, choosing a pocket, blowing on rolling balls, and putting the effects of skills-core.js
// into force. match.js says whose turn it is; the computer's own use of skills lives there too.
import { TABLE } from './physics.js';
import { SKILLS, NEEDS_POCKET, preview, ENERGY_MAX, GUST, createState, canUse, isArmed, use, cancel, held, gain, playStroke, charges, blow, attract, explode } from './skills-core.js';
import { audio } from './audio.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const nearest = (p) => TABLE.pockets.reduce((b, k, i) => (Math.hypot(p.x - k.x, p.z - k.z) < Math.hypot(p.x - TABLE.pockets[b].x, p.z - TABLE.pockets[b].z) ? i : b), 0);

export function createSkills(game, { onChange = () => {} } = {}) {
  let on = false, s = null, who = null;               // who: { name(i), isAI(i) }
  let turn = 0, live = null, rolling = false, exploded = false, gusts = [];
  let blower = null;                                  // the player whose swipes blow while balls roll
  let bar = null, pips = null, row = null, note = null, dropPick = null, picking = null, pulse = 0;
  let sightFrom = null;                               // the stroke before the aiming line was switched on

  const vsAI = () => who.isAI(1);
  const player = () => (vsAI() ? 0 : turn);            // whom the bar belongs to
  const effects = () => (rolling ? live : s.next[turn]);

  function mount(dock) {
    bar = el('div'); bar.id = 'skill-bar';
    pips = el('div', 'sk-energy'); row = el('div', 'sk-row'); note = el('div', 'sk-note');
    bar.append(pips, row);
    dock.append(note, bar);
    bar.addEventListener('pointerdown', (e) => e.stopPropagation());
  }
  const isOnFor = (skill, p) => (skill.id === 'wind' ? blower === p : picking === skill.id || isArmed(s, p, skill.id));
  /** Only what can be switched on or off right now is shown. */
  const shown = (skill, p) => isOnFor(skill, p) || canUse(s, p, skill.id);
  const GROUPS = [['self', 'Buff mình'], ['roll', 'Linh hoạt'], ['foe', 'Hại đối thủ']];   // told apart by colour; the names are for screen readers
  function group(kind, title, buttons) {
    const g = el('div', `sk-group ${kind}`), r = el('div', 'sk-row');
    g.setAttribute('role', 'group'); g.setAttribute('aria-label', title);
    r.append(...buttons);
    g.append(r);
    return g;
  }
  function button(skill, p, label) {
    const b = el('button', 'sk-btn'); b.type = 'button'; b.dataset.skill = skill.id;
    const pic = el('img'), cost = el('span', 'sk-cost');
    pic.src = `./assets/skills/${skill.id}.jpg`; pic.alt = ''; pic.draggable = false;
    cost.append(...Array.from({ length: skill.cost }, () => el('i')));
    b.append(pic, el('span', 'sk-name', label || skill.name), cost);
    const key = game.keyLabel(skill.id);
    b.title = `${skill.name} (${skill.cost} năng lượng): ${skill.desc}${game.isTouch() ? '' : ` (${key})`}`;
    b.setAttribute('aria-label', b.title);
    if (!game.isTouch() && !label) b.append(el('span', 'sk-key', key));
    const active = isOnFor(skill, p);
    b.classList.toggle('on', active);
    b.classList.add(skill.kind);
    b.setAttribute('aria-pressed', active);
    if (active) { const x = el('span', 'sk-off', 'Hủy'); x.setAttribute('aria-hidden', 'true'); b.append(x); b.title = `${skill.name}: bấm lần nữa để hủy`; b.setAttribute('aria-label', b.title); }
    b.addEventListener('click', () => { b.blur(); if (skill.id === 'wind') toggleWind(p); else trigger(skill.id); });
    return b;
  }
  function render() {
    if (!on) return;
    const p = player();
    pips.replaceChildren(...Array.from({ length: ENERGY_MAX }, (_, i) => el('i', i >= s.energy[p] ? '' : i >= s.energy[p] - held(s, p) ? 'full held' : 'full')));
    pips.title = `Năng lượng của ${who.name(p)}: ${s.energy[p]}/${ENERGY_MAX}. Bi ăn được không nhờ kỹ năng nạp thêm 1.`;
    const wind = SKILLS.find((k) => k.id === 'wind');
    const parts = rolling && !vsAI()
      ? [group('roll', 'Thổi gió', [0, 1].filter((i) => shown(wind, i)).map((i) => button(wind, i, who.name(i))))]
      : GROUPS.map(([kind, title]) => group(kind, title, SKILLS.filter((k) => k.kind === kind && (vsAI() || k.id !== 'wind') && shown(k, p)).map((k) => button(k, p))));
    const some = parts.filter((g) => g.querySelector('.sk-btn'));
    row.replaceChildren(...(some.length ? some : [el('span', 'sk-empty', rolling && !vsAI() ? 'Hết năng lượng để thổi gió' : 'Đưa bi vào lỗ để nạp kỹ năng')]));
    const e = effects(), bits = [];
    if (e?.hand != null) bits.push('một lỗ bị che');
    if (e?.shake) bits.push('cơ bị rung');
    note.textContent = rolling && blower !== null ? 'Vuốt trên bàn để thổi gió' : bits.length ? `${who.name(turn)}: ${bits.join(', ')}` : '';
    game.setSight(!!e?.sight && !who.isAI(turn) && !rolling, () => preview(s.next[turn]));
    game.setBlocked(e?.hand ?? null);
    game.setGuard(e?.guard ?? null);
    game.setShake(!!e?.shake);
    onChange();
  }
  const stopPick = () => { picking = null; if (dropPick) { dropPick(); dropPick = null; } };
  /** A second tap on a skill that is on: back to before, for free. The aim goes back too, or the line could be read for nothing. */
  function takeBack(id, p) {
    if (picking === id) { stopPick(); render(); return true; }
    if (!cancel(s, p, id)) return false;
    if (id === 'sight' && sightFrom !== null && turn === p && !rolling) game.setShot(sightFrom);
    sightFrom = null;
    game.toast('Đã hủy kỹ năng, không mất năng lượng', 1500);
    render();
    return true;
  }

  function trigger(id, p = player()) {
    if (!on || takeBack(id, p)) return;
    if (!canUse(s, p, id)) { game.toast('Chưa đủ năng lượng: đưa bi vào lỗ để nạp', 1600); return; }
    if (!NEEDS_POCKET.has(id)) {
      if (id === 'sight') sightFrom = turn === p && !rolling ? { ...game.getShot() } : null;
      if (use(s, p, id)) render();
      return;
    }
    stopPick();
    picking = id;
    game.toast({ hand: 'Chạm vào lỗ muốn che', guard: 'Chạm vào lỗ muốn chặn bi cái', magnet: 'Chạm vào lỗ sẽ hút bi' }[id], 2200);
    dropPick = game.pickPoint((pt) => {
      dropPick = null; picking = null;
      const ok = on && pt && player() === p && use(s, p, id, nearest(pt));
      if (on) render();
      if (ok) { if (id === 'hand') game.toast(`${who.name(1 - p)} bị che một lỗ ở cú tới`, 1800); }
    });
    render();
  }
  function toggleWind(p) {
    blower = blower === p ? null : p;
    if (blower !== null && !rolling) game.toast('Khi bi lăn, vuốt trên bàn để thổi gió', 2200);
    arm(); render();
  }
  function arm() {
    game.setSwipe(on && rolling && blower !== null && canUse(s, blower, 'wind') ? ({ x0, z0, x1, z1 }) => {
      const dx = x1 - x0, dz = z1 - z0, d = Math.hypot(dx, dz), swipe = d > 0.08;
      wind(blower, swipe ? { x: (x0 + x1) / 2, z: (z0 + z1) / 2, dx: dx / d, dz: dz / d } : { x: x0, z: z0, dx: 0, dz: 0 });
    } : null);
  }
  function wind(p, g) {
    if (!on || !rolling || !use(s, p, 'wind')) return false;
    gusts.push({ ...g, t: GUST.time });
    game.fx.gust(g.x, g.z, g.dx, g.dz);
    audio.wind();
    arm(); render();
    return true;
  }
  const force = (balls, dt) => {
    if (!live) return;
    if (live.magnet !== null) attract(balls, live.magnet, dt);
    for (const g of gusts) { blow(balls, g, Math.min(dt, g.t)); g.t -= dt; }
    gusts = gusts.filter((g) => g.t > 0);
  };

  return {
    start(dock, names) {
      on = true; who = names; s = createState(); turn = 0; live = null; rolling = false; blower = null; gusts = [];
      mount(dock);
      game.setForce(force);
      pulse = setInterval(() => { const m = effects()?.magnet; if (on && m != null) game.fx.pulse(m); }, 850);
    },
    stop() {
      if (!on) return;
      on = false;
      stopPick(); clearInterval(pulse);
      game.setForce(null); game.setSwipe(null); game.setSight(false); game.setBlocked(null); game.setGuard(null); game.setShake(false);
      bar.remove(); note.remove(); bar = null;
    },
    isOn: () => on,
    /** A player steps up to the table. */
    turn(p) {
      if (!on) return;
      stopPick();
      turn = p; rolling = false; live = null; gusts = [];
      if (!vsAI()) blower = null;
      arm(); render();
    },
    shoot() {
      if (!on) return;
      stopPick(); sightFrom = null;
      // paid here, when it takes effect; what is armed from now on counts for the stroke after this one
      live = playStroke(s, turn);
      rolling = true; exploded = false;
      arm(); render();
    },
    physics(ev) {
      if (!on || !live?.blast || exploded || ev.type !== 'ball' || (ev.a !== 0 && ev.b !== 0)) return;
      exploded = true;
      const c = game.balls.find((b) => b.id === 0).pos;
      explode(game.balls, c.x, c.z);
      game.fx.shock(c.x, c.z);
      audio.blast();
    },
    pots(p, n) { if (on && n > 0 && live && charges(s, p, live)) gain(s, p, n); },
    energy: (p) => (on ? s.energy[p] : 0),
    canUse: (p, id) => on && canUse(s, p, id),
    /** The computer pays like everybody else. */
    use(p, id, value) { const ok = on && use(s, p, id, value); if (ok) render(); return ok; },
    wind,
    /** A shortcut key. false = no fun mode running. */
    key(id) {
      if (!on || !SKILLS.some((k) => k.id === id)) return false;
      if (id !== 'wind') { if (!rolling || vsAI()) trigger(id); } else if (vsAI()) toggleWind(0); else if (rolling) toggleWind(1 - turn);
      return true;
    },
    refresh: render,
  };
}
