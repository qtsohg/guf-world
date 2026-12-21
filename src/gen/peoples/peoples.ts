import type { Biome } from '../biomes/biomes';
import { makeLanguage, type Language } from '../lore/language';
import type { Rng } from '../rng';
import type { World } from '../world';
import { RACE_IDS, RACES, type RaceId } from './races';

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
  return Math.max(0, r.id === 'dwarf' ? 0.35 * b + 0.65 * fit : b * fit);
}

/** Minimum distance between founding groups, km. */
const FOUNDER_SPACING = 450;

export function buildPeoples(world: GeoWorld, rng: Rng): Peoples {
  const { mesh } = world;
  const cultures: Culture[] = [];
  const founders: FoundingGroup[] = [];

  // About 8 groups: 3 human, 3 dwarf, 2 elf, give or take one.
  const plan: RaceId[] = [];
  for (const race of RACE_IDS) {
    const count = Math.max(1, RACES[race].groups + rng.int(-1, 0) + (rng.chance(0.3) ? 1 : 0));
    for (let i = 0; i < count; i++) plan.push(race);
  }
  rng.shuffle(plan);

  for (const race of plan) {
    // Best-scoring cell for the race, with a little jitter, far from other groups.
    let best = -1;
    let bestScore = 0.15;
    for (let c = 0; c < mesh.count; c++) {
      const h = habitat(world, race, c);
      if (h <= 0) continue;
      let ok = true;
      for (const f of founders) {
        if (Math.hypot(mesh.x[c]! - mesh.x[f.cell]!, mesh.y[c]! - mesh.y[f.cell]!) < FOUNDER_SPACING) {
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
    if (best < 0) continue; // no room left for this group
    const id = cultures.length;
    cultures.push({ id, race, language: makeLanguage(race, rng.fork('language', id)) });
    founders.push({ culture: id, cell: best });
  }
  return { cultures, founders };
}
