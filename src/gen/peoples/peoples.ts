import type { Biome } from '../biomes/biomes';
import { makeLanguage, type Language } from '../lore/language';
import type { Rng } from '../rng';
import type { World } from '../world';
import { DEFAULT_RACES, RACE_IDS, RACES, type RaceId } from './races';

/** Stage 8 for M1: cultures and where each founding group starts (DESIGN.md §4.8). */
export interface Culture {
  id: number;
  race: RaceId;
  language: Language;
}

export interface FoundingGroup {
  culture: number;
  cell: number;
}

export interface Peoples {
  cultures: Culture[];
  founders: FoundingGroup[];
}

type GeoWorld = Pick<World, 'mesh' | 'elevation' | 'climate' | 'rivers' | 'biome'>;

/** How well a cell suits a race, 0..1. Used for founding and for capacity. */
export function habitat(world: GeoWorld, race: RaceId, cell: number): number {
  if (world.elevation.water[cell]) return 0;
  const r = RACES[race];
  const b = r.biomes[world.biome[cell] as Biome] ?? 0;
  const e = world.elevation.elevation[cell]!;
  const [lo, hi] = r.elevation;
  const fit = e < lo ? 1 - (lo - e) * 4 : e > hi ? 1 - (e - hi) * 4 : 1;
  return Math.max(0, r.delver ? 0.35 * b + 0.65 * fit : b * fit);
}

/** Minimum distance between founding groups, km. */
const FOUNDER_SPACING = 450;

export function buildPeoples(world: GeoWorld, rng: Rng, weights: Partial<Record<RaceId, number>> = {}): Peoples {
  const { mesh } = world;
  const cultures: Culture[] = [];
  const founders: FoundingGroup[] = [];

  // Each people's founding groups scale with its weight: 0 none, 1 normal, 3 dominant.
  const plan: RaceId[] = [];
  for (const race of RACE_IDS) {
    const w = weights[race] ?? (DEFAULT_RACES.includes(race) ? 1 : 0);
    const jitter = rng.range(-0.7, 0.6);
    if (w <= 0) continue;
    const count = Math.max(1, Math.round(RACES[race].groups * w + jitter));
    for (let i = 0; i < count; i++) plan.push(race);
  }
  rng.shuffle(plan);
  // More groups stand closer together, so a crowded world still fits them all.
  const spacing = Math.max(260, FOUNDER_SPACING * Math.sqrt(9 / Math.max(9, plan.length)));

  const place = (race: RaceId, floor: number) => {
    // Best-scoring cell for the race, with a little jitter, far from other groups.
    let best = -1;
    let bestScore = floor;
    for (let c = 0; c < mesh.count; c++) {
      const h = habitat(world, race, c);
      if (h <= 0 && floor > 0) continue;
      if (world.elevation.water[c]) continue;
      let ok = true;
      for (const f of founders) {
        if (Math.hypot(mesh.x[c]! - mesh.x[f.cell]!, mesh.y[c]! - mesh.y[f.cell]!) < spacing) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      const river = world.rivers.river[c] ? 0.15 : 0;
      const score = h + river + rng.range(0, 0.35);
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (best < 0) return; // no room left for this group
    const id = cultures.length;
    cultures.push({ id, race, language: makeLanguage(race, rng.fork('language', id)) });
    founders.push({ culture: id, cell: best });
  };
  for (const race of plan) place(race, 0.15);
  // If none of the chosen peoples found a home on this land, humans make do wherever there is ground.
  if (!cultures.length) place('human', -1);
  return { cultures, founders };
}
