import { RACES } from '../gen/peoples/races';
import { RegionKind, type SettlementState, type WorldApi } from '../gen/api';
import { INK, PAPER, hexA, screenTransform, strokePx, worldTransform } from './atlas';
import { chainSegments, geometry, smoothLine } from './geometry';
import { realmColour } from './palette';
import { isCity, isSmall } from './tiers';
import type { View } from './view';

/**
 * The parts of the Atlas map that change with the year: realm tints and
 * borders, roads and sea routes, battlefields, settlements and all labels,
 * plus selection and the frame, compass and scale bar.
 */
export interface AtlasOverlay {
  year: number;
  selected: number | null;
  focusCell: number | null;
  hoverRegion: number | null;
  selectedRegion: number | null;
  /** View scale over the whole-map scale: 1 shows everything, more is zoomed in. */
  zoom: number;
  /** Political map: realms in solid colour with ink borders. */
  political: boolean;
  /** The realm whose page is open; its land is picked out. */
  selectedRealm: number | null;
  show: MapShow;
  /** False draws the map without a single name on it. */
  names?: boolean;
  /**
   * The part of the canvas that is on screen, when more is drawn around it so
   * that the map can be moved. The compass and scale then stay off: draw them
   * over the screen with `drawFurniture`.
   */
  screen?: { x: number; y: number; w: number; h: number };
  /** How far down the top-left corner of the screen the zoom buttons reach. */
  buttons?: number;
}

/** What the map key can switch on and off. */
export interface MapShow {
  realms: boolean;
  /** Town names: more as you zoom in, every one that fits, or only the seats of realms. */
  towns: 'auto' | 'all' | 'none';
  ruins: boolean;
  battles: boolean;
  lairs: boolean;
}

