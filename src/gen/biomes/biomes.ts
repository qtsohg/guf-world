import type { Climate } from '../climate/climate';
import type { Elevation } from '../elevation/elevation';
import type { Mesh } from '../mesh/mesh';

/** Stage 6: a Whittaker lookup, then overrides for height, ice, wet ground and salt (DESIGN.md §4.6). */
export const Biome = {
  Ocean: 0,
  Ice: 1,
  Tundra: 2,
  Taiga: 3,
  Steppe: 4,
  Grassland: 5,
  MixedForest: 6,
  Shrubland: 7,
  TemperateForest: 8,
  TemperateRainforest: 9,
  HotDesert: 10,
  Savanna: 11,
  TropicalSeasonalForest: 12,
  TropicalRainforest: 13,
  Lake: 14,
  /** Above the tree line: bare rock, scree and meadow. */
  Alpine: 15,
  /** Permanent ice on high, cold peaks. */
  Glacier: 16,
  /** Flat, wet, low ground along big rivers and lake shores. */
  Marsh: 17,
  /** A dry lake bed. */
  SaltFlat: 18,
} as const;
export type Biome = (typeof Biome)[keyof typeof Biome];

export interface BiomeInfo {
  name: string;
  /** Yields 0..1 used by the history sim. */
  food: number;
  timber: number;
  game: number;
  /** Movement cost multiplier for territory and travel. */
  travel: number;
  forest: boolean;
}

export const BIOME_INFO: Record<Biome, BiomeInfo> = {
  [Biome.Ocean]: { name: 'sea', food: 0, timber: 0, game: 0, travel: 9, forest: false },
  [Biome.Ice]: { name: 'ice', food: 0, timber: 0, game: 0.05, travel: 4, forest: false },
  [Biome.Tundra]: { name: 'tundra', food: 0.1, timber: 0, game: 0.3, travel: 1.5, forest: false },
  [Biome.Taiga]: { name: 'taiga', food: 0.2, timber: 0.8, game: 0.6, travel: 1.8, forest: true },
  [Biome.Steppe]: { name: 'steppe', food: 0.3, timber: 0.05, game: 0.4, travel: 1, forest: false },
  [Biome.Grassland]: { name: 'grassland', food: 0.8, timber: 0.1, game: 0.5, travel: 1, forest: false },
  [Biome.MixedForest]: { name: 'mixed forest', food: 0.5, timber: 0.9, game: 0.7, travel: 1.6, forest: true },
  [Biome.Shrubland]: { name: 'shrubland', food: 0.35, timber: 0.2, game: 0.4, travel: 1.2, forest: false },
  [Biome.TemperateForest]: { name: 'temperate forest', food: 0.6, timber: 1, game: 0.8, travel: 1.6, forest: true },
  [Biome.TemperateRainforest]: { name: 'temperate rainforest', food: 0.5, timber: 1, game: 0.7, travel: 2, forest: true },
  [Biome.HotDesert]: { name: 'desert', food: 0.05, timber: 0, game: 0.1, travel: 1.6, forest: false },
  [Biome.Savanna]: { name: 'savanna', food: 0.55, timber: 0.15, game: 0.8, travel: 1, forest: false },
  [Biome.TropicalSeasonalForest]: { name: 'seasonal forest', food: 0.6, timber: 0.9, game: 0.8, travel: 1.8, forest: true },
  [Biome.TropicalRainforest]: { name: 'jungle', food: 0.4, timber: 1, game: 0.7, travel: 2.4, forest: true },
  [Biome.Lake]: { name: 'lake', food: 0, timber: 0, game: 0, travel: 9, forest: false },
  [Biome.Alpine]: { name: 'alpine', food: 0.1, timber: 0.05, game: 0.3, travel: 2.6, forest: false },
  [Biome.Glacier]: { name: 'glacier', food: 0, timber: 0, game: 0.02, travel: 5, forest: false },
  [Biome.Marsh]: { name: 'marsh', food: 0.35, timber: 0.2, game: 0.6, travel: 2.6, forest: false },
  [Biome.SaltFlat]: { name: 'salt flat', food: 0, timber: 0, game: 0.02, travel: 1.3, forest: false },
};

