import { describe, expect, it } from 'vitest';
import { worldApi } from '../src/gen/api';
import { generateWorld } from '../src/gen/pipeline';
import { realmColour } from '../src/render/palette';

/** The pages behind the map: ages, events and ruins, all built from recorded events. */
describe.each(['pg-1', 'pg-2'])('pages of world %s', (seed) => {
  const world = generateWorld({ seed, cells: 4000, historyYears: 300 });
  const api = worldApi(world);
  const last = api.years - 1;

  it('gives every age a page whose events and people belong to it', () => {
    const eras = api.eras();
    expect(eras.length).toBe(api.summary().eras);
    let wars = 0;
    for (const era of eras) {
      const p = api.eraPage(era.id);
      expect(p.era.id).toBe(era.id);
      expect(p.highlights.length).toBeGreaterThan(0);
      for (const e of [...p.highlights, ...p.people.map((x) => x.best)]) {
        expect(e.year).toBeGreaterThanOrEqual(era.from);
        expect(e.year).toBeLessThanOrEqual(era.to);
      }
      for (const r of p.realmsFell) expect(r.fell).not.toBeNull();
      wars += p.counts.wars;
    }
    // The ages cover the whole history, each war once.
    expect(wars).toBe(world.history.events.filter((e) => e.type === 'war.declared').length);
  });

  it('links an event to what led to it and what came of it, both ways', () => {
    for (const b of api.battlefieldsAt(last)) {
      const p = api.eventPage(b.id);
      expect(p.causes.length).toBeGreaterThan(0);
      for (const c of p.causes) expect(world.history.events[b.id]!.causes).toContain(c.id);
      for (const e of p.effects) expect(world.history.events[e.id]!.causes).toContain(b.id);
    }
  });

  it('says what ended every ruin, from the year it fell', () => {
    const ruins = world.history.settlements.filter((s) => s.ruined !== null);
    expect(ruins.length).toBeGreaterThan(0);
    for (const s of ruins) {
      const p = api.settlementPage(s.id, last).ruined;
      expect(p, s.name).not.toBeNull();
      expect(p!.event.year).toBe(s.ruined);
      expect(p!.event.settlement).toBe(s.id);
      if (s.ruined! > s.founded) expect(api.settlementPage(s.id, s.ruined! - 1).ruined).toBeNull();
    }
  });

  it('gives realms alive together different colours while there are enough to go round', () => {
    for (const year of [0, 100, 200, last]) {
      const alive = api.realms().filter((r) => r.founded <= year && (r.fell === null || r.fell > year));
      const colours = new Set(alive.map((r) => realmColour(api, r.id)));
      // Colours last a realm's whole life, so a rare far-off repeat is allowed.
      expect(colours.size).toBeGreaterThanOrEqual(Math.min(alive.length, 14) - 2);
    }
  });
});
