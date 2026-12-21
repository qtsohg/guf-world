import { useCallback, useEffect, useRef, useState } from 'react';
import type { SettlementState, WorldApi } from '../gen/api';
import { drawAtlasBase } from '../render/atlas';
import { drawAtlasYear } from '../render/atlasYear';
import { drawDebug, type DebugLayer } from '../render/debug';
import { drawRealms, drawSettlements, drawTerrain } from '../render/flatMap';
import { fitView, toScreen, toWorld, type View } from '../render/view';

export type MapStyle = 'atlas' | 'political' | 'debug';

interface Props {
  api: WorldApi;
  year: number;
  style: MapStyle;
  debugLayer: DebugLayer;
  selected: number | null;
  selectedRegion: number | null;
  focusCell: number | null;
  onSelect: (settlement: number | null) => void;
  onSelectRegion: (region: number | null) => void;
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

/**
 * The map. Everything that doesn't change with the year is drawn once per
 * view into a cached bitmap; while panning or zooming that bitmap is moved
 * and scaled, and redrawn sharp once the gesture rests.
 */
export function MapView(props: Props) {
  const { api, year, style, debugLayer, selected, selectedRegion, focusCell, onSelect, onSelectRegion, onHover } = props;
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const base = useRef<Base | null>(null);
  const view = useRef<View | null>(null);
  const fit = useRef<View | null>(null);
  const drawn = useRef<SettlementState[]>([]);
  const settle = useRef<number | undefined>(undefined);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [tick, setTick] = useState(0);
  const [hoverRegion, setHoverRegion] = useState<number | null>(null);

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
      if (style === 'atlas') drawAtlasBase(ctx, api, v, size.w, size.h, dpr);
      else {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (style === 'political') drawTerrain(ctx, api, v);
        else drawDebug(ctx, api, v, debugLayer);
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

    if (style === 'atlas') {
      drawn.current = drawAtlasYear(ctx, api, v, { year, selected, focusCell, hoverRegion, selectedRegion, zoom: v.scale / (fit.current?.scale ?? v.scale) }, size.w, size.h, dpr);
    } else if (style === 'political') {
      drawRealms(ctx, api, v, year);
      drawn.current = drawSettlements(ctx, api, v, { year, hoverCell: null, selected, focusCell });
    } else {
      drawn.current = drawSettlements(ctx, api, v, { year, hoverCell: null, selected, focusCell });
    }

    if (moved) {
      // Redraw sharp once the gesture rests.
      window.clearTimeout(settle.current);
      settle.current = window.setTimeout(() => {
        base.current = buildBase(view.current!);
        setTick((t) => t + 1);
      }, 160);
    }
  }, [api, size, year, style, debugLayer, selected, selectedRegion, focusCell, hoverRegion, tick, buildBase]);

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

  /** The settlement under the pointer, if any (within a few pixels). */
  const pick = (px: number, py: number): SettlementState | null => {
    const v = view.current;
    if (!v) return null;
    let best: SettlementState | null = null;
    let bestD = 9 * 9;
    for (const s of drawn.current) {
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
    const s = pick(px, py);
    const region = cell !== null && !s ? api.layers().regionOf[cell]! : null;
    return { cell, s, region };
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
              return;
            }
          }
          const { cell, s, region } = under(px, py);
          e.currentTarget.style.cursor = s || region !== null ? 'pointer' : 'grab';
          if (style === 'atlas' && region !== hoverRegion) setHoverRegion(region);
          onHover(cell, s, region);
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (!d || d.moved) return;
          const [px, py] = local(e);
          const { s, region } = under(px, py);
          if (s) onSelect(s.id);
          else onSelectRegion(region);
        }}
        onPointerLeave={() => {
          setHoverRegion(null);
          onHover(null, null, null);
        }}
        onDoubleClick={(e) => {
          const [px, py] = local(e);
          zoomAt(px, py, e.shiftKey ? 0.5 : 2);
        }}
      />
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
