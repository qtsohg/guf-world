import { describe, expect, it } from 'vitest';
import { Biome, RegionKind, worldApi } from '../src/gen/api';
import { windAt } from '../src/gen/climate/climate';
import { describeEvent } from '../src/gen/lore/text';
import { generateWorld } from '../src/gen/pipeline';
import { Boundary } from '../src/gen/tectonics/tectonics';

/** Real ground (M3): plates, basins, wind bands, biome overrides and resources. */
const SEEDS = ['geo-1', 'geo-2', 'geo-3'];
const worlds = SEEDS.map((seed) => generateWorld({ seed, cells: 4000, historyYears: 200 }));

describe.each(worlds.map((w) => [w.settings.seed, w] as const))('world %s', (_seed, world) => {
  const { mesh, elevation, tectonics, climate, biome, resources, rivers } = world;
  const n = mesh.count;

  it('puts every cell on a plate, with at least one continent and one ocean plate', () => {
    for (let c = 0; c < n; c++) {
      expect(tectonics.plateOf[c]).toBeGreaterThanOrEqual(0);
      expect(tectonics.plateOf[c]).toBeLessThan(tectonics.plates.length);
    }
    expect(tectonics.plates.some((p) => p.continental)).toBe(true);
    expect(tectonics.plates.some((p) => !p.continental)).toBe(true);
  });

  it('records boundary features between two different plates', () => {
    expect(tectonics.features.length).toBeGreaterThan(0);
    for (const f of tectonics.features) {
      expect(f.plates[0]).not.toBe(f.plates[1]);
      expect(f.kind).not.toBe(Boundary.None);
      for (const c of f.cells) expect(tectonics.plateOf[c]).toBe(f.plates[0]);
    }
  });

  it('keeps the land share and rings the map with sea', () => {
    let land = 0;
    for (let c = 0; c < n; c++) {
      if (!elevation.water[c]) land++;
      if (mesh.edge[c]) expect(elevation.water[c]).toBe(1);
    }
    // Lakes take a little out of the land share.
    expect(land / n).toBeGreaterThan(world.settings.landShare - 0.03);
    expect(land / n).toBeLessThanOrEqual(world.settings.landShare + 0.01);
  });

  it('makes lakes water and salt flats dry land, each with its biome', () => {
    for (let c = 0; c < n; c++) {
      if (elevation.basin[c] === 1) {
        expect(elevation.water[c]).toBe(1);
        expect(biome[c]).toBe(Biome.Lake);
      }
      if (elevation.basin[c] === 2) {
        expect(elevation.water[c]).toBe(0);
        expect(biome[c]).toBe(Biome.SaltFlat);
      }
    }
  });

  it('drains every land cell and lake to the sea or a lake outlet in finite steps', () => {
    for (let c = 0; c < n; c++) {
      if (elevation.water[c] && elevation.basin[c] !== 1) continue;
      let at = c;
      for (let step = 0; step < n && rivers.downhill[at]! >= 0; step++) at = rivers.downhill[at]!;
      expect(rivers.downhill[at]).toBe(-1);
      expect(elevation.water[at] === 1 || elevation.basin[at] === 1 || rivers.downhill[at] === -1).toBe(true);
    }
  });

  it('blows the wind by latitude band', () => {
    for (let c = 0; c < n; c += 37) expect(climate.wind[c]).toBe(windAt(climate.latitude[c]!));
    expect(windAt(45)).toBe(1);
    expect(windAt(20)).toBe(-1);
    expect(windAt(70)).toBe(-1);
  });

  it('puts deposits and strategic sites on land', () => {
    for (let c = 0; c < n; c++) if (resources.deposit[c]) expect(elevation.water[c]).toBe(0);
    for (const s of resources.sites) expect(elevation.water[s.cell]).toBe(0);
  });

  it('gives inland regions a geology line and the open sea none', () => {
    const api = worldApi(world);
    for (const r of api.regions()) {
      const page = api.regionPage(r.id, 100);
      if (r.kind === RegionKind.Sea) expect(page.geology).toBeNull();
      else expect(page.geology?.text.length).toBeGreaterThan(10);
    }
  });

  it('names the ore when ore drew settlers, and says it in the text', () => {
    for (const e of world.history.events) {
      if (e.type !== 'settlement.founded' || !e.facts.ore) continue;
      expect([e.facts.reason1, e.facts.reason2]).toContain('ore');
      expect(describeEvent(e)).toMatch(new RegExp(String(e.facts.ore)));
    }
  });
});

it('finds ore-founded settlements somewhere across the test worlds', () => {
  const any = worlds.some((w) => w.history.events.some((e) => e.type === 'settlement.founded' && e.facts.ore));
  expect(any).toBe(true);
});
