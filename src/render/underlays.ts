import { Biome, RegionKind, type WorldApi } from '../gen/api';
import { geometry } from './geometry';
import { fbm, hash2 } from './noise';

/**
 * Soft layers painted once per world into small world-space canvases, then
 * stretched over the map: sea depth, land tints, hill shading and snow,
 * watercolour tone, and the paper grain. Stretching keeps them soft and
 * makes pan and zoom free.
 */
export interface Underlays {
  /** Pixels per km in the underlay canvases. */
  k: number;
  sea: HTMLCanvasElement;
  tint: HTMLCanvasElement;
  shade: HTMLCanvasElement;
  tone: HTMLCanvasElement;
}

const cache = new WeakMap<WorldApi, Underlays>();

type RGB = [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const css = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

const SHALLOW = hex('#cfe3f1');
const SEA = hex('#b3d2e8');
const DEEP = hex('#8fbad9');
const ABYSS = hex('#7aa9cf');

/** Base colour of open land by biome: cream, with a hint of what grows there. */
const LAND_TINT: Partial<Record<number, string>> = {
  [Biome.Grassland]: '#e6e8bf',
  [Biome.Steppe]: '#efe4bf',
  [Biome.Shrubland]: '#eee0bd',
  [Biome.Savanna]: '#ece0ae',
  [Biome.Tundra]: '#e6e6d6',
  [Biome.HotDesert]: '#f3dfa8',
  [Biome.Ice]: '#f2f5f4',
  [Biome.Taiga]: '#dfe3c4',
  [Biome.MixedForest]: '#dfe6bd',
  [Biome.TemperateForest]: '#dde6b8',
  [Biome.TemperateRainforest]: '#d8e3b6',
  [Biome.TropicalSeasonalForest]: '#e0e5b4',
  [Biome.TropicalRainforest]: '#d6e1b0',
  [Biome.Alpine]: '#e8e2cf',
  [Biome.Glacier]: '#f4f7f8',
  [Biome.Marsh]: '#d9e2c4',
  [Biome.SaltFlat]: '#f6f3ea',
};

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function blurred(src: HTMLCanvasElement, px: number): HTMLCanvasElement {
  const out = canvas(src.width, src.height);
  const ctx = out.getContext('2d')!;
  if ('filter' in ctx) {
    ctx.filter = `blur(${px}px)`;
    ctx.drawImage(src, 0, 0);
    ctx.filter = 'none';
    return out;
  }
  return src;
}

export function underlays(api: WorldApi): Underlays {
  const hit = cache.get(api);
  if (hit) return hit;
  const { widthKm: W, heightKm: H } = api.size;
  const k = 0.45;
  const w = Math.ceil(W * k);
  const h = Math.ceil(H * k);
  const L = api.layers();
  const g = geometry(api);
  const regions = api.regions();
  const n = api.cellCount;

  const fillCell = (ctx: CanvasRenderingContext2D, c: number) => {
    const p = api.cellPolygon(c);
    ctx.beginPath();
    ctx.moveTo(p[0]!, p[1]!);
    for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i]!, p[i + 1]!);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };
  const begin = (c: HTMLCanvasElement) => {
    const ctx = c.getContext('2d')!;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.lineWidth = 1.2 / k;
    ctx.lineJoin = 'round';
    return ctx;
  };

  // Sea: lighter near the coast, darker with depth.
  const sea = canvas(w, h);
  {
    const ctx = begin(sea);
    for (let c = 0; c < n; c++) {
      const e = L.elevation[c]!;
      let col: RGB;
      if (!L.water[c]) col = SHALLOW;
      else {
        const d = -e;
        col = d < 0.12 ? mix(SHALLOW, SEA, d / 0.12) : d < 0.45 ? mix(SEA, DEEP, (d - 0.12) / 0.33) : mix(DEEP, ABYSS, Math.min(1, (d - 0.45) / 0.45));
      }
      ctx.fillStyle = ctx.strokeStyle = css(col);
      fillCell(ctx, c);
    }
  }

  // Land tint by biome, with a slight darkening in highlands.
  const tint = canvas(w, h);
  {
    const ctx = begin(tint);
    for (let c = 0; c < n; c++) {
      let col = hex(LAND_TINT[L.biome[c]!] ?? '#f4ead2');
      if (L.water[c]) col = hex('#f4ead2');
      const e = Math.max(0, L.elevation[c]!);
      col = mix(col, hex('#e4d3ad'), Math.min(1, Math.max(0, (e - 0.25) * 2.2)));
      ctx.fillStyle = ctx.strokeStyle = css(col);
      fillCell(ctx, c);
    }
  }

  // Hill shading (light from the north-west) and snow on the high peaks.
  const shade = canvas(w, h);
  {
    const ctx = begin(shade);
    const lx = -Math.SQRT1_2;
    const ly = -Math.SQRT1_2;
    for (let c = 0; c < n; c++) {
      if (L.water[c]) continue;
      const kind = regions[L.regionOf[c]!]!.kind;
      const e = L.elevation[c]!;
      if (kind !== RegionKind.Mountains && kind !== RegionKind.Hills && e < 0.3) continue;
      // Downhill pointing at the light means the slope faces it.
      const facing = g.gradX[c]! * lx + g.gradY[c]! * ly;
      const steep = Math.min(1, g.slope[c]! * 2.2);
      const strength = kind === RegionKind.Mountains ? 1 : 0.55;
      if (e > 0.78) {
        ctx.fillStyle = ctx.strokeStyle = `rgba(252,252,250,${Math.min(0.95, (e - 0.78) * 6)})`;
      } else if (facing < 0) {
        ctx.fillStyle = ctx.strokeStyle = `rgba(110,82,50,${(0.55 * -facing * steep * strength).toFixed(3)})`;
      } else {
        ctx.fillStyle = ctx.strokeStyle = `rgba(255,248,230,${(0.35 * facing * steep * strength).toFixed(3)})`;
      }
      fillCell(ctx, c);
    }
  }

  // Watercolour tone: low-frequency blotches plus a little pigment granulation.
  const tw = Math.ceil(w / 2);
  const th = Math.ceil(h / 2);
  const tone = canvas(tw, th);
  {
    const ctx = tone.getContext('2d')!;
    const img = ctx.createImageData(tw, th);
    const s = g.salt;
    for (let y = 0; y < th; y++) {
      for (let x = 0; x < tw; x++) {
        const wx = (x / tw) * W;
        const wy = (y / th) * H;
        const v = fbm(wx / 260, wy / 260, 4, s + 31) * 0.8 + fbm(wx / 40, wy / 40, 2, s + 41) * 0.2 + (hash2(x, y, s) - 0.5) * 0.12;
        const i = 4 * (y * tw + x);
        const dark = v > 0;
        img.data[i] = dark ? 96 : 255;
        img.data[i + 1] = dark ? 72 : 250;
        img.data[i + 2] = dark ? 40 : 235;
        img.data[i + 3] = Math.min(255, Math.abs(v) * (dark ? 150 : 120));
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  const out: Underlays = { k, sea: blurred(sea, 5), tint: blurred(tint, 4), shade: blurred(shade, 1.5), tone };
  cache.set(api, out);
  return out;
}

let grain: HTMLCanvasElement | null = null;

/** Paper grain: fine fibres and speckle, tiled in screen space. */
export function paperGrain(): HTMLCanvasElement {
  if (grain) return grain;
  const size = 256;
  grain = canvas(size, size);
  const ctx = grain.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Tileable: noise wraps at the tile size.
      const fibre = Math.sin((x + 7 * Math.sin(y * 0.11)) * 0.9) * 0.15;
      const v = hash2(x, y, 977) - 0.5 + fibre * (hash2(x >> 3, y, 13) - 0.5);
      const i = 4 * (y * size + x);
      img.data[i] = 120;
      img.data[i + 1] = 98;
      img.data[i + 2] = 70;
      img.data[i + 3] = Math.max(0, Math.min(255, 22 + v * 46));
    }
  }
  ctx.putImageData(img, 0, 0);
  return grain;
}