/** Temperature bands (°C) and rain bands (mm) of the Whittaker table. */
function tempBand(t: number): number {
  if (t < -6) return 0; // frozen
  if (t < 2) return 1; // cold
  if (t < 11) return 2; // cool
  if (t < 19) return 3; // warm
  return 4; // hot
}

function rainBand(mm: number): number {
  if (mm < 300) return 0; // dry
  if (mm < 750) return 1; // moderate
  if (mm < 1500) return 2; // wet
  return 3; // very wet
}

const TABLE: Biome[][] = [
  [Biome.Ice, Biome.Ice, Biome.Ice, Biome.Ice],
  [Biome.Tundra, Biome.Tundra, Biome.Taiga, Biome.Taiga],
  [Biome.Steppe, Biome.Grassland, Biome.MixedForest, Biome.MixedForest],
  [Biome.Shrubland, Biome.Grassland, Biome.TemperateForest, Biome.TemperateRainforest],
  [Biome.HotDesert, Biome.Savanna, Biome.TropicalSeasonalForest, Biome.TropicalRainforest],
];

export function whittaker(temperature: number, rainfallMm: number): Biome {
  return TABLE[tempBand(temperature)]![rainBand(rainfallMm)]!;
}

/** Land above this elevation (about 2.6 km) is above the tree line. */
export const TREE_LINE = 0.76;

export function buildBiomes(mesh: Mesh, elev: Elevation, climate: Climate, flow?: Float32Array): Uint8Array {
  const n = mesh.count;
  // Water connected to the map edge is sea; any other water is a lake.
  const sea = new Uint8Array(n);
  const queue: number[] = [];
  for (let i = 0; i < n; i++) {
    if (elev.water[i] && mesh.edge[i]) {
      sea[i] = 1;
      queue.push(i);
    }
  }
  for (let q = 0; q < queue.length; q++) {
    const c = queue[q]!;
    for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) {
      const nb = mesh.nbrIndex[k]!;
      if (elev.water[nb] && !sea[nb]) {
        sea[nb] = 1;
        queue.push(nb);
      }
    }
  }

  const biome = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (elev.water[i]) biome[i] = sea[i] ? Biome.Ocean : Biome.Lake;
    else biome[i] = whittaker(climate.temperature[i]!, climate.rainfall[i]!);
  }

  // Overrides, one pass each.
  let bigFlow = Infinity;
  if (flow) {
    const flows: number[] = [];
    for (let i = 0; i < n; i++) if (!elev.water[i]) flows.push(flow[i]!);
    flows.sort((a, b) => a - b);
    bigFlow = flows[Math.floor(flows.length * 0.97)] ?? Infinity;
  }
  for (let i = 0; i < n; i++) {
    if (elev.water[i]) continue;
    const e = elev.elevation[i]!;
    const t = climate.temperature[i]!;
    if (elev.basin[i] === 2) biome[i] = Biome.SaltFlat;
    else if (e > 0.86 && t < -7) biome[i] = Biome.Glacier;
    else if (e > TREE_LINE && biome[i] !== Biome.Ice) biome[i] = Biome.Alpine;
    else if (e < 0.15 && t > -2 && climate.rainfall[i]! > 500 && isWetLowland(mesh, elev, i, flow, bigFlow)) biome[i] = Biome.Marsh;
  }
  return biome;
}

/** Low ground on a big river or touching a lake, with flat neighbours. */
function isWetLowland(mesh: Mesh, elev: Elevation, c: number, flow: Float32Array | undefined, bigFlow: number): boolean {
  let byLake = false;
  let flat = true;
  for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) {
    const nb = mesh.nbrIndex[k]!;
    if (elev.basin[nb] === 1) byLake = true;
    if (Math.abs(elev.elevation[nb]! - elev.elevation[c]!) > 0.04 && !elev.water[nb]) flat = false;
  }
  return flat && (byLake || (flow !== undefined && flow[c]! >= bigFlow));
}
