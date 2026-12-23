import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorldApi } from '../src/gen/api';
import { clampView, detail, fitView, maxScale, moveView, resizeView, toWorld } from '../src/render/view';
import { DOUBLE_MS, Gestures, glideAt, glideOver, HOLD_MS } from '../src/ui/gestures';

/** Plays fingers on the map and writes down what the map was told. */
function hand(gliding = false) {
  const log: string[] = [];
  let shift = { dx: 0, dy: 0, factor: 1 };
  const g = new Gestures({
    start: () => gliding,
    move: (m) => {
      shift = { dx: shift.dx + m.dx, dy: shift.dy + m.dy, factor: shift.factor * m.factor };
    },
    glide: (vx, vy) => log.push(`glide ${vx.toFixed(1)} ${vy.toFixed(1)}`),
    tap: (x, y) => log.push(`tap ${x} ${y}`),
    step: (x, y, way) => log.push(`step ${x} ${y} ${way}`),
    hold: (x, y) => log.push(`hold ${x} ${y}`),
  });
  return { g, log, shift: () => shift };
}

describe('gestures', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('drags with one finger, and glides on when let go in motion', () => {
    const { g, log, shift } = hand();
    g.down(1, 100, 100, 0, true);
    for (let i = 1; i <= 10; i++) g.move(1, 100 + 10 * i, 100, 10 * i);
    g.up(1, 100);
    vi.runAllTimers();
    expect(shift()).toEqual({ dx: 90, dy: 0, factor: 1 });
    expect(log).toEqual(['glide 1.0 0.0']);
  });

  it('stays where it is put when the finger rests before letting go', () => {
    const { g, log } = hand();
    g.down(1, 100, 100, 0, true);
    for (let i = 1; i <= 5; i++) g.move(1, 100 + 10 * i, 100, 10 * i);
    g.up(1, 400);
    vi.runAllTimers();
    expect(log).toEqual([]);
  });

  it('pinches around the fingers, and goes on dragging with the one that stays', () => {
    const { g, log, shift } = hand();
    g.down(1, 100, 100, 0, true);
    g.down(2, 200, 100, 10, true);
    g.move(2, 220, 100, 20);
    g.move(2, 340, 100, 30);
    expect(shift().factor).toBeCloseTo(2);
    expect(shift().dx).toBe(60);
    // Lifting one finger must not make the map jump.
    g.up(1, 40);
    const before = shift();
    g.move(2, 341, 100, 50);
    expect(shift().dx - before.dx).toBe(1);
    expect(shift().factor).toBe(before.factor);
    g.up(2, 300);
    vi.runAllTimers();
    expect(log).toEqual([]);
  });

  it('does not fling the map when the fingers of a pinch lift one after the other', () => {
    const { g, log } = hand();
    g.down(1, 100, 100, 0, true);
    g.down(2, 200, 100, 5, true);
    for (let i = 1; i <= 4; i++) g.move(2, 200 + 10 * i, 100, 5 + 7 * i);
    g.up(1, 40);
    g.move(2, 246, 100, 41);
    g.move(2, 256, 100, 55);
    g.up(2, 58);
    vi.runAllTimers();
    expect(log).toEqual([]);
  });

  it('stops a gliding map without opening what is under the finger', () => {
    const { g, log } = hand(true);
    g.down(1, 50, 60, 0, true);
    g.up(1, 60);
    vi.runAllTimers();
    expect(log).toEqual([]);
  });

  it('opens on a tap, but only once it is sure it is not a double tap', () => {
    const { g, log } = hand();
    g.down(1, 50, 60, 0, true);
    g.move(1, 53, 62, 20);
    g.up(1, 60);
    expect(log).toEqual([]);
    vi.advanceTimersByTime(DOUBLE_MS);
    expect(log).toEqual(['tap 50 60']);
  });

  it('zooms in on a double tap without opening anything', () => {
    const { g, log } = hand();
    g.down(1, 50, 60, 0, true);
    g.up(1, 60);
    vi.advanceTimersByTime(100);
    g.down(2, 55, 62, 160, true);
    g.up(2, 220);
    vi.runAllTimers();
    expect(log).toEqual(['step 55 62 1']);
  });

  it('takes two quick taps far apart as two taps', () => {
    const { g, log } = hand();
    g.down(1, 50, 60, 0, true);
    g.up(1, 60);
    g.down(1, 250, 60, 160, true);
    g.up(1, 220);
    vi.runAllTimers();
    expect(log).toEqual(['tap 50 60', 'tap 250 60']);
  });

  it('zooms out on a tap with two fingers, however unevenly they lift', () => {
    const { g, log, shift } = hand();
    g.down(1, 100, 100, 0, true);
    g.down(2, 200, 100, 15, true);
    g.move(1, 101, 101, 30);
    g.up(1, 90);
    g.move(2, 202, 101, 100);
    g.up(2, 120);
    vi.runAllTimers();
    expect(log).toEqual(['step 150.5 100.5 -1']);
    expect(shift().factor).toBe(1);
  });

  it('zooms with one thumb: double tap, keep it down and slide', () => {
    const { g, log, shift } = hand();
    g.down(1, 100, 100, 0, true);
    g.up(1, 50);
    g.down(1, 100, 100, 150, true);
    g.move(1, 100, 110, 170);
    g.move(1, 100, 200, 250);
    expect(shift()).toEqual({ dx: 0, dy: 0, factor: 2 });
    g.up(1, 260);
    vi.runAllTimers();
    expect(log).toEqual([]);
  });

  it('says what is under a finger that is held down, and then opens nothing', () => {
    const { g, log } = hand();
    g.down(1, 10, 20, 0, true);
    vi.advanceTimersByTime(HOLD_MS);
    g.up(1, 700);
    vi.runAllTimers();
    expect(log).toEqual(['hold 10 20']);
  });

  it('lets a mouse click at once, zoom on a double click, and never glide', () => {
    const { g, log } = hand();
    g.down(1, 10, 20, 0, false);
    g.up(1, 50);
    expect(log).toEqual(['tap 10 20']);
    g.down(1, 10, 20, 430, false);
    g.up(1, 480);
    expect(log).toEqual(['tap 10 20', 'step 10 20 1']);
    g.down(1, 10, 20, 1100, false);
    for (let i = 1; i < 9; i++) g.move(1, 10 + 20 * i, 20, 1100 + 10 * i);
    g.up(1, 1180);
    vi.runAllTimers();
    expect(log.length).toBe(2);
  });

  it('forgets everything when the system takes the fingers away', () => {
    const { g, log } = hand();
    g.down(1, 10, 20, 0, true);
    g.down(2, 90, 20, 0, true);
    g.cancel();
    g.up(1, 50);
    vi.runAllTimers();
    expect(log).toEqual([]);
    expect(g.pressed).toBe(false);
  });
});

