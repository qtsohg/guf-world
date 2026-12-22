import { describe, expect, it } from 'vitest';
import { worldApi, type SettlementPage, type TaleLineView } from '../src/gen/api';
import { generateWorld } from '../src/gen/pipeline';

/** Inns, hooks and ruins as dungeons (M5 part 2): what is told as true rests on events that had happened by then. */
describe.each(['tv-1', 'tv-2'])('taverns of world %s', (seed) => {
  const world = generateWorld({ seed, cells: 4000, historyYears: 400 });
  const api = worldApi(world);
  const h = world.history;
  const pages = [60, 200, 399].flatMap((y) => api.settlementsAt(y).map((s) => api.settlementPage(s.id, y)));
  const lines = (p: SettlementPage): TaleLineView[] => [
    ...p.inns.flatMap((i) => [i.namedFor, ...(i.memory ? [i.memory] : []), ...i.rumours]),
    ...p.hooks.map((k) => k.because),
    ...(p.dungeon ? [...p.dungeon.story, ...p.dungeon.places.map((x) => x.line), ...p.dungeon.treasures.map((x) => x.line), ...p.dungeon.taken, ...(p.dungeon.master ? [p.dungeon.master.line] : [])] : []),
  ];

  it('has inns, hooks and dungeons to offer', () => {
    const last = pages.filter((p) => p.year === 399);
    expect(last.some((p) => p.inns.length >= 2)).toBe(true);
    expect(last.some((p) => p.hooks.length >= 2)).toBe(true);
    for (const p of last) expect(!!p.dungeon, p.name).toBe(p.state?.tier === 'ruin');
    for (const p of last) if (p.dungeon) expect(p.inns.length + p.hooks.length, p.name).toBe(0);
  });

  it('rests every line on an event that had already happened', () => {
    for (const p of pages)
      for (const l of lines(p)) {
        expect(h.events[l.event.id], l.text).toBeDefined();
        expect(l.event.year, `${p.name} in ${p.year}: ${l.text}`).toBeLessThanOrEqual(p.year);
        for (const m of l.text.matchAll(/\b(?:in|since|before|until) (\d{1,3})\b/g)) expect(Number(m[1]), l.text).toBeLessThanOrEqual(p.year);
      }
  });

  it('writes clean sentences', () => {
    for (const p of pages) {
      const text = [...lines(p).map((l) => l.text), ...p.hooks.map((k) => k.goal), ...p.inns.map((i) => i.fare)];
      for (const t of text) expect(t).not.toMatch(/undefined|NaN|null|Infinity|\{|  | ,|,,|\.\.|, \.|the the|\bthe The\b/);
      for (const l of lines(p)) expect(l.text).toMatch(/^[\p{Lu}\d].*[.!?]$/u);
    }
  });

  it('gives each inn in a town its own name, keeper and talk', () => {
    for (const p of pages) {
      const unique = (xs: string[]) => expect(new Set(xs).size, `${p.name}: ${xs.join(' | ')}`).toBe(xs.length);
      unique(p.inns.map((i) => i.name));
      unique(p.inns.flatMap((i) => i.rumours.map((r) => r.text)));
      for (const i of p.inns) expect(i.opened).toBeLessThanOrEqual(p.year);
    }
  });

  it('keeps an inn the same from year to year, but not its keeper for ever', () => {
    let kept = 0;
    let changed = 0;
    for (const s of api.settlementsAt(399)) {
      const then = api.settlementPage(s.id, 200).inns;
      const now = api.settlementPage(s.id, 399).inns;
      for (const i of now) {
        const before = then.find((x) => x.id === i.id);
        if (!before) continue;
        expect(before.name).toBe(i.name);
        expect(before.opened).toBe(i.opened);
        if (before.keeper.since === i.keeper.since) kept++;
        else changed++;
      }
    }
    expect(changed).toBeGreaterThan(kept);
  });

  it('only sends parties after what is still out there', () => {
    for (const p of pages)
      for (const k of p.hooks) {
        if (k.kind === 'beast') expect(api.beastsAt(p.year).some((b) => b.lair === k.cell), k.title).toBe(true);
        if (k.kind === 'ruin') expect(api.settlementsAt(p.year).some((s) => s.cell === k.cell && s.tier === 'ruin'), k.title).toBe(true);
        if (k.kind === 'war') expect(api.warsAt(p.year).some((w) => w.event === k.because.event.id && [w.attacker, w.defender].includes(p.realm!.id)), k.title).toBe(true);
        if (k.kind === 'treasure') expect(h.artifacts.some((a) => k.because.event.id === a.holders.filter((x) => x.year <= p.year).at(-1)?.event), k.title).toBe(true);
      }
    for (const p of pages) for (const t of p.dungeon?.treasures ?? []) expect(api.artifact(t.artifact, p.year).where).toBe(`lost in the ruins of ${p.name}`);
  });

  it('tells the same world the same way', () => {
    const again = worldApi(generateWorld({ seed, cells: 4000, historyYears: 400 }));
    for (const p of pages.filter((x) => x.year === 399).slice(0, 30)) expect(again.settlementPage(p.id, p.year)).toEqual(p);
  });
});
