export { Biome } from '../biomes/biomes';
export { RegionKind } from '../regions/regions';
import { BIOME_INFO, Biome as BiomeId, type Biome } from '../biomes/biomes';
import { REGION_KIND_NAMES, RegionKind as RegionKindId, type RegionKind } from '../regions/regions';
import { TIER_NAMES, tierOf, type TierName } from '../history/sizes';
import { POP_STEP, type EventType, type HistEvent, type Settlement } from '../history/types';
import { storyteller, type Tale, type TaleLine } from '../lore/tales';
import { tavern, type HookKind } from '../lore/tavern';
import { packWorld } from '../file';
import { describeEvent } from '../lore/text';
import { RACES, type RaceId, type SiteFactor } from '../peoples/races';
import { DEPOSIT_NAMES, type Deposit, type StrategicKind } from '../resources/resources';
import { Boundary, BOUNDARY_NAMES } from '../tectonics/tectonics';
import { GOVERNMENT_NAMES, title } from '../history/figures';
import { buffersIn } from '../util/buffers';
import type { Settings } from '../settings';
import type { World } from '../world';

/**
 * The one world API (DESIGN.md §12). UI, CLI, exports and later the AI read
 * the world only through this; they never reach into raw tables. Every
 * piece of text it returns carries the id of the event behind it.
 */
export interface WorldApi {
  readonly version: string;
  readonly seed: string;
  /** What it was made with. */
  readonly settings: Settings;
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

  // Regions and routes (M2)
  /** Named forests, ranges, hills, deserts, plains, seas and lakes. */
  regions(): RegionInfo[];
  regionPage(id: number, year: number): RegionPage;
  /** Realms and the people in them (M4). */
  realmPage(id: number, year: number): RealmPage;
  figure(id: number): FigureView;
  figurePage(id: number): FigurePage;
  /** Who ruled a realm in a year. */
  rulerAt(realm: number, year: number): FigureView | null;
  /** Plates, volcanoes and strategic sites: the geology record (M3). */
  geology(): GeologyView;
  /** Trade paths in use in a year: roads, tracks and sea routes. */
  routesAt(year: number): RouteView[];
  /** The fiercest battlefields up to a year, for map markers. */
  battlefieldsAt(year: number, max?: number): EventView[];
  /** Ages of history, for the timeline bands and the History page (M4). */
  eras(): EraView[];
  /** One age: its great events, its people, and what it came to in numbers. */
  eraPage(id: number): EraPage;
  /** One event with what led to it and what came of it. */
  eventPage(id: number): EventPage;
  /** Land marked by disasters and still marked in a year: ash, burnt woods, craters. */
  scarsAt(year: number): ScarView[];
  /** The world's history as a book: ages with their great events, notable people, great disasters. */
  historyBook(): HistoryBook;
  /** Beasts, treasures and faiths (M4 part 3). */
  beast(id: number): BeastView;
  beastPage(id: number): BeastPage;
  artifact(id: number, year?: number): ArtifactView;
  artifactPage(id: number): ArtifactPage;
  faith(id: number): FaithView;
  /** Beasts in their lairs in a year, for the map. */
  beastsAt(year: number): BeastView[];

  summary(): WorldSummary;
  /** The whole world as an ungzipped world file (DESIGN.md §7). */
  pack(): Uint8Array<ArrayBuffer>;
}

export interface CellLayers {
  water: Uint8Array;
  biome: Uint8Array;
  elevation: Float32Array;
  river: Uint8Array;
  flow: Float32Array;
  downhill: Int32Array;
  temperature: Float32Array;
  rainfall: Float32Array;
  regionOf: Int32Array;
  /** Geology and air (M3), for the map and debug layers. */
  plateOf: Int16Array;
  /** Boundary kind that shaped each cell (see Boundary). */
  boundary: Uint8Array;
  humidity: Float32Array;
  /** +1 wind blows east, -1 west. */
  wind: Int8Array;
  /** Deposit id per cell, 0 for none. */
  deposit: Uint8Array;
  /** 1 lake basin, 2 salt flat. */
  basin: Uint8Array;
}

export interface PlateInfo {
  id: number;
  continental: boolean;
  /** Drift direction (radians, 0 = east) and relative speed 0..1. */
  angle: number;
  speed: number;
}

export interface GeologyView {
  plates: PlateInfo[];
  volcanoes: { cell: number; kind: 'arc' | 'hotspot' | 'rift' }[];
  sites: { cell: number; kind: StrategicKind }[];
}

/** What the ground of a region is made of, read from the geology record. */
export interface RegionGeology {
  /** One sentence, e.g. "Raised where two continents push together." */
  text: string;
  /** The boundary kind behind it ("collision", "rift"...), or "none" for old stable ground. */
  boundary: string;
  volcanoes: number;
  passes: number;
  /** Deposits found inside, most common first. */
  deposits: string[];
}

export interface RegionInfo {
  id: number;
  kind: RegionKind;
  /** "forest", "mountains", "sea"... */
  kindName: string;
  /** Empty for small unnamed pieces. */
  name: string;
  meaning: string;
  cells: number;
  areaKm2: number;
  labelCell: number;
  /** Main axis in radians (0 = east) and its length in km. */
  angle: number;
  lengthKm: number;
}

export interface RegionPage {
  region: RegionInfo;
  /** Who named it: the first realm to hold it (with its founding event), or the nearest people. */
  namedBy: { people: string; realm: RealmInfo | null; year: number | null; event: EventView | null } | null;
  /** Realms holding part of it in the year, biggest share first. */
  holders: { realm: RealmInfo; share: number }[];
  /** Settlements inside it in the year, biggest first. */
  settlements: SettlementState[];
  /** The biggest events that happened inside it up to the year, in time order. */
  keyMoments: EventView[];
  /** Null for open sea. */
  geology: RegionGeology | null;
}

