import type { WorldApi } from '../gen/api';

/** How world km map onto canvas CSS pixels. */
export interface View {
  scale: number;
  offsetX: number;
  offsetY: number;
}

export function fitView(api: WorldApi, cssWidth: number, cssHeight: number, pad = 8): View {
  const { widthKm, heightKm } = api.size;
  const scale = Math.min((cssWidth - 2 * pad) / widthKm, (cssHeight - 2 * pad) / heightKm);
  return {
    scale,
    offsetX: (cssWidth - widthKm * scale) / 2,
    offsetY: (cssHeight - heightKm * scale) / 2,
  };
}

export const toScreen = (v: View, x: number, y: number): [number, number] => [v.offsetX + x * v.scale, v.offsetY + y * v.scale];
export const toWorld = (v: View, px: number, py: number): [number, number] => [(px - v.offsetX) / v.scale, (py - v.offsetY) / v.scale];

/**
 * Sheet the details are sized for: at this many CSS pixels across the whole
 * map, everything a full view shows has room. A phone starts below it.
 */
const FULL_SHEET = 1100;
/** How much detail a view has room for: 1 is a whole map on a computer screen. */
export const detail = (api: WorldApi, fit: View, v: View) => v.scale / Math.max(fit.scale, FULL_SHEET / api.size.widthKm);

/** As close as the map goes: the same on any screen, and always well past the whole map. */
export const maxScale = (api: WorldApi, fit: View) => 14 * Math.max(fit.scale, FULL_SHEET / api.size.widthKm);

/** Keeps the map on screen and the zoom within bounds. */
export function clampView(api: WorldApi, fit: View, v: View, cssW: number, cssH: number): View {
  const scale = Math.max(fit.scale, Math.min(maxScale(api, fit), v.scale));
  const axis = (off: number, span: number, screen: number) => (span <= screen ? (screen - span) / 2 : Math.min(40, Math.max(screen - span - 40, off)));
  return { scale, offsetX: axis(v.offsetX, api.size.widthKm * scale, cssW), offsetY: axis(v.offsetY, api.size.heightKm * scale, cssH) };
}

/** Shifts a view, then scales it around a point on the screen, which stays put. */
export function moveView(api: WorldApi, fit: View, v: View, m: { dx: number; dy: number; factor: number; x: number; y: number }, cssW: number, cssH: number): View {
  // Clamp first, so the point stays put at the zoom limits too.
  const scale = Math.max(fit.scale, Math.min(maxScale(api, fit), v.scale * m.factor));
  const k = scale / v.scale;
  return clampView(api, fit, { scale, offsetX: m.x - (m.x - v.offsetX - m.dx) * k, offsetY: m.y - (m.y - v.offsetY - m.dy) * k }, cssW, cssH);
}

/** The same middle and the same closeness on a screen of another size, so turning a phone keeps your place. */
export function resizeView(api: WorldApi, from: { fit: View; view: View; w: number; h: number }, fit: View, w: number, h: number): View {
  if (from.view.scale <= from.fit.scale * 1.001) return fit;
  const [x, y] = toWorld(from.view, from.w / 2, from.h / 2);
  const scale = from.view.scale;
  return clampView(api, fit, { scale, offsetX: w / 2 - x * scale, offsetY: h / 2 - y * scale }, w, h);
}
