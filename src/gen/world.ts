import type { Climate } from './climate/climate';
import type { Elevation } from './elevation/elevation';
import type { History } from './history/types';
import type { Mesh } from './mesh/mesh';
import type { Peoples } from './peoples/peoples';
import type { Regions } from './regions/regions';
import type { Resources } from './resources/resources';
import type { Rivers } from './rivers/rivers';
import type { Settings } from './settings';
import type { Tectonics } from './tectonics/tectonics';

/**
 * A generated world. Cell data is struct-of-arrays (typed arrays), so the
 * whole thing can be posted from the worker without copying. Entities from
 * history are plain object tables.
 *
 * Read it through `src/gen/api`, never directly, outside `src/gen`.
 */
export interface World {
  generatorVersion: string;
  settings: Settings;
  mesh: Mesh;
  /** Plates, boundaries, volcanoes: the geology record. */
  tectonics: Tectonics;
  elevation: Elevation;
  climate: Climate;
  rivers: Rivers;
  /** Biome id per cell, see biomes.ts. */
  biome: Uint8Array;
  /** Ores, salt, fish and strategic sites. */
  resources: Resources;
  /** Named forests, ranges, seas...: merged cells, named after history. */
  regions: Regions;
  peoples: Peoples;
  history: History;
  /** How long each stage took, in ms. For the debug panel only; not part of the world's identity. */
  timings: Record<string, number>;
}