export interface RouteView {
  id: number;
  kind: 'land' | 'sea';
  /** Settlement ids at each end. */
  a: number;
  b: number;
  since: number;
  cells: Int32Array;
  /** The trade.established event behind it. */
  event: number;
}

export interface CellInfo {
  biome: string;
  water: boolean;
  /** Height above sea level in m (0 for water). */
  heightM: number;
  temperatureC: number;
  rainfallMm: number;
  river: boolean;
  /** Ore or salt in the ground here, or ''. */
  deposit: string;
}

export interface RealmInfo {
  id: number;
  name: string;
  race: RaceId;
  /** Plural race name, e.g. "elves". */
  people: string;
  founded: number;
  fell: number | null;
  /** Founding capital. */
  capital: number;
  /** "a hereditary monarchy"... */
  government: string;
}

export interface EraView {
  id: number;
  name: string;
  from: number;
  to: number;
  mood: 'founding' | 'war' | 'peace' | 'ruin' | 'rise' | 'sundering';
  /** The event that began it (null for the first age). */
  event: EventView | null;
}

/** One line of a tale, with the event it rests on (and how many more). */
export interface TaleLineView {
  text: string;
  event: { id: number; year: number; cell: number | null };
  more: number;
}
/** A story told from recorded events, in paragraphs. */
export type TaleView = TaleLineView[][];

export interface EraPage {
  tale: TaleView;
  era: EraView;
  highlights: EventView[];
  /** The people who shaped it, ranked by what they did in it. */
  people: NotableFigure[];
  realmsRose: RealmInfo[];
  realmsFell: RealmInfo[];
  counts: { wars: number; battles: number; disasters: number; founded: number; ruined: number };
}

export interface EventPage {
  event: EventView;
  /** The recorded events that led to it. */
  causes: EventView[];
  /** What it led to, biggest first (at most 12), in time order. */
  effects: EventView[];
}

export interface NotableFigure {
  figure: FigureView;
  deeds: number;
  best: EventView;
}

export interface ScarView {
  kind: 'ash' | 'burnt' | 'crater';
  cells: Int32Array;
  from: number;
  /** 0 when fresh, rising to 1 as it heals (burnt woods regrow); 0 for scars that never heal. */
  healed: number;
  event: number;
}

export interface HistoryBook {
  ages: { era: EraView; highlights: EventView[] }[];
  /** Everyone who did something, ranked by the weight of it. */
  people: NotableFigure[];
  /** Every disaster, greatest first. */
  disasters: EventView[];
  /** Notable things: beasts, treasures and faiths. */
  beasts: BeastView[];
  artifacts: ArtifactView[];
  faiths: FaithView[];
}

export interface BeastView {
  id: number;
  kind: 'dragon' | 'giant' | 'troll' | 'hydra' | 'lich';
  name: string;
  lair: number;
  arrived: number;
  died: number | null;
  /** The hero who slew it. */
  slainBy: FigureView | null;
  /** For a lich: the sorcerer it was. */
  villain: FigureView | null;
  raids: number;
  kills: number;
  event: EventView;
}

export interface BeastPage {
  tale: TaleView;
  beast: BeastView;
  deeds: EventView[];
  /** Treasures in its hoard now (or left in its lair). */
  hoard: ArtifactView[];
}

export interface ArtifactView {
  id: number;
  name: string;
  kind: string;
  made: number;
  maker: FigureView;
  /** Where it is in the year asked: "held by the Kingdom of X", "lost in the ruins of Y". */
  where: string;
  /** Lost: a treasure hook for a DM. */
  lost: boolean;
  event: EventView;
}

export interface ArtifactPage {
  tale: TaleView;
  artifact: ArtifactView;
  /** Every change of hands, in order. */
  story: EventView[];
}

export interface FaithView {
  id: number;
  name: string;
  deity: string;
  domain: string;
  founded: number;
  parent: { id: number; name: string } | null;
  /** Temples at the end of history. */
  temples: number;
  event: EventView;
}

export interface FigureView {
  id: number;
  /** "Queen Maud the Just" */
  fullName: string;
  name: string;
  title: string;
  epithet: string;
  role: 'ruler' | 'claimant' | 'general' | 'hero' | 'artisan' | 'villain';
  realm: number;
  people: string;
  born: number;
  died: number | null;
  deathCause: string;
  traits: string[];
  /** The event that brought them into the story. */
  event: EventView | null;
}

export interface FigurePage {
  tale: TaleView;
  figure: FigureView;
  parent: FigureView | null;
  /** Every event they took part in, in time order. */
  deeds: EventView[];
}

export interface RealmPage {
  tale: TaleView;
  realm: RealmInfo;
  year: number;
  /** Whether it exists in the year. */
  exists: boolean;
  /** Seat in the year, with the event that made it the seat. */
  capital: { settlement: SettlementState; event: EventView | null } | null;
  ruler: { figure: FigureView; since: number; event: EventView } | null;
  /** Every ruler up to the year. */
  rulers: { figure: FigureView; from: number; to: number | null; event: EventView }[];
  /** The realm it broke away from, with the civil war. */
  parent: { realm: RealmInfo; event: EventView } | null;
  towns: number;
  /** How many settlements it has of each size, biggest first. */
  tiers: { tier: TierName; count: number }[];
  /** Everyone in the realm, in its settlements and in the country round them. */
  population: number;
  /** How many of them live in the country; null in a world saved before they were counted. */
  countryside: number | null;
  wars: { enemy: RealmInfo; since: number; event: EventView }[];
  allies: { realm: RealmInfo; event: EventView }[];
  /** The biggest moments in its story up to the year. */
  keyMoments: EventView[];
  /** The faith of its seat's temple. */
  faith: FaithView | null;
  /** Treasures it holds in the year. */
  treasures: ArtifactView[];
}

