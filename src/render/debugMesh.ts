import type { WorldApi } from '../gen/api';

/** Fit the world into the canvas, keeping its aspect ratio. */
export interface View {
  scale: number;
  offsetX: number;
  offsetY: number;
}

export function fitView(api: WorldApi, cssWidth: number, cssHeight: number, pad = 12): View {
  const { widthKm, heightKm } = api.size;
  const scale = Math.min((cssWidth - 2 * pad) / widthKm, (cssHeight - 2 * pad) / heightKm);
  return {
    scale,
    offsetX: (cssWidth - widthKm * scale) / 2,
    offsetY: (cssHeight - heightKm * scale) / 2,
  };
}

export function toWorld(view: View, px: number, py: number): [number, number] {
  return [(px - view.offsetX) / view.scale, (py - view.offsetY) / view.scale];
}

/** Small integer hash, for colour jitter only (rendering, not generation). */
function jitter(i: number): number {
  let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function seedNumber(seed: string): number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 0x01000193);
  return h;
}

/**
 * Debug render of the Voronoi cells: parchment fill with a soft tint that
 * drifts across the map, cell edges in ink, and the hovered cell plus its
 * neighbours highlighted. M0 only; the Atlas style replaces this in M2.
 */
export function drawDebugMesh(
  ctx: CanvasRenderingContext2D,
  api: WorldApi,
  view: View,
  hover: number | null,
): void {
  const { canvas } = ctx;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#efe6d2';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();

  const { widthKm, heightKm } = api.size;
  const n = api.cellCount;
  // Shift the palette per seed so a new seed is obvious at a glance, not just new cell shapes.
  const seedHue = 360 * jitter(seedNumber(api.seed));

  const tracePath = (cell: number) => {
    const p = api.cellPolygon(cell);
    ctx.beginPath();
    ctx.moveTo(view.offsetX + p[0]! * view.scale, view.offsetY + p[1]! * view.scale);
    for (let k = 2; k < p.length; k += 2) {
      ctx.lineTo(view.offsetX + p[k]! * view.scale, view.offsetY + p[k + 1]! * view.scale);
    }
    ctx.closePath();
  };

  for (let i = 0; i < n; i++) {
    const [cx, cy] = api.cellCenter(i);
    const u = cx / widthKm;
    const v = cy / heightKm;
    const hue = seedHue + 150 * u + 20 * v + 18 * (jitter(i) - 0.5);
    const light = 80 + 6 * jitter(i + 7919);
    ctx.fillStyle = `hsl(${hue.toFixed(1)} 32% ${light.toFixed(1)}%)`;
    tracePath(i);
    ctx.fill();
  }

  ctx.lineWidth = Math.max(0.3, Math.min(1, view.scale * 6));
  ctx.strokeStyle = 'rgba(70, 52, 30, 0.45)';
  for (let i = 0; i < n; i++) {
    tracePath(i);
    ctx.stroke();
  }

  if (hover !== null) {
    ctx.fillStyle = 'rgba(200, 150, 40, 0.35)';
    for (const nb of api.neighbours(hover)) {
      tracePath(nb);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(180, 60, 30, 0.75)';
    tracePath(hover);
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#6b2a12';
    ctx.stroke();
  }

  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#4a3a24';
  ctx.strokeRect(view.offsetX, view.offsetY, widthKm * view.scale, heightKm * view.scale);
}
