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

  it('counts wars and losses as the record does', () => {
    for (const f of h.figures) {
      const reign = h.realms.flatMap((r) => r.rulers.filter((x) => x.figure === f.id).map((x) => ({ realm: r.id, ...x })))[0];
      if (!reign || !st.figureTale(f.id).flat().some((l) => l.text.endsWith('lost none.'))) continue;
      const death = h.events.find((e) => e.type === 'ruler.died' && e.actors[0]!.ref.id === f.id)?.id ?? Infinity;
      const lost = h.events.filter((e) => e.id > reign.event && e.id < death && e.year <= (f.died ?? h.years) && /conquered|razed/.test(e.type) && e.actors.some((a) => a.role === 'defender' && a.ref.id === reign.realm));
      expect(lost.length, f.name).toBe(0);
    }
    for (const r of h.realms) {
      const line = st.realmTale(r.id, h.years - 1).flat().find((l) => l.text.includes('They were at war'));
      // One war is one event: an ally of the realm joining in is the ally's war.
      for (const e of line?.events ?? []) if (h.events[e]!.type === 'war.joined') expect(h.events[e]!.actors.some((a) => a.role !== 'defender' && a.ref.id === r.id)).toBe(true);
    }
  });

  it('adds up: each "N years later" in a treasure\'s tale counts from the line before', () => {
    const words = new Map(Array.from({ length: 100 }, (_, i) => [inWords(i), i]));
    for (const a of h.artifacts) {
      let clock = a.made;
      for (const l of st.artifactTale(a.id).slice(1).flat()) {
        const m = /^(?:After )?([\w-]+) years(?: later)?,/.exec(l.text);
        const year = h.events[l.events[0]!]!.year;
        if (m) expect(clock + (words.get(m[1]!.toLowerCase()) ?? Number(m[1])), l.text).toBe(year);
        clock = year;
      }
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
