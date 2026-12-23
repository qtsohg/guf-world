import type { EraView, EventView, WorldApi } from '../gen/api';

/** Playing through history: which moments get a caption, how long everything takes, and the clock. No DOM. */

/** A great event the film stops for. */
export interface Scene {
  year: number;
  event: EventView;
  /** What to read while it is on. */
  text: string;
  /** Where it happens. */
  cells: number[];
  /** The age that begins with it, if one does. */
  age: EraView | null;
}

export type MarkKind = 'war' | 'ruin' | 'rise' | 'wonder';

/** Something that happens at a place, to be shown on the map for a moment. */
export interface Mark {
  cell: number;
  kind: MarkKind;
  /** The event of a scene, as against one of the many in passing. */
  great: boolean;
}

export interface Reel {
  years: number;
  scenes: Scene[];
  /** When each year begins, in ms at normal speed; one more entry for the end. */
  at: Float64Array;
  /** What to mark in each year, biggest first. */
  events: EventView[][];
}

export const SCENE_MS = 3200;
export const SPEEDS = [1, 2, 4, 0.5] as const;
/** The map takes a new year at most this often: names that jump every frame cannot be read. */
export const MAP_MS = 340;
/** A stalled page, or a phone that was put away, goes on where it was. */
const LONGEST_FRAME = 250;
/** Marks in one step of the map. */
const MOST_MARKS = 14;

const KINDS: Partial<Record<EventView['type'], MarkKind>> = {
  'war.declared': 'war',
  battle: 'war',
  'settlement.conquered': 'war',
  'settlement.razed': 'war',
  'civil.war': 'war',
  uprising: 'war',
  drought: 'ruin',
  famine: 'ruin',
  eruption: 'ruin',
  earthquake: 'ruin',
  tsunami: 'ruin',
  flood: 'ruin',
  plague: 'ruin',
  wildfire: 'ruin',
  winter: 'ruin',
  'star.fell': 'ruin',
  'settlement.destroyed': 'ruin',
  'realm.fell': 'ruin',
  'beast.raid': 'ruin',
  'realm.founded': 'rise',
  'settlement.founded': 'rise',
  'settlement.grew': 'rise',
  'capital.moved': 'rise',
  'alliance.formed': 'rise',
  'ruler.crowned': 'rise',
  peace: 'rise',
  'beast.arrived': 'wonder',
  'beast.slain': 'wonder',
  'hero.fell': 'wonder',
  'artifact.made': 'wonder',
  'artifact.found': 'wonder',
  'faith.founded': 'wonder',
  'faith.schism': 'wonder',
  'temple.built': 'wonder',
};

/**
 * Where an event is on the map. A war is between realms, so it is at both their
 * seats. A realm has no seat any more in the year it falls: it is the one before.
 */
export function sites(api: WorldApi, e: EventView): number[] {
  if (e.cell !== null) return [e.cell];
  const seats = new Map<number, number>();
  for (const year of [e.year, e.year - 1]) {
    if (year < 0 || e.realms.every((r) => seats.has(r))) break;
    for (const s of api.settlementsAt(year)) if (s.capital && e.realms.includes(s.realm) && !seats.has(s.realm)) seats.set(s.realm, s.cell);
  }
  return [...seats.values()];
}

/** The great events worth stopping for: the start of every age, and the biggest others with room between them. */
export function pickScenes(api: WorldApi): Scene[] {
  const most = Math.max(8, Math.min(40, Math.round(api.years / 12)));
  const gap = Math.max(4, Math.round(api.years / 90));
  const top = new Map<number, EventView>();
  for (const e of api.chronicle(0.45)) if (e.importance > (top.get(e.year)?.importance ?? 0)) top.set(e.year, e);
  const out = new Map<number, Scene>();
  const first = api.chronicle(0).filter((e) => e.year === 0 && e.type === 'realm.founded');
  const greatest = first.reduce<EventView | null>((a, b) => (a && a.importance >= b.importance ? a : b), null);
  const eras = api.eras();
  if (greatest) {
    const name = api.realms()[greatest.realms[0]!]!.name;
    out.set(0, { year: 0, event: greatest, text: first.length > 1 ? `${first.length} realms are founded, the ${name.replace(/^the /i, '')} among them.` : greatest.text, cells: first.flatMap((e) => sites(api, e)), age: eras[0] ?? null });
  }
  for (const age of eras) if (age.event && !out.has(age.event.year)) out.set(age.event.year, { year: age.event.year, event: age.event, text: age.event.text, cells: sites(api, age.event), age });
  for (const e of [...top.values()].sort((a, b) => b.importance - a.importance || a.id - b.id)) {
    if (out.size >= most) break;
    if ([...out.keys()].some((y) => Math.abs(y - e.year) < gap)) continue;
    out.set(e.year, { year: e.year, event: e, text: e.text, cells: sites(api, e), age: null });
  }
  return [...out.values()].sort((a, b) => a.year - b.year);
}

