import type { EventType, HistEvent } from './types';

const WEIGHT: Record<EventType, number> = {
  'realm.founded': 1.2,
  'settlement.founded': 0.3,
  'settlement.grew': 0.3,
  'trade.established': 0.08,
  drought: 0.25,
  famine: 0.35,
  'war.declared': 0.45,
  battle: 0.45,
  'settlement.conquered': 0.7,
  'settlement.razed': 0.8,
  peace: 0.4,
  'realm.fell': 1,
  'ruler.crowned': 0.35,
  'ruler.died': 0.4,
  'figure.died': 0.15,
  'succession.disputed': 0.5,
  'civil.war': 0.9,
  uprising: 0.85,
  'alliance.formed': 0.4,
  'alliance.ended': 0.3,
  'war.joined': 0.45,
  'capital.moved': 0.5,
  eruption: 1.1,
  earthquake: 0.7,
  tsunami: 0.9,
  flood: 0.45,
  plague: 1,
  wildfire: 0.35,
  winter: 0.5,
  'star.fell': 0.9,
  'settlement.destroyed': 0.7,
  'beast.arrived': 0.7,
  'beast.raid': 0.3,
  'beast.slain': 1,
  'beast.died': 0.4,
  'hero.fell': 0.45,
  'artifact.made': 0.55,
  'artifact.taken': 0.45,
  'artifact.lost': 0.4,
  'artifact.found': 0.55,
  'faith.founded': 0.5,
  'temple.built': 0.12,
  'faith.schism': 0.75,
};

const DISASTERS = new Set<EventType>(['eruption', 'earthquake', 'tsunami', 'flood', 'plague', 'wildfire', 'winter', 'star.fell']);

/**
 * importance = type weight × scale × fame × novelty + 0.3 × importance of what it caused,
 * then normalised per century so quiet centuries still have highlights
 * (DESIGN.md "What counts as a key event"). Only the three biggest
 * consequences count, so a drought that caused twenty small famines does not
 * outrank a war. Causes always point to earlier events, so one backward pass
 * is enough.
 */
export function computeImportance(events: HistEvent[]): void {
  const seen = new Set<EventType>();
  const base = new Float64Array(events.length);
  // Fame: people who turn up in many events make their events count for more.
  const deeds = new Map<number, number>();
  for (const e of events) for (const a of e.actors) if (a.ref.kind === 'figure') deeds.set(a.ref.id, (deeds.get(a.ref.id) ?? 0) + 1);
  for (const e of events) {
    const pop = Number(e.facts.pop ?? 0);
    const scale = 1 + 0.25 * Math.log10(1 + pop / 500);
    const novelty = seen.has(e.type) ? 1 : 1.5;
    seen.add(e.type);
    let most = 0;
    for (const a of e.actors) if (a.ref.kind === 'figure') most = Math.max(most, deeds.get(a.ref.id) ?? 0);
    const fame = 1 + 0.1 * Math.min(3, Math.log2(1 + most / 3));
    // A disaster counts by how many towns it struck: a quake that rattled one village is a footnote.
    const severity = DISASTERS.has(e.type) ? Math.min(1.3, 0.2 + 0.12 * Number(e.facts.towns ?? 0)) : 1;
    base[e.id] = WEIGHT[e.type] * scale * fame * severity * novelty;
  }
  const total = new Float64Array(events.length);
  const consequences: number[][] = events.map(() => []);
  for (let i = events.length - 1; i >= 0; i--) {
    const top = consequences[i]!.sort((a, b) => b - a).slice(0, 3);
    total[i] = base[i]! + 0.3 * top.reduce((a, b) => a + b, 0);
    for (const c of events[i]!.causes) consequences[c]!.push(total[i]!);
  }
  const maxByCentury = new Map<number, number>();
  for (const e of events) {
    const c = Math.floor(e.year / 100);
    maxByCentury.set(c, Math.max(maxByCentury.get(c) ?? 0, total[e.id]!));
  }
  for (const e of events) {
    const max = maxByCentury.get(Math.floor(e.year / 100)) || 1;
    e.importance = Math.round((total[e.id]! / max) * 1000) / 1000;
  }
}
