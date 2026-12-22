import { normaliseSettings, type Settings } from '../gen/settings';

/** The parts of the library that need no browser: how worlds are named and which ones give way. */
export interface SavedWorld {
  key: string;
  settings: Settings;
  /** Generator version that made it. */
  version: string;
  /** Size of the gzipped file. */
  bytes: number;
  realms: number;
  settlements: number;
  saved: number;
  opened: number;
  /** Never cleared to make room. */
  kept: boolean;
}

/** How many worlds stay on the shelf before the ones opened longest ago give way. */
export const SHELF = 24;

const ordered = (v: unknown): unknown =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, ordered(x)]))
    : v;

/** Same settings and same generator, same world: that is its name in the library. */
export const worldKey = (settings: Settings, version: string) => `${version} ${JSON.stringify(ordered(normaliseSettings(settings)))}`;

/** The worlds to let go of so that one more fits: the longest unopened, never a kept one. */
export const toEvict = (cards: SavedWorld[]) =>
  cards
    .filter((c) => !c.kept)
    .sort((a, b) => b.opened - a.opened)
    .slice(SHELF - 1);
