import type { Climate } from '../climate/climate';
import { priorityFlood, type Elevation } from '../elevation/elevation';
import type { Mesh } from '../mesh/mesh';
import { buildRivers } from './rivers';

/**
 * Light erosion (DESIGN.md §4.3): a few passes of simple stream power. Each
 * pass cuts every land cell toward the cell it drains into, harder where
 * more water flows, so valleys deepen along the rivers and ranges get spurs.
 * A fixed number of passes; nothing runs until it settles.
 */
export const EROSION_PASSES = 3;
const STRENGTH = 0.22;

export function erode(mesh: Mesh, elev: Elevation, climate: Climate): Elevation {
  const n = mesh.count;
  let current = elev;
  for (let pass = 0; pass < EROSION_PASSES; pass++) {
    const rivers = buildRivers(mesh, current, climate);
    let maxFlow = 0;
    for (let c = 0; c < n; c++) if (!current.water[c]) maxFlow = Math.max(maxFlow, rivers.flow[c]!);
    const elevation = Float32Array.from(current.elevation);
    for (let c = 0; c < n; c++) {
      if (current.water[c]) continue;
      const d = rivers.downhill[c]!;
      if (d < 0) continue;
      const drop = current.elevation[c]! - Math.max(0, current.elevation[d]!);
      if (drop <= 0) continue;
      const power = Math.sqrt(rivers.flow[c]! / (maxFlow || 1));
      elevation[c] = Math.max(0.002, current.elevation[c]! - STRENGTH * power * drop);
    }
    current = { ...current, elevation, filled: priorityFlood(mesh, elevation, current.water) };
  }
  return current;
}
