import type { WorldApi } from '../gen/api';
import { fbm, saltOf } from './noise';

/**
 * Shapes the map draws, built once per world in world km: smoothed, wobbly
 * outlines of the land and of every region, river lines, and how deep each
 * cell sits inside its region. Paths are in km, so pan and zoom only change
 * the canvas transform.
 */
export interface Ring {
  /** x,y pairs in km, closed implicitly. */
  pts: Float64Array;
}

export interface RiverLine {
  pts: Float64Array;
  /** Flow share 0..1 at each point, for tapering. */
  flow: Float32Array;
}

export interface Geometry {
  /** Mean distance between cell centres, km. */
  spacing: number;
  salt: number;
  coast: Ring[];
  land: Path2D;
  regionRings: Ring[][];
  regionPath: Path2D[];
  rivers: RiverLine[];
  /** Hops from the edge of the cell's region (0 on the edge). */
  depth: Int32Array;
  /** Downhill direction per cell (unit vector) and slope. */
  gradX: Float32Array;
  gradY: Float32Array;
  slope: Float32Array;
  /** Voronoi vertex ids, and for each undirected cell edge its vertices and cells. */
  vx: Float64Array;
  vy: Float64Array;
  edges: { v1: Int32Array; v2: Int32Array; a: Int32Array; b: Int32Array };
}

const cache = new WeakMap<WorldApi, Geometry>();

export function geometry(api: WorldApi): Geometry {
  const hit = cache.get(api);
  if (hit) return hit;
  const g = build(api);
  cache.set(api, g);
  return g;
}

