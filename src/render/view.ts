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