export function makeReel(api: WorldApi): Reel {
  const scenes = pickScenes(api);
  // Longer histories go by faster, but not so fast that they are only a blur.
  const travel = Math.max(60, Math.min(220, (30_000 + 40 * api.years) / api.years));
  const at = new Float64Array(api.years + 1);
  const stops = new Set(scenes.map((s) => s.year));
  for (let y = 0; y < api.years; y++) at[y + 1] = at[y]! + travel + (stops.has(y) ? SCENE_MS : 0);
  const events: EventView[][] = Array.from({ length: api.years }, () => []);
  for (const e of api.chronicle(0.3).sort((a, b) => b.importance - a.importance || a.id - b.id))
    if (KINDS[e.type]) events[e.year]!.push(e);
  return { years: api.years, scenes, at, events };
}

/** The year at a moment of the film, and the scene if one is on. */
export function momentAt(reel: Reel, t: number): { year: number; scene: Scene | null } {
  let [lo, hi] = [0, reel.years - 1];
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (reel.at[mid]! <= t) lo = mid;
    else hi = mid - 1;
  }
  const scene = t - reel.at[lo]! < SCENE_MS ? (reel.scenes.find((s) => s.year === lo) ?? null) : null;
  return { year: lo, scene };
}

export interface FilmState {
  playing: boolean;
  /** The year of the film, which runs ahead of the map by a step at most. */
  year: number;
  scene: Scene | null;
  speed: number;
  /** The caption would lie over the scene, so it goes to the foot of the map. */
  low: boolean;
  /** The scenes shown since play was pressed, latest first. */
  told: Scene[];
}

/** The player. `frame` is called on every animation frame while it plays. */
export class Film {
  private state: FilmState = { playing: false, year: 0, scene: null, speed: 1, low: false, told: [] };
  private readonly listeners = new Set<() => void>();
  private reel: Reel | null = null;
  private t = 0;
  private last = 0;
  private mapYear = 0;
  private nextMap = 0;
  private marks: Mark[] = [];

  constructor(
    private readonly api: WorldApi,
    /** Asks for the map, and everything beside it, to go to a year. */
    private readonly show: (year: number) => void,
  ) {}

  readonly subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => void this.listeners.delete(f);
  };
  readonly snapshot = () => this.state;

  /** Plays from a year; from the beginning if that is the last one. */
  play(from: number, now: number): void {
    this.reel ??= makeReel(this.api);
    const start = from >= this.reel.years - 1 ? 0 : from;
    this.t = this.reel.at[start]!;
    this.last = now;
    this.nextMap = 0;
    this.mapYear = start;
    this.marks = [];
    this.set({ playing: true, year: start, scene: null, told: [] });
    this.show(start);
    this.gather(start, start);
    this.frame(now);
  }

  pause(): void {
    if (!this.state.playing) return;
    this.set({ playing: false, scene: null });
    // The map may be a step behind the count.
    if (this.mapYear !== this.state.year) this.show((this.mapYear = this.state.year));
  }

  /** Ends it for good, without a word to a page that has moved on to another world. */
  dispose(): void {
    this.set({ playing: false, scene: null });
  }

  setSpeed(speed: number): void {
    this.set({ speed });
  }

  /** The map says how long a year took to draw; a slow phone gets fewer of them, and time to breathe. */
  drew(ms: number, now: number): void {
    this.nextMap = Math.max(this.nextMap, now + 2 * ms);
  }

  /** The map says where on it the scene is. */
  place(low: boolean): void {
    if (low !== this.state.low) this.set({ low });
  }

  /** What has happened since the last call. */
  takeMarks(): Mark[] {
    const out = this.marks;
    if (out.length) this.marks = [];
    return out;
  }

  frame(now: number): void {
    const reel = this.reel;
    if (!reel || !this.state.playing) return;
    const { speed } = this.state;
    const dt = Math.max(0, Math.min(LONGEST_FRAME, now - this.last));
    this.last = now;
    // Captions still have to be read at high speed.
    this.t += dt * (this.state.scene ? Math.sqrt(speed) : speed);
    const { year, scene } = momentAt(reel, this.t);
    const begins = scene !== null && scene !== this.state.scene;
    if (year !== this.mapYear && (begins || year === reel.years - 1 || now >= this.nextMap)) {
      this.gather(this.mapYear + 1, year);
      this.mapYear = year;
      this.nextMap = now + MAP_MS;
      this.show(year);
    }
    if (begins) {
      const kind = KINDS[scene.event.type] ?? 'wonder';
      for (const cell of scene.cells) this.marks.push({ cell, kind, great: true });
    }
    if (year !== this.state.year || scene !== this.state.scene)
      this.set({ year, scene, told: begins ? [scene, ...this.state.told] : this.state.told });
    if (this.t >= reel.at[reel.years]!) this.pause();
  }

  private gather(from: number, to: number): void {
    const found: Mark[] = [];
    for (let y = from; y <= to; y++) {
      const event = this.reel!.scenes.find((s) => s.year === y)?.event.id;
      for (const e of this.reel!.events[y]!) {
        if (found.length >= MOST_MARKS) break;
        if (e.id !== event) for (const cell of sites(this.api, e)) found.push({ cell, kind: KINDS[e.type]!, great: false });
      }
    }
    this.marks.push(...found);
  }

  private set(change: Partial<FilmState>): void {
    this.state = { ...this.state, ...change };
    for (const f of this.listeners) f();
  }
}