export interface SettlementState {
  id: number;
  name: string;
  cell: number;
  realm: number;
  race: RaceId;
  /** People in the settlement itself. */
  population: number;
  /** People on the farms and in the villages round it; null in a world saved before they were counted. */
  countryside: number | null;
  tier: TierName | 'ruin';
  /** Seat of a realm in this year. */
  capital: boolean;
  /** On the sea coast. */
  port: boolean;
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
  /** People in it: rulers, claimants, generals. */
  figures: number[];
  beasts: number[];
  artifacts: number[];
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
  /** Its temple in the year, if it has one. */
  temple: { faith: FaithView; since: number; event: EventView } | null;
  /** People who made history here, up to the year, each with the biggest thing they did here. */
  people: { figure: FigureView; event: EventView }[];
  /** Where to drink, oldest first. Empty for ruins and places too small or too new. */
  inns: InnView[];
  /** Loose ends nearby that a party could pull on. */
  hooks: HookView[];
  /** The ruin as a place to explore, if it lies in ruins in the year. */
  dungeon: DungeonView | null;
  /** What ended it, if it lies in ruins in the year. */
  ruined: { year: number; event: EventView; causes: EventView[]; peak: number } | null;
}

/**
 * An inn (M5). `namedFor`, `memory` and `rumours` are true and carry their
 * events; the keeper, the food and the price are made up for the table, and
 * always the same for the same inn.
 */
export interface InnView {
  id: string;
  name: string;
  opened: number;
  namedFor: TaleLineView;
  keeper: { name: string; since: number; habit: string };
  memory: TaleLineView | null;
  /** 1 poor, 2 modest, 3 comfortable, 4 fine. */
  quality: number;
  qualityName: string;
  price: string;
  fare: string;
  rumours: TaleLineView[];
}

export interface HookView {
  kind: HookKind;
  title: string;
  because: TaleLineView;
  /** What a party could do about it: a suggestion. */
  goal: string;
  /** "140 km to the north-east", "here" or "close to home". */
  where: string;
  cell: number;
}