describe('the view', () => {
  const api = { size: { widthKm: 4000, heightKm: 2500 } } as WorldApi;
  const [w, h] = [400, 300];
  const fit = fitView(api, w, h, 8);

  it('keeps the point between the fingers in place while zooming', () => {
    const near = moveView(api, fit, fit, { dx: 0, dy: 0, factor: 4, x: 200, y: 150 }, w, h);
    const before = toWorld(near, 120, 90);
    const after = toWorld(moveView(api, fit, near, { dx: 0, dy: 0, factor: 1.7, x: 120, y: 90 }, w, h), 120, 90);
    expect(after[0]).toBeCloseTo(before[0], 6);
    expect(after[1]).toBeCloseTo(before[1], 6);
  });

  it('never leaves the map or goes past the limits', () => {
    const far = moveView(api, fit, fit, { dx: 5000, dy: -9000, factor: 1e6, x: 0, y: 0 }, w, h);
    expect(far.scale).toBe(maxScale(api, fit));
    expect(far.offsetX).toBeLessThanOrEqual(40);
    expect(moveView(api, fit, far, { dx: 0, dy: 0, factor: 1e-6, x: 0, y: 0 }, w, h)).toEqual(clampView(api, fit, fit, w, h));
  });

  it('keeps its place when the phone is turned, and the whole map stays whole', () => {
    const near = moveView(api, fit, fit, { dx: 0, dy: 0, factor: 5, x: 200, y: 150 }, w, h);
    const fit2 = fitView(api, 300, 400, 8);
    const turned = resizeView(api, { fit, view: near, w, h }, fit2, 300, 400);
    expect(turned.scale).toBe(near.scale);
    expect(toWorld(turned, 150, 200)[0]).toBeCloseTo(toWorld(near, 200, 150)[0], 6);
    expect(resizeView(api, { fit, view: fit, w, h }, fit2, 300, 400)).toEqual(fit2);
  });

  it('counts detail from what the screen has room for', () => {
    expect(detail(api, fit, fit)).toBeLessThan(0.6);
    const desk = fitView(api, 1400, 900, 14);
    expect(detail(api, desk, desk)).toBe(1);
  });

  it('glides to a stop', () => {
    expect(glideAt(1, 0)).toBe(0);
    expect(glideAt(1, 5000)).toBeCloseTo(325, 0);
    expect(glideOver(1, 0, 100)).toBe(false);
    expect(glideOver(1, 0, 2000)).toBe(true);
  });
});
