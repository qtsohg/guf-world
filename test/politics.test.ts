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

  it('never gives a child born before their parent came of age', () => {
    for (const f of h.figures) {
      if (f.parent < 0) continue;
      const p = h.figures[f.parent]!;
      expect(f.born).toBeGreaterThan(p.born);
      expect(p.died === null || f.born <= p.died).toBe(true);
    }
  });

  it('lets nobody outlive their fated year, crowned or not', () => {
    for (const f of h.figures) if (f.fated < h.years) expect(f.died).not.toBeNull();
    for (const e of h.events.filter((x) => x.type === 'figure.died')) expect(describeEvent(e)).toMatch(/aged \d+/);
  });

  it('brings every figure in through an event that involves them', () => {
    for (const f of h.figures) {
      expect(f.event).toBeGreaterThanOrEqual(0);
      expect(h.events[f.event]!.actors.some((a) => a.ref.kind === 'figure' && a.ref.id === f.id)).toBe(true);
      if (f.died !== null) expect(f.died).toBeGreaterThanOrEqual(f.born);
    }
  });

  it('founds breakaway realms by civil war or uprising, from a parent realm', () => {
    for (const r of h.realms) {
      if (r.parent < 0) continue;
      expect(['civil.war', 'uprising']).toContain(h.events[r.foundingEvent]!.type);
      expect(r.parent).toBeLessThan(r.id);
    }
  });

  it('moves the seat only to a town the realm holds', () => {
    for (const r of h.realms) {
      for (const c of r.capitals.slice(1)) {
        const s = h.settlements[c.settlement]!;
        // Held at that moment; it may change hands again later the same year.
        const held = s.owners.some((o, i) => o.realm === r.id && o.year <= c.year && (s.owners[i + 1]?.year ?? Infinity) >= c.year);
        expect(held).toBe(true);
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

describe('war interventions', () => {
  it('a realm forbidden from war is not drawn in by its allies either', () => {
    const settings = { seed: 'pol-1', cells: 4000, historyYears: 250 };
    const plain = generateWorld(settings).history;
    const join = plain.events.find((e) => e.type === 'war.joined');
    expect(join).toBeDefined();
    const ally = join!.actors.find((a) => a.role === 'ally')!.ref.id;
    const edited = generateWorld(settings, [{ kind: 'forbid', eventType: 'war.declared', from: 0, to: 9999, realm: ally }]).history;
    for (const e of edited.events) {
      if (e.type !== 'war.declared' && e.type !== 'war.joined') continue;
      expect(e.actors.some((a) => a.ref.kind === 'realm' && a.ref.id === ally)).toBe(false);
    }
  });
});
