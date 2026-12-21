import { Biome } from '../biomes/biomes';
import type { Government } from '../history/types';

/**
 * Races are data, not code (DESIGN.md §4.8). M1 ships humans, dwarves and
 * elves; the rest arrive in M4. Generic fantasy only.
 */
export type RaceId = 'human' | 'dwarf' | 'elf';

export interface Race {
  id: RaceId;
  name: string;
  plural: string;
  adjective: string;
  /** Yearly growth rate at low density. */
  growth: number;
  /** How much each biome suits them, 0..1. Missing biomes score 0. */
  biomes: Partial<Record<Biome, number>>;
  /** Preferred land elevation range, 0 (coast) .. 1 (highest peak). */
  elevation: [number, number];
  /** How much they care about each pull factor when founding a settlement. */
  wants: Record<SiteFactor, number>;
  temperament: { aggression: number; expansion: number; trade: number; martial: number };
  /** How their realms are named, from the capital's name. */
  realmName: (capital: string) => string;
  /** Default number of founding groups in a classic world. */
  groups: number;
  /** Age of death from old age, years: [earliest, latest]. */
  lifespan: [number, number];
  /** Age at which they can rule in their own right. */
  adult: number;
  /** Governments their realms take, with weights. */
  governments: [Government, number][];
}

/** The named reasons a site is good; stored on founding events. */
export type SiteFactor =
  | 'water'
  | 'ford'
  | 'harbour'
  | 'farmland'
  | 'timber'
  | 'ore'
  | 'defensible'
  | 'homeland';

export const RACES: Record<RaceId, Race> = {
  human: {
    id: 'human',
    name: 'human',
    plural: 'humans',
    adjective: 'human',
    growth: 1,
    biomes: {
      [Biome.Grassland]: 1,
      [Biome.Savanna]: 0.7,
      [Biome.TemperateForest]: 0.6,
      [Biome.MixedForest]: 0.6,
      [Biome.Shrubland]: 0.5,
      [Biome.Steppe]: 0.4,
      [Biome.TropicalSeasonalForest]: 0.4,
      [Biome.Taiga]: 0.2,
    },
    elevation: [0, 0.35],
    wants: { water: 1, ford: 0.8, harbour: 0.8, farmland: 1, timber: 0.3, ore: 0.3, defensible: 0.4, homeland: 0.5 },
    temperament: { aggression: 0.6, expansion: 0.9, trade: 0.8, martial: 1 },
    realmName: (c) => `Kingdom of ${c}`,
    groups: 3,
    lifespan: [45, 82],
    adult: 16,
    governments: [
      ['monarchy', 3],
      ['council', 1],
    ],
  },
  dwarf: {
    id: 'dwarf',
    name: 'dwarf',
    plural: 'dwarves',
    adjective: 'dwarven',
    growth: 0.75,
    biomes: {
      [Biome.Tundra]: 0.6,
      [Biome.Taiga]: 0.7,
      [Biome.Steppe]: 0.6,
      [Biome.Grassland]: 0.5,
      [Biome.MixedForest]: 0.5,
      [Biome.Shrubland]: 0.6,
      [Biome.TemperateForest]: 0.4,
      [Biome.HotDesert]: 0.3,
      [Biome.Ice]: 0.2,
    },
    elevation: [0.35, 1],
    wants: { water: 0.4, ford: 0.2, harbour: 0.1, farmland: 0.2, timber: 0.2, ore: 1, defensible: 0.9, homeland: 1 },
    temperament: { aggression: 0.5, expansion: 0.5, trade: 0.9, martial: 1.3 },
    realmName: (c) => `Clanholds of ${c}`,
    groups: 3,
    lifespan: [130, 260],
    adult: 40,
    governments: [['clan-kingdom', 1]],
  },
  elf: {
    id: 'elf',
    name: 'elf',
    plural: 'elves',
    adjective: 'elven',
    growth: 0.6,
    biomes: {
      [Biome.TemperateForest]: 1,
      [Biome.TemperateRainforest]: 1,
      [Biome.MixedForest]: 0.9,
      [Biome.TropicalSeasonalForest]: 0.7,
      [Biome.TropicalRainforest]: 0.6,
      [Biome.Taiga]: 0.5,
      [Biome.Grassland]: 0.2,
    },
    elevation: [0, 0.5],
    wants: { water: 0.7, ford: 0.2, harbour: 0.3, farmland: 0.3, timber: 0.2, ore: 0, defensible: 0.3, homeland: 1.2 },
    temperament: { aggression: 0.35, expansion: 0.4, trade: 0.5, martial: 1.2 },
    realmName: (c) => `Realm of ${c}`,
    groups: 2,
    lifespan: [260, 520],
    adult: 90,
    governments: [['elective', 1]],
  },
};

export const RACE_IDS = Object.keys(RACES) as RaceId[];

/** Starting attitude between races, -1..1, before anything has happened. */
export function raceAffinity(a: RaceId, b: RaceId): number {
  if (a === b) return 0.25;
  const pair = [a, b].sort().join('-');
  return ({ 'dwarf-elf': -0.25, 'dwarf-human': 0, 'elf-human': -0.05 } as Record<string, number>)[pair] ?? 0;
}
