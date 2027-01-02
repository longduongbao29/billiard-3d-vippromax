# Module contract — Billiard Trainer

Electron app, renderer is plain ES modules (no bundler). three.js r187 from node_modules
via an importmap in `index.html`. UI language: Vietnamese.

## Coordinates & units
- SI units: metres, seconds, radians, kg.
- Table playing surface (9-ft pool): length `L = 2.54` along **x**, width `W = 1.27` along **z**.
  Origin = table centre. Cloth surface is plane **y = 0**, y is up. Ball centre at `y = R`.
- Head string at `x = -L/4` (cue ball starts here), foot spot at `x = +L/4` (rack apex).
- Aim angle `angle`: direction `d = (cos(angle), sin(angle))` in the (x, z) plane.

## `src/physics.js` (pure JS, NO three.js import, must run in Node and browser)

```js
export const BALL_R = 0.028575;          // m
export const BALL_MASS = 0.17;           // kg
export const TABLE = {
  L: 2.54, W: 1.27,
  cushionHeight: 0.036,                  // nose height above cloth (for renderer)
  // 6 pockets, this exact order; r = capture radius of the pocket mouth (m)
  pockets: [
    { name: 'corner-NW', x: -1.27, z: -0.635, r },   // index 0
    { name: 'side-N',    x:  0,    z: -0.635 - s, r },// 1
    { name: 'corner-NE', x:  1.27, z: -0.635, r },   // 2
    { name: 'corner-SW', x: -1.27, z:  0.635, r },   // 3
    { name: 'side-S',    x:  0,    z:  0.635 + s, r },// 4
    { name: 'corner-SE', x:  1.27, z:  0.635, r },   // 5
  ],
  // cushion nose segments (straight rails between pocket jaws), for renderer & physics
  rails: [ { a:{x,z}, b:{x,z}, n:{x,z} /* inward unit normal */ }, ... ],
};

// Ball object — plain data, renderer reads it every frame:
// { id: 0..15 (0 = cue ball), pos:{x,z}, vel:{x,z}, w:{x,y,z} /* angular velocity, world frame, rad/s */,
//   pocketed: false }

export function createRack(type)   // type: '8ball' | '9ball' | 'empty' -> Ball[]  ('empty' = cue ball only)
export function cloneBalls(balls)  // deep copy
export function strike(cueBall, shot)
//   shot = { angle, power, spinX, spinY }
//   power: cue-ball launch speed in m/s, valid range 0.2 .. 9
//   spinX in [-1,1]: + = right english as seen from behind the cue (ball spins clockwise seen from above)
//   spinY in [-1,1]: + = top/follow, - = draw. |1| = tip offset 0.5 * R.
//   Sets cueBall.vel and cueBall.w. Mutates in place.
export function step(balls, dt)     // advance world by dt (frame time, caller clamps to <= 0.05);
//   internal fixed substeps. Returns events[]:
//   { type:'ball',    a:id, b:id, speed }   ball-ball impact, speed = relative normal speed m/s
//   { type:'cushion', a:id, speed }         rail or jaw impact
//   { type:'pocket',  a:id, pocket:index }  ball fell in; ball.pocketed=true, vel/w zeroed
export function allStopped(balls)   // true when every non-pocketed ball is at rest
export function predictPath(balls, shot, opts)
//   Does NOT mutate `balls`. Clones, strikes ball id 0, simulates until stopped or opts.maxTime (default 8 s).
//   opts.sampleEvery default 0.01 s. Must be fast: < 15 ms for a 16-ball table in Node.
//   returns {
//     paths: { [id]: [{x,z}, ...] },   // only balls that moved; first point = start position
//     firstContact: { ballId, cueAt:{x,z} } | null,  // object ball first hit, cue centre at impact
//     pocketed: [{ id, pocket }],
//     off: number[]                    // balls that climbed a rail and left the table (step() reports them as {type:'off', a, speed, x, z, vx, vz}; pocketed = true)
//     scratch: boolean                 // cue ball pocketed or off the table
//   }
```

## Engine files (agent B)
`index.html`, `src/app.js`, `src/scene.js`, `src/camera.js`, `src/ui.js`, `src/audio.js`, `src/style.css`.
They import physics only through the exports above.

`index.html` contains an empty `<aside id="side-panel"></aside>` on the right; agent B never
writes inside it — it belongs to the tutorial module. `app.js` ends with:
```js
import { initTutorial } from './tutorial.js';
initTutorial(game, document.getElementById('side-panel'));
```

