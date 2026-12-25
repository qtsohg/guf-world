import { useEffect, useRef, useState } from 'react';
import type { WorldApi } from '../gen/api';
import { useSmall } from './Sheet';
import { useFilmState } from './Screening';
import { MOOD_COLOUR, capFirst } from './eras';
import { SPEEDS, type Film } from './film';

interface Props {
  api: WorldApi;
  /** The year on the page. */
  year: number;
  onYear: (year: number) => void;
  film: Film;
  /** Start or stop playing through history. */
  onPlay: () => void;
  /** The age whose page is open. */
  age: number | null;
  onAge: (id: number) => void;
}

/** Event spikes sized by importance, a draggable playhead, and a play button. */
export function Timeline({ api, year: pageYear, onYear, film, onPlay, age, onAge }: Props) {
  const { playing, speed, year: filmYear } = useFilmState(film);
  // The film counts every year, also those the map skips.
  const year = playing ? filmYear : pageYear;
  const canvas = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hoverAge, setHoverAge] = useState<number | null>(null);
  const dragging = useRef(false);
  const last = api.years - 1;

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e!.contentRect.width)));
    ro.observe(wrap.current!);
    return () => ro.disconnect();
  }, []);

  const small = useSmall();
  const H = small ? 64 : 80;
  const BAND = 14;
  const PAD = 12;
  const xOf = (y: number) => PAD + ((width - 2 * PAD) * y) / Math.max(1, last);
  const yearOf = (px: number) => Math.round(Math.max(0, Math.min(last, ((px - PAD) / Math.max(1, width - 2 * PAD)) * last)));

  useEffect(() => {
    const c = canvas.current;
    if (!c || !width) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = width * dpr;
    c.height = H * dpr;
    c.style.width = `${width}px`;
    c.style.height = `${H}px`;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, H);

    // Ages as coloured bands along the top, named where they fit.
    ctx.font = 'italic 10px Georgia, serif';
    ctx.textBaseline = 'middle';
    for (const era of api.eras()) {
      const x0 = xOf(era.from);
      const x1 = era.to >= last ? width - PAD : xOf(era.to + 1);
      ctx.fillStyle = MOOD_COLOUR[era.mood];
      ctx.globalAlpha = era.id === age ? 0.75 : era.id === hoverAge ? 0.5 : 0.28;
      ctx.fillRect(x0, 1, Math.max(1, x1 - x0 - 1), BAND);
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#3b2e1c';
      const label = capFirst(era.name);
      if (ctx.measureText(label).width < x1 - x0 - 8) ctx.fillText(label, x0 + 4, 1 + BAND / 2);
    }
    ctx.textBaseline = 'alphabetic';

    // Wars as bands under the spikes.
    const base = H - 18;
    for (let y = 0; y <= last; y++) {
      const wars = api.warsAt(y).length;
      if (!wars) continue;
      ctx.fillStyle = `rgba(160, 50, 40, ${Math.min(0.45, 0.15 * wars)})`;
      ctx.fillRect(xOf(y) - 1, base - 4, Math.max(2, xOf(1) - xOf(0) + 1), 4);
    }
    const spikes = api.timelineSpikes();
    ctx.strokeStyle = '#4a3a24';
    for (let y = 0; y <= last; y++) {
      const v = spikes[y]!;
      if (v < 0.05) continue;
      ctx.lineWidth = v > 0.6 ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(xOf(y), base);
      ctx.lineTo(xOf(y), base - 4 - (H - 42) * v ** 1.3);
      ctx.stroke();
    }
    ctx.strokeStyle = '#8a7a5a';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD, base);
    ctx.lineTo(width - PAD, base);
    ctx.stroke();
    ctx.fillStyle = '#6a5a40';
    ctx.font = '10px Georgia, serif';
    ctx.textBaseline = 'top';
    // As close together as they can be read.
    const every = [50, 100, 200, 250, 500, 1000].find((n) => xOf(n) - xOf(0) >= 32) ?? 1000;
    for (let y = 0; y <= last; y += every) {
      ctx.fillText(String(y), xOf(y) - 6, base + 4);
    }
  }, [api, width, H, last, age, hoverAge]);

  const fromEvent = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    onYear(yearOf(e.clientX - rect.left));
  };

  /** The age whose band is under the pointer, if it is on the bands at all. */
  const ageAt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (e.clientY - rect.top > BAND + 2) return null;
    const px = e.clientX - rect.left;
    return api.eras().find((x) => px >= xOf(x.from) && (px < xOf(x.to + 1) || x.to >= last)) ?? null;
  };

  return (
    <div className="timeline">
      <button className="play" onClick={onPlay} title={playing ? 'Pause (space)' : 'Play history (space)'} aria-label={playing ? 'Pause' : 'Play history'}>
        {playing ? '❚❚' : '▶'}
      </button>
      <div className="year-readout">
        <span>Year</span>
        <strong>{year}</strong>
      </div>
      <div ref={wrap} className="timeline-canvas">
        <canvas
          ref={canvas}
          title={hoverAge !== null && api.eras()[hoverAge] ? `${capFirst(api.eras()[hoverAge]!.name)}. Click to read about this age` : undefined}
          style={{ cursor: hoverAge !== null ? 'pointer' : 'ew-resize' }}
          onPointerDown={(e) => {
            const era = ageAt(e);
            if (era) {
              onAge(era.id);
              return;
            }
            dragging.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            fromEvent(e);
          }}
          onPointerMove={(e) => {
            if (dragging.current) fromEvent(e);
            else setHoverAge(ageAt(e)?.id ?? null);
          }}
          onPointerLeave={() => setHoverAge(null)}
          onPointerUp={() => (dragging.current = false)}
          onPointerCancel={() => (dragging.current = false)}
        />
        {width > 0 && <div className="playhead" style={{ transform: `translateX(${xOf(year) - 1}px)`, top: BAND + 3, height: H - 18 + 2 - BAND - 3 }} />}
      </div>
      {playing ? (
        <button className="now" onClick={() => film.setSpeed(SPEEDS[(SPEEDS.indexOf(speed as (typeof SPEEDS)[number]) + 1) % SPEEDS.length]!)} title="How fast history goes by">
          {speed === 0.5 ? '½' : speed}×
        </button>
      ) : (
        <button className="now" onClick={() => onYear(last)} title="Jump to the present">
          Now
        </button>
      )}
    </div>
  );
}
