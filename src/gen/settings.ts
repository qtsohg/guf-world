/** Bump when generator output changes on purpose; part of every share link. */
export const GENERATOR_VERSION = '0.1.0';

export interface Settings {
  /** Any text; numbers are just short seeds. */
  seed: string;
  /** Target number of Voronoi cells (4k to 64k, default 16k). */
  cells: number;
  /** Map size in km. One flat region, not a planet (DESIGN.md §4.1). */
  widthKm: number;
  heightKm: number;
}

export const DEFAULT_SETTINGS: Settings = {
  seed: '42',
  cells: 16_000,
  widthKm: 4000,
  heightKm: 2500,
};

export const CELL_OPTIONS = [4_000, 8_000, 16_000, 32_000, 64_000] as const;

export function normaliseSettings(partial: Partial<Settings>): Settings {
  const s = { ...DEFAULT_SETTINGS, ...partial };
  const cells = Math.round(Math.min(64_000, Math.max(500, s.cells)));
  return { ...s, seed: String(s.seed), cells };
}
