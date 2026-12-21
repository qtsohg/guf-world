import { RegionKind, type WorldApi } from '../gen/api';
import { geometry, type Geometry } from './geometry';
import { hash2 } from './noise';
import { paperGrain, underlays } from './underlays';
import type { View } from './view';

/**
 * The Atlas style (DESIGN.md §5), after the Faerûn maps: soft blue sea with
 * glowing shallows, cream land, forests and ranges as outlined regions with
 * stamped texture, hachured mountains, tapering rivers, paper grain.
 * This file draws everything that does not change with the year.
 */
export const INK = '#2f2a24';
export const PAPER = '#f4ead2';

interface KindStyle {
  fill: string;
  rim: string;
  line: string;
  /** Draw an outline at all. */
  outline: boolean;
}

export const KIND_STYLE: Partial<Record<RegionKind, KindStyle>> = {
  [RegionKind.Forest]: { fill: '#a3c283', rim: '#5f8a48', line: '#4e7a3c', outline: true },
  [RegionKind.Jungle]: { fill: '#8fb672', rim: '#4b7a36', line: '#3e6a30', outline: true },
  [RegionKind.Mountains]: { fill: '#d7c29c', rim: '#a68d66', line: '#8f7653', outline: true },
  [RegionKind.Hills]: { fill: '#e4d6b0', rim: '#c2aa7e', line: '#b39b70', outline: true },
  [RegionKind.Desert]: { fill: '#f3dc9f', rim: '#dcbc72', line: '#c9a45c', outline: true },
  [RegionKind.Tundra]: { fill: '#e5e7d8', rim: '#c3c8b4', line: '#a9b0a0', outline: false },
  [RegionKind.Ice]: { fill: '#f6f9fa', rim: '#c6d8e4', line: '#9db8cc', outline: true },
  [RegionKind.Marsh]: { fill: '#c6d4ad', rim: '#7f9a6c', line: '#6d8a62', outline: true },
  [RegionKind.SaltFlat]: { fill: '#f5f2e8', rim: '#d6ccae', line: '#b9ad88', outline: true },
};

/** Canvas transform so paths in km land in the right place. */
export function worldTransform(ctx: CanvasRenderingContext2D, view: View, dpr: number) {
  ctx.setTransform(dpr * view.scale, 0, 0, dpr * view.scale, dpr * view.offsetX, dpr * view.offsetY);
}

export function screenTransform(ctx: CanvasRenderingContext2D, dpr: number) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

/** Stroke a km path with a width and dash given in screen pixels. */
export function strokePx(ctx: CanvasRenderingContext2D, view: View, path: Path2D, widthPx: number, colour: string, dash: number[] = []) {
  ctx.lineWidth = widthPx / view.scale;
  ctx.strokeStyle = colour;
  ctx.setLineDash(dash.map((d) => d / view.scale));
  ctx.stroke(path);
  ctx.setLineDash([]);
}