/** Something drawn on the map that can be pointed at, besides the settlement symbols. */
export interface MapHit {
  kind: 'realm' | 'town' | 'battle' | 'beast';
  /** Realm, settlement, event or beast id. */
  id: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface AtlasDrawn {
  towns: SettlementState[];
  /** Topmost last. */
  hits: MapHit[];
}

const BRICK = '#a3402c';

/**
 * How many territory snapshots keep their drawings. There is one every five
 * years, and each holds a picture of the realm colours of about 1.6 MB, so
 * keeping them all would cost hundreds of MB after a long history is played.
 */
const KEEP = 12;

/** Like a Map, but forgets what was used longest ago. */
class Recent<K, V> {
  private readonly map = new Map<K, V>();
  get(key: K): V | undefined {
    const v = this.map.get(key);
    if (v !== undefined) {
      this.map.delete(key);
      this.map.set(key, v);
    }
    return v;
  }
  set(key: K, value: V): void {
    this.map.delete(key);
    this.map.set(key, value);
    if (this.map.size > KEEP) this.map.delete(this.map.keys().next().value!);
  }
}

const tintCache = new Recent<Int16Array, HTMLCanvasElement>();
const scarCache = new WeakMap<Int32Array, Path2D>();

/** The cells a disaster marked, as one path. */
function scarPath(api: WorldApi, cells: Int32Array): Path2D {
  const hit = scarCache.get(cells);
  if (hit) return hit;
  const path = new Path2D();
  for (const c of cells) {
    const p = api.cellPolygon(c);
    path.moveTo(p[0]!, p[1]!);
    for (let j = 2; j < p.length; j += 2) path.lineTo(p[j]!, p[j + 1]!);
    path.closePath();
  }
  scarCache.set(cells, path);
  return path;
}

/** Ash downwind of a volcano, burnt woods that fade as they regrow, and crater lakes. */
function drawScars(ctx: CanvasRenderingContext2D, api: WorldApi, view: View, year: number, land: Path2D): void {
  const scars = api.scarsAt(year);
  if (!scars.length) return;
  ctx.save();
  ctx.clip(land);
  for (const s of scars) {
    if (s.kind === 'crater') continue;
    const fade = 1 - s.healed;
    ctx.fillStyle = s.kind === 'ash' ? `rgba(105,100,94,${0.55 * fade})` : `rgba(84,58,40,${0.45 * fade})`;
    ctx.fill(scarPath(api, s.cells));
    // Stipple: ash specks, or the black stumps of a burnt wood.
    ctx.fillStyle = s.kind === 'ash' ? `rgba(55,50,46,${0.7 * fade})` : `rgba(40,28,20,${0.7 * fade})`;
    const dot = 1.3 / view.scale;
    for (const c of s.cells) {
      const [x, y] = api.cellCenter(c);
      for (let k = 0; k < 3; k++) {
        const h = Math.sin(c * 12.9898 + k * 78.233) * 43758.5453;
        const jx = (h - Math.floor(h) - 0.5) * 18;
        const h2 = Math.sin(c * 39.346 + k * 11.135) * 24634.6345;
        const jy = (h2 - Math.floor(h2) - 0.5) * 18;
        ctx.fillRect(x + jx, y + jy, dot, s.kind === 'ash' ? dot : dot * 2.5);
      }
    }
  }
  ctx.restore();
  for (const s of scars) {
    if (s.kind !== 'crater') continue;
    const [x, y] = api.cellCenter(s.cells[0]!);
    const r = 12;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(120,160,185,0.9)';
    ctx.fill();
    strokePx(ctx, view, (() => {
      const p = new Path2D();
      p.arc(x, y, r + 1.5, 0, Math.PI * 2);
      return p;
    })(), 1.5, 'rgba(90,70,50,0.8)');
  }
}
const borderCache = new Recent<Int16Array, Path2D>();

function realmTint(api: WorldApi, owner: Int16Array): HTMLCanvasElement {
  const hit = tintCache.get(owner);
  if (hit) return hit;
  const k = 0.2;
  const { widthKm: W, heightKm: H } = api.size;
  const c = document.createElement('canvas');
  c.width = Math.ceil(W * k);
  c.height = Math.ceil(H * k);
  const ctx = c.getContext('2d')!;
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.lineWidth = 2 / k;
  for (let i = 0; i < api.cellCount; i++) {
    const o = owner[i]!;
    if (o < 0) continue;
    ctx.fillStyle = ctx.strokeStyle = realmColour(api, o);
    const p = api.cellPolygon(i);
    ctx.beginPath();
    ctx.moveTo(p[0]!, p[1]!);
    for (let j = 2; j < p.length; j += 2) ctx.lineTo(p[j]!, p[j + 1]!);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  const out = document.createElement('canvas');
  out.width = c.width;
  out.height = c.height;
  const octx = out.getContext('2d')!;
  if ('filter' in octx) octx.filter = 'blur(2px)';
  octx.drawImage(c, 0, 0);
  tintCache.set(owner, out);
  return out;
}

function realmBorders(api: WorldApi, owner: Int16Array): Path2D {
  const hit = borderCache.get(owner);
  if (hit) return hit;
  const g = geometry(api);
  const L = api.layers();
  const segs: [number, number][] = [];
  const { v1, v2, a, b } = g.edges;
  for (let e = 0; e < v1.length; e++) {
    const ca = a[e]!;
    const cb = b[e]!;
    if (cb < 0 || L.water[ca] || L.water[cb]) continue;
    const oa = owner[ca]!;
    const ob = owner[cb]!;
    if (oa === ob) continue;
    segs.push([v1[e]!, v2[e]!]);
  }
  const path = new Path2D();
  for (const chain of chainSegments(segs)) {
    const pts = smoothLine(
      g,
      chain.map((v) => g.vx[v]!),
      chain.map((v) => g.vy[v]!),
      3,
    );
    path.moveTo(pts[0]!, pts[1]!);
    for (let i = 2; i < pts.length; i += 2) path.lineTo(pts[i]!, pts[i + 1]!);
  }
  borderCache.set(owner, path);
  return path;
}

const landCache = new Recent<Int16Array, Map<number, Path2D>>();

/** Each realm's land as one path of whole cells, for solid political colour. */
function realmLand(api: WorldApi, owner: Int16Array): Map<number, Path2D> {
  const hit = landCache.get(owner);
  if (hit) return hit;
  const out = new Map<number, Path2D>();
  for (let c = 0; c < api.cellCount; c++) {
    const o = owner[c]!;
    if (o < 0) continue;
    let path = out.get(o);
    if (!path) out.set(o, (path = new Path2D()));
    const p = api.cellPolygon(c);
    path.moveTo(p[0]!, p[1]!);
    for (let j = 2; j < p.length; j += 2) path.lineTo(p[j]!, p[j + 1]!);
    path.closePath();
  }
  landCache.set(owner, out);
  return out;
}

const edgeCache = new Recent<Int16Array, Map<number, Path2D>>();

/** Cell edges where the owner changes: around one realm, or (-1) between all of them on land. */
function rawBorder(api: WorldApi, owner: Int16Array, realm: number): Path2D {
  let byRealm = edgeCache.get(owner);
  if (!byRealm) edgeCache.set(owner, (byRealm = new Map()));
  const hit = byRealm.get(realm);
  if (hit) return hit;
  const g = geometry(api);
  const L = api.layers();
  const { v1, v2, a, b } = g.edges;
  const segs: [number, number][] = [];
  for (let e = 0; e < v1.length; e++) {
    const cb = b[e]!;
    const oa = owner[a[e]!]!;
    const ob = cb < 0 ? -1 : owner[cb]!;
    if (oa === ob) continue;
    if (realm >= 0 ? oa !== realm && ob !== realm : cb < 0 || L.water[a[e]!] || L.water[cb]) continue;
    segs.push([v1[e]!, v2[e]!]);
  }
  const path = new Path2D();
  for (const chain of chainSegments(segs)) {
    path.moveTo(g.vx[chain[0]!]!, g.vy[chain[0]!]!);
    for (let i = 1; i < chain.length; i++) path.lineTo(g.vx[chain[i]!]!, g.vy[chain[i]!]!);
  }
  byRealm.set(realm, path);
  return path;
}

/** The land seen through paper, so realm colours stand out. Drawn once per view, over the Atlas base. */
export function washForPolitical(ctx: CanvasRenderingContext2D, api: WorldApi, view: View, dpr: number): void {
  worldTransform(ctx, view, dpr);
  ctx.fillStyle = 'rgba(244,236,216,0.68)';
  ctx.fill(geometry(api).land);
  screenTransform(ctx, dpr);
}

/** Roads (well used), tracks (a single trade link) and sea routes for a year. */
function routePaths(api: WorldApi, year: number) {
  const g = geometry(api);
  const use = new Map<number, number>();
  const n = api.cellCount;
  const routes = api.routesAt(year);
  for (const r of routes) {
    if (r.kind !== 'land') continue;
    for (let i = 0; i + 1 < r.cells.length; i++) {
      const u = r.cells[i]!;
      const v = r.cells[i + 1]!;
      const k = u < v ? u * n + v : v * n + u;
      use.set(k, (use.get(k) ?? 0) + 1);
    }
  }
  // Busy ways become roads; quieter ones tracks, shown as you zoom in.
  const roads: [number, number][] = [];
  const minor: [number, number][] = [];
  const tracks: [number, number][] = [];
  for (const [k, count] of use) (count >= 4 ? roads : count >= 2 ? minor : tracks).push([Math.floor(k / n), k % n]);
  const toPath = (segs: [number, number][]) => {
    const p = new Path2D();
    for (const chain of chainSegments(segs)) {
      const pts = smoothLine(
        g,
        chain.map((c) => api.cellCenter(c)[0]),
        chain.map((c) => api.cellCenter(c)[1]),
        2,
        0.4,
      );
      p.moveTo(pts[0]!, pts[1]!);
      for (let i = 2; i < pts.length; i += 2) p.lineTo(pts[i]!, pts[i + 1]!);
    }
    return p;
  };
  const sea = new Path2D();
  for (const r of routes) {
    if (r.kind !== 'sea') continue;
    const cells = [...r.cells];
    const pts = smoothLine(
      g,
      cells.map((c) => api.cellCenter(c)[0]),
      cells.map((c) => api.cellCenter(c)[1]),
      3,
      0,
    );
    sea.moveTo(pts[0]!, pts[1]!);
    for (let i = 2; i < pts.length; i += 2) sea.lineTo(pts[i]!, pts[i + 1]!);
  }
  return { roads: toPath(roads), minor: toPath(minor), tracks: toPath(tracks), sea };
}

const spaced = (s: string) => s.toUpperCase().split('').join('\u200a').replace(/\u200a \u200a/g, '\u2002');

/** A realm's name in two lines for the map: "Kingdom of" small, "Fieldwall" large. */
function splitName(name: string): [string, string] {
  const m = /^(.+? of) (.+)$/.exec(name);
  return m ? [m[1]!, m[2]!] : ['', name];
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function drawAtlasYear(
  ctx: CanvasRenderingContext2D,
  api: WorldApi,
  view: View,
  overlay: AtlasOverlay,
  cssW: number,
  cssH: number,
  dpr: number,
): AtlasDrawn {
  const g = geometry(api);
  const { widthKm: W, heightKm: H } = api.size;
  const owner = api.territoryAt(overlay.year);
  const year = overlay.year;
  const { political, show } = overlay;
  const hits: MapHit[] = [];

  worldTransform(ctx, view, dpr);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.clip();

  // Realms: a faint wash and a dash-dot brick border; on the political map solid colour and ink.
  const chosen = overlay.selectedRealm;
  ctx.save();
  ctx.clip(g.land);
  if (political) {
    for (const [id, path] of realmLand(api, owner)) {
      ctx.globalAlpha = chosen === null ? 0.55 : id === chosen ? 0.72 : 0.22;
      ctx.fillStyle = realmColour(api, id);
      ctx.fill(path);
    }
  } else {
    ctx.globalAlpha = 0.07;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(realmTint(api, owner), 0, 0, W, H);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (political) {
    const borders = rawBorder(api, owner, -1);
    strokePx(ctx, view, borders, 5, 'rgba(250,244,228,0.75)');
    strokePx(ctx, view, borders, 2, INK);
  } else {
    drawScars(ctx, api, view, year, g.land);
    const borders = realmBorders(api, owner);
    strokePx(ctx, view, borders, 4, 'rgba(163,64,44,0.13)');
    strokePx(ctx, view, borders, 1.5, BRICK, [7, 3, 1.5, 3]);
  }
  if (chosen !== null) {
    const outline = rawBorder(api, owner, chosen);
    strokePx(ctx, view, outline, 5, 'rgba(255,236,170,0.75)');
    strokePx(ctx, view, outline, 2, '#cd961e');
  }

  // Roads, tracks and sea routes.
  const routes = routePaths(api, year);
  if (political) ctx.globalAlpha = 0.35;
  strokePx(ctx, view, routes.sea, 1, 'rgba(86,115,140,0.85)', [5, 4]);
  ctx.lineCap = 'round';
  if (overlay.zoom >= 2) strokePx(ctx, view, routes.tracks, 1.1, 'rgba(75,63,51,0.8)', [0.1, 3]);
  if (overlay.zoom >= 1.3) strokePx(ctx, view, routes.minor, 1.1, 'rgba(75,63,51,0.85)', [0.1, 3]);
  else strokePx(ctx, view, routes.minor, 0.8, 'rgba(75,63,51,0.6)', [0.1, 2.5]);
  strokePx(ctx, view, routes.roads, 1.3, 'rgba(75,63,51,0.9)');
  ctx.globalAlpha = 1;

  // Hover and selected region: a gold outline.
  for (const [id, alpha] of [
    [overlay.hoverRegion, 0.7],
    [overlay.selectedRegion, 1],
  ] as const) {
    if (id === null || id === undefined) continue;
    // A hovered sea would just trace the coast; seas light up only when chosen.
    const kind = api.regions()[id]?.kind;
    if (alpha < 1 && (kind === RegionKind.Sea || kind === RegionKind.Lake)) continue;
    const path = g.regionPath[id];
    if (!path) continue;
    strokePx(ctx, view, path, 5, `rgba(255,236,170,${0.6 * alpha})`);
    strokePx(ctx, view, path, 2, `rgba(205,150,30,${alpha})`);
  }
  ctx.restore();

  // Everything below is in screen pixels.
  screenTransform(ctx, dpr);
  ctx.save();
  ctx.beginPath();
  ctx.rect(view.offsetX, view.offsetY, W * view.scale, H * view.scale);
  ctx.clip();
  const at = (cell: number): [number, number] => {
    const [x, y] = api.cellCenter(cell);
    return [view.offsetX + x * view.scale, view.offsetY + y * view.scale];
  };
  const visible = (x: number, y: number) => x > -20 && y > -20 && x < cssW + 20 && y < cssH + 20;

  // Battlefields: crossed swords in brick red.
  ctx.lineCap = 'round';
  for (const b of show.battles ? api.battlefieldsAt(year) : []) {
    if (b.cell === null) continue;
    const [x, y] = at(b.cell);
    if (!visible(x, y)) continue;
    // Offset a little so the mark doesn't sit on the town it was fought for.
    const bx = x + 10;
    const by = y + 8;
    drawSwords(ctx, bx, by);
    hits.push({ kind: 'battle', id: b.id, x0: bx - 7, y0: by - 7, x1: bx + 7, y1: by + 7 });
  }

  // Settlements.
  const list = api.settlementsAt(year);
  const order = [...list].sort((a, b) => a.population - b.population || a.id - b.id);
  const showVillages = overlay.zoom >= 1.8;
  // Seen from afar, on a phone, only the places that matter: the rest appear as you come closer.
  // Asking for every name asks for every place, too.
  const far = overlay.zoom < 0.6 && (overlay.screen?.w ?? cssW) < 600 && show.towns !== 'all';
  const shown = order.filter((s) => (s.capital || isCity(s) ? true : far ? false : s.tier === 'ruin' ? show.ruins : !isSmall(s) || showVillages));
  for (const s of shown) {
    const [x, y] = at(s.cell);
    if (!visible(x, y)) continue;
    drawSymbol(ctx, s, x, y, overlay.zoom);
  }

  // Beast lairs: a claw mark in a dark ring, named when zoomed in. Over the ruins some of them lie in.
  for (const b of show.lairs ? api.beastsAt(year) : []) {
    const [x, y] = at(b.lair);
    if (!visible(x, y)) continue;
    hits.push({ kind: 'beast', id: b.id, x0: x - 8, y0: y - 8, x1: x + 8, y1: y + 8 });
    ctx.fillStyle = 'rgba(243,233,210,0.85)';
    ctx.strokeStyle = '#5a1f14';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(x, y, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    for (const dx of [-2.6, 0, 2.6]) {
      ctx.moveTo(x + dx - 1.2, y - 3.6);
      ctx.quadraticCurveTo(x + dx + 1.4, y, x + dx - 0.6, y + 3.6);
    }
    ctx.stroke();
    if (overlay.zoom >= 1.6 && overlay.names !== false) {
      ctx.font = 'italic 10px Georgia, serif';
      ctx.fillStyle = '#5a1f14';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.name, x + 9, y);
    }
  }

  // Labels, most important first; each one claims its box.
  const taken: Box[] = [];
  const fits = (b: Box) => {
    if (b.x0 < view.offsetX || b.y0 < view.offsetY || b.x1 > view.offsetX + W * view.scale || b.y1 > view.offsetY + H * view.scale) return false;
    for (const t of taken) if (b.x0 < t.x1 && b.x1 > t.x0 && b.y0 < t.y1 && b.y1 > t.y0) return false;
    return true;
  };

  const label = (
    text: string,
    x: number,
    y: number,
    font: string,
    colour: string,
    opts: { angle?: number; align?: CanvasTextAlign; halo?: number; force?: boolean } = {},
  ): boolean => {
    if (overlay.names === false) return false;
    ctx.font = font;
    const w = ctx.measureText(text).width;
    const hgt = parseFloat(/(\d+(\.\d+)?)px/.exec(font)![1]!) * 1.1;
    const angle = opts.angle ?? 0;
    const align = opts.align ?? 'center';
    const ax = align === 'left' ? 0 : -w / 2;
    // Box of the rotated text.
    const cos = Math.abs(Math.cos(angle));
    const sin = Math.abs(Math.sin(angle));
    const bw = w * cos + hgt * sin;
    const bh = w * sin + hgt * cos;
    const cx = x + (ax + w / 2) * Math.cos(angle);
    const cy = y + (ax + w / 2) * Math.sin(angle);
    const box = { x0: cx - bw / 2, y0: cy - bh / 2, x1: cx + bw / 2, y1: cy + bh / 2 };
    if (!opts.force && !fits(box)) return false;
    taken.push(box);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = opts.halo ?? 3;
    ctx.strokeStyle = 'rgba(246,239,220,0.8)';
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = colour;
    ctx.fillText(text, 0, 0);
    ctx.restore();
    return true;
  };

  const serif = "Georgia, 'Palatino Linotype', 'Book Antiqua', serif";

  // The compass and scale bar are furniture: keep labels off them.
  {
    const on = overlay.screen ?? { x: 0, y: 0, w: cssW, h: cssH };
    const vx1 = Math.min(view.offsetX + W * view.scale, on.x + on.w);
    const vy0 = Math.max(view.offsetY, on.y);
    const vx0 = Math.max(view.offsetX, on.x);
    const vy1 = Math.min(view.offsetY + H * view.scale, on.y + on.h);
    const small = overlay.screen !== undefined && isSmallSheet(on.w, on.h);
    taken.push(small ? { x0: vx1 - 44, y0: vy0 + 4, x1: vx1 - 4, y1: vy0 + 50 } : { x0: vx1 - 82, y0: vy0 + 10, x1: vx1 - 10, y1: vy0 + 90 });
    if (!small || view.offsetY + H * view.scale + BELOW >= on.y + on.h) taken.push({ x0: vx0 + 8, y0: vy1 - 44, x1: vx0 + (small ? 140 : 200), y1: vy1 - 6 });
    // The zoom buttons sit over the top-left corner of the canvas.
    taken.push({ x0: on.x, y0: on.y, x1: on.x + 64, y1: on.y + (overlay.buttons ?? 130) });
  }

  // Capitals' names come first: a realm label must never hide its seat.
  const capitalFont = `bold 13px ${serif}`;
  const placeName = (s: SettlementState, font: string, colour: string, off: number) => {
    const [x, y] = at(s.cell);
    if (!visible(x, y)) return;
    ctx.font = font;
    const left = x - off - ctx.measureText(s.name).width;
    if (!label(s.name, x + off, y, font, colour, { align: 'left' }) && !label(s.name, left, y, font, colour, { align: 'left' })) return;
    hits.push({ kind: 'town', id: s.id, ...taken[taken.length - 1]! });
  };
  for (const s of shown) {
    if (!s.capital && !isCity(s)) continue;
    const [x, y] = at(s.cell);
    taken.push({ x0: x - 6, y0: y - 6, x1: x + 6, y1: y + 6 });
  }
  for (const s of list) if (s.capital) placeName(s, capitalFont, INK, 10);

  // Realm names: what it is in small italics, its name in large spaced capitals below.
  const realms = api.realms();
  const sums = new Map<number, [number, number, number]>();
  for (let c = 0; c < api.cellCount; c++) {
    const o = owner[c]!;
    if (o < 0) continue;
    const [x, y] = api.cellCenter(c);
    const s = sums.get(o) ?? [0, 0, 0];
    s[0] += x;
    s[1] += y;
    s[2]++;
    sums.set(o, s);
  }
  const realmText = (id: number, x: number, y: number, size: number): boolean => {
    if (overlay.names === false) return false;
    const [kind, core] = splitName(realms[id]!.name);
    const text = spaced(core);
    const big = `${political ? 'bold ' : ''}${size.toFixed(1)}px ${serif}`;
    const small = `italic ${Math.max(10, size * 0.62).toFixed(1)}px ${serif}`;
    ctx.font = big;
    let w = ctx.measureText(text).width;
    ctx.font = small;
    w = Math.max(w, ctx.measureText(kind).width);
    const up = kind ? size * 0.95 : 0;
    const box = { x0: x - w / 2, y0: y - up - size * 0.55, x1: x + w / 2, y1: y + size * 0.55 };
    if (!fits(box)) return false;
    const colour = political ? INK : '#8a5a1c';
    if (kind) label(kind, x, y - up, small, colour, { halo: 3, force: true });
    label(text, x, y, big, colour, { halo: 4, force: true });
    taken.push(box);
    hits.push({ kind: 'realm', id, ...box });
    return true;
  };
  const realmLabels = [...sums].filter(([, s]) => s[2] >= (political ? 12 : 40)).sort((a, b) => b[1][2] - a[1][2] || a[0] - b[0]);
  for (const [id, [sx, sy, count]] of show.realms ? realmLabels : []) {
    const cx = sx / count;
    const cy = sy / count;
    // Nearest owned cell to the middle, so the label sits on the realm.
    let best = -1;
    let bestD = Infinity;
    for (let c = 0; c < api.cellCount; c++) {
      if (owner[c] !== id) continue;
      const [x, y] = api.cellCenter(c);
      const d = (x - cx) ** 2 + (y - cy) ** 2;
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    const [x, y] = at(best);
    const size = Math.max(11, Math.min(political ? 26 : 22, Math.sqrt(count * api.cellArea(best)) * view.scale * 0.09));
    // Beside a capital's name if need be, and smaller if it still won't fit.
    for (const k of [1, 0.75]) {
      const sz = Math.max(11, size * k);
      if ([-1, 1.6, -2.6, 3.2].some((dy) => realmText(id, x, y + dy * sz, sz))) break;
    }
  }

  // Region names: ranges along their ridge, water in blue italics.
  const regions = api
    .regions()
    .filter((r) => r.name)
    .sort((a, b) => b.areaKm2 - a.areaKm2);
  const L = api.layers();
  const regionLabel = (r: (typeof regions)[number]) => {
    const lengthPx = r.lengthKm * view.scale;
    const [x, y] = at(r.labelCell);
    if (!visible(x, y)) return;
    const water = r.kind === RegionKind.Sea || r.kind === RegionKind.Lake;
    const text = r.kind === RegionKind.Lake ? r.name : spaced(r.name.replace(/^the /, 'The '));
    const maxSize = r.kind === RegionKind.Sea ? 19 : r.kind === RegionKind.Plains ? 13 : 16;
    const size = Math.max(9, Math.min(maxSize, (lengthPx / text.length) * 1.1));
    let angle = 0;
    if (r.kind === RegionKind.Mountains || r.kind === RegionKind.Hills || r.kind === RegionKind.Forest) {
      angle = r.angle;
      if (angle > Math.PI / 2) angle -= Math.PI;
      if (angle < -Math.PI / 2) angle += Math.PI;
      angle = Math.max(-1.1, Math.min(1.1, angle));
      if (r.kind === RegionKind.Forest) angle *= 0.5;
    }
    const colour =
      water ? '#2f5a8a'
      : r.kind === RegionKind.Mountains ? '#8b2e1e'
      : r.kind === RegionKind.Hills ? '#8a5a32'
      : r.kind === RegionKind.Forest || r.kind === RegionKind.Jungle ? '#3f6b2c'
      : r.kind === RegionKind.Desert || r.kind === RegionKind.Plains ? '#a0682a'
      : r.kind === RegionKind.Marsh ? '#4d6b52'
      : r.kind === RegionKind.SaltFlat ? '#8a7a5a'
      : '#5d6b78';
    const style = water || r.kind === RegionKind.Plains ? 'italic ' : '';
    // The label must lie over its own region (or open water), not spill across a coast.
    const fitsRegion = (sz: number) => {
      ctx.font = `${style}${sz.toFixed(1)}px ${serif}`;
      const half = ctx.measureText(text).width / 2;
      const [wx, wy] = api.cellCenter(r.labelCell);
      let good = 0;
      for (let i = 0; i <= 6; i++) {
        const t = ((i / 6) * 2 - 1) * half;
        const c = api.cellAt(wx + (t * Math.cos(angle)) / view.scale, wy + (t * Math.sin(angle)) / view.scale);
        if (L.regionOf[c] === r.id || (water && L.water[c])) good++;
      }
      return good >= (water ? 6 : 4);
    };
    let sz = size;
    for (let tries = 0; tries < 3 && !fitsRegion(sz); tries++) sz *= 0.8;
    if (sz < 8.5 || !fitsRegion(sz)) return;
    label(text, x, y, `${style}${sz.toFixed(1)}px ${serif}`, colour, { angle, halo: water ? 2.5 : 3 });
  };
  // Big regions claim their space before the towns; small ones fit in around them.
  // The political map names only the seas: land names there belong to realms.
  const regionNames = political ? regions.filter((r) => r.kind === RegionKind.Sea) : regions;
  for (const r of regionNames) if (r.lengthKm * view.scale >= 150) regionLabel(r);
  // Settlement symbols are obstacles for every label from here on.
  // With every name asked for, names may run over the smaller ones.
  for (const s of shown) {
    if (show.towns === 'all' && !s.capital && !isCity(s)) continue;
    const [x, y] = at(s.cell);
    const r = isSmall(s) ? 2 : s.tier === 'metropolis' && !s.capital ? 10 : 6;
    taken.push({ x0: x - r, y0: y - r, x1: x + r, y1: y + r });
  }

  // Settlement names: capitals and cities first.
  const rank = (s: SettlementState) => (s.capital ? 5 : s.tier === 'metropolis' ? 4 : s.tier === 'city' ? 3 : s.tier === 'town' ? 2 : s.tier === 'ruin' ? 1 : 0);
  const minRank = show.towns === 'all' ? 0 : overlay.zoom >= 3 ? 0 : overlay.zoom >= 1.4 ? 1 : 3;
  const named = (show.towns === 'none' ? [] : shown).filter((s) => rank(s) >= minRank).sort((a, b) => rank(b) - rank(a) || b.population - a.population || a.id - b.id);
  for (const s of named) {
    if (s.capital) continue;
    const font =
      s.tier === 'metropolis'
        ? `bold 13px ${serif}`
        : s.tier === 'city'
          ? `bold 12px ${serif}`
          : s.tier === 'ruin'
            ? `italic 10.5px ${serif}`
            : s.tier === 'town'
              ? `12px ${serif}`
              : `10px ${serif}`;
    placeName(s, font, s.tier === 'ruin' ? '#5a5248' : INK, s.tier === 'metropolis' ? 13 : s.tier === 'city' ? 9 : 7);
  }

  for (const r of regionNames) if (r.lengthKm * view.scale >= 55 && r.lengthKm * view.scale < 150) regionLabel(r);

  // Selection and focus rings.
  const ring = (cell: number, colour: string) => {
    const [x, y] = at(cell);
    ctx.strokeStyle = colour;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(x, y, 11, 0, Math.PI * 2);
    ctx.stroke();
  };
  if (overlay.focusCell !== null) ring(overlay.focusCell, '#c9302c');
  if (overlay.selected !== null) {
    const s = list.find((t) => t.id === overlay.selected);
    if (s) ring(s.cell, '#d8a21b');
  }
  ctx.restore();

  drawBorder(ctx, api, view);
  if (!overlay.screen) drawFurniture(ctx, api, view, cssW, cssH);
  // Only what is drawn can be clicked.
  return { towns: shown, hits };
}

/** Two crossed swords with hilts, so a battlefield doesn't read as a crossed-out town. */
function drawSwords(ctx: CanvasRenderingContext2D, x: number, y: number) {
  const blades = () => {
    ctx.beginPath();
    for (const d of [-1, 1]) {
      ctx.moveTo(x - 5.5 * d, y - 5.5);
      ctx.lineTo(x + 5.5 * d, y + 5.5);
      // The crossguard, square to the blade.
      ctx.moveTo(x + 1.4 * d, y + 5);
      ctx.lineTo(x + 5 * d, y + 1.4);
    }
    ctx.stroke();
  };
  ctx.strokeStyle = 'rgba(250,244,228,0.9)';
  ctx.lineWidth = 3.6;
  blades();
  ctx.strokeStyle = BRICK;
  ctx.lineWidth = 1.5;
  blades();
}

/** Atlas symbols, after the style tile. */
function drawSymbol(ctx: CanvasRenderingContext2D, s: SettlementState, x: number, y: number, zoom: number) {
  ctx.lineWidth = 1.3;
  ctx.strokeStyle = INK;
  if (s.tier === 'ruin') {
    // Two broken pillars on their base, faint until you zoom in.
    const k = zoom >= 1.4 ? 1.25 : 0.9;
    ctx.globalAlpha = zoom >= 1.4 ? 0.95 : 0.6;
    ctx.strokeStyle = '#6a6056';
    ctx.lineWidth = 1.7 * k;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.moveTo(x - 1.9 * k, y + 3 * k);
    ctx.lineTo(x - 1.9 * k, y - 3.4 * k);
    ctx.moveTo(x + 1.9 * k, y + 3 * k);
    ctx.lineTo(x + 1.9 * k, y - 0.6 * k);
    ctx.stroke();
    ctx.lineWidth = 1.1 * k;
    ctx.beginPath();
    ctx.moveTo(x - 4 * k, y + 3.2 * k);
    ctx.lineTo(x + 4 * k, y + 3.2 * k);
    ctx.stroke();
    ctx.globalAlpha = 1;
    return;
  }
  const dwarf = RACES[s.race].delver === true;
  if (s.capital) {
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(x, y, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(x, y, 3.6, 0, Math.PI * 2);
    ctx.fill();
    // The flag.
    ctx.fillStyle = BRICK;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(x, y - 6.5);
    ctx.lineTo(x, y - 15);
    ctx.lineTo(x + 6.5, y - 12.3);
    ctx.lineTo(x, y - 9.6);
    ctx.fill();
    ctx.stroke();
    return;
  }
  if (s.tier === 'metropolis') {
    // A city's own symbol, larger, in a second ring.
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(x, y, 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1.15, 1.15);
    drawSymbol(ctx, { ...s, tier: 'city' }, 0, 0, zoom);
    ctx.restore();
    return;
  }
  if (dwarf && s.tier === 'city') {
    // Dwarf hold: a square with a gate.
    const r = 5.5;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.rect(x - r, y - r, 2 * r, 2 * r);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.moveTo(x - r * 0.52, y + r);
    ctx.lineTo(x - r * 0.52, y + r * 0.2);
    ctx.arc(x, y + r * 0.2, r * 0.52, Math.PI, 0);
    ctx.lineTo(x + r * 0.52, y + r);
    ctx.closePath();
    ctx.fill();
    return;
  }
  if (s.port && s.tier === 'city') {
    const r = 6;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y - r * 0.6);
    ctx.lineTo(x, y + r * 0.6);
    ctx.moveTo(x - r * 0.6, y + r * 0.2);
    ctx.quadraticCurveTo(x, y + r * 0.9, x + r * 0.6, y + r * 0.2);
    ctx.moveTo(x - r * 0.4, y - r * 0.3);
    ctx.lineTo(x + r * 0.4, y - r * 0.3);
    ctx.stroke();
    return;
  }
  if (s.tier === 'city') {
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(x, y, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(x, y, 2.2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.fillStyle = INK;
  ctx.beginPath();
  if (dwarf && s.tier === 'town') ctx.rect(x - 2.4, y - 2.4, 4.8, 4.8);
  else ctx.arc(x, y, s.tier === 'town' ? 3 : s.tier === 'village' ? 1.7 : 1.2, 0, Math.PI * 2);
  ctx.fill();
}

/** Double rule, compass rose and scale bar. */
function drawBorder(ctx: CanvasRenderingContext2D, api: WorldApi, view: View) {
  const w = api.size.widthKm * view.scale;
  const h = api.size.heightKm * view.scale;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.strokeRect(view.offsetX - 3, view.offsetY - 3, w + 6, h + 6);
  ctx.lineWidth = 0.8;
  ctx.strokeRect(view.offsetX, view.offsetY, w, h);
}

/** The compass and the scale bar, which stay in their corners of the screen. */
/** Whether the map is shown so small that its furniture must be, too. */
export const isSmallSheet = (cssW: number, cssH: number) => cssW < 600 || cssH < 400;

/** Room the scale bar needs below the map to stand there rather than on it. */
const BELOW = 34;

export function drawFurniture(ctx: CanvasRenderingContext2D, api: WorldApi, view: View, cssW: number, cssH: number, small = false) {
  const { widthKm: W, heightKm: H } = api.size;
  const x0 = view.offsetX;
  const y0 = view.offsetY;
  const x1 = x0 + W * view.scale;
  const y1 = y0 + H * view.scale;
  // Visible part of the map, so the furniture stays on screen while zoomed.
  const vx0 = Math.max(x0, 0);
  const vy0 = Math.max(y0, 0);
  const vx1 = Math.min(x1, cssW);
  const vy1 = Math.min(y1, cssH);

  // Compass rose, top right.
  const k = small ? 0.55 : 1;
  ctx.save();
  ctx.translate(vx1 - (small ? 24 : 46), vy0 + (small ? 30 : 52));
  ctx.scale(k, k);
  ctx.fillStyle = 'rgba(244,234,210,0.75)';
  ctx.beginPath();
  ctx.arc(0, 0, 25, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.arc(0, 0, 22, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 8; i++) {
    const long = i % 2 === 0;
    const r = long ? 30 : 16;
    const a = (i * Math.PI) / 4 - Math.PI / 2;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      ctx.lineTo(Math.cos(a + side * 0.42) * (long ? 6 : 5), Math.sin(a + side * 0.42) * (long ? 6 : 5));
      ctx.closePath();
      ctx.fillStyle = side < 0 ? INK : '#fbf7ec';
      ctx.fill();
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }
  }
  ctx.fillStyle = INK;
  ctx.font = `bold ${small ? 16 : 12}px Georgia, 'Palatino Linotype', serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(246,239,220,0.9)';
  ctx.strokeText('N', 0, -31);
  ctx.fillText('N', 0, -31);
  ctx.restore();

  // Scale bar, bottom left: a round number of km about 120 px long.
  const nice = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000];
  const km = nice.find((n) => n * view.scale >= (small ? 55 : 110)) ?? 2000;
  const len = km * view.scale;
  // A small map has nothing to spare: under it or beside it, where there is room.
  const below = small && y1 + BELOW < cssH;
  const beside = small && !below && x0 > len + 50;
  const sx = beside ? x0 - len - 40 : vx0 + 18;
  const sy = below ? y1 + 24 : vy1 - 22;
  if (!below && !beside) {
    ctx.fillStyle = 'rgba(244,234,210,0.8)';
    ctx.fillRect(sx - 8, sy - 18, len + 46, 30);
  }
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.8;
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 === 0 ? INK : '#fbf7ec';
    ctx.fillRect(sx + (i * len) / 4, sy, len / 4, 4);
    ctx.strokeRect(sx + (i * len) / 4, sy, len / 4, 4);
  }
  ctx.fillStyle = INK;
  ctx.font = "10px Georgia, 'Palatino Linotype', serif";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText('0', sx, sy - 2);
  ctx.fillText(`${km / 2}`, sx + len / 2, sy - 2);
  ctx.textAlign = 'left';
  ctx.fillText(`${km} km`, sx + len - 6, sy - 2);
}

export { PAPER, hexA };