### `game` API (created in `src/app.js`, also set as `window.game`)
```js
game = {
  balls,                         // live Ball[] array (same objects physics mutates). Read-only for others.
  state,                         // 'aiming' | 'rolling' | 'placing' | 'replay'
  setLayout(list),               // list: [{id, x, z}] -> replaces the table: only these balls exist,
                                 //   at rest. Must include id 0. Resets shot to defaults. Saves as "pre-shot" layout.
  setRack(type),                 // '8ball' | '9ball' | 'empty'
  getShot(),                     // -> { angle, power, spinX, spinY } (copy)
  setShot(partial),              // merge; updates cue stick, guides, spin widget, power bar
  aimAfresh(ids?, keep?),        // start of a stroke: turn the cue to the nearest ball (of ids) in sight; not while the aim is locked
  aimAt(x, z),                   // set angle so cue ball centre heads to point (x,z)
  setCameraMode(mode),           // 'stand' | 'stance' | 'top' | 'free' | 'overlap'  (smooth transition)
  getCameraMode(),
  setGuide(level),               // 'full' (predicted paths + ghost ball) | 'ghost' (ghost ball only) | 'off'
  getGuide(),
  lockInput(flags),              // { aim, power, spin, shoot, camera, place } true = user cannot change it. {} unlocks all.
  highlightPocket(index | null), // glowing ring on pocket
  showMarkers(list),             // tutorial drawings on the cloth; [] clears. Marker kinds:
                                 //  { kind:'ghost',  x, z }                  translucent ghost ball
                                 //  { kind:'point',  x, z, color }           small dot on cloth / ball contact point
                                 //  { kind:'line',   from:{x,z}, to:{x,z}, color, dashed }
                                 //  { kind:'zone',   x, z, r, color }        target circle for cue-ball position
                                 //  { kind:'label',  x, z, text }            floating text sprite
                                 //  color = CSS color string
  shoot(),                       // fire current shot (ignores 'shoot' lock)
  undoShot(),                    // restore pre-shot layout
  replay(),                      // replay last shot from recorded frames
  on(evt, cb), off(evt, cb),     // events:
                                 //  'aim'     (shot)                   any shot param changed
                                 //  'camera'  (mode)
                                 //  'shoot'   (shot)                   fired
                                 //  'physics' (event)                  each physics event during roll
                                 //  'stopped' ({ shot, pocketed:[{id,pocket}], off:[id], scratch, firstContact:{ballId}|null,
                                 //               cushionsBeforeContact, cueFinal:{x,z} })
  toast(text, ms),               // transient centered message
  // --- added for training / vision exercises ---
  setAimLine(on), getAimLine(),  // thin cue->first-obstruction aim line (key L). setGuide('off') does NOT change it.
                                 // lockInput flag `guide: true` = user cannot change guide level or aim line (G/L keys, buttons).
  allowCameras(list | null),     // restrict cameras the user may switch to, e.g. ['stand','stance']; null = all
  pickPoint(cb),                 // one-shot: next left click on the cloth calls cb({x,z}) instead of aiming
                                 //   (works in every camera mode; Esc cancels -> cb(null)). Returns cancel fn.
  pickBall(cb),                  // one-shot: next left click on a ball calls cb(id); Esc -> cb(null). Returns cancel fn.
  demoShot(shot),                // plays `shot` as a demonstration, then after balls stop restores the pre-shot
                                 //   layout automatically; emits 'demoDone'. Does NOT emit 'stopped'/'shoot'.
}
```

## Coaching files (agent C)
`src/coach.js` (pure, Node-testable, imports only `./physics.js`), `src/tutorial.js`, `src/tutorial.css`.

```js
// coach.js
export function analyzeShot(balls, targetId, pocketIndex) -> {
  targetId, pocket,                     // pocket index
  ghost: {x,z},                         // cue-ball centre at contact
  contactPoint: {x,z},                  // point on object ball surface to hit
  aimAngle,                             // radians, pass to shot.angle
  cutAngleDeg,                          // 0 = straight
  fraction: { label, value },           // e.g. {label:'1/2 bi', value:0.5} — overlap of ball faces as seen by shooter
  distCueToObj, distObjToPocket,
  blocked: boolean, blockedBy: id|null, // path cue->ghost or object->pocket obstructed
  difficulty: 0..1,
  recommended: { power, spinX, spinY }, // for a sensible cue-ball finish
  cueAfter: 'string vi',                // where cue ball goes (tangent line / 30° rule / follow/draw)
  explanation: ['string vi', ...]       // step-by-step reasoning a beginner can read
}
export function bestShots(balls, { legalIds } = {}) -> analyzeShot[] sorted by difficulty, unblocked first
export function fractionForCut(cutAngleDeg) -> { label, value }   // value = 1 - sin(cut)
```

## Posture photos
Photos: lesson 2 renders `<div class="tt-photos" data-photos="bridge-open|bridge-closed|bridge-rail">` from `assets/photos/photos.json`
(`[{file,key,caption,credit,license,source}]`, image files in `assets/photos/`); nothing is rendered when the file is absent.

## Additions (round 3: aim trainer + free practice room)
```js
game.highlightBall(id | null)      // target-ball effect: soft pulsing glow ring on the cloth under the ball + subtle
                                   //   rim light on the ball. NO text label. null clears.
game.addBall(id, x, z) -> bool     // add ball id (1..15) at (x,z) if free; false if occupied/invalid/already present
game.removeBall(id)                // remove from table (cue ball id 0 cannot be removed)
game.getLayout() -> [{id,x,z}]     // current non-pocketed balls at rest
game.setBallInHand(on)             // when on: after each shot (and now) the user may drag the cue ball anywhere (placing
                                   //   mode for cue ball only) before aiming; emits 'ballInHand' when placed.
// showMarkers 'ghost' marker gains optional fields: { kind:'ghost', x, z, opacity (0..1, default 0.45), outline (bool) }
// showMarkers 'label' kind is DEPRECATED for object balls — tutorial must use highlightBall / point / zone instead.
```

