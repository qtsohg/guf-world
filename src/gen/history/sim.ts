import { placeName } from '../lore/language';
import type { Peoples } from '../peoples/peoples';
import { RACES, raceAffinity, type RaceId, type SiteFactor } from '../peoples/races';
import type { Rng } from '../rng';
import { DEPOSIT_NAMES, type Deposit } from '../resources/resources';
import type { World } from '../world';
import { MinHeap } from '../util/heap';
import { computeImportance } from './importance';
import { RouteFinder } from './routes';
import { baseCapacity, buildSiteMap, scoreSite, type SiteMap } from './sites';
import { buildCostGraph, computeTerritory, type CostGraph } from './territory';
import {
  POP_STEP,
  TERRITORY_STEP,
  type Actor,
  type EventType,
  type HistEvent,
  type History,
  type Intervention,
  type PushFactor,
  type Realm,
  type Route,
  type Settlement,
} from './types';

type SimWorld = Pick<World, 'mesh' | 'elevation' | 'climate' | 'rivers' | 'biome' | 'resources'> & { peoples: Peoples };

/** Population thresholds of the size tiers: village, town, city. */
export const TIERS = [0, 1500, 6000] as const;
export const TIER_NAMES = ['village', 'town', 'city'] as const;
export const tierOf = (pop: number) => (pop >= TIERS[2] ? 2 : pop >= TIERS[1] ? 1 : 0);

/** How far a new settlement may be from its mother town, in travel-cost km. */
const EXPANSION_RANGE = 420;
/** Settlements keep at least this many cells between them. */
const SPACING_HOPS = 2;
/** Settlements this close (km) can trade over land or sea. */
const TRADE_RANGE_KM = 330;
/** Harbours can trade this far by ship. */
const SEA_TRADE_RANGE_KM = 700;
const MAX_TRADE_LINKS = 4;
/** Towns of two realms this close (km) rub against each other. */
const CONTACT_KM = 260;

interface War {
  attacker: number;
  defender: number;
  start: number;
  declared: number;
  exhaustion: [number, number];
  gains: number;
}

/**
 * Stage 9 for M1: the yearly history loop (DESIGN.md §4.9). Every system
 * draws from its own per-year random stream, so a change in one year only
 * ripples forward. Story edits arrive as `interventions`.
 */
