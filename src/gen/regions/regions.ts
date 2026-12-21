import { Biome } from '../biomes/biomes';
import type { World } from '../world';

/**
 * Named regions (DESIGN.md §5): neighbouring cells of the same kind merge
 * into one forest, range, desert or sea, which the map draws as one shape
 * and the UI can click. Fixed passes only: classify, flood-fill, fold tiny
 * pieces into a neighbour once, split the open sea into a few seas.
 */
export const RegionKind = {
  Sea: 0,
  Lake: 1,
  Mountains: 2,
  Hills: 3,
  Forest: 4,
  Jungle: 5,
  Desert: 6,
  Plains: 7,
  Tundra: 8,
  Ice: 9,
  Marsh: 10,
  SaltFlat: 11,
} as const;
export type RegionKind = (typeof RegionKind)[keyof typeof RegionKind];

export const REGION_KIND_NAMES: Record<RegionKind, string> = {
  [RegionKind.Sea]: 'sea',
  [RegionKind.Lake]: 'lake',
  [RegionKind.Mountains]: 'mountains',
  [RegionKind.Hills]: 'hills',
  [RegionKind.Forest]: 'forest',
  [RegionKind.Jungle]: 'jungle',
  [RegionKind.Desert]: 'desert',
  [RegionKind.Plains]: 'plains',
  [RegionKind.Tundra]: 'tundra',
  [RegionKind.Ice]: 'ice',
  [RegionKind.Marsh]: 'marsh',
  [RegionKind.SaltFlat]: 'salt flat',
};

export const MOUNTAIN_ELEVATION = 0.52;
export const HILL_ELEVATION = 0.36;

export interface Region {
  id: number;
  kind: RegionKind;
  /** Number of cells and area in km². */
  cells: number;
  areaKm2: number;
  /** The cell deepest inside the region: where its label goes. */
  labelCell: number;
  /** Main axis (radians, 0 = east) and its length in km, for labels along a range. */
  angle: number;
  lengthKm: number;
  /** Filled in after history, by whoever settled near it first. */
  name: string;
  /** English meaning, when the name is in a made-up tongue. */
  meaning: string;
  /** Culture that named it, or -1. */
  namedBy: number;
  /** Realm that first held it (and so named it), or -1 for seas and empty land. */
  namedByRealm: number;
  /** Year that realm first held it. */
  namedYear: number;
}

export interface Regions {
  /** Region id per cell. */
  regionOf: Int32Array;
  regions: Region[];
}

type GeoWorld = Pick<World, 'mesh' | 'elevation' | 'biome'>;

export function classifyCell(world: GeoWorld, c: number): RegionKind {
  const b = world.biome[c]!;
  if (world.elevation.water[c]) return b === Biome.Lake ? RegionKind.Lake : RegionKind.Sea;
  const e = world.elevation.elevation[c]!;
  if (b === Biome.Ice) return RegionKind.Ice;
  if (b === Biome.SaltFlat) return RegionKind.SaltFlat;
  if (b === Biome.Marsh) return RegionKind.Marsh;
  if (e > MOUNTAIN_ELEVATION) return RegionKind.Mountains;
  if (b === Biome.TropicalRainforest || b === Biome.TropicalSeasonalForest) return RegionKind.Jungle;
  if (b === Biome.Taiga || b === Biome.MixedForest || b === Biome.TemperateForest || b === Biome.TemperateRainforest) return RegionKind.Forest;
  if (e > HILL_ELEVATION) return RegionKind.Hills;
  if (b === Biome.HotDesert) return RegionKind.Desert;
  if (b === Biome.Tundra) return RegionKind.Tundra;
  return RegionKind.Plains;
}

const isWater = (k: RegionKind) => k === RegionKind.Sea || k === RegionKind.Lake;

