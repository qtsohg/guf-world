/** Bump when generator output changes on purpose; part of every share link. */
export const GENERATOR_VERSION = '0.7.0';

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
};

export const CELL_OPTIONS = [4_000, 8_000, 16_000, 32_000, 64_000] as const;

/** About 111 km per degree of latitude. */
export const KM_PER_DEGREE = 111;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function normaliseSettings(partial: Partial<Settings>): Settings {
  const s = { ...DEFAULT_SETTINGS, ...partial };
  return {
    ...s,
    seed: String(s.seed),
    historySeed: String(s.historySeed ?? ''),
    cells: Math.round(clamp(s.cells, 500, 64_000)),
    landShare: clamp(s.landShare, 0.1, 0.9),
    latitudeTop: clamp(s.latitudeTop, -60, 85),
    historyYears: Math.round(clamp(s.historyYears, 10, 2000)),
    disasters: s.disasters === 'calm' || s.disasters === 'cataclysmic' ? s.disasters : 'normal',
  };
}
