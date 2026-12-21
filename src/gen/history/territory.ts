import { BIOME_INFO, type Biome } from '../biomes/biomes';
import type { World } from '../world';
import { MinHeap } from '../util/heap';

type GeoWorld = Pick<World, 'mesh' | 'elevation' | 'rivers' | 'biome'>;

/** Travel cost of each edge, precomputed: km scaled by terrain, rivers and mountains. */
export interface CostGraph {
  /** Same layout as mesh.nbrIndex. Infinity across water. */
  cost: Float32Array;
}

export function buildCostGraph(world: GeoWorld): CostGraph {
  const { mesh, elevation, rivers, biome } = world;
  const cost = new Float32Array(mesh.nbrIndex.length);
  for (let c = 0; c < mesh.count; c++) {
    for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) {
      const nb = mesh.nbrIndex[k]!;
      if (elevation.water[c] || elevation.water[nb]) {
        cost[k] = Infinity;
        continue;
      }
      const km = Math.hypot(mesh.x[c]! - mesh.x[nb]!, mesh.y[c]! - mesh.y[nb]!);
      const terrain = BIOME_INFO[biome[nb] as Biome].travel;
      const e = Math.max(elevation.elevation[c]!, elevation.elevation[nb]!);
      const mountains = 1 + 4 * Math.max(0, e - 0.45);
      // Crossing a river (not travelling along it) is slow, so borders like rivers.
      const along = rivers.downhill[c] === nb || rivers.downhill[nb] === c;
      const crossing = !along && (rivers.river[c] || rivers.river[nb]) ? 1.6 : 1;
      cost[k] = km * terrain * mountains * crossing;
    }
  }
  return { cost };
}

export interface TerritorySource {
  cell: number;
  realm: number;
  /** How far the settlement's influence reaches, in cost units (about km on open grassland). */
  reach: number;
}

/**
 * Each realm's influence spreads out from its settlements, slowed by
 * mountains, rivers and forest, so borders land on ridges and rivers.
 * One multi-source Dijkstra: a fixed amount of work, no iteration.
 */
export function computeTerritory(world: GeoWorld, graph: CostGraph, sources: TerritorySource[]): Int16Array {
  const { mesh } = world;
  const n = mesh.count;
  const owner = new Int16Array(n).fill(-1);
  const best = new Float64Array(n).fill(Infinity);
  const reachOf = new Float64Array(n);
  const heap = new MinHeap(n);
  for (const s of sources) {
    if (best[s.cell]! <= 0) continue;
    best[s.cell] = 0;
    owner[s.cell] = s.realm;
    reachOf[s.cell] = s.reach;
    heap.push(s.cell, 0);
  }
  const done = new Uint8Array(n);
  while (heap.size > 0) {
    const c = heap.pop();
    if (done[c]) continue;
    done[c] = 1;
    for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) {
      const nb = mesh.nbrIndex[k]!;
      const step = graph.cost[k]!;
      if (!Number.isFinite(step) || done[nb]) continue;
      // Normalised cost: the share of the source's reach used up so far.
      const d = best[c]! + step / reachOf[c]!;
      if (d < 1 && d < best[nb]!) {
        best[nb] = d;
        owner[nb] = owner[c]!;
        reachOf[nb] = reachOf[c]!;
        heap.push(nb, d);
      }
    }
  }
  return owner;
}