export function buildRegions(world: GeoWorld): Regions {
  const { mesh } = world;
  const n = mesh.count;
  const kind = new Uint8Array(n);
  for (let c = 0; c < n; c++) kind[c] = classifyCell(world, c);

  // 1. Flood-fill connected cells of one kind.
  const comp = new Int32Array(n).fill(-1);
  const compKind: number[] = [];
  const compSize: number[] = [];
  const stack: number[] = [];
  for (let s = 0; s < n; s++) {
    if (comp[s] !== -1) continue;
    const id = compKind.length;
    compKind.push(kind[s]!);
    let size = 0;
    comp[s] = id;
    stack.push(s);
    while (stack.length) {
      const c = stack.pop()!;
      size++;
      for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) {
        const nb = mesh.nbrIndex[k]!;
        if (comp[nb] === -1 && kind[nb] === kind[c]) {
          comp[nb] = id;
          stack.push(nb);
        }
      }
    }
    compSize.push(size);
  }

  // 2. Fold tiny land pieces into the neighbour they share most edges with. One pass, smallest first.
  const minCells = Math.max(4, Math.round(n / 2500));
  const parent = compKind.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
    return i;
  };
  const cellsOf: number[][] = compKind.map(() => []);
  for (let c = 0; c < n; c++) cellsOf[comp[c]!]!.push(c);
  const order = compKind.map((_, i) => i).sort((a, b) => compSize[a]! - compSize[b]! || a - b);
  for (const id of order) {
    if (compSize[id]! >= minCells || isWater(compKind[id] as RegionKind)) continue;
    const shared = new Map<number, number>();
    for (const c of cellsOf[id]!) {
      for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) {
        const other = find(comp[mesh.nbrIndex[k]!]!);
        if (other === find(id) || isWater(compKind[other] as RegionKind)) continue;
        shared.set(other, (shared.get(other) ?? 0) + 1);
      }
    }
    let best = -1;
    let bestCount = 0;
    for (const [other, count] of shared) {
      if (count > bestCount || (count === bestCount && other < best)) {
        best = other;
        bestCount = count;
      }
    }
    if (best >= 0) {
      const root = find(id);
      parent[root] = best;
      compSize[best] = compSize[best]! + compSize[root]!;
    }
  }

  // 3. Renumber merged components into regions; the absorbing piece's kind wins.
  const regionOf = new Int32Array(n);
  const rootToRegion = new Map<number, number>();
  const regionKind: RegionKind[] = [];
  for (let c = 0; c < n; c++) {
    const root = find(comp[c]!);
    let r = rootToRegion.get(root);
    if (r === undefined) {
      r = regionKind.length;
      rootToRegion.set(root, r);
      regionKind.push(compKind[root] as RegionKind);
    }
    regionOf[c] = r;
  }

  // 4. A big open sea becomes a few seas, and endless plains a few plains:
  //    cells go to the nearest of a few far-apart centres.
  splitLarge(world, regionOf, regionKind, RegionKind.Sea, SEA_AREA_KM2);
  splitLarge(world, regionOf, regionKind, RegionKind.Plains, PLAINS_AREA_KM2);

  return { regionOf, regions: describeRegions(world, regionOf, regionKind) };
}

const SEA_AREA_KM2 = 1_100_000;
const PLAINS_AREA_KM2 = 450_000;

function splitLarge(world: GeoWorld, regionOf: Int32Array, regionKind: RegionKind[], kind: RegionKind, areaEach: number) {
  const { mesh } = world;
  const n = mesh.count;
  const originalCount = regionKind.length;
  for (let r = 0; r < originalCount; r++) {
    if (regionKind[r] !== kind) continue;
    const cells: number[] = [];
    let area = 0;
    for (let c = 0; c < n; c++) {
      if (regionOf[c] === r) {
        cells.push(c);
        area += mesh.area[c]!;
      }
    }
    const k = Math.max(1, Math.min(5, Math.round(area / areaEach)));
    if (k === 1) continue;
    // Farthest-point centres, starting from the cell farthest from the map's middle.
    const cx = mesh.widthKm / 2;
    const cy = mesh.heightKm / 2;
    let first = cells[0]!;
    let far = -1;
    for (const c of cells) {
      const d = (mesh.x[c]! - cx) ** 2 + (mesh.y[c]! - cy) ** 2;
      if (d > far) {
        far = d;
        first = c;
      }
    }
    const centres = [first];
    const nearest = new Float64Array(cells.length).fill(Infinity);
    while (centres.length < k) {
      const last = centres[centres.length - 1]!;
      let pick = cells[0]!;
      let pickD = -1;
      cells.forEach((c, i) => {
        const d = (mesh.x[c]! - mesh.x[last]!) ** 2 + (mesh.y[c]! - mesh.y[last]!) ** 2;
        if (d < nearest[i]!) nearest[i] = d;
        if (nearest[i]! > pickD) {
          pickD = nearest[i]!;
          pick = c;
        }
      });
      centres.push(pick);
    }
    const ids = centres.map((_, i) => (i === 0 ? r : regionKind.push(kind) - 1));
    for (const c of cells) {
      let best = 0;
      let bestD = Infinity;
      centres.forEach((ce, i) => {
        const d = (mesh.x[c]! - mesh.x[ce]!) ** 2 + (mesh.y[c]! - mesh.y[ce]!) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      });
      regionOf[c] = ids[best]!;
    }
  }
}