## Mobile / Android (round 4)
Goal: the same web app runs as an Android APK (Capacitor 6, landscape) and stays fully usable on desktop/Electron.

### Device classes (set by `src/app.js` at startup, before `initTutorial`)
- `<html class="touch">` when `matchMedia('(pointer: coarse)').matches` **or** URL has `?mobile=1`.
- `<html class="compact">` when the viewport is phone-sized: `max(width,height) <= 1000 || min(width,height) <= 500`
  (re-evaluated on resize), **or** `?mobile=1`. Phone layout is keyed off `.compact`, touch wording off `.touch`.
- `game.isTouch()` -> bool (same as the `touch` class).

### Touch controls (engine, `src/app.js` / `src/ui.js` / `src/camera.js`)
- One-finger drag on the table = aim (already works via pointer events). Canvas has `touch-action: none`.
- **BẮN button** (large, bottom-right, visible only in `.touch`): *tap* = shoot at the current power (desktop Enter);
  *press and hold > 250 ms* = charge like holding Space, release fires. Respects `lockInput({shoot})`/`power`.
- **Fine-aim buttons ◀ ▶** (visible only in `.touch`): hold to repeat, same step as Shift+Arrow (0.0008 rad) after an
  initial single coarse step; respect `lockInput({aim})`.
- Two-finger **pinch** = zoom in stand/stance/top (same as wheel). Two-finger **drag** = tilt/yaw (same as right-drag).
  Free mode keeps OrbitControls' own touch handling.
- Tap during replay stops it; tap with an active `pickPoint`/`pickBall` picks (already pointerdown-based).
- `game.placePoint(cb, { solid })` -> like pickPoint, but the point stays movable (drag anywhere = move it along, tap = put it there)
  until the returned function is called; cb runs on every change. `game.slideMarkers(x, z)` moves its markers along.
- While the ball is in hand the cue ball can be taken again after aiming, until the stroke.
- `game.cancelPick()` -> cancels an active pickPoint/pickBall (cb(null)), same as Esc. Engine shows a small
  "Hủy chọn" floating button while a picker is active in `.touch` (no Esc key on phones).

### Phone layout (`.compact`)
- Top bar is ONE row: camera buttons (short labels allowed: "Đứng", "Xuống bộ", "Trên", "Tự do"), "Xem bi lăn",
  and a **"☰" menu button** that opens a dropdown with the other groups using the SAME labels as desktop
  ("8 bi", "9 bi", "Chỉ bi cái", "Sắp bi", "Đặt lại", "Xem lại", "Đường đi", "Bi ma", "Tắt", "Đường ngắm", "Âm thanh", "Phím tắt / Hướng dẫn chạm").
- `#side-panel` sits beside the stage at `width: min(46vw, 380px)` (stage shrinks, canvas resizes), collapsible with a
  clearly visible tab button labelled "Huấn luyện" when collapsed. Starts open.
- `game.setPanelOpen(on)`, `game.isPanelOpen()`; emits `'panel'` (open:boolean).
- Power bar and spin widget shrink; nothing overlaps the BẮN / ◀ ▶ buttons. Safe-area insets respected.
- Portrait on a phone (`.compact` and height > width): full-screen overlay "Xoay ngang điện thoại để chơi".
- Help overlay shows a touch-gesture table when `.touch`.
- Performance in `.compact`: pixel ratio `min(dpr, 1.5)`, spotlight shadow map 1024.

### `src/mobile.js` (Capacitor glue, only loaded natively)
`app.js` ends with: `if (window.Capacitor?.isNativePlatform?.()) import('./mobile.js').then((m) => m.initMobile(game)).catch((e) => console.error('mobile init failed', e));`
```js
export function initMobile(game)   // Android back button: game.closeOverlays() || (panel open & compact -> setPanelOpen(false)) || minimize app
game.closeOverlays() -> bool       // closes the help overlay / ☰ menu / active picker if any; true if something was closed
```
Plugins are reached through `window.Capacitor.Plugins.App` (no bundler).

### Tutorial wording (`src/tutorial.js`)
Every instruction that names a key or mouse action has a touch variant chosen at render time with
`document.documentElement.classList.contains('touch')`: Space/Enter -> nút BẮN; arrows -> nút ◀ ▶;
1/2/3/4 -> nút Đứng / Xuống bộ / Trên / Tự do; drag mouse -> vuốt một ngón; right-drag -> kéo hai ngón;
wheel -> chụm/mở hai ngón; G/L/P/M -> the named button (in menu ☰ on phones); Esc -> nút "Hủy chọn"; WASD -> kéo trên vòng áp phê.

## Round 5: HUD redesign (supersedes the older layout notes where they conflict)

