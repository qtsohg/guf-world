import type { WorldApi } from '../gen/api';
import { drawAtlasBase } from './atlas';
import { drawAtlasYear, washForPolitical, type MapShow } from './atlasYear';
import { fitView, type View } from './view';

export interface PictureOptions {
  year: number;
  political: boolean;
  /** Width of the picture in pixels; the height follows from the map. */
  width: number;
  /**
   * How much paper to draw on, in the units names and symbols are sized in.
   * A wider sheet has smaller names for its size, and so room for more of them.
   */
  cssWidth: number;
  names: boolean;
  show: MapShow;
  /** A travel grid over the map. */
  grid?: { shape: 'square' | 'hex'; km: number } | null;
}

/** Zoom level on screen that shows as much as a sheet of a given width. */
const SCREEN = 1200;

/** Draws the whole map as a picture of any size, away from the screen. */
export function picture(api: WorldApi, o: PictureOptions): HTMLCanvasElement {
  const { widthKm, heightKm } = api.size;
  const pad = Math.round(o.cssWidth * 0.012);
  const cssW = o.cssWidth;
  const cssH = Math.round(((cssW - 2 * pad) * heightKm) / widthKm + 2 * pad);
  const dpr = o.width / cssW;
  const c = document.createElement('canvas');
  c.width = o.width;
  c.height = Math.round(cssH * dpr);
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('This device cannot draw a picture that big.');
  const view = fitView(api, cssW, cssH, pad);
  drawAtlasBase(ctx, api, view, cssW, cssH, dpr);
  if (o.political) washForPolitical(ctx, api, view, dpr);
  if (o.grid) drawGrid(ctx, api, view, o.grid, dpr);
  drawAtlasYear(
    ctx,
    api,
    view,
    {
      year: o.year,
      selected: null,
      focusCell: null,
      hoverRegion: null,
      selectedRegion: null,
      selectedRealm: null,
      zoom: Math.max(1, cssW / SCREEN),
      political: o.political,
      show: o.show,
      names: o.names,
    },
    cssW,
    cssH,
    dpr,
  );
  return c;
}

/** Squares or hexes, `km` from the middle of one to the middle of the next. */
function drawGrid(ctx: CanvasRenderingContext2D, api: WorldApi, view: View, grid: { shape: 'square' | 'hex'; km: number }, dpr: number) {
  const { widthKm: W, heightKm: H } = api.size;
  const s = grid.km;
  const p = new Path2D();
  if (grid.shape === 'square') {
    for (let x = s; x < W; x += s) {
      p.moveTo(x, 0);
      p.lineTo(x, H);
    }
    for (let y = s; y < H; y += s) {
      p.moveTo(0, y);
      p.lineTo(W, y);
    }
  } else {
    // Pointy-top hexes: each draws three of its sides, its neighbours the rest.
    const r = s / Math.sqrt(3);
    for (let row = 0; row * 1.5 * r <= H + r; row++) {
      for (let x = row % 2 ? s / 2 : 0; x <= W + s; x += s) {
        const y = row * 1.5 * r;
        p.moveTo(x - s / 2, y + r / 2);
        p.lineTo(x - s / 2, y - r / 2);
        p.lineTo(x, y - r);
        p.lineTo(x + s / 2, y - r / 2);
      }
    }
  }
  ctx.save();
  ctx.setTransform(dpr * view.scale, 0, 0, dpr * view.scale, dpr * view.offsetX, dpr * view.offsetY);
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.clip();
  ctx.lineWidth = 0.7 / view.scale;
  ctx.strokeStyle = 'rgba(47,42,36,0.32)';
  ctx.stroke(p);
  ctx.restore();
}
