import { hashArrays } from '../gen/hash';
import { DEFAULT_SETTINGS, normaliseSettings, type Settings } from '../gen/settings';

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

/** What differs from the defaults, sorted by name. */
function changed(v: object, defaults: object): Record<string, unknown> {
  const d = defaults as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (x && typeof x === 'object') {
      const inner = changed(x, (d[k] ?? {}) as object);
      if (Object.keys(inner).length) out[k] = inner;
    } else if (x !== d[k]) out[k] = x;
  }
  return out;
}

/**
 * Same settings and same generator, same world: that is its name in the
 * library. Only what differs from the defaults counts, so a setting added
 * later does not rename the worlds saved before it.
 */
export const worldKey = (settings: Settings, version: string) => `${version} ${JSON.stringify(changed(normaliseSettings(settings), DEFAULT_SETTINGS))}`;

/**
 * A world from a file goes by its contents: whatever its settings say, it
 * must never take the place of the world those settings make here.
 */
export const fileKey = (bytes: Uint8Array) => `file-${hashArrays([bytes])}-${bytes.length.toString(36)}`;
export const isFileKey = (key: string) => key.startsWith('file-');

/** The worlds to let go of so that one more fits: the longest unopened, never a kept one. */
export const toEvict = (cards: SavedWorld[]) =>
  cards
    .filter((c) => !c.kept)
    .sort((a, b) => b.opened - a.opened)
    .slice(SHELF - 1);
