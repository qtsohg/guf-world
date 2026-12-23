import { placeName } from '../lore/language';
import { habitat, type Peoples } from '../peoples/peoples';
import { RACES, raceAffinity, speaksEnglish, type RaceId, type SiteFactor } from '../peoples/races';
import type { Rng } from '../rng';
import { DEPOSIT_NAMES, type Deposit } from '../resources/resources';
import type { World } from '../world';
import { MinHeap } from '../util/heap';
import { hereditary, makeFigure, pickGovernment, title } from './figures';
import { DISASTER_RATE, FREQUENCY, buildHazards, disasterName, type DisasterFrequency, type DisasterKind, type Hazards } from './disasters';
import { computeEras } from './eras';
import { ARTIFACT_KINDS, BEASTS, artifactName, beastHabitats, beastName, makeFaith, schismName } from './legends';
import { computeImportance } from './importance';
import { RouteFinder } from './routes';
import { SMALLEST, TIER_NAMES, Tier, countryside, realmSizes, tierOf } from './sizes';
import { baseCapacity, buildSiteMap, scoreSite, type SiteMap } from './sites';
import { buildCostGraph, computeTerritory, type CostGraph } from './territory';
import {
  POP_STEP,
  TERRITORY_STEP,
  type Actor,
  type Artifact,
  type Beast,
  type BeastKind,
  type Faith,
  type EventType,
  type Figure,
  type HistEvent,
  type History,
  type Intervention,
  type PushFactor,
  type Realm,
  type Route,
  type Scar,
  type Settlement,
} from './types';

type SimWorld = Pick<World, 'mesh' | 'elevation' | 'climate' | 'rivers' | 'biome' | 'resources' | 'tectonics'> & { peoples: Peoples };

