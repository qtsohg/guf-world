import { describe, expect, it } from 'vitest';
import { settle, stopsFor } from '../src/ui/sheet';

describe('the reading sheet on a phone', () => {
  const up = stopsFor(412, 717, false);
  const side = stopsFor(863, 238, true);

  it('leaves the map more than half the room when it is put away, and hides it when it is full', () => {
    expect(up.peek).toBeLessThan(717 / 4);
    expect(up.half).toBeGreaterThan(up.peek);
    expect(up.full).toBeGreaterThan(up.half);
    expect(up.full).toBeLessThan(717);
    expect(side.half).toBeLessThan(863 / 2);
  });

  it('settles at the nearest rest when it is let go slowly', () => {
    expect(settle(up, up.peek + 30, 0)).toBe('peek');
    expect(settle(up, up.half - 40, 0.1)).toBe('half');
    expect(settle(up, up.full - 20, -0.1)).toBe('full');
  });

  it('goes on in the direction of a flick, one rest at a time', () => {
    expect(settle(up, up.peek + 20, 1)).toBe('half');
    expect(settle(up, up.half + 20, 1)).toBe('full');
    expect(settle(up, up.full, 1)).toBe('full');
    expect(settle(up, up.full - 20, -1)).toBe('half');
    expect(settle(up, up.half - 20, -1)).toBe('peek');
    expect(settle(up, up.peek, -1)).toBe('peek');
  });

  it('knows only open and shut on its side', () => {
    expect(settle(side, side.peek + 20, 1)).toBe('half');
    expect(settle(side, side.half, 0)).toBe('half');
    expect(settle(side, side.half - 20, -1)).toBe('peek');
  });
});
