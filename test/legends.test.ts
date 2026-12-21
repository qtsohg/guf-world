import { describe, expect, it } from 'vitest';
import { worldApi } from '../src/gen/api';
import { BEASTS, beastHabitats } from '../src/gen/history/legends';
import { describeEvent } from '../src/gen/lore/text';
import { generateWorld } from '../src/gen/pipeline';

/** Beasts, heroes, artifacts and faith (M4 part 3). */
const LEGEND = new Set([
  'beast.arrived', 'beast.raid', 'beast.slain', 'beast.died', 'hero.fell',
  'artifact.made', 'artifact.taken', 'artifact.lost', 'artifact.found',
  'faith.founded', 'temple.built', 'faith.schism',
]);
const worlds = ['leg-1', 'leg-2', 'leg-3'].map((seed) => generateWorld({ seed, cells: 4000, historyYears: 300 }));

describe.each(worlds.map((w) => [w.settings.seed, w] as const))('world %s', (_seed, world) => {
  const h = world.history;
  const habitats = beastHabitats(world);
  const dist = (a: number, b: number) => Math.hypot(world.mesh.x[a]! - world.mesh.x[b]!, world.mesh.y[a]! - world.mesh.y[b]!);

  it('tells every legend in a whole sentence', () => {
    for (const e of h.events) {
      if (!LEGEND.has(e.type)) continue;
      const text = describeEvent(e);
      expect(text, e.type).not.toMatch(/undefined|\bNaN\b/);
      expect(text, e.type).not.toMatch(/\bthe the\b/i);
      expect(text).toMatch(/^\p{Lu}/u);
    }
  });

  it('lairs each beast where its kind lives; a lich in an old ruin', () => {
    for (const b of h.beasts) {
      if (b.kind === 'lich') {
        const ruin = h.settlements.find((s) => s.cell === b.lair)!;
        expect(ruin.ruined).not.toBeNull();
        expect(ruin.ruined!).toBeLessThanOrEqual(b.arrived - 20);
        expect(h.figures[b.villain]!.role).toBe('villain');
      } else expect(habitats[b.kind]).toContain(b.lair);
    }
  });

  it('raids only within reach, and never after the beast is gone', () => {
    for (const e of h.events.filter((x) => x.type === 'beast.raid')) {
      const b = h.beasts[e.actors[0]!.ref.id]!;
      expect(dist(e.place!.cell, b.lair)).toBeLessThanOrEqual(BEASTS[b.kind].range + 1);
      expect(e.year).toBeGreaterThan(b.arrived);
      if (b.died !== null) expect(e.year).toBeLessThanOrEqual(b.died);
    }
  });

  it('credits each slain beast to a hero who appears in the slaying', () => {
    for (const b of h.beasts.filter((x) => x.slainBy >= 0)) {
      const hero = h.figures[b.slainBy]!;
      expect(hero.role).toBe('hero');
      expect(h.events[hero.event]!.type).toBe('beast.slain');
      expect(h.events[hero.event]!.year).toBe(b.died);
    }
  });

  it('tracks every treasure from its making, each change of hands backed by an event that names it', () => {
    for (const a of h.artifacts) {
      expect(h.events[a.holders[0]!.event]!.type).toBe('artifact.made');
      for (let i = 0; i < a.holders.length; i++) {
        const x = a.holders[i]!;
        if (i > 0) expect(x.year).toBeGreaterThanOrEqual(a.holders[i - 1]!.year);
        const e = h.events[x.event]!;
        if (x.kind === 'lair') expect(e.type).toBe('beast.died');
        else expect(e.actors.some((r) => r.ref.kind === 'artifact' && r.ref.id === a.id)).toBe(true);
        if (x.kind === 'beast') expect(BEASTS[h.beasts[x.id]!.kind].hoards).toBe(true);
      }
    }
  });

  it('answers for a treasure in any year, even before it was made', () => {
    for (const w of worlds) {
      const api = worldApi(w);
      for (const a of w.history.artifacts) {
        if (a.made > 0) expect(api.artifact(a.id, a.made - 1).where).toMatch(/^not yet made/);
        expect(api.artifact(a.id, a.made).lost).toBe(false);
      }
    }
  });

  it('gives every temple a faith, and every schism a parent and a new name', () => {
    for (const s of h.settlements) for (const t of s.temple) expect(h.faiths[t.faith]).toBeDefined();
    for (const f of h.faiths) if (f.parent >= 0) expect(h.faiths[f.parent]!.founded).toBeLessThanOrEqual(f.founded);
    expect(new Set(h.faiths.map((f) => f.name)).size).toBe(h.faiths.length);
  });

  it('puts beasts, treasures and faiths in the History page', () => {
    const book = worldApi(world).historyBook();
    expect(book.beasts.length).toBe(h.beasts.length);
    expect(book.artifacts.length).toBe(h.artifacts.length);
    expect(book.faiths.length).toBe(h.faiths.length);
    expect(h.faiths.length).toBeGreaterThan(0);
  });
});

describe('legends across seeds', () => {
  it('has beasts, heroes and treasures somewhere', () => {
    const all = worlds.flatMap((w) => w.history.events);
    for (const t of ['beast.arrived', 'beast.raid', 'artifact.made', 'temple.built']) expect(all.some((e) => e.type === t), t).toBe(true);
  });
});
