import { describe, expect, it } from 'vitest';
import { RegionKind, worldApi } from '../src/gen/api';
import { generateWorld } from '../src/gen/pipeline';

/** Regions and trade routes (M2): invariants over a few small worlds. */
const SEEDS = ['reg-1', 'reg-2', 'reg-3'];
const worlds = SEEDS.map((seed) => generateWorld({ seed, cells: 4000, historyYears: 200 }));

const isWater = (k: number) => k === RegionKind.Sea || k === RegionKind.Lake;

describe.each(worlds.map((w) => [w.settings.seed, w] as const))('world %s', (_seed, world) => {
  const { regionOf, regions } = world.regions;
  const { mesh, elevation } = world;
  const api = worldApi(world);

  it('puts every cell in exactly one region, and never mixes land and water', () => {
    const counts = new Int32Array(regions.length);
    for (let c = 0; c < mesh.count; c++) {
      const r = regionOf[c]!;
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThan(regions.length);
      counts[r] = counts[r]! + 1;
      expect(isWater(regions[r]!.kind)).toBe(elevation.water[c] === 1);
    }
    regions.forEach((r, i) => expect(r.cells).toBe(counts[i]));
  });

  it('labels each region inside itself', () => {
    for (const r of regions) expect(regionOf[r.labelCell]).toBe(r.id);
  });

  it('names the big regions, each name once', () => {
    const named = regions.filter((r) => r.name);
    expect(named.length).toBeGreaterThan(5);
    expect(new Set(named.map((r) => r.name)).size).toBe(named.length);
    expect(named.some((r) => r.kind === RegionKind.Sea)).toBe(true);
    for (const r of named) if (r.namedByRealm >= 0) expect(r.namedYear).toBeGreaterThanOrEqual(0);
  });

  it('runs every route from one partner to the other along neighbouring cells', () => {
    const h = world.history;
    expect(h.routes.length).toBeGreaterThan(10);
    for (const r of h.routes) {
      const cells = [...r.cells];
      expect(cells[0]).toBe(h.settlements[r.a]!.cell);
      expect(cells[cells.length - 1]).toBe(h.settlements[r.b]!.cell);
      for (let i = 0; i + 1 < cells.length; i++) expect([...api.neighbours(cells[i]!)]).toContain(cells[i + 1]);
      const inner = cells.slice(1, -1);
      if (r.kind === 'land') for (const c of inner) expect(elevation.water[c]).toBe(0);
      else for (const c of inner) expect(elevation.water[c]).toBe(1);
      // Every route is backed by the trade that made it.
      const e = h.events[r.event]!;
      expect(e.type).toBe('trade.established');
      expect(e.actors.map((a) => a.ref.id).sort()).toEqual([r.a, r.b].sort());
      expect(e.year).toBe(r.year);
    }
  });

  it('drops routes to razed towns from the map', () => {
    const last = world.history.years - 1;
    for (const r of api.routesAt(last)) {
      for (const s of [r.a, r.b]) {
        const ruined = world.history.settlements[s]!.ruined;
        expect(ruined === null || ruined > last).toBe(true);
      }
    }
  });

  it('gives a region page whose towns and holders are really there', () => {
    const last = world.history.years - 1;
    const land = regions.filter((r) => !isWater(r.kind) && r.name).sort((a, b) => b.cells - a.cells)[0]!;
    const page = api.regionPage(land.id, last);
    expect(page.region.name).toBe(land.name);
    for (const s of page.settlements) expect(regionOf[s.cell]).toBe(land.id);
    const share = page.holders.reduce((sum, h) => sum + h.share, 0);
    expect(share).toBeLessThanOrEqual(1 + 1e-9);
    for (const e of page.keyMoments) expect(e.year).toBeLessThanOrEqual(last);
  });
});
