import { describe, expect, it } from 'vitest';
import { worldApi } from '../src/gen/api';
import { stageHashes } from '../src/gen/hash';
import { generateWorld } from '../src/gen/pipeline';

/** Invariants over a few seeds (DESIGN.md §10). Small worlds keep this fast. */
const SEEDS = ['inv-1', 'inv-2', 'inv-3'];
const worlds = SEEDS.map((seed) => generateWorld({ seed, cells: 4000, historyYears: 200 }));

describe.each(worlds.map((w) => [w.settings.seed, w] as const))('world %s', (_seed, world) => {
  const h = world.history;
  const api = worldApi(world);

  it('every river ends in water', () => {
    const { downhill, river } = world.rivers;
    for (let c = 0; c < world.mesh.count; c++) {
      if (!river[c]) continue;
      let x = c;
      for (let steps = 0; steps < world.mesh.count && !world.elevation.water[x]; steps++) x = downhill[x]!;
      expect(world.elevation.water[x]).toBe(1);
    }
  });

  it('has settlements, realms and a few wars', () => {
    expect(h.realms.length).toBeGreaterThanOrEqual(4);
    expect(h.settlements.length).toBeGreaterThan(h.realms.length);
    expect(h.events.some((e) => e.type === 'war.declared')).toBe(true);
  });

  it('never puts a settlement in water', () => {
    for (const s of h.settlements) expect(world.elevation.water[s.cell]).toBe(0);
  });

  it('never has negative populations', () => {
    for (const s of h.settlements) for (const p of s.population) expect(p).toBeGreaterThanOrEqual(0);
  });

  it("links every event's actors, places and causes to things that exist", () => {
    for (const e of h.events) {
      for (const a of e.actors) {
        const table =
          a.ref.kind === 'settlement'
            ? h.settlements
            : a.ref.kind === 'realm'
              ? h.realms
              : a.ref.kind === 'figure'
                ? h.figures
                : a.ref.kind === 'beast'
                  ? h.beasts
                  : a.ref.kind === 'artifact'
                    ? h.artifacts
                    : a.ref.kind === 'faith'
                      ? h.faiths
                      : world.peoples.cultures;
        expect(table[a.ref.id], `${e.type} ${a.role}`).toBeDefined();
      }
      if (e.place) expect(e.place.cell).toBeLessThan(world.mesh.count);
      for (const c of e.causes) {
        expect(c).toBeLessThan(e.id);
        expect(h.events[c]!.year).toBeLessThanOrEqual(e.year);
      }
      expect(e.importance).toBeGreaterThanOrEqual(0);
      expect(e.importance).toBeLessThanOrEqual(1);
    }
  });

  it('gives every settlement a founding event with reasons', () => {
    for (const s of h.settlements) {
      const e = h.events[s.foundingEvent]!;
      expect(e.type).toBe('settlement.founded');
      expect(e.place?.settlement).toBe(s.id);
      expect(s.reasons.length).toBeGreaterThan(0);
    }
  });

  it('writes a sentence for every event', () => {
    for (const e of h.events) {
      const text = api.event(e.id).text;
      expect(text.length).toBeGreaterThan(10);
      expect(text).not.toMatch(/undefined|NaN|\[object/);
    }
  });

  it('backs every town-page claim with an event at that place', () => {
    const last = h.years - 1;
    for (const s of h.settlements.slice(0, 40)) {
      const page = api.settlementPage(s.id, last);
      expect(page.whyHere.event.id).toBe(s.foundingEvent);
      for (const e of page.keyMoments) {
        const ev = h.events[e.id]!;
        const touches = ev.place?.settlement === s.id || ev.actors.some((a) => a.ref.kind === 'settlement' && a.ref.id === s.id);
        expect(touches).toBe(true);
        expect(e.year).toBeLessThanOrEqual(last);
      }
      for (const o of page.owners) expect(h.events[o.event.id]).toBeDefined();
    }
  });

  it('only shows a ruin after it was razed', () => {
    for (const s of h.settlements.filter((x) => x.ruined !== null)) {
      const before = api.settlementsAt(s.ruined! - 1).find((t) => t.id === s.id);
      const after = api.settlementsAt(s.ruined!).find((t) => t.id === s.id);
      if (before) expect(before.tier).not.toBe('ruin');
      expect(after?.tier).toBe('ruin');
    }
  });
});

describe('history seeds and interventions', () => {
  it('re-rolling history keeps the land', () => {
    const a = stageHashes(generateWorld({ seed: 'land', cells: 4000, historyYears: 50 }));
    const b = stageHashes(generateWorld({ seed: 'land', historySeed: 'other', cells: 4000, historyYears: 50 }));
    for (const stage of ['mesh', 'elevation', 'climate', 'rivers', 'biomes'] as const) expect(b[stage]).toBe(a[stage]);
    expect(b.history).not.toBe(a.history);
  });

  it('a "forbid war" intervention is obeyed, and the years before it are untouched', () => {
    const settings = { seed: 'inv-1', cells: 4000, historyYears: 200 };
    const plain = generateWorld(settings).history;
    const firstWar = plain.events.find((e) => e.type === 'war.declared')!;
    const edited = generateWorld(settings, [{ kind: 'forbid', eventType: 'war.declared', from: firstWar.year, to: 9999 }]).history;
    expect(edited.events.some((e) => e.type === 'war.declared' && e.year >= firstWar.year)).toBe(false);
    const before = (h: typeof plain) => JSON.stringify(h.events.filter((e) => e.year < firstWar.year).map(({ importance: _, ...e }) => e));
    expect(before(edited)).toBe(before(plain));
  });
});

describe('fixes from review', () => {
  const world = generateWorld({ seed: 'inv-2', cells: 4000, historyYears: 200 });
  const api = worldApi(world);

  it('shows a positive population for towns founded after the last census', () => {
    const late = world.history.settlements.filter((s) => s.population.length === 0);
    for (const s of late) expect(api.settlementPage(s.id, world.history.years - 1).state!.population).toBeGreaterThan(0);
  });

  it('map snapshots are taken after the year’s conquests', () => {
    // A town can change hands twice in a year: the last taker holds it on the map.
    const last = new Map(world.history.events.filter((e) => e.type === 'settlement.conquered').map((e) => [`${e.year} ${e.place!.settlement}`, e]));
    for (const e of last.values()) {
      if (!world.history.territory.years.includes(e.year)) continue;
      const attacker = e.actors.find((a) => a.role === 'attacker')!.ref.id;
      expect(api.territoryAt(e.year)[e.place!.cell]).toBe(attacker);
    }
  });
});
