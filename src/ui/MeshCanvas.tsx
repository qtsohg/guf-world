import { useEffect, useRef, useState } from 'react';
import type { WorldApi } from '../gen/api';
import { drawDebugMesh, fitView, toWorld, type View } from '../render/debugMesh';

interface Props {
  api: WorldApi;
  hover: number | null;
  onHover: (cell: number | null) => void;
}

export function MeshCanvas({ api, hover, onHover }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const view = useRef<View | null>(null);

  useEffect(() => {
    const el = wrap.current!;
    const ro = new ResizeObserver(([entry]) => {
      const r = entry!.contentRect;
      setSize({ w: Math.floor(r.width), h: Math.floor(r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = canvas.current;
    if (!c || size.w === 0 || size.h === 0) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = size.w * dpr;
    c.height = size.h * dpr;
    c.style.width = `${size.w}px`;
    c.style.height = `${size.h}px`;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    view.current = fitView(api, size.w, size.h);
    drawDebugMesh(ctx, api, view.current, hover);
  }, [api, size, hover]);

  return (
    <div ref={wrap} className="canvas-wrap">
      <canvas
        ref={canvas}
        onMouseMove={(e) => {
          const v = view.current;
          if (!v) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const [x, y] = toWorld(v, e.clientX - rect.left, e.clientY - rect.top);
          const { widthKm, heightKm } = api.size;
          const inside = x >= 0 && y >= 0 && x <= widthKm && y <= heightKm;
          const cell = inside ? api.cellAt(x, y) : null;
          if (cell !== hover) onHover(cell);
        }}
        onMouseLeave={() => onHover(null)}
      />
    </div>
  );
}
