import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { settle, stopsFor, type Rest } from './rests';

/** The same question as the media queries in app.css. */
const SMALL = '(max-width: 52rem), (max-height: 32rem)';
const SIDEWAYS = '(max-height: 32rem) and (orientation: landscape)';

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (f) => {
      const m = matchMedia(query);
      m.addEventListener('change', f);
      return () => m.removeEventListener('change', f);
    },
    () => matchMedia(query).matches,
  );
}

export const useSmall = () => useMedia(SMALL);

interface Props {
  /** The box it lies in, together with the map. */
  body: RefObject<HTMLElement | null>;
  small: boolean;
  rest: Rest;
  onRest: (r: Rest) => void;
  children: ReactNode;
}

/** How far a finger goes before it drags the panel, rather than taps something on it. */
const SLACK = 6;

/**
 * What there is to read. On a large screen it stands beside the map; on a
 * phone it is a sheet that slides over it, by its grip or by a flick.
 */
export function Sheet({ body, small, rest, onRest, children }: Props) {
  const sideways = useMedia(SIDEWAYS);
  const [box, setBox] = useState({ w: 0, h: 0 });
  /** The size under a finger. */
  const [held, setHeld] = useState<number | null>(null);
  const drag = useRef<{ id: number; at: number; size: number; last: number; time: number; speed: number; moved: boolean } | null>(null);
  const dragged = useRef(false);

  useEffect(() => {
    const el = body.current;
    if (!small || !el) return;
    const ro = new ResizeObserver(([e]) => setBox({ w: e!.contentRect.width, h: e!.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [body, small]);

  const stops = stopsFor(box.w, box.h, sideways);
  // The map makes room for a sheet at rest, but it is not drawn anew under a moving finger,
  // and a sheet over nearly all of it hides it rather than squeezing it.
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    if (small && box.h > 0) el.style.setProperty('--room', `${stops[rest === 'full' ? 'half' : rest]}px`);
    else el.style.removeProperty('--room');
  }, [body, small, rest, box.h, stops.peek, stops.half]);

  // A new page starts at its top, and so does one that is put away.
  const inner = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (small && rest === 'peek') inner.current?.scrollTo(0, 0);
  }, [small, rest]);

  if (!small) return <aside className="side">{children}</aside>;

  const along = (e: React.PointerEvent) => (sideways ? e.clientX : e.clientY);
  const size = held ?? stops[rest];
  return (
    <aside
      className={`side sheet ${rest}${held !== null ? ' held' : ''}`}
      style={sideways ? { width: size } : { height: size }}
      onPointerDown={(e) => {
        dragged.current = false;
        // Opened, what is on it scrolls; only the grip moves it.
        if (e.button !== 0 || (drag.current && e.pointerType !== 'mouse') || (rest !== 'peek' && !(e.target as Element).closest('.grip'))) return;
        drag.current = { id: e.pointerId, at: along(e), size: stops[rest], last: along(e), time: e.timeStamp, speed: 0, moved: false };
        // The grip is at the very edge: a quick mouse is off it before it has moved far enough to drag.
        const grip = (e.target as Element).closest('.grip');
        if (grip) grip.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        // A mouse that left before it was caught, and let go elsewhere.
        if (e.buttons === 0) {
          drag.current = null;
          setHeld(null);
          return;
        }
        const at = along(e);
        if (!d.moved && Math.abs(at - d.at) < SLACK) return;
        if (!d.moved) e.currentTarget.setPointerCapture(e.pointerId);
        d.moved = dragged.current = true;
        const dt = Math.max(1, e.timeStamp - d.time);
        d.speed = 0.6 * ((d.last - at) / dt) + 0.4 * d.speed;
        d.last = at;
        d.time = e.timeStamp;
        setHeld(Math.max(stops.peek, Math.min(stops.full, d.size + d.at - at)));
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        drag.current = null;
        if (!d.moved) return;
        // A finger that stopped before it let go did not flick.
        const speed = e.timeStamp - d.time > 80 ? 0 : d.speed;
        onRest(settle(stops, held ?? stops[rest], speed));
        setHeld(null);
      }}
      onPointerCancel={() => {
        drag.current = null;
        setHeld(null);
      }}
      onClickCapture={(e) => {
        // The end of a drag is not a tap on whatever lies under it.
        if (!dragged.current) return;
        dragged.current = false;
        e.stopPropagation();
        e.preventDefault();
      }}
      onClick={(e) => {
        // A strip is small: a tap anywhere on it opens it, unless it was on a link.
        if (rest === 'peek' && !(e.target as Element).closest('button')) onRest('half');
      }}
    >
      <button className="grip" aria-expanded={rest !== 'peek'} aria-label={rest === 'peek' ? 'Open the panel' : 'Put the panel away'} onClick={() => onRest(rest === 'peek' ? 'half' : 'peek')}>
        <span />
      </button>
      <div ref={inner} className="sheet-body">
        {children}
      </div>
    </aside>
  );
}
