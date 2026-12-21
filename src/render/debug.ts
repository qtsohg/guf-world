import type { WorldApi } from '../gen/api';
import { BIOME_COLOUR } from './palette';
import { hash2 } from './noise';
import type { View } from './view';

/** Debug style: one raw layer per cell, as a colour ramp (DESIGN.md §5). */
export type DebugLayer =
  | 'elevation'
  | 'plates'
  | 'boundaries'
  | 'wind'
  | 'humidity'
  | 'temperature'
  | 'rainfall'
  | 'biome'
  | 'regions'
  | 'flow'
  | 'resources';
export const DEBUG_LAYERS: DebugLayer[] = [
  'elevation',
  'plates',
  'boundaries',
  'wind',
  'humidity',
  'temperature',
  'rainfall',
  'biome',
  'regions',
  'flow',
  'resources',
];

/** Boundary colours, by Boundary id: none, collision, subduction, trench, arc, rift, ridge, fault. */
const BOUNDARY_COLOUR: RGB[] = [
  [70, 70, 70],
  [200, 60, 50],
  [230, 140, 40],
  [40, 40, 120],
  [230, 90, 160],
  [60, 170, 90],
  [80, 160, 220],
  [200, 200, 80],
];
/** Deposit colours, by Deposit id. */
const DEPOSIT_COLOUR: RGB[] = [
  [0, 0, 0],
  [150, 90, 70],
  [210, 120, 60],
  [170, 170, 170],
  [220, 220, 235],
  [240, 200, 40],
  [190, 60, 200],
  [255, 255, 255],
  [30, 30, 30],
];

type RGB = [number, number, number];
const ramp = (stops: RGB[], t: number): RGB => {
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const f = x - i;
  const a = stops[i]!;
  const b = stops[i + 1]!;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
};

const DEPTH: RGB[] = [[150, 200, 230], [60, 110, 170], [20, 40, 90]];
const HEIGHT: RGB[] = [[120, 170, 100], [210, 200, 130], [170, 120, 80], [120, 95, 80], [250, 250, 250]];
const HEAT: RGB[] = [[40, 60, 160], [120, 180, 230], [240, 240, 200], [240, 160, 80], [180, 40, 30]];
const WET: RGB[] = [[200, 160, 90], [230, 220, 150], [120, 190, 120], [40, 120, 160], [20, 50, 120]];