export function runHistory(world: SimWorld, years: number, rng: Rng, interventions: Intervention[] = []): History {
  const { mesh } = world;
  const cultures = world.peoples.cultures;
  const sites: SiteMap = buildSiteMap(world);
  const graph: CostGraph = buildCostGraph(world);
  const finder = new RouteFinder(world, graph);
  const routes: Route[] = [];

  const events: HistEvent[] = [];
  const settlements: Settlement[] = [];
  const realms: Realm[] = [];
  const territoryYears: number[] = [];
  const territoryOwner: Int16Array[] = [];

  // Runtime state, parallel to `settlements` and `realms`.
  const pop: number[] = [];
  const cap: number[] = [];
  const alive: boolean[] = [];
  const maxTier: number[] = [];
  const links: number[][] = [];
  const lastFamine: { id: number; year: number }[] = [];
  const realmAlive: boolean[] = [];
  const near = new Uint8Array(mesh.count);
  const names = new Set<string>();
  let owner: Int16Array = new Int16Array(mesh.count).fill(-1);
  let border = new Map<string, number>();
  const relations = new Map<string, number>();
  const wars = new Map<string, War>();
  const truce = new Map<string, number>();
  const lastWar = new Map<string, number>();
  const warEnded = new Map<string, number>();

  const pairKey = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  const raceOfRealm = (r: number): RaceId => cultures[realms[r]!.culture]!.race;
  const realmOf = (s: number) => settlements[s]!.owners[settlements[s]!.owners.length - 1]!.realm;
  const aliveIn = (r: number) => settlements.filter((s) => alive[s.id] && realmOf(s.id) === r).map((s) => s.id);
  const dist = (a: number, b: number) => Math.hypot(mesh.x[a]! - mesh.x[b]!, mesh.y[a]! - mesh.y[b]!);

  function record(
    type: EventType,
    year: number,
    actors: Actor[],
    causes: number[],
    facts: Record<string, string | number>,
    place?: { cell: number; settlement?: number },
  ): number {
    const id = events.length;
    events.push({ id, year, type, actors, causes: causes.filter((c) => c >= 0), facts, importance: 0, ...(place ? { place } : {}) });
    return id;
  }

  function allowed(type: Intervention['eventType'], year: number, realmIds: number[]): boolean {
    return !interventions.some(
      (iv) =>
        iv.kind === 'forbid' &&
        iv.eventType === type &&
        year >= iv.from &&
        year <= iv.to &&
        (iv.realm === undefined || realmIds.includes(iv.realm)),
    );
  }

  function markNear(cell: number) {
    let frontier = [cell];
    near[cell] = 1;
    for (let hop = 0; hop < SPACING_HOPS; hop++) {
      const next: number[] = [];
      for (const c of frontier) {
        for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) {
          const nb = mesh.nbrIndex[k]!;
          if (!near[nb]) {
            near[nb] = 1;
            next.push(nb);
          }
        }
      }
      frontier = next;
    }
  }

  const SUFFIX: Record<RaceId, string[]> = {
    human: ['place'],
    dwarf: ['hold', 'deep', 'hall', 'stone'],
    elf: ['glade', 'star', 'song', 'leaf', 'moon'],
  };

  function nameFor(culture: number, reasons: SiteFactor[], r: Rng) {
    const lang = cultures[culture]!.language;
    const suffixes = SUFFIX[lang.race];
    for (let attempt = 0; attempt < 12; attempt++) {
      const first = attempt < 4 ? reasons[attempt % reasons.length]! : r.pick(['water', 'ford', 'farmland', 'timber', 'ore', 'defensible', 'homeland']);
      const nm = placeName(lang, first, r.pick(suffixes), attempt);
      if (!names.has(nm.name)) {
        names.add(nm.name);
        return nm;
      }
    }
    // Crowded naming space: "New", "Upper", "Little"... in front of a fresh compound, as real maps do.
    const prefixes = lang.race === 'human' ? ['New', 'Upper', 'Lower', 'Little', 'Great', 'Old', 'East', 'West', 'North', 'South'] : [];
    for (let attempt = 0; attempt < 40; attempt++) {
      const nm = placeName(lang, r.pick(['water', 'ford', 'farmland', 'timber', 'ore', 'defensible', 'homeland']), r.pick(suffixes), 20 + attempt);
      const name = prefixes.length && attempt % 2 === 1 ? `${r.pick(prefixes)} ${nm.name}` : nm.name;
      if (!names.has(name)) {
        names.add(name);
        return { name, meaning: nm.meaning };
      }
    }
    const fallback = placeName(lang, 'homeland', 'place', 999);
    const name = `${fallback.name} ${settlements.length}`;
    names.add(name);
    return { name, meaning: fallback.meaning };
  }

  /** Names the ore when it is one of the reasons for a site, so the text can say which. */
  function oreFact(cell: number, reasons: SiteFactor[]): { ore?: string } {
    const d = sites.ore[cell]! as Deposit;
    return reasons.slice(0, 2).includes('ore') && d ? { ore: DEPOSIT_NAMES[d] } : {};
  }

  function createSettlement(
    year: number,
    culture: number,
    realm: number,
    cell: number,
    people: number,
    reasons: SiteFactor[],
    push: PushFactor,
    r: Rng,
  ): Settlement {
    const id = settlements.length;
    const nm = nameFor(culture, reasons, r);
    const s: Settlement = {
      id,
      name: nm.name,
      meaning: nm.meaning,
      cell,
      culture,
      founded: year,
      foundingEvent: -1,
      reasons,
      push,
      owners: [{ year, realm }],
      ruined: null,
      population: [],
    };
    settlements.push(s);
    pop.push(people);
    cap.push(baseCapacity(world, sites, cultures[culture]!.race, cell));
    alive.push(true);
    maxTier.push(tierOf(people));
    links.push([]);
    lastFamine.push({ id: -1, year: -999 });
    markNear(cell);
    return s;
  }

  /** Found a daughter settlement from `from`. Returns its id, or -1 if no good site is in reach. */
  function trySettle(
    year: number,
    from: number,
    push: PushFactor,
    cause: number,
    people: number,
    r: Rng,
    extra: Record<string, string> = {},
  ): number {
    const origin = settlements[from]!;
    const realm = realmOf(from);
    const race = cultures[origin.culture]!.race;
    // Explore outward by travel cost (Dijkstra, bounded by the expansion range).
    const reached = new Map<number, number>([[origin.cell, 0]]);
    const heap = new MinHeap(256);
    heap.push(origin.cell, 0);
    let best = -1;
    let bestScore = 0.9;
    let bestReasons: SiteFactor[] = [];
    while (heap.size > 0) {
      const d = heap.peekKey();
      const c = heap.pop();
      if (d > (reached.get(c) ?? Infinity)) continue;
      if (!near[c] && (owner[c] === -1 || owner[c] === realm)) {
        const site = scoreSite(world, sites, race, c);
        const score = site.score * (1 - (0.35 * d) / EXPANSION_RANGE) + r.range(0, 0.25);
        if (score > bestScore) {
          bestScore = score;
          best = c;
          bestReasons = site.reasons;
        }
      }
      for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) {
        const nb = mesh.nbrIndex[k]!;
        const nd = d + graph.cost[k]!;
        if (nd <= EXPANSION_RANGE && nd < (reached.get(nb) ?? Infinity)) {
          reached.set(nb, nd);
          heap.push(nb, nd);
        }
      }
    }
    if (best < 0) return -1;
    const s = createSettlement(year, origin.culture, realm, best, people, bestReasons, push, r);
    s.foundingEvent = record(
      'settlement.founded',
      year,
      [
        { role: 'settlement', ref: { kind: 'settlement', id: s.id } },
        { role: 'founder', ref: { kind: 'realm', id: realm } },
        { role: 'origin', ref: { kind: 'settlement', id: from } },
      ],
      [cause],
      {
        name: s.name,
        origin: origin.name,
        realm: realms[realm]!.name,
        reason1: bestReasons[0] ?? '',
        reason2: bestReasons[1] ?? '',
        ...oreFact(best, bestReasons),
        push,
        race,
        pop: Math.round(people),
        ...extra,
      },
      { cell: best, settlement: s.id },
    );
    return s.id;
  }

  /** The path the trade takes: overland if there is a fair road, else by sea between two harbours. */
  function findRoute(a: number, b: number): { kind: Route['kind']; path: number[] } | null {
    const ca = settlements[a]!.cell;
    const cb = settlements[b]!.cell;
    const km = dist(ca, cb);
    let kind: Route['kind'] = 'land';
    let path = finder.land(ca, cb, 2.5 * km + 60, false);
    const landCost = path ? finder.lastCost : Infinity;
    if (sites.factors.harbour[ca]! > 0 && sites.factors.harbour[cb]! > 0) {
      // Two harbours ship by sea when sailing is much easier than the road.
      const sea = finder.sea(ca, cb, Math.min(3 * km + 60, 0.6 * landCost));
      if (sea) {
        kind = 'sea';
        path = sea;
      }
    }
    if (!path) return null;
    if (kind === 'land') finder.commit(path);
    return { kind, path };
  }

  function strength(r: number): number {
    const m = RACES[raceOfRealm(r)].temperament.martial;
    return aliveIn(r).reduce((sum, s) => sum + pop[s]!, 0) * 0.06 * m;
  }

  /** How far a settlement's influence reaches, in travel-cost km. */
  const reachOf = (s: number) => 220 + 110 * tierOf(pop[s]!);

  function updateTerritory() {
    const sources = settlements
      .filter((s) => alive[s.id])
      .map((s) => ({ cell: s.cell, realm: realmOf(s.id), reach: reachOf(s.id) }));
    owner = computeTerritory(world, graph, sources);
    border = new Map();
    for (let c = 0; c < mesh.count; c++) {
      const a = owner[c]!;
      if (a < 0) continue;
      for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) {
        const b = owner[mesh.nbrIndex[k]!]!;
        if (b > a) border.set(pairKey(a, b), (border.get(pairKey(a, b)) ?? 0) + 1);
      }
    }
    // Towns of different realms close to each other also count as contact, even across water.
    const living = settlements.filter((s) => alive[s.id]);
    for (let i = 0; i < living.length; i++) {
      for (let j = i + 1; j < living.length; j++) {
        const a = realmOf(living[i]!.id);
        const b = realmOf(living[j]!.id);
        if (a === b || dist(living[i]!.cell, living[j]!.cell) > CONTACT_KM) continue;
        border.set(pairKey(a, b), (border.get(pairKey(a, b)) ?? 0) + 2);
      }
    }
  }

  function endWar(key: string, war: War, year: number, causes: number[]) {
    wars.delete(key);
    truce.set(key, year + 15);
    warEnded.set(key, year);
    lastWar.set(key, war.declared);
    relations.set(key, Math.min(relations.get(key) ?? 0, -0.15));
    if (!realmAlive[war.attacker] || !realmAlive[war.defender]) return;
    const winner = war.gains > 0 ? war.attacker : war.exhaustion[0] > war.exhaustion[1] ? war.defender : -1;
    record(
      'peace',
      year,
      [
        { role: 'attacker', ref: { kind: 'realm', id: war.attacker } },
        { role: 'defender', ref: { kind: 'realm', id: war.defender } },
      ],
      [war.declared, ...causes],
      {
        attacker: realms[war.attacker]!.name,
        defender: realms[war.defender]!.name,
        years: year - war.start,
        gains: war.gains,
        winner: winner < 0 ? '' : realms[winner]!.name,
      },
    );
  }

  function realmFalls(r: number, year: number, cause: number) {
    realmAlive[r] = false;
    realms[r]!.fell = year;
    record('realm.fell', year, [{ role: 'realm', ref: { kind: 'realm', id: r } }], [cause], { realm: realms[r]!.name });
    for (const [key, war] of [...wars]) {
      if (war.attacker === r || war.defender === r) {
        wars.delete(key);
        lastWar.set(key, war.declared);
      }
    }
  }

  // ---- Year 0: the founding groups arrive. ----
  {
    const r0 = rng.fork('founding', 0);
    for (const group of world.peoples.founders) {
      const race = cultures[group.culture]!.race;
      const realmId = realms.length;
      const site = scoreSite(world, sites, race, group.cell);
      const realm: Realm = { id: realmId, name: '', culture: group.culture, capital: -1, founded: 0, fell: null, foundingEvent: -1 };
      realms.push(realm);
      realmAlive.push(true);
      const s = createSettlement(0, group.culture, realmId, group.cell, r0.int(900, 1500), site.reasons, 'arrival', r0);
      realm.name = RACES[race].realmName(s.name);
      realm.capital = s.id;
      s.foundingEvent = record(
        'settlement.founded',
        0,
        [
          { role: 'settlement', ref: { kind: 'settlement', id: s.id } },
          { role: 'founder', ref: { kind: 'realm', id: realmId } },
        ],
        [],
        { name: s.name, origin: '', realm: realm.name, reason1: site.reasons[0] ?? '', reason2: site.reasons[1] ?? '', ...oreFact(group.cell, site.reasons), push: 'arrival', race, pop: pop[s.id]! },
        { cell: s.cell, settlement: s.id },
      );
      realm.foundingEvent = record(
        'realm.founded',
        0,
        [
          { role: 'realm', ref: { kind: 'realm', id: realmId } },
          { role: 'capital', ref: { kind: 'settlement', id: s.id } },
        ],
        [s.foundingEvent],
        { realm: realm.name, capital: s.name, race },
        { cell: s.cell, settlement: s.id },
      );
    }
    for (let a = 0; a < realms.length; a++) {
      for (let b = a + 1; b < realms.length; b++) {
        relations.set(pairKey(a, b), raceAffinity(raceOfRealm(a), raceOfRealm(b)));
      }
    }
  }

  // ---- The yearly loop. ----
  for (let year = 0; year < years; year++) {
    // Disasters and harvest: droughts are regional, so neighbours starve together.
    const luck = settlements.map(() => 1);
    {
      const r = rng.fork('climate', year);
      for (let s = 0; s < settlements.length; s++) luck[s] = r.range(0.92, 1.08);
      if (year > 0 && r.chance(0.07)) {
        const living = settlements.filter((s) => alive[s.id]);
        if (living.length) {
          const centre = r.pick(living).cell;
          const radius = r.range(220, 520);
          const hit = living.filter((s) => dist(s.cell, centre) <= radius);
          const drought = record('drought', year, [], [], { radiusKm: Math.round(radius), settlements: hit.length }, { cell: centre });
          for (const s of hit) {
            luck[s.id] = 0.55;
            if (pop[s.id]! > 0.6 * cap[s.id]!) {
              const deaths = Math.round(pop[s.id]! * r.range(0.1, 0.28));
              pop[s.id]! -= deaths;
              const famine = record(
                'famine',
                year,
                [{ role: 'victim', ref: { kind: 'settlement', id: s.id } }],
                [drought],
                { name: s.name, deaths, pop: Math.round(pop[s.id]!) },
                { cell: s.cell, settlement: s.id },
              );
              lastFamine[s.id] = { id: famine, year };
            }
          }
        }
      }
    }

    // People: logistic growth toward what the land and trade can feed.
    for (const s of settlements) {
      if (!alive[s.id]) continue;
      const race = cultures[s.culture]!.race;
      const capacity = cap[s.id]! * (1 + 0.12 * Math.min(MAX_TRADE_LINKS, links[s.id]!.length)) * luck[s.id]!;
      const p = pop[s.id]!;
      pop[s.id] = Math.max(30, p + 0.05 * RACES[race].growth * p * (1 - p / capacity));
      const t = tierOf(pop[s.id]!);
      if (t > maxTier[s.id]!) {
        maxTier[s.id] = t;
        record(
          'settlement.grew',
          year,
          [{ role: 'settlement', ref: { kind: 'settlement', id: s.id } }],
          [],
          { name: s.name, tier: TIER_NAMES[t], pop: Math.round(pop[s.id]!) },
          { cell: s.cell, settlement: s.id },
        );
      }
    }

    // Expansion: crowded or hungry towns send out settlers.
    {
      const r = rng.fork('expansion', year);
      const count = settlements.length;
      for (let s = 0; s < count; s++) {
        if (!alive[s]) continue;
        const race = cultures[settlements[s]!.culture]!.race;
        const expansion = RACES[race].temperament.expansion;
        const hungry = year - lastFamine[s]!.year <= 3;
        const crowded = pop[s]! > 0.5 * cap[s]! && pop[s]! > 350;
        const p = hungry ? 0.15 * expansion : crowded ? 0.1 * expansion : 0;
        if (p > 0 && r.chance(p)) {
          const people = Math.min(pop[s]! * 0.25, 450);
          const id = trySettle(year, s, hungry ? 'famine' : 'overcrowding', hungry ? lastFamine[s]!.id : -1, people, r);
          if (id >= 0) pop[s]! -= people;
        }
      }
    }

    // Territory follows terrain; recomputed every few years.
    if (year % TERRITORY_STEP === 0 || year === years - 1) updateTerritory();

    // Trade: nearby towns link up; links raise prosperity and goodwill.
    if (year % TERRITORY_STEP === 0 && year > 0) {
      const r = rng.fork('trade', year);
      for (let a = 0; a < settlements.length; a++) {
        if (!alive[a] || links[a]!.length >= MAX_TRADE_LINKS) continue;
        for (let b = a + 1; b < settlements.length; b++) {
          if (!alive[b] || links[b]!.length >= MAX_TRADE_LINKS || links[a]!.includes(b)) continue;
          const km = dist(settlements[a]!.cell, settlements[b]!.cell);
          const harbours = sites.factors.harbour[settlements[a]!.cell]! > 0 && sites.factors.harbour[settlements[b]!.cell]! > 0;
          if (km > (harbours ? SEA_TRADE_RANGE_KM : TRADE_RANGE_KM)) continue;
          const ra = realmOf(a);
          const rb = realmOf(b);
          if (ra !== rb && wars.has(pairKey(ra, rb))) continue;
          const t = (RACES[cultures[settlements[a]!.culture]!.race].temperament.trade + RACES[cultures[settlements[b]!.culture]!.race].temperament.trade) / 2;
          if (!r.chance(0.3 * t)) continue;
          const route = findRoute(a, b);
          // Far-off harbours only trade if a ship can get there.
          if (km > TRADE_RANGE_KM && route?.kind !== 'sea') continue;
          links[a]!.push(b);
          links[b]!.push(a);
          if (ra !== rb) relations.set(pairKey(ra, rb), Math.min(1, (relations.get(pairKey(ra, rb)) ?? 0) + 0.06));
          const ev = record(
            'trade.established',
            year,
            [
              { role: 'partner', ref: { kind: 'settlement', id: a } },
              { role: 'partner', ref: { kind: 'settlement', id: b } },
            ],
            [],
            { a: settlements[a]!.name, b: settlements[b]!.name, pop: Math.round(pop[a]! + pop[b]!) },
            { cell: settlements[a]!.cell, settlement: a },
          );
          if (route) routes.push({ id: routes.length, a, b, year, kind: route.kind, cells: Int32Array.from(route.path), event: ev });
        }
      }
    }

    // Diplomacy: shared borders sour relations, trade sweetens them.
    {
      const r = rng.fork('diplomacy', year);
      for (let a = 0; a < realms.length; a++) {
        if (!realmAlive[a]) continue;
        for (let b = a + 1; b < realms.length; b++) {
          if (!realmAlive[b]) continue;
          const key = pairKey(a, b);
          let rel = relations.get(key) ?? 0;
          const base = raceAffinity(raceOfRealm(a), raceOfRealm(b));
          rel += 0.02 * (base - rel);
          const contact = border.get(key) ?? 0;
          if (contact > 0) rel -= 0.035 * Math.min(1, contact / 6) * (raceOfRealm(a) === raceOfRealm(b) ? 1 : 1.4);
          rel += r.range(-0.03, 0.03);
          relations.set(key, Math.max(-1, Math.min(1, rel)));
        }
      }
    }

    // War: declarations between neighbours who dislike each other.
    {
      const r = rng.fork('war', year);
      for (let a = 0; a < realms.length; a++) {
        for (let b = a + 1; b < realms.length; b++) {
          if (!realmAlive[a] || !realmAlive[b]) continue;
          const key = pairKey(a, b);
          if (wars.has(key) || (truce.get(key) ?? -1) > year || !(border.get(key) ?? 0)) continue;
          const rel = relations.get(key) ?? 0;
          if (rel > -0.25) continue;
          const sa = strength(a);
          const sb = strength(b);
          const ta = RACES[raceOfRealm(a)].temperament.aggression;
          const tb = RACES[raceOfRealm(b)].temperament.aggression;
          const [att, def, sAtt, sDef, aggr] = ta * sa * r.range(0.7, 1.3) >= tb * sb * r.range(0.7, 1.3) ? [a, b, sa, sb, ta] : [b, a, sb, sa, tb];
          const odds = Math.min(2, Math.max(0.3, sAtt / Math.max(1, sDef)));
          // War-weariness: a pair that fought recently is slow to fight again.
          const weary = Math.min(1, (year - (warEnded.get(key) ?? -100)) / 40);
          if (!r.chance(0.15 * aggr * odds * (-rel) * weary)) continue;
          if (!allowed('war.declared', year, [att, def])) continue;

          // Why: an old grudge, a disputed border town, or hunger after a famine.
          const causes: number[] = [];
          let reason = 'ambition';
          let about = '';
          const grudge = lastWar.get(key);
          const recentFamine = aliveIn(att).map((s) => lastFamine[s]!).find((f) => year - f.year <= 6 && f.id >= 0);
          const frontier = [...aliveIn(att), ...aliveIn(def)]
            .filter((s) => year - settlements[s]!.founded <= 60 && settlements[s]!.founded > 0)
            .map((s) => {
              const other = realmOf(s) === att ? aliveIn(def) : aliveIn(att);
              const d = Math.min(...other.map((o) => dist(settlements[s]!.cell, settlements[o]!.cell)));
              return { s, d };
            })
            .filter((x) => x.d < 300)
            .sort((x, y) => x.d - y.d || x.s - y.s)[0];
          if (grudge !== undefined) {
            causes.push(grudge);
            reason = 'grudge';
          }
          if (frontier) {
            causes.push(settlements[frontier.s]!.foundingEvent);
            if (reason === 'ambition') {
              reason = 'border';
              about = settlements[frontier.s]!.name;
            }
          }
          if (recentFamine) {
            causes.push(recentFamine.id);
            if (reason === 'ambition') reason = 'famine';
          }
          const declared = record(
            'war.declared',
            year,
            [
              { role: 'attacker', ref: { kind: 'realm', id: att } },
              { role: 'defender', ref: { kind: 'realm', id: def } },
            ],
            causes,
            { attacker: realms[att]!.name, defender: realms[def]!.name, reason, about, pop: Math.round(sAtt + sDef) * 10 },
          );
          wars.set(key, { attacker: att, defender: def, start: year, declared, exhaustion: [0, 0], gains: 0 });
        }
      }
    }

    // Battles, sieges, conquest and razing.
    {
      const r = rng.fork('battle', year);
      for (const [key, war] of [...wars]) {
        if (war.start === year || !wars.has(key)) continue;
        if (!r.chance(0.6)) continue;
        // Usually the attacker presses; sometimes the defender strikes back.
        const flip = r.chance(0.25);
        const att = flip ? war.defender : war.attacker;
        const def = flip ? war.attacker : war.defender;
        const mine = aliveIn(att);
        const theirs = aliveIn(def);
        if (!mine.length || !theirs.length) continue;
        let target = theirs[0]!;
        let from = mine[0]!;
        let bestD = Infinity;
        for (const t of theirs) {
          for (const m of mine) {
            const d = dist(settlements[t]!.cell, settlements[m]!.cell);
            if (d < bestD) {
              bestD = d;
              target = t;
              from = m;
            }
          }
        }
        const T = settlements[target]!;
        const exA = war.exhaustion[flip ? 1 : 0];
        const raceA = raceOfRealm(att);
        const raceD = raceOfRealm(def);
        const army = strength(att) * (1 - 0.6 * exA) * r.range(0.6, 1.4);
        const walls = 1 + 0.6 * sites.factors.defensible[T.cell]! + 0.2 * tierOf(pop[target]!);
        const garrison = (pop[target]! * 0.15 * RACES[raceD].temperament.martial + 0.25 * strength(def)) * walls * r.range(0.6, 1.4);
        const won = army > garrison;
        // The loser bleeds more; losses scale with the smaller force that actually met.
        const met = Math.min(army, garrison);
        const attLoss = Math.round(met * (won ? r.range(0.15, 0.35) : r.range(0.4, 0.7)));
        const defLoss = Math.round(met * (won ? r.range(0.4, 0.8) : r.range(0.15, 0.3)));
        // Losses come out of the towns that fought.
        pop[from] = Math.max(30, pop[from]! - attLoss * 0.6);
        pop[target] = Math.max(30, pop[target]! - defLoss * 0.6);
        const i = flip ? 1 : 0;
        war.exhaustion[i] = war.exhaustion[i]! + 0.06 + (won ? 0 : 0.1);
        war.exhaustion[1 - i] = war.exhaustion[1 - i]! + 0.06 + (won ? 0.12 : 0.03);

        const battle = record(
          'battle',
          year,
          [
            { role: 'attacker', ref: { kind: 'realm', id: att } },
            { role: 'defender', ref: { kind: 'realm', id: def } },
            { role: 'place', ref: { kind: 'settlement', id: target } },
          ],
          [war.declared],
          {
            name: `Battle of ${T.name}`,
            attacker: realms[att]!.name,
            defender: realms[def]!.name,
            victor: won ? 'attacker' : 'defender',
            attackerLosses: attLoss,
            defenderLosses: defLoss,
            pop: Math.round(army + garrison) * 10,
          },
          { cell: T.cell, settlement: target },
        );

        if (won) {
          const hatred = raceA !== raceD ? 0.15 : 0;
          const small = tierOf(pop[target]!) === 0 ? 0.15 : 0;
          const raze = r.chance(0.3 * RACES[raceA].temperament.aggression + hatred + small) && allowed('settlement.razed', year, [att, def]);
          let last = battle;
          if (raze) {
            const before = Math.round(pop[target]!);
            alive[target] = false;
            T.ruined = year;
            pop[target] = 0;
            last = record(
              'settlement.razed',
              year,
              [
                { role: 'settlement', ref: { kind: 'settlement', id: target } },
                { role: 'attacker', ref: { kind: 'realm', id: att } },
                { role: 'defender', ref: { kind: 'realm', id: def } },
              ],
              [battle],
              { name: T.name, attacker: realms[att]!.name, defender: realms[def]!.name, pop: before },
              { cell: T.cell, settlement: target },
            );
            // Survivors flee to found a new home in their own lands.
            const home = aliveIn(def);
            if (home.length && r.chance(0.7)) {
              const nearest = home.reduce((p, q) => (dist(settlements[q]!.cell, T.cell) < dist(settlements[p]!.cell, T.cell) ? q : p));
              trySettle(year, nearest, 'refugees', last, Math.max(60, before * 0.25), r, { fled: T.name });
            }
            war.gains++;
          } else if (allowed('settlement.conquered', year, [att, def])) {
            T.owners.push({ year, realm: att });
            last = record(
              'settlement.conquered',
              year,
              [
                { role: 'settlement', ref: { kind: 'settlement', id: target } },
                { role: 'attacker', ref: { kind: 'realm', id: att } },
                { role: 'defender', ref: { kind: 'realm', id: def } },
              ],
              [battle],
              { name: T.name, attacker: realms[att]!.name, defender: realms[def]!.name, pop: Math.round(pop[target]!) },
              { cell: T.cell, settlement: target },
            );
            if (realms[def]!.capital === target) war.exhaustion[1 - i] = war.exhaustion[1 - i]! + 0.3;
            war.gains++;
          }
          if (!aliveIn(def).length) {
            realmFalls(def, year, last);
            continue;
          }
        }
        if (war.exhaustion[0] > 0.9 || war.exhaustion[1] > 0.9 || year - war.start > 20) endWar(key, war, year, [battle]);
      }
    }

    // Map snapshot after the year's conquests and razings, so the map agrees with the year's events.
    // The sim itself keeps using the territory it computed before the battles.
    if (year % TERRITORY_STEP === 0 || year === years - 1) {
      territoryYears.push(year);
      territoryOwner.push(
        computeTerritory(
          world,
          graph,
          settlements
            .filter((s) => alive[s.id])
            .map((s) => ({ cell: s.cell, realm: realmOf(s.id), reach: reachOf(s.id) })),
        ),
      );
    }

    // Census for the timeline and town pages.
    if (year % POP_STEP === 0) {
      for (const s of settlements) if (s.founded <= year) s.population.push(alive[s.id] ? Math.round(pop[s.id]!) : 0);
    }
  }

  computeImportance(events);
  return {
    years,
    events,
    settlements,
    realms,
    territory: { years: territoryYears, owner: territoryOwner },
    routes,
    interventions,
  };
}
