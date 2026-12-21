import { Rng } from '../rng';
import type { RaceId } from '../peoples/races';

/**
 * Small naming languages (after Martin O'Leary, much simplified for M1).
 * Every word comes from a meaning, so names translate: "Kad Dumrak (Iron Hold)".
 * Humans name places in plain English compounds; dwarves and elves get a
 * generated tongue per culture.
 */
export interface Language {
  race: RaceId;
  /** Seed path for this language's words; words depend only on it and the meaning. */
  seed: string;
  consonants: string[];
  vowels: string[];
  finals: string[];
  shapes: string[];
  /** Space between words of a name (dwarves) or run together (elves, humans). */
  joiner: string;
}

const PHONOLOGY: Record<Exclude<RaceId, 'human'>, Omit<Language, 'race' | 'seed'>> = {
  dwarf: {
    consonants: ['k', 'g', 'd', 'b', 'r', 'm', 'n', 'z', 'th', 'kh', 'gr', 'dr', 'br', 't'],
    vowels: ['a', 'u', 'o', 'i', 'a', 'u', 'ü'],
    finals: ['k', 'r', 'm', 'n', 'z', 'd', 'g', 'rk', 'nd', 'rn', 'th'],
    shapes: ['CVF', 'CVF', 'CVCVF', 'VF', 'CV'],
    joiner: ' ',
  },
  elf: {
    consonants: ['l', 's', 'th', 'n', 'r', 'v', 'f', 'm', 'y', 'c', 'ph', 'sil', 'el'],
    vowels: ['a', 'e', 'i', 'o', 'a', 'e', 'i', 'ae'],
    finals: ['n', 'l', 'r', 's', 'th', 'nd', 'el', 'en', 'ar', 'is'],
    shapes: ['CVF', 'CV', 'VCVF', 'CVCV', 'CVF'],
    joiner: '',
  },
};

/** English roots for human place names, by meaning. */
const ENGLISH: Record<string, string[]> = {
  water: ['brook', 'well', 'mere', 'water', 'rill', 'burn'],
  ford: ['ford', 'crossing'],
  harbour: ['haven', 'port', 'mouth', 'strand'],
  farmland: ['field', 'barley', 'wheat', 'green', 'meadow', 'acre'],
  timber: ['oak', 'ash', 'elm', 'wood', 'holt', 'thorn'],
  ore: ['iron', 'copper', 'silver', 'stone', 'tin', 'flint'],
  defensible: ['hill', 'watch', 'crag', 'tor', 'ridge', 'height'],
  homeland: ['king', 'bright', 'fair', 'old', 'high', 'west', 'east', 'north', 'south'],
  place: ['ton', 'bury', 'wick', 'stead', 'ham', 'by', 'thorpe', 'gate', 'bridge', 'wall'],
  deep: ['deep', 'low'],
  hold: ['hold', 'keep', 'fort'],
  fire: ['ash', 'ember', 'smoke', 'cinder', 'fire', 'brand'],
  peak: ['peak', 'horn', 'fell', 'crown', 'top'],
};

const MEANING_LABEL: Record<string, string> = {
  water: 'Water', ford: 'Ford', harbour: 'Haven', farmland: 'Field', timber: 'Wood', ore: 'Iron',
  defensible: 'Hill', homeland: 'Home', place: 'Town', deep: 'Deep', hold: 'Hold', star: 'Star',
  leaf: 'Leaf', glade: 'Glade', stone: 'Stone', song: 'Song', moon: 'Moon', hall: 'Hall', fire: 'Fire', peak: 'Peak',
};

export function makeLanguage(race: RaceId, rng: Rng): Language {
  const seed = rng.path;
  if (race === 'human') {
    return { race, seed, consonants: [], vowels: [], finals: [], shapes: [], joiner: '' };
  }
  const base = PHONOLOGY[race];
  // Each culture keeps most, not all, of its race's sounds, so two dwarf cultures sound related but different.
  const keep = <T>(items: T[], share: number) => {
    const kept = items.filter(() => rng.chance(share));
    return kept.length >= 3 ? kept : items.slice(0, 3);
  };
  return {
    race,
    seed,
    consonants: keep(base.consonants, 0.75),
    vowels: keep(base.vowels, 0.8),
    finals: keep(base.finals, 0.75),
    shapes: keep(base.shapes, 0.8),
    joiner: base.joiner,
  };
}

/** The word for a meaning. Same language and meaning always give the same word. */
export function word(lang: Language, meaning: string, variant = 0): string {
  const rng = new Rng(0, `${lang.seed}/word:${meaning}:${variant}`);
  if (lang.race === 'human') {
    const options = ENGLISH[meaning] ?? ENGLISH.place!;
    return rng.pick(options);
  }
  const shape = rng.pick(lang.shapes);
  let out = '';
  for (const ch of shape) {
    if (ch === 'C') out += rng.pick(lang.consonants);
    else if (ch === 'V') out += rng.pick(lang.vowels);
    else out += rng.pick(lang.finals);
  }
  return out;
}

export interface PlaceName {
  name: string;
  /** English meaning, e.g. "Iron Hold". Empty for plain English names. */
  meaning: string;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A two-part place name from two meanings: "Deepford", "Kad Dumrak (Iron Hold)". */
export function placeName(lang: Language, first: string, second: string, variant = 0): PlaceName {
  const a = word(lang, first, variant);
  const b = word(lang, second, variant);
  const meaning = `${MEANING_LABEL[first] ?? cap(first)} ${MEANING_LABEL[second] ?? cap(second)}`;
  if (lang.race === 'human') {
    // "Iron" + "ford" → "Ironford"; avoid doubled letters at the seam.
    const joined = a.endsWith(b.charAt(0)) ? a + b.slice(1) : a + b;
    return { name: cap(joined), meaning: '' };
  }
  if (lang.joiner === ' ') return { name: `${cap(a)} ${cap(b)}`, meaning };
  return { name: cap(a + b), meaning };
}