### Design tokens (defined in `:root` of `src/style.css`; `src/tutorial.css` consumes them, never redefines values)
```
--bg:#0c0f12  --surface:#14181d  --surface-2:#1b2127  --surface-3:#262e36
--line:rgba(255,255,255,.08)  --line-2:rgba(255,255,255,.15)
--ink:#eef2f5  --dim:#9aa7b3
--accent:#e9b949 (brass)  --accent-ink:#1c1503 (text ON accent)  --accent-soft:rgba(233,185,73,.14)
--good:#3ecf8e  --bad:#f0616d  --info:#5aa9f5
--r-sm:6px --r-md:10px --r-lg:14px   --t:140ms ease   --panel-w:360px
```
Sentence case everywhere: no uppercase letter-spaced captions. One accent; it marks the primary action and the current choice only.

### `ui.js`: `createUI(stage, hd)`
Handlers `hd`: `rack(type)`, `reset()`, `replay()`, `place()`, `camera(mode)`, `guide(level)`, `aimLine()`, `mute()`, `autoTop()`, `autoBack(to)` (to: 'off'|'last'|'stand'|'stance'|'free'|'overlap'),
`quality('lite'|'smooth'|'sharp'|'ultra')`, `help()`, `panelToggle()`, `cancelPick()`, `shootPress()`, `shootRelease()`, `nudgeStart(±1)`, `nudgeEnd()`,
`spin(x,y)`, `powerSlider(0..1)`. A handler may refuse the input; app.js then calls `setPower` / `setSpin` back with the true value.

Returned object: `setCameraMode setGuide setAimLine setAutoTop setAutoBack setMuted setPlacing setSpin setPower(f, speed) setLastPower(f|null) setLocks
setAllowedCameras toast setHelp isHelpOpen setCompact setMenu isMenuOpen setPanelOpen isPanelOpen setPickerActive`, plus:
- `setQuality(id)`: 'lite' | 'smooth' | 'sharp' | 'ultra'.
- `setHud(text)`: transient status line; '' hides it. Called every frame.
- `setAim(deg)`: aim direction 0..360. Called every frame, must be a no-op when the shown text does not change.
- `setState(state, { canReplay })`: 'aiming' | 'rolling' | 'placing' | 'replay'. Called every frame, same rule. Disables Bắn while not
  aiming, Xem lại while `!canReplay`.
- `getInsets()` -> `{ top, right, bottom, left }` CSS px of the stage covered by permanent HUD. The 'top' camera fits the table into the rest.
- `isMenuOpen()` / `setMenu(false)`: true / closes when ANY popover (table, guide, settings, spin, phone menu) is open.

### Engine events for the tutorial
- `'reset'` `{ reason }`: 'undo' = the table was put back to before the last shot, whoever asked for it (toolbar or `game.undoShot()`);
  'rack' = the user racked a new table from the toolbar. Not emitted by `setLayout` / `setRack` calls.
- `'guide'` `{ level, aimLine }`: guide level or aim line changed, by anyone.
- `lockInput({ place: true })` also disables the toolbar rack buttons. Every scored exercise and lesson step must set it.
- `game.undoShot()` returns true.

### `scene.js`
- `resetBallState(balls)`: as before, but balls that are `pocketed` in the given list are marked as already dropped (hidden, no drop animation).

## Round 6: menu, match, cues

- `#app.menu-open` while the main menu is up: `style.css` hides everything in `#stage` except `#view`, plus `#side-panel`. The menu root is a child of
  `#app`, above the live 3D table (camera mode `attract` orbits slowly), so the backdrop is the real game.
- `ui.js` also takes `hd.home()` (a "Menu" button, first item of the top bar). `data-lock="undo"` on "Đặt lại". Power and spin stay ENABLED in every
  state except 'replay': while balls roll they preset the next shot.
- `ui.getInsets().top` includes `#match-bar` when it is visible. `style.css` defines `--hud-top` on `#stage` = bottom edge of the top bar + 8px.

### `src/menu.js` + `src/menu.css` + `src/content.js`
```js
createMenu(host, api) -> { open(page = 'home'), close(), isOpen(), back() }  // back(): true if it went one page up, false on 'home'
// pages: 'home' 'play' 'train' 'cues' 'tips' 'rules' 'settings'
api = {
  startMatch({ game:'8ball'|'9ball', opponent:'human'|'ai', level:'easy'|'medium'|'hard', names:[string,string] }),
  startFree(), startTraining(room),    // room: 'home' 'aim' 'free' 'positions' 'vision' 'lessons' 'drills' 'coach'
  resume(), canResume() -> {label}|null,
  cues: CUES, getCue() -> id, setCue(id), cuePreview(id, w, h) -> dataURL,
  settings: { get() -> {sound:bool, quality:'lite'|'smooth'|'sharp'|'ultra', autoTop:bool, autoBack:'off'|'last'|'stand'|'stance'|'free'|'overlap', autoFx:bool, fps:bool}, set(key, value) },
  progress() -> { lessonsDone, lessonsTotal, stars, starsTotal, played, won },
}
// app.js handles Esc itself (calls back()); start* / resume close the menu, menu.js never closes itself.
// content.js: TIPS = [{ id, title, level:'Cơ bản'|'Nâng cao', body:[string], room? }], RULES = [{ id:'8ball'|'9ball'|'fouls', title, sections:[{title, items:[string]}] }]
```
### `src/rules.js` (pure, Node-testable, no DOM) and `src/match.js` + `src/match.css`
```js
createMatch(game, stage, { onExit(), onLayout() }) -> { start(opts), stop(), pause(on), isActive() }   // start: same opts as startMatch
matchStats() -> { played, won }          // localStorage 'bt.match.v1'; only matches against the computer count
```
`stop()` must be safe when nothing runs, and must release locks, ball in hand, markers, pocket highlight and timers. `pause(true)` = the main menu is open:
the computer must not shoot meanwhile. Creates `#match-bar` in `stage` at `top: var(--hud-top)`; call `onLayout()` after showing / hiding it.
Engine additions: `game.placeCue(x, z) -> bool`; `lockInput({ undo: true })`; `lockInput({place:true})` no longer ends ball in hand.

