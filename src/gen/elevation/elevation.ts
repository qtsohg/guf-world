import type { Mesh } from '../mesh/mesh';
import { fbm2D } from '../noise';
import type { Rng } from '../rng';
import type { Settings } from '../settings';
import { MinHeap } from '../util/heap';

/**
 * Stage 2+3 for M1: noise continents with an edge falloff, sea level by
 * percentile, then Priority-Flood so every land cell drains to water.
 * Plates replace the noise in M3 behind this same output.
 */
export interface Elevation {
  /** -1..1, 0 is sea level. Land is 0..1 (1 = highest peak), water is -1..0. */
  elevation: Float32Array;
  /** 1 for water (sea or inland basin). */
  water: Uint8Array;
  /** Land heights after pit filling; strictly decreasing along every drainage path. */
  filled: Float32Array;
}

export function buildElevation(mesh: Mesh, settings: Settings, rng: Rng): Elevation {
  const n = mesh.count;
  const W = mesh.widthKm;
  const H = mesh.heightKm;
  const continents = fbm2D(rng.fork('continents'), 1400, 5, 0.5);
  const detail = fbm2D(rng.fork('detail'), 260, 4, 0.5);
  const ridges = fbm2D(rng.fork('ridges'), 700, 4, 0.5);
  const warpX = fbm2D(rng.fork('warp-x'), 900, 2, 0.5);
  const warpY = fbm2D(rng.fork('warp-y'), 900, 2, 0.5);

  const raw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = mesh.x[i]!;
    const y = mesh.y[i]!;
    const wx = x + 250 * warpX(x, y);
    const wy = y + 250 * warpY(x, y);
    // Distance to the nearest edge, 0 at the edge and 1 a fifth of the way in.
    const edge = Math.min(x, W - x, y, H - y) / (0.2 * Math.min(W, H));
    const falloff = Math.min(1, edge);
    // Ridged noise gives long mountain chains instead of round lumps.
    const ridge = 1 - Math.abs(ridges(wx, wy));
    raw[i] =
      0.75 * continents(wx, wy) +
      0.25 * detail(wx, wy) +
      0.35 * ridge * ridge * Math.max(0, continents(wx, wy) + 0.3) -
      0.9 * (1 - falloff) * (1 - falloff);
  }

  // Sea level by percentile, so "42% land" is always 42% land.
  const sorted = Float32Array.from(raw).sort();
  const seaLevel = sorted[Math.floor((1 - settings.landShare) * (n - 1))]!;
  const maxV = sorted[n - 1]!;
  const minV = sorted[0]!;

  const elevation = new Float32Array(n);
  const water = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const v = raw[i]!;
    if (v > seaLevel) {
      // Land: squash toward lowlands so peaks are rare.
      const t = (v - seaLevel) / (maxV - seaLevel);
      elevation[i] = Math.pow(t, 1.4);
    } else {
      elevation[i] = -((seaLevel - v) / (seaLevel - minV || 1));
      water[i] = 1;
    }
  }
  // Edge cells are always sea, so the map is surrounded by water.
  for (let i = 0; i < n; i++) {
    if (mesh.edge[i] && !water[i]) {
      water[i] = 1;
      elevation[i] = -0.01;
    }
  }

  return { elevation, water, filled: priorityFlood(mesh, elevation, water) };
}

/**
 * Priority-Flood (Barnes et al.): flood inward from all water cells in
 * height order. A land cell lower than the cell it was reached from is raised
 * just above it, so every land cell has a strictly lower path to water.
 * One pass over the cells; no iteration to convergence.
 */
function priorityFlood(mesh: Mesh, elevation: Float32Array, water: Uint8Array): Float32Array {
  const n = mesh.count;
  const filled = Float32Array.from(elevation);
  const done = new Uint8Array(n);
  const heap = new MinHeap(n);
  const EPS = 1e-5;
  for (let i = 0; i < n; i++) {
    if (water[i]) {
      done[i] = 1;
      heap.push(i, filled[i]!);
    }
  }
  while (heap.size > 0) {
    const c = heap.pop();
    for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) {
      const nb = mesh.nbrIndex[k]!;
      if (done[nb]) continue;
      done[nb] = 1;
      if (filled[nb]! <= filled[c]! + EPS) filled[nb] = filled[c]! + EPS;
      heap.push(nb, filled[nb]!);
    }
  }
  return filled;
}
