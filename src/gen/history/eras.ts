import type { Era, HistEvent, History } from './types';

/**
 * Split history into ages where the world changed character (DESIGN.md
 * "What counts as a key event"): a great realm falls or splits, a long war
 * begins, a great disaster strikes, one realm swallows its neighbours. The
 * turning points are picked greedily by importance, kept a decent length
 * apart, and each age is named from the event that began it. One pass over
 * the events, then one over the chosen ages.
 */

type Mood = Era['mood'];

interface Turn {
  year: number;
  event: number;
  mood: Mood;
  score: number;
}

const short = (realm: string) => {
  const i = realm.indexOf(' of ');
  return i >= 0 ? realm.slice(i + 4) : realm;
};

const DISASTER_TYPES = new Set(['eruption', 'plague', 'tsunami', 'star.fell', 'earthquake', 'winter']);

export function computeEras(h: History): Era[] {
  const years = h.years;
  const events = h.events;
  const minLen = Math.max(20, Math.round(years / 10));
  const maxEras = Math.min(8, Math.max(2, Math.round(years / 55)));

  // How long each war lasted, from the peace that ended it.
  const warYears = new Map<number, number>();
  for (const e of events) if (e.type === 'peace' && e.causes.length) warYears.set(e.causes[0]!, Number(e.facts.years ?? 0));
  // How big each realm ever got, so the fall of a great realm counts for more than a small one.
  const peak = new Map<number, number>();
  for (const s of h.settlements) for (const o of s.owners) peak.set(o.realm, (peak.get(o.realm) ?? 0) + 1);

  // Wars declared up to each year, to spot a long quiet after a peace.
  const warsBy = new Int32Array(years + 1);
  for (const e of events) if (e.type === 'war.declared' && e.year < years) warsBy[e.year + 1]!++;
  for (let y = 1; y <= years; y++) warsBy[y] = warsBy[y]! + warsBy[y - 1]!;
  const warsIn = (a: number, b: number) => warsBy[Math.min(years, b)]! - warsBy[Math.max(0, a)]!;

  // How many times each beast raided, so a beast that terrorised the land can open an age.
  const raids = new Map<number, number>();
  for (const e of events) if (e.type === 'beast.raid') raids.set(e.actors[0]!.ref.id, (raids.get(e.actors[0]!.ref.id) ?? 0) + 1);

  const turns: Turn[] = [];
  for (const e of events) {
    if (e.year < minLen / 2 || e.year > years - minLen / 2) continue;
    let mood: Mood | null = null;
    let weight = 0;
    if (e.type === 'realm.fell') {
      const realm = e.actors[0]!.ref.id;
      const size = peak.get(realm) ?? 0;
      if (size >= 6) {
        mood = 'ruin';
        weight = 0.6 + Math.min(0.6, size / 40);
      }
    } else if (e.type === 'civil.war' || e.type === 'uprising') {
      mood = 'sundering';
      weight = 0.7 + Math.min(0.4, Number(e.facts.towns ?? 0) / 30);
    } else if (e.type === 'war.declared') {
      // A war with no peace ended when one side fell, or runs on to the end of history.
      const fell = e.actors
        .filter((a) => a.ref.kind === 'realm')
        .map((a) => h.realms[a.ref.id]!.fell)
        .filter((y): y is number => y !== null && y >= e.year);
      const len = warYears.get(e.id) ?? Math.min(years, ...fell) - e.year;
      if (len >= 10) {
        mood = 'war';
        weight = 0.4 + Math.min(0.6, len / 30);
      }
    } else if (e.type === 'beast.arrived' && (raids.get(e.actors[0]!.ref.id) ?? 0) >= 5) {
      mood = 'ruin';
      weight = 0.5 + Math.min(0.5, (raids.get(e.actors[0]!.ref.id) ?? 0) / 20);
    } else if (e.type === 'peace' && Number(e.facts.years ?? 0) >= 8 && warsIn(e.year + 1, e.year + minLen + 10) <= 1) {
      mood = 'peace';
      weight = 0.5 + Math.min(0.4, Number(e.facts.years) / 40);
    } else if (DISASTER_TYPES.has(e.type) && e.importance >= 0.35 && (Number(e.facts.towns ?? 0) >= 5 || Number(e.facts.deaths ?? 0) >= 1500)) {
      mood = 'ruin';
      weight = 0.5 + Math.min(0.6, Number(e.facts.deaths ?? 0) / 8000);
    }
    if (mood) turns.push({ year: e.year, event: e.id, mood, score: weight * (0.5 + e.importance) });
  }
  turns.sort((a, b) => b.score - a.score || a.year - b.year || a.event - b.event);

  const chosen: Turn[] = [];
  for (const t of turns) {
    if (chosen.length >= maxEras - 1) break;
    if (chosen.some((c) => Math.abs(c.year - t.year) < minLen)) continue;
    chosen.push(t);
  }
  chosen.sort((a, b) => a.year - b.year);

  const eras: Era[] = [];
  const used = new Map<string, number>();
  const bounds = [{ year: 0, event: -1, mood: 'founding' as Mood, score: 0 }, ...chosen];
  for (let i = 0; i < bounds.length; i++) {
    const t = bounds[i]!;
    const to = i + 1 < bounds.length ? bounds[i + 1]!.year - 1 : years - 1;
    const inside = events.filter((e) => e.year >= t.year && e.year <= to);
    const { mood, name } = nameEra(t, inside, events, to - t.year + 1, i === 0, eras[i - 1]?.name ?? '');
    const n = (used.get(name) ?? 0) + 1;
    used.set(name, n);
    eras.push({ id: i, name: n > 1 ? name.replace(/^the /, `the ${ordinal(n)} `) : name, from: t.year, to, event: t.event, mood });
  }
  return eras;
}

