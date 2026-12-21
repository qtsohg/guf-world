import type { Mesh } from '../mesh/mesh';
import { fbm2D } from '../noise';
import type { Rng } from '../rng';
import type { Settings } from '../settings';
import type { Tectonics } from '../tectonics/tectonics';
import { MinHeap } from '../util/heap';

/**
 * Stage 3 (DESIGN.md §4.3): plate heights and uplift from tectonics, broken
 * up by noise, an edge falloff so the map is ringed by sea, sea level by
 * percentile, then Priority-Flood so every land cell drains to water.
 */
export interface Elevation {
  /** -1..1, 0 is sea level. Land is 0..1 (1 = highest peak), water is -1..0. */
  elevation: Float32Array;
  /** 1 for water (sea, lake). */
  water: Uint8Array;
  /** Land heights after pit filling; strictly decreasing along every drainage path. */
  filled: Float32Array;
  /** Closed basins kept after climate: 1 lake, 2 salt flat (a dry lake bed). 0 elsewhere. */
  basin: Uint8Array;
}

export function buildElevation(mesh: Mesh, settings: Settings, tectonics: Tectonics, rng: Rng): Elevation {
  const n = mesh.count;
  const W = mesh.widthKm;
  const H = mesh.heightKm;
  const broad = fbm2D(rng.fork('continents'), 900, 4, 0.5);
  const detail = fbm2D(rng.fork('detail'), 220, 4, 0.5);
  const ridges = fbm2D(rng.fork('ridges'), 420, 4, 0.5);
  const warpX = fbm2D(rng.fork('warp-x'), 700, 2, 0.5);
  const warpY = fbm2D(rng.fork('warp-y'), 700, 2, 0.5);

  const raw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = mesh.x[i]!;
    const y = mesh.y[i]!;
    const wx = x + 320 * warpX(x, y);
    const wy = y + 320 * warpY(x, y);
    // Distance to the nearest edge, 0 at the edge and 1 a sixth of the way in.
    const edge = Math.min(x, W - x, y, H - y) / (0.16 * Math.min(W, H));
    const falloff = Math.min(1, edge);
    const plate = tectonics.plates[tectonics.plateOf[i]!]!;
    // Ridged noise breaks ranges into peaks, spurs and passes.
    const ridge = 1 - Math.abs(ridges(wx, wy));
    const up = tectonics.uplift[i]!;
    raw[i] =
      plate.base +
      (up > 0 ? up * (0.45 + 0.75 * ridge * ridge) : up) +
      // Old worn hills inside continents, so the interior is not one flat plain.
      (plate.continental ? 0.12 * ridge * ridge : 0) +
      0.42 * broad(wx, wy) +
      0.14 * detail(wx, wy) -
      1.8 * (1 - falloff) * (1 - falloff);
  }

  // Sea level by percentile, so "42% land" is always 42% land.
  const sorted = Float32Array.from(raw).sort();
  const seaLevel = sorted[Math.floor((1 - settings.landShare) * (n - 1))]!;
  const minV = sorted[0]!;

  // Land heights by rank, through a fixed hypsometric curve (a lookup, not a
  // fit): tectonics decides where the high ground is, the curve decides how
  // much of the land is lowland, hill and peak, the same on every seed.
  const land: number[] = [];
  const elevation = new Float32Array(n);
  const water = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const v = raw[i]!;
    if (v > seaLevel) land.push(i);
    else {
      elevation[i] = -((seaLevel - v) / (seaLevel - minV || 1));
      water[i] = 1;
    }
  }
  // Interiors sit a little higher than coasts, as on real continents: rank by
  // the raw height plus a nudge for distance from the sea (one BFS).
  const coastSteps = new Int32Array(n).fill(-1);
  const queue: number[] = [];
  for (let i = 0; i < n; i++) {
    if (water[i]) {
      coastSteps[i] = 0;
      queue.push(i);
    }
  }
  for (let q = 0; q < queue.length; q++) {
    const c = queue[q]!;
    for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) {
      const nb = mesh.nbrIndex[k]!;
      if (coastSteps[nb] === -1) {
        coastSteps[nb] = coastSteps[c]! + 1;
        queue.push(nb);
      }
    }
  }
  const span = (sorted[n - 1]! - seaLevel) || 1;
  const key = new Float32Array(n);
  for (const c of land) key[c] = (raw[c]! - seaLevel) / span + 0.3 * Math.min(1, (coastSteps[c]! - 1) / 8);
  land.sort((a, b) => key[a]! - key[b]! || a - b);
  land.forEach((c, k) => {
    elevation[c] = hypsometry(land.length > 1 ? k / (land.length - 1) : 0);
  });
  // Edge cells are always sea, so the map is surrounded by water.
  for (let i = 0; i < n; i++) {
    if (mesh.edge[i] && !water[i]) {
      water[i] = 1;
      elevation[i] = -0.01;
    }
  }

  return { elevation, water, filled: priorityFlood(mesh, elevation, water), basin: new Uint8Array(n) };
}

