import { Biome } from '../biomes/biomes';
import type { Government } from '../history/types';

/**
 * Races are data, not code (DESIGN.md §4.8). Seven default peoples plus two
 * that are off unless a slider turns them on. Generic and SRD fantasy only.
 * Adding a race is adding a row here (and a phonology if it has its own tongue).
 */
export type RaceId = 'human' | 'dwarf' | 'elf' | 'halfling' | 'gnome' | 'orc' | 'goblin' | 'lizardfolk' | 'kobold';

/** Sounds of a generated tongue (after Martin O'Leary, much simplified). */
export interface Phonology {
  consonants: string[];
  vowels: string[];
  finals: string[];
  shapes: string[];
  /** Space between words of a name, or run together. */
  joiner: string;
}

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
  /** Number of founding groups at weight 1. */
  groups: number;
  /** Age of death from old age, years: [earliest, latest]. */
  lifespan: [number, number];
  /** Age at which they can rule in their own right. */
  adult: number;
  /** Governments their realms take, with weights. */
  governments: [Government, number][];
  /** Plain English place names ("Barleyford"), or a generated tongue. */
  tongue: 'english' | Phonology;
  /** Given names for English-tongued peoples, by sex. */
  names?: { f: string[]; m: string[] };
  /** Person names from their tongue are often two words run together. */
  longNames?: boolean;
  /** Meanings used as the second half of place names. */
  suffixes: string[];
  /** They dig: ore and the lie of the land count for more than farmland. */
  delver?: boolean;
  /** How likely their towns are to turn out a master artisan, relative to 1. */
  craft: number;
  /** What their gods watch over. */
  domains: string[];
  /** How their faiths are named: "the Church of …". */
  faithWords: string[];
  /** Why they settled: "deep in the old woods". */
  homeland: string;
}

/** The named reasons a site is good; stored on founding events. */
export type SiteFactor = 'water' | 'ford' | 'harbour' | 'farmland' | 'timber' | 'ore' | 'defensible' | 'homeland';

