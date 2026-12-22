import { describe, expect, it } from 'vitest';
import { worldApi } from '../src/gen/api';
import { inWords, storyteller, type Tale } from '../src/gen/lore/tales';
import { generateWorld } from '../src/gen/pipeline';

/** Tales (M5 part 1): every line rests on recorded events, and only on what had happened by then. */
describe.each(['tl-1', 'tl-2', 'tl-3'])('tales of world %s', (seed) => {
  const world = generateWorld({ seed, cells: 4000, historyYears: 400 });
  const h = world.history;
  const st = storyteller(world);
  const all: [string, Tale][] = [
    ...h.artifacts.map((a): [string, Tale] => [`artifact ${a.name}`, st.artifactTale(a.id)]),
    ...h.beasts.map((b): [string, Tale] => [`beast ${b.name}`, st.beastTale(b.id)]),
    ...h.figures.map((f): [string, Tale] => [`figure ${f.name}`, st.figureTale(f.id)]),
    ...h.realms.map((r): [string, Tale] => [`realm ${r.name}`, st.realmTale(r.id, h.years - 1)]),
    ...h.eras.map((e): [string, Tale] => [`age ${e.name}`, st.eraTale(e.id)]),
  ];

  it('tells everyone and everything', () => {
    for (const [who, tale] of all) expect(tale.length, who).toBeGreaterThan(0);
  });

  it('backs every line with an event', () => {
    for (const [who, tale] of all)
      for (const l of tale.flat()) {
        expect(l.events.length, `${who}: ${l.text}`).toBeGreaterThan(0);
        for (const e of l.events) expect(h.events[e], `${who}: ${l.text}`).toBeDefined();
      }
  });

  it('writes clean sentences', () => {
    for (const [who, tale] of all)
      for (const l of tale.flat()) {
        expect(l.text, who).not.toMatch(/undefined|NaN|null|Infinity|  | ,|,,|\.\.|, \.|the the|\bthe The\b|-1\b/);
        expect(l.text, who).toMatch(/^[\p{Lu}\d].*[.!?]$/u);
      }
  });

  it('names no year that lies after its events', () => {
    for (const [who, tale] of all)
      for (const l of tale.flat()) {
        const latest = Math.max(...l.events.map((e) => h.events[e]!.year));
        for (const m of l.text.matchAll(/\b(?:in|In|year|from) (\d{1,3})\b(?! (?:km|years|towns|ports))/g)) expect(Number(m[1]), `${who}: ${l.text}`).toBeLessThanOrEqual(latest);
      }
  });

  it('tells a realm only up to the year asked', () => {
    for (const r of h.realms) {
      const year = Math.min(h.years - 1, r.founded + 30);
      for (const l of st.realmTale(r.id, year).flat()) for (const e of l.events) expect(h.events[e]!.year).toBeLessThanOrEqual(year);
      if (r.founded > 0) expect(st.realmTale(r.id, r.founded - 1)).toEqual([]);
    }
  });

  it('follows a treasure through every hand it passed', () => {
    for (const a of h.artifacts) {
      const told = new Set(st.artifactTale(a.id).flat().flatMap((l) => l.events));
      for (const x of a.holders) expect(told.has(x.event), a.name).toBe(true);
    }
  });

  it('tells the same tale every time, and puts it on the pages', () => {
    const again = storyteller(world);
    const api = worldApi(world);
    for (const a of h.artifacts.slice(0, 5)) {
      expect(again.artifactTale(a.id)).toEqual(st.artifactTale(a.id));
      expect(api.artifactPage(a.id).tale.flat().map((l) => l.text)).toEqual(st.artifactTale(a.id).flat().map((l) => l.text));
    }
  });
});

describe('inWords', () => {
  it('spells small numbers and leaves large ones as figures', () => {
    expect([0, 1, 13, 20, 42, 99, 100, 1200].map(inWords)).toEqual(['no', 'one', 'thirteen', 'twenty', 'forty-two', 'ninety-nine', '100', '1,200']);
  });
});
