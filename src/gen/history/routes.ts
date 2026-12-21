import { MinHeap } from '../util/heap';
import type { World } from '../world';
import type { CostGraph } from './territory';

type GeoWorld = Pick<World, 'mesh' | 'elevation'>;

/** Edges already on a road cost this share of their normal price, so roads merge into networks. */
const ROAD_DISCOUNT = 0.5;

/**
 * Trade paths for the map's roads and sea routes. A* over the same cost
 * graph as territory, so roads follow valleys and fords. A fixed search per
 * trade link; nothing iterates.
 */
export class RouteFinder {
  private readonly heap: MinHeap;
  private readonly best: Float64Array;
  private readonly from: Int32Array;
  private readonly stamp: Uint32Array;
  private run = 0;
  /** Cost of the last path found. */
  lastCost = 0;
  /** Times each cell has carried a road, so later roads join earlier ones. */
  readonly roadUse: Uint16Array;

  constructor(
    private readonly world: GeoWorld,
    private readonly graph: CostGraph,
  ) {
    const n = world.mesh.count;
    this.heap = new MinHeap(n);
    this.best = new Float64Array(n);
    this.from = new Int32Array(n);
    this.stamp = new Uint32Array(n);
    this.roadUse = new Uint16Array(n);
  }

  /** Cells from a to b over land, or null if there is no land path within `maxCost`. */
  land(a: number, b: number, maxCost: number, commit = true): number[] | null {
    const { mesh } = this.world;
    const cost = this.graph.cost;
    const use = this.roadUse;
    const h = (c: number) => ROAD_DISCOUNT * Math.hypot(mesh.x[c]! - mesh.x[b]!, mesh.y[c]! - mesh.y[b]!);
    const path = this.search(a, b, maxCost, h, (c, k, nb) => {
      const step = cost[k]!;
      if (!Number.isFinite(step)) return Infinity;
      return use[c] && use[nb] ? step * ROAD_DISCOUNT : step;
    });
    if (path && commit) this.commit(path);
    return path;
  }

  /** Mark a land path as a road, so later roads join it. */
  commit(path: number[]): void {
    for (const c of path) this.roadUse[c] = Math.min(65535, this.roadUse[c]! + 1);
  }

  /** Cells from a to b by water (a and b are coastal land cells), or null. */
  sea(a: number, b: number, maxKm: number): number[] | null {
    const { mesh, elevation } = this.world;
    const water = elevation.water;
    const h = (c: number) => Math.hypot(mesh.x[c]! - mesh.x[b]!, mesh.y[c]! - mesh.y[b]!);
    return this.search(a, b, maxKm, h, (c, _k, nb) => {
      // Leave port, sail, enter port: land only at the two ends.
      if (!water[nb] && nb !== b) return Infinity;
      if (!water[c] && c !== a) return Infinity;
      const km = Math.hypot(mesh.x[c]! - mesh.x[nb]!, mesh.y[c]! - mesh.y[nb]!);
      // Ships keep a little off the coast.
      return water[nb] && elevation.elevation[nb]! > -0.02 ? km * 1.3 : km;
    });
  }

  private search(
    a: number,
    b: number,
    maxCost: number,
    h: (c: number) => number,
    edge: (c: number, k: number, nb: number) => number,
  ): number[] | null {
    const { mesh } = this.world;
    const run = ++this.run;
    const { best, from, stamp, heap } = this;
    heap.clear();
    stamp[a] = run;
    best[a] = 0;
    from[a] = -1;
    heap.push(a, h(a));
    while (heap.size > 0) {
      const c = heap.pop();
      if (c === b) break;
      const g = best[c]!;
      for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) {
        const nb = mesh.nbrIndex[k]!;
        const step = edge(c, k, nb);
        if (!Number.isFinite(step)) continue;
        const d = g + step;
        if (d > maxCost) continue;
        if (stamp[nb] !== run || d < best[nb]!) {
          stamp[nb] = run;
          best[nb] = d;
          from[nb] = c;
          heap.push(nb, d + h(nb));
        }
      }
    }
    if (stamp[b] !== run) return null;
    this.lastCost = best[b]!;
    const path: number[] = [];
    for (let c = b; c !== -1; c = from[c]!) path.push(c);
    return path.reverse();
  }
}