/**
 * Priority-Flood (Barnes et al.): flood inward from all water cells in
 * height order. A land cell lower than the cell it was reached from is raised
 * just above it, so every land cell has a strictly lower path to water.
 * One pass over the cells; no iteration to convergence.
 */
/** Share of land below each height: [rank, elevation] stops, interpolated. */
const HYPSOMETRY: [number, number][] = [
  [0, 0.003],
  [0.25, 0.06],
  [0.5, 0.16],
  [0.75, 0.32],
  [0.9, 0.48],
  [0.96, 0.62],
  [0.99, 0.8],
  [1, 1],
];

export function hypsometry(q: number): number {
  for (let k = 1; k < HYPSOMETRY.length; k++) {
    const [q1, e1] = HYPSOMETRY[k]!;
    if (q <= q1) {
      const [q0, e0] = HYPSOMETRY[k - 1]!;
      return e0 + ((e1 - e0) * (q - q0)) / (q1 - q0 || 1);
    }
  }
  return 1;
}

export function priorityFlood(mesh: Mesh, elevation: Float32Array, water: Uint8Array): Float32Array {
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

/**
 * Closed basins (DESIGN.md §4.3), once the climate is known: where rain
 * outweighs evaporation a basin fills to its spill level and becomes a lake;
 * where it is dry it becomes a salt flat. One flood fill per basin, no loops.
 * Returns a new Elevation; the input is left as it was.
 */
export function buildBasins(mesh: Mesh, elev: Elevation, climate: { rainfall: Float32Array; temperature: Float32Array }): Elevation {
  const n = mesh.count;
  const elevation = Float32Array.from(elev.elevation);
  const water = Uint8Array.from(elev.water);
  const basin = new Uint8Array(n);
  const depth = (c: number) => elev.filled[c]! - elev.elevation[c]!;
  const MIN_DEPTH = 0.004;
  const seen = new Uint8Array(n);
  for (let s = 0; s < n; s++) {
    if (seen[s] || water[s] || depth(s) < MIN_DEPTH) continue;
    const cells: number[] = [];
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      cells.push(c);
      for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) {
        const nb = mesh.nbrIndex[k]!;
        if (seen[nb] || water[nb] || depth(nb) < MIN_DEPTH) continue;
        seen[nb] = 1;
        stack.push(nb);
      }
    }
    // Only real hollows count: a few cells wide and a noticeable dip.
    let deepest = 0;
    for (const c of cells) deepest = Math.max(deepest, depth(c));
    if (cells.length < 4 || deepest < 0.02) continue;
    let rain = 0;
    let temp = 0;
    for (const c of cells) {
      rain += climate.rainfall[c]!;
      temp += climate.temperature[c]!;
    }
    rain /= cells.length;
    temp /= cells.length;
    // Warm air takes more back: the bar for a standing lake rises with temperature.
    const wet = rain > 300 + 12 * Math.max(0, temp);
    // A salt flat needs real drought; a basin in between stays plain land.
    if (!wet && rain > 220) continue;
    // Water (or the salt it leaves) only covers the bottom of the hollow.
    const floor = deepest * (wet ? 0.3 : 0.6);
    for (const c of cells) {
      if (depth(c) < floor) continue;
      if (wet) {
        basin[c] = 1;
        water[c] = 1;
        // Lake floor below its surface: deeper toward the middle of the basin.
        elevation[c] = -Math.min(0.3, 0.02 + depth(c) * 2);
      } else {
        basin[c] = 2;
      }
    }
  }
  return { elevation, water, filled: elev.filled, basin };
}
