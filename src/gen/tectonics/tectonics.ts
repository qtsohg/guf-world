import type { Mesh } from '../mesh/mesh';
import type { Rng } from '../rng';
import type { Settings } from '../settings';
import { MinHeap } from '../util/heap';

/**
 * Stage 2 (DESIGN.md §4.2): tectonic plates, where the mountains come from.
 * Plates grow over the neighbour graph, get a type and a drift, and every
 * boundary is split into pushing together, pulling apart and sliding past.
 * Uplift spreads from each boundary into its own plate by one Dijkstra.
 * Hotspots add island chains. All fixed passes.
 */
export const Boundary = {
  None: 0,
  /** Continent hits continent: a tall, wide range. */
  Collision: 1,
  /** Ocean dives under a continent: coastal range and volcanoes on the land side. */
  Subduction: 2,
  /** The ocean side of a subduction: a trench. */
  Trench: 3,
  /** Ocean hits ocean: a volcanic island arc. */
  IslandArc: 4,
  /** A continent pulls apart: a rift valley with long lakes. */
  Rift: 5,
  /** Ocean floor pulls apart: a mid-ocean ridge. */
  Ridge: 6,
  /** Plates slide past: fault lines and broken hills. */
  Fault: 7,
} as const;
export type Boundary = (typeof Boundary)[keyof typeof Boundary];

export const BOUNDARY_NAMES: Record<Boundary, string> = {
  [Boundary.None]: 'none',
  [Boundary.Collision]: 'collision',
  [Boundary.Subduction]: 'subduction',
  [Boundary.Trench]: 'trench',
  [Boundary.IslandArc]: 'island arc',
  [Boundary.Rift]: 'rift',
  [Boundary.Ridge]: 'ridge',
  [Boundary.Fault]: 'fault',
};

export interface Plate {
  id: number;
  continental: boolean;
  /** Drift per unit time, km-ish; only the direction and relative size matter. */
  dx: number;
  dy: number;
  /** Height of the plate's interior before uplift, -1..1. */
  base: number;
  seed: number;
}

export interface Volcano {
  cell: number;
  kind: 'arc' | 'hotspot' | 'rift';
}

/** A stretch of boundary between two plates, for the geology record. */
export interface GeoFeature {
  id: number;
  kind: Boundary;
  plates: [number, number];
  /** Boundary cells on the side that carries the feature. */
  cells: number[];
}

export interface Tectonics {
  plates: Plate[];
  /** Plate id per cell. */
  plateOf: Int16Array;
  /** Uplift (or sinking) from plate motion, about -0.6..1. */
  uplift: Float32Array;
  /** The boundary that shaped each cell (nearest one inside its plate), or None. */
  boundary: Uint8Array;
  /** Distance to that boundary, km. */
  boundaryKm: Float32Array;
  /** Geology record: boundary features and volcanoes. */
  features: GeoFeature[];
  volcanoes: Volcano[];
}

/** How each boundary kind lifts the land beside it: peak height and width in km. */
const PROFILE: Record<Boundary, { lift: number; width: number }> = {
  [Boundary.None]: { lift: 0, width: 1 },
  [Boundary.Collision]: { lift: 1.0, width: 260 },
  [Boundary.Subduction]: { lift: 0.8, width: 170 },
  [Boundary.Trench]: { lift: -0.45, width: 90 },
  [Boundary.IslandArc]: { lift: 0.75, width: 90 },
  [Boundary.Rift]: { lift: -0.3, width: 90 },
  [Boundary.Ridge]: { lift: 0.25, width: 140 },
  [Boundary.Fault]: { lift: 0.3, width: 110 },
};