function build(api: WorldApi): Geometry {
  const n = api.cellCount;
  const L = api.layers();
  const { widthKm: W, heightKm: H } = api.size;
  const spacing = Math.sqrt((W * H) / n);
  const salt = saltOf(api.seed);

  // Vertex ids: the same Voronoi corner in neighbouring cells gets one id.
  const vertexId = new Map<string, number>();
  const vxs: number[] = [];
  const vys: number[] = [];
  const polyStart = new Int32Array(n + 1);
  const polyV: number[] = [];
  for (let c = 0; c < n; c++) {
    polyStart[c] = polyV.length;
    const p = api.cellPolygon(c);
    for (let i = 0; i < p.length; i += 2) {
      const key = `${Math.round(p[i]! * 100)},${Math.round(p[i + 1]! * 100)}`;
      let id = vertexId.get(key);
      if (id === undefined) {
        id = vxs.length;
        vertexId.set(key, id);
        vxs.push(p[i]!);
        vys.push(p[i + 1]!);
      }
      // Drop repeated corners, which clipping can leave behind.
      if (polyV.length > polyStart[c]! && polyV[polyV.length - 1] === id) continue;
      polyV.push(id);
    }
    if (polyV.length - polyStart[c]! > 1 && polyV[polyV.length - 1] === polyV[polyStart[c]!]) polyV.pop();
  }
  polyStart[n] = polyV.length;
  const V = vxs.length;
  const vx = Float64Array.from(vxs);
  const vy = Float64Array.from(vys);

  // Undirected edges and the cells either side.
  const edgeIndex = new Map<number, number>();
  const e1: number[] = [];
  const e2: number[] = [];
  const ea: number[] = [];
  const eb: number[] = [];
  const keyOf = (u: number, v: number) => (u < v ? u * V + v : v * V + u);
  for (let c = 0; c < n; c++) {
    const s = polyStart[c]!;
    const len = polyStart[c + 1]! - s;
    for (let i = 0; i < len; i++) {
      const u = polyV[s + i]!;
      const v = polyV[s + ((i + 1) % len)]!;
      const k = keyOf(u, v);
      const e = edgeIndex.get(k);
      if (e === undefined) {
        edgeIndex.set(k, e1.length);
        e1.push(u);
        e2.push(v);
        ea.push(c);
        eb.push(-1);
      } else eb[e] = c;
    }
  }
  const otherSide = (c: number, u: number, v: number) => {
    const e = edgeIndex.get(keyOf(u, v))!;
    return ea[e] === c ? eb[e]! : ea[e]!;
  };

  const onBorder = (x: number, y: number) => x < 0.01 || y < 0.01 || x > W - 0.01 || y > H - 0.01;

  /** Closed outlines of every class of cells, as vertex id loops. */
  const boundaryRings = (classOf: ArrayLike<number>, want: (cls: number) => boolean) => {
    const next = new Map<number, Map<number, number>>();
    for (let c = 0; c < n; c++) {
      const cls = classOf[c]!;
      if (!want(cls)) continue;
      const s = polyStart[c]!;
      const len = polyStart[c + 1]! - s;
      for (let i = 0; i < len; i++) {
        const u = polyV[s + i]!;
        const v = polyV[s + ((i + 1) % len)]!;
        const o = otherSide(c, u, v);
        if (o >= 0 && classOf[o] === cls) continue;
        let m = next.get(cls);
        if (!m) next.set(cls, (m = new Map()));
        m.set(u, v);
      }
    }
    const out = new Map<number, number[][]>();
    for (const [cls, m] of next) {
      const loops: number[][] = [];
      for (const start of [...m.keys()].sort((a, b) => a - b)) {
        if (!m.has(start)) continue;
        const loop: number[] = [];
        let u = start;
        while (m.has(u)) {
          loop.push(u);
          const v = m.get(u)!;
          m.delete(u);
          u = v;
        }
        if (loop.length >= 3) loops.push(loop);
      }
      out.set(cls, loops);
    }
    return out;
  };

  const wobbleAmp = 0.22 * spacing;
  const wobbleFreq = 1 / (1.3 * spacing);
  const smoothRing = (loop: number[]): Ring => {
    let xs = loop.map((v) => vx[v]!);
    let ys = loop.map((v) => vy[v]!);
    let pin = xs.map((x, i) => onBorder(x, ys[i]!));
    for (let it = 0; it < 3; it++) [xs, ys, pin] = chaikin(xs, ys, pin, true);
    const pts = new Float64Array(xs.length * 2);
    for (let i = 0; i < xs.length; i++) {
      let x = xs[i]!;
      let y = ys[i]!;
      if (!pin[i]) {
        x += wobbleAmp * fbm(x * wobbleFreq, y * wobbleFreq, 3, salt + 1);
        y += wobbleAmp * fbm(x * wobbleFreq, y * wobbleFreq, 3, salt + 2);
      }
      pts[2 * i] = x;
      pts[2 * i + 1] = y;
    }
    return { pts };
  };

  // The coast: land against water.
  const landClass = new Uint8Array(n);
  for (let c = 0; c < n; c++) landClass[c] = L.water[c] ? 0 : 1;
  const coast = (boundaryRings(landClass, (c) => c === 1).get(1) ?? []).map(smoothRing);
  const land = new Path2D();
  for (const r of coast) addRing(land, r);

  // Regions.
  const regionCount = api.regions().length;
  const byRegion = boundaryRings(L.regionOf, () => true);
  const regionRings: Ring[][] = [];
  const regionPath: Path2D[] = [];
  for (let r = 0; r < regionCount; r++) {
    const rings = (byRegion.get(r) ?? []).map(smoothRing);
    regionRings.push(rings);
    const p = new Path2D();
    for (const ring of rings) addRing(p, ring);
    regionPath.push(p);
  }

  // Depth inside each region, in hops from its edge.
  const depth = new Int32Array(n).fill(-1);
  let frontier: number[] = [];
  for (let c = 0; c < n; c++) {
    let edge = false;
    for (const nb of api.neighbours(c)) if (L.regionOf[nb] !== L.regionOf[c]) edge = true;
    if (edge || api.isEdgeCell(c)) {
      depth[c] = 0;
      frontier.push(c);
    }
  }
  while (frontier.length) {
    const nextFrontier: number[] = [];
    for (const c of frontier) {
      for (const nb of api.neighbours(c)) {
        if (depth[nb] !== -1) continue;
        depth[nb] = depth[c]! + 1;
        nextFrontier.push(nb);
      }
    }
    frontier = nextFrontier;
  }

  // Slope per cell: least-squares gradient of elevation over the neighbours.
  const gradX = new Float32Array(n);
  const gradY = new Float32Array(n);
  const slope = new Float32Array(n);
  for (let c = 0; c < n; c++) {
    const [cx, cy] = api.cellCenter(c);
    let gx = 0;
    let gy = 0;
    for (const nb of api.neighbours(c)) {
      const [nx, ny] = api.cellCenter(nb);
      const dx = nx - cx;
      const dy = ny - cy;
      const d2 = dx * dx + dy * dy;
      const de = Math.max(0, L.elevation[nb]!) - Math.max(0, L.elevation[c]!);
      gx += (de * dx) / d2;
      gy += (de * dy) / d2;
    }
    const len = Math.hypot(gx, gy);
    slope[c] = len * spacing;
    gradX[c] = len > 0 ? -gx / len : 0;
    gradY[c] = len > 0 ? -gy / len : 0;
  }

  return {
    spacing,
    salt,
    coast,
    land,
    regionRings,
    regionPath,
    rivers: buildRivers(api, spacing, salt),
    depth,
    gradX,
    gradY,
    slope,
    vx,
    vy,
    edges: { v1: Int32Array.from(e1), v2: Int32Array.from(e2), a: Int32Array.from(ea), b: Int32Array.from(eb) },
  };
}

