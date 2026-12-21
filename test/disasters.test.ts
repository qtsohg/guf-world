import { describe, expect, it } from 'vitest';
import { worldApi } from '../src/gen/api';
import { buildHazards } from '../src/gen/history/disasters';
import { describeEvent } from '../src/gen/lore/text';
import { generateWorld } from '../src/gen/pipeline';

/** Disasters, eras and the History page (M4 part 2). */
const DISASTERS = new Set(['eruption', 'earthquake', 'tsunami', 'flood', 'plague', 'wildfire', 'winter', 'star.fell']);
const worlds = ['dis-1', 'dis-2'].map((seed) => generateWorld({ seed, cells: 4000, historyYears: 300, disasters: 'cataclysmic' }));

describe.each(worlds.map((w) => [w.settings.seed, w] as const))('world %s', (_seed, world) => {
  const h = world.history;
  const hazards = buildHazards(world);
  const disasters = h.events.filter((e) => DISASTERS.has(e.type));

  it('has disasters, and each one strikes where the land allows it', () => {
    expect(disasters.length).toBeGreaterThan(5);
    for (const e of disasters) {
      const cell = e.place!.cell;
      if (e.type === 'eruption') expect(hazards.volcanoes).toContain(cell);
      if (e.type === 'earthquake') expect(hazards.quake).toContain(cell);
      if (e.type === 'tsunami') expect(hazards.trench).toContain(cell);
      if (e.type === 'flood') expect(hazards.flood).toContain(cell);
      if (e.type === 'wildfire') expect(hazards.fire).toContain(cell);
    }
  });

  it('tells every disaster in a whole sentence', () => {
    for (const e of h.events) {
      if (!DISASTERS.has(e.type) && e.type !== 'settlement.destroyed') continue;
      const text = describeEvent(e);
      expect(text).not.toMatch(/undefined|NaN|\bthe the\b/);
      expect(text).toMatch(/^[A-Z]/);
    }
  });

  it('leaves a town it destroys as a ruin, caused by the disaster or the beast', () => {
    for (const e of h.events.filter((x) => x.type === 'settlement.destroyed')) {
      const s = h.settlements[e.place!.settlement!]!;
      expect(s.ruined).toBe(e.year);
      const cause = h.events[e.causes[0]!]!.type;
      expect(DISASTERS.has(cause) || cause === 'beast.raid').toBe(true);
    }
  });

  it('counts an eruption\'s buried towns from the towns it actually destroyed', () => {
    for (const e of h.events.filter((x) => x.type === 'eruption')) {
      const lost = h.events.filter((x) => x.type === 'settlement.destroyed' && x.causes.includes(e.id)).length;
      expect(Number(e.facts.buried)).toBe(lost);
    }
  });

  it('never calls a short war that ended in a fall a long age of war', () => {
    for (const era of h.eras.filter((x) => x.event >= 0 && h.events[x.event]!.type === 'war.declared')) {
      const e = h.events[era.event]!;
      const peace = h.events.find((x) => x.type === 'peace' && x.causes[0] === e.id);
      const fell = e.actors.filter((a) => a.ref.kind === 'realm').map((a) => h.realms[a.ref.id]!.fell).filter((y): y is number => y !== null && y >= e.year);
      const len = peace ? Number(peace.facts.years) : Math.min(h.years, ...fell) - e.year;
      expect(len).toBeGreaterThanOrEqual(10);
    }
  });

  it('ties every scar to the disaster that made it', () => {
    for (const s of h.scars) {
      const e = h.events[s.event]!;
      expect(['eruption', 'wildfire', 'star.fell']).toContain(e.type);
      expect(s.from).toBe(e.year);
      expect(s.cells.length).toBeGreaterThan(0);
    }
  });

  it('cites the earthquake when a neighbour pounces on fallen walls', () => {
    for (const e of h.events.filter((x) => x.type === 'war.declared' && x.facts.reason === 'weakness')) {
      expect(e.causes.some((c) => h.events[c]!.type === 'earthquake')).toBe(true);
    }
  });

  it('splits history into ages that cover every year, each begun by its event', () => {
    expect(h.eras.length).toBeGreaterThanOrEqual(2);
    expect(h.eras[0]!.from).toBe(0);
    expect(h.eras[h.eras.length - 1]!.to).toBe(h.years - 1);
    for (let i = 1; i < h.eras.length; i++) {
      const era = h.eras[i]!;
      expect(era.from).toBe(h.eras[i - 1]!.to + 1);
      expect(h.events[era.event]!.year).toBe(era.from);
      expect(era.name).toMatch(/^the /);
    }
    expect(new Set(h.eras.map((e) => e.name)).size).toBe(h.eras.length);
  });

  it('builds the History page from events', () => {
    const book = worldApi(world).historyBook();
    expect(book.ages.length).toBe(h.eras.length);
    for (const { era, highlights } of book.ages) for (const e of highlights) expect(e.year >= era.from && e.year <= era.to).toBe(true);
    expect(book.people.length).toBeGreaterThan(0);
    for (const p of book.people) expect(p.best.figures).toContain(p.figure.id);
    for (const e of book.disasters) expect(DISASTERS.has(e.type)).toBe(true);
  });
});

describe('disaster frequency', () => {
  it('a calm world sees fewer disasters than a cataclysmic one', () => {
    const count = (disasters: 'calm' | 'cataclysmic') =>
      generateWorld({ seed: 'dis-1', cells: 4000, historyYears: 300, disasters }).history.events.filter((e) => DISASTERS.has(e.type)).length;
    expect(count('calm')).toBeLessThan(count('cataclysmic'));
  });
});