const ordinal = (n: number) => ['', '', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth'][n] ?? `${n}th`;

function nameEra(t: Turn, inside: HistEvent[], events: HistEvent[], length: number, first: boolean, previous: string): { mood: Mood; name: string } {
  const wars = inside.filter((e) => e.type === 'war.declared').length;
  const perCentury = (wars / Math.max(1, length)) * 100;
  // One realm taking town after town makes it that realm's age.
  const takers = new Map<string, number>();
  let taken = 0;
  for (const e of inside) {
    if (e.type !== 'settlement.conquered') continue;
    taken++;
    const a = String(e.facts.attacker);
    takers.set(a, (takers.get(a) ?? 0) + 1);
  }
  const [topTaker, topCount] = [...takers.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] ?? ['', 0];
  // The same realm still rising is not a new age of its rise.
  const rising = topCount >= 5 && topCount >= taken * 0.5 && !previous.endsWith(`Rise of ${short(topTaker)}`) && !previous.endsWith(`${short(topTaker)} Ascendancy`);

  if (first) {
    if (rising) return { mood: 'rise', name: `the Rise of ${short(topTaker)}` };
    return { mood: 'founding', name: 'the Age of Founding' };
  }
  const e = events[t.event]!;
  switch (e.type) {
    case 'civil.war':
      return { mood: 'sundering', name: `the Sundering of ${short(String(e.facts.realm))}` };
    case 'uprising':
      return { mood: 'sundering', name: `the Rising of ${String(e.facts.seat)}` };
    case 'realm.fell':
      if (rising) return { mood: 'rise', name: `the ${short(topTaker)} Ascendancy` };
      return { mood: 'ruin', name: `the Years after ${short(String(e.facts.realm))}` };
    case 'war.declared':
      if (rising) return { mood: 'rise', name: `the Rise of ${short(topTaker)}` };
      return { mood: 'war', name: `the ${short(String(e.facts.attacker))}–${short(String(e.facts.defender))} Wars` };
    case 'beast.arrived': {
      const name = String(e.facts.beast);
      const kind = String(e.facts.kind);
      return { mood: 'ruin', name: kind === 'dragon' ? `the Shadow of ${name}` : kind === 'lich' ? `the Long Night of ${name}` : `the Terror of ${name}` };
    }
    case 'peace':
      return { mood: 'peace', name: perCentury < 3 ? 'the Long Peace' : `the Peace of ${short(String(e.facts.defender))}` };
    case 'eruption':
      return { mood: 'ruin', name: 'the Ashen Years' };
    case 'plague':
      return { mood: 'ruin', name: `the Years of ${String(e.facts.name)}` };
    case 'tsunami':
      return { mood: 'ruin', name: 'the Drowned Years' };
    case 'star.fell':
      return { mood: 'ruin', name: 'the Age of the Falling Star' };
    case 'earthquake':
      return { mood: 'ruin', name: 'the Broken Years' };
    case 'winter':
      return { mood: 'ruin', name: `the Years after ${String(e.facts.name)}` };
  }
  if (perCentury < 2) return { mood: 'peace', name: 'the Long Peace' };
  return { mood: 'war', name: 'the Age of Iron Crowns' };
}