/**
 * Smooth an open line through points in km (ends stay put) and give it the
 * same hand-drawn wobble as region edges.
 */
export function smoothLine(g: Geometry, xs: number[], ys: number[], iterations = 2, wobble = 1): Float64Array {
  let pin = xs.map((_, i) => i === 0 || i === xs.length - 1);
  for (let it = 0; it < iterations; it++) [xs, ys, pin] = chaikin(xs, ys, pin, false);
  const amp = 0.22 * g.spacing * wobble;
  const f = 1 / (1.3 * g.spacing);
  const pts = new Float64Array(xs.length * 2);
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i]!;
    const y = ys[i]!;
    pts[2 * i] = pin[i] || !amp ? x : x + amp * fbm(x * f, y * f, 3, g.salt + 1);
    pts[2 * i + 1] = pin[i] || !amp ? y : y + amp * fbm(x * f, y * f, 3, g.salt + 2);
  }
  return pts;
}

/** Join undirected segments into the longest simple runs: chains break where three or more meet. */
export function chainSegments(segs: [number, number][]): number[][] {
  const adj = new Map<number, number[]>();
  for (const [u, v] of segs) {
    if (!adj.has(u)) adj.set(u, []);
    if (!adj.has(v)) adj.set(v, []);
    adj.get(u)!.push(v);
    adj.get(v)!.push(u);
  }
  const used = new Set<string>();
  const key = (u: number, v: number) => (u < v ? `${u},${v}` : `${v},${u}`);
  const out: number[][] = [];
  const walk = (start: number, next: number) => {
    const chain = [start];
    let prev = start;
    let cur = next;
    used.add(key(prev, cur));
    for (;;) {
      chain.push(cur);
      const nbrs = adj.get(cur)!;
      if (nbrs.length !== 2) break;
      const nxt = nbrs[0] === prev ? nbrs[1]! : nbrs[0]!;
      if (used.has(key(cur, nxt))) break;
      used.add(key(cur, nxt));
      prev = cur;
      cur = nxt;
    }
    out.push(chain);
  };
  const nodes = [...adj.keys()].sort((a, b) => a - b);
  for (const u of nodes) {
    if (adj.get(u)!.length === 2) continue;
    for (const v of adj.get(u)!) if (!used.has(key(u, v))) walk(u, v);
  }
  // What is left are closed loops.
  for (const u of nodes) for (const v of adj.get(u)!) if (!used.has(key(u, v))) walk(u, v);
  return out;
}

