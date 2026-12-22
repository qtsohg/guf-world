import { BIOME_INFO, Biome } from '../biomes/biomes';
import { habitat } from '../peoples/peoples';
import { RACES, type RaceId, type SiteFactor } from '../peoples/races';
import type { World } from '../world';

type GeoWorld = Pick<World, 'mesh' | 'elevation' | 'climate' | 'rivers' | 'biome' | 'resources'>;

/** Per-cell site qualities, each 0..1, computed once per world. */
export interface SiteMap {
  factors: Record<SiteFactor, Float32Array>;
  /** Food the land around a cell can grow, for capacity. */
  food: Float32Array;
  /** The metal or stone that makes the ore factor, per cell (a Deposit id), so facts can name it. */
  ore: Uint8Array;
}

export const SITE_FACTORS: SiteFactor[] = ['water', 'ford', 'harbour', 'farmland', 'timber', 'ore', 'defensible', 'homeland'];

export function buildSiteMap(world: GeoWorld): SiteMap {
  const { mesh, elevation, rivers, biome } = world;
  const n = mesh.count;
  const f = Object.fromEntries(SITE_FACTORS.map((k) => [k, new Float32Array(n)])) as Record<SiteFactor, Float32Array>;
  const food = new Float32Array(n);
  const ore = new Uint8Array(n);
  const deposit = world.resources.deposit;

  // River flows on a log scale, for "big river" vs "stream".
  let maxFlow = 0;
  for (let c = 0; c < n; c++) maxFlow = Math.max(maxFlow, rivers.flow[c]!);
  const logMax = Math.log1p(maxFlow);

  for (let c = 0; c < n; c++) {
    if (elevation.water[c]) continue;
    let coast = 0;
    let lake = 0;
    let sumE = 0;
    let deg = 0;
    let foodSum = BIOME_INFO[biome[c] as Biome].food;
    let timber = BIOME_INFO[biome[c] as Biome].timber;
    for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) {
      const nb = mesh.nbrIndex[k]!;
      deg++;
      sumE += Math.max(0, elevation.elevation[nb]!);
      if (elevation.water[nb]) {
        if (biome[nb] === Biome.Lake) lake = 1;
        else coast++;
      } else {
        foodSum += BIOME_INFO[biome[nb] as Biome].food;
        timber = Math.max(timber, 0.7 * BIOME_INFO[biome[nb] as Biome].timber);
      }
    }
    const e = elevation.elevation[c]!;
    const flowT = rivers.flow[c]! > 0 ? Math.log1p(rivers.flow[c]!) / logMax : 0;
    const isRiver = rivers.river[c] === 1;

    f.water[c] = Math.max(isRiver ? 0.6 + 0.4 * flowT : 0.25 * flowT, lake ? 0.8 : 0, coast ? 0.4 : 0);
    // A ford: a real river, but not yet a huge one, on flat ground.
    f.ford[c] = isRiver && flowT < 0.75 && e < 0.4 ? 1 - Math.abs(flowT - 0.55) : 0;
    // A harbour: coast in a bay (few sea neighbours, so sheltered).
    f.harbour[c] = coast > 0 ? (coast <= 2 ? 1 : coast <= 3 ? 0.6 : 0.3) : 0;
    // Floodplains are the best farmland.
    f.farmland[c] = Math.min(1, (foodSum / (deg + 1)) * (isRiver && e < 0.3 ? 1.35 : 1));
    f.timber[c] = timber;
    // Ore from the deposits on or next to the cell (salt counts: it was worth its weight in silver).
    let best = deposit[c]!;
    if (!best) for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) best ||= deposit[mesh.nbrIndex[k]!]!;
    ore[c] = best;
    f.ore[c] = best ? (deposit[c] ? 1 : 0.75) : e > 0.3 ? Math.min(0.3, (e - 0.3) * 0.6) : 0;
    // Higher than the neighbours: a natural strongpoint.
    const rise = e - sumE / Math.max(1, deg);
    f.defensible[c] = Math.max(0, Math.min(1, rise * 12 + (coast >= 3 ? 0.3 : 0)));
    food[c] = foodSum / (deg + 1);
  }
  return { factors: f, food, ore };
}

export interface SiteScore {
  score: number;
  /** Factors that contributed most, best first. */
  reasons: SiteFactor[];
}

/** Score a cell for a race, with the named factors behind the score (DESIGN.md "Why a town is where it is"). */
export function scoreSite(world: GeoWorld, sites: SiteMap, race: RaceId, cell: number): SiteScore {
  const wants = RACES[race].wants;
  const parts: [SiteFactor, number][] = [];
  let score = 0;
  for (const k of SITE_FACTORS) {
    const v = k === 'homeland' ? habitat(world, race, cell) : sites.factors[k][cell]!;
    const w = wants[k] * v;
    score += w;
    parts.push([k, w]);
  }
  parts.sort((a, b) => b[1] - a[1] || SITE_FACTORS.indexOf(a[0]) - SITE_FACTORS.indexOf(b[0]));
  const reasons = parts.filter(([, w]) => w > 0.15).slice(0, 3).map(([k]) => k);
  // Nobody settles somewhere they hate living.
  const h = habitat(world, race, cell);
  return { score: h < 0.1 ? 0 : score, reasons: reasons.length ? reasons : [parts[0]![0]] };
}

/** How many people the land around a settlement can feed. */
export function baseCapacity(world: GeoWorld, sites: SiteMap, race: RaceId, cell: number): number {
  const h = habitat(world, race, cell);
  const f = sites.factors;
  // Dwarves live off ore and trade more than fields.
  const land = RACES[race].delver ? 0.5 * sites.food[cell]! + 0.6 * f.ore[cell]! : sites.food[cell]!;
  const water = Math.max(f.water[cell]!, f.harbour[cell]! * 0.8);
  return 300 + 5000 * (0.45 * land + 0.25 * h + 0.3 * water);
}