export interface DungeonView {
  story: TaleLineView[];
  /** How that people build: a suggestion. */
  look: string;
  places: { name: string; line: TaleLineView }[];
  treasures: { artifact: number; line: TaleLineView }[];
  taken: TaleLineView[];
  /** A great beast on record as lairing here. */
  master: { beast: number; line: TaleLineView } | null;
  /** What may have moved in: a suggestion. */
  tenants: string;
  size: number;
  sizeName: string;
  nearest: { settlement: SettlementState; where: string } | null;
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
  figures: number;
  beasts: number;
  artifacts: number;
  eras: number;
  events: number;
  timingsMs: Record<string, number>;
  /** Roughly how much memory the world takes, in bytes: the map's number tables, and the history's records. */
  memory: { map: number; records: number };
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
    return {
      id,
      name: r.name,
      race,
      people: RACES[race].plural,
      founded: r.founded,
      fell: r.fell,
      capital: r.capital,
      government: GOVERNMENT_NAMES[r.government],
    };
  };
  const capitalAt = (realm: number, year: number) => {
    const caps = h.realms[realm]!.capitals;
    let c = caps[0];
    for (const x of caps) if (x.year <= year) c = x;
    return c;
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
    figures: e.actors.filter((a) => a.ref.kind === 'figure').map((a) => a.ref.id),
    beasts: e.actors.filter((a) => a.ref.kind === 'beast').map((a) => a.ref.id),
    artifacts: e.actors.filter((a) => a.ref.kind === 'artifact').map((a) => a.ref.id),
  });

  const ownerAt = (s: Settlement, year: number) => {
    let realm = s.owners[0]!.realm;
    for (const o of s.owners) if (o.year <= year) realm = o.realm;
    return realm;
  };

  /** What a census counted for the year; null if there has been none yet. */
  const censusAt = (s: Settlement, counted: number[], year: number) => {
    if (!counted.length) return null;
    const first = Math.ceil(s.founded / POP_STEP) * POP_STEP;
    const i = Math.floor((year - first) / POP_STEP);
    return counted[Math.max(0, Math.min(counted.length - 1, i))]!;
  };
  // Founded after the last census: use the founders' number from the founding event.
  const popAt = (s: Settlement, year: number) => censusAt(s, s.population, year) ?? Number(h.events[s.foundingEvent]!.facts.pop ?? 0);

  const coastal = (c: number) => {
    for (let k = m.nbrOffset[c]!; k < m.nbrOffset[c + 1]!; k++) if (world.biome[m.nbrIndex[k]!] === BiomeId.Ocean) return true;
    return false;
  };

  const stateAt = (s: Settlement, year: number): SettlementState | null => {
    if (s.founded > year) return null;
    const ruined = s.ruined !== null && s.ruined <= year;
    const population = ruined ? 0 : popAt(s, year);
    const realm = ownerAt(s, year);
    const r = h.realms[realm]!;
    return {
      id: s.id,
      name: s.name,
      cell: s.cell,
      realm,
      race: raceOf(s),
      population,
      countryside: !s.countryside ? null : ruined ? 0 : (censusAt(s, s.countryside, year) ?? 0),
      tier: ruined ? 'ruin' : TIER_NAMES[tierOf(population)]!,
      capital: !ruined && capitalAt(realm, year)?.settlement === s.id && (r.fell === null || r.fell > year),
      port: coastal(s.cell),
    };
  };

  const regionsOf = world.regions;
  const regionInfo = (id: number): RegionInfo => {
    const r = regionsOf.regions[id]!;
    return {
      id,
      kind: r.kind,
      kindName: REGION_KIND_NAMES[r.kind],
      name: r.name,
      meaning: r.meaning,
      cells: r.cells,
      areaKm2: r.areaKm2,
      labelCell: r.labelCell,
      angle: r.angle,
      lengthKm: r.lengthKm,
    };
  };
  const allRegions = regionsOf.regions.map((r) => regionInfo(r.id));

  // Geology per region, from the tectonics record (DESIGN.md §4.2): the boundary
  // that shaped most of its cells, its volcanoes, passes and deposits.
  const regionGeology = (id: number): RegionGeology | null => {
    const r = regionsOf.regions[id]!;
    if (r.kind === RegionKindId.Sea) return null;
    const byBoundary = new Map<number, number>();
    const byDeposit = new Map<number, number>();
    let saltBasin = 0;
    for (let c = 0; c < m.count; c++) {
      if (regionsOf.regionOf[c] !== id) continue;
      const b = world.tectonics.boundary[c]!;
      byBoundary.set(b, (byBoundary.get(b) ?? 0) + 1);
      const d = world.resources.deposit[c]!;
      if (d) byDeposit.set(d, (byDeposit.get(d) ?? 0) + 1);
      if (world.elevation.basin[c] === 2) saltBasin++;
    }
    const top = [...byBoundary].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    // A plate edge counts if it shaped at least a third of the region.
    const edge = top.find(([b, k]) => b !== Boundary.None && k >= r.cells / 3);
    const kind = (edge?.[0] ?? Boundary.None) as Boundary;
    const volcanoes = world.tectonics.volcanoes.filter((v) => regionsOf.regionOf[v.cell] === id).length;
    const passes = world.resources.sites.filter((s) => s.kind === 'pass' && regionsOf.regionOf[s.cell] === id).length;
    const deposits = [...byDeposit].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([d]) => DEPOSIT_NAMES[d as Deposit]);
    const high = r.kind === RegionKindId.Mountains || r.kind === RegionKindId.Hills;
    let text: string;
    if (r.kind === RegionKindId.SaltFlat || saltBasin > r.cells / 2) text = 'A dry basin with no outlet: the water that runs in only leaves by drying, and the salt stays behind.';
    else if (r.kind === RegionKindId.Lake && kind === Boundary.Rift) text = 'A long lake in a rift, where the land is pulling apart.';
    else if (r.kind === RegionKindId.Lake) text = 'Fills a hollow in the land until it spills over its lowest lip.';
    else
      text = {
        [Boundary.None]: high ? 'Old, worn heights on stable ground, far from any plate edge.' : 'Old, stable ground, far from any plate edge.',
        [Boundary.Collision]: high ? 'Raised where two continents push into each other.' : 'Crumpled ground beside a range where two continents push together.',
        [Boundary.Subduction]: high ? 'Raised where the sea floor dives under the land.' : 'Lies above a coast where the sea floor dives under the land.',
        [Boundary.Trench]: 'Lies over a deep trench where the sea floor dives under the land.',
        [Boundary.IslandArc]: 'Built by volcanoes where two plates of sea floor meet.',
        [Boundary.Rift]: 'Sinks where the land is slowly pulling apart.',
        [Boundary.Ridge]: 'Rides a ridge where new sea floor is made.',
        [Boundary.Fault]: high ? 'Broken heights where two plates grind past each other.' : 'Faulted ground where two plates grind past each other.',
      }[kind];
    return { text, boundary: BOUNDARY_NAMES[kind], volcanoes, passes, deposits };
  };
  const realmFounding = new Map<number, number>();
  for (const e of h.events) if (e.type === 'realm.founded') realmFounding.set(e.actors[0]!.ref.id, e.id);

  // Wars as intervals, from declaration to peace or a realm's fall.
  const wars: { attacker: number; defender: number; since: number; until: number; event: number }[] = [];
  for (const e of h.events) {
    if (e.type !== 'war.declared' && e.type !== 'war.joined') continue;
    const att = e.actors.find((a) => a.role === 'attacker')!.ref.id;
    // An ally that joins fights the attacker in its own war.
    const def = e.actors.find((a) => a.role === (e.type === 'war.joined' ? 'ally' : 'defender'))!.ref.id;
    let until = h.years;
    for (const p of h.events) {
      if (p.id <= e.id) continue;
      if (p.type === 'peace' && p.causes.includes(e.id)) until = Math.min(until, p.year);
      if (p.type === 'realm.fell' && (p.actors[0]!.ref.id === att || p.actors[0]!.ref.id === def)) until = Math.min(until, p.year);
    }
    wars.push({ attacker: att, defender: def, since: e.year, until, event: e.id });
  }

  // Alliances as intervals, from oath to its end or a realm's fall.
  const allianceSpans: { a: number; b: number; since: number; until: number; event: number }[] = [];
  for (const e of h.events) {
    if (e.type !== 'alliance.formed') continue;
    const [a, b] = e.actors.filter((x) => x.role === 'ally').map((x) => x.ref.id) as [number, number];
    let until = h.years;
    for (const p of h.events) {
      if (p.id <= e.id) continue;
      if (p.type === 'alliance.ended' && p.causes.includes(e.id)) until = Math.min(until, p.year);
      if (p.type === 'realm.fell' && (p.actors[0]!.ref.id === a || p.actors[0]!.ref.id === b)) until = Math.min(until, p.year);
    }
    allianceSpans.push({ a, b, since: e.year, until, event: e.id });
  }

  // People.
  const holderAt = (a: number, year: number) => {
    let cur: (typeof h.artifacts)[number]['holders'][number] | null = null;
    for (const x of h.artifacts[a]!.holders) if (x.year <= year) cur = x;
    return cur;
  };
  const eventsByBeast = new Map<number, HistEvent[]>();
  const eventsByArtifact = new Map<number, HistEvent[]>();
  for (const e of h.events) {
    for (const a of e.actors) {
      const map = a.ref.kind === 'beast' ? eventsByBeast : a.ref.kind === 'artifact' ? eventsByArtifact : null;
      if (!map) continue;
      const list = map.get(a.ref.id) ?? [];
      if (list[list.length - 1] !== e) list.push(e);
      map.set(a.ref.id, list);
    }
  }
  const beastView = (id: number): BeastView => {
    const b = h.beasts[id]!;
    const raids = (eventsByBeast.get(id) ?? []).filter((e) => e.type === 'beast.raid');
    return {
      id,
      kind: b.kind,
      name: b.name,
      lair: b.lair,
      arrived: b.arrived,
      died: b.died,
      slainBy: b.slainBy >= 0 ? figureView(b.slainBy) : null,
      villain: b.villain >= 0 ? figureView(b.villain) : null,
      raids: raids.length,
      kills: raids.reduce((a, e) => a + Number(e.facts.deaths ?? 0), 0),
      event: view(h.events[b.event]!),
    };
  };
  const artifactView = (id: number, year = h.years - 1): ArtifactView => {
    const a = h.artifacts[id]!;
    const hd = holderAt(id, year);
    let where = '';
    if (!hd) return { id, name: a.name, kind: a.kind, made: a.made, maker: figureView(a.maker), where: `not yet made (made in ${a.made})`, lost: false, event: view(h.events[a.event]!) };
    if (hd.kind === 'realm') where = `held by the ${h.realms[hd.id]!.name}`;
    else if (hd.kind === 'beast') where = `in the hoard of ${h.beasts[hd.id]!.name}`;
    else if (hd.kind === 'lair') where = `lost in the lair of ${h.beasts[hd.id]!.name}`;
    else if (hd.kind === 'field') where = `lost on the field at the ${String(h.events[hd.event]!.facts.place)}`;
    else where = `lost in the ruins of ${h.settlements[hd.id]!.name}`;
    return { id, name: a.name, kind: a.kind, made: a.made, maker: figureView(a.maker), where, lost: hd.kind !== 'realm' && hd.kind !== 'beast', event: view(h.events[a.event]!) };
  };
  const faithView = (id: number): FaithView => {
    const f = h.faiths[id]!;
    let temples = 0;
    for (const s of h.settlements) if (s.ruined === null && s.temple.at(-1)?.faith === id) temples++;
    return {
      id,
      name: f.name,
      deity: f.deity,
      domain: f.domain,
      founded: f.founded,
      parent: f.parent >= 0 ? { id: f.parent, name: h.faiths[f.parent]!.name } : null,
      temples,
      event: view(h.events[f.event]!),
    };
  };
  const eraViews = (): EraView[] =>
    (h.eras ?? []).map((e) => ({ id: e.id, name: e.name, from: e.from, to: e.to, mood: e.mood, event: e.event >= 0 ? view(h.events[e.event]!) : null }));
  const eventsByFigure = new Map<number, HistEvent[]>();
  for (const e of h.events) {
    for (const a of e.actors) {
      if (a.ref.kind !== 'figure') continue;
      const list = eventsByFigure.get(a.ref.id) ?? [];
      list.push(e);
      eventsByFigure.set(a.ref.id, list);
    }
  }
  const figureView = (id: number): FigureView => {
    const f = h.figures[id]!;
    const gov = h.realms[f.realm]!.government;
    const t = f.role === 'ruler' || h.realms[f.realm]!.rulers.some((x) => x.figure === id) ? title(gov, f.sex) : f.role === 'general' ? 'General' : f.role === 'artisan' ? 'Master' : '';
    return {
      id,
      fullName: `${t ? t + ' ' : ''}${f.name}${f.epithet ? ' ' + f.epithet : ''}`,
      name: f.name,
      title: t,
      epithet: f.epithet,
      role: f.role,
      realm: f.realm,
      people: RACES[cultures[f.culture]!.race].plural,
      born: f.born,
      died: f.died,
      deathCause: f.deathCause,
      traits: [...f.traits],
      event: f.event >= 0 ? view(h.events[f.event]!) : null,
    };
  };

  // Built on first use: most worlds are looked at on the map before anyone opens a page.
  let teller: ReturnType<typeof storyteller> | null = null;
  const tell = (pick: (t: ReturnType<typeof storyteller>) => Tale): TaleView =>
    pick((teller ??= storyteller(world))).map((p) =>
      p.map(lineView),
    );
  const lineView = (l: TaleLine): TaleLineView => {
    const e = h.events[l.events[0]!]!;
    return { text: l.text, event: { id: e.id, year: e.year, cell: e.place?.cell ?? null }, more: l.events.length - 1 };
  };
  let keeper: ReturnType<typeof tavern> | null = null;
  const inn = () => (keeper ??= tavern(world, wars));
  let mapBytes = -1;

  const DISASTERS = new Set<EventType>(['eruption', 'earthquake', 'tsunami', 'flood', 'plague', 'wildfire', 'winter', 'star.fell']);

  /** The great events of an age, at most two of a kind so it reads as more than a list of foundings. */
  const eraHighlights = (era: { from: number; to: number }, max: number): EventView[] => {
    const perType = new Map<EventType, number>();
    return h.events
      .filter((e) => e.year >= era.from && e.year <= era.to && e.type !== 'figure.died' && e.type !== 'trade.established')
      .sort((a, b) => b.importance - a.importance || a.id - b.id)
      .filter((e) => {
        const k = perType.get(e.type) ?? 0;
        perType.set(e.type, k + 1);
        return k < 2;
      })
      .slice(0, max)
      .sort((a, b) => a.year - b.year || a.id - b.id)
      .map(view);
  };

  /** People ranked by the weight of what they did in a span of years. */
  const notablePeople = (from: number, to: number, max: number, minDeeds = 2): NotableFigure[] =>
    h.figures
      .map((f) => {
        const list = (eventsByFigure.get(f.id) ?? []).filter((e) => e.year >= from && e.year <= to && e.type !== 'figure.died' && e.type !== 'ruler.died');
        // Diminishing returns within a kind of deed, so forty battles don't outweigh a crown and a war.
        const byType = new Map<string, number[]>();
        for (const e of list) byType.set(e.type, [...(byType.get(e.type) ?? []), e.importance]);
        let score = 0;
        for (const v of byType.values()) {
          v.sort((a, b) => b - a);
          score += v[0]! + 0.25 * v.slice(1).reduce((a, b) => a + b, 0);
        }
        const best = list.slice().sort((a, b) => b.importance - a.importance || a.id - b.id)[0];
        return { f, score, list, best };
      })
      .filter((x) => x.best && x.list.length >= minDeeds)
      .sort((a, b) => b.score - a.score || a.f.id - b.f.id)
      .slice(0, max)
      .map((x) => ({ figure: figureView(x.f.id), deeds: x.list.length, best: view(x.best!) }));

  return {
    version: world.generatorVersion,
    seed: world.settings.seed,
    settings: world.settings,
    pack: () => packWorld(world),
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
        deposit: DEPOSIT_NAMES[world.resources.deposit[c]! as Deposit],
      };
    },
    layers: () => ({
      water: world.elevation.water,
      biome: world.biome,
      elevation: world.elevation.elevation,
      river: world.rivers.river,
      flow: world.rivers.flow,
      downhill: world.rivers.downhill,
      temperature: world.climate.temperature,
      rainfall: world.climate.rainfall,
      regionOf: regionsOf.regionOf,
      plateOf: world.tectonics.plateOf,
      boundary: world.tectonics.boundary,
      humidity: world.climate.humidity,
      wind: world.climate.wind,
      deposit: world.resources.deposit,
      basin: world.elevation.basin,
    }),
    geology: () => ({
      plates: world.tectonics.plates.map((p) => ({
        id: p.id,
        continental: p.continental,
        angle: Math.atan2(p.dy, p.dx),
        speed: Math.hypot(p.dx, p.dy),
      })),
      volcanoes: world.tectonics.volcanoes.map((v) => ({ ...v })),
      sites: world.resources.sites.map((s) => ({ ...s })),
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
        .map((o) => ({ from: o.year, realm: realmInfo(o.realm), event: view(h.events[o.event >= 0 ? o.event : s.foundingEvent]!) }));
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
        people: (() => {
          const best = new Map<number, HistEvent>();
          for (const e of touching) {
            // Dying is not a deed.
            if (e.type === 'figure.died' || e.type === 'ruler.died' || e.place?.settlement !== id) continue;
            for (const a of e.actors) if (a.ref.kind === 'figure' && (best.get(a.ref.id)?.importance ?? -1) < e.importance) best.set(a.ref.id, e);
          }
          return [...best]
            .sort((a, b) => b[1].importance - a[1].importance || a[0] - b[0])
            .slice(0, 5)
            .sort((a, b) => a[1].year - b[1].year || a[0] - b[0])
            .map(([f, e]) => ({ figure: figureView(f), event: view(e) }));
        })(),
        inns: inn().inns(id, year).map((x) => ({
          ...x,
          keeper: { name: x.keeper.name, since: x.keeper.since, habit: x.keeper.habit },
          namedFor: lineView(x.namedFor),
          memory: x.memory && lineView(x.memory),
          rumours: x.rumours.map(lineView),
        })),
        hooks: inn().hooks(id, year).map((x) => ({ ...x, because: lineView(x.because) })),
        dungeon: (() => {
          const d = inn().dungeon(id, year);
          return (
            d && {
              ...d,
              story: d.story.map(lineView),
              places: d.places.map((p) => ({ name: p.name, line: lineView(p.line) })),
              treasures: d.treasures.map((t) => ({ artifact: t.artifact, line: lineView(t.line) })),
              taken: d.taken.map(lineView),
              master: d.master && { beast: d.master.beast, line: lineView(d.master.line) },
              nearest: d.nearest && { settlement: stateAt(h.settlements[d.nearest.settlement]!, year)!, where: d.nearest.where },
            }
          );
        })(),
        ruined: (() => {
          if (s.ruined === null || s.ruined > year) return null;
          const end = touching.filter((e) => (e.type === 'settlement.razed' || e.type === 'settlement.destroyed') && e.place?.settlement === id).at(-1);
          if (!end) return null;
          return {
            year: s.ruined,
            event: view(end),
            causes: end.causes.filter((c) => c >= 0).map((c) => view(h.events[c]!)),
            peak: Math.max(Number(end.facts.pop ?? 0), ...census.map((c) => c.population)),
          };
        })(),
        temple: (() => {
          const t = s.temple.filter((x) => x.year <= year).at(-1);
          return t && state && state.tier !== 'ruin' ? { faith: faithView(t.faith), since: t.year, event: view(h.events[t.event]!) } : null;
        })(),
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

    regions: () => allRegions,
    figure: (id) => figureView(id),
    figurePage(id) {
      const f = h.figures[id]!;
      return {
        tale: tell((t) => t.figureTale(id)),
        figure: figureView(id),
        parent: f.parent >= 0 ? figureView(f.parent) : null,
        deeds: (eventsByFigure.get(id) ?? []).slice().sort((a, b) => a.year - b.year || a.id - b.id).map(view),
      };
    },
    rulerAt(realm, year) {
      const list = h.realms[realm]!.rulers;
      let cur: number | null = null;
      for (const r of list) if (r.from <= year) cur = r.figure;
      if (cur === null) return null;
      const f = h.figures[cur]!;
      return f.died !== null && f.died < year ? null : figureView(cur);
    },
    realmPage(id, year) {
      const r = h.realms[id]!;
      const exists = r.founded <= year && (r.fell === null || r.fell > year);
      const states = this.settlementsAt(year).filter((s) => s.realm === id && s.tier !== 'ruin');
      const cap = capitalAt(id, year);
      const capState = cap ? states.find((s) => s.id === cap.settlement) : undefined;
      const rulers = r.rulers
        .filter((x) => x.from <= year)
        .map((x, i, all) => {
          const f = h.figures[x.figure]!;
          const next = all[i + 1];
          return { figure: figureView(x.figure), from: x.from, to: next ? next.from : f.died, event: view(h.events[x.event]!) };
        });
      const last = rulers[rulers.length - 1];
      const ruler = exists && last && (last.to === null || last.to > year) ? { figure: last.figure, since: last.from, event: last.event } : null;
      const parentEv = r.parent >= 0 ? h.events[r.foundingEvent] : undefined;
      const warsNow = wars
        .filter((w) => (w.attacker === id || w.defender === id) && w.since <= year && w.until > year)
        .map((w) => ({ enemy: realmInfo(w.attacker === id ? w.defender : w.attacker), since: w.since, event: view(h.events[w.event]!) }));
      const allies = allianceSpans
        .filter((x) => (x.a === id || x.b === id) && x.since <= year && x.until > year)
        .map((x) => ({ realm: realmInfo(x.a === id ? x.b : x.a), event: view(h.events[x.event]!) }));
      const key = h.events
        .filter(
          (e) =>
            e.year <= year &&
            e.type !== 'trade.established' &&
            e.type !== 'settlement.grew' &&
            e.actors.some((a) => a.ref.kind === 'realm' && a.ref.id === id),
        )
        .sort((a, b) => b.importance - a.importance || a.id - b.id)
        .slice(0, 10)
        .sort((a, b) => a.year - b.year || a.id - b.id)
        .map(view);
      return {
        tale: tell((t) => t.realmTale(id, year)),
        realm: realmInfo(id),
        year,
        exists,
        capital: capState ? { settlement: capState, event: cap!.event >= 0 ? view(h.events[cap!.event]!) : null } : null,
        ruler,
        rulers,
        parent: r.parent >= 0 && parentEv ? { realm: realmInfo(r.parent), event: view(parentEv) } : null,
        towns: states.length,
        tiers: [...TIER_NAMES].reverse().map((tier) => ({ tier, count: states.filter((s) => s.tier === tier).length })).filter((x) => x.count > 0),
        population: states.reduce((a, s) => a + s.population + (s.countryside ?? 0), 0),
        countryside: states.some((s) => s.countryside === null) ? null : states.reduce((a, s) => a + s.countryside!, 0),
        wars: warsNow,
        allies,
        faith: (() => {
          if (!cap) return null;
          const t = h.settlements[cap.settlement]!.temple.filter((x) => x.year <= year).at(-1);
          return t ? faithView(t.faith) : null;
        })(),
        treasures: (h.artifacts ?? [])
          .filter((a) => {
            const hd = holderAt(a.id, year);
            return hd !== null && hd.kind === 'realm' && hd.id === id;
          })
          .map((a) => artifactView(a.id, year)),
        keyMoments: key,
      };
    },
    regionPage(id, year) {
      const r = regionsOf.regions[id]!;
      const owner = this.territoryAt(year);
      const counts = new Map<number, number>();
      for (let c = 0; c < m.count; c++) {
        if (regionsOf.regionOf[c] !== id || owner[c]! < 0) continue;
        counts.set(owner[c]!, (counts.get(owner[c]!) ?? 0) + 1);
      }
      const holders = [...counts]
        .sort((a, b) => b[1] - a[1] || a[0] - b[0])
        .map(([realm, k]) => ({ realm: realmInfo(realm), share: k / r.cells }));
      const inside = this.settlementsAt(year)
        .filter((s) => regionsOf.regionOf[s.cell] === id)
        .sort((a, b) => b.population - a.population || a.id - b.id);
      const key = h.events
        .filter((e) => e.year <= year && e.place && regionsOf.regionOf[e.place.cell] === id && e.type !== 'trade.established')
        .sort((a, b) => b.importance - a.importance || a.id - b.id)
        .slice(0, 8)
        .sort((a, b) => a.year - b.year || a.id - b.id)
        .map(view);
      let namedBy: RegionPage['namedBy'] = null;
      if (r.namedBy >= 0) {
        const realm = r.namedByRealm >= 0 ? realmInfo(r.namedByRealm) : null;
        const ev = r.namedByRealm >= 0 ? realmFounding.get(r.namedByRealm) : undefined;
        namedBy = {
          people: RACES[cultures[r.namedBy]!.race].plural,
          realm,
          year: r.namedYear >= 0 ? r.namedYear : null,
          event: ev !== undefined ? view(h.events[ev]!) : null,
        };
      }
      return { region: regionInfo(id), namedBy, holders, settlements: inside, keyMoments: key, geology: regionGeology(id) };
    },
    routesAt(year) {
      const out: RouteView[] = [];
      for (const r of h.routes) {
        if (r.year > year) continue;
        const a = h.settlements[r.a]!;
        const b = h.settlements[r.b]!;
        if ((a.ruined !== null && a.ruined <= year) || (b.ruined !== null && b.ruined <= year)) continue;
        out.push({ id: r.id, kind: r.kind, a: r.a, b: r.b, since: r.year, cells: r.cells, event: r.event });
      }
      return out;
    },
    eras: eraViews,
    eraPage(id) {
      const era = eraViews()[id]!;
      const inside = (y: number | null) => y !== null && y >= era.from && y <= era.to;
      const events = h.events.filter((e) => inside(e.year));
      return {
        tale: tell((t) => t.eraTale(id)),
        era,
        highlights: eraHighlights(era, 12),
        people: notablePeople(era.from, era.to, 6),
        realmsRose: h.realms.filter((r) => inside(r.founded)).map((r) => realmInfo(r.id)),
        realmsFell: h.realms.filter((r) => inside(r.fell)).map((r) => realmInfo(r.id)),
        counts: {
          wars: events.filter((e) => e.type === 'war.declared').length,
          battles: events.filter((e) => e.type === 'battle').length,
          disasters: events.filter((e) => DISASTERS.has(e.type)).length,
          founded: h.settlements.filter((s) => inside(s.founded)).length,
          ruined: h.settlements.filter((s) => inside(s.ruined)).length,
        },
      };
    },
    eventPage(id) {
      const e = h.events[id]!;
      return {
        event: view(e),
        causes: e.causes.filter((c) => c >= 0 && c < h.events.length).map((c) => view(h.events[c]!)),
        effects: h.events
          .filter((x) => x.causes.includes(id))
          .sort((a, b) => b.importance - a.importance || a.id - b.id)
          .slice(0, 12)
          .sort((a, b) => a.id - b.id)
          .map(view),
      };
    },
    beast: beastView,
    beastPage(id) {
      return {
        tale: tell((t) => t.beastTale(id)),
        beast: beastView(id),
        deeds: (eventsByBeast.get(id) ?? []).map(view),
        hoard: (h.artifacts ?? []).filter((a) => {
          const hd = a.holders.at(-1)!;
          return (hd.kind === 'beast' || hd.kind === 'lair') && hd.id === id;
        }).map((a) => artifactView(a.id)),
      };
    },
    artifact: artifactView,
    artifactPage(id) {
      return { tale: tell((t) => t.artifactTale(id)), artifact: artifactView(id), story: (eventsByArtifact.get(id) ?? []).map(view) };
    },
    faith: faithView,
    beastsAt(year) {
      return (h.beasts ?? []).filter((b) => b.arrived <= year && (b.died === null || b.died > year)).map((b) => beastView(b.id));
    },
    scarsAt(year) {
      return (h.scars ?? [])
        .filter((x) => x.from <= year && (x.to === null || x.to > year))
        .map((x) => ({ kind: x.kind, cells: x.cells, from: x.from, healed: x.to === null ? 0 : (year - x.from) / (x.to - x.from), event: x.event }));
    },
    historyBook() {
      const ages = eraViews().map((era) => ({ era, highlights: eraHighlights(era, 6) }));
      const people = notablePeople(0, h.years, Infinity, 1);
      const disasters = h.events
        .filter((e) => DISASTERS.has(e.type))
        .sort((a, b) => b.importance - a.importance || a.id - b.id)
        .map(view);
      const beasts = (h.beasts ?? []).map((b) => beastView(b.id)).sort((a, b) => b.kills - a.kills || a.id - b.id);
      const artifacts = (h.artifacts ?? []).map((a) => artifactView(a.id));
      const faiths = (h.faiths ?? []).map((f) => faithView(f.id));
      return { ages, people, disasters, beasts, artifacts, faiths };
    },
    battlefieldsAt(year, max = 14) {
      return h.events
        .filter((e) => e.type === 'battle' && e.year <= year && e.place)
        .sort((a, b) => b.importance - a.importance || a.id - b.id)
        .slice(0, max)
        .map(view);
    },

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
        eras: (h.eras ?? []).length,
        figures: h.figures.length,
        beasts: (h.beasts ?? []).length,
        artifacts: (h.artifacts ?? []).length,
        events: h.events.length,
        timingsMs: { ...world.timings },
        // A record with its people, places and facts measures about 1 kB (Node heap, worlds of 5,000 to 54,000 events).
        memory: { map: (mapBytes = mapBytes < 0 ? buffersIn(world).reduce((a, b) => a + b.byteLength, 0) : mapBytes), records: h.events.length * 1000 },
      };
    },
  };
}
