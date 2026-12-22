import { describe, expect, it } from 'vitest';
import { worldApi } from '../src/gen/api';
import { describeEvent } from '../src/gen/lore/text';
import type { RaceId } from '../src/gen/peoples/races';
import { generateWorld } from '../src/gen/pipeline';
import type { Settings } from '../src/gen/settings';
import type { World } from '../src/gen/world';

/** Balance of the peoples (DESIGN.md §4.8): who wins is a setting, not a foregone conclusion. */

const SEEDS = ['bl-1', 'bl-2', 'bl-3', 'bl-4'];
const make = (seed: string, s: Partial<Settings> = {}) => generateWorld({ seed, cells: 4000, historyYears: 500, ...s });

/** Share of the living towns ruled by each people at the end of history. */
function ruled(w: World): Map<RaceId, number> {
  const out = new Map<RaceId, number>();
  const living = w.history.settlements.filter((s) => s.ruined === null);
  for (const s of living) {
    const race = w.peoples.cultures[w.history.realms[s.owners.at(-1)!.realm]!.culture]!.race;
    out.set(race, (out.get(race) ?? 0) + 1 / living.length);
  }
  return out;
}
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

describe('balance', () => {
  const normal = SEEDS.map((s) => make(s));

  it('lets one people rule more with conquest than with rivals', () => {
    const top = (ws: World[]) => mean(ws.map((w) => Math.max(...ruled(w).values())));
    const rival = top(SEEDS.map((s) => make(s, { empires: 'rival' })));
    const conquest = top(SEEDS.map((s) => make(s, { empires: 'conquest' })));
    expect(rival).toBeLessThan(0.6);
    expect(conquest).toBeGreaterThan(rival + 0.2);
    expect(top(normal)).toBeLessThan(conquest);
  }, 40_000);

  it('makes a people win more when it is stronger, and less when it is weaker', () => {
    const orcs = (might: number) => mean(SEEDS.map((s) => ruled(make(s, { might: { orc: might } as never })).get('orc') ?? 0));
    const usual = mean(normal.map((w) => ruled(w).get('orc') ?? 0));
    expect(orcs(3)).toBeGreaterThan(usual + 0.2);
    expect(orcs(0.5)).toBeLessThan(usual);
  }, 40_000);

  it('tells every rising from the conquest that caused it', () => {
    let risings = 0;
    for (const w of normal) {
      const api = worldApi(w);
      for (const e of w.history.events) {
        if (e.type !== 'uprising') continue;
        risings++;
        const seat = e.place!.settlement!;
        const cause = w.history.events[e.causes[0]!]!;
        expect(cause.type).toBe('settlement.conquered');
        expect(cause.place!.settlement).toBe(seat);
        // The years of rule never reach back past the realm that ruled.
        expect(Number(e.facts.years)).toBeLessThanOrEqual(e.year - w.history.realms[e.actors.find((a) => a.role === 'realm')!.ref.id]!.founded);
        const rebel = w.history.realms[e.actors.find((a) => a.role === 'rebel')!.ref.id]!;
        const parent = w.history.realms[rebel.parent]!;
        expect(rebel.culture).toBe(w.history.settlements[seat]!.culture);
        expect(rebel.culture).not.toBe(parent.culture);
        expect(rebel.foundingEvent).toBe(e.id);
        expect(rebel.rulers.length).toBeGreaterThan(0);
        expect(api.realmPage(rebel.id, e.year).parent?.event.id).toBe(e.id);
        expect(describeEvent(e)).toContain(rebel.name);
      }
      const names = w.history.realms.map((r) => r.name);
      expect(new Set(names).size).toBe(names.length);
    }
    expect(risings).toBeGreaterThan(0);
  });

  it('has no risings when wars are forbidden', () => {
    const w = generateWorld({ seed: 'bl-1', cells: 4000, historyYears: 300 }, [{ kind: 'forbid', eventType: 'war.declared', from: 100, to: 300 }]);
    expect(w.history.events.some((e) => (e.type === 'uprising' || e.type === 'civil.war') && e.year >= 100)).toBe(false);
  });

  it('goes to war to take back a town over the day it was lost, not the day it was won', () => {
    for (const w of normal) {
      const h = w.history;
      for (const e of h.events) {
        if (e.type !== 'war.declared' || e.facts.reason !== 'reclaim') continue;
        const att = e.actors.find((a) => a.role === 'attacker')!.ref.id;
        const town = h.settlements.find((s) => s.name === e.facts.about)!;
        const lost = h.events[e.causes[0]!]!;
        const i = town.owners.findIndex((o) => o.event === lost.id);
        expect(i).toBeGreaterThan(0);
        expect(town.owners[i - 1]!.realm).toBe(att);
      }
    }
  });
});
