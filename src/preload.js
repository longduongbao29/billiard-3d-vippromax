// Pictures are read and decoded before they are needed, so that no page builds itself up in front of the player.
const list = (dir, names) => names.split(' ').map((n) => `./assets/${dir}${n}.jpg`);
/** Seen within the first taps: the start screen waits for them. */
export const FIRST = [...list('lobby/', 'play fun versus academy cues g-8ball g-9ball g-3cushion g-free f-9ball f-cards'), './assets/shoot.jpg'];
/** Seen later: read one after the other while the menu stands still. */
export const LATER = [...list('skills/', 'blast guard hand magnet shake sight wind'),
  ...list('photos/', 'stance-side-full bridge-open-v grip-loose stroke-back stroke-through stance-chin-side chalk-tip stroke-tip-cueball rack-hands stance-low-front stance-front-pro stance-legs stance-rest bridge-closed-arm bridge-closed-near bridge-near-cueball bridge-open-front bridge-open-near bridge-open-side bridge-rail chalk-player grip-forearm grip-wrist')];
const kept = [];                                     // a picture nobody holds on to is thrown out of the memory again
function read(src) {
  const i = new Image();
  kept.push(i);
  i.src = src;
  return i.decode().catch(() => {});                 // a missing picture must not keep the player out
}
/** onStep(share) after each picture. */
export function readFirst(onStep) {
  let n = 0;
  return Promise.all(FIRST.map((s) => read(s).then(() => onStep(++n / FIRST.length))));
}
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** jobs: further small pieces of work (functions); idle(): false = the player is busy, wait. */
export async function readLater(jobs, idle) {
  await pause(1500);
  for (const s of LATER) { await read(s); await pause(30); }
  for (const job of jobs) {
    while (!idle()) await pause(1000);
    try { job(); } catch (e) { console.warn('preload', e); }
    await pause(160);
  }
}