function describeRegions(world: GeoWorld, regionOf: Int32Array, regionKind: RegionKind[]): Region[] {
  const { mesh } = world;
  const n = mesh.count;
  const R = regionKind.length;
  const cells = new Int32Array(R);
  const area = new Float64Array(R);
  const sx = new Float64Array(R);
  const sy = new Float64Array(R);
  for (let c = 0; c < n; c++) {
    const r = regionOf[c]!;
    cells[r] = cells[r]! + 1;
    area[r] = area[r]! + mesh.area[c]!;
    sx[r] = sx[r]! + mesh.x[c]!;
    sy[r] = sy[r]! + mesh.y[c]!;
  }
  // Main axis from the covariance of cell positions.
  const sxx = new Float64Array(R);
  const syy = new Float64Array(R);
  const sxy = new Float64Array(R);
  for (let c = 0; c < n; c++) {
    const r = regionOf[c]!;
    const dx = mesh.x[c]! - sx[r]! / cells[r]!;
    const dy = mesh.y[c]! - sy[r]! / cells[r]!;
    sxx[r] = sxx[r]! + dx * dx;
    syy[r] = syy[r]! + dy * dy;
    sxy[r] = sxy[r]! + dx * dy;
  }

  // Depth inside each region: hops from its edge, by one multi-source BFS.
  const depth = new Int32Array(n).fill(-1);
  let frontier: number[] = [];
  for (let c = 0; c < n; c++) {
    // The map's border counts as an edge too, so sea labels stay off the frame.
    let edge = mesh.edge[c] === 1;
    for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]! && !edge; k++) edge = regionOf[mesh.nbrIndex[k]!] !== regionOf[c];
    if (edge) {
      depth[c] = 0;
      frontier.push(c);
    }
  }
  while (frontier.length) {
    const next: number[] = [];
    for (const c of frontier) {
      for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) {
        const nb = mesh.nbrIndex[k]!;
        if (depth[nb] === -1) {
          depth[nb] = depth[c]! + 1;
          next.push(nb);
        }
      }
    }
    frontier = next;
  }
  const labelCell = new Int32Array(R).fill(-1);
  const labelScore = new Float64Array(R).fill(-Infinity);
  for (let c = 0; c < n; c++) {
    const r = regionOf[c]!;
    // Deepest cell, nudged toward the middle of the region so ties fall in the centre.
    const mx = sx[r]! / cells[r]!;
    const my = sy[r]! / cells[r]!;
    const score = depth[c]! - Math.hypot(mesh.x[c]! - mx, mesh.y[c]! - my) / 1e4;
    if (score > labelScore[r]!) {
      labelScore[r] = score;
      labelCell[r] = c;
    }
  }

  const out: Region[] = [];
  for (let r = 0; r < R; r++) {
    const a = sxx[r]! / cells[r]!;
    const b = syy[r]! / cells[r]!;
    const d = sxy[r]! / cells[r]!;
    const angle = 0.5 * Math.atan2(2 * d, a - b);
    const major = (a + b) / 2 + Math.sqrt(((a - b) / 2) ** 2 + d * d);
    out.push({
      id: r,
      kind: regionKind[r]!,
      cells: cells[r]!,
      areaKm2: Math.round(area[r]!),
      labelCell: labelCell[r]!,
      angle,
      lengthKm: Math.round(4 * Math.sqrt(major)),
      name: '',
      meaning: '',
      namedBy: -1,
      namedByRealm: -1,
      namedYear: -1,
    });
  }
  return out;
}