const HUMAN_NAMES = {
  f: ['Aldis', 'Bera', 'Cwen', 'Edda', 'Elswith', 'Gytha', 'Hild', 'Isolde', 'Maud', 'Odela', 'Rowena', 'Sunniva', 'Tova', 'Wenna', 'Ysolt', 'Alma', 'Brenna', 'Elin'],
  m: ['Aldric', 'Bram', 'Cedric', 'Dunstan', 'Edric', 'Godric', 'Harald', 'Ivo', 'Leofric', 'Osric', 'Roderick', 'Sigurd', 'Torvald', 'Ulric', 'Wystan', 'Anselm', 'Berold', 'Orrin'],
};
const HALFLING_NAMES = {
  f: ['Rosie', 'Daisy', 'Marigold', 'Poppy', 'Tansy', 'Hazel', 'Primrose', 'Myrtle', 'Clover', 'Bryony', 'Elsie', 'Nell', 'Pansy', 'Wren'],
  m: ['Hob', 'Tobias', 'Milo', 'Barnaby', 'Perrin', 'Cobb', 'Merry', 'Jory', 'Wilcome', 'Ned', 'Tam', 'Fosco', 'Lotho', 'Pip'],
};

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
    groups: 2,
    lifespan: [45, 82],
    adult: 16,
    governments: [
      ['monarchy', 3],
      ['council', 1],
    ],
    tongue: 'english',
    names: HUMAN_NAMES,
    suffixes: ['place'],
    craft: 1,
    domains: ['the sun', 'the harvest', 'the sea', 'war', 'the dead', 'the hearth', 'storms'],
    faithWords: ['the Church of', 'the Faith of', 'the Temple of', 'the Followers of'],
    homeland: 'on the open lowlands they favour',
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
    groups: 2,
    lifespan: [130, 260],
    adult: 40,
    governments: [['clan-kingdom', 1]],
    tongue: {
      consonants: ['k', 'g', 'd', 'b', 'r', 'm', 'n', 'z', 'th', 'kh', 'gr', 'dr', 'br', 't'],
      vowels: ['a', 'u', 'o', 'i', 'a', 'u', 'ü'],
      finals: ['k', 'r', 'm', 'n', 'z', 'd', 'g', 'rk', 'nd', 'rn', 'th'],
      shapes: ['CVF', 'CVF', 'CVCVF', 'VF', 'CV'],
      joiner: ' ',
    },
    suffixes: ['hold', 'deep', 'hall', 'stone'],
    delver: true,
    craft: 3,
    domains: ['the forge', 'stone', 'the deep', 'ancestors', 'gold'],
    faithWords: ['the Hearth of', 'the Anvil of', 'the Kin of'],
    homeland: 'in the high stone they love',
  },
  elf: {
    id: 'elf',
    name: 'elf',
    plural: 'elves',
    adjective: 'elven',
    growth: 0.8,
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
    temperament: { aggression: 0.35, expansion: 0.6, trade: 0.5, martial: 1.4 },
    realmName: (c) => `Realm of ${c}`,
    groups: 2,
    lifespan: [260, 520],
    adult: 90,
    governments: [['elective', 1]],
    tongue: {
      consonants: ['l', 's', 'th', 'n', 'r', 'v', 'f', 'm', 'y', 'c', 'ph', 'sil', 'el'],
      vowels: ['a', 'e', 'i', 'o', 'a', 'e', 'i', 'ae'],
      finals: ['n', 'l', 'r', 's', 'th', 'nd', 'el', 'en', 'ar', 'is'],
      shapes: ['CVF', 'CV', 'VCVF', 'CVCV', 'CVF'],
      joiner: '',
    },
    longNames: true,
    suffixes: ['glade', 'star', 'song', 'leaf', 'moon'],
    craft: 1.5,
    domains: ['the moon', 'the stars', 'the forest', 'song', 'dreams'],
    faithWords: ['the Song of', 'the Grove of', 'the Light of'],
    homeland: 'deep in the old woods',
  },
  halfling: {
    id: 'halfling',
    name: 'halfling',
    plural: 'halflings',
    adjective: 'halfling',
    growth: 0.95,
    biomes: {
      [Biome.Grassland]: 1,
      [Biome.MixedForest]: 0.8,
      [Biome.TemperateForest]: 0.7,
      [Biome.Shrubland]: 0.5,
      [Biome.Savanna]: 0.4,
    },
    elevation: [0.05, 0.4],
    wants: { water: 0.9, ford: 0.4, harbour: 0.2, farmland: 1.2, timber: 0.3, ore: 0, defensible: 0.2, homeland: 0.8 },
    temperament: { aggression: 0.15, expansion: 0.6, trade: 0.9, martial: 0.7 },
    realmName: (c) => `Shire of ${c}`,
    groups: 1.5,
    lifespan: [90, 150],
    adult: 25,
    governments: [['council', 1]],
    tongue: 'english',
    names: HALFLING_NAMES,
    suffixes: ['burrow', 'bottom', 'place'],
    craft: 0.7,
    domains: ['the harvest', 'the hearth', 'good fortune', 'the seasons'],
    faithWords: ['the Hearth of', 'the Feast of', 'the Friends of'],
    homeland: 'in the green, gentle country they favour',
  },
  gnome: {
    id: 'gnome',
    name: 'gnome',
    plural: 'gnomes',
    adjective: 'gnomish',
    growth: 0.8,
    biomes: {
      [Biome.MixedForest]: 0.9,
      [Biome.TemperateForest]: 0.8,
      [Biome.Taiga]: 0.6,
      [Biome.Grassland]: 0.5,
      [Biome.Shrubland]: 0.6,
      [Biome.Steppe]: 0.3,
    },
    elevation: [0.25, 0.6],
    wants: { water: 0.6, ford: 0.3, harbour: 0.1, farmland: 0.4, timber: 0.6, ore: 0.8, defensible: 0.6, homeland: 1 },
    temperament: { aggression: 0.3, expansion: 0.55, trade: 1, martial: 1 },
    realmName: (c) => `Burrows of ${c}`,
    groups: 1.5,
    lifespan: [220, 420],
    adult: 40,
    governments: [
      ['council', 2],
      ['monarchy', 1],
    ],
    tongue: {
      consonants: ['b', 'p', 'f', 'n', 'l', 'm', 'z', 't', 'k', 'w', 'nim', 'fiz', 'bel'],
      vowels: ['i', 'o', 'e', 'a', 'i', 'o', 'u'],
      finals: ['n', 'l', 'p', 'k', 'z', 'bble', 'kin', 'wick', 'ip'],
      shapes: ['CVF', 'CVCVF', 'CVF', 'CV'],
      joiner: '',
    },
    longNames: true,
    suffixes: ['hollow', 'glade', 'stone'],
    craft: 2,
    domains: ['craft', 'tricks', 'gems', 'the hidden ways', 'invention'],
    faithWords: ['the Workshop of', 'the Riddle of', 'the Lantern of'],
    homeland: 'in the wooded hills they love',
  },
  orc: {
    id: 'orc',
    name: 'orc',
    plural: 'orcs',
    adjective: 'orcish',
    growth: 0.95,
    biomes: {
      [Biome.Steppe]: 1,
      [Biome.Shrubland]: 0.8,
      [Biome.Savanna]: 0.7,
      [Biome.Taiga]: 0.6,
      [Biome.Tundra]: 0.5,
      [Biome.Grassland]: 0.5,
      [Biome.HotDesert]: 0.4,
      [Biome.MixedForest]: 0.3,
    },
    elevation: [0.1, 0.65],
    wants: { water: 0.7, ford: 0.4, harbour: 0.2, farmland: 0.4, timber: 0.4, ore: 0.6, defensible: 0.8, homeland: 0.8 },
    temperament: { aggression: 0.85, expansion: 0.65, trade: 0.3, martial: 1.2 },
    realmName: (c) => `Horde of ${c}`,
    groups: 2,
    lifespan: [38, 62],
    adult: 14,
    governments: [['warband', 1]],
    tongue: {
      consonants: ['g', 'r', 'k', 'z', 'sh', 'gr', 'kr', 'm', 'n', 'th', 'd', 'b', 'ug'],
      vowels: ['a', 'u', 'o', 'a', 'u'],
      finals: ['k', 'g', 'z', 'sh', 'rk', 'gh', 'th', 'm', 'r'],
      shapes: ['CVF', 'CVF', 'VCF', 'CVCVF'],
      joiner: '-',
    },
    suffixes: ['hold', 'fire', 'stone', 'peak'],
    craft: 0.7,
    domains: ['war', 'blood', 'the hunt', 'storms', 'strength'],
    faithWords: ['the Blood of', 'the Fist of', 'the Fires of'],
    homeland: 'on the hard, open steppe',
  },
  goblin: {
    id: 'goblin',
    name: 'goblin',
    plural: 'goblins',
    adjective: 'goblin',
    growth: 0.95,
    biomes: {
      [Biome.Taiga]: 0.8,
      [Biome.MixedForest]: 0.6,
      [Biome.Tundra]: 0.5,
      [Biome.Shrubland]: 0.6,
      [Biome.Steppe]: 0.4,
      [Biome.TemperateForest]: 0.4,
      [Biome.Marsh]: 0.4,
    },
    elevation: [0.3, 0.8],
    wants: { water: 0.5, ford: 0.2, harbour: 0.1, farmland: 0.2, timber: 0.4, ore: 0.6, defensible: 1, homeland: 0.9 },
    temperament: { aggression: 0.7, expansion: 0.6, trade: 0.4, martial: 0.8 },
    realmName: (c) => `Warrens of ${c}`,
    groups: 1,
    lifespan: [30, 55],
    adult: 10,
    governments: [
      ['monarchy', 2],
      ['warband', 1],
    ],
    tongue: {
      consonants: ['g', 'k', 'z', 'n', 'sn', 'gr', 'sk', 'r', 'b', 'p', 'kr'],
      vowels: ['i', 'a', 'u', 'e', 'i'],
      finals: ['k', 'g', 'z', 'b', 'rt', 'zz', 'nk', 'x'],
      shapes: ['CVF', 'CVCVF', 'CVF', 'CVCV'],
      joiner: '',
    },
    suffixes: ['deep', 'hold', 'stone'],
    delver: true,
    craft: 0.6,
    domains: ['the dark', 'the moon', 'plunder', 'trickery', 'fire'],
    faithWords: ['the Grin of', 'the Teeth of', 'the Shadow of'],
    homeland: 'in the dark hills they favour',
  },
  lizardfolk: {
    id: 'lizardfolk',
    name: 'lizardfolk',
    plural: 'lizardfolk',
    adjective: 'lizardfolk',
    growth: 0.8,
    biomes: {
      [Biome.Marsh]: 1,
      [Biome.TropicalRainforest]: 0.8,
      [Biome.TropicalSeasonalForest]: 0.6,
      [Biome.TemperateRainforest]: 0.5,
      [Biome.Savanna]: 0.3,
    },
    elevation: [0, 0.25],
    wants: { water: 1.2, ford: 0.3, harbour: 0.6, farmland: 0.2, timber: 0.3, ore: 0, defensible: 0.3, homeland: 1.1 },
    temperament: { aggression: 0.5, expansion: 0.4, trade: 0.3, martial: 1.1 },
    realmName: (c) => `Tribes of ${c}`,
    groups: 2,
    lifespan: [45, 80],
    adult: 14,
    governments: [['elders', 1]],
    tongue: {
      consonants: ['s', 'ss', 'k', 'x', 'th', 'z', 'r', 'h', 'sk', 'ch', 't'],
      vowels: ['a', 'i', 'e', 'aa', 'u'],
      finals: ['s', 'ss', 'k', 'x', 'th', 'sh', 'ch'],
      shapes: ['CVF', 'CVCV', 'CVCVF', 'VCV'],
      joiner: '',
    },
    suffixes: ['water', 'glade', 'stone'],
    craft: 0.6,
    domains: ['the waters', 'the sun', 'the hunt', 'old bones', 'the great serpent'],
    faithWords: ['the Coils of', 'the Eye of', 'the Scales of'],
    homeland: 'in the warm, wet country they favour',
  },
  kobold: {
    id: 'kobold',
    name: 'kobold',
    plural: 'kobolds',
    adjective: 'kobold',
    growth: 0.95,
    biomes: {
      [Biome.Shrubland]: 0.7,
      [Biome.Steppe]: 0.6,
      [Biome.HotDesert]: 0.6,
      [Biome.Tundra]: 0.5,
      [Biome.Taiga]: 0.5,
      [Biome.MixedForest]: 0.3,
    },
    elevation: [0.4, 1],
    wants: { water: 0.4, ford: 0.1, harbour: 0, farmland: 0.1, timber: 0.2, ore: 1, defensible: 0.9, homeland: 1 },
    temperament: { aggression: 0.6, expansion: 0.7, trade: 0.4, martial: 0.6 },
    realmName: (c) => `Tunnels of ${c}`,
    groups: 2,
    lifespan: [70, 120],
    adult: 8,
    governments: [
      ['monarchy', 1],
      ['warband', 1],
    ],
    tongue: {
      consonants: ['k', 't', 'r', 'z', 'sk', 'kr', 'x', 'p', 'tr', 'l'],
      vowels: ['i', 'e', 'a', 'o', 'ie'],
      finals: ['k', 'x', 'z', 't', 'rk', 'sk', 'ip'],
      shapes: ['CVF', 'CVCV', 'CVF', 'CVCVF'],
      joiner: '',
    },
    suffixes: ['deep', 'hold', 'fire'],
    delver: true,
    craft: 1,
    domains: ['dragons', 'the deep', 'traps', 'fire', 'tunnels'],
    faithWords: ['the Scale of', 'the Wing of', 'the Hoard of'],
    homeland: 'in the deep rock they love',
  },
};

