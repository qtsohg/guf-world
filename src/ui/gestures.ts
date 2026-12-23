/**
 * Finger and mouse gestures on the map, the way map apps have taught everyone
 * (DESIGN.md §6): drag, glide, pinch, double tap to zoom in, two-finger tap to
 * zoom out, double tap and drag to zoom with one thumb, and hold to ask what
 * something is. Knows nothing of maps or the DOM: points in, gestures out.
 */
export interface GestureEvents {
  /** The first finger is down: stop whatever is still moving, and say if anything was. */
  start(): boolean;
  /** Shift by dx, dy, then scale by `factor` around x, y. */
  move(m: { dx: number; dy: number; factor: number; x: number; y: number }): void;
  /** Let go while moving, in pixels per millisecond. */
  glide(vx: number, vy: number): void;
  tap(x: number, y: number, touch: boolean): void;
  /** Zoom one step in (1) or out (-1) around a point. */
  step(x: number, y: number, way: 1 | -1): void;
  hold(x: number, y: number): void;
}

/** How far a finger may wander and still be a tap; a mouse is steadier. */
const SLOP = { touch: 8, mouse: 3 };
/** Longest pause between the two taps of a double tap. A single tap waits this long to be sure. */
export const DOUBLE_MS = 260;
/** A mouse click has nothing to wait for, so its second click may take as long as people are used to. */
const DOUBLE_CLICK_MS = 500;
const DOUBLE_PX = 40;
/** A two-finger tap is over sooner than this. */
const TWO_TAP_MS = 300;
export const HOLD_MS = 500;
/** Speed is taken over the last moments before letting go. */
const SPEED_MS = 90;
const SLOWEST_GLIDE = 0.15;
const FASTEST_GLIDE = 4;
/** After a pinch, the finger that stays must drag this long before it can fling the map. */
const ALONE_MS = 120;
/** One-thumb zoom: this many pixels double the size. */
const THUMB_PX = 90;

interface Finger {
  x: number;
  y: number;
}

export class Gestures {
  private readonly fingers = new Map<number, Finger>();
  private readonly on: GestureEvents;
  private touch = false;
  private from: Finger = { x: 0, y: 0 };
  /** Where the fingers' middle and spread were when last acted on. */
  private at = { x: 0, y: 0, spread: 0 };
  private began = 0;
  private moved = false;
  private most = 0;
  /** This press follows a tap: a double tap, or the start of a one-thumb zoom. */
  private second = false;
  private held = false;
  /** This press stopped a moving map, and means nothing else. */
  private caught = false;
  private alone = 0;
  private trail: { x: number; y: number; t: number }[] = [];
  private last: { x: number; y: number; t: number } | null = null;
  private waiting: { timer: ReturnType<typeof setTimeout>; fire: () => void } | null = null;
  private holding: ReturnType<typeof setTimeout> | undefined;

  constructor(on: GestureEvents) {
    this.on = on;
  }

  /** Whether a press has turned into a movement. */
  get moving() {
    return this.fingers.size > 0 && this.moved;
  }
  get pressed() {
    return this.fingers.size > 0;
  }

  down(id: number, x: number, y: number, t: number, touch: boolean) {
    this.fingers.set(id, { x, y });
    clearTimeout(this.holding);
    if (this.fingers.size === 1) {
      this.touch = touch;
      this.from = { x, y };
      this.began = t;
      this.moved = this.held = false;
      this.most = 1;
      this.second = !!this.last && t - this.last.t <= (touch ? DOUBLE_MS : DOUBLE_CLICK_MS) && Math.hypot(x - this.last.x, y - this.last.y) <= DOUBLE_PX;
      this.last = null;
      if (this.waiting) {
        clearTimeout(this.waiting.timer);
        // A tap somewhere else straight after: the first one still counts.
        if (!this.second) this.waiting.fire();
        this.waiting = null;
      }
      this.caught = this.on.start();
      this.alone = -Infinity;
      if (touch && !this.second)
        this.holding = setTimeout(() => {
          if (this.moved || this.fingers.size !== 1) return;
          this.held = true;
          this.on.hold(this.from.x, this.from.y);
        }, HOLD_MS);
    } else {
      this.second = false;
      this.most = Math.max(this.most, this.fingers.size);
    }
    this.settle(t);
  }

