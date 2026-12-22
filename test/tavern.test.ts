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
  });

  it('lists every treasure that lies in a ruin, and no other', () => {
    for (const p of pages.filter((x) => x.dungeon)) {
      const cell = h.settlements[p.id]!.cell;
      const there = h.artifacts.filter((a) => {
        const x = a.holders.filter((y) => y.year <= p.year).at(-1);
        if (!x || x.kind === 'realm') return false;
        return (x.kind === 'ruin' ? h.settlements[x.id]!.cell : x.kind === 'field' ? x.id : h.beasts[x.id]!.lair) === cell;
      });
      expect(p.dungeon!.treasures.map((t) => t.artifact), p.name).toEqual(there.map((a) => a.id));
    }
  });

  it('dates a ruin\'s temple from its first stone, and names all the seats', () => {
    for (const p of pages.filter((x) => x.dungeon)) {
      const s = h.settlements[p.id]!;
      const temple = p.dungeon!.places.find((x) => x.name.startsWith('The temple'));
      if (temple) expect(temple.line.text).toContain(`Raised in ${s.temple[0]!.year} `);
      for (const r of h.realms) if (r.capitals.some((c) => c.settlement === p.id)) expect(p.dungeon!.story.some((l) => l.text.includes(r.name)), p.name).toBe(true);
    }
  });

  it('keeps a keeper the same person for as long as they keep the inn', () => {
    for (const s of api.settlementsAt(399).slice(0, 40)) {
      const seen = new Map<string, string>();
      for (let y = s.id % 7; y < 400; y += 7)
        for (const i of api.settlementPage(s.id, y).inns) {
          const who = `${i.keeper.name}, who ${i.keeper.habit}`;
          const key = `${i.id}/${i.keeper.since}`;
          expect(seen.get(key) ?? who, `${s.name} ${y}`).toBe(who);
          seen.set(key, who);
        }
    }
  });

  it('remembers people for deeds, not for dying', () => {
    for (const p of pages) for (const x of p.people) expect(x.event.type).not.toMatch(/died/);
  });

  it('tells the same world the same way', () => {
    const again = worldApi(generateWorld({ seed, cells: 4000, historyYears: 400 }));
    for (const p of pages.filter((x) => x.year === 399).slice(0, 30)) expect(again.settlementPage(p.id, p.year)).toEqual(p);
  });
});
