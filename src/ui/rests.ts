/** Where the reading panel rests on a small screen: a strip at the edge, beside the map, or nearly all of it. */
export type Rest = 'peek' | 'half' | 'full';

export interface Stops {
  peek: number;
  half: number;
  full: number;
}

/** The sizes for each rest, in px. Upright the panel comes from below; on its side it comes from the right. */
export function stopsFor(w: number, h: number, sideways: boolean): Stops {
  if (sideways) {
    const open = Math.round(Math.min(340, w * 0.46));
    return { peek: 26, half: open, full: open };
  }
  return { peek: 84, half: Math.round(h * 0.52), full: Math.round(h * 0.94) };
}

/** How fast a flick has to be to count, in px per ms. */
const FLICK = 0.35;

/** Where a panel let go at a size settles: the nearest rest, or the next one in the direction of a flick. */
export function settle(stops: Stops, size: number, speed: number): Rest {
  const order: Rest[] = ['peek', 'half', 'full'];
  if (speed > FLICK) return order.find((r) => stops[r] > size) ?? 'full';
  if (speed < -FLICK) return order.reverse().find((r) => stops[r] < size) ?? 'peek';
  return order.reduce((a, b) => (Math.abs(stops[b] - size) < Math.abs(stops[a] - size) ? b : a));
}
