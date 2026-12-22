import { Biome, type WorldApi } from '../gen/api';

/** Flat M1 colours: muted, natural, after the Faerûn map (the Atlas style replaces these in M2). */
export const BIOME_COLOUR: Record<number, [number, number, number]> = {
  [Biome.Ocean]: [120, 160, 190],
  [Biome.Lake]: [130, 172, 200],
  [Biome.Ice]: [236, 240, 242],
  [Biome.Alpine]: [176, 160, 140],
  [Biome.Glacier]: [250, 252, 255],
  [Biome.Marsh]: [110, 150, 130],
  [Biome.SaltFlat]: [245, 240, 225],
  [Biome.Tundra]: [198, 200, 180],
  [Biome.Taiga]: [120, 148, 112],
  [Biome.Steppe]: [214, 204, 156],
  [Biome.Grassland]: [196, 206, 146],
  [Biome.MixedForest]: [132, 162, 110],
  [Biome.Shrubland]: [206, 196, 146],
  [Biome.TemperateForest]: [118, 158, 98],
  [Biome.TemperateRainforest]: [92, 140, 96],
  [Biome.HotDesert]: [232, 214, 168],
  [Biome.Savanna]: [212, 200, 128],
  [Biome.TropicalSeasonalForest]: [128, 160, 90],
  [Biome.TropicalRainforest]: [86, 132, 80],
};

/** Realm colours: hues well apart, so neighbours read as different at a glance. */
const REALM_COLOURS = [
  '#b5452c', '#2f6fa8', '#c79a1e', '#7a4a9a', '#2e8a62', '#c2527f', '#6f8f22',
  '#d07a2a', '#2b9aa3', '#8a5a3a', '#4f52a8', '#a83a5a', '#5f7a86', '#9a8a4a',
];

const colourCache = new WeakMap<WorldApi, string[]>();

/**
 * One colour per realm, fixed for the whole history. Realms that lived at the
 * same time avoid each other's colour, and near ones most of all.
 */
function assignColours(api: WorldApi): string[] {
  const realms = api.realms();
  const seats = api.settlementsAt(api.years - 1);
  const cellOf = new Map(seats.map((s) => [s.id, s.cell]));
  const at = realms.map((r) => api.cellCenter(cellOf.get(r.capital) ?? 0));
  const chosen: number[] = [];
  realms.forEach((r, i) => {
    const cost = REALM_COLOURS.map(() => 0);
    for (let j = 0; j < i; j++) {
      const q = realms[j]!;
      if ((q.fell ?? Infinity) <= r.founded || (r.fell ?? Infinity) <= q.founded) continue;
      const d = Math.hypot(at[i]![0] - at[j]![0], at[i]![1] - at[j]![1]);
      cost[chosen[j]!]! += 1 + 4 * Math.exp(-d / 700);
    }
    let best = 0;
    cost.forEach((c, k) => {
      if (c < cost[best]! - 1e-9) best = k;
    });
    chosen.push(best);
  });
  return chosen.map((k) => REALM_COLOURS[k]!);
}

export function realmColour(api: WorldApi, id: number): string {
  let list = colourCache.get(api);
  if (!list) colourCache.set(api, (list = assignColours(api)));
  return list[id] ?? '#777777';
}
