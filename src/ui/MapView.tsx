import { useCallback, useEffect, useRef, useState } from 'react';
import type { SettlementState, WorldApi } from '../gen/api';
import { drawAtlasBase } from '../render/atlas';
import { drawAtlasYear, drawFurniture, isSmallSheet, washForPolitical, type AtlasDrawn, type MapHit, type MapShow } from '../render/atlasYear';
import { drawDebug, type DebugLayer } from '../render/debug';
import { drawSettlements } from '../render/flatMap';
import { detail, fitView, moveView, resizeView, toScreen, toWorld, type View } from '../render/view';
import type { Film, Mark } from './film';
import { drawMark, markMs } from './marks';
import { Gestures, glideAt, glideOver, type GestureEvents } from './gestures';

export type MapStyle = 'atlas' | 'political' | 'debug';

export type PickKind = MapHit['kind'] | 'region';

interface Props {
  api: WorldApi;
  year: number;
  style: MapStyle;
  debugLayer: DebugLayer;
  selected: number | null;
  selectedRegion: number | null;
  selectedRealm: number | null;
  focusCell: number | null;
  show: MapShow;
  film: Film;
  playing: boolean;
  /** Keep the chosen town on screen: on a phone a page takes half the map away. */
  follow: boolean;
  onPick: (kind: PickKind, id: number | null) => void;
  onHover: (cell: number | null, settlement: SettlementState | null, region: number | null) => void;
}

/**
 * The map as last drawn in full: more than fits the screen, so it can be moved
 * about without drawing anything again.
 */
interface Scene {
  api: WorldApi;
  style: MapStyle;
  layer: DebugLayer;
  w: number;
  h: number;
  /** The view on screen it was drawn for. */
  live: View;
  /** The same view on the larger canvas. */
  view: View;
  pad: number;
  dpr: number;
  /** What does not change with the year. */
  base: HTMLCanvasElement;
  /** With the year drawn over it. */
  map: HTMLCanvasElement;
}

/** The whole map, to show where the scene does not reach yet: blurred, but never blank. */
interface Backdrop {
  api: WorldApi;
  style: MapStyle;
  layer: DebugLayer;
  view: View;
  dpr: number;
  canvas: HTMLCanvasElement;
}

/** How long a zoom step takes. */
const STEP_MS = 220;
const REST_MS = 160;
/** How long one year takes to fade into the next while history plays. */
const FADE_MS = 280;

const same = (a: View, b: View) => a.scale === b.scale && a.offsetX === b.offsetX && a.offsetY === b.offsetY;
const newCanvas = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
};

/** The small label by the pointer: what this is, and whose. */
function describe(api: WorldApi, year: number, u: { cell: number | null; s: SettlementState | null; hit: MapHit | null; region: number | null }): [string, string] | null {
  const realmName = (id: number) => (id >= 0 ? api.realms()[id]!.name : 'no realm');
  if (u.s) {
    const s = u.s;
    if (s.tier === 'ruin') return [s.name, 'A ruin. Click to read what happened'];
    return [s.name, `${s.capital ? `Seat of the ${realmName(s.realm)}` : `${s.tier[0]!.toUpperCase() + s.tier.slice(1)} in the ${realmName(s.realm)}`}, ${s.population.toLocaleString('en-GB')} people`];
  }
  if (u.hit?.kind === 'realm') {
    const r = api.realms()[u.hit.id]!;
    return [r.name, `A realm of ${r.people}. Click to read about it`];
  }
  if (u.hit?.kind === 'battle') {
    const e = api.event(u.hit.id);
    return [`A battlefield, ${e.year}`, e.text];
  }
  if (u.hit?.kind === 'beast') {
    const b = api.beast(u.hit.id);
    return [b.name, `The lair of a ${b.kind}`];
  }
  if (u.cell === null) return null;
  const name = u.region !== null ? api.regions()[u.region]!.name.replace(/^the /, 'The ') : '';
  const owner = api.territoryAt(year)[u.cell]!;
  if (owner >= 0) return [realmName(owner), name];
  return name ? [name, ''] : null;
}

/**
 * The map. It is drawn in full only when it rests; while it moves, that
 * drawing is moved and scaled, which keeps up with a finger on any phone.
 */
