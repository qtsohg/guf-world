import type { Elevation } from '../elevation/elevation';
import type { Climate } from '../climate/climate';
import type { Mesh } from '../mesh/mesh';

/** Stage 5: drainage and rivers (DESIGN.md §4.5). One pass, highest to lowest. */
export interface Rivers {
  /** Cell each land cell drains into; -1 for water. */
  downhill: Int32Array;
  /** Water passing through each cell, in km³ a year. */
  flow: Float32Array;
  /** 1 where the flow is big enough to be a named-on-the-map river. */
  river: Uint8Array;
}

/** A cell is a river once it carries the rain of roughly this many average cells. */
const RIVER_CATCHMENT = 40;

export function buildRivers(mesh: Mesh, elev: Elevation, climate: Climate): Rivers {
  const n = mesh.count;
  const downhill = new Int32Array(n).fill(-1);
  const flow = new Float32Array(n);
  const river = new Uint8Array(n);
  const land: number[] = [];

  // Lakes pass their water on through the outlet, so rivers run on below them.
  const flows = (c: number) => !elev.water[c] || elev.basin[c] === 1;
  for (let c = 0; c < n; c++) {
    if (!flows(c)) continue;
    land.push(c);
    let best = -1;
    let bestH = elev.filled[c]!;
    for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) {
      const nb = mesh.nbrIndex[k]!;
      if (elev.filled[nb]! < bestH) {
        bestH = elev.filled[nb]!;
        best = nb;
      }
    }
    downhill[c] = best;
  }

  // Pass rain downstream, highest cells first.
  land.sort((a, b) => elev.filled[b]! - elev.filled[a]! || a - b);
  let total = 0;
  for (const c of land) {
    const local = (climate.rainfall[c]! / 1e6) * mesh.area[c]!; // mm → km, × km² = km³
    flow[c] = flow[c]! + local;
    total += local;
    const d = downhill[c]!;
    if (d >= 0) flow[d] = flow[d]! + flow[c]!;
  }
  const threshold = land.length ? (RIVER_CATCHMENT * total) / land.length : Infinity;
  for (const c of land) if (flow[c]! >= threshold && !elev.water[c]) river[c] = 1;

  return { downhill, flow, river };
}
