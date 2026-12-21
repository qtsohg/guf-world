import type { Mesh } from './mesh/mesh';
import type { Settings } from './settings';

/**
 * A generated world. Cell data is struct-of-arrays (typed arrays), so the
 * whole thing can be posted from the worker without copying.
 * Later stages add their own fields (elevation, climate, history...).
 */
export interface World {
  generatorVersion: string;
  settings: Settings;
  mesh: Mesh;
  /** How long each stage took, in ms. For the debug panel only; not part of the world's identity. */
  timings: Record<string, number>;
}
