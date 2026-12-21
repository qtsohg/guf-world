import { word, type Language } from '../lore/language';
import { RACES, type RaceId } from '../peoples/races';
import type { Rng } from '../rng';
import type { Figure, Government, Trait } from './types';

/**
 * People in the history (DESIGN.md §4.9): names, traits, titles. Figures are
 * only made when an event needs one, so everyone who exists did something.
 */

const HUMAN_NAMES = {
  f: ['Aldis', 'Bera', 'Cwen', 'Edda', 'Elswith', 'Gytha', 'Hild', 'Isolde', 'Maud', 'Odela', 'Rowena', 'Sunniva', 'Tova', 'Wenna', 'Ysolt', 'Alma', 'Brenna', 'Elin'],
  m: ['Aldric', 'Bram', 'Cedric', 'Dunstan', 'Edric', 'Godric', 'Harald', 'Ivo', 'Leofric', 'Osric', 'Roderick', 'Sigurd', 'Torvald', 'Ulric', 'Wystan', 'Anselm', 'Berold', 'Orrin'],
};

export const TRAITS: Trait[] = ['warlike', 'cautious', 'ambitious', 'just', 'cruel', 'pious', 'clever', 'weak'];

/** Bynames by trait; a ruler gets one from their strongest trait. */
const EPITHET: Record<Trait, string[]> = {
  warlike: ['the Bold', 'the Hammer', 'Ironhand', 'the Red'],
  cautious: ['the Wary', 'the Patient', 'the Quiet'],
  ambitious: ['the Great', 'the Conqueror', 'the Proud'],
  just: ['the Just', 'the Fair', 'the Good'],
  cruel: ['the Cruel', 'the Grim', 'the Black'],
  pious: ['the Pious', 'the Blessed', 'the Devout'],
  clever: ['the Wise', 'the Clever', 'the Learned'],
  weak: ['the Unready', 'the Gentle', 'the Fair-Spoken'],
};

/** Traits that cannot sit together. */
const CLASH: Partial<Record<Trait, Trait>> = { warlike: 'cautious', cautious: 'warlike', just: 'cruel', cruel: 'just', weak: 'ambitious', ambitious: 'weak' };

export function rollTraits(r: Rng): Trait[] {
  const out: Trait[] = [];
  const count = r.chance(0.35) ? 2 : 1;
  while (out.length < count) {
    const t = r.pick(TRAITS);
    if (!out.includes(t) && !out.some((o) => CLASH[o] === t)) out.push(t);
  }
  return out;
}

export function personName(race: RaceId, lang: Language, sex: 'f' | 'm', r: Rng): string {
  if (race === 'human') return r.pick(HUMAN_NAMES[sex]);
  // Dwarves and elves: a word of their own tongue, sometimes two run together.
  const v = r.int(0, 9999);
  const a = word(lang, 'person', v);
  const name = (race === 'elf' && r.chance(0.5)) || a.length < 4 ? a + word(lang, 'person', v + 1) : a;
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export function epithetFor(traits: Trait[], r: Rng): string {
  if (!traits.length || r.chance(0.3)) return '';
  return r.pick(EPITHET[traits[0]!]);
}

/** Title by government and sex, e.g. "Queen", "Thane", "High Lord", "First Speaker". */
export function title(gov: Government, sex: 'f' | 'm'): string {
  switch (gov) {
    case 'monarchy':
      return sex === 'f' ? 'Queen' : 'King';
    case 'clan-kingdom':
      return 'Thane';
    case 'elective':
      return sex === 'f' ? 'High Lady' : 'High Lord';
    case 'council':
      return 'First Speaker';
  }
}

export const GOVERNMENT_NAMES: Record<Government, string> = {
  monarchy: 'a hereditary monarchy',
  'clan-kingdom': 'a kingdom of clans, the crown passing within the ruling clan',
  elective: 'an elective realm whose great houses choose the ruler',
  council: 'a council of the great towns, led by an elected First Speaker',
};

export function pickGovernment(race: RaceId, r: Rng): Government {
  const list = RACES[race].governments;
  let total = 0;
  for (const [, w] of list) total += w;
  let x = r.next() * total;
  for (const [g, w] of list) {
    x -= w;
    if (x <= 0) return g;
  }
  return list[0]![0];
}

/** Whether rule passes by blood (an heir) or by choice (a new figure from the realm's notables). */
export const hereditary = (g: Government) => g === 'monarchy' || g === 'clan-kingdom';

/** Builds a figure; `born` must already account for the race's ruling age. */
export function makeFigure(
  id: number,
  args: { race: RaceId; lang: Language; culture: number; realm: number; role: Figure['role']; born: number; parent: number; event: number },
  r: Rng,
): Figure {
  const sex = r.chance(0.5) ? 'f' : 'm';
  const traits = rollTraits(r);
  const [lo, hi] = RACES[args.race].lifespan;
  return {
    id,
    name: personName(args.race, args.lang, sex, r),
    epithet: epithetFor(traits, r),
    sex,
    culture: args.culture,
    realm: args.realm,
    role: args.role,
    born: args.born,
    fated: args.born + r.int(lo, hi),
    died: null,
    deathCause: '',
    traits,
    parent: args.parent,
    event: args.event,
  };
}
