import type { MarkKind } from './film';

const COLOUR: Record<MarkKind, string> = { war: '163,44,30', ruin: '58,42,60', rise: '52,110,48', wonder: '176,122,16' };

/** How long a mark stays, in ms. */
export const markMs = (great: boolean) => (great ? 3000 : 900);

/** A ring that spreads from where something happened: once in passing, three times for a great event. */
export function drawMark(ctx: CanvasRenderingContext2D, x: number, y: number, kind: MarkKind, great: boolean, ms: number): void {
  const colour = COLOUR[kind];
  const beat = great ? 1000 : 900;
  const reach = great ? 46 : 17;
  for (let k = 0; k < (great ? 2 : 1); k++) {
    // The second ring of a great event follows half a beat behind the first.
    const at = ms - k * 500;
    if (at < 0) continue;
    const t = (at % beat) / beat;
    const out = 1 - (1 - t) ** 2;
    ctx.beginPath();
    ctx.arc(x, y, 5 + reach * out, 0, Math.PI * 2);
    ctx.lineWidth = great ? 5 - 3 * t : 2.5 - 1.5 * t;
    ctx.strokeStyle = `rgba(${colour},${(great ? 0.9 : 0.75) * (1 - t)})`;
    ctx.stroke();
  }
  if (great) {
    const fade = Math.min(1, ms / 150, (markMs(true) - ms) / 400);
    ctx.beginPath();
    ctx.arc(x, y, 11, 0, Math.PI * 2);
    ctx.lineWidth = 6;
    ctx.strokeStyle = `rgba(250,244,228,${0.85 * fade})`;
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.strokeStyle = `rgba(${colour},${fade})`;
    ctx.stroke();
  }
}