export function drawAtlasBase(ctx: CanvasRenderingContext2D, api: WorldApi, view: View, cssW: number, cssH: number, dpr: number): void {
  const g = geometry(api);
  const u = underlays(api);
  const { widthKm: W, heightKm: H } = api.size;
  const regions = api.regions();

  screenTransform(ctx, dpr);
  ctx.fillStyle = '#e8dcbf';
  ctx.fillRect(0, 0, cssW, cssH);

  worldTransform(ctx, view, dpr);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.clip();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Sea, then the glow of the shallows along every coast.
  ctx.drawImage(u.sea, 0, 0, W, H);
  ctx.lineJoin = 'round';
  for (const [w, a] of [
    [26, 0.22],
    [14, 0.32],
    [6, 0.5],
  ] as const) {
    strokePx(ctx, view, g.land, w, `rgba(232,243,250,${a})`);
  }
  // A faint wave line offshore, as on old charts.
  strokePx(ctx, view, g.land, 11, 'rgba(110,150,185,0.10)');

  // Land: cream, tinted by what grows there, with uneven watercolour tone.
  ctx.fillStyle = PAPER;
  ctx.fill(g.land);
  ctx.save();
  ctx.clip(g.land);
  ctx.drawImage(u.tint, 0, 0, W, H);

  // Regions: fills, then a darker rim just inside the edge.
  for (const r of regions) {
    const st = KIND_STYLE[r.kind];
    if (!st) continue;
    const path = g.regionPath[r.id]!;
    ctx.fillStyle = st.fill;
    ctx.fill(path);
    if (r.kind === RegionKind.Mountains || r.kind === RegionKind.Hills) {
      ctx.save();
      ctx.clip(path);
      ctx.drawImage(u.shade, 0, 0, W, H);
      ctx.restore();
    }
    ctx.save();
    ctx.clip(path);
    strokePx(ctx, view, path, 7, hexA(st.rim, 0.28));
    strokePx(ctx, view, path, 2.5, hexA(st.rim, 0.35));
    ctx.restore();
  }
  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha = 0.55;
  ctx.drawImage(u.tone, 0, 0, W, H);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();

  // Texture stamps, in screen pixels so they stay crisp at any zoom; kept on land.
  ctx.save();
  ctx.clip(g.land);
  screenTransform(ctx, dpr);
  drawStamps(ctx, api, g, view, cssW, cssH);
  ctx.restore();
  worldTransform(ctx, view, dpr);

  // Outlines, with a second broken stroke so the line swells like pen pressure.
  worldTransform(ctx, view, dpr);
  for (const r of regions) {
    const st = KIND_STYLE[r.kind];
    if (!st?.outline) continue;
    const path = g.regionPath[r.id]!;
    strokePx(ctx, view, path, 0.8, hexA(st.line, 0.9));
    strokePx(ctx, view, path, 1.7, hexA(st.line, 0.55), [23, 11, 7, 17, 31, 9]);
  }
  drawRidges(ctx, api, view);

  // Rivers, tapering toward the source.
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#4f7fae';
  for (const river of g.rivers) {
    const p = river.pts;
    for (let i = 0; i + 1 < p.length / 2; i += 4) {
      const j = Math.min(p.length / 2 - 1, i + 4);
      const f = river.flow[i]!;
      ctx.lineWidth = (0.5 + 2.4 * f) / view.scale;
      ctx.beginPath();
      ctx.moveTo(p[2 * i]!, p[2 * i + 1]!);
      for (let k = i + 1; k <= j; k++) ctx.lineTo(p[2 * k]!, p[2 * k + 1]!);
      ctx.stroke();
    }
  }

  // Coast: fine blue-grey line, slightly heavier in places.
  strokePx(ctx, view, g.land, 1.1, '#56738c');
  strokePx(ctx, view, g.land, 2, 'rgba(70,100,125,0.45)', [37, 19, 11, 23, 53, 13]);
  ctx.restore();
  screenTransform(ctx, dpr);
  drawVolcanoes(ctx, api, view);

  // Old paper: a few faint stains, darker edges, and grain over everything.
  worldTransform(ctx, view, dpr);
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  for (let i = 0; i < 6; i++) {
    const sx = hash2(i, 1, g.salt) * W;
    const sy = hash2(i, 2, g.salt) * H;
    const r = (0.08 + 0.12 * hash2(i, 3, g.salt)) * W;
    const grad = ctx.createRadialGradient(sx, sy, r * 0.2, sx, sy, r);
    grad.addColorStop(0, 'rgba(200,170,120,0.10)');
    grad.addColorStop(0.85, 'rgba(200,170,120,0.05)');
    grad.addColorStop(1, 'rgba(200,170,120,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(sx - r, sy - r, 2 * r, 2 * r);
  }
  const edge = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.45, W / 2, H / 2, Math.hypot(W, H) * 0.55);
  edge.addColorStop(0, 'rgba(160,130,90,0)');
  edge.addColorStop(1, 'rgba(160,130,90,0.22)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
  screenTransform(ctx, dpr);
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = ctx.createPattern(paperGrain(), 'repeat')!;
  ctx.fillRect(0, 0, cssW, cssH);
  ctx.restore();
}

export function hexA(h: string, a: number): string {
  return `rgba(${parseInt(h.slice(1, 3), 16)},${parseInt(h.slice(3, 5), 16)},${parseInt(h.slice(5, 7), 16)},${a})`;
}

/** Ridge lines: each high cell joined to its highest higher neighbour, so lines run up the crests. */
const ridgeCache = new WeakMap<WorldApi, { crest: Path2D; spur: Path2D }>();
function drawRidges(ctx: CanvasRenderingContext2D, api: WorldApi, view: View) {
  let paths = ridgeCache.get(api);
  if (!paths) {
    // Crests run along the high cells; spurs run down from them into the foothills.
    paths = { crest: new Path2D(), spur: new Path2D() };
    const L = api.layers();
    for (let c = 0; c < api.cellCount; c++) {
      const e = L.elevation[c]!;
      if (L.water[c] || e < 0.45) continue;
      let best = -1;
      let bestE = e;
      for (const nb of api.neighbours(c)) {
        if (L.elevation[nb]! > bestE) {
          bestE = L.elevation[nb]!;
          best = nb;
        }
      }
      if (best < 0) continue;
      const [x1, y1] = api.cellCenter(c);
      const [x2, y2] = api.cellCenter(best);
      const p = e >= 0.6 ? paths.crest : paths.spur;
      p.moveTo(x1, y1);
      p.lineTo(x2, y2);
    }
    ridgeCache.set(api, paths);
  }
  ctx.lineCap = 'round';
  strokePx(ctx, view, paths.spur, 0.6, 'rgba(110,86,58,0.45)');
  strokePx(ctx, view, paths.crest, 1.1, 'rgba(94,72,48,0.75)');
}

/** Volcanoes: a small cone with a glowing vent and a wisp of smoke, in screen pixels. */
function drawVolcanoes(ctx: CanvasRenderingContext2D, api: WorldApi, view: View) {
  const L = api.layers();
  const r = Math.max(4, Math.min(9, 5 * Math.sqrt(view.scale / 0.3)));
  for (const v of api.geology().volcanoes) {
    if (L.water[v.cell]) continue;
    const [cx, cy] = api.cellCenter(v.cell);
    const x = view.offsetX + cx * view.scale;
    const y = view.offsetY + cy * view.scale;
    ctx.beginPath();
    ctx.moveTo(x - r, y + r * 0.6);
    ctx.lineTo(x - r * 0.25, y - r * 0.7);
    ctx.lineTo(x + r * 0.25, y - r * 0.7);
    ctx.lineTo(x + r, y + r * 0.6);
    ctx.closePath();
    ctx.fillStyle = '#9b7a58';
    ctx.fill();
    ctx.lineWidth = 0.9;
    ctx.strokeStyle = '#4e3826';
    ctx.stroke();
    // Shadow side.
    ctx.beginPath();
    ctx.moveTo(x, y - r * 0.7);
    ctx.lineTo(x + r * 0.25, y - r * 0.7);
    ctx.lineTo(x + r, y + r * 0.6);
    ctx.lineTo(x + r * 0.2, y + r * 0.6);
    ctx.closePath();
    ctx.fillStyle = 'rgba(60,40,25,0.35)';
    ctx.fill();
    ctx.fillStyle = '#d4542a';
    ctx.fillRect(x - r * 0.22, y - r * 0.82, r * 0.44, r * 0.18);
    ctx.beginPath();
    ctx.moveTo(x, y - r * 0.9);
    ctx.bezierCurveTo(x - r * 0.4, y - r * 1.4, x + r * 0.5, y - r * 1.6, x + r * 0.1, y - r * 2.2);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(90,80,75,0.55)';
    ctx.stroke();
  }
}

/**
 * Stamped texture: points on a jittered grid in world space (so they stay
 * put while panning), with spacing fixed in screen pixels and snapped to
 * powers of two so zooming swaps whole sets. Each kind of region draws its
 * own mark; each mark varies in size, tilt and tone.
 */
function drawStamps(ctx: CanvasRenderingContext2D, api: WorldApi, g: Geometry, view: View, cssW: number, cssH: number) {
  const L = api.layers();
  const regions = api.regions();
  const target = 6.5; // px between stamps
  const level = Math.pow(2, Math.round(Math.log2(target / view.scale)));
  const s = level;
  const px = s * view.scale; // actual spacing on screen
  const x0 = Math.max(0, (-view.offsetX) / view.scale);
  const y0 = Math.max(0, (-view.offsetY) / view.scale);
  const x1 = Math.min(api.size.widthKm, (cssW - view.offsetX) / view.scale);
  const y1 = Math.min(api.size.heightKm, (cssH - view.offsetY) / view.scale);
  const salt = g.salt + Math.round(Math.log2(s)) * 7919;

  // Batches, one path per colour.
  const canopy = [new Path2D(), new Path2D(), new Path2D()];
  const canopyLight = new Path2D();
  const canopyDark = new Path2D();
  const hachureDark = new Path2D();
  const hachureLight = new Path2D();
  const hillArcs = new Path2D();
  const dots = new Path2D();
  const dunes = new Path2D();
  const grass = new Path2D();
  const ice = new Path2D();
  const reeds = new Path2D();
  const marshWater = new Path2D();
  const cracks = new Path2D();
  const lx = -Math.SQRT1_2;
  const ly = -Math.SQRT1_2;
  const size = Math.max(0.75, Math.min(1.5, px / target));

  for (let iy = Math.floor(y0 / s); iy <= Math.ceil(y1 / s); iy++) {
    for (let ix = Math.floor(x0 / s); ix <= Math.ceil(x1 / s); ix++) {
      const h1 = hash2(ix, iy, salt);
      const h2 = hash2(ix, iy, salt + 1);
      const h3 = hash2(ix, iy, salt + 2);
      const wx = (ix + 0.1 + 0.8 * h1) * s;
      const wy = (iy + 0.1 + 0.8 * h2) * s;
      if (wx < 0 || wy < 0 || wx > api.size.widthKm || wy > api.size.heightKm) continue;
      const c = api.cellAt(wx, wy);
      if (L.water[c]) continue;
      const kind = regions[L.regionOf[c]!]!.kind;
      const x = view.offsetX + wx * view.scale;
      const y = view.offsetY + wy * view.scale;
      const edge = g.depth[c]!;
      if (kind === RegionKind.Forest || kind === RegionKind.Jungle) {
        // Denser at the edge, airier deep inside.
        if (h3 > (edge === 0 ? 1 : edge === 1 ? 0.9 : 0.72)) continue;
        const r = (kind === RegionKind.Jungle ? 2.6 : 2.2) * size * (0.75 + 0.5 * hash2(ix, iy, salt + 3));
        const tone = Math.floor(hash2(ix, iy, salt + 4) * 3);
        const p = canopy[tone]!;
        // A clump: three overlapping crowns.
        for (const [dx, dy, k] of [
          [-0.7, 0.25, 0.85],
          [0.7, 0.3, 0.8],
          [0, -0.35, 1],
        ] as const) {
          p.moveTo(x + dx * r + k * r, y + dy * r);
          p.arc(x + dx * r, y + dy * r, k * r, 0, Math.PI * 2);
        }
        canopyLight.moveTo(x - 0.9 * r, y - 0.5 * r);
        canopyLight.arc(x, y - 0.35 * r, r * 0.95, Math.PI * 1.05, Math.PI * 1.6);
        canopyDark.moveTo(x + 1.45 * r, y + 0.4 * r);
        canopyDark.arc(x + 0.7 * r, y + 0.3 * r, 0.8 * r, 0, Math.PI * 0.7);
        canopyDark.moveTo(x - 0.35 * r, y + 1.05 * r);
        canopyDark.arc(x - 0.7 * r, y + 0.25 * r, 0.85 * r, Math.PI * 0.35, Math.PI * 0.9);
      } else if (kind === RegionKind.Mountains || (kind === RegionKind.Hills && h3 < 0.35)) {
        // Hachures: short strokes running downhill, heavier on the shadow side.
        const slope = Math.min(1, g.slope[c]! * 2.5);
        if (slope < 0.05 || h3 > 0.85) continue;
        const gx = g.gradX[c]!;
        const gy = g.gradY[c]!;
        const len = (kind === RegionKind.Mountains ? 3 + 6 * slope : 2 + 3 * slope) * size;
        const wob = (hash2(ix, iy, salt + 5) - 0.5) * 0.5;
        const dx = gx * Math.cos(wob) - gy * Math.sin(wob);
        const dy = gx * Math.sin(wob) + gy * Math.cos(wob);
        const lit = gx * lx + gy * ly > 0;
        const p = lit ? hachureLight : hachureDark;
        p.moveTo(x, y);
        p.lineTo(x + dx * len, y + dy * len);
      } else if (kind === RegionKind.Hills) {
        if (h3 > 0.7) continue;
        const w = 3.2 * size * (0.8 + 0.4 * hash2(ix, iy, salt + 6));
        hillArcs.moveTo(x - w, y);
        hillArcs.quadraticCurveTo(x, y - w * 1.1, x + w, y);
      } else if (kind === RegionKind.Desert) {
        if (h3 < 0.18) {
          const w = 3.5 * size;
          dunes.moveTo(x - w, y + 0.5);
          dunes.quadraticCurveTo(x - w * 0.3, y - w * 0.6, x + w * 0.4, y);
          dunes.quadraticCurveTo(x + w * 0.7, y + 0.6, x + w, y);
        } else if (h3 < 0.75) {
          dots.rect(x, y, 0.9, 0.9);
        }
      } else if (kind === RegionKind.Ice) {
        if (h3 > 0.4) continue;
        const w = 3 * size;
        ice.moveTo(x - w, y);
        ice.lineTo(x + w, y);
      } else if (kind === RegionKind.Marsh) {
        // Reed tufts over short strokes of standing water.
        if (h3 < 0.45) {
          const t = 2.6 * size;
          reeds.moveTo(x, y);
          reeds.lineTo(x - t * 0.5, y - t);
          reeds.moveTo(x, y);
          reeds.lineTo(x, y - t * 1.3);
          reeds.moveTo(x, y);
          reeds.lineTo(x + t * 0.5, y - t);
          marshWater.moveTo(x - t * 1.2, y + 1);
          marshWater.lineTo(x + t * 1.2, y + 1);
        } else if (h3 < 0.65) {
          marshWater.moveTo(x - 2 * size, y);
          marshWater.lineTo(x + 2 * size, y);
        }
      } else if (kind === RegionKind.SaltFlat) {
        // A cracked crust: short broken lines at odd angles.
        if (h3 > 0.8) continue;
        const a = hash2(ix, iy, salt + 7) * Math.PI;
        const t = 2.6 * size;
        cracks.moveTo(x - Math.cos(a) * t, y - Math.sin(a) * t);
        cracks.lineTo(x, y);
        cracks.lineTo(x + Math.cos(a + 0.9) * t, y + Math.sin(a + 0.9) * t);
      } else if (kind === RegionKind.Tundra) {
        if (h3 < 0.25) dots.rect(x, y, 0.9, 0.9);
        else if (h3 < 0.32) {
          grass.moveTo(x - 1.5, y);
          grass.lineTo(x - 2.2, y - 2.2);
          grass.moveTo(x + 1.5, y);
          grass.lineTo(x + 2.2, y - 2.2);
        }
      } else if (kind === RegionKind.Plains) {
        // A sparse scatter of grass tufts.
        if (h3 > 0.1) continue;
        const t = 2.4 * size;
        grass.moveTo(x, y);
        grass.lineTo(x - t * 0.6, y - t);
        grass.moveTo(x, y);
        grass.lineTo(x, y - t * 1.2);
        grass.moveTo(x, y);
        grass.lineTo(x + t * 0.6, y - t);
      }
    }
  }

  const tones = ['#8fb571', '#87ad69', '#98bc79'];
  canopy.forEach((p, i) => {
    ctx.fillStyle = tones[i]!;
    ctx.fill(p);
  });
  ctx.lineWidth = 0.8;
  ctx.strokeStyle = 'rgba(214,232,190,0.85)';
  ctx.stroke(canopyLight);
  ctx.strokeStyle = 'rgba(62,98,46,0.85)';
  ctx.stroke(canopyDark);

  ctx.lineCap = 'round';
  ctx.lineWidth = 1.05;
  ctx.strokeStyle = 'rgba(96,74,50,0.85)';
  ctx.stroke(hachureDark);
  ctx.lineWidth = 0.6;
  ctx.strokeStyle = 'rgba(120,96,66,0.55)';
  ctx.stroke(hachureLight);

  ctx.lineWidth = 0.9;
  ctx.strokeStyle = 'rgba(140,112,72,0.8)';
  ctx.stroke(hillArcs);

  ctx.fillStyle = 'rgba(165,130,70,0.7)';
  ctx.fill(dots);
  ctx.lineWidth = 0.8;
  ctx.strokeStyle = 'rgba(176,138,72,0.8)';
  ctx.stroke(dunes);

  ctx.lineWidth = 0.7;
  ctx.strokeStyle = 'rgba(128,140,84,0.75)';
  ctx.stroke(grass);

  ctx.lineWidth = 0.8;
  ctx.strokeStyle = 'rgba(130,165,195,0.8)';
  ctx.stroke(ice);

  ctx.lineWidth = 0.9;
  ctx.strokeStyle = 'rgba(90,120,170,0.6)';
  ctx.stroke(marshWater);
  ctx.lineWidth = 0.7;
  ctx.strokeStyle = 'rgba(78,104,60,0.85)';
  ctx.stroke(reeds);

  ctx.lineWidth = 0.6;
  ctx.strokeStyle = 'rgba(170,150,110,0.7)';
  ctx.stroke(cracks);
}
