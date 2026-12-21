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
  | 'realm.fell';

export type EntityKind = 'settlement' | 'realm' | 'culture';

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
  /** Capital at founding (capital changes are not tracked in M1). */
  capital: number;
  founded: number;
  fell: number | null;
  foundingEvent: number;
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
  /** Realm owning each cell (-1 for none), sampled every TERRITORY_STEP years, plus the last year. */
  territory: { years: number[]; owner: Int16Array[] };
  routes: Route[];
  interventions: Intervention[];
}

export const POP_STEP = 5;
export const TERRITORY_STEP = 5;
