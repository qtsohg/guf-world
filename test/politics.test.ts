import { describe, expect, it } from 'vitest';
import { worldApi } from '../src/gen/api';
import { describeEvent } from '../src/gen/lore/text';
import { generateWorld } from '../src/gen/pipeline';

/** Rulers, succession, civil wars, alliances and colonies (M4 part 1). */
const SEEDS = ['pol-1', 'pol-2', 'pol-3'];
const worlds = SEEDS.map((seed) => generateWorld({ seed, cells: 4000, historyYears: 250 }));

describe.each(worlds.map((w) => [w.settings.seed, w] as const))('world %s', (_seed, world) => {
  const h = world.history;
  const api = worldApi(world);

  it('gives every realm still standing a living ruler of its own', () => {
    for (const r of h.realms) {
      expect(r.rulers.length).toBeGreaterThan(0);
      if (r.fell !== null) continue;
      const last = h.figures[r.rulers[r.rulers.length - 1]!.figure]!;
      expect(last.died).toBeNull();
      expect(last.realm).toBe(r.id);
    }
  });

  it('crowns rulers in order, each with a crowning event that names them', () => {
    for (const r of h.realms) {
      for (let i = 0; i < r.rulers.length; i++) {
        const x = r.rulers[i]!;
        if (i > 0) expect(x.from).toBeGreaterThanOrEqual(r.rulers[i - 1]!.from);
        const e = h.events[x.event]!;
        expect(e.type).toBe('ruler.crowned');
        expect(e.actors.some((a) => a.ref.kind === 'figure' && a.ref.id === x.figure)).toBe(true);
      }
    }
  });

  it('brings every figure in through an event that involves them', () => {
    for (const f of h.figures) {
      expect(f.event).toBeGreaterThanOrEqual(0);
      expect(h.events[f.event]!.actors.some((a) => a.ref.kind === 'figure' && a.ref.id === f.id)).toBe(true);
      if (f.died !== null) expect(f.died).toBeGreaterThanOrEqual(f.born);
    }
  });

  it('founds breakaway realms by civil war, from a parent realm', () => {
    for (const r of h.realms) {
      if (r.parent < 0) continue;
      expect(h.events[r.foundingEvent]!.type).toBe('civil.war');
      expect(r.parent).toBeLessThan(r.id);
    }
  });

  it('moves the seat only to a town the realm holds', () => {
    for (const r of h.realms) {
      for (const c of r.capitals.slice(1)) {
        const s = h.settlements[c.settlement]!;
        const owner = s.owners.filter((o) => o.year <= c.year).pop()!;
        expect(owner.realm).toBe(r.id);
      }
    }
  });

  it('says how far colonists sailed', () => {
    for (const s of h.settlements) {
      if (s.push !== 'colony') continue;
      const e = h.events[s.foundingEvent]!;
      expect(Number(e.facts.seaKm)).toBeGreaterThan(0);
      expect(describeEvent(e)).toMatch(/sailed/);
    }
  });

  it('never declares war "out of plain ambition" now that every realm has a ruler', () => {
    for (const e of h.events) if (e.type === 'war.declared') expect(describeEvent(e)).not.toMatch(/plain ambition/);
  });

  it('builds a realm page and a figure page for everyone', () => {
    for (const r of h.realms) {
      const page = api.realmPage(r.id, h.years - 1);
      expect(page.rulers.length).toBeGreaterThan(0);
      if (page.exists) expect(page.ruler).not.toBeNull();
    }
    for (const f of h.figures) expect(api.figurePage(f.id).deeds.length).toBeGreaterThan(0);
  });
});

it('settles land across the sea somewhere in the test worlds', () => {
  expect(worlds.some((w) => w.history.settlements.some((s) => s.push === 'colony'))).toBe(true);
});
