import type { SettlementState, WorldApi } from '../gen/api';
import { isCity, isSmall } from './tiers';
import { realmColour } from './palette';
import { toScreen, type View } from './view';

/** Plain settlement dots and names, for the debug layers. */
export interface MapOverlay {
  year: number;
  hoverCell: number | null;
  selected: number | null;
  /** Cell to ring, e.g. the place of a highlighted event. */
  focusCell: number | null;
}

const RADIUS = { hamlet: 1.6, village: 2.2, town: 3.6, city: 5.2, metropolis: 6.6, ruin: 3 } as const;

/** Settlement symbols and labels; returns what was drawn so the UI can hit-test it. */
export function drawSettlements(
  ctx: CanvasRenderingContext2D,
  api: WorldApi,
  view: View,
  overlay: MapOverlay,
): SettlementState[] {
  const list = api.settlementsAt(overlay.year);
  const capitals = new Set(api.realms().map((r) => r.capital));
  const order = [...list].sort((a, b) => a.population - b.population);
  for (const s of order) {
    const [x, y] = toScreen(view, ...api.cellCenter(s.cell));
    const r = RADIUS[s.tier];
    if (s.tier === 'ruin') {
      ctx.strokeStyle = 'rgba(70, 60, 50, 0.8)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(x - r, y - r);
      ctx.lineTo(x + r, y + r);
      ctx.moveTo(x + r, y - r);
      ctx.lineTo(x - r, y + r);
      ctx.stroke();
      continue;
    }
    const small = isSmall(s);
    ctx.fillStyle = small ? realmColour(api, s.realm) : '#f6efdc';
    ctx.strokeStyle = small ? 'rgba(30,20,10,0.6)' : realmColour(api, s.realm);
    ctx.lineWidth = small ? 0.6 : 2;
    ctx.beginPath();
    if (capitals.has(s.id) && !small) {
      // Capitals: a square, like an atlas.
      ctx.rect(x - r, y - r, 2 * r, 2 * r);
    } else {
      ctx.arc(x, y, r, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.stroke();
  }

  // Labels for towns, cities and ruins, biggest first so they win the space.
  ctx.textBaseline = 'middle';
  const taken: [number, number, number, number][] = [];
  for (const s of [...order].reverse()) {
    if (isSmall(s)) continue;
    const [x, y] = toScreen(view, ...api.cellCenter(s.cell));
    ctx.font = isCity(s) ? 'bold 12px Georgia, serif' : s.tier === 'ruin' ? 'italic 10px Georgia, serif' : '11px Georgia, serif';
    const w = ctx.measureText(s.name).width;
    const box: [number, number, number, number] = [x + 7, y - 7, x + 7 + w, y + 7];
    if (taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue;
    taken.push(box);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(246, 239, 220, 0.85)';
    ctx.strokeText(s.name, x + 7, y);
    ctx.fillStyle = s.tier === 'ruin' ? '#5b5248' : '#2c2216';
    ctx.fillText(s.name, x + 7, y);
  }

  // Selection and focus rings.
  const ring = (cell: number, colour: string) => {
    const [x, y] = toScreen(view, ...api.cellCenter(cell));
    ctx.strokeStyle = colour;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(x, y, 10, 0, Math.PI * 2);
    ctx.stroke();
  };
  if (overlay.focusCell !== null) ring(overlay.focusCell, '#c9302c');
  if (overlay.selected !== null) {
    const s = list.find((t) => t.id === overlay.selected);
    if (s) ring(s.cell, '#d8a21b');
  }
  return list;
}
