import type { WorldApi } from '../gen/api';
import { BIOME_COLOUR } from './palette';
import { hash2 } from './noise';
import type { View } from './view';

/** Debug style: one raw layer per cell, as a colour ramp (DESIGN.md §5). */
export type DebugLayer = 'elevation' | 'temperature' | 'rainfall' | 'biome' | 'regions' | 'flow';
export const DEBUG_LAYERS: DebugLayer[] = ['elevation', 'temperature', 'rainfall', 'biome', 'regions', 'flow'];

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
}