  move(id: number, x: number, y: number, t: number) {
    const f = this.fingers.get(id);
    if (!f) return;
    f.x = x;
    f.y = y;
    const now = this.middle();
    const { at } = this;
    if (!this.moved) {
      const slop = this.touch ? SLOP.touch : SLOP.mouse;
      if (Math.hypot(now.x - at.x, now.y - at.y) <= slop && Math.abs(now.spread - at.spread) <= slop) return;
      this.moved = true;
      clearTimeout(this.holding);
      // Start from here, so the map does not jump by the distance waited for.
      this.settle(t);
      return;
    }
    if (this.fingers.size === 1 && this.second && this.touch) {
      this.on.move({ dx: 0, dy: 0, factor: 2 ** ((now.y - at.y) / THUMB_PX), x: this.from.x, y: this.from.y });
    } else {
      this.on.move({ dx: now.x - at.x, dy: now.y - at.y, factor: at.spread > 0 && now.spread > 0 ? now.spread / at.spread : 1, x: now.x, y: now.y });
      if (this.fingers.size === 1) this.trail.push({ x, y, t });
    }
    this.at = now;
  }

  up(id: number, t: number) {
    if (!this.fingers.has(id)) return;
    const middle = this.middle();
    this.fingers.delete(id);
    clearTimeout(this.holding);
    if (this.fingers.size > 0) {
      // The finger that stays goes on dragging from where it is.
      this.settle(t);
      this.alone = t;
      // This may be a tap with two: remember where its middle was.
      if (!this.moved) this.from = { x: middle.x, y: middle.y };
      return;
    }
    if (this.held) return;
    if (this.moved) {
      const zooming = this.second && this.touch;
      const recent = this.trail.filter((p) => t - p.t <= SPEED_MS);
      const a = recent[0];
      const b = recent.at(-1);
      if (!this.touch || zooming || !a || !b || b.t - a.t < 10 || t - this.alone < ALONE_MS) return;
      const vx = (b.x - a.x) / (b.t - a.t);
      const vy = (b.y - a.y) / (b.t - a.t);
      const speed = Math.hypot(vx, vy);
      const k = Math.min(1, FASTEST_GLIDE / speed);
      if (speed >= SLOWEST_GLIDE) this.on.glide(vx * k, vy * k);
      return;
    }
    if (this.most === 2) {
      if (t - this.began <= TWO_TAP_MS) this.on.step(this.from.x, this.from.y, -1);
      return;
    }
    if (this.most > 2) return;
    const { x, y } = this.from;
    if (this.second) {
      this.on.step(x, y, 1);
      return;
    }
    if (this.caught) return;
    this.last = { x, y, t };
    const fire = () => {
      this.waiting = null;
      this.on.tap(x, y, this.touch);
    };
    // A click opens at once; a tap waits, or every double tap would open a page first.
    if (this.touch) this.waiting = { timer: setTimeout(fire, DOUBLE_MS), fire: () => this.on.tap(x, y, true) };
    else fire();
  }

  /** The system took the fingers away (a call, a system gesture): nothing was meant by them. */
  cancel() {
    this.fingers.clear();
    clearTimeout(this.holding);
    if (this.waiting) clearTimeout(this.waiting.timer);
    this.waiting = null;
    this.last = null;
  }

  /** Middle and spread of the first two fingers. */
  private middle() {
    const [a, b] = [...this.fingers.values()];
    if (!a) return { ...this.at };
    if (!b) return { x: a.x, y: a.y, spread: 0 };
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, spread: Math.hypot(a.x - b.x, a.y - b.y) };
  }

  /** Fingers came or went: measure from where they are now. */
  private settle(t: number) {
    this.at = this.middle();
    this.trail = this.fingers.size === 1 ? [{ x: this.at.x, y: this.at.y, t }] : [];
  }
}

/** How far a glide has gone after a time, and that it is over: speed dies away evenly, as on a phone. */
const GLIDE_MS = 325;
export const glideAt = (v: number, ms: number) => v * GLIDE_MS * (1 - Math.exp(-ms / GLIDE_MS));
export const glideOver = (vx: number, vy: number, ms: number) => Math.hypot(vx, vy) * Math.exp(-ms / GLIDE_MS) < 0.02;