/** How far a new settlement may be from its mother town, in travel-cost km. */
const EXPANSION_RANGE = 420;
/** Settlements keep at least this far apart, km, however fine the map's cells are. */
const SPACING_KM = 58;
/** Settlements this close (km) can trade over land or sea. */
const TRADE_RANGE_KM = 330;
/** Harbours can trade this far by ship. */
const SEA_TRADE_RANGE_KM = 700;
const MAX_TRADE_LINKS = 4;
/** Towns of two realms this close (km) rub against each other. */
const CONTACT_KM = 260;
/** How far colonists will sail to empty land, km. */
const COLONY_RANGE_KM = 900;
/** A civil war needs a rival seat at least this far (km) from the capital. */
const REBEL_SEAT_KM = 220;
/** Kin this close (km) to where a rising starts join it. */
const UPRISING_KM = 500;
/** A town just taken is too cowed to rise for this many years. */
const COWED_YEARS = 12;
/** A people that has won its freedom fights harder for it, for this many years. */
const FERVOUR_YEARS = 25;
/** What a realm is called when its seat rules again. */
const REBORN = ['Restored', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth'];

/** A wrong one realm did another, remembered and slowly forgiven. */
interface Grudge {
  /** The realm that holds it, and the realm it is against. */
  holder: number;
  against: number;
  event: number;
  weight: number;
  /** The town it was about. */
  about: string;
}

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
/** How big realms get before they break (DESIGN.md §4.8 Balance). */
export type Empires = 'rival' | 'rise-fall' | 'conquest';

/**
 * What holds an empire back. `reachKm`: how far from home a town's soldiers
 * still count in full strength's 1/e. `unrest`: how readily conquered peoples
 * rise against their rulers.
 */
const EMPIRES: Record<Empires, { reachKm: number; unrest: number }> = {
  rival: { reachKm: 230, unrest: 0.25 },
  'rise-fall': { reachKm: 500, unrest: 0.08 },
  conquest: { reachKm: Infinity, unrest: 0 },
};

/** The balance of a world: how big empires get, and how strong each people is in war (1 = as they are). */
export interface Balance {
  empires: Empires;
  might: Partial<Record<RaceId, number>>;
}

/** The elder races, who dwindle in a world set to fade. */
const ELDER = new Set<RaceId>(['elf', 'dwarf', 'gnome']);

export function runHistory(
  world: SimWorld,
  years: number,
  rng: Rng,
  interventions: Intervention[] = [],
  frequency: DisasterFrequency = 'normal',
  fading = false,
  balance: Balance = { empires: 'rise-fall', might: {} },
): History {
  const { reachKm, unrest } = EMPIRES[balance.empires];
  const mightOf = (race: RaceId) => balance.might[race] ?? 1;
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
  /**
   * People the district can muster, in the sim's own measure: this is what
   * grows with the land and what fights. The settlement itself holds
   * `townsfolk` people, and the country round it `countryside(folk, cap)`.
   */
  const folk: number[] = [];
  const townsfolk: number[] = [];
  /** A settlement's own luck in drawing people, fixed for its life. */
  const luckOf: number[] = [];
  const cap: number[] = [];
  const alive: boolean[] = [];
  const maxTier: number[] = [];
  const links: number[][] = [];
  const lastFamine: { id: number; year: number }[] = [];
  const realmAlive: boolean[] = [];
  const figures: Figure[] = [];
  /** Current ruler (a figure id) per realm. */
  const ruler: number[] = [];
  /** The realm's most recent victorious commander. */
  const generalOf: number[] = [];
  const grudges: Grudge[] = [];
  /** Alliances by pair, with the event that made them. */
  const alliances = new Map<string, number>();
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
  const capitalOf = (r: number) => realms[r]!.capitals[realms[r]!.capitals.length - 1]!.settlement;
  const rulerName = (f: number) => {
    const fig = figures[f]!;
    return `${title(realms[fig.realm]!.government, fig.sex)} ${fig.name}${fig.epithet ? ' ' + fig.epithet : ''}`;
  };
  const hasTrait = (r: number, t: Figure['traits'][number]) => ruler[r] !== undefined && ruler[r]! >= 0 && figures[ruler[r]!]!.traits.includes(t);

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
    near[cell] = 1;
    const seen = new Set([cell]);
    const queue = [cell];
    for (let q = 0; q < queue.length; q++) {
      const c = queue[q]!;
      for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) {
        const nb = mesh.nbrIndex[k]!;
        if (seen.has(nb) || dist(nb, cell) > SPACING_KM) continue;
        seen.add(nb);
        near[nb] = 1;
        queue.push(nb);
      }
    }
  }

  function nameFor(culture: number, reasons: SiteFactor[], r: Rng) {
    const lang = cultures[culture]!.language;
    const suffixes = RACES[lang.race].suffixes;
    for (let attempt = 0; attempt < 12; attempt++) {
      const first = attempt < 4 ? reasons[attempt % reasons.length]! : r.pick(['water', 'ford', 'farmland', 'timber', 'ore', 'defensible', 'homeland']);
      const nm = placeName(lang, first, r.pick(suffixes), attempt);
      if (!names.has(nm.name)) {
        names.add(nm.name);
        return nm;
      }
    }
    // Crowded naming space: "New", "Upper", "Little"... in front of a fresh compound, as real maps do.
    const prefixes = speaksEnglish(lang.race) ? ['New', 'Upper', 'Lower', 'Little', 'Great', 'Old', 'East', 'West', 'North', 'South'] : [];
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
      owners: [{ year, realm, event: -1 }],
      ruined: null,
      population: [],
      countryside: [],
      temple: [],
    };
    settlements.push(s);
    folk.push(people);
    townsfolk.push(people);
    luckOf.push(rng.fork('size', id).range(0.8, 1.2));
    cap.push(baseCapacity(world, sites, cultures[culture]!.race, cell));
    alive.push(true);
    maxTier.push(Math.max(Tier.Village, tierOf(people)));
    links.push([]);
    lastFamine.push({ id: -1, year: -999 });
    markNear(cell);
    return s;
  }

  /** Found a daughter settlement from `from`. Returns its id, or -1 if no good site is in reach. */
  // Scratch space for the searches for new sites, which run many times a year:
  // travel cost per cell (valid when stamped with the current search), and each
  // people's score for a cell, which never changes.
  const reachCost = new Float64Array(mesh.count);
  const reachStamp = new Uint32Array(mesh.count);
  const triedStamp = new Uint32Array(mesh.count);
  const siteHeap = new MinHeap(1024);
  let search = 0;
  const costTo = (c: number) => (reachStamp[c] === search ? reachCost[c]! : Infinity);
  const reach = (c: number, cost: number) => {
    reachStamp[c] = search;
    reachCost[c] = cost;
    siteHeap.push(c, cost);
  };
  const siteScores = new Map<RaceId, Float64Array>();
  const scoresFor = (race: RaceId) => {
    let list = siteScores.get(race);
    if (!list) siteScores.set(race, (list = new Float64Array(mesh.count).fill(NaN)));
    return (c: number) => (Number.isNaN(list[c]!) ? (list[c] = scoreSite(world, sites, race, c).score) : list[c]!);
  };
  /** Length of each edge in km, same layout as mesh.nbrIndex. */
  const edgeKm = new Float64Array(mesh.nbrIndex.length);
  for (let c = 0; c < mesh.count; c++) for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) edgeKm[k] = dist(c, mesh.nbrIndex[k]!);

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
    search++;
    const heap = siteHeap;
    heap.clear();
    reach(origin.cell, 0);
    const scoreOf = scoresFor(race);
    let best = -1;
    let bestScore = 0.9;
    while (heap.size > 0) {
      const d = heap.peekKey();
      const c = heap.pop();
      if (d > costTo(c)) continue;
      if (!near[c] && (owner[c] === -1 || owner[c] === realm)) {
        const score = scoreOf(c) * (1 - (0.35 * d) / EXPANSION_RANGE) + r.range(0, 0.25);
        if (score > bestScore) {
          bestScore = score;
          best = c;
        }
      }
      for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) {
        const nb = mesh.nbrIndex[k]!;
        const nd = d + graph.cost[k]!;
        if (nd <= EXPANSION_RANGE && nd < costTo(nb)) reach(nb, nd);
      }
    }
    if (best < 0) return -1;
    const bestReasons = scoreSite(world, sites, race, best).reasons;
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
    const m = RACES[raceOfRealm(r)].temperament.martial * mightOf(raceOfRealm(r));
    return aliveIn(r).reduce((sum, s) => sum + folk[s]!, 0) * 0.06 * m;
  }

  /** The soldiers a realm can bring to a place: far-off towns send few, so a great empire is no stronger at its edge than its near towns. */
  function levy(r: number, cell: number): number {
    const m = RACES[raceOfRealm(r)].temperament.martial * mightOf(raceOfRealm(r));
    return aliveIn(r).reduce((sum, s) => sum + folk[s]! * Math.exp(-dist(settlements[s]!.cell, cell) / reachKm), 0) * 0.06 * m;
  }

  /** How strong a district is, 0 to 2: for its walls, its reach, and whether it can be wiped out. */
  const strong = (s: number) => (folk[s]! >= 6000 ? 2 : folk[s]! >= 1500 ? 1 : 0);

  /** People of a settlement and the country round it. */
  const everyone = (s: number) => townsfolk[s]! + countryside(folk[s]!, cap[s]!);

  /** Takes this many of a district's folk away, the settlement's own people in the same measure. */
  function lose(s: number, n: number): void {
    const before = folk[s]!;
    folk[s] = Math.max(30, before - n);
    townsfolk[s] = Math.max(SMALLEST, townsfolk[s]! * Math.min(1, folk[s]! / before));
  }

  /** The size each settlement is heading for, by its place in its realm. */
  const heading: number[] = [];
  function rankSizes() {
    const byRealm = new Map<number, number[]>();
    for (const s of settlements) {
      if (!alive[s.id]) continue;
      const r = realmOf(s.id);
      if (!byRealm.has(r)) byRealm.set(r, []);
      byRealm.get(r)!.push(s.id);
    }
    for (const [r, list] of byRealm) {
      // Good land, trade, a harbour and above all the court draw people in.
      const draw = (s: number) =>
        folk[s]! * luckOf[s]! * (1 + 0.25 * Math.min(MAX_TRADE_LINKS, links[s]!.length)) * (sites.factors.harbour[settlements[s]!.cell]! > 0 ? 1.2 : 1) * (capitalOf(r) === s ? 2 : 1);
      const order = list.map((s) => ({ s, draw: draw(s) })).sort((a, b) => b.draw - a.draw || a.s - b.s);
      const sizes = realmSizes(order.length, list.reduce((sum, s) => sum + countryside(folk[s]!, cap[s]!), 0));
      order.forEach((x, i) => (heading[x.s] = sizes[i]!));
    }
  }

  /** How far a settlement's influence reaches, in travel-cost km. */
  const reachOf = (s: number) => 220 + 110 * strong(s);

  function updateTerritory() {
    const sources = settlements
      .filter((s) => alive[s.id])
      .map((s) => ({ cell: s.cell, realm: realmOf(s.id), reach: reachOf(s.id) }));
    owner = computeTerritory(world, graph, sources);
    // Counted by number first: building a text key for every edge is slow on big maps.
    const shared = new Map<number, number>();
    const count = (a: number, b: number, n: number) => {
      const key = a < b ? a * 65536 + b : b * 65536 + a;
      shared.set(key, (shared.get(key) ?? 0) + n);
    };
    for (let c = 0; c < mesh.count; c++) {
      const a = owner[c]!;
      if (a < 0) continue;
      for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) {
        const b = owner[mesh.nbrIndex[k]!]!;
        if (b > a) count(a, b, 1);
      }
    }
    // Towns of different realms close to each other also count as contact, even across water.
    for (let i = 0; i < sources.length; i++) {
      const { cell: ci, realm: a } = sources[i]!;
      for (let j = i + 1; j < sources.length; j++) {
        const { cell: cj, realm: b } = sources[j]!;
        if (a === b || Math.abs(mesh.x[ci]! - mesh.x[cj]!) > CONTACT_KM || dist(ci, cj) > CONTACT_KM) continue;
        count(a, b, 2);
      }
    }
    border = new Map([...shared].map(([key, n]) => [pairKey(Math.floor(key / 65536), key % 65536), n]));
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
    const fell = record('realm.fell', year, [{ role: 'realm', ref: { kind: 'realm', id: r } }], [cause], { realm: realms[r]!.name });
    const f = figures[ruler[r]!];
    if (f && f.died === null) {
      f.died = year;
      f.deathCause = 'deposed';
    }
    // Treasures still in its hands lie in the ruins of its seat.
    seatFalls(r, capitalOf(r), year, fell, -1);
    for (const [key] of [...alliances]) {
      const [a, b] = key.split(',').map(Number);
      if (a === r || b === r) alliances.delete(key);
    }
    for (const [key, war] of [...wars]) {
      if (war.attacker === r || war.defender === r) {
        wars.delete(key);
        lastWar.set(key, war.declared);
      }
    }
  }


  // ---- Rulers and succession (DESIGN.md §4.9 Politics). ----

  /** Makes a new adult figure for a realm: the founder, an heir, an elected ruler, a claimant. */
  function newFigure(realm: number, role: Figure['role'], year: number, parent: number, r: Rng, young = false): Figure {
    const culture = realms[realm]!.culture;
    const race = cultures[culture]!.race;
    const adult = RACES[race].adult;
    let age = young ? r.int(Math.round(adult * 0.3), adult - 1) : adult + r.int(0, Math.round(adult * 0.8));
    // A child is born after the parent came of age.
    if (parent >= 0) age = Math.min(age, year - (figures[parent]!.born + adult));
    const f = makeFigure(
      figures.length,
      { race, lang: cultures[culture]!.language, culture, realm, role, born: year - age, parent, event: -1 },
      r,
    );
    // An heir must outlive the day they inherit.
    f.fated = Math.max(f.fated, year + 2);
    figures.push(f);
    return f;
  }

  function crown(realm: number, f: Figure, year: number, how: string, causes: number[]): number {
    const ev = record(
      'ruler.crowned',
      year,
      [
        { role: 'ruler', ref: { kind: 'figure', id: f.id } },
        { role: 'realm', ref: { kind: 'realm', id: realm } },
      ],
      causes,
      {
        ruler: rulerName(f.id),
        realm: realms[realm]!.name,
        how,
        age: year - f.born,
        predecessor: ruler[realm] !== undefined && ruler[realm]! >= 0 ? rulerName(ruler[realm]!) : '',
        traits: f.traits.join(','),
      },
      { cell: settlements[capitalOf(realm)]!.cell, settlement: capitalOf(realm) },
    );
    if (f.event < 0) f.event = ev;
    f.role = 'ruler';
    ruler[realm] = f.id;
    realms[realm]!.rulers.push({ figure: f.id, from: year, event: ev });
    return ev;
  }

  /** The ruler dies; the crown passes by the realm's law, and a disputed succession can split it. */
  function rulerDies(realm: number, year: number, cause: Figure['deathCause'], causes: number[], r: Rng) {
    const f = figures[ruler[realm]!]!;
    if (f.died !== null) return;
    f.died = year;
    f.deathCause = cause;
    const death = record(
      'ruler.died',
      year,
      [
        { role: 'ruler', ref: { kind: 'figure', id: f.id } },
        { role: 'realm', ref: { kind: 'realm', id: realm } },
      ],
      causes,
      { ruler: rulerName(f.id), realm: realms[realm]!.name, cause, age: year - f.born, reigned: year - realms[realm]!.rulers[realms[realm]!.rulers.length - 1]!.from },
      { cell: settlements[capitalOf(realm)]!.cell, settlement: capitalOf(realm) },
    );
    succeed(realm, year, death, r);
  }

  function succeed(realm: number, year: number, death: number, r: Rng) {
    const gov = realms[realm]!.government;
    const old = ruler[realm]!;
    const towns = aliveIn(realm);
    const atWar = [...wars.values()].some((w) => w.attacker === realm || w.defender === realm);
    let heir: Figure;
    let how: string;
    let dispute: number;
    if (hereditary(gov)) {
      // The old ruler's child if they were old enough to have one, else the nearest kin.
      const adult = RACES[cultures[realms[realm]!.culture]!.race].adult;
      const room = year - (figures[old]!.born + adult);
      const parent = room >= 1 ? old : -1;
      heir = newFigure(realm, 'ruler', year, parent, r, r.chance(0.25));
      const young = year - heir.born < adult;
      how = young ? 'regency' : gov === 'clan-kingdom' ? 'clan' : 'heir';
      dispute = (gov === 'monarchy' ? 0.1 : 0.14) + (young ? 0.2 : 0) + (atWar ? 0.08 : 0) + Math.min(0.15, towns.length / 200);
    } else {
      heir = newFigure(realm, 'ruler', year, -1, r);
      how = gov === 'council' ? 'council' : gov === 'warband' ? 'warband' : gov === 'elders' ? 'elders' : 'elected';
      dispute = 0.04 + Math.min(0.08, towns.length / 400);
    }
    if (figures[old]!.traits.includes('weak')) dispute += 0.1;
    if (!r.chance(dispute) || towns.length < 3) {
      crown(realm, heir, year, how, [death]);
      return;
    }
    // A rival claims the crown.
    const claimant = newFigure(realm, 'claimant', year, -1, r);
    const disputed = record(
      'succession.disputed',
      year,
      [
        { role: 'realm', ref: { kind: 'realm', id: realm } },
        { role: 'heir', ref: { kind: 'figure', id: heir.id } },
        { role: 'claimant', ref: { kind: 'figure', id: claimant.id } },
      ],
      [death],
      { realm: realms[realm]!.name, heir: heir.name, claimant: claimant.name, how },
      { cell: settlements[capitalOf(realm)]!.cell, settlement: capitalOf(realm) },
    );
    claimant.event = disputed;
    crown(realm, heir, year, how, [disputed]);
    if (r.chance(0.55)) splitRealm(realm, claimant, year, disputed, r);
  }

  /** Civil war: the claimant takes the far towns and makes a realm of them. */
  function splitRealm(realm: number, claimant: Figure, year: number, disputed: number, r: Rng) {
    const capital = capitalOf(realm);
    const towns = aliveIn(realm);
    const seats = towns
      .filter((t) => t !== capital && dist(settlements[t]!.cell, settlements[capital]!.cell) >= REBEL_SEAT_KM)
      .sort((a, b) => folk[b]! - folk[a]! || a - b);
    const seat = seats[0];
    // A civil war is a war: a story edit that forbids wars keeps the realm whole.
    if (seat === undefined || !allowed('war.declared', year, [realm])) return;
    // The rebels hold the towns nearer their seat than the capital, at most two in five of the realm.
    const side = towns
      .filter((t) => t === seat || dist(settlements[t]!.cell, settlements[seat]!.cell) < dist(settlements[t]!.cell, settlements[capital]!.cell))
      .sort((a, b) => dist(settlements[a]!.cell, settlements[seat]!.cell) - dist(settlements[b]!.cell, settlements[seat]!.cell) || a - b)
      .slice(0, Math.max(2, Math.floor(towns.length * 0.4)));
    if (side.length < 2 || towns.length - side.length < 2) return;
    const old = realms[realm]!;
    const rebel = foundRebelRealm(realm, old.culture, seat, year, old.government);
    const id = rebel.id;
    const ev = record(
      'civil.war',
      year,
      [
        { role: 'realm', ref: { kind: 'realm', id: realm } },
        { role: 'rebel', ref: { kind: 'realm', id } },
        { role: 'claimant', ref: { kind: 'figure', id: claimant.id } },
        { role: 'seat', ref: { kind: 'settlement', id: seat } },
      ],
      [disputed],
      { realm: old.name, rebel: rebel.name, claimant: claimant.name, seat: settlements[seat]!.name, towns: side.length, pop: Math.round(side.reduce((a, t) => a + folk[t]!, 0)) },
      { cell: settlements[seat]!.cell, settlement: seat },
    );
    claimant.realm = id;
    breakAway(realm, rebel, side, claimant, year, ev, 'claimant', 'succession');
  }

  /** A new realm for rebels, not yet holding any towns. A seat that ruled a realm before restores its name. */
  function foundRebelRealm(parent: number, culture: number, seat: number, year: number, government: Realm['government']): Realm {
    const race = cultures[culture]!.race;
    const base = RACES[race].realmName(settlements[seat]!.name);
    const taken = new Set(realms.map((x) => x.name));
    let name = base;
    for (let n = 0; taken.has(name); n++) name = n < REBORN.length ? `${REBORN[n]} ${base}` : `${n + 2}th ${base}`;
    const rebel: Realm = {
      id: realms.length,
      name,
      culture,
      capital: seat,
      capitals: [{ year, settlement: seat, event: -1 }],
      founded: year,
      fell: null,
      foundingEvent: -1,
      government,
      rulers: [],
      parent,
    };
    realms.push(rebel);
    realmAlive.push(true);
    ruler.push(-1);
    return rebel;
  }

  /** The rebels take their towns, crown their leader, and the old realm goes to war to get them back. */
  function breakAway(realm: number, rebel: Realm, side: number[], leader: Figure, year: number, ev: number, how: string, reason: string) {
    const id = rebel.id;
    rebel.foundingEvent = ev;
    rebel.capitals[0]!.event = ev;
    for (const t of side) settlements[t]!.owners.push({ year, realm: id, event: ev });
    for (let o = 0; o < id; o++) {
      // Rivals for a crown keep the old realm's friends and foes; a freed people starts afresh.
      const inherited = realms[realm]!.culture === rebel.culture ? (relations.get(pairKey(o, realm)) ?? 0) : raceAffinity(raceOfRealm(o), raceOfRealm(id));
      relations.set(pairKey(o, id), inherited);
    }
    relations.set(pairKey(realm, id), -0.8);
    crown(id, leader, year, how, [ev]);
    const declared = record(
      'war.declared',
      year,
      [
        { role: 'attacker', ref: { kind: 'realm', id: realm } },
        { role: 'defender', ref: { kind: 'realm', id } },
      ],
      [ev],
      { attacker: realms[realm]!.name, defender: rebel.name, reason, about: leader.name, pop: Math.round(strength(realm) + strength(id)) * 10 },
    );
    wars.set(pairKey(realm, id), { attacker: realm, defender: id, start: year, declared, exhaustion: [0, 0], gains: 0 });
  }

  /** The conquest that put a town under its present rulers, even if a civil war has passed it on since; -1 if it is held freely. */
  function takenBy(t: number): number {
    const owners = settlements[t]!.owners;
    for (let i = owners.length - 1; i > 0; i--) {
      const type = events[owners[i]!.event]!.type;
      if (type === 'settlement.conquered') return owners[i]!.event;
      if (type !== 'civil.war') return -1;
    }
    return -1;
  }

  /**
   * Conquered towns remember whose they were. The more of a realm is held
   * against its people's will, the likelier they rise, the more so under a
   * cruel or weak ruler or while its armies are away.
   */
  function uprising(realm: number, year: number, r: Rng) {
    const own = realms[realm]!.culture;
    const towns = aliveIn(realm);
    const capital = capitalOf(realm);
    const heldSince = (t: number) => settlements[t]!.owners.at(-1)!.year;
    const restless = towns.filter((t) => t !== capital && settlements[t]!.culture !== own && year - heldSince(t) >= COWED_YEARS && takenBy(t) >= 0);
    if (restless.length < 3) return;
    const atWar = [...wars.values()].some((w) => w.attacker === realm || w.defender === realm);
    const chance =
      unrest *
      (restless.length / towns.length) *
      (1 + towns.length / 60) *
      (hasTrait(realm, 'cruel') ? 1.6 : 1) *
      (hasTrait(realm, 'weak') ? 1.5 : 1) *
      (hasTrait(realm, 'just') ? 0.5 : 1) *
      (atWar ? 1.3 : 1) /
      mightOf(raceOfRealm(realm));
    if (!r.chance(Math.min(0.5, chance))) return;
    // The old seats rise first, then the biggest towns; a strong people rises more readily.
    const weight = (t: number) => folk[t]! * mightOf(cultures[settlements[t]!.culture]!.race) * (realms.some((x) => x.capitals.some((c) => c.settlement === t)) ? 3 : 1);
    const raceOf = (t: number) => cultures[settlements[t]!.culture]!.race;
    const kin = (t: number) => restless.filter((x) => raceOf(x) === raceOf(t) && dist(settlements[x]!.cell, settlements[t]!.cell) < UPRISING_KM);
    // Nobody rises alone: the seat needs kin around it.
    const seat = [...restless].sort((a, b) => weight(b) - weight(a) || a - b).find((t) => kin(t).length >= 3);
    // A rising is a war: a story edit that forbids wars keeps the peace.
    if (seat === undefined || towns.length < 4 || !allowed('war.declared', year, [realm])) return;
    const culture = settlements[seat]!.culture;
    const race = raceOf(seat);
    const near = (t: number) => dist(settlements[t]!.cell, settlements[seat]!.cell);
    const side = kin(seat)
      .sort((a, b) => near(a) - near(b) || a - b)
      .slice(0, Math.max(3, Math.floor(towns.length * 0.4)));
    // Why: the day the seat was taken from its own people, and any civil war that passed it on since.
    const taken = takenBy(seat);
    const passed = settlements[seat]!.owners.at(-1)!.event;
    const rebel = foundRebelRealm(realm, culture, seat, year, pickGovernment(race, r));
    const leader = newFigure(rebel.id, 'claimant', year, -1, r);
    const ev = record(
      'uprising',
      year,
      [
        { role: 'realm', ref: { kind: 'realm', id: realm } },
        { role: 'rebel', ref: { kind: 'realm', id: rebel.id } },
        { role: 'leader', ref: { kind: 'figure', id: leader.id } },
        { role: 'seat', ref: { kind: 'settlement', id: seat } },
      ],
      passed === taken ? [taken] : [taken, passed],
      {
        realm: realms[realm]!.name,
        rebel: rebel.name,
        leader: leader.name,
        seat: settlements[seat]!.name,
        race,
        towns: side.length,
        years: year - heldSince(seat),
        pop: Math.round(side.reduce((a, t) => a + folk[t]!, 0)),
      },
      { cell: settlements[seat]!.cell, settlement: seat },
    );
    leader.event = ev;
    breakAway(realm, rebel, side, leader, year, ev, 'uprising', 'uprising');
  }

  /** The seat moves to the biggest town left when the capital is lost. */
  function moveCapital(realm: number, year: number, cause: number) {
    const towns = aliveIn(realm);
    if (!towns.length) return;
    const next = towns.reduce((a, b) => (townsfolk[b]! > townsfolk[a]! || (townsfolk[b] === townsfolk[a] && b < a) ? b : a));
    const from = capitalOf(realm);
    const ev = record(
      'capital.moved',
      year,
      [
        { role: 'realm', ref: { kind: 'realm', id: realm } },
        { role: 'capital', ref: { kind: 'settlement', id: next } },
      ],
      [cause],
      { realm: realms[realm]!.name, from: settlements[from]!.name, to: settlements[next]!.name },
      { cell: settlements[next]!.cell, settlement: next },
    );
    realms[realm]!.capitals.push({ year, settlement: next, event: ev });
  }

  /** Colonists sail from a crowded harbour to the best empty coast within reach. */
  function tryColony(year: number, from: number, people: number, r: Rng): number {
    const origin = settlements[from]!;
    const realm = realmOf(from);
    const race = cultures[origin.culture]!.race;
    const water = world.elevation.water;
    search++;
    const heap = siteHeap;
    heap.clear();
    const scoreOf = scoresFor(race);
    for (let k = mesh.nbrOffset[origin.cell]!; k < mesh.nbrOffset[origin.cell + 1]!; k++) {
      const nb = mesh.nbrIndex[k]!;
      if (water[nb] && world.biome[nb] === 0) reach(nb, 0);
    }
    let best = -1;
    let bestScore = 0.7;
    let bestKm = 0;
    while (heap.size > 0) {
      const d = heap.peekKey();
      const c = heap.pop();
      if (d > costTo(c)) continue;
      for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) {
        const nb = mesh.nbrIndex[k]!;
        if (!water[nb]) {
          // A landing: only on land no realm holds yet.
          if (triedStamp[nb] === search || near[nb] || owner[nb] !== -1 || d < 60) continue;
          triedStamp[nb] = search;
          const score = scoreOf(nb) * (1 - (0.3 * d) / COLONY_RANGE_KM) + r.range(0, 0.25);
          if (score > bestScore) {
            bestScore = score;
            best = nb;
            bestKm = d;
          }
          continue;
        }
        const nd = d + edgeKm[k]!;
        if (nd <= COLONY_RANGE_KM && nd < costTo(nb)) reach(nb, nd);
      }
    }
    if (best < 0) return -1;
    const bestReasons = scoreSite(world, sites, race, best).reasons;
    const s = createSettlement(year, origin.culture, realm, best, people, bestReasons, 'colony', r);
    s.foundingEvent = record(
      'settlement.founded',
      year,
      [
        { role: 'settlement', ref: { kind: 'settlement', id: s.id } },
        { role: 'founder', ref: { kind: 'realm', id: realm } },
        { role: 'origin', ref: { kind: 'settlement', id: from } },
      ],
      [],
      {
        name: s.name,
        origin: origin.name,
        realm: realms[realm]!.name,
        reason1: bestReasons[0] ?? '',
        reason2: bestReasons[1] ?? '',
        ...oreFact(best, bestReasons),
        push: 'colony',
        race,
        pop: Math.round(people),
        seaKm: Math.round(bestKm / 10) * 10,
      },
      { cell: best, settlement: s.id },
    );
    // Claim the landing at once, so the next ship does not land on top of it.
    owner[best] = realm;
    return s.id;
  }

  function addGrudge(holder: number, against: number, event: number, weight: number, about: string) {
    grudges.push({ holder, against, event, weight, about });
  }

  // ---- Disasters (DESIGN.md "Disasters"). ----
  const hazards: Hazards = buildHazards(world);
  const rate = FREQUENCY[frequency];
  /** A lasting hit to a town's harvest: ash on the fields, a hungry winter. */
  const blight: { until: number; factor: number; cause: number }[] = [];
  /** Realms whose walls a quake brought down, and when they will stand again. */
  const shaken = new Map<number, { until: number; event: number }>();
  const scars: Scar[] = [];
  const volcanoName = new Map<number, string>();
  const eruptions = new Map<number, number>();
  let lastEruption = -100;

  const living = () => settlements.filter((s) => alive[s.id]);
  const nearestTown = (cell: number) => {
    let best = -1;
    let bd = Infinity;
    for (const s of settlements) {
      if (!alive[s.id]) continue;
      const d = dist(s.cell, cell);
      if (d < bd) {
        bd = d;
        best = s.id;
      }
    }
    return best;
  };
  const langAt = (cell: number) => {
    const t = nearestTown(cell);
    return cultures[t >= 0 ? settlements[t]!.culture : 0]!.language;
  };
  const cellsWithin = (centre: number, km: number, keep: (c: number) => boolean = () => true) => {
    const out: number[] = [];
    for (let c = 0; c < mesh.count; c++) if (dist(c, centre) <= km && keep(c)) out.push(c);
    return out;
  };

  /** Hunger: a town past what its fields can feed loses people to famine. */
  function starve(s: number, year: number, cause: number, r: Rng): void {
    if (folk[s]! <= 0.6 * cap[s]!) return;
    const deaths = cull(s, r.range(0.1, 0.28));
    const famine = record(
      'famine',
      year,
      [{ role: 'victim', ref: { kind: 'settlement', id: s } }],
      [cause],
      { name: settlements[s]!.name, deaths, country: 1, pop: Math.round(townsfolk[s]!) },
      { cell: settlements[s]!.cell, settlement: s },
    );
    lastFamine[s] = { id: famine, year };
  }

  /** A town lost to a disaster: buried, drowned, shaken down, burned or struck. It stays as a ruin. */
  function destroyTown(s: number, year: number, how: string, cause: number, disaster: string): void {
    const T = settlements[s]!;
    const realm = realmOf(s);
    const wasCapital = realmAlive[realm] && capitalOf(realm) === s;
    const before = Math.round(townsfolk[s]!);
    alive[s] = false;
    T.ruined = year;
    folk[s] = 0;
    townsfolk[s] = 0;
    const ev = record(
      'settlement.destroyed',
      year,
      [
        { role: 'settlement', ref: { kind: 'settlement', id: s } },
        { role: 'realm', ref: { kind: 'realm', id: realm } },
      ],
      [cause],
      { name: T.name, realm: realms[realm]!.name, how, disaster, pop: before },
      { cell: T.cell, settlement: s },
    );
    if (!realmAlive[realm]) return;
    if (wasCapital) seatFalls(realm, s, year, ev, -1);
    if (!aliveIn(realm).length) realmFalls(realm, year, ev);
    else if (wasCapital) moveCapital(realm, year, ev);
  }

  /** A share of a district lost, in the settlement and the country round it; returns how many died. */
  function cull(s: number, share: number): number {
    const before = everyone(s);
    lose(s, folk[s]! * share);
    return Math.max(0, Math.round(before - everyone(s)));
  }

  function disasterActors(towns: number[]): Actor[] {
    return towns.slice(0, 8).map((t) => ({ role: 'victim', ref: { kind: 'settlement', id: t } }) as Actor);
  }

  function eruption(year: number, r: Rng): void {
    if (!hazards.volcanoes.length) return;
    const v = r.pick(hazards.volcanoes);
    if (!volcanoName.has(v)) {
      const pn = placeName(langAt(v), 'fire', 'peak', r.int(0, 3));
      volcanoName.set(v, `Mount ${pn.name}`);
    }
    const mount = volcanoName.get(v)!;
    const times = (eruptions.get(v) ?? 0) + 1;
    eruptions.set(v, times);
    const ORDINAL = ['', '', 'Second ', 'Third ', 'Fourth ', 'Fifth '];
    const wind = world.climate.wind[v]! || 1;
    // Ash falls round the mountain and far downwind.
    const ash = cellsWithin(v, 260, (c) => {
      if (world.elevation.water[c]) return false;
      const dx = (mesh.x[c]! - mesh.x[v]!) * wind;
      const dy = Math.abs(mesh.y[c]! - mesh.y[v]!);
      return dist(c, v) <= 55 || (dx > 0 && dy < 25 + dx * 0.3);
    });
    const ashSet = new Set(ash);
    const near = living().filter((s) => dist(s.cell, v) <= 45).map((s) => s.id);
    const downwind = living()
      .filter((s) => !near.includes(s.id))
      .filter((s) => ashSet.has(s.cell) || ((mesh.x[s.cell]! - mesh.x[v]!) * wind > -60 && dist(s.cell, v) <= 380))
      .map((s) => s.id);
    const ev = record(
      'eruption',
      year,
      disasterActors([...near, ...downwind]),
      [],
      { name: disasterName('eruption', r, mount).replace(/^the /, `the ${ORDINAL[times] ?? ''}`), mountain: mount, towns: near.length + downwind.length, buried: 0, deaths: 0, pop: 0 },
      { cell: v },
    );
    // Count the dead and the buried from what actually happened.
    let deaths = 0;
    let buried = 0;
    for (const s of near) {
      if (r.chance(0.6)) {
        deaths += townsfolk[s]!;
        buried++;
        destroyTown(s, year, 'buried', ev, mount);
      } else deaths += cull(s, r.range(0.3, 0.6));
    }
    for (const s of downwind) if (ashSet.has(settlements[s]!.cell)) deaths += cull(s, r.range(0.05, 0.2));
    events[ev]!.facts.buried = buried;
    events[ev]!.facts.deaths = Math.round(deaths);
    events[ev]!.facts.pop = Math.round(deaths * 4);
    // Harvests fail under the ash for years.
    for (const s of downwind) blight[s] = { until: year + r.int(2, 4), factor: ashSet.has(settlements[s]!.cell) ? 0.5 : 0.7, cause: ev };
    scars.push({ kind: 'ash', cells: Int32Array.from(ash), from: year, to: year + 60, event: ev });
    lastEruption = year;
  }

  function earthquake(year: number, r: Rng): void {
    if (!hazards.quake.length) return;
    const c = r.pick(hazards.quake);
    const radius = r.range(140, 300);
    const hit = living().filter((s) => dist(s.cell, c) <= radius).map((s) => s.id);
    if (!hit.length) return;
    const ev = record('earthquake', year, disasterActors(hit), [], { name: disasterName('earthquake', r), towns: hit.length, pop: 0, deaths: 0 }, { cell: c });
    let deaths = 0;
    for (const s of hit) {
      const close = 1 - dist(settlements[s]!.cell, c) / radius;
      deaths += cull(s, r.range(0.03, 0.12) + 0.12 * close);
      const realm = realmOf(s);
      // Walls down in the capital: an open door for a hungry neighbour.
      if (capitalOf(realm) === s) shaken.set(realm, { until: year + 6, event: ev });
    }
    events[ev]!.facts.deaths = deaths;
    events[ev]!.facts.pop = deaths * 6;
  }

  function tsunami(year: number, r: Rng): void {
    if (!hazards.trench.length) return;
    const c = r.pick(hazards.trench);
    const hit = living()
      .filter((s) => sites.factors.harbour[s.cell]! > 0 && dist(s.cell, c) <= 420)
      .map((s) => s.id);
    if (!hit.length) return;
    const ev = record('tsunami', year, disasterActors(hit), [], { name: disasterName('tsunami', r), towns: hit.length, deaths: 0, pop: 0 }, { cell: c });
    let deaths = 0;
    for (const s of hit) {
      if (strong(s) === 0 && r.chance(0.3)) {
        deaths += townsfolk[s]!;
        destroyTown(s, year, 'drowned', ev, String(events[ev]!.facts.name));
      } else deaths += cull(s, r.range(0.15, 0.45));
    }
    events[ev]!.facts.deaths = Math.round(deaths);
    events[ev]!.facts.pop = Math.round(deaths * 4);
  }

  function flood(year: number, r: Rng): void {
    if (!hazards.flood.length) return;
    const c = r.pick(hazards.flood);
    const hit = living()
      .filter((s) => dist(s.cell, c) <= 110 && (world.rivers.river[s.cell] || dist(s.cell, c) <= 50))
      .map((s) => s.id);
    if (!hit.length) return;
    const ev = record('flood', year, disasterActors(hit), [], { name: disasterName('flood', r), towns: hit.length, deaths: 0, pop: 0 }, { cell: c });
    let deaths = 0;
    for (const s of hit) {
      deaths += cull(s, r.range(0.05, 0.18));
      blight[s] = { until: year + 1, factor: 0.7, cause: ev };
    }
    events[ev]!.facts.deaths = deaths;
    events[ev]!.facts.pop = deaths * 5;
  }

  function plague(year: number, r: Rng): void {
    // It starts in a busy city and travels the trade roads.
    const cities = living().filter((s) => tierOf(townsfolk[s.id]!) >= Tier.Town && links[s.id]!.length >= 2);
    if (cities.length < 3) return;
    const start = r.pick(cities).id;
    const reached = new Map<number, number>([[start, 0]]);
    const queue = [start];
    for (let q = 0; q < queue.length; q++) {
      const s = queue[q]!;
      const hop = reached.get(s)!;
      if (hop >= 4) continue;
      for (const t of links[s]!) {
        if (!alive[t] || reached.has(t) || !r.chance(0.7 - hop * 0.1)) continue;
        reached.set(t, hop + 1);
        queue.push(t);
      }
    }
    const hit = [...reached.keys()];
    const ev = record(
      'plague',
      year,
      disasterActors(hit),
      [],
      { name: disasterName('plague', r), origin: settlements[start]!.name, towns: hit.length, deaths: 0, pop: 0 },
      { cell: settlements[start]!.cell, settlement: start },
    );
    let deaths = 0;
    for (const s of hit) {
      // Big cities suffer worst.
      deaths += cull(s, r.range(0.1, 0.25) * (1 - reached.get(s)! * 0.12) + (tierOf(townsfolk[s]!) >= Tier.City ? 0.1 : 0));
      const realm = realmOf(s);
      if (realmAlive[realm] && capitalOf(realm) === s && figures[ruler[realm]!]?.died === null && r.chance(0.2)) {
        rulerDies(realm, year, 'plague', [ev], rng.fork('politics', year, realm, 'plague'));
      }
    }
    events[ev]!.facts.deaths = deaths;
    events[ev]!.facts.pop = deaths * 3;
  }

  function wildfire(year: number, r: Rng): void {
    if (!hazards.fire.length) return;
    const c = r.pick(hazards.fire);
    const radius = r.range(50, 130);
    const fireSet = new Set(hazards.fire);
    const burnt = cellsWithin(c, radius, (x) => fireSet.has(x));
    const hit = living()
      .filter((s) => dist(s.cell, c) <= radius)
      .map((s) => s.id);
    if (burnt.length < 4 || !hit.length) return;
    const ev = record('wildfire', year, disasterActors(hit), [], { name: disasterName('wildfire', r), towns: hit.length, deaths: 0, pop: 0, near: settlements[hit[0]!]!.name }, { cell: c });
    let deaths = 0;
    for (const s of hit) {
      if (strong(s) === 0 && r.chance(0.15)) {
        deaths += townsfolk[s]!;
        destroyTown(s, year, 'burned', ev, String(events[ev]!.facts.name));
      } else deaths += cull(s, r.range(0.03, 0.12));
    }
    events[ev]!.facts.deaths = Math.round(deaths);
    events[ev]!.facts.pop = Math.round(deaths * 4);
    scars.push({ kind: 'burnt', cells: Int32Array.from(burnt), from: year, to: year + 40, event: ev });
  }

  function winter(year: number, r: Rng): void {
    // A volcano's ash can bring the cold south.
    const afterAsh = year - lastEruption <= 1;
    const pool = hazards.cold.length ? hazards.cold : afterAsh ? hazards.land : [];
    if (!pool.length) return;
    const c = r.pick(pool);
    const radius = r.range(300, 600) * (afterAsh ? 1.5 : 1);
    const hit = living()
      .filter((s) => dist(s.cell, c) <= radius)
      .map((s) => s.id);
    if (hit.length < 2) return;
    let ashEvent = -1;
    if (afterAsh) for (let i = events.length - 1; i >= 0 && ashEvent < 0; i--) if (events[i]!.type === 'eruption') ashEvent = i;
    const ev = record('winter', year, disasterActors(hit), ashEvent >= 0 ? [ashEvent] : [], { name: disasterName('winter', r), towns: hit.length, pop: 0 }, { cell: c });
    let total = 0;
    for (const s of hit) {
      total += townsfolk[s]!;
      blight[s] = { until: year, factor: 0.5, cause: ev };
    }
    events[ev]!.facts.pop = Math.round(total);
  }

  function fallingStar(year: number, r: Rng): void {
    const c = r.pick(hazards.land);
    const near = living()
      .filter((s) => dist(s.cell, c) <= 70)
      .map((s) => s.id);
    const nearest = nearestTown(c);
    const ev = record(
      'star.fell',
      year,
      disasterActors(near),
      [],
      { name: disasterName('star', r), near: nearest >= 0 ? settlements[nearest]!.name : '', km: nearest >= 0 ? Math.round(dist(settlements[nearest]!.cell, c)) : 0, towns: near.length, pop: 4000 },
      { cell: c },
    );
    for (const s of near) {
      if (dist(settlements[s]!.cell, c) <= 25) destroyTown(s, year, 'struck', ev, 'the Falling Star');
      else cull(s, r.range(0.05, 0.2));
    }
    scars.push({ kind: 'crater', cells: Int32Array.from([c]), from: year, to: null, event: ev });
    lastStar = { year, cell: c, event: ev };
  }

  function disasters(year: number): void {
    if (year === 0) return;
    const r = rng.fork('disaster', year);
    const roll = (k: DisasterKind) => r.chance(DISASTER_RATE[k] * rate);
    if (roll('eruption')) eruption(year, r);
    if (roll('earthquake')) earthquake(year, r);
    if (roll('tsunami')) tsunami(year, r);
    if (roll('flood')) flood(year, r);
    if (year > 40 && roll('plague')) plague(year, r);
    if (roll('wildfire')) wildfire(year, r);
    if (year - lastEruption === 1 ? r.chance(0.35) : roll('winter')) winter(year, r);
    if (roll('star')) fallingStar(year, r);
  }

  // ---- Faith (DESIGN.md §4.9 Faith): temples spread along the trade roads; far-flung temples split away. ----
  const faiths: Faith[] = [];
  const faithOfCulture = new Map<number, number>();
  /** The trade event behind each link, so a faith that travels a road can cite it. */
  const linkEvent = new Map<string, number>();
  const templeFaith = (s: number) => {
    const t = settlements[s]!.temple;
    return t.length ? t[t.length - 1]!.faith : -1;
  };
  const realmFaith = (realm: number) => templeFaith(capitalOf(realm));

  function foundFaith(culture: number, year: number, cell: number, cause: number, r: Rng): number {
    const c = cultures[culture]!;
    let made = makeFaith(c.race, c.language, r);
    for (let k = 0; k < 8 && faiths.some((x) => x.deity === made.deity); k++) made = makeFaith(c.race, c.language, r);
    const id = faiths.length;
    const ev = record('faith.founded', year, [{ role: 'faith', ref: { kind: 'faith', id } }], [cause], { faith: made.name, deity: made.deity, domain: made.domain, race: c.race }, { cell });
    faiths.push({ id, name: made.name, deity: made.deity, domain: made.domain, culture, founded: year, parent: -1, cell, event: ev });
    return id;
  }

  function buildTemple(s: number, faith: number, year: number, cause: number, from: string): void {
    const T = settlements[s]!;
    const rededicated = T.temple.length > 0;
    const ev = record(
      'temple.built',
      year,
      [
        { role: 'settlement', ref: { kind: 'settlement', id: s } },
        { role: 'faith', ref: { kind: 'faith', id: faith } },
      ],
      [cause],
      { name: T.name, faith: faiths[faith]!.name, deity: faiths[faith]!.deity, domain: faiths[faith]!.domain, from, rededicated: rededicated ? 1 : 0 },
      { cell: T.cell, settlement: s },
    );
    T.temple.push({ year, faith, event: ev });
  }

  function spreadFaith(year: number, r: Rng): void {
    for (const T of settlements) {
      const s = T.id;
      if (!alive[s] || strong(s) === 0) continue;
      const own = templeFaith(s);
      // A town without a temple builds one: to its partners' god, or its own realm's.
      const partners = links[s]!.filter((t) => alive[t] && templeFaith(t) >= 0);
      if (own < 0) {
        if (!r.chance(0.35)) continue;
        const realm = realmOf(s);
        const home = realmAlive[realm] ? realmFaith(realm) : -1;
        const via = partners.length && (home < 0 || r.chance(0.3)) ? r.pick(partners) : -1;
        const faith = via >= 0 ? templeFaith(via) : home >= 0 ? home : (faithOfCulture.get(T.culture) ?? -1);
        if (faith < 0) continue;
        const cause = via >= 0 ? (linkEvent.get(pairKey(s, via)) ?? -1) : settlements[capitalOf(realm)]!.temple.at(-1)?.event ?? -1;
        buildTemple(s, faith, year, cause, via >= 0 ? settlements[via]!.name : '');
      } else if (partners.length && r.chance(0.03)) {
        // Now and then a town turns to the god its traders bring.
        const via = r.pick(partners);
        const faith = templeFaith(via);
        if (faith !== own) buildTemple(s, faith, year, linkEvent.get(pairKey(s, via)) ?? -1, settlements[via]!.name);
      }
    }
  }

  function schisms(year: number, r: Rng): void {
    const count = faiths.length;
    for (let f = 0; f < count; f++) {
      const F = faiths[f]!;
      const far = settlements.filter((t) => alive[t.id] && templeFaith(t.id) === f && dist(t.cell, F.cell) > 650).map((t) => t.id);
      if (far.length < 4 || !r.chance(0.2)) continue;
      const cx = far.reduce((a, t) => a + mesh.x[settlements[t]!.cell]!, 0) / far.length;
      const cy = far.reduce((a, t) => a + mesh.y[settlements[t]!.cell]!, 0) / far.length;
      const id = faiths.length;
      let root = f;
      while (faiths[root]!.parent >= 0) root = faiths[root]!.parent;
      let name = schismName(faiths[root]!.name, cx - mesh.x[F.cell]!, cy - mesh.y[F.cell]!, r);
      for (let k = 0; k < 6 && faiths.some((x) => x.name === name); k++) name = schismName(faiths[root]!.name, 0, 0, r);
      if (faiths.some((x) => x.name === name)) continue;
      const first = far[0]!;
      const ev = record(
        'faith.schism',
        year,
        [
          { role: 'faith', ref: { kind: 'faith', id } },
          { role: 'parent', ref: { kind: 'faith', id: f } },
        ],
        [settlements[first]!.temple.at(-1)!.event],
        { faith: name, parent: F.name, deity: F.deity, temples: far.length, seat: settlements[first]!.name },
        { cell: settlements[first]!.cell, settlement: first },
      );
      faiths.push({ id, name, deity: F.deity, domain: F.domain, culture: F.culture, founded: year, parent: f, cell: settlements[first]!.cell, event: ev });
      for (const t of far) settlements[t]!.temple.push({ year, faith: id, event: ev });
    }
  }

  // ---- Artifacts: made by a master's hand, carried by realms, taken, lost and found. ----
  const artifacts: Artifact[] = [];
  const holderOf = (a: number) => artifacts[a]!.holders[artifacts[a]!.holders.length - 1]!;
  const heldBy = (kind: Artifact['holders'][number]['kind'], id: number) => artifacts.filter((a) => holderOf(a.id).kind === kind && holderOf(a.id).id === id).map((a) => a.id);
  let lastStar = { year: -1000, cell: -1, event: -1 };

  function moveArtifact(a: number, year: number, kind: Artifact['holders'][number]['kind'], id: number, type: 'artifact.taken' | 'artifact.lost' | 'artifact.found', actors: Actor[], cause: number, facts: Record<string, string | number>, cell?: number): void {
    const A = artifacts[a]!;
    const ev = record(type, year, [{ role: 'artifact', ref: { kind: 'artifact', id: a } }, ...actors], [cause], { artifact: A.name, kind: A.kind, ...facts }, cell !== undefined ? { cell } : undefined);
    A.holders.push({ year, kind, id, event: ev });
  }

  /** A realm's treasures change hands when its seat is taken, or lie in the ruin when it is destroyed. */
  function seatFalls(realm: number, town: number, year: number, cause: number, taker: number): void {
    for (const a of heldBy('realm', realm)) {
      if (taker >= 0)
        moveArtifact(a, year, 'realm', taker, 'artifact.taken', [{ role: 'taker', ref: { kind: 'realm', id: taker } }, { role: 'loser', ref: { kind: 'realm', id: realm } }], cause, { taker: realms[taker]!.name, loser: realms[realm]!.name, town: settlements[town]!.name }, settlements[town]!.cell);
      else
        moveArtifact(a, year, 'ruin', town, 'artifact.lost', [{ role: 'settlement', ref: { kind: 'settlement', id: town } }], cause, { place: settlements[town]!.name, how: 'ruin' }, settlements[town]!.cell);
    }
  }

  function makeArtifact(year: number, r: Rng): void {
    const all = living().filter((s) => tierOf(townsfolk[s.id]!) >= Tier.Town);
    const near = lastStar.cell >= 0 && year - lastStar.year <= 30 ? all.filter((s) => dist(s.cell, lastStar.cell) < 700) : [];
    // A star that fell far from every town leaves the smiths to ordinary metal.
    const star = near.length > 0;
    const towns = star ? near : all;
    if (!towns.length) return;
    // Dwarves and gnomes are the great smiths, so their towns are picked more often.
    let total = 0;
    for (const s of towns) total += RACES[cultures[s.culture]!.race].craft;
    let x = r.next() * total;
    let T = towns[towns.length - 1]!;
    for (const s of towns) {
      x -= RACES[cultures[s.culture]!.race].craft;
      if (x <= 0) {
        T = s;
        break;
      }
    }
    const realm = realmOf(T.id);
    if (!realmAlive[realm]) return;
    const maker = newFigure(realm, 'artisan', year, -1, r);
    const kind = r.pick(ARTIFACT_KINDS);
    const id = artifacts.length;
    const name = artifactName(kind, r, star);
    const ev = record(
      'artifact.made',
      year,
      [
        { role: 'artifact', ref: { kind: 'artifact', id } },
        { role: 'maker', ref: { kind: 'figure', id: maker.id } },
        { role: 'realm', ref: { kind: 'realm', id: realm } },
      ],
      star ? [lastStar.event] : [],
      { artifact: name, kind, maker: maker.name, town: T.name, realm: realms[realm]!.name, starMetal: star ? 1 : 0, race: cultures[T.culture]!.race },
      { cell: T.cell, settlement: T.id },
    );
    maker.event = ev;
    artifacts.push({ id, name, kind, made: year, maker: maker.id, event: ev, holders: [{ year, kind: 'realm', id: realm, event: ev }] });
  }

  /** Lost treasures turn up again: a realm with a town near the ruin or lair digs them out. */
  function findLost(year: number, r: Rng): void {
    for (const A of artifacts) {
      const h = holderOf(A.id);
      if ((h.kind !== 'ruin' && h.kind !== 'lair' && h.kind !== 'field') || !r.chance(0.01)) continue;
      const cell = h.kind === 'ruin' ? settlements[h.id]!.cell : h.kind === 'field' ? h.id : beasts[h.id]!.lair;
      const t = nearestTown(cell);
      if (t < 0 || dist(settlements[t]!.cell, cell) > 250) continue;
      const realm = realmOf(t);
      if (!realmAlive[realm]) continue;
      const place =
        h.kind === 'ruin'
          ? `the ruins of ${settlements[h.id]!.name}`
          : h.kind === 'field'
            ? `the field of the ${String(events[h.event]!.facts.place)}`
            : `the lair of ${beasts[h.id]!.name}`;
      moveArtifact(A.id, year, 'realm', realm, 'artifact.found', [{ role: 'finder', ref: { kind: 'realm', id: realm } }], h.event, { finder: realms[realm]!.name, place, hero: '' }, cell);
    }
  }

  // ---- Beasts and heroes (DESIGN.md §4.9 Beasts). ----
  const beasts: Beast[] = [];
  const habitats = beastHabitats(world);
  const beastRaids: number[] = [];
  const beastFated: number[] = [];
  const lastVictim: number[] = [];

  function beastArrives(year: number, r: Rng): void {
    const ruins = settlements.filter((s) => s.ruined !== null && year - s.ruined >= 20);
    const options: BeastKind[] = (['dragon', 'giant', 'troll', 'hydra'] as const).filter((k) => habitats[k].length > 0);
    if (ruins.length) options.push('lich');
    if (!options.length) return;
    const kind = r.pick(options);
    let lair: number;
    let villain = -1;
    let cause = -1;
    let name: string;
    if (kind === 'lich') {
      // A sorcerer of the realm that lost the town rises in its ruins.
      const ruin = r.pick(ruins);
      lair = ruin.cell;
      const owner = ruin.owners.at(-1)!.realm;
      const near = nearestTown(ruin.cell);
      const realm = realmAlive[owner] ? owner : near >= 0 ? realmOf(near) : -1;
      if (realm < 0 || !realmAlive[realm]) return;
      const sorcerer = newFigure(realm, 'villain', year, -1, r);
      // Undying: only a hero ends it.
      sorcerer.fated = Number.MAX_SAFE_INTEGER;
      villain = sorcerer.id;
      name = beastName('lich', r, sorcerer.name);
      for (let i = events.length - 1; i >= 0 && cause < 0; i--) {
        const e = events[i]!;
        if ((e.type === 'settlement.razed' || e.type === 'settlement.destroyed') && e.place?.settlement === ruin.id) cause = i;
      }
    } else {
      // Off in the wilds, but within striking distance of somebody.
      const pool = habitats[kind];
      const want = BEASTS[kind].range * 0.55;
      const miss = (c: number) => {
        const t = nearestTown(c);
        return t < 0 ? Infinity : Math.abs(dist(settlements[t]!.cell, c) - want);
      };
      let best = r.pick(pool);
      for (let k = 0; k < 8; k++) {
        const c = r.pick(pool);
        if (miss(c) < miss(best)) best = c;
      }
      lair = best;
      name = beastName(kind, r);
    }
    const id = beasts.length;
    const near = nearestTown(lair);
    const actors: Actor[] = [{ role: 'beast', ref: { kind: 'beast', id } }];
    if (villain >= 0) actors.push({ role: 'villain', ref: { kind: 'figure', id: villain } });
    const ev = record(
      'beast.arrived',
      year,
      actors,
      cause >= 0 ? [cause] : [],
      { beast: name, kind, near: near >= 0 ? settlements[near]!.name : '', km: near >= 0 ? Math.round(dist(settlements[near]!.cell, lair)) : 0, ruin: kind === 'lich' ? settlements.find((s) => s.cell === lair)!.name : '', villain: villain >= 0 ? figures[villain]!.name : '' },
      { cell: lair },
    );
    if (villain >= 0) figures[villain]!.event = ev;
    beasts.push({ id, kind, name, lair, arrived: year, died: null, slainBy: -1, villain, event: ev });
    beastRaids.push(0);
    lastVictim.push(-1);
    const [lo, hi] = BEASTS[kind].life;
    beastFated.push(year + r.int(lo, hi));
  }

  function beastRaid(b: number, year: number, r: Rng): void {
    const B = beasts[b]!;
    const info = BEASTS[B.kind];
    const targets = living().filter((s) => dist(s.cell, B.lair) <= info.range);
    if (!targets.length) return;
    // Dragons go for the fattest prize; the rest take what is near.
    const T = B.kind === 'dragon' ? targets.reduce((a, s) => (townsfolk[s.id]! > townsfolk[a.id]! ? s : a)) : r.pick(targets);
    const realm = realmOf(T.id);
    const before = townsfolk[T.id]!;
    cull(T.id, r.range(0.02, 0.06) + 0.08 * info.power);
    // The raid is told as the town's own loss.
    const deaths = Math.max(1, Math.round(before - townsfolk[T.id]!));
    beastRaids[b]!++;
    lastVictim[b] = realm;
    const ev = record(
      'beast.raid',
      year,
      [
        { role: 'beast', ref: { kind: 'beast', id: b } },
        { role: 'victim', ref: { kind: 'settlement', id: T.id } },
        { role: 'realm', ref: { kind: 'realm', id: realm } },
      ],
      beastRaids[b] === 1 ? [B.event] : [],
      { beast: B.name, kind: B.kind, name: T.name, deaths, pop: Math.round(townsfolk[T.id]!) },
      { cell: T.cell, settlement: T.id },
    );
    // A hoarder carries off the realm's treasures when it strikes the seat.
    if (info.hoards && realmAlive[realm] && capitalOf(realm) === T.id) {
      for (const a of heldBy('realm', realm)) {
        if (!r.chance(0.5)) continue;
        moveArtifact(a, year, 'beast', b, 'artifact.taken', [{ role: 'beast', ref: { kind: 'beast', id: b } }, { role: 'loser', ref: { kind: 'realm', id: realm } }], ev, { taker: B.name, loser: realms[realm]!.name, town: T.name }, T.cell);
      }
    }
    if (strong(T.id) === 0 && r.chance(0.1 * info.power)) destroyTown(T.id, year, 'ravaged', ev, B.name);
  }

  function heroQuest(b: number, year: number, r: Rng): void {
    const B = beasts[b]!;
    const realm = lastVictim[b]!;
    if (realm < 0 || !realmAlive[realm]) return;
    const hero = newFigure(realm, 'hero', year, -1, r);
    const bold = (hero.traits.includes('warlike') ? 0.1 : 0) + (hero.traits.includes('clever') ? 0.1 : 0) - (hero.traits.includes('weak') ? 0.15 : 0);
    const win = r.chance(0.7 - 0.45 * BEASTS[B.kind].power + bold);
    const actors: Actor[] = [
      { role: 'hero', ref: { kind: 'figure', id: hero.id } },
      { role: 'beast', ref: { kind: 'beast', id: b } },
      { role: 'realm', ref: { kind: 'realm', id: realm } },
    ];
    let lastRaid = -1;
    for (let i = events.length - 1; i >= 0 && lastRaid < 0; i--) if (events[i]!.type === 'beast.raid' && events[i]!.actors[0]!.ref.id === b && events[i]!.actors[0]!.ref.kind === 'beast') lastRaid = i;
    if (win) {
      const hoard = heldBy('beast', b);
      const ev = record('beast.slain', year, actors, [lastRaid], { beast: B.name, kind: B.kind, hero: hero.name, realm: realms[realm]!.name, raids: beastRaids[b]!, treasures: hoard.length }, { cell: B.lair });
      hero.event = ev;
      B.died = year;
      B.slainBy = hero.id;
      if (B.villain >= 0) {
        figures[B.villain]!.died = year;
        figures[B.villain]!.deathCause = 'slain';
      }
      for (const a of hoard)
        moveArtifact(a, year, 'realm', realm, 'artifact.found', [{ role: 'finder', ref: { kind: 'realm', id: realm } }, { role: 'hero', ref: { kind: 'figure', id: hero.id } }], ev, { finder: realms[realm]!.name, place: `the hoard of ${B.name}`, hero: hero.name }, B.lair);
    } else {
      const ev = record('hero.fell', year, actors, [lastRaid], { beast: B.name, kind: B.kind, hero: hero.name, realm: realms[realm]!.name }, { cell: B.lair });
      hero.event = ev;
      hero.died = year;
      hero.deathCause = 'beast';
    }
  }

  function beasts_(year: number): void {
    const r = rng.fork('beasts', year);
    const awake = beasts.filter((b) => b.died === null).length;
    if (year >= 20 && awake < 4 && r.chance(0.018)) beastArrives(year, r);
    for (const B of beasts) {
      if (B.died !== null) continue;
      if (year >= beastFated[B.id]!) {
        B.died = year;
        const ev = record('beast.died', year, [{ role: 'beast', ref: { kind: 'beast', id: B.id } }], [B.event], { beast: B.name, kind: B.kind, raids: beastRaids[B.id]!, treasures: heldBy('beast', B.id).length }, { cell: B.lair });
        for (const a of heldBy('beast', B.id)) artifacts[a]!.holders.push({ year, kind: 'lair', id: B.id, event: ev });
        continue;
      }
      if (year > B.arrived && r.chance(BEASTS[B.kind].raid)) beastRaid(B.id, year, r);
      if (beastRaids[B.id]! >= 2 && r.chance(0.04 + 0.015 * beastRaids[B.id]!)) heroQuest(B.id, year, r);
    }
  }

  // ---- Year 0: the founding groups arrive. ----
  {
    const r0 = rng.fork('founding', 0);
    for (const group of world.peoples.founders) {
      const race = cultures[group.culture]!.race;
      const realmId = realms.length;
      const site = scoreSite(world, sites, race, group.cell);
      const realm: Realm = {
        id: realmId,
        name: '',
        culture: group.culture,
        capital: -1,
        capitals: [],
        founded: 0,
        fell: null,
        foundingEvent: -1,
        government: pickGovernment(race, r0),
        rulers: [],
        parent: -1,
      };
      realms.push(realm);
      realmAlive.push(true);
      ruler.push(-1);
      const s = createSettlement(0, group.culture, realmId, group.cell, r0.int(900, 1500), site.reasons, 'arrival', r0);
      realm.name = RACES[race].realmName(s.name);
      realm.capital = s.id;
      realm.capitals.push({ year: 0, settlement: s.id, event: -1 });
      s.foundingEvent = record(
        'settlement.founded',
        0,
        [
          { role: 'settlement', ref: { kind: 'settlement', id: s.id } },
          { role: 'founder', ref: { kind: 'realm', id: realmId } },
        ],
        [],
        { name: s.name, origin: '', realm: realm.name, reason1: site.reasons[0] ?? '', reason2: site.reasons[1] ?? '', ...oreFact(group.cell, site.reasons), push: 'arrival', race, pop: townsfolk[s.id]! },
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
        { realm: realm.name, capital: s.name, race, government: realm.government },
        { cell: s.cell, settlement: s.id },
      );
      realm.capitals[0]!.event = realm.foundingEvent;
      crown(realmId, newFigure(realmId, 'ruler', 0, -1, r0), 0, 'founder', [realm.foundingEvent]);
      if (!faithOfCulture.has(group.culture)) faithOfCulture.set(group.culture, foundFaith(group.culture, 0, s.cell, realm.foundingEvent, r0));
      buildTemple(s.id, faithOfCulture.get(group.culture)!, 0, realm.foundingEvent, '');
    }
    for (let a = 0; a < realms.length; a++) {
      for (let b = a + 1; b < realms.length; b++) {
        relations.set(pairKey(a, b), raceAffinity(raceOfRealm(a), raceOfRealm(b)));
      }
    }
  }

  // ---- The yearly loop. ----
  for (let year = 0; year < years; year++) {
    // Disasters strike first; their ash and frost then spoil the harvest.
    disasters(year);
    // Harvest: droughts are regional, so neighbours starve together.
    const luck = settlements.map(() => 1);
    {
      const r = rng.fork('climate', year);
      for (let s = 0; s < settlements.length; s++) luck[s] = r.range(0.92, 1.08);
      for (let s = 0; s < settlements.length; s++) {
        const b = blight[s];
        if (!b || b.until < year || !alive[s]) continue;
        luck[s] = luck[s]! * b.factor;
        if (b.factor <= 0.6 && r.chance(0.5)) starve(s, year, b.cause, r);
      }
      if (year > 0 && r.chance(0.07)) {
        const living = settlements.filter((s) => alive[s.id]);
        if (living.length) {
          const centre = r.pick(living).cell;
          const radius = r.range(220, 520);
          const hit = living.filter((s) => dist(s.cell, centre) <= radius);
          const drought = record('drought', year, [], [], { radiusKm: Math.round(radius), settlements: hit.length }, { cell: centre });
          for (const s of hit) {
            luck[s.id] = 0.55;
            starve(s.id, year, drought, r);
          }
        }
      }
    }

    // Every few years the realms' settlements are ranked again.
    if (year % TERRITORY_STEP === 0) rankSizes();

    // People: logistic growth toward what the land and trade can feed.
    for (const s of settlements) {
      if (!alive[s.id]) continue;
      const race = cultures[s.culture]!.race;
      // The Fading: the land holds fewer of the elder races every year.
      const fade = fading && ELDER.has(race) ? 1 - 0.6 * (year / Math.max(1, years)) : 1;
      const capacity = cap[s.id]! * (1 + 0.12 * Math.min(MAX_TRADE_LINKS, links[s.id]!.length)) * luck[s.id]! * fade;
      const p = folk[s.id]!;
      folk[s.id] = Math.max(30, p + 0.05 * RACES[race].growth * p * (1 - p / capacity));
      // The settlement itself moves toward its place in the realm, a little each year.
      townsfolk[s.id] = Math.max(SMALLEST, townsfolk[s.id]! + 0.05 * ((heading[s.id] ?? townsfolk[s.id]!) - townsfolk[s.id]!));
      // Growing from a hamlet into a village is nothing a chronicler would note.
      const t = tierOf(townsfolk[s.id]!);
      if (t > maxTier[s.id]!) {
        maxTier[s.id] = t;
        record(
          'settlement.grew',
          year,
          [{ role: 'settlement', ref: { kind: 'settlement', id: s.id } }],
          [],
          { name: s.name, tier: TIER_NAMES[t]!, pop: Math.round(townsfolk[s.id]!) },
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
        const expansion = RACES[race].temperament.expansion * (fading && ELDER.has(race) ? 0.4 : 1);
        const hungry = year - lastFamine[s]!.year <= 3;
        const crowded = folk[s]! > 0.5 * cap[s]! && folk[s]! > 350;
        const p = hungry ? 0.15 * expansion : crowded ? 0.1 * expansion : 0;
        if (p > 0 && r.chance(p)) {
          const people = Math.min(folk[s]! * 0.25, 450);
          const harbour = sites.factors.harbour[settlements[s]!.cell]! > 0;
          // Harbour towns sometimes look over the sea first; any of them will when the land is full.
          let id = harbour && r.chance(0.12) ? tryColony(year, s, Math.max(150, people), r) : -1;
          if (id < 0) id = trySettle(year, s, hungry ? 'famine' : 'overcrowding', hungry ? lastFamine[s]!.id : -1, people, r);
          if (id < 0 && harbour && r.chance(0.5)) id = tryColony(year, s, Math.max(150, people), r);
          if (id >= 0) lose(s, people);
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
          // Most pairs are far apart: rule them out cheaply before measuring.
          if (Math.abs(mesh.x[settlements[a]!.cell]! - mesh.x[settlements[b]!.cell]!) > Math.max(SEA_TRADE_RANGE_KM, TRADE_RANGE_KM)) continue;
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
            { a: settlements[a]!.name, b: settlements[b]!.name, pop: Math.round(townsfolk[a]! + townsfolk[b]!) },
            { cell: settlements[a]!.cell, settlement: a },
          );
          if (route) routes.push({ id: routes.length, a, b, year, kind: route.kind, cells: Int32Array.from(route.path), event: ev });
          linkEvent.set(pairKey(a, b), ev);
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
          // Old wrongs keep relations sour until they fade.
          for (const g of grudges) if ((g.holder === a && g.against === b) || (g.holder === b && g.against === a)) rel -= 0.012 * g.weight;
          rel += r.range(-0.03, 0.03);
          relations.set(key, Math.max(-1, Math.min(1, rel)));

          // Alliances: close friends with a common foe swear to stand together; they part when relations cool.
          const allied = alliances.get(key);
          if (allied !== undefined && (rel < 0.15 || wars.has(key))) {
            alliances.delete(key);
            record(
              'alliance.ended',
              year,
              [
                { role: 'ally', ref: { kind: 'realm', id: a } },
                { role: 'ally', ref: { kind: 'realm', id: b } },
              ],
              [allied],
              { a: realms[a]!.name, b: realms[b]!.name },
            );
          } else if (allied === undefined && rel > 0.3 && !wars.has(key) && year % 5 === 0) {
            const foe = realms.findIndex(
              (x, c) =>
                c !== a && c !== b && realmAlive[c] && (relations.get(pairKey(a, c)) ?? 0) < -0.1 && (relations.get(pairKey(b, c)) ?? 0) < -0.1,
            );
            if (foe >= 0 && r.chance(0.4)) {
              const ev = record(
                'alliance.formed',
                year,
                [
                  { role: 'ally', ref: { kind: 'realm', id: a } },
                  { role: 'ally', ref: { kind: 'realm', id: b } },
                  { role: 'against', ref: { kind: 'realm', id: foe } },
                  { role: 'ruler', ref: { kind: 'figure', id: ruler[a]! } },
                  { role: 'ruler', ref: { kind: 'figure', id: ruler[b]! } },
                ],
                [realms[a]!.rulers[realms[a]!.rulers.length - 1]!.event, realms[b]!.rulers[realms[b]!.rulers.length - 1]!.event],
                { a: realms[a]!.name, b: realms[b]!.name, foe: realms[foe]!.name, rulerA: rulerName(ruler[a]!), rulerB: rulerName(ruler[b]!) },
              );
              alliances.set(key, ev);
            }
          }
        }
      }
      for (const g of grudges) g.weight *= 0.96;
      for (let i = grudges.length - 1; i >= 0; i--) if (grudges[i]!.weight < 0.05) grudges.splice(i, 1);
    }

    // War: declarations between neighbours who dislike each other.
    {
      const r = rng.fork('war', year);
      for (let a = 0; a < realms.length; a++) {
        for (let b = a + 1; b < realms.length; b++) {
          if (!realmAlive[a] || !realmAlive[b]) continue;
          const key = pairKey(a, b);
          if (wars.has(key) || alliances.has(key) || (truce.get(key) ?? -1) > year || !(border.get(key) ?? 0)) continue;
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
          // The ruler's nature tips the scales.
          const mood =
            (hasTrait(att, 'warlike') ? 1.8 : 1) *
            (hasTrait(att, 'ambitious') ? 1.4 : 1) *
            (hasTrait(att, 'cruel') ? 1.2 : 1) *
            (hasTrait(att, 'cautious') ? 0.5 : 1) *
            (hasTrait(att, 'weak') ? 0.6 : 1) *
            (hasTrait(att, 'just') ? 0.8 : 1) *
            ((shaken.get(def)?.until ?? -1) >= year ? 1.8 : 1);
          if (!r.chance(0.15 * aggr * odds * (-rel) * weary * mood)) continue;
          if (!allowed('war.declared', year, [att, def])) continue;

          // Why: revenge for a wrong, a town to take back, a disputed border town,
          // hunger after a famine, or the ruler's own appetite.
          const causes: number[] = [];
          let reason = 'ambition';
          let about = '';
          const grudge = grudges
            .filter((g) => g.holder === att && g.against === def && g.weight >= 0.25)
            .sort((x, y) => y.weight - x.weight || x.event - y.event)[0];
          const lost = aliveIn(def).find((t) => settlements[t]!.owners.some((o) => o.realm === att));
          // The day it slipped from the attacker's hands: a conquest, a civil war or a rising.
          let lostEvent = -1;
          if (lost !== undefined) {
            const owners = settlements[lost]!.owners;
            lostEvent = owners[owners.map((o) => o.realm).lastIndexOf(att) + 1]?.event ?? -1;
          }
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
          if (grudge) {
            causes.push(grudge.event);
            reason = 'revenge';
            about = grudge.about;
          } else if (lost !== undefined && lostEvent >= 0) {
            causes.push(lostEvent);
            reason = 'reclaim';
            about = settlements[lost]!.name;
          } else if ((shaken.get(def)?.until ?? -1) >= year) {
            causes.push(shaken.get(def)!.event);
            reason = 'weakness';
            about = settlements[capitalOf(def)]!.name;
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
          if (reason === 'ambition') {
            // No wrong to right: the war is the ruler's doing.
            causes.push(realms[att]!.rulers[realms[att]!.rulers.length - 1]!.event);
            about = rulerName(ruler[att]!);
          }
          const declared = record(
            'war.declared',
            year,
            [
              { role: 'attacker', ref: { kind: 'realm', id: att } },
              { role: 'defender', ref: { kind: 'realm', id: def } },
              { role: 'ruler', ref: { kind: 'figure', id: ruler[att]! } },
            ],
            causes,
            { attacker: realms[att]!.name, defender: realms[def]!.name, reason, about, pop: Math.round(sAtt + sDef) * 10 },
          );
          wars.set(key, { attacker: att, defender: def, start: year, declared, exhaustion: [0, 0], gains: 0 });

          // Allies of the defender honour their oath.
          for (const [akey, aev] of [...alliances]) {
            const [x, y] = akey.split(',').map(Number) as [number, number];
            const ally = x === def ? y : y === def ? x : -1;
            if (ally < 0 || !realmAlive[ally] || ally === att || wars.has(pairKey(ally, att)) || alliances.has(pairKey(ally, att))) continue;
            if (!allowed('war.declared', year, [att, ally])) continue;
            if (!r.chance(0.7)) continue;
            const joined = record(
              'war.joined',
              year,
              [
                { role: 'ally', ref: { kind: 'realm', id: ally } },
                { role: 'attacker', ref: { kind: 'realm', id: att } },
                { role: 'defender', ref: { kind: 'realm', id: def } },
              ],
              [declared, aev],
              { ally: realms[ally]!.name, attacker: realms[att]!.name, defender: realms[def]!.name },
            );
            wars.set(pairKey(ally, att), { attacker: att, defender: ally, start: year, declared: joined, exhaustion: [0, 0], gains: 0 });
          }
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
        const army = levy(att, T.cell) * (1 - 0.6 * exA) * r.range(0.6, 1.4);
        // Defenders fight best in the country they know: elves in their woods, dwarves in their halls.
        const home = (0.8 + 0.7 * habitat(world, raceD, T.cell)) * (RACES[raceD].delver ? 1.5 : 1);
        const walls = (1 + 0.6 * sites.factors.defensible[T.cell]! + 0.2 * strong(target)) * home;
        // A people down to its last towns fights for its life.
        let left = 0;
        for (let x = 0; x < realms.length && left <= 2; x++) if (realmAlive[x] && raceOfRealm(x) === raceD) left += aliveIn(x).length;
        const lastStand = left <= 2 ? 1.6 : 1;
        const risen = realms[def]!;
        const fervour = risen.parent >= 0 && risen.culture !== realms[risen.parent]!.culture && year - risen.founded < FERVOUR_YEARS ? 1.8 : 1;
        const garrison = lastStand * fervour * (folk[target]! * 0.15 * RACES[raceD].temperament.martial * mightOf(raceD) + 0.25 * levy(def, T.cell)) * walls * r.range(0.6, 1.4);
        const won = army > garrison;
        // The loser bleeds more; losses scale with the smaller force that actually met.
        const met = Math.min(army, garrison);
        const attLoss = Math.round(met * (won ? r.range(0.15, 0.35) : r.range(0.4, 0.7)));
        const defLoss = Math.round(met * (won ? r.range(0.4, 0.8) : r.range(0.15, 0.3)));
        // Losses come out of the towns that fought.
        lose(from, attLoss * 0.6);
        lose(target, defLoss * 0.6);
        const i = flip ? 1 : 0;
        war.exhaustion[i] = war.exhaustion[i]! + 0.06 + (won ? 0 : 0.1);
        war.exhaustion[1 - i] = war.exhaustion[1 - i]! + 0.06 + (won ? 0.12 : 0.03);

        // A great battle makes the name of the commander who won it.
        const winner = won ? att : def;
        // The realm's standing commander leads again until age or a new face takes over.
        let general: Figure | null = null;
        if (attLoss + defLoss >= 900) {
          const old = figures[generalOf[winner] ?? -1];
          if (old && old.died === null && year < old.fated && year - old.born < RACES[raceOfRealm(winner)].adult * 3.5) general = old;
          else {
            general = newFigure(winner, 'general', year, -1, r);
            generalOf[winner] = general.id;
          }
        }
        const actors: Actor[] = [
          { role: 'attacker', ref: { kind: 'realm', id: att } },
          { role: 'defender', ref: { kind: 'realm', id: def } },
          { role: 'place', ref: { kind: 'settlement', id: target } },
        ];
        if (general) actors.push({ role: 'general', ref: { kind: 'figure', id: general.id } });
        const battle = record('battle', year, actors, [war.declared], {
          name: `Battle of ${T.name}`,
          attacker: realms[att]!.name,
          defender: realms[def]!.name,
          victor: won ? 'attacker' : 'defender',
          attackerLosses: attLoss,
          defenderLosses: defLoss,
          general: general ? general.name : '',
          pop: Math.round(army + garrison) * 10,
        }, { cell: T.cell, settlement: target });
        if (general && general.event < 0) general.event = battle;
        // A warlike ruler leads from the front, and may fall there.
        const loser = won ? def : att;
        if (hasTrait(loser, 'warlike') && r.chance(0.12)) {
          rulerDies(loser, year, 'battle', [battle], rng.fork('politics', year, loser, 'battle'));
          // A ruler who falls in battle may take a treasure down with them.
          const carried = heldBy('realm', loser);
          if (carried.length && r.chance(0.6)) {
            const cell = events[battle]!.place!.cell;
            moveArtifact(carried[0]!, year, 'field', cell, 'artifact.lost', [{ role: 'realm', ref: { kind: 'realm', id: loser } }], battle, { place: String(events[battle]!.facts.name), how: 'battle' }, cell);
          }
        }

        if (won) {
          const hatred = raceA !== raceD ? 0.15 : 0;
          const small = strong(target) === 0 ? 0.15 : 0;
          const temper = (hasTrait(att, 'cruel') ? 0.2 : 0) - (hasTrait(att, 'just') ? 0.15 : 0);
          const raze = r.chance(0.3 * RACES[raceA].temperament.aggression + hatred + small + temper) && allowed('settlement.razed', year, [att, def]);
          const wasCapital = capitalOf(def) === target;
          let last = battle;
          if (raze) {
            const before = folk[target]!;
            const lived = Math.round(townsfolk[target]!);
            alive[target] = false;
            T.ruined = year;
            folk[target] = 0;
            townsfolk[target] = 0;
            last = record(
              'settlement.razed',
              year,
              [
                { role: 'settlement', ref: { kind: 'settlement', id: target } },
                { role: 'attacker', ref: { kind: 'realm', id: att } },
                { role: 'defender', ref: { kind: 'realm', id: def } },
              ],
              [battle],
              { name: T.name, attacker: realms[att]!.name, defender: realms[def]!.name, pop: lived },
              { cell: T.cell, settlement: target },
            );
            addGrudge(def, att, last, wasCapital ? 1.2 : 0.8, T.name);
            if (wasCapital) seatFalls(def, target, year, last, -1);
            // Survivors flee to found a new home in their own lands.
            const home = aliveIn(def);
            if (home.length && r.chance(0.7)) {
              const nearest = home.reduce((p, q) => (dist(settlements[q]!.cell, T.cell) < dist(settlements[p]!.cell, T.cell) ? q : p));
              trySettle(year, nearest, 'refugees', last, Math.max(60, before * 0.25), r, { fled: T.name });
            }
            war.gains++;
          } else if (allowed('settlement.conquered', year, [att, def])) {
            last = record(
              'settlement.conquered',
              year,
              [
                { role: 'settlement', ref: { kind: 'settlement', id: target } },
                { role: 'attacker', ref: { kind: 'realm', id: att } },
                { role: 'defender', ref: { kind: 'realm', id: def } },
              ],
              [battle],
              { name: T.name, attacker: realms[att]!.name, defender: realms[def]!.name, pop: Math.round(townsfolk[target]!) },
              { cell: T.cell, settlement: target },
            );
            T.owners.push({ year, realm: att, event: last });
            addGrudge(def, att, last, wasCapital ? 0.9 : 0.5, T.name);
            if (wasCapital) seatFalls(def, target, year, last, att);
            if (wasCapital) war.exhaustion[1 - i] = war.exhaustion[1 - i]! + 0.3;
            war.gains++;
          }
          if (!aliveIn(def).length) {
            realmFalls(def, year, last);
            continue;
          }
          if (wasCapital && last !== battle) moveCapital(def, year, last);
        }
        if (war.exhaustion[0] > 0.9 || war.exhaustion[1] > 0.9 || year - war.start > 20) endWar(key, war, year, [battle]);
      }
    }

    // Politics: rulers age and die, now and then at a knife's edge; the crown passes on.
    {
      const count = realms.length;
      for (let realm = 0; realm < count; realm++) {
        if (!realmAlive[realm]) continue;
        const f = figures[ruler[realm]!];
        if (!f || f.died !== null) continue;
        const r = rng.fork('politics', year, realm);
        if (year >= f.fated) rulerDies(realm, year, 'age', [], r);
        else if (year > 0 && r.chance(f.traits.includes('cruel') ? 0.006 : 0.002)) rulerDies(realm, year, 'murder', [], r);
      }
    }

    // Conquered peoples rise against their rulers.
    if (unrest > 0) {
      const count = realms.length;
      for (let realm = 0; realm < count; realm++) if (realmAlive[realm]) uprising(realm, year, rng.fork('unrest', year, realm));
    }

    // Everyone else grows old and dies too, without a crown to pass on.
    for (const f of figures) {
      if (f.died !== null || year < f.fated) continue;
      if (f.realm >= 0 && realmAlive[f.realm] && ruler[f.realm] === f.id) continue;
      f.died = year;
      f.deathCause = 'age';
      record('figure.died', year, [{ role: 'figure', ref: { kind: 'figure', id: f.id } }], [f.event].filter((e) => e >= 0), {
        figure: f.role === 'ruler' ? rulerName(f.id) : f.name,
        role: f.role,
        realm: realms[f.realm]?.name ?? '',
        cause: 'age',
        age: year - f.born,
      });
    }

    // Heroes, villains and beasts; treasures made and found; faith along the roads.
    beasts_(year);
    {
      const r = rng.fork('legends', year);
      if (year > 0 && r.chance(0.04)) makeArtifact(year, r);
      findLost(year, r);
      if (year % TERRITORY_STEP === 0 && year > 0) spreadFaith(year, r);
      if (year % 10 === 0 && year > 0) schisms(year, r);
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
      for (const s of settlements) if (s.founded <= year) {
        s.population.push(alive[s.id] ? Math.round(townsfolk[s.id]!) : 0);
        s.countryside!.push(alive[s.id] ? Math.round(countryside(folk[s.id]!, cap[s.id]!)) : 0);
      }
    }
  }

  computeImportance(events);
  const h: History = {
    years,
    events,
    settlements,
    realms,
    territory: { years: territoryYears, owner: territoryOwner },
    routes,
    interventions,
    figures,
    scars,
    eras: [],
    beasts,
    artifacts,
    faiths,
  };
  h.eras = computeEras(h);
  return h;
}
