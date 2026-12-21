export { Biome } from '../biomes/biomes';
import { BIOME_INFO, type Biome } from '../biomes/biomes';
import { TIER_NAMES, tierOf } from '../history/sim';
import { POP_STEP, type EventType, type HistEvent, type Settlement } from '../history/types';
import { describeEvent } from '../lore/text';
import { RACES, type RaceId, type SiteFactor } from '../peoples/races';
import type { World } from '../world';

/**
 * The one world API (DESIGN.md §12). UI, CLI, exports and later the AI read
 * the world only through this; they never reach into raw tables. Every
 * piece of text it returns carries the id of the event behind it.
 */
export interface WorldApi {
  readonly version: string;
  readonly seed: string;
  readonly years: number;
  readonly cellCount: number;
  readonly size: { widthKm: number; heightKm: number };

  // Cells
  cellCenter(cell: number): [number, number];
  cellArea(cell: number): number;
  isEdgeCell(cell: number): boolean;
  neighbours(cell: number): Uint32Array;
  /** Outline as flat x,y pairs in km (not closed). */
  cellPolygon(cell: number): Float32Array;
  /** Nearest cell to a point in km. */
  cellAt(xKm: number, yKm: number): number;
  cell(cell: number): CellInfo;
  /** Read-only per-cell layers for renderers. */
  layers(): CellLayers;

  // History
  realms(): RealmInfo[];
  /** Realm owning each cell in a year (-1 for none). */
  territoryAt(year: number): Int16Array;
  settlementsAt(year: number): SettlementState[];
  settlementPage(id: number, year: number): SettlementPage;
  event(id: number): EventView;
  /** The key events of a year, widening to nearby years when it is quiet. */
  highlights(year: number, max?: number): EventView[];
  /** Per year, the importance of its biggest event (0..1), for the timeline. */
  timelineSpikes(): Float32Array;
  /** Wars going on in a year. */
  warsAt(year: number): { attacker: number; defender: number; since: number; event: number }[];
  /** Every event at or above an importance, in order. The chronicle. */
  chronicle(minImportance?: number): EventView[];

  summary(): WorldSummary;
}

export interface CellLayers {
  water: Uint8Array;
  biome: Uint8Array;
  elevation: Float32Array;
  river: Uint8Array;
  flow: Float32Array;
  downhill: Int32Array;
}

export interface CellInfo {
  biome: string;
  water: boolean;
  /** Height above sea level in m (0 for water). */
  heightM: number;
  temperatureC: number;
  rainfallMm: number;
  river: boolean;
}

export interface RealmInfo {
  id: number;
  name: string;
  race: RaceId;
  /** Plural race name, e.g. "elves". */
  people: string;
  founded: number;
  fell: number | null;
  capital: number;
}

export interface SettlementState {
  id: number;
  name: string;
  cell: number;
  realm: number;
  race: RaceId;
  population: number;
  tier: 'village' | 'town' | 'city' | 'ruin';
}

export interface EventView {
  id: number;
  year: number;
  type: EventType;
  text: string;
  importance: number;
  cell: number | null;
  settlement: number | null;
  realms: number[];
}

export interface SettlementPage {
  id: number;
  year: number;
  exists: boolean;
  name: string;
  /** English meaning of the name, if it is in a made-up tongue. */
  meaning: string;
  race: RaceId;
  raceName: string;
  founded: number;
  state: SettlementState | null;
  realm: RealmInfo | null;
  /** "Why it's here": the founding event, plus the named reasons. */
  whyHere: { event: EventView; reasons: SiteFactor[] };
  /** Who held it, each change backed by an event. */
  owners: { from: number; realm: RealmInfo; event: EventView }[];
  /** The top events touching this place up to `year`, in time order. */
  keyMoments: EventView[];
  /** Population every few years up to `year`. */
  census: { year: number; population: number }[];
}

export interface WorldSummary {
  version: string;
  seed: string;
  cells: number;
  sizeKm: [number, number];
  meanCellAreaKm2: number;
  meanNeighbours: number;
  landShare: number;
  realms: number;
  settlements: number;
  events: number;
  timingsMs: Record<string, number>;
}

