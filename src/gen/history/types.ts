import type { SiteFactor } from '../peoples/races';

/** What happened, as recorded by the history sim (DESIGN.md §4.9). */
export type EventType =
  | 'realm.founded'
  | 'settlement.founded'
  | 'settlement.grew'
  | 'trade.established'
  | 'drought'
  | 'famine'
  | 'war.declared'
  | 'battle'
  | 'settlement.conquered'
  | 'settlement.razed'
  | 'peace'
  | 'realm.fell'
  // M4 part 1: rulers, succession, diplomacy.
  | 'ruler.crowned'
  | 'ruler.died'
  | 'figure.died'
  | 'succession.disputed'
  | 'civil.war'
  | 'alliance.formed'
  | 'alliance.ended'
  | 'war.joined'
  | 'capital.moved'
  // M4 part 2: disasters and what they leave.
  | 'eruption'
  | 'earthquake'
  | 'tsunami'
  | 'flood'
  | 'plague'
  | 'wildfire'
  | 'winter'
  | 'star.fell'
  | 'settlement.destroyed';

export type EntityKind = 'settlement' | 'realm' | 'culture' | 'figure';

/** How a realm is ruled, and so how its rulers follow one another (DESIGN.md §4.9 Politics). */
export type Government = 'monarchy' | 'clan-kingdom' | 'elective' | 'council';

export type Trait = 'warlike' | 'cautious' | 'ambitious' | 'just' | 'cruel' | 'pious' | 'clever' | 'weak';

/**
 * A person, made only when an event needs one (DESIGN.md "Figures are
 * generated on demand"): a ruler, a claimant, a general who won a battle.
 */
export interface Figure {
  id: number;
  name: string;
  sex: 'f' | 'm';
  /** "the Bold", from a trait; empty when they have none worth a byname. */
  epithet: string;
  culture: number;
  realm: number;
  role: 'ruler' | 'claimant' | 'general';
  born: number;
  /** Year they die of old age unless something gets them first. Not shown; drawn once at birth. */
  fated: number;
  died: number | null;
  deathCause: '' | 'age' | 'battle' | 'murder' | 'deposed' | 'plague' | 'disaster';
  traits: Trait[];
  /** Parent figure, or -1. */
  parent: number;
  /** The event that brought them into the story. */
  event: number;
}

export interface EntityRef {
  kind: EntityKind;
  id: number;
}

export interface Actor {
  role: string;
  ref: EntityRef;
}

export interface HistEvent {
  id: number;
  year: number;
  type: EventType;
  actors: Actor[];
  place?: { cell: number; settlement?: number };
  /** Ids of the events that led to this one. */
  causes: number[];
  /** Everything the text needs: reasons, casualties, names at the time. */
  facts: Record<string, string | number>;
  /** 0..1, computed after the run, normalised per century. */
  importance: number;
}

export type PushFactor = 'arrival' | 'overcrowding' | 'famine' | 'refugees' | 'colony';

export interface Settlement {
  id: number;
  name: string;
  /** English meaning of the name, if it is in a made-up tongue. */
  meaning: string;
  cell: number;
  culture: number;
  founded: number;
  foundingEvent: number;
  /** Top reasons the site was chosen, best first. */
  reasons: SiteFactor[];
  push: PushFactor;
  /** Owner over time; first entry is the founder. */
  owners: { year: number; realm: number }[];
  /** Year it was razed, if it was. */
  ruined: number | null;
  /** Population sampled every POP_STEP years from `founded`, rounded. */
  population: number[];
}

export interface Realm {
  id: number;
  name: string;
  culture: number;
  /** Capital at founding; see `capitals` for later moves. */
  capital: number;
  /** Seat of the realm over time; first entry is the founding capital. */
  capitals: { year: number; settlement: number; event: number }[];
  founded: number;
  fell: number | null;
  foundingEvent: number;
  government: Government;
  /** Rulers in order, each with the event that crowned them. */
  rulers: { figure: number; from: number; event: number }[];
  /** The realm it broke away from in a civil war, or -1. */
  parent: number;
}

/** Story edits are data passed into the sim, never patches to its output (DESIGN.md §12). */
export type Intervention = {
  kind: 'forbid';
  /** First and last year (inclusive) the rule applies. */
  from: number;
  to: number;
  eventType: Extract<EventType, 'war.declared' | 'settlement.razed' | 'settlement.conquered'>;
  /** Only when this realm is an actor; any realm if omitted. */
  realm?: number;
};

/** A trade path between two settlements, found when the trade began. Drawn as roads, tracks and sea routes. */
export interface Route {
  id: number;
  a: number;
  b: number;
  year: number;
  kind: 'land' | 'sea';
  /** Cells along the way, from a to b. */
  cells: Int32Array;
  /** The trade.established event behind it. */
  event: number;
}

export interface History {
  years: number;
  events: HistEvent[];
  settlements: Settlement[];
  realms: Realm[];
  figures: Figure[];
  /** Realm owning each cell (-1 for none), sampled every TERRITORY_STEP years, plus the last year. */
  territory: { years: number[]; owner: Int16Array[] };
  routes: Route[];
  interventions: Intervention[];
  /** Marks disasters left on the land: ash, burnt woods, craters. */
  scars: Scar[];
  /** Ages of history, split where the world changed, each named from the event that began it. */
  eras: Era[];
}

/** Land a disaster changed: ash downwind of a volcano, burnt woodland, a crater lake. */
export interface Scar {
  kind: 'ash' | 'burnt' | 'crater';
  cells: Int32Array;
  from: number;
  /** Year it has healed (burnt woods regrow), or null if it never does. */
  to: number | null;
  event: number;
}

/** An age of history (DESIGN.md "What counts as a key event": eras). */
export interface Era {
  id: number;
  name: string;
  from: number;
  /** Last year, inclusive. */
  to: number;
  /** The event that began it (-1 for the first age, which begins with the founding). */
  event: number;
  /** What kind of age it was, for its colour and its blurb. */
  mood: 'founding' | 'war' | 'peace' | 'ruin' | 'rise' | 'sundering';
}

export const POP_STEP = 5;
export const TERRITORY_STEP = 5;