export function MapView(props: Props) {
  const { api, year, style, debugLayer, selected, selectedRegion, selectedRealm, focusCell, show, film, playing, follow, onPick, onHover } = props;
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<Scene | null>(null);
  const backdrop = useRef<Backdrop | null>(null);
  const view = useRef<View | null>(null);
  const fit = useRef<View | null>(null);
  const drawn = useRef<AtlasDrawn>({ towns: [], hits: [] });
  /** While history plays: the map as it was a year ago, fading out, and what is happening where. */
  const before = useRef<{ map: HTMLCanvasElement; scene: Scene; from: number } | null>(null);
  const marks = useRef<(Mark & { from: number })[]>([]);
  const settle = useRef<number | undefined>(undefined);
  /** The year and the scene last drawn. */
  const drawnYear = useRef(-1);
  const drawnScene = useRef<Scene | null>(null);
  const placed = useRef<{ api: WorldApi; fit: View; view: View; w: number; h: number } | null>(null);
  /** A glide or a zoom step under way. */
  const motion = useRef(0);
  const acts = useRef<GestureEvents>(null!);
  const gestures = useRef<Gestures | null>(null);
  gestures.current ??= new Gestures({
    start: () => acts.current.start(),
    move: (m) => acts.current.move(m),
    glide: (vx, vy) => acts.current.glide(vx, vy),
    tap: (x, y, touch) => acts.current.tap(x, y, touch),
    step: (x, y, way) => acts.current.step(x, y, way),
    hold: (x, y) => acts.current.hold(x, y),
  });
  const [size, setSize] = useState({ w: 0, h: 0 });
  /** Goes up when the map has come to rest somewhere else and wants drawing. */
  const [rest, setRest] = useState(0);
  const rested = useRef(0);
  const [hoverRegion, setHoverRegion] = useState<number | null>(null);
  /** Where the pointer rests, so its label can follow the year and the view. */
  const pointer = useRef<{ x: number; y: number; touch: boolean } | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number; title: string; text: string } | null>(null);

  useEffect(() => {
    const ro = new ResizeObserver(([entry]) => {
      const r = entry!.contentRect;
      setSize({ w: Math.floor(r.width), h: Math.floor(r.height) });
    });
    ro.observe(wrap.current!);
    return () => ro.disconnect();
  }, []);

  // A new world: show all of it. A new window size: stay where we are.
  useEffect(() => {
    if (size.w === 0 || size.h === 0) return;
    stop();
    const was = placed.current;
    fit.current = fitView(api, size.w, size.h, Math.min(14, size.w * 0.02));
    view.current = was?.api === api ? resizeView(api, { ...was, view: view.current! }, fit.current, size.w, size.h) : fit.current;
    placed.current = { api, fit: fit.current, view: view.current, w: size.w, h: size.h };
    setRest((t) => t + 1);
  }, [api, size]);

  const drawBase = useCallback(
    (c: HTMLCanvasElement, v: View, dpr: number) => {
      const ctx = c.getContext('2d')!;
      const [w, h] = [c.width / dpr, c.height / dpr];
      const t0 = performance.now();
      if (style === 'debug') {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawDebug(ctx, api, v, debugLayer);
      } else {
        drawAtlasBase(ctx, api, v, w, h, dpr);
        if (style === 'political') washForPolitical(ctx, api, v, dpr);
      }
      if (import.meta.env.DEV) console.debug(`map base ${style}: ${(performance.now() - t0).toFixed(0)} ms`);
    },
    [api, style, debugLayer],
  );

  /** Puts the map on screen as the view is now, from what is already drawn. */
  const paint = useCallback(() => {
    const c = canvas.current;
    const v = view.current;
    const s = scene.current;
    if (!c || !v || !s) return;
    const { dpr } = s;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#e8dcbf';
    ctx.fillRect(0, 0, c.width, c.height);
    const put = (img: HTMLCanvasElement, from: View, its: number) => {
      const k = v.scale / from.scale;
      const f = (dpr / its) * k;
      const [x, y] = [dpr * (v.offsetX - from.offsetX * k), dpr * (v.offsetY - from.offsetY * k)];
      if (f === 1) ctx.setTransform(1, 0, 0, 1, Math.round(x), Math.round(y));
      else ctx.setTransform(f, 0, 0, f, x, y);
      ctx.drawImage(img, 0, 0);
    };
    const b = backdrop.current;
    if (b && !same(v, s.live)) put(b.canvas, b.view, b.dpr);
    const now = performance.now();
    const old = before.current;
    const fade = old?.scene === s ? (now - old.from) / FADE_MS : 1;
    if (old && fade < 1) {
      put(old.map, s.view, s.dpr);
      ctx.globalAlpha = Math.max(0, fade);
    }
    put(s.map, s.view, s.dpr);
    ctx.globalAlpha = 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const m of marks.current) {
      const [x, y] = toScreen(v, ...s.api.cellCenter(m.cell));
      if (x > -60 && y > -60 && x < s.w + 60 && y < s.h + 60) drawMark(ctx, x, y, m.kind, m.great, now - m.from);
    }
    if (s.style !== 'debug') drawFurniture(ctx, s.api, v, s.w, s.h, isSmallSheet(s.w, s.h));
  }, []);

  /** Draws the scene in full: the land if it changed or the map was moved, and the year. */
  useEffect(() => {
    const c = canvas.current;
    const v = view.current;
    if (!c || !v || size.w === 0 || size.h === 0) return;
    const dpr = window.devicePixelRatio || 1;
    let s = scene.current;
    const stale = !s || s.api !== api || s.style !== style || s.layer !== debugLayer || s.w !== size.w || s.h !== size.h || s.dpr !== dpr;
    // A year that changes under a moving finger is drawn on the old scene; the land waits for a rest.
    const pause = rested.current !== rest;
    rested.current = rest;
    if (!s || stale || (pause && !same(s.live, v))) {
      // A finger moves the map further before it looks again than a mouse does.
      // Whole device pixels, or the map at rest would be smeared over the ones between.
      const pad = Math.round(Math.max(size.w, size.h) * (matchMedia('(pointer: coarse)').matches ? 0.2 : 0.08) * dpr) / dpr;
      const [w, h] = [(size.w + 2 * pad) * dpr, (size.h + 2 * pad) * dpr];
      const fits = s && s.base.width === Math.round(w) && s.base.height === Math.round(h);
      const padded = { scale: v.scale, offsetX: v.offsetX + pad, offsetY: v.offsetY + pad };
      s = scene.current = { api, style, layer: debugLayer, w: size.w, h: size.h, live: v, view: padded, pad, dpr, base: fits ? s!.base : newCanvas(w, h), map: fits ? s!.map : newCanvas(w, h) };
      drawBase(s.base, s.view, dpr);
    }
    const b = backdrop.current;
    if (!b || b.api !== api || b.style !== style || b.layer !== debugLayer) {
      const f = fit.current!;
      const [w, h] = [api.size.widthKm * f.scale, api.size.heightKm * f.scale];
      const whole = { scale: f.scale, offsetX: 0, offsetY: 0 };
      const img = newCanvas(w, h);
      if (same(v, f)) img.getContext('2d')!.drawImage(s.base, s.view.offsetX * dpr, s.view.offsetY * dpr, w * dpr, h * dpr, 0, 0, img.width, img.height);
      else drawBase(img, whole, 1);
      backdrop.current = { api, style, layer: debugLayer, view: whole, dpr: 1, canvas: img };
    }

    const t0 = performance.now();
    const fading = playing && drawnYear.current !== year && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (fading && before.current?.scene === s) {
      // Swap the two drawings: the one on screen fades out while the new year goes on the other.
      [before.current.map, s.map] = [s.map, before.current.map];
    } else if (fading && drawnScene.current === s) {
      before.current = { map: s.map, scene: s, from: 0 };
      s.map = newCanvas(s.map.width, s.map.height);
    }
    const ctx = s.map.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, s.map.width, s.map.height);
    ctx.drawImage(s.base, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (style === 'debug') {
      drawn.current = { towns: drawSettlements(ctx, api, s.view, { year, hoverCell: null, selected, focusCell }), hits: [] };
    } else {
      const zoom = detail(api, fit.current!, s.view);
      const political = style === 'political';
      drawn.current = drawAtlasYear(
        ctx,
        api,
        s.view,
        { year, selected, focusCell, hoverRegion: political ? null : hoverRegion, selectedRegion, selectedRealm, zoom, political, show, buttons: matchMedia('(pointer: coarse)').matches ? 56 : 130, screen: { x: s.pad, y: s.pad, w: size.w, h: size.h } },
        s.map.width / dpr,
        s.map.height / dpr,
        dpr,
      );
    }

    const [cw, ch] = [Math.round(size.w * dpr), Math.round(size.h * dpr)];
    if (c.width !== cw || c.height !== ch) {
      c.width = cw;
      c.height = ch;
      c.style.width = `${size.w}px`;
      c.style.height = `${size.h}px`;
    }
    if (before.current?.scene === s && fading) before.current.from = performance.now();
    drawnYear.current = year;
    drawnScene.current = s;
    paint();
    if (playing) film.drew(performance.now() - t0, performance.now());
    // What lies under a resting pointer changes with the year and the view.
    if (pointer.current) showTip(pointer.current.x, pointer.current.y, under(pointer.current.x, pointer.current.y, pointer.current.touch));
  }, [api, size, year, style, debugLayer, selected, selectedRegion, selectedRealm, show, focusCell, hoverRegion, rest, film, playing, drawBase, paint]);

  // While history plays the map is painted anew whenever something on it moves.
  useEffect(() => {
    if (!playing) return;
    let id = 0;
    let busy = false;
    const next = () => {
      const now = performance.now();
      const fresh = film.takeMarks();
      // The rings of a great event go with its caption.
      if (!film.snapshot().scene || fresh.some((m) => m.great)) marks.current = marks.current.filter((m) => !m.great);
      for (const m of fresh) marks.current.push({ ...m, from: now });
      const v = view.current;
      if (v && scene.current && fresh.some((m) => m.great)) {
        const h = scene.current.h;
        const ys = fresh.filter((m) => m.great).map((m) => toScreen(v, ...api.cellCenter(m.cell))[1]);
        const near = (from: number, to: number) => ys.filter((y) => y >= from && y <= to).length;
        film.place(near(0, h * 0.25) > near(h * 0.75, h));
      }
      marks.current = marks.current.filter((m) => now - m.from < markMs(m.great));
      const moving = marks.current.length > 0 || (before.current !== null && now - before.current.from < FADE_MS);
      // Once more when it is over, to wipe the last of it.
      if (moving || busy) paint();
      busy = moving;
      id = requestAnimationFrame(next);
    };
    next();
    return () => {
      cancelAnimationFrame(id);
      marks.current = [];
      before.current = null;
      paint();
    };
  }, [playing, api, film, paint]);

  /** Moves the map now, and draws it afresh once it has rested. */
  const go = (v: View) => {
    view.current = v;
    if (placed.current) placed.current.view = v;
    pointer.current = null;
    setTip(null);
    paint();
    window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => setRest((t) => t + 1), REST_MS);
  };
  const stop = () => {
    cancelAnimationFrame(motion.current);
    motion.current = 0;
  };
  /** Runs a movement frame by frame until it says it is done. */
  const run = (frame: (ms: number) => boolean) => {
    stop();
    const t0 = performance.now();
    const next = () => {
      motion.current = requestAnimationFrame(() => {
        if (frame(performance.now() - t0)) motion.current = 0;
        else next();
      });
    };
    next();
  };
  useEffect(
    () => () => {
      cancelAnimationFrame(motion.current);
      window.clearTimeout(settle.current);
      gestures.current?.cancel();
    },
    [],
  );

  const moveBy = (m: { dx: number; dy: number; factor: number; x: number; y: number }) => view.current && go(moveView(api, fit.current!, view.current, m, size.w, size.h));
  /** Brings a place on screen, if it is not there. */
  const bring = (cell: number) => {
    const v = view.current;
    if (!v || !size.w) return;
    const [x, y] = toScreen(v, ...api.cellCenter(cell));
    const m = 30;
    if (x > m && y > m && x < size.w - m && y < size.h - m) return;
    const [dx, dy] = [size.w / 2 - x, size.h / 2 - y];
    let done = 0;
    run((ms) => {
      const t = Math.min(1, ms / STEP_MS);
      const eased = 1 - (1 - t) ** 3;
      moveBy({ dx: dx * (eased - done), dy: dy * (eased - done), factor: 1, x: 0, y: 0 });
      done = eased;
      return t >= 1;
    });
  };
  useEffect(() => {
    if (!follow || selected === null) return;
    const s = api.settlementsAt(year).find((t) => t.id === selected);
    if (s) bring(s.cell);
    // Only when a page opens or the map changes size: after that the map is the reader's to move.
  }, [follow, api, selected, size]);

  /** One zoom step, eased, around a point that stays put. */
  const zoomStep = (x: number, y: number, factor: number) => {
    let done = 0;
    run((ms) => {
      const t = Math.min(1, ms / STEP_MS);
      const eased = 1 - (1 - t) ** 3;
      moveBy({ dx: 0, dy: 0, factor: factor ** (eased - done), x, y });
      done = eased;
      return t >= 1;
    });
  };

  // Wheel zoom needs a non-passive listener to stop the page scrolling.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = c.getBoundingClientRect();
      stop();
      // A pinch on a trackpad arrives as a wheel with Ctrl, in much smaller steps;
      // so does a real wheel with Ctrl held, in big ones.
      moveBy({ dx: 0, dy: 0, factor: Math.exp(e.ctrlKey ? -0.01 * Math.max(-25, Math.min(25, e.deltaY)) : -e.deltaY * 0.0015), x: e.clientX - rect.left, y: e.clientY - rect.top });
    };
    c.addEventListener('wheel', onWheel, { passive: false });
    return () => c.removeEventListener('wheel', onWheel);
  });

  /** The settlement under the pointer, if any, within a few pixels. */
  const pick = (px: number, py: number, radius: number): SettlementState | null => {
    const v = view.current;
    if (!v) return null;
    let best: SettlementState | null = null;
    let bestD = radius * radius;
    for (const s of drawn.current.towns) {
      const [x, y] = toScreen(v, ...api.cellCenter(s.cell));
      const d = (x - px) ** 2 + (y - py) ** 2;
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return best;
  };

  const local = (e: React.PointerEvent<HTMLCanvasElement> | React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top] as const;
  };

  /** What lies at a point on screen. A fingertip covers more than a pointer. */
  const under = (px: number, py: number, touch = false) => {
    const v = view.current!;
    const reach = touch ? 2.2 : 1;
    const [x, y] = toWorld(v, px, py);
    const inside = x >= 0 && y >= 0 && x <= api.size.widthKm && y <= api.size.heightKm;
    const cell = inside ? api.cellAt(x, y) : null;
    // A realm's big name wins over the dots it covers; then a symbol right under
    // the pointer, then other names and marks, then a symbol close by.
    let hit: MapHit | null = null;
    // Names and marks were placed on the scene, which may have moved since.
    const at = scene.current!.view;
    const hx = at.offsetX + ((px - v.offsetX) * at.scale) / v.scale;
    const hy = at.offsetY + ((py - v.offsetY) * at.scale) / v.scale;
    for (const h of drawn.current.hits) if (hx >= h.x0 && hx <= h.x1 && hy >= h.y0 && hy <= h.y1) hit = h;
    let s = hit?.kind === 'realm' ? null : pick(px, py, 5);
    // A lich lairs in a ruin: the lair is what is drawn there.
    if (s?.tier === 'ruin' && hit?.kind === 'beast') s = null;
    if (s) hit = null;
    if (hit?.kind === 'town') {
      const id = hit.id;
      s = drawn.current.towns.find((t) => t.id === id) ?? null;
      hit = null;
    }
    // On the political map the land itself is worth clicking, so towns reach less far.
    if (!s && !hit) s = pick(px, py, (style === 'political' ? 6 : 9) * reach);
    const region = cell !== null && !s && !hit ? api.layers().regionOf[cell]! : null;
    return { cell, s, hit, region };
  };

  const showTip = (x: number, y: number, u = under(x, y)) => {
    const about = describe(api, year, u);
    const next = about && { x, y, title: about[0], text: about[1] };
    setTip((t) => (t && next && t.x === x && t.y === y && t.title === next.title && t.text === next.text ? t : next));
  };

  const open = (px: number, py: number, touch: boolean) => {
    if (!view.current || !scene.current) return;
    const { cell, s, hit, region } = under(px, py, touch);
    const owner = cell === null ? -1 : api.territoryAt(year)[cell]!;
    if (s) onPick('town', s.id);
    else if (hit) onPick(hit.kind, hit.id);
    // On the political map the land stands for its realm.
    else if (style === 'political' && owner >= 0) onPick('realm', owner);
    else onPick('region', region);
  };

  const shift = useRef(false);
  // The gestures live as long as the map; what they do follows the latest render.
  acts.current = {
    start: () => {
      const caught = motion.current !== 0;
      stop();
      // The label of a held finger goes with the next touch.
      if (pointer.current?.touch) {
        pointer.current = null;
        setTip(null);
      }
      return caught;
    },
    move: moveBy,
    glide: (vx, vy) => {
      let [x, y] = [0, 0];
      run((ms) => {
        const [nx, ny] = [glideAt(vx, ms), glideAt(vy, ms)];
        const was = view.current!;
        moveBy({ dx: nx - x, dy: ny - y, factor: 1, x: 0, y: 0 });
        [x, y] = [nx, ny];
        // Over when it is slow, or at the edge of the map.
        return glideOver(vx, vy, ms) || (ms > 50 && same(was, view.current!));
      });
    },
    tap: open,
    step: (x, y, way) => zoomStep(x, y, shift.current ? 0.5 : way > 0 ? 2 : 0.5),
    hold: (x, y) => {
      if (!view.current || !scene.current) return;
      pointer.current = { x, y, touch: true };
      showTip(x, y, under(x, y, true));
    },
  };

  return (
    <div ref={wrap} className="canvas-wrap">
      <canvas
        ref={canvas}
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          shift.current = e.shiftKey;
          e.currentTarget.setPointerCapture(e.pointerId);
          gestures.current!.down(e.pointerId, ...local(e), e.timeStamp, e.pointerType !== 'mouse');
        }}
        onPointerMove={(e) => {
          if (!view.current || !scene.current) return;
          const [px, py] = local(e);
          const g = gestures.current!;
          g.move(e.pointerId, px, py, e.timeStamp);
          if (g.moving) {
            e.currentTarget.style.cursor = 'grabbing';
            return;
          }
          // Only a mouse can point at something without touching it.
          if (e.pointerType !== 'mouse' || motion.current) return;
          const u = under(px, py);
          const { cell, s, hit, region } = u;
          e.currentTarget.style.cursor = s || hit || region !== null ? 'pointer' : 'grab';
          pointer.current = { x: px, y: py, touch: false };
          showTip(px, py, u);
          if (style === 'atlas' && region !== hoverRegion) setHoverRegion(region);
          onHover(cell, s, region);
        }}
        onPointerUp={(e) => {
          e.currentTarget.style.cursor = 'grab';
          gestures.current!.up(e.pointerId, e.timeStamp);
        }}
        onPointerCancel={() => gestures.current!.cancel()}
        onContextMenu={(e) => {
          // Holding a finger down asks what something is, not for the browser's menu.
          if ((e.nativeEvent as PointerEvent).pointerType !== 'mouse') e.preventDefault();
        }}
        onPointerLeave={(e) => {
          // A finger leaves when it lifts; its label stays until the next touch.
          if (e.pointerType !== 'mouse') return;
          setHoverRegion(null);
          pointer.current = null;
          setTip(null);
          onHover(null, null, null);
        }}
      />
      {tip && (
        <div
          className="map-tip"
          style={{
            ...(tip.x > size.w - 280 ? { right: size.w - tip.x + 12 } : { left: tip.x + 14 }),
            ...(tip.y > size.h - 110 ? { bottom: size.h - tip.y + 10 } : { top: tip.y + 16 }),
          }}
        >
          <strong>{tip.title}</strong>
          {tip.text && <span>{tip.text}</span>}
        </div>
      )}
      <div className="zoom">
        <button title="Zoom in" onClick={() => zoomStep(size.w / 2, size.h / 2, 1.6)}>
          +
        </button>
        <button title="Zoom out" onClick={() => zoomStep(size.w / 2, size.h / 2, 1 / 1.6)}>
          −
        </button>
        <button
          title="Whole map"
          onClick={() => {
            stop();
            if (fit.current) go(fit.current);
          }}
        >
          ⤢
        </button>
      </div>
    </div>
  );
}
