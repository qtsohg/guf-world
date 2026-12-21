import { DEFAULT_RACES, RACE_IDS, type RaceId } from './peoples/races';

/** Bump when generator output changes on purpose; part of every share link. */
export const GENERATOR_VERSION = '0.8.0';

export interface Settings {
  /** Any text; numbers are just short seeds. */
  seed: string;
  /**
   * Seed for the history only. Empty means "same as seed". Changing it
   * re-rolls history and keeps the land (DESIGN.md §3).
   */
  historySeed: string;
  /** Target number of Voronoi cells (4k to 64k, default 16k). */
  cells: number;
  /** Map size in km. One flat region, not a planet (DESIGN.md §4.1). */
  widthKm: number;
  heightKm: number;
  /** Share of cells above sea level, 0..1. */
  landShare: number;
  /** Latitude of the top (north) edge in degrees. The bottom edge follows from the height. */
  latitudeTop: number;
  /** Years of history to simulate. */
  historyYears: number;
  /** How often disasters strike: calm, normal or cataclysmic (DESIGN.md "Disasters"). */
  disasters: 'calm' | 'normal' | 'cataclysmic';
  /**
   * How strongly each people is present (DESIGN.md §4.8): 0 = absent,
   * 1 = normal, 3 = dominant. Scales the number of founding groups.
   */
  races: Record<RaceId, number>;
  /** The elder races (elves, dwarves, gnomes) slowly dwindle: "The Fading". */
  fading: boolean;
}

export const DEFAULT_RACE_WEIGHTS: Record<RaceId, number> = Object.fromEntries(
  RACE_IDS.map((r) => [r, DEFAULT_RACES.includes(r) ? 1 : 0]),
) as Record<RaceId, number>;

/** Ready-made mixes of peoples (DESIGN.md §4.8). */
export interface Preset {
  id: string;
  name: string;
  blurb: string;
  races: Partial<Record<RaceId, number>>;
  fading?: boolean;
}

export const PRESETS: Preset[] = [
  { id: 'classic', name: 'Classic', blurb: 'The seven peoples in balance', races: {} },
  { id: 'mountain', name: 'Under the Mountain', blurb: 'Dwarves and gnomes rule the high places', races: { dwarf: 3, gnome: 2, human: 0.7, elf: 0.5, kobold: 1 } },
  { id: 'men', name: 'Age of Men', blurb: 'Human kingdoms everywhere, the old peoples few', races: { human: 3, dwarf: 0.5, elf: 0.5, halfling: 1, gnome: 0.5, orc: 0.7, goblin: 0.5 } },
  { id: 'fading', name: 'The Fading', blurb: 'The elder races are many, but dwindling', races: { elf: 2, dwarf: 1.5, gnome: 1.5 }, fading: true },
  { id: 'frontier', name: 'Monstrous Frontier', blurb: 'Orcs, goblins and kobolds press on every border', races: { orc: 2.5, goblin: 2.5, kobold: 1.5, lizardfolk: 1, human: 1, elf: 0.7, halfling: 0.5 } },
];

/** The settings a preset sets, on top of the others. */
export function applyPreset(s: Settings, id: string): Settings {
  const p = PRESETS.find((x) => x.id === id);
  if (!p) return s;
  return { ...s, races: { ...DEFAULT_RACE_WEIGHTS, ...p.races }, fading: !!p.fading };
}

/** The preset these settings match, or '' when the sliders were moved by hand. */
export function presetOf(s: Settings): string {
  for (const p of PRESETS) {
    const races = { ...DEFAULT_RACE_WEIGHTS, ...p.races };
    if (!!p.fading === s.fading && RACE_IDS.every((r) => races[r] === s.races[r])) return p.id;
  }
  return '';
}

export const DEFAULT_SETTINGS: Settings = {
  seed: '42',
  historySeed: '',
  cells: 16_000,
  widthKm: 4000,
  heightKm: 2500,
  landShare: 0.42,
  latitudeTop: 52,
  historyYears: 300,
  disasters: 'normal',
  races: DEFAULT_RACE_WEIGHTS,
  fading: false,
};

export const CELL_OPTIONS = [4_000, 8_000, 16_000, 32_000, 64_000] as const;

/** About 111 km per degree of latitude. */
export const KM_PER_DEGREE = 111;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function normaliseSettings(partial: Partial<Settings>): Settings {
  const s = { ...DEFAULT_SETTINGS, ...partial };
  const out: Settings = {
    ...s,
    seed: String(s.seed),
    historySeed: String(s.historySeed ?? ''),
    cells: Math.round(clamp(s.cells, 500, 64_000)),
    landShare: clamp(s.landShare, 0.1, 0.9),
    latitudeTop: clamp(s.latitudeTop, -60, 85),
    historyYears: Math.round(clamp(s.historyYears, 10, 2000)),
    disasters: s.disasters === 'calm' || s.disasters === 'cataclysmic' ? s.disasters : 'normal',
    races: Object.fromEntries(
      RACE_IDS.map((r) => {
        const w = Number(s.races?.[r] ?? DEFAULT_RACE_WEIGHTS[r]);
        return [r, Number.isFinite(w) ? Math.round(clamp(w, 0, 3) * 10) / 10 : DEFAULT_RACE_WEIGHTS[r]];
      }),
    ) as Record<RaceId, number>,
    fading: !!s.fading,
  };
  // A world needs at least one people.
  if (RACE_IDS.every((r) => out.races[r] === 0)) out.races = { ...DEFAULT_RACE_WEIGHTS };
  return out;
}
