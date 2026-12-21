import type { SettlementState, WorldApi } from '../gen/api';
import { BIOME_COLOUR, realmColour } from './palette';
import { toScreen, type View } from './view';

/**
 * The M1 map: flat biome colours, rivers, realm tints and borders, and
 * settlement dots. Terrain is cached per view; realms are redrawn per year.
 */
export interface MapOverlay {
  year: number;
  hoverCell: number | null;
  selected: number | null;
  /** Cell to ring, e.g. the place of a highlighted event. */
  focusCell: number | null;
}

interface Edge {
  a: number;
  b: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const edgeCache = new WeakMap<WorldApi, Edge[]>();

/** Shared Voronoi edges between neighbouring cells, found once per world. */
function sharedEdges(api: WorldApi): Edge[] {
  const hit = edgeCache.get(api);
  if (hit) return hit;
  const edges: Edge[] = [];
  for (let a = 0; a < api.cellCount; a++) {
    const pa = api.cellPolygon(a);
    for (const b of api.neighbours(a)) {
      if (b <= a) continue;
      const pb = api.cellPolygon(b);
      const common: number[] = [];
      for (let i = 0; i < pa.length && common.length < 4; i += 2) {
        for (let j = 0; j < pb.length; j += 2) {
          if (Math.abs(pa[i]! - pb[j]!) < 1e-3 && Math.abs(pa[i + 1]! - pb[j + 1]!) < 1e-3) {
            common.push(pa[i]!, pa[i + 1]!);
            break;
          }
        }
      }
      if (common.length >= 4) edges.push({ a, b, x1: common[0]!, y1: common[1]!, x2: common[2]!, y2: common[3]! });
    }
  }
  edgeCache.set(api, edges);
  return edges;
}

function tracePolygon(ctx: CanvasRenderingContext2D, api: WorldApi, view: View, cell: number) {
  const p = api.cellPolygon(cell);
  ctx.moveTo(view.offsetX + p[0]! * view.scale, view.offsetY + p[1]! * view.scale);
  for (let k = 2; k < p.length; k += 2) ctx.lineTo(view.offsetX + p[k]! * view.scale, view.offsetY + p[k + 1]! * view.scale);
  ctx.closePath();
}

/** Terrain: biomes, sea depth, relief shading, coast and rivers. Expensive; cache the result. */
export function drawTerrain(ctx: CanvasRenderingContext2D, api: WorldApi, view: View): void {
  const L = api.layers();
  const n = api.cellCount;
  ctx.fillStyle = '#e9dfc7';
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  for (let c = 0; c < n; c++) {
    const [r, g, b] = BIOME_COLOUR[L.biome[c]!]!;
    const e = L.elevation[c]!;
    let k: number;
    if (L.water[c]) k = 1.08 + 0.55 * e; // deeper is darker
    else k = 1.02 - 0.35 * Math.max(0, e - 0.25); // highlands darker, peaks turn grey-brown
    const mix = !L.water[c] && e > 0.55 ? Math.min(1, (e - 0.55) * 2.2) : 0;
    const rr = (1 - mix) * r * k + mix * 150;
    const gg = (1 - mix) * g * k + mix * 136;
    const bb = (1 - mix) * b * k + mix * 118;
    ctx.fillStyle = `rgb(${rr | 0},${gg | 0},${bb | 0})`;
    ctx.beginPath();
    tracePolygon(ctx, api, view, c);
    ctx.fill();
    ctx.strokeStyle = ctx.fillStyle; // hide hairline seams between cells
    ctx.lineWidth = 0.6;
    ctx.stroke();
  }

  // Coastline.
  ctx.strokeStyle = 'rgba(40, 70, 90, 0.75)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  for (const e of sharedEdges(api)) {
    if (L.water[e.a] === L.water[e.b]) continue;
    const [x1, y1] = toScreen(view, e.x1, e.y1);
    const [x2, y2] = toScreen(view, e.x2, e.y2);
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
  }
  ctx.stroke();

