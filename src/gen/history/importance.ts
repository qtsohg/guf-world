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
  'alliance.formed': 0.4,
  'alliance.ended': 0.3,
  'war.joined': 0.45,
  'capital.moved': 0.5,
};

/**
 * importance = type weight × scale × novelty + 0.3 × importance of what it caused,
 * then normalised per century so quiet centuries still have highlights
 * (DESIGN.md "What counts as a key event"). Only the three biggest
 * consequences count, so a drought that caused twenty small famines does not
 * outrank a war. Causes always point to earlier events, so one backward pass
 * is enough.
 */
export function computeImportance(events: HistEvent[]): void {
  const seen = new Set<EventType>();
  const base = new Float64Array(events.length);
  for (const e of events) {
    const pop = Number(e.facts.pop ?? 0);
    const scale = 1 + 0.25 * Math.log10(1 + pop / 500);
    const novelty = seen.has(e.type) ? 1 : 1.5;
    seen.add(e.type);
    base[e.id] = WEIGHT[e.type] * scale * novelty;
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
