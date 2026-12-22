import { useCallback, useEffect, useRef, useState } from 'react';
import type { SettlementState, WorldApi } from '../gen/api';
import { drawAtlasBase } from '../render/atlas';
import { drawAtlasYear, washForPolitical, type AtlasDrawn, type MapHit, type MapShow } from '../render/atlasYear';
import { drawDebug, type DebugLayer } from '../render/debug';
import { drawSettlements } from '../render/flatMap';
import { fitView, toScreen, toWorld, type View } from '../render/view';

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
  onPick: (kind: PickKind, id: number | null) => void;
  onHover: (cell: number | null, settlement: SettlementState | null, region: number | null) => void;
}

interface Base {
  api: WorldApi;
  style: MapStyle;
  layer: DebugLayer;
  w: number;
  h: number;
  view: View;
  canvas: HTMLCanvasElement;
}

const MAX_ZOOM = 14;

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
 * The map. Everything that doesn't change with the year is drawn once per
 * view into a cached bitmap; while panning or zooming that bitmap is moved
 * and scaled, and redrawn sharp once the gesture rests.
 */
export function MapView(props: Props) {
  const { api, year, style, debugLayer, selected, selectedRegion, selectedRealm, focusCell, show, onPick, onHover } = props;
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const base = useRef<Base | null>(null);
  const view = useRef<View | null>(null);
  const fit = useRef<View | null>(null);
  const drawn = useRef<AtlasDrawn>({ towns: [], hits: [] });
  const settle = useRef<number | undefined>(undefined);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [tick, setTick] = useState(0);
  const [hoverRegion, setHoverRegion] = useState<number | null>(null);
  /** Where the pointer rests, so its label can follow the year and the view. */
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number; title: string; text: string } | null>(null);

  useEffect(() => {
    const ro = new ResizeObserver(([entry]) => {
      const r = entry!.contentRect;
      setSize({ w: Math.floor(r.width), h: Math.floor(r.height) });
    });
    ro.observe(wrap.current!);
    return () => ro.disconnect();
  }, []);

  // A new world or window size: fit the whole map.
  useEffect(() => {
    if (size.w === 0 || size.h === 0) return;
    fit.current = fitView(api, size.w, size.h, 14);
    view.current = fit.current;
    setTick((t) => t + 1);
  }, [api, size]);

  const buildBase = useCallback(
    (v: View): Base => {
      const dpr = window.devicePixelRatio || 1;
      const off = document.createElement('canvas');
      off.width = size.w * dpr;
      off.height = size.h * dpr;
      const ctx = off.getContext('2d')!;
      const t0 = performance.now();
      if (style === 'debug') {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawDebug(ctx, api, v, debugLayer);
      } else {
        drawAtlasBase(ctx, api, v, size.w, size.h, dpr);
        if (style === 'political') washForPolitical(ctx, api, v, dpr);
      }
      if (import.meta.env.DEV) console.debug(`map base ${style}: ${(performance.now() - t0).toFixed(0)} ms`);
      return { api, style, layer: debugLayer, w: size.w, h: size.h, view: { ...v }, canvas: off };
    },
    [api, style, debugLayer, size],
  );

  // Paint: the cached base (moved if the view changed since), then the year's layer.
  useEffect(() => {
    const c = canvas.current;
    const v = view.current;
    if (!c || !v || size.w === 0 || size.h === 0) return;
    const dpr = window.devicePixelRatio || 1;
    let b = base.current;
    const stale = !b || b.api !== api || b.style !== style || b.layer !== debugLayer || b.w !== size.w || b.h !== size.h;
    if (stale) b = base.current = buildBase(v);
    const moved = b!.view.scale !== v.scale || b!.view.offsetX !== v.offsetX || b!.view.offsetY !== v.offsetY;

    if (c.width !== size.w * dpr || c.height !== size.h * dpr) {
      c.width = size.w * dpr;
      c.height = size.h * dpr;
      c.style.width = `${size.w}px`;
      c.style.height = `${size.h}px`;
    }
    const ctx = c.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#e8dcbf';
    ctx.fillRect(0, 0, c.width, c.height);
    const ratio = v.scale / b!.view.scale;
    ctx.setTransform(ratio, 0, 0, ratio, dpr * (v.offsetX - b!.view.offsetX * ratio), dpr * (v.offsetY - b!.view.offsetY * ratio));
    ctx.drawImage(b!.canvas, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (style === 'debug') {
      drawn.current = { towns: drawSettlements(ctx, api, v, { year, hoverCell: null, selected, focusCell }), hits: [] };
    } else {
      const zoom = v.scale / (fit.current?.scale ?? v.scale);
      const political = style === 'political';
      drawn.current = drawAtlasYear(ctx, api, v, { year, selected, focusCell, hoverRegion: political ? null : hoverRegion, selectedRegion, selectedRealm, zoom, political, show }, size.w, size.h, dpr);
    }

    // What lies under a resting pointer changes with the year and the view.
    if (pointer.current) showTip(pointer.current.x, pointer.current.y);

    if (moved) {
      // Redraw sharp once the gesture rests.
      window.clearTimeout(settle.current);
      settle.current = window.setTimeout(() => {
        base.current = buildBase(view.current!);
        setTick((t) => t + 1);
      }, 160);
    }
  }, [api, size, year, style, debugLayer, selected, selectedRegion, selectedRealm, show, focusCell, hoverRegion, tick, buildBase]);

  /** Keep the map on screen and the zoom within bounds. */
  const clampView = (v: View): View => {
    const f = fit.current!;
    const scale = Math.max(f.scale, Math.min(f.scale * MAX_ZOOM, v.scale));
    const w = api.size.widthKm * scale;
    const h = api.size.heightKm * scale;
    const clampAxis = (off: number, span: number, screen: number) =>
      span <= screen ? (screen - span) / 2 : Math.min(40, Math.max(screen - span - 40, off));
    return { scale, offsetX: clampAxis(v.offsetX, w, size.w), offsetY: clampAxis(v.offsetY, h, size.h) };
  };

  const zoomAt = (px: number, py: number, factor: number) => {
    const v = view.current;
    if (!v) return;
    const [wx, wy] = toWorld(v, px, py);
    const f = fit.current!;
    // Clamp first, so the point under the pointer stays put at the zoom limits.
    const scale = Math.max(f.scale, Math.min(f.scale * MAX_ZOOM, v.scale * factor));
    view.current = clampView({ scale, offsetX: px - wx * scale, offsetY: py - wy * scale });
    setTick((t) => t + 1);
  };

  // Wheel zoom needs a non-passive listener to stop the page scrolling.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = c.getBoundingClientRect();
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * 0.0015));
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

  const under = (px: number, py: number) => {
    const v = view.current!;
    const [x, y] = toWorld(v, px, py);
    const inside = x >= 0 && y >= 0 && x <= api.size.widthKm && y <= api.size.heightKm;
    const cell = inside ? api.cellAt(x, y) : null;
    // A realm's big name wins over the dots it covers; then a symbol right under
    // the pointer, then other names and marks, then a symbol close by.
    let hit: MapHit | null = null;
    for (const h of drawn.current.hits) if (px >= h.x0 && px <= h.x1 && py >= h.y0 && py <= h.y1) hit = h;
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
    if (!s && !hit) s = pick(px, py, style === 'political' ? 6 : 9);
    const region = cell !== null && !s && !hit ? api.layers().regionOf[cell]! : null;
    return { cell, s, hit, region };
  };

  const showTip = (x: number, y: number, u = under(x, y)) => {
    const about = describe(api, year, u);
    const next = about && { x, y, title: about[0], text: about[1] };
    setTip((t) => (t && next && t.x === x && t.y === y && t.title === next.title && t.text === next.text ? t : next));
  };

  return (
    <div ref={wrap} className="canvas-wrap">
      <canvas
        ref={canvas}
        onPointerDown={(e) => {
          const [x, y] = local(e);
          drag.current = { x, y, moved: false };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const v = view.current;
          if (!v) return;
          const [px, py] = local(e);
          const d = drag.current;
          if (d) {
            if (!d.moved && Math.hypot(px - d.x, py - d.y) > 3) d.moved = true;
            if (d.moved) {
              view.current = clampView({ ...v, offsetX: v.offsetX + px - d.x, offsetY: v.offsetY + py - d.y });
              d.x = px;
              d.y = py;
              e.currentTarget.style.cursor = 'grabbing';
              setTick((t) => t + 1);
              pointer.current = null;
              setTip(null);
              return;
            }
          }
          const u = under(px, py);
          const { cell, s, hit, region } = u;
          e.currentTarget.style.cursor = s || hit || region !== null ? 'pointer' : 'grab';
          pointer.current = { x: px, y: py };
          showTip(px, py, u);
          if (style === 'atlas' && region !== hoverRegion) setHoverRegion(region);
          onHover(cell, s, region);
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (!d || d.moved) return;
          const [px, py] = local(e);
          const { cell, s, hit, region } = under(px, py);
          const owner = cell === null ? -1 : api.territoryAt(year)[cell]!;
          if (s) onPick('town', s.id);
          else if (hit) onPick(hit.kind, hit.id);
          // On the political map the land stands for its realm.
          else if (style === 'political' && owner >= 0) onPick('realm', owner);
          else onPick('region', region);
        }}
        onPointerLeave={() => {
          setHoverRegion(null);
          pointer.current = null;
          setTip(null);
          onHover(null, null, null);
        }}
        onDoubleClick={(e) => {
          const [px, py] = local(e);
          zoomAt(px, py, e.shiftKey ? 0.5 : 2);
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
        <button title="Zoom in" onClick={() => zoomAt(size.w / 2, size.h / 2, 1.6)}>
          +
        </button>
        <button title="Zoom out" onClick={() => zoomAt(size.w / 2, size.h / 2, 1 / 1.6)}>
          −
        </button>
        <button
          title="Whole map"
          onClick={() => {
            view.current = fit.current;
            setTick((t) => t + 1);
          }}
        >
          ⤢
        </button>
      </div>
    </div>
  );
}
