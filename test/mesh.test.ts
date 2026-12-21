import { describe, expect, it } from 'vitest';
import { worldApi } from '../src/gen/api';
import { stageHashes } from '../src/gen/hash';
import { generateWorld } from '../src/gen/pipeline';

describe('mesh stage', () => {
  const world = generateWorld({ seed: 'invariants', cells: 4000 });
  const m = world.mesh;
  const api = worldApi(world);

  it('makes about the requested number of cells', () => {
    expect(Math.abs(m.count - 4000) / 4000).toBeLessThan(0.05);
  });

  it('keeps every cell centre inside the map', () => {
    for (let i = 0; i < m.count; i++) {
      expect(m.x[i]).toBeGreaterThanOrEqual(0);
      expect(m.x[i]).toBeLessThanOrEqual(m.widthKm);
      expect(m.y[i]).toBeGreaterThanOrEqual(0);
      expect(m.y[i]).toBeLessThanOrEqual(m.heightKm);
    }
  });

  it('has symmetric neighbours, no self-links, and every cell connected', () => {
    for (let i = 0; i < m.count; i++) {
      const nb = api.neighbours(i);
      expect(nb.length).toBeGreaterThanOrEqual(2);
      for (const j of nb) {
        expect(j).not.toBe(i);
        expect(Array.from(api.neighbours(j))).toContain(i);
      }
    }
  });

  it('averages about six neighbours, like any planar Voronoi', () => {
    const mean = m.nbrIndex.length / m.count;
    expect(mean).toBeGreaterThan(5.5);
    expect(mean).toBeLessThan(6.1);
  });

  it('tiles the map exactly: cell areas sum to the map area', () => {
    let total = 0;
    for (let i = 0; i < m.count; i++) total += m.area[i]!;
    expect(total / (m.widthKm * m.heightKm)).toBeCloseTo(1, 4);
  });

  it('is evenly spaced after relaxation (no tiny or huge cells)', () => {
    const mean = (m.widthKm * m.heightKm) / m.count;
    for (let i = 0; i < m.count; i++) {
      expect(m.area[i]! / mean).toBeGreaterThan(0.2);
      expect(m.area[i]! / mean).toBeLessThan(2.5);
    }
  });

  it('cellAt finds the cell under its own centre', () => {
    for (const i of [0, 17, 1234, m.count - 1]) {
      expect(api.cellAt(m.x[i]!, m.y[i]!)).toBe(i);
    }
  });
});

describe('determinism', () => {
  it('same seed and settings give the same world', () => {
    const a = generateWorld({ seed: 'same', cells: 4000 });
    const b = generateWorld({ seed: 'same', cells: 4000 });
    expect(stageHashes(a)).toEqual(stageHashes(b));
  });

  it('a different seed gives a different world', () => {
    const a = generateWorld({ seed: 'one', cells: 4000 });
    const b = generateWorld({ seed: 'two', cells: 4000 });
    expect(stageHashes(a).mesh).not.toBe(stageHashes(b).mesh);
  });
});
