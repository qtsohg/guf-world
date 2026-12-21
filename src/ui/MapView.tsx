import { useEffect, useRef, useState } from 'react';
import type { SettlementState, WorldApi } from '../gen/api';
import { drawRealms, drawSettlements, drawTerrain } from '../render/flatMap';
import { fitView, toScreen, toWorld, type View } from '../render/view';

interface Props {
  api: WorldApi;
  year: number;
  selected: number | null;
  focusCell: number | null;
  onSelect: (settlement: number | null) => void;
  onHover: (cell: number | null, settlement: SettlementState | null) => void;
}

/** The map: a cached terrain canvas, with realms and towns drawn over it for the current year. */
export function MapView({ api, year, selected, focusCell, onSelect, onHover }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const terrain = useRef<{ api: WorldApi; w: number; h: number; canvas: HTMLCanvasElement } | null>(null);
  const view = useRef<View | null>(null);
  const drawn = useRef<SettlementState[]>([]);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const ro = new ResizeObserver(([entry]) => {
      const r = entry!.contentRect;
      setSize({ w: Math.floor(r.width), h: Math.floor(r.height) });
    });
    ro.observe(wrap.current!);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = canvas.current;
    if (!c || size.w === 0 || size.h === 0) return;
    const dpr = window.devicePixelRatio || 1;
    const v = fitView(api, size.w, size.h);
    view.current = v;

    // Terrain only changes with the world or the window size.
    const t = terrain.current;
    if (!t || t.api !== api || t.w !== size.w || t.h !== size.h) {
      const off = document.createElement('canvas');
      off.width = size.w * dpr;
      off.height = size.h * dpr;
      const octx = off.getContext('2d')!;
      octx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawTerrain(octx, api, v);
      terrain.current = { api, w: size.w, h: size.h, canvas: off };
    }

    c.width = size.w * dpr;
    c.height = size.h * dpr;
    c.style.width = `${size.w}px`;
    c.style.height = `${size.h}px`;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(terrain.current!.canvas, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawRealms(ctx, api, v, year);
    drawn.current = drawSettlements(ctx, api, v, { year, hoverCell: null, selected, focusCell });
  }, [api, size, year, selected, focusCell]);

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

  const local = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top] as const;
  };

  return (
    <div ref={wrap} className="canvas-wrap">
      <canvas
        ref={canvas}
        onMouseMove={(e) => {
          const v = view.current;
          if (!v) return;
          const [px, py] = local(e);
          const [x, y] = toWorld(v, px, py);
          const inside = x >= 0 && y >= 0 && x <= api.size.widthKm && y <= api.size.heightKm;
          const s = pick(px, py);
          e.currentTarget.style.cursor = s ? 'pointer' : 'crosshair';
          onHover(inside ? api.cellAt(x, y) : null, s);
        }}
        onMouseLeave={() => onHover(null, null)}
        onClick={(e) => {
          const [px, py] = local(e);
          const s = pick(px, py);
          if (s) onSelect(s.id);
        }}
      />
    </div>
  );
}
