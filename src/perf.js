// When to draw and how sharp: keeps a phone smooth and cool without touching what the player sees until nothing else is left.
// Pure logic, no DOM, so it can be tested.

/** Picks which screen refreshes are drawn: all of them in a match, evenly spaced ones when fewer are wanted (menu, still table). */
export class Pacer {
  constructor() { this.gaps = []; this.refresh = 1000 / 60; this.lastTick = 0; this.lastDrawn = -1e9; }
  /** now: time of this refresh (ms); fps: how many frames a second are wanted. Returns true when this one should be drawn. */
  tick(now, fps = 60) {
    const gap = now - this.lastTick;
    this.lastTick = now;
    if (gap > 3 && gap < 100) {
      this.gaps.push(gap);
      if (this.gaps.length >= 45) {
        // the short gaps are the screen's own rhythm, the long ones are frames that came late
        this.gaps.sort((a, b) => a - b);
        // no screen here is slower than 60 Hz: longer gaps all along mean a machine that is always late, not a slow screen
        this.refresh = Math.min(17, this.gaps[Math.floor(this.gaps.length * 0.25)]);
        this.gaps.length = 0;
      }
    }
    const every = this.due(fps);
    if (now - this.lastDrawn < every - this.refresh * 0.5) return false;
    this.lastDrawn = now;
    return true;
  }
  /** The frame time (ms) that counts as "on time" at this many frames a second on this screen. */
  due(fps) { return Math.max(1, Math.floor(1000 / fps / this.refresh + 0.15)) * this.refresh; }
}

/**
 * What a machine that cannot keep up gives up, one thing at a time and only while it is really too slow:
 *  1. render resolution, in steps down to a floor, and only if that makes it faster (else the processor is the limit and the
 *     sharpness is given back). A machine at less than half speed skips the steps: it goes to the floor and level 1 at once;
 *  2. level 1: shadows, haze and other extras.
 * The frame rate itself is never capped: a cap at 30 stayed for the rest of the match, long after the machine was free again.
 */
export class Governor {
  constructor({ max, min, ratio = max, step = 0.2, level = 0 }) {
    Object.assign(this, { max, min, step, level });
    this.ratio = Math.min(max, Math.max(min, ratio));
    this.trial = null; this.useless = false; this.raised = false; this.calm = 0; this.patience = 4;
    this.reset();
  }
  reset() { this.sum = 0; this.n = 0; }
  /**
   * ms: time since the previous drawn frame; target: when it was due; full: drawn at full rate. Easier frames (the menu at 30)
   * show that a machine is too slow, never that it could do more. true = ratio or level has changed.
   */
  frame(ms, target, full = true) {
    if (ms > 600) return false;                     // the app was in the background or loading
    if (!(Math.abs(target - this.target) < 4)) { this.target = target; this.reset(); return false; }   // menu <-> table
    this.sum += ms; this.n++;
    if (this.n < 90 && (this.sum < 2000 || this.n < 8)) return false;   // a slow machine must not wait 90 slow frames for help
    const mean = this.sum / this.n, was = this.ratio;
    this.reset();
    if (this.trial) {
      const { from, mean: before } = this.trial;
      this.trial = null;
      if (mean > before * 0.93) { this.useless = true; this.ratio = from; return true; }
    }
    if (mean > target * 1.22) {
      this.calm = 0;
      if (this.raised) { this.patience = Math.min(64, this.patience * 2); this.raised = false; }
      if (mean > target * 2.2 && this.level === 0) {
        this.level = 1; this.ratio = this.min;
      } else if (!this.useless && this.ratio > this.min + 0.01) {
        this.trial = { from: was, mean };
        this.ratio = Math.max(this.min, +(this.ratio - this.step).toFixed(2));
      } else if (this.level === 0) this.level = 1;
      else return false;
      return true;
    }
    if (full && mean < target * 1.06 && this.ratio < this.max - 0.01) {
      if (++this.calm < this.patience) return false;
      this.calm = 0; this.raised = true;
      this.ratio = Math.min(this.max, +(this.ratio + this.step).toFixed(2));
      return true;
    }
    this.calm = 0;
    return false;
  }
}