  // Rivers: cell centre to the cell it drains into, wider with more water.
  let maxFlow = 0;
  for (let c = 0; c < n; c++) if (L.river[c]) maxFlow = Math.max(maxFlow, L.flow[c]!);
  ctx.strokeStyle = 'rgb(70, 120, 165)';
  ctx.lineCap = 'round';
  for (let c = 0; c < n; c++) {
    if (!L.river[c]) continue;
    const d = L.downhill[c]!;
    if (d < 0) continue;
    const [x1, y1] = toScreen(view, ...api.cellCenter(c));
    const [x2, y2] = toScreen(view, ...api.cellCenter(d));
    ctx.lineWidth = 0.6 + 2.2 * Math.sqrt(L.flow[c]! / maxFlow);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
}

/** Realm tints and borders for one year. */
export function drawRealms(ctx: CanvasRenderingContext2D, api: WorldApi, view: View, year: number): void {
  const owner = api.territoryAt(year);
  ctx.globalAlpha = 0.22;
  for (let c = 0; c < api.cellCount; c++) {
    const o = owner[c]!;
    if (o < 0) continue;
    ctx.fillStyle = realmColour(o);
    ctx.beginPath();
    tracePolygon(ctx, api, view, c);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.setLineDash([5, 2, 1.5, 2]);
  ctx.lineWidth = 1.4;
  for (const e of sharedEdges(api)) {
    const a = owner[e.a]!;
    const b = owner[e.b]!;
    if (a === b) continue;
    ctx.strokeStyle = realmColour(Math.max(a, b));
    const [x1, y1] = toScreen(view, e.x1, e.y1);
    const [x2, y2] = toScreen(view, e.x2, e.y2);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

const RADIUS = { village: 2.2, town: 3.6, city: 5.2, ruin: 3 } as const;

/** Settlement symbols and labels; returns what was drawn so the UI can hit-test it. */
export function drawSettlements(
  ctx: CanvasRenderingContext2D,
  api: WorldApi,
  view: View,
  overlay: MapOverlay,
): SettlementState[] {
  const list = api.settlementsAt(overlay.year);
  const capitals = new Set(api.realms().map((r) => r.capital));
  const order = [...list].sort((a, b) => a.population - b.population);
  for (const s of order) {
    const [x, y] = toScreen(view, ...api.cellCenter(s.cell));
    const r = RADIUS[s.tier];
    if (s.tier === 'ruin') {
      ctx.strokeStyle = 'rgba(70, 60, 50, 0.8)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(x - r, y - r);
      ctx.lineTo(x + r, y + r);
      ctx.moveTo(x + r, y - r);
      ctx.lineTo(x - r, y + r);
      ctx.stroke();
      continue;
    }
    ctx.fillStyle = s.tier === 'village' ? realmColour(s.realm) : '#f6efdc';
    ctx.strokeStyle = s.tier === 'village' ? 'rgba(30,20,10,0.6)' : realmColour(s.realm);
    ctx.lineWidth = s.tier === 'village' ? 0.6 : 2;
    ctx.beginPath();
    if (capitals.has(s.id) && s.tier !== 'village') {
      // Capitals: a square, like an atlas.
      ctx.rect(x - r, y - r, 2 * r, 2 * r);
    } else {
      ctx.arc(x, y, r, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.stroke();
  }

  // Labels for towns, cities and ruins, biggest first so they win the space.
  ctx.textBaseline = 'middle';
  const taken: [number, number, number, number][] = [];
  for (const s of [...order].reverse()) {
    if (s.tier === 'village') continue;
    const [x, y] = toScreen(view, ...api.cellCenter(s.cell));
    ctx.font = s.tier === 'city' ? 'bold 12px Georgia, serif' : s.tier === 'ruin' ? 'italic 10px Georgia, serif' : '11px Georgia, serif';
    const w = ctx.measureText(s.name).width;
    const box: [number, number, number, number] = [x + 7, y - 7, x + 7 + w, y + 7];
    if (taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue;
    taken.push(box);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(246, 239, 220, 0.85)';
    ctx.strokeText(s.name, x + 7, y);
    ctx.fillStyle = s.tier === 'ruin' ? '#5b5248' : '#2c2216';
    ctx.fillText(s.name, x + 7, y);
  }

  // Selection and focus rings.
  const ring = (cell: number, colour: string) => {
    const [x, y] = toScreen(view, ...api.cellCenter(cell));
    ctx.strokeStyle = colour;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(x, y, 10, 0, Math.PI * 2);
    ctx.stroke();
  };
  if (overlay.focusCell !== null) ring(overlay.focusCell, '#c9302c');
  if (overlay.selected !== null) {
    const s = list.find((t) => t.id === overlay.selected);
    if (s) ring(s.cell, '#d8a21b');
  }
  return list;
}