export function drawDebug(ctx: CanvasRenderingContext2D, api: WorldApi, view: View, layer: DebugLayer): void {
  const L = api.layers();
  const geo = api.geology();
  const n = api.cellCount;
  let maxFlow = 0;
  if (layer === 'flow') for (let c = 0; c < n; c++) maxFlow = Math.max(maxFlow, L.flow[c]!);
  ctx.fillStyle = '#222';
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  for (let c = 0; c < n; c++) {
    let col: RGB;
    switch (layer) {
      case 'elevation':
        col = L.water[c] ? ramp(DEPTH, -L.elevation[c]!) : ramp(HEIGHT, L.elevation[c]!);
        break;
      case 'temperature':
        col = ramp(HEAT, (L.temperature[c]! + 20) / 55);
        break;
      case 'rainfall':
        col = ramp(WET, Math.sqrt(L.rainfall[c]! / 3000));
        break;
      case 'biome':
        col = BIOME_COLOUR[L.biome[c]!]!;
        break;
      case 'regions': {
        const r = L.regionOf[c]!;
        col = L.water[c] ? [60 + 40 * hash2(r, 1), 90 + 40 * hash2(r, 2), 150 + 60 * hash2(r, 3)] : [90 + 150 * hash2(r, 1), 90 + 150 * hash2(r, 2), 90 + 150 * hash2(r, 3)];
        break;
      }
      case 'plates': {
        const p = L.plateOf[c]!;
        const base: RGB = [80 + 150 * hash2(p, 7), 80 + 150 * hash2(p, 8), 80 + 150 * hash2(p, 9)];
        // Continents light, ocean plates dark; land drawn over in a lighter wash.
        const k = geo.plates[p]!.continental ? 1 : 0.55;
        col = [base[0] * k, base[1] * k, base[2] * k];
        if (!L.water[c]) col = [col[0] * 0.7 + 255 * 0.3, col[1] * 0.7 + 255 * 0.3, col[2] * 0.7 + 255 * 0.3];
        break;
      }
      case 'boundaries': {
        const b = BOUNDARY_COLOUR[L.boundary[c]!]!;
        const shade = L.water[c] ? 0.55 : 1;
        col = [b[0] * shade, b[1] * shade, b[2] * shade];
        break;
      }
      case 'wind':
        col = L.wind[c]! > 0 ? [90, 130, 200] : [210, 150, 90];
        if (!L.water[c]) col = [col[0] * 0.6 + 100, col[1] * 0.6 + 100, col[2] * 0.6 + 100];
        break;
      case 'humidity':
        col = ramp(WET, L.humidity[c]!);
        break;
      case 'resources':
        col = L.deposit[c] ? DEPOSIT_COLOUR[L.deposit[c]!]! : L.water[c] ? [30, 40, 60] : [90, 100, 90];
        break;
      case 'flow':
        col = L.water[c] ? [30, 40, 60] : ramp(WET, Math.pow(L.flow[c]! / (maxFlow || 1), 0.3));
        break;
    }
    const p = api.cellPolygon(c);
    ctx.fillStyle = ctx.strokeStyle = `rgb(${col[0] | 0},${col[1] | 0},${col[2] | 0})`;
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(view.offsetX + p[0]! * view.scale, view.offsetY + p[1]! * view.scale);
    for (let i = 2; i < p.length; i += 2) ctx.lineTo(view.offsetX + p[i]! * view.scale, view.offsetY + p[i + 1]! * view.scale);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  const at = (c: number): [number, number] => {
    const p = api.cellPolygon(c);
    let x = 0;
    let y = 0;
    for (let i = 0; i < p.length; i += 2) {
      x += p[i]!;
      y += p[i + 1]!;
    }
    const k = p.length / 2;
    return [view.offsetX + (x / k) * view.scale, view.offsetY + (y / k) * view.scale];
  };
  const arrow = (x: number, y: number, dx: number, dy: number, len: number) => {
    const ex = x + dx * len;
    const ey = y + dy * len;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(ex, ey);
    ctx.lineTo(ex - dx * 6 - dy * 4, ey - dy * 6 + dx * 4);
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex - dx * 6 + dy * 4, ey - dy * 6 - dx * 4);
    ctx.stroke();
  };
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(0,0,0,0.7)';
  if (layer === 'plates') {
    // Drift arrows from each plate's seed... approximated by the plate's mean cell.
    const sx = new Float64Array(geo.plates.length);
    const sy = new Float64Array(geo.plates.length);
    const cnt = new Float64Array(geo.plates.length);
    for (let c = 0; c < n; c++) {
      const p = L.plateOf[c]!;
      const [x, y] = at(c);
      sx[p] = sx[p]! + x;
      sy[p] = sy[p]! + y;
      cnt[p] = cnt[p]! + 1;
    }
    for (const p of geo.plates) {
      const k = cnt[p.id] || 1;
      arrow(sx[p.id]! / k, sy[p.id]! / k, Math.cos(p.angle), Math.sin(p.angle), 30 + 40 * p.speed);
    }
  }
  if (layer === 'wind') {
    for (let c = 0; c < n; c += 97) {
      const [x, y] = at(c);
      arrow(x, y, L.wind[c]!, 0, 18);
    }
  }
  if (layer === 'boundaries' || layer === 'resources') {
    for (const v of geo.volcanoes) {
      const [x, y] = at(v.cell);
      ctx.fillStyle = '#ff3010';
      ctx.beginPath();
      ctx.moveTo(x, y - 7);
      ctx.lineTo(x + 6, y + 5);
      ctx.lineTo(x - 6, y + 5);
      ctx.closePath();
      ctx.fill();
    }
  }
  if (layer === 'resources') {
    ctx.font = '11px sans-serif';
    ctx.fillStyle = '#fff';
    for (const s of geo.sites) {
      if (s.kind === 'volcano') continue;
      const [x, y] = at(s.cell);
      ctx.fillText(s.kind === 'pass' ? 'P' : s.kind === 'confluence' ? 'C' : 'M', x - 3, y + 4);
    }
  }
}