export function buildTectonics(mesh: Mesh, settings: Settings, rng: Rng): Tectonics {
  const n = mesh.count;
  const r = rng.fork('plates');
  const count = r.int(9, 14);

  // 1. Seeds, spread out: each new seed is the best of a few random tries.
  const seeds: number[] = [];
  for (let p = 0; p < count; p++) {
    let best = r.int(0, n - 1);
    let bestD = -1;
    for (let t = 0; t < 8; t++) {
      const c = r.int(0, n - 1);
      let d = Infinity;
      for (const s of seeds) d = Math.min(d, (mesh.x[c]! - mesh.x[s]!) ** 2 + (mesh.y[c]! - mesh.y[s]!) ** 2);
      if (d > bestD) {
        bestD = d;
        best = c;
      }
    }
    seeds.push(best);
  }

  // 2. Grow plates by a randomised Dijkstra: each cell costs a random amount, so shapes are irregular.
  const roughness = new Float32Array(n);
  const rr = r.fork('roughness');
  for (let c = 0; c < n; c++) roughness[c] = 0.4 + 1.2 * rr.next() ** 2;
  // Each plate grows at its own pace, so plates differ in size.
  const pace = seeds.map(() => r.range(0.6, 1.5));
  const plateOf = new Int16Array(n).fill(-1);
  const dist = new Float64Array(n).fill(Infinity);
  const heap = new MinHeap(n);
  seeds.forEach((s, p) => {
    dist[s] = 0;
    plateOf[s] = p;
    heap.push(s, 0);
  });
  const done = new Uint8Array(n);
  while (heap.size) {
    const c = heap.pop();
    if (done[c]) continue;
    done[c] = 1;
    const p = plateOf[c]!;
    for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) {
      const nb = mesh.nbrIndex[k]!;
      if (done[nb]) continue;
      const km = Math.hypot(mesh.x[c]! - mesh.x[nb]!, mesh.y[c]! - mesh.y[nb]!);
      const d = dist[c]! + (km * roughness[nb]!) / pace[p]!;
      if (d < dist[nb]!) {
        dist[nb] = d;
        plateOf[nb] = p;
        heap.push(nb, d);
      }
    }
  }

  // 3. Types: continents first in a random order until they cover a bit more than the land share.
  const area = new Float64Array(count);
  let total = 0;
  for (let c = 0; c < n; c++) {
    const p = plateOf[c]!;
    area[p] = area[p]! + mesh.area[c]!;
    total += mesh.area[c]!;
  }
  const continental = new Array<boolean>(count).fill(false);
  let land = 0;
  // Plates near the map edge make poor continents (the edge is sea), so prefer inner ones, with some luck.
  const W = mesh.widthKm;
  const H = mesh.heightKm;
  const key = seeds.map((s) => {
    const inner = Math.min(mesh.x[s]!, W - mesh.x[s]!, mesh.y[s]!, H - mesh.y[s]!) / (0.5 * Math.min(W, H));
    return inner + r.range(0, 0.6);
  });
  const order = seeds.map((_, i) => i).sort((a, b) => key[b]! - key[a]! || a - b);
  // Neighbouring plates, so continents can be kept apart by sea where there is room.
  const touches = Array.from({ length: count }, () => new Set<number>());
  for (let c = 0; c < n; c++) {
    for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) {
      const nb = mesh.nbrIndex[k]!;
      if (plateOf[nb] !== plateOf[c]) touches[plateOf[c]!]!.add(plateOf[nb]!);
    }
  }
  const target = settings.landShare * 1.05 * total;
  // First pass: only plates that touch no continent yet (some luck lets a few join up).
  // Second pass: fill up with the rest.
  for (const pass of [0, 1]) {
    for (const p of order) {
      if (land >= target) break;
      if (continental[p]) continue;
      if (pass === 0 && [...touches[p]!].some((q) => continental[q]) && !r.chance(0.25)) continue;
      continental[p] = true;
      land += area[p]!;
    }
  }
  if (!continental.some(Boolean)) continental[order[0]!] = true;

  const plates: Plate[] = seeds.map((seed, id) => {
    const angle = r.range(0, Math.PI * 2);
    const speed = r.range(0.3, 1);
    return {
      id,
      continental: continental[id]!,
      dx: Math.cos(angle) * speed,
      dy: Math.sin(angle) * speed,
      base: continental[id] ? r.range(0.12, 0.22) : r.range(-0.32, -0.18),
      seed,
    };
  });

  // 4. Classify each cell on a boundary by the strongest contact it has with another plate.
  const boundary = new Uint8Array(n);
  const strength = new Float32Array(n);
  const partner = new Int16Array(n).fill(-1);
  for (let c = 0; c < n; c++) {
    const a = plates[plateOf[c]!]!;
    for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) {
      const nb = mesh.nbrIndex[k]!;
      const b = plates[plateOf[nb]!]!;
      if (a === b) continue;
      const len = Math.hypot(mesh.x[nb]! - mesh.x[c]!, mesh.y[nb]! - mesh.y[c]!) || 1;
      const nx = (mesh.x[nb]! - mesh.x[c]!) / len;
      const ny = (mesh.y[nb]! - mesh.y[c]!) / len;
      // Positive when the plates close on each other across this edge.
      const closing = a.dx * nx + a.dy * ny - (b.dx * nx + b.dy * ny);
      const shear = Math.abs(a.dx * -ny + a.dy * nx - (b.dx * -ny + b.dy * nx));
      let kind: Boundary;
      let s: number;
      if (closing > 0.25) {
        s = closing;
        if (a.continental && b.continental) kind = Boundary.Collision;
        else if (a.continental) kind = Boundary.Subduction;
        else if (b.continental) kind = Boundary.Trench;
        // Ocean meets ocean: the plate with the lower id rides over and grows the arc.
        else kind = a.id < b.id ? Boundary.IslandArc : Boundary.Trench;
      } else if (closing < -0.25) {
        s = -closing;
        kind = a.continental ? Boundary.Rift : Boundary.Ridge;
      } else {
        s = 0.5 * shear;
        kind = Boundary.Fault;
      }
      if (s > strength[c]!) {
        strength[c] = s;
        boundary[c] = kind;
        partner[c] = b.id;
      }
    }
  }

  // 5. Uplift spreads from each boundary cell into its own plate only; the nearest boundary wins.
  const uplift = new Float32Array(n);
  const boundaryKm = new Float32Array(n).fill(Infinity);
  const source = new Int32Array(n).fill(-1);
  heap.clear();
  for (let c = 0; c < n; c++) {
    if (boundary[c]) {
      boundaryKm[c] = 0;
      source[c] = c;
      heap.push(c, 0);
    }
  }
  const settled = new Uint8Array(n);
  while (heap.size) {
    const c = heap.pop();
    if (settled[c]) continue;
    settled[c] = 1;
    const width = PROFILE[boundary[source[c]!]! as Boundary].width;
    for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) {
      const nb = mesh.nbrIndex[k]!;
      if (settled[nb] || plateOf[nb] !== plateOf[c]) continue;
      const d = boundaryKm[c]! + Math.hypot(mesh.x[c]! - mesh.x[nb]!, mesh.y[c]! - mesh.y[nb]!);
      if (d < boundaryKm[nb]! && d < 3 * width) {
        boundaryKm[nb] = d;
        source[nb] = source[c]!;
        heap.push(nb, d);
      }
    }
  }
  const shaped = new Uint8Array(n);
  for (let c = 0; c < n; c++) {
    const s = source[c]!;
    if (s < 0) continue;
    const kind = boundary[s]! as Boundary;
    const { lift, width } = PROFILE[kind];
    const t = boundaryKm[c]! / width;
    // Ranges peak a little in from the boundary on the riding side; trenches and rifts sit right on it.
    const peakAt = kind === Boundary.Subduction || kind === Boundary.Collision ? 0.35 : 0;
    const shape = Math.exp(-(((t - peakAt) / 0.7) ** 2));
    uplift[c] = lift * Math.min(1.6, strength[s]! + 0.4) * shape;
    shaped[c] = kind;
  }

  // 6. Hotspots: plumes under the plates that leave a chain of islands along the drift.
  const volcanoes: Volcano[] = [];
  const hr = r.fork('hotspots');
  const hotspots = hr.int(2, 4);
  for (let h = 0; h < hotspots; h++) {
    const c0 = hr.int(0, n - 1);
    const plate = plates[plateOf[c0]!]!;
    const len = Math.hypot(plate.dx, plate.dy) || 1;
    const steps = hr.int(3, 5);
    for (let i = 0; i < steps; i++) {
      // Older islands trail behind, smaller.
      const cx = mesh.x[c0]! - (plate.dx / len) * 130 * i;
      const cy = mesh.y[c0]! - (plate.dy / len) * 130 * i;
      const amp = (plate.continental ? 0.35 : 0.85) * (1 - i / (steps + 1));
      let peak = -1;
      let peakD = Infinity;
      for (let c = 0; c < n; c++) {
        const d = Math.hypot(mesh.x[c]! - cx, mesh.y[c]! - cy);
        if (d < 120) uplift[c] = uplift[c]! + amp * Math.exp(-((d / 60) ** 2));
        if (d < peakD) {
          peakD = d;
          peak = c;
        }
      }
      if (i === 0 && peak >= 0) volcanoes.push({ cell: peak, kind: 'hotspot' });
    }
  }

  // 7. Volcanoes on the riding side of subduction zones and arcs, spaced apart.
  const candidates: number[] = [];
  for (let c = 0; c < n; c++) {
    const s = source[c]!;
    if (s < 0) continue;
    const kind = boundary[s]!;
    const km = boundaryKm[c]!;
    if ((kind === Boundary.Subduction && km > 50 && km < 140) || (kind === Boundary.IslandArc && km < 60) || (kind === Boundary.Rift && km < 30)) {
      candidates.push(c);
    }
  }
  const vr = r.fork('volcanoes');
  vr.shuffle(candidates);
  for (const c of candidates) {
    if (volcanoes.length >= 14) break;
    if (!vr.chance(0.25)) continue;
    if (volcanoes.some((v) => Math.hypot(mesh.x[v.cell]! - mesh.x[c]!, mesh.y[v.cell]! - mesh.y[c]!) < 260)) continue;
    const kind = boundary[source[c]!]!;
    volcanoes.push({ cell: c, kind: kind === Boundary.Rift ? 'rift' : 'arc' });
  }
  volcanoes.sort((a, b) => a.cell - b.cell);

  // 8. Geology record: one feature per boundary kind per pair of plates.
  const byKey = new Map<string, GeoFeature>();
  for (let c = 0; c < n; c++) {
    if (!boundary[c]) continue;
    const a = plateOf[c]!;
    const b = partner[c]!;
    const key = `${boundary[c]}:${a}:${b}`;
    let f = byKey.get(key);
    if (!f) byKey.set(key, (f = { id: 0, kind: boundary[c]! as Boundary, plates: [a, b], cells: [] }));
    f.cells.push(c);
  }
  const features = [...byKey.values()]
    .filter((f) => f.cells.length >= 3)
    .sort((x, y) => y.cells.length - x.cells.length || x.cells[0]! - y.cells[0]!)
    .map((f, id) => ({ ...f, id }));

  return { plates, plateOf, uplift, boundary: shaped, boundaryKm, features, volcanoes };
}
