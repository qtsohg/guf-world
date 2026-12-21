import type { World } from '../world';

/**
 * The one world API (DESIGN.md §12). UI, CLI, exports and later the AI read
 * the world only through this; they never reach into raw tables.
 */
export interface WorldApi {
  readonly version: string;
  readonly seed: string;
  readonly cellCount: number;
  readonly size: { widthKm: number; heightKm: number };
  cellCenter(cell: number): [number, number];
  cellArea(cell: number): number;
  isEdgeCell(cell: number): boolean;
  neighbours(cell: number): Uint32Array;
  /** Outline as flat x,y pairs in km (not closed). */
  cellPolygon(cell: number): Float32Array;
  /** Nearest cell to a point in km (brute force for now; a grid index comes with M1). */
  cellAt(xKm: number, yKm: number): number;
  summary(): WorldSummary;
}

export interface WorldSummary {
  version: string;
  seed: string;
  cells: number;
  sizeKm: [number, number];
  meanCellAreaKm2: number;
  meanNeighbours: number;
  timingsMs: Record<string, number>;
}

export function worldApi(world: World): WorldApi {
  const m = world.mesh;
  return {
    version: world.generatorVersion,
    seed: world.settings.seed,
    cellCount: m.count,
    size: { widthKm: m.widthKm, heightKm: m.heightKm },
    cellCenter: (c) => [m.x[c]!, m.y[c]!],
    cellArea: (c) => m.area[c]!,
    isEdgeCell: (c) => m.edge[c] === 1,
    neighbours: (c) => m.nbrIndex.subarray(m.nbrOffset[c]!, m.nbrOffset[c + 1]!),
    cellPolygon: (c) => m.polyXY.subarray(2 * m.polyOffset[c]!, 2 * m.polyOffset[c + 1]!),
    cellAt(px, py) {
      let best = 0;
      let bestD = Infinity;
      for (let i = 0; i < m.count; i++) {
        const dx = m.x[i]! - px;
        const dy = m.y[i]! - py;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      return best;
    },
    summary() {
      let area = 0;
      for (let i = 0; i < m.count; i++) area += m.area[i]!;
      return {
        version: world.generatorVersion,
        seed: world.settings.seed,
        cells: m.count,
        sizeKm: [m.widthKm, m.heightKm],
        meanCellAreaKm2: area / m.count,
        meanNeighbours: m.nbrIndex.length / m.count,
        timingsMs: { ...world.timings },
      };
    },
  };
}