export const RACE_IDS = Object.keys(RACES) as RaceId[];

/** The seven peoples on by default; the rest are off until a slider turns them on. */
export const DEFAULT_RACES: RaceId[] = ['human', 'dwarf', 'elf', 'halfling', 'gnome', 'orc', 'goblin'];

/** Whether a race names things in plain English. */
export const speaksEnglish = (race: RaceId) => RACES[race].tongue === 'english';

/** Starting attitude between races, -1..1, before anything has happened. */
const AFFINITY: Record<string, number> = {
  'dwarf-elf': -0.15,
  'dwarf-human': 0,
  'elf-human': -0.05,
  'halfling-human': 0.15,
  'dwarf-gnome': 0.2,
  'gnome-halfling': 0.15,
  'elf-halfling': 0.1,
  'elf-gnome': 0.05,
  'goblin-orc': 0.1,
  'dwarf-orc': -0.2,
  'elf-orc': -0.25,
  'human-orc': -0.15,
  'halfling-orc': -0.2,
  'gnome-orc': -0.15,
  'dwarf-goblin': -0.25,
  'elf-goblin': -0.15,
  'goblin-human': -0.15,
  'goblin-halfling': -0.2,
  'gnome-goblin': -0.2,
  'dwarf-kobold': -0.2,
  'gnome-kobold': -0.25,
  'goblin-kobold': -0.1,
  'human-kobold': -0.1,
};

export function raceAffinity(a: RaceId, b: RaceId): number {
  if (a === b) return 0.25;
  const pair = [a, b].sort().join('-');
  // Lizardfolk keep to their marshes and trust no one much.
  return AFFINITY[pair] ?? (a === 'lizardfolk' || b === 'lizardfolk' ? -0.1 : -0.05);
}