### `src/cues.js`, `scene.js`
`CUES = [{ id, name, desc, ...visual data }]`, cosmetic only. `scene.setCueStyle(id)`, `scene.renderCuePreview(id, w, h) -> PNG dataURL` (transparent).

### `src/tutorial.js`
`initTutorial(game, panel) -> { open(room), progress() -> { lessonsDone, lessonsTotal, stars, starsTotal } }`. `open('home')` ends the running exercise.

## Round 7: cinematic look, full-screen ☰ menu, real photos

User, verbatim: "đồ hoạ đừng đơn giản là khung vuông nữa, cinematic vào. ngoài ra menu nút 3 gạch làm đẹp lên, chuyên nghiệp và full màn".

### scene.js / camera.js (cinematic)
- `scene.setMood('menu' | 'play')`: grade only. 'menu' = stronger vignette, shallow depth feel, more haze. 'play' = clean: balls, lines
  and pockets stay as readable as today. Default 'play'. Cheap to call repeatedly.
- `scene.setEffects(level)`: 0 = no post pass (plain `renderer.render`, today's cost), 1 = one combined grade pass, 2 = full (bloom etc.).
  app.js maps smooth -> 0, sharp -> 1, ultra -> 2. Must survive `resize`, `setPixelRatio`, `renderCuePreview`, context of `render()` once per frame.
- `rig` mode 'attract' = a loop of slow cinematic shots (cuts dip to black through `rig.fade`, 0..1, which app.js hands to `scene.setFade(k)` every frame).
  The left ~420 px of the picture is under the menu rail, so the subject sits right of centre.
- `rig.playIntro(ms = 1600)`: one sweeping move into the current aiming mode. Any `setMode`, user camera input or `rig.skipIntro()` ends it at once.
  `rig.introActive` is readable. Reduced motion: no intro, attract holds one still shot.
- 'stand' / 'stance' / 'top' / 'free' / 'overlap' framing and every existing export stay as they are.

### ui.js (full-screen ☰)
- ☰ exists at every size and opens one full-screen pause menu (`#menu`) covering the whole stage. `setMenu(true|false)`, `isMenuOpen()` unchanged.
- New optional handler `handlers.menuOpen(open: boolean)`: called once per change of the full-screen menu only (not for popovers).
  app.js pauses the match with it.
- Locked actions (`setLocks`) are hidden in it, not greyed out.

### Transitions (user: "hiệu ứng chuyển cảnh, animation làm thật đẳng cấp vào")
One sequence, no hard cuts: menu -> picture dips / camera flies over the table -> balls settle into the rack -> HUD comes in -> play.
- scene.js: `scene.playRackIn(ms = 900)`: the balls of the current layout arrive in a staggered, physical-looking way (visual offsets only,
  `balls` positions are never touched; ends exactly on them; `scene.stopRackIn()` or a shot ends it at once; `scene.rackInActive`).
  `scene.pulsePocket(i)`: one ~700 ms light accent when a ball drops in pocket i.
- camera.js: `rig.playIntro(ms)` starts from wherever the camera is (attract shot included) and flies to the aiming mode in one curve.
  `rig.playOutro()`: slow orbit after a match ends, until the next `setMode` / `playIntro`.
- ui.js: `ui.setHudVisible(on, { animate = true } = {})`: groups leave towards / arrive from their own screen edge, staggered, <= 450 ms;
  hidden = not focusable, not clickable, and `getInsets()` keeps returning the insets of the visible state.
- menu.js: `close({ animate })` plays the exit (<= 320 ms) without blocking input to the game underneath; `isOpen()` is false at once.
- Only transform / opacity are animated. Every sequence can be interrupted by input, and reduced motion gets plain fades.
- app.js owns the order and timing; match.js and tutorial.js animate their own parts.

## Round 8 - matches without cheats, two devices over local Wi-Fi or Bluetooth

**No aids in a match** (every opponent type): `game.setAids(false)` hides predicted paths, ghost ball and aim line whatever the
guide settings are; cameras are limited to stand / stance / top / free (no overlap view); locks `guide`, `undo`, `place`.
New lock flag `replay` (used in network matches). The UI hides what is locked. Everything returns when the match ends.

**Layers.** `native link (lines of text)` -> `src/link.js (JSON messages, heartbeat)` -> `src/online.js (pairing lobby)` ->
`src/match.js opponent:'net'`. No server, no internet, no account; exactly two devices.

### Wire
One connection carries UTF-8 JSON objects, one per line, `\n` terminated, at most 65536 bytes a line (longer = close).
Everything received is untrusted: check types and ranges, never insert it as HTML, names are cut to 20 characters.
- Wi-Fi: TCP, host listens on 47821 (or any free port if taken). Discovery: the host sends a UDP datagram every 1000 ms to port 47820 on
  255.255.255.255 and on the broadcast address of every IPv4 interface: `{"app":"billiard-trainer","v":1,"id":"<random per host session>","name":"..","port":47821}`.
  Every third time it also goes to each address of the /24, because iOS gives broadcasts only to apps with a special entitlement (an iPhone host uses only this way).
  A scanner takes the address from the packet's sender, not from its content; a peer not heard for 4 s is lost.
- Bluetooth (Android to Android only): RFCOMM, secure (the system pairing dialog appears), service UUID
  `7b1f4e0a-52c6-4c1e-9d53-b1a57e0c2a47`. The PC app has no Bluetooth: `caps().bluetooth` is false there.
- A host accepts ONE peer; while connected, others are closed immediately.

### Native primitive (same API from Electron preload `window.peerLink` and Capacitor plugin `PeerLink`)
`caps() -> {wifi, bluetooth, deviceName}`; `host({kind,name}) -> {addresses:[..],port}`; `scan({kind})`; `stop()` ends hosting/scanning but keeps a
connection; `connect({kind,id,address,port})`; `send({line})`; `disconnect()`. Events: `found {kind,id,name,address,port}`, `lost {id}`,
`connected {}`, `line {line}`, `closed {reason}`, `error {code,message}`. Codes: `permission`, `bt-off`, `no-network`, `refused`, `timeout`, `failed`.

### src/link.js
`createLink(native?) -> { caps(), host({kind,name}), scan({kind}), stop(), connect(peer), send(obj)->boolean, close(), on(evt,cb), off(evt,cb), connected }`,
kind `'wifi'|'bluetooth'`. Events: `found peer`, `lost {id}`, `connected {role:'host'|'guest'}`, `message obj`,
`stalled boolean` (nothing heard for 6 s / heard again), `closed {reason:'left'|'lost'|'error'}` (exactly once per connection), `error {code,message}`.
It consumes its own `{t:'ping'}` (every 2 s) and `{t:'bye'}` (sent by close(); the other side gets reason 'left'); 25 s of silence = 'lost'.
Without a native primitive every kind is unavailable and calls reject with code 'failed'; nothing throws at import time.

### src/online.js
`createOnline(root, link, { onStart(o), onClose(), getName(), setName(s) }) -> { open(), close({keepLink}), back()->boolean, isOpen() }`: full-screen lobby.
Flow: name + Wi-Fi/Bluetooth choice -> "Tạo phòng" (host) or "Tìm phòng" (list of found rooms; Wi-Fi also has manual IP entry) -> connected ->
both send `{t:'hello',v:1,name}` -> host is asked "<tên> muốn đấu với bạn" -> `{t:'accept',name}` or `{t:'reject'}` ->
room: host picks game and who breaks, guest sees it live through `{t:'lobby',game:'8ball'|'9ball',breaker:0|1}` -> host presses start:
`{t:'start',game,breaker,balls:[{id,x,z}]}` (rack from physics.createRack, so both tables are identical).
Both sides then call `onStart({link, me, names:[host,guest], game, breaker, balls})`; host is player 0. Different `v` = clear message to update both apps.

### Match messages (match.js, lead)
`clock {at}` and its answer `clock {echo,now}` (once a second, answered at once), `aim {angle,power,spinX,spinY,x,z}` (max 25/s, watching the opponent aim), `call {pocket}`, `shoot {n,at,shot,balls,called}`, `result {n,balls,summary}`, `again`, `start` (rematch, by the host).
The shooter's device is the authority for its shot: the other one animates the same stroke and then takes over the exact final table.
Opening the menu does not pause a network match.

## Round 9 - Học viện: a learning mode of its own

The training side panel (one grey column with a list) is replaced by two things:
1. **Hub**, `src/academy.js` + `src/academy.css`: full screen, same rank as the main menu, cinematic table or a large photo behind it.
   `createAcademy(root, { data(), openItem(room, id), onClose(), canResume() }) -> { open(section?), close({animate}), back()->boolean, isOpen(), refresh() }`.
   It only shows and navigates; all teaching logic, scoring and stored progress stay in tutorial.js (storage keys unchanged).
2. **Lesson stage**, in tutorial.js: when an exercise runs, the table stays the hero and the teaching text is a floating coach card, not a sidebar.
`initTutorial(game, panelEl)` keeps `open(room)` and `progress()` and adds `openItem(room, id)`, `catalog()` (data for the hub: sections, items with id, title, summary, level,
photo, done/stars/score, next item to continue) and `on('exit'|'progress', cb)`: 'exit' = the user leaves an exercise and the app returns to the hub.
Flow owned by app.js: menu "Học viện" / HUD training button -> hub -> item -> stage -> (exit or finished: next item / hub).
The hub always lies over the open (hidden) main menu, class `academy-open`. Opened from the table, its back leads to the table; otherwise to the menu.
The card is the `#side-panel` itself (`academy-stage`, `academy-live`, folded: `academy-min`); ui.js reports what it covers as `--panel-cover`.
Lesson texts name default keys; `KT()` in tutorial.js translates them to the player's own.

## Round 10 - looks, three-cushion carom, new name "Billiard 3D VipProMax"

**Table kinds** `'pool'` (as before) and `'carom'`: no pockets, playing surface 2.84 x 1.42 m, ball radius 0.03075 m, faster cloth, four unbroken rails.
Ball ids on a carom table: 0 = the ball of whoever is at the table, 1 = the opponent's, 2 = red. When the turn passes, balls 0 and 1 change ids and colours
(`game.setCueOwner(player)`), so aiming, guides, camera and the network protocol keep treating ball 0 as the cue ball. Player 0 owns white, player 1 yellow.
- physics.js: `setTableKind('pool'|'carom')`, `getTableKind()`, `kindOf(rack)`. `TABLE` is mutated IN PLACE and `BALL_R` is a live `export let`: read both at call time.
  Pool results stay bit-identical (test/carom.test.mjs). `createRack('3cushion')` = opening position. The wasm predictor serves pool only. The carom rubber
  removes the forward roll (`PHYS.CUSHION_ROLL`).
- carom.js (pure): `newTrack/track/scored` count cushions before the second ball, `planCarom(balls, level, { opening })` is a generator (computer player).
- rules.js: `createGame('3cushion', breaker, { target: 10|15|25 })`; state has `scores, innings, run, best, target`. The summary has `cueContacts` and `cushionsBeforeSecond`.
  A miss is not a foul. On the opening stroke red comes first. No ball in hand, no equalising inning. Between two devices the target is 15.
- looks.js (pure): `TABLE_STYLES` (each with an `inlay`, the ornament scene.js draws on the rails and sides), `BALL_SETS` (first = default), `ballColor(id)` = as it lies on the table, `poolColor(id)` = numbered ball of the current set.
- scene.js: `setTableKind()` (after physics) rebuilds the table and resizes balls; `setTableStyle(id)`, `setBallSet(id)`, `renderLookPreview('table'|'balls', id, w, h)`.
- app.js: `game.setRack(type)` and `game.setLayout(list, kind = 'pool')` choose the table, so training always gets the pool table. Storage `bt.table`, `bt.balls`.

**Name**: every visible "Billiard Trainer" becomes "Billiard 3D VipProMax". The Android appId and the PC data folder stay as they are: changing them would lose
the user's progress and install a second app next to the first.

**Cat reactions** (src/emotes.js): eleven real cats (assets/memes, sounds in src/meme-sounds.js) plus the player's own files kept in IndexedDB `bt-emotes`: GIF, picture or video with sound,
green screens removed while playing. Own memes are named after their content (`u-` + hash): the other device shows it only if it has the same file. Button at the top left of the table. Message `emote {id}` in a network match,
handled outside the ordered queue and limited to one per 700 ms. The computer never sends any. Every clip is brought to the same loudness (`hearing` in audio.js) and starts where it can be heard. The sound switch mutes them. The picker is a grid of moving pictures. The well-known clips of src/meme-catalog.js
(ids `c-<key>`) are NOT part of the app: each is fetched from its public page the first time it is seen (Electron: electron-clips.js, two hosts allowed; Android: CapacitorHttp), then kept in
IndexedDB with a strip of 30 frames, so that a full grid needs no video decoders. Four downloads at a time; closing the picker drops the ones that have not begun.

**Fun mode, keys, volume**: skills-core.js (pure) + skills.js (bar), energy 1 at the start, 6 at most, +1 per ball potted without own skills; an armed skill only holds its energy back (`held`), `playStroke` takes it when the stroke is played, `cancel` is free; network matches have no skills. keys.js: `ACTIONS`, storage `bt.keys`; every
shortcut shown in the interface must come from `keys.label(id)`. Volume: `bt.vol.game`, `bt.vol.meme` (0 to 1.5).

## Academy captions and guide (`src/tutorial.js` `cinema()`, `src/guide-cat.js`)

Lessons and positions have no card: `#app.academy-cine` turns `#side-panel` into a strip along the bottom (caption, one row of
controls) with an optional box of pictures on the left; `ui.getInsets()` reports both so the camera frames the table beside them.
Paragraphs of a step are read one by one. `createGuideCat(stage, { project })` is the cat "Lơ", an original character of this game,
drawn in code: `follow(text, spots, box)` runs it to the first thing the text mentions that is on the screen (`topicsOf`).

## Additions (round 16: one stroke, two devices)
- `physics.TICK` (0.01 s): the game, the referee's preview and the computer player all move the balls in steps of exactly this length,
  whatever the frame rate; `app.js rollOn` draws between the last two steps. Never call `step` with a frame time: a break would end
  metres apart on two devices. `strike` rounds its result to 1e-9, so a different last bit of sin / cos does not matter.
- `game.shoot({ exact, lead })`: `exact` = the stroke of another device, digit by digit; `lead` = seconds since it began there. The cue
  starts that far into its thrust; what is longer than the thrust is made up by a roll that runs up to 35 % faster for a moment.
- `match.peerClock()` measures the other device's clock (`clock` messages, the quickest of the last 12 answers); `shoot.at` is read with it.
  A version without `clock` still plays, without the lead.

## Additions (round 17: sút tê, the jump shot; fewer stops)
- `shot.jump` 0..1 (0 = level cue, 1 = raised by `PHYS.JUMP_ANGLE`). Balls carry `y` (height above the cloth) and `vy`; while either is
  above 0 only gravity acts, contacts are three-dimensional and the ball passes over rails from `PHYS.RAIL_TOP` up ('off'). New event
  `{type:'land', a, speed}`. Without a jump the simulation is unchanged, so the wasm preview stays valid; it is skipped for a jump.
- `game.shoot` puts `jump` back to 0 after the stroke. Snapshots keep the height in float 0 (1 + height, 0 = absent).
- `shoot` and `aim` messages carry `jump`; a 2.4 device ignores it and only gets the final table right. Both need 2.5 for jumps.
- Pictures of the collection are files (`assets/looks`, made by `scripts/make-previews.cjs`), no longer drawn while the menu is open.
- `audio.warm()` reads the sounds while the menu stands still instead of at the first stroke.

## Additions (round 18: the break, lines on the cloth, icon)
- `rules.cuePlacement(state)`: 'table' | 'kitchen' | null. On the break of 8-ball, 9-ball and cards the breaker may move the cue ball
  behind the head string (x <= -L/4); `game.setBallInHand(true, { behindLine: true })` keeps it there and the cue on the rack.
  `aim` messages with x, z are taken during the break too, but only from behind the line.
- scene.js `markings()`: head string, head spot and foot spot; the carom table has the two spots only.
- The "huh?" of the huh cat: the voice is looked for by loudness inside a window (`audio.loudPart`); without that clip the app's own
  synthesised "huh?" (`MEME_SOUNDS.huh`) is played, never a meow.
- Fun mode: 'sight' draws the paths of all balls (`game.setSight(on, preview)`, preview() -> opts of `predictPath` with the armed magnet
  and blast), also while the ball is in hand; 'guard' shuts one pocket for the cue ball only (`physics.setGuardedPocket`, `game.setGuard`).
- `shot.jump` is set with a slider (0 to 55 degrees, popover of #jump-btn); its text says over which distance a ball is cleared.
- The mark is drawn once, in assets/logo.svg: `npx electron scripts/make-icons.mjs` makes every icon from it.

## Updates (self-update from GitHub releases)

`src/update-core.js` reads a release (`readRelease(json, platform)`, `isNewer`, `isDownloadUrl`). File = `{url, size, sha256}`.

States, the same on every platform: `{state: 'idle'|'downloading'|'ready'|'error', version, share, message}`; `share` 0..1 while downloading, `message` only with `error`.

**Windows** - `electron-update.js` exports `attachUpdate(ipcMain, { app, net, getWindow })`; handlers `update:call` `(method)` and the event `update:event` (a state).
The page sees `window.appUpdate = { info(), check(), download(), apply(), on(cb) }`:
- `info()` -> `{version, can}`; `can: false` when not packaged, not Windows, or the program folder is not writable.
- `check()` -> `{version} | null` (null: nothing newer). `download()` -> resolves when the new version is unpacked and ready. `apply()` -> quits, swaps, starts again.
- A version that is ready is also put in place when the player just closes the app (without starting it again).
- The page never names an address or a path; the main process works out both.

`electron-update-apply.js` is the helper that runs after the app has exited (the unpacked new exe with `ELECTRON_RUN_AS_NODE=1`).

The helper copies the new files to `.update/put` first and then only renames, with a journal, so an interruption can be undone; what the player keeps beside the game stays.

**What a release needs** for the apps to take it: tag `vX.Y[.Z]` above the last one, not a draft or pre-release, files ending in `-Windows.zip` (one top folder `Billiard3D-VipProMax-win32-x64`), `-Android.apk` and `-iOS.ipa`; `version` in package.json equal to the tag, a higher `versionCode`, and the APK signed with the same key (`~/.android/debug.keystore` of the release machine: without it no installed Android app can be updated any more, so keep a copy).

**Android** - Capacitor plugin `AppUpdate`: `download({url, size, sha256, version})`, `install()`, event `progress {share}`. The system asks the player before installing.

**iPhone** - only tells that a version exists and opens the releases page: an unsigned .ipa cannot be installed by an app.

## Round 11 - scenes

- `scenes.js` (pure): `SCENES` `{ id, dir, name, desc }` (first = default, the club), `sceneOf(id)`. Files in `assets/<dir>`, made by tools/room.
- `menu` api: `looks.scenes`, `looks.get('scene')`, `looks.set('scene', id)`. Loading takes a moment: the old scene stays until the new one is on the GPU and no ball rolls. `bt.scene` is stored only once it is shown; one that cannot be read leaves the old one and says so.
- `game.aimAfresh(ids?, keep?)`: see `fresh-aim.js`. match.js calls it at the start of a turn of this device (not for the opening stroke), app.js after a stroke on the free table.