export function worldApi(world: World): WorldApi {
  const m = world.mesh;
  const h = world.history;
  const cultures = world.peoples.cultures;
  const raceOf = (s: Settlement): RaceId => cultures[s.culture]!.race;

  // Indexes built once.
  const eventsBySettlement = new Map<number, HistEvent[]>();
  const add = (sid: number, e: HistEvent) => {
    const list = eventsBySettlement.get(sid) ?? [];
    if (!list.includes(e)) list.push(e);
    eventsBySettlement.set(sid, list);
  };
  for (const e of h.events) {
    if (e.place?.settlement !== undefined) add(e.place.settlement, e);
    for (const a of e.actors) if (a.ref.kind === 'settlement') add(a.ref.id, e);
  }
  const eventsByYear: HistEvent[][] = Array.from({ length: h.years }, () => []);
  for (const e of h.events) eventsByYear[e.year]?.push(e);

  // A coarse grid for fast point lookup.
  const GRID = 64;
  const gw = m.widthKm / GRID;
  const gh = m.heightKm / GRID;
  const grid: number[][] = Array.from({ length: GRID * GRID }, () => []);
  for (let i = 0; i < m.count; i++) {
    const gx = Math.min(GRID - 1, Math.floor(m.x[i]! / gw));
    const gy = Math.min(GRID - 1, Math.floor(m.y[i]! / gh));
    grid[gy * GRID + gx]!.push(i);
  }

  const realmInfo = (id: number): RealmInfo => {
    const r = h.realms[id]!;
    const race = cultures[r.culture]!.race;
    return { id, name: r.name, race, people: RACES[race].plural, founded: r.founded, fell: r.fell, capital: r.capital };
  };

  const view = (e: HistEvent): EventView => ({
    id: e.id,
    year: e.year,
    type: e.type,
    text: describeEvent(e),
    importance: e.importance,
    cell: e.place?.cell ?? null,
    settlement: e.place?.settlement ?? null,
    realms: e.actors.filter((a) => a.ref.kind === 'realm').map((a) => a.ref.id),
  });

  const ownerAt = (s: Settlement, year: number) => {
    let realm = s.owners[0]!.realm;
    for (const o of s.owners) if (o.year <= year) realm = o.realm;
    return realm;
  };

  const popAt = (s: Settlement, year: number) => {
    // Founded after the last census: use the founders' number from the founding event.
    if (!s.population.length) return Number(h.events[s.foundingEvent]!.facts.pop ?? 0);
    const first = Math.ceil(s.founded / POP_STEP) * POP_STEP;
    const i = Math.floor((year - first) / POP_STEP);
    return s.population[Math.max(0, Math.min(s.population.length - 1, i))]!;
  };

  const stateAt = (s: Settlement, year: number): SettlementState | null => {
    if (s.founded > year) return null;
    const ruined = s.ruined !== null && s.ruined <= year;
    const population = ruined ? 0 : popAt(s, year);
    return {
      id: s.id,
      name: s.name,
      cell: s.cell,
      realm: ownerAt(s, year),
      race: raceOf(s),
      population,
      tier: ruined ? 'ruin' : TIER_NAMES[tierOf(population)],
    };
  };

  // Wars as intervals, from declaration to peace or a realm's fall.
  const wars: { attacker: number; defender: number; since: number; until: number; event: number }[] = [];
  for (const e of h.events) {
    if (e.type !== 'war.declared') continue;
    const att = e.actors.find((a) => a.role === 'attacker')!.ref.id;
    const def = e.actors.find((a) => a.role === 'defender')!.ref.id;
    let until = h.years;
    for (const p of h.events) {
      if (p.id <= e.id) continue;
      if (p.type === 'peace' && p.causes.includes(e.id)) until = Math.min(until, p.year);
      if (p.type === 'realm.fell' && (p.actors[0]!.ref.id === att || p.actors[0]!.ref.id === def)) until = Math.min(until, p.year);
    }
    wars.push({ attacker: att, defender: def, since: e.year, until, event: e.id });
  }

  return {
    version: world.generatorVersion,
    seed: world.settings.seed,
    years: h.years,
    cellCount: m.count,
    size: { widthKm: m.widthKm, heightKm: m.heightKm },
    cellCenter: (c) => [m.x[c]!, m.y[c]!],
    cellArea: (c) => m.area[c]!,
    isEdgeCell: (c) => m.edge[c] === 1,
    neighbours: (c) => m.nbrIndex.subarray(m.nbrOffset[c]!, m.nbrOffset[c + 1]!),
    cellPolygon: (c) => m.polyXY.subarray(2 * m.polyOffset[c]!, 2 * m.polyOffset[c + 1]!),
    cellAt(px, py) {
      const gx = Math.max(0, Math.min(GRID - 1, Math.floor(px / gw)));
      const gy = Math.max(0, Math.min(GRID - 1, Math.floor(py / gh)));
      let best = 0;
      let bestD = Infinity;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = gx + dx;
          const y = gy + dy;
          if (x < 0 || y < 0 || x >= GRID || y >= GRID) continue;
          for (const i of grid[y * GRID + x]!) {
            const d = (m.x[i]! - px) ** 2 + (m.y[i]! - py) ** 2;
            if (d < bestD) {
              bestD = d;
              best = i;
            }
          }
        }
      }
      return best;
    },
    cell(c) {
      const e = world.elevation.elevation[c]!;
      return {
        biome: BIOME_INFO[world.biome[c] as Biome].name,
        water: world.elevation.water[c] === 1,
        heightM: Math.round(Math.max(0, e) ** 2 * 4500),
        temperatureC: Math.round(world.climate.temperature[c]! * 10) / 10,
        rainfallMm: Math.round(world.climate.rainfall[c]!),
        river: world.rivers.river[c] === 1,
      };
    },
    layers: () => ({
      water: world.elevation.water,
      biome: world.biome,
      elevation: world.elevation.elevation,
      river: world.rivers.river,
      flow: world.rivers.flow,
      downhill: world.rivers.downhill,
    }),

    realms: () => h.realms.map((r) => realmInfo(r.id)),
    territoryAt(year) {
      const ys = h.territory.years;
      let i = 0;
      while (i + 1 < ys.length && ys[i + 1]! <= year) i++;
      return h.territory.owner[i] ?? new Int16Array(m.count).fill(-1);
    },
    settlementsAt(year) {
      const out: SettlementState[] = [];
      for (const s of h.settlements) {
        const st = stateAt(s, year);
        if (st) out.push(st);
      }
      return out;
    },
    settlementPage(id, year) {
      const s = h.settlements[id]!;
      const state = stateAt(s, year);
      const touching = (eventsBySettlement.get(id) ?? []).filter((e) => e.year <= year);
      // Events that happen here outrank ones where the town is only the origin of settlers or a trade partner.
      const weight = (e: HistEvent) => (e.place?.settlement === id ? e.importance : 0.4 * e.importance);
      const key = [...touching]
        .filter((e) => e.id !== s.foundingEvent)
        .sort((a, b) => weight(b) - weight(a) || a.id - b.id)
        .slice(0, 8)
        .sort((a, b) => a.year - b.year || a.id - b.id);
      const owners = s.owners
        .filter((o) => o.year <= year)
        .map((o, i) => {
          const ev =
            i === 0
              ? h.events[s.foundingEvent]!
              : touching.find((e) => e.type === 'settlement.conquered' && e.year === o.year) ?? h.events[s.foundingEvent]!;
          return { from: o.year, realm: realmInfo(o.realm), event: view(ev) };
        });
      const first = Math.ceil(s.founded / POP_STEP) * POP_STEP;
      const census = s.population
        .map((p, i) => ({ year: first + i * POP_STEP, population: p }))
        .filter((c) => c.year <= year);
      return {
        id,
        year,
        exists: state !== null,
        name: s.name,
        meaning: s.meaning,
        race: raceOf(s),
        raceName: RACES[raceOf(s)].name,
        founded: s.founded,
        state,
        realm: state ? realmInfo(state.realm) : null,
        whyHere: { event: view(h.events[s.foundingEvent]!), reasons: s.reasons },
        owners,
        keyMoments: key.map(view),
        census,
      };
    },
    event: (id) => view(h.events[id]!),
    highlights(year, max = 6) {
      for (let w = 0; w <= 10; w++) {
        const found: HistEvent[] = [];
        for (let y = year - w; y <= year + w; y++) found.push(...(eventsByYear[y] ?? []));
        const good = found.filter((e) => e.importance >= 0.15 || e.year === year);
        if (good.length >= 3 || w === 10) {
          return good
            .sort((a, b) => b.importance - a.importance || a.id - b.id)
            .slice(0, max)
            .sort((a, b) => a.year - b.year || a.id - b.id)
            .map(view);
        }
      }
      return [];
    },
    timelineSpikes() {
      const out = new Float32Array(h.years);
      for (const e of h.events) out[e.year] = Math.max(out[e.year]!, e.importance);
      return out;
    },
    warsAt: (year) =>
      wars.filter((w) => w.since <= year && year < w.until).map(({ attacker, defender, since, event }) => ({ attacker, defender, since, event })),
    chronicle: (min = 0.3) => h.events.filter((e) => e.importance >= min).map(view),

    summary() {
      let area = 0;
      let land = 0;
      for (let i = 0; i < m.count; i++) {
        area += m.area[i]!;
        if (!world.elevation.water[i]) land++;
      }
      return {
        version: world.generatorVersion,
        seed: world.settings.seed,
        cells: m.count,
        sizeKm: [m.widthKm, m.heightKm],
        meanCellAreaKm2: area / m.count,
        meanNeighbours: m.nbrIndex.length / m.count,
        landShare: land / m.count,
        realms: h.realms.length,
        settlements: h.settlements.length,
        events: h.events.length,
        timingsMs: { ...world.timings },
      };
    },
  };
}
