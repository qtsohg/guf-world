import { describe, expect, it } from 'vitest';
import { Rng } from '../src/gen/rng';

const draw = (r: Rng, n = 8) => Array.from({ length: n }, () => r.nextUint32());

describe('Rng', () => {
  it('gives the same sequence for the same seed', () => {
    expect(draw(new Rng('42'))).toEqual(draw(new Rng('42')));
  });

  it('gives different sequences for different seeds', () => {
    expect(draw(new Rng('42'))).not.toEqual(draw(new Rng('43')));
  });

  it('treats numeric and string seeds alike', () => {
    expect(draw(new Rng(42))).toEqual(draw(new Rng('42')));
  });

  it('forks do not depend on how much the parent has drawn', () => {
    const a = new Rng('42');
    const b = new Rng('42');
    draw(b, 100);
    expect(draw(a.fork('war', 212))).toEqual(draw(b.fork('war', 212)));
  });

  it('forks with different names or keys are independent', () => {
    const r = new Rng('42');
    expect(draw(r.fork('war', 212))).not.toEqual(draw(r.fork('war', 213)));
    expect(draw(r.fork('war'))).not.toEqual(draw(r.fork('trade')));
  });

  it('next() stays in [0, 1) and int() in its inclusive range', () => {
    const r = new Rng('range');
    for (let i = 0; i < 10_000; i++) {
      const x = r.next();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
      const k = r.int(3, 7);
      expect(k).toBeGreaterThanOrEqual(3);
      expect(k).toBeLessThanOrEqual(7);
    }
  });

  it('is roughly uniform', () => {
    const r = new Rng('uniform');
    const buckets = new Array(10).fill(0);
    const n = 100_000;
    for (let i = 0; i < n; i++) buckets[Math.floor(r.next() * 10)]++;
    for (const b of buckets) expect(Math.abs(b - n / 10)).toBeLessThan(n / 100);
  });
});
