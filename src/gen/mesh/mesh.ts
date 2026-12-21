import { Delaunay } from 'd3-delaunay';
import type { Rng } from '../rng';
import type { Settings } from '../settings';

/**
 * Stage 1: the Voronoi mesh (DESIGN.md §4.1).
 *
 * Jittered grid, one round of Lloyd relaxation, then Delaunay/Voronoi.
 * Fixed passes only; no "relax until it settles".
 * Everything is stored as plain typed arrays so later stages and the worker
 * boundary never see d3 objects.
 */
export interface Mesh {
  /** Number of cells. */
  count: number;
  widthKm: number;
  heightKm: number;
  /** Cell centres (the relaxed sites), in km. */
  x: Float32Array;
  y: Float32Array;
  /** Cell area in km². */
  area: Float32Array;
  /** 1 if the cell touches the map edge. */
  edge: Uint8Array;
  /** Neighbour graph, compressed: neighbours of i are nbrIndex[nbrOffset[i] .. nbrOffset[i+1]). */
  nbrOffset: Uint32Array;
  nbrIndex: Uint32Array;
  /** Cell outlines, compressed: vertices of i are polyXY[2*polyOffset[i] .. 2*polyOffset[i+1]), as x,y pairs, not closed. */
  polyOffset: Uint32Array;
  polyXY: Float32Array;
}

/** How far a grid point may move from its grid slot, as a share of the spacing. */
const JITTER = 0.45;

export function buildMesh(settings: Settings, rng: Rng): Mesh {
  const { widthKm: W, heightKm: H } = settings;
  const bounds: [number, number, number, number] = [0, 0, W, H];

  // Jittered grid with about `cells` points.
  const spacing = Math.sqrt((W * H) / settings.cells);
  const cols = Math.max(2, Math.round(W / spacing));
  const rows = Math.max(2, Math.round(H / spacing));
  const sx = W / cols;
  const sy = H / rows;
  const n = cols * rows;
  const pts = new Float64Array(n * 2);
  for (let r = 0, i = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++, i++) {
      pts[2 * i] = (c + 0.5 + rng.range(-JITTER, JITTER)) * sx;
      pts[2 * i + 1] = (r + 0.5 + rng.range(-JITTER, JITTER)) * sy;
    }
  }

  // One round of Lloyd relaxation: move each point to its cell's centroid.
  {
    const voronoi = new Delaunay(pts).voronoi(bounds);
    for (let i = 0; i < n; i++) {
      const poly = voronoi.cellPolygon(i);
      if (!poly) continue;
      const [cx, cy] = centroid(poly);
      pts[2 * i] = cx;
      pts[2 * i + 1] = cy;
    }
  }

  const delaunay = new Delaunay(pts);
  const voronoi = delaunay.voronoi(bounds);

  const x = new Float32Array(n);
  const y = new Float32Array(n);
  const area = new Float32Array(n);
  const edge = new Uint8Array(n);
  const nbrOffset = new Uint32Array(n + 1);
  const nbrList: number[] = [];
  const polyOffset = new Uint32Array(n + 1);
  const polyList: number[] = [];
  const eps = 1e-6;

  for (let i = 0; i < n; i++) {
    x[i] = pts[2 * i]!;
    y[i] = pts[2 * i + 1]!;

    // Voronoi neighbours, sorted so the order never depends on d3 internals.
    const nb = Array.from(voronoi.neighbors(i)).sort((a, b) => a - b);
    nbrList.push(...nb);
    nbrOffset[i + 1] = nbrList.length;

    const poly = voronoi.cellPolygon(i);
    if (poly) {
      // d3 closes the ring by repeating the first vertex; drop it.
      for (let k = 0; k < poly.length - 1; k++) {
        const [px, py] = poly[k]!;
        polyList.push(px, py);
        if (px < eps || py < eps || px > W - eps || py > H - eps) edge[i] = 1;
      }
      area[i] = Math.abs(signedArea(poly));
    }
    polyOffset[i + 1] = polyList.length / 2;
  }

  return {
    count: n,
    widthKm: W,
    heightKm: H,
    x,
    y,
    area,
    edge,
    nbrOffset,
    nbrIndex: Uint32Array.from(nbrList),
    polyOffset,
    polyXY: Float32Array.from(polyList),
  };
}

type Ring = ArrayLike<ArrayLike<number>>;

function signedArea(ring: Ring): number {
  let a = 0;
  for (let k = 0; k < ring.length - 1; k++) {
    const p = ring[k]!;
    const q = ring[k + 1]!;
    a += p[0]! * q[1]! - q[0]! * p[1]!;
  }
  return a / 2;
}

function centroid(ring: Ring): [number, number] {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let k = 0; k < ring.length - 1; k++) {
    const p = ring[k]!;
    const q = ring[k + 1]!;
    const cross = p[0]! * q[1]! - q[0]! * p[1]!;
    a += cross;
    cx += (p[0]! + q[0]!) * cross;
    cy += (p[1]! + q[1]!) * cross;
  }
  if (a === 0) return [ring[0]![0]!, ring[0]![1]!];
  return [cx / (3 * a), cy / (3 * a)];
}