/** Chaikin corner cutting; pinned points (on the map border) stay put. */
export function chaikin(xs: number[], ys: number[], pin: boolean[], closed: boolean): [number[], number[], boolean[]] {
  const n = xs.length;
  const ox: number[] = [];
  const oy: number[] = [];
  const op: boolean[] = [];
  const segs = closed ? n : n - 1;
  if (!closed) {
    ox.push(xs[0]!);
    oy.push(ys[0]!);
    op.push(true);
  }
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % n;
    if (closed && pin[i]) {
      ox.push(xs[i]!);
      oy.push(ys[i]!);
      op.push(true);
    }
    const both = pin[i]! && pin[j]!;
    ox.push(0.75 * xs[i]! + 0.25 * xs[j]!, 0.25 * xs[i]! + 0.75 * xs[j]!);
    oy.push(0.75 * ys[i]! + 0.25 * ys[j]!, 0.25 * ys[i]! + 0.75 * ys[j]!);
    op.push(both, both);
  }
  if (!closed) {
    ox.push(xs[n - 1]!);
    oy.push(ys[n - 1]!);
    op.push(true);
  }
  return [ox, oy, op];
}

function addRing(p: Path2D, r: Ring) {
  const a = r.pts;
  p.moveTo(a[0]!, a[1]!);
  for (let i = 2; i < a.length; i += 2) p.lineTo(a[i]!, a[i + 1]!);
  p.closePath();
}

/** Rivers as lines from each source down to the sea, split where they join; smoothed and meandering. */
function buildRivers(api: WorldApi, spacing: number, salt: number): RiverLine[] {
  const L = api.layers();
  const n = api.cellCount;
  let maxFlow = 0;
  const upstream = new Int32Array(n);
  for (let c = 0; c < n; c++) {
    if (!L.river[c] || L.water[c]) continue;
    maxFlow = Math.max(maxFlow, L.flow[c]!);
    const d = L.downhill[c]!;
    if (d >= 0 && L.river[d] && !L.water[d]) upstream[d] = upstream[d]! + 1;
  }
  const visited = new Uint8Array(n);
  const lines: RiverLine[] = [];
  const amp = 0.18 * spacing;
  const freq = 1 / (0.9 * spacing);
  // Sources first, biggest flow last, so main stems run unbroken from their longest source.
  const starts: number[] = [];
  for (let c = 0; c < n; c++) if (L.river[c] && !L.water[c] && upstream[c] === 0) starts.push(c);
  for (const s of starts) {
    const cells: number[] = [];
    let c = s;
    let mouth = -1;
    while (c >= 0) {
      cells.push(c);
      if (visited[c]) break;
      visited[c] = 1;
      const d = L.downhill[c]!;
      if (d < 0) break;
      if (L.water[d]) {
        mouth = d;
        break;
      }
      if (!L.river[d]) {
        cells.push(d);
        break;
      }
      c = d;
    }
    if (cells.length < 2 && mouth < 0) continue;
    let xs = cells.map((k) => api.cellCenter(k)[0]);
    let ys = cells.map((k) => api.cellCenter(k)[1]);
    let fl = cells.map((k) => Math.sqrt(L.flow[k]! / maxFlow));
    if (mouth >= 0) {
      const [mx, my] = api.cellCenter(mouth);
      const last = cells[cells.length - 1]!;
      const [lx, ly] = api.cellCenter(last);
      xs.push(lx + 0.6 * (mx - lx));
      ys.push(ly + 0.6 * (my - ly));
      fl.push(fl[fl.length - 1]!);
    }
    let pin = xs.map(() => false);
    for (let it = 0; it < 3; it++) {
      const before = fl;
      [xs, ys, pin] = chaikin(xs, ys, pin, false);
      // Flow follows the same cutting.
      const nf: number[] = [before[0]!];
      for (let i = 0; i < before.length - 1; i++) nf.push(0.75 * before[i]! + 0.25 * before[i + 1]!, 0.25 * before[i]! + 0.75 * before[i + 1]!);
      nf.push(before[before.length - 1]!);
      fl = nf;
    }
    const pts = new Float64Array(xs.length * 2);
    for (let i = 0; i < xs.length; i++) {
      const end = i === 0 || i === xs.length - 1;
      const x = xs[i]!;
      const y = ys[i]!;
      pts[2 * i] = end ? x : x + amp * fbm(x * freq, y * freq, 2, salt + 7);
      pts[2 * i + 1] = end ? y : y + amp * fbm(x * freq, y * freq, 2, salt + 8);
    }
    lines.push({ pts, flow: Float32Array.from(fl) });
  }
  return lines;
}
