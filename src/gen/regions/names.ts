import { speaksEnglish } from '../peoples/races';
import type { History } from '../history/types';
import { word, type Language } from '../lore/language';
import type { Peoples } from '../peoples/peoples';
import type { Rng } from '../rng';
import type { World } from '../world';
import { RegionKind, type Region, type Regions } from './regions';

/**
 * Regions are named by the first people to hold them (or the nearest, for
 * seas and empty land), in their own tongue. Humans name in English, as
 * real atlases do: "the Greyspine", "Ravenwood". Runs after history.
 */
type NamingWorld = Pick<World, 'mesh'> & { peoples: Peoples; history: History };

/** English words for human names, by region kind. */
const ADJ: Record<RegionKind, string[]> = {
  [RegionKind.Sea]: ['Grey', 'Shining', 'Cold', 'Restless', 'Whale', 'Storm', 'Amber', 'Pearl', 'Pale', 'Green', 'Dark', 'Sunlit'],
  [RegionKind.Lake]: ['Still', 'Long', 'Mirror', 'Black', 'Reed', 'Silver', 'Deep', 'Swan', 'Mist', 'Cold'],
  [RegionKind.Mountains]: ['Grey', 'Iron', 'Storm', 'Thunder', 'Frost', 'Broken', 'Black', 'Red', 'Giant', 'Wyrm', 'Shadow', 'White', 'Cloud', 'Eagle'],
  [RegionKind.Hills]: ['Green', 'Rolling', 'Barrow', 'Sheep', 'Wind', 'Stone', 'Fox', 'Low', 'Bramble', 'Crow', 'Weathered', 'Copper'],
  [RegionKind.Forest]: ['Raven', 'Wolf', 'Dark', 'Old', 'Whispering', 'Thorn', 'Elk', 'Misty', 'Deep', 'Moss', 'Boar', 'Silver', 'Owl', 'Hollow'],
  [RegionKind.Jungle]: ['Emerald', 'Serpent', 'Steaming', 'Tangled', 'Viper', 'Jade', 'Green', 'Drowned'],
  [RegionKind.Desert]: ['Burning', 'Red', 'Bone', 'Glass', 'Shimmering', 'Bitter', 'Dust', 'Sun', 'Salt', 'Scorpion'],
  [RegionKind.Plains]: ['Golden', 'Wide', 'High', 'Windy', 'Long', 'Horse', 'Barley', 'Lark', 'Fair', 'Open'],
  [RegionKind.Tundra]: ['Frozen', 'White', 'Bleak', 'Howling', 'Lonely', 'Grey', 'Winter'],
  [RegionKind.Ice]: ['Endless', 'White', 'Glittering', 'Frost', 'Blue', 'Silent'],
  [RegionKind.Marsh]: ['Drowned', 'Reed', 'Sedge', 'Black', 'Heron', 'Mist', 'Sorrow', 'Frog', 'Willow', 'Grey'],
  [RegionKind.SaltFlat]: ['White', 'Bitter', 'Glass', 'Dead', 'Shimmering', 'Bone', 'Salt'],
};

/** Name shapes per kind: `{A}` is the adjective (or a made-up word). */
const FORMS: Record<RegionKind, string[]> = {
  [RegionKind.Sea]: ['the {A} Sea', 'the {A} Sea', 'the {A} Deep', 'the {A} Reach'],
  [RegionKind.Lake]: ['Lake {A}', '{A}mere', '{A} Water'],
  [RegionKind.Mountains]: ['the {A} Mountains', 'the {A}spine', 'the {A} Peaks', 'the {A}crown Mountains'],
  [RegionKind.Hills]: ['the {A} Hills', 'the {A} Downs', 'the {A} Fells'],
  [RegionKind.Forest]: ['{A}wood', 'the {A} Forest', 'the {A} Wood', '{A}holt'],
  [RegionKind.Jungle]: ['the {A} Jungle', 'the {A} Tangle'],
  [RegionKind.Desert]: ['the {A} Waste', 'the {A} Sands', 'the {A} Flats'],
  [RegionKind.Plains]: ['the {A} Plains', 'the {A} Fields', 'the {A} Moor', 'the {A} Steppe'],
  [RegionKind.Tundra]: ['the {A} Barrens', 'the {A} Tundra'],
  [RegionKind.Ice]: ['the {A} Ice', 'the {A} Glacier'],
  [RegionKind.Marsh]: ['the {A} Fen', 'the {A} Marsh', '{A}mire', 'the {A} Mere'],
  [RegionKind.SaltFlat]: ['the {A} Pan', 'the {A} Flats', 'the {A} Salt'],
};

/** For dwarves and elves: their word plus a plain English kind, as maps translate. */
const NOUN: Record<RegionKind, string> = {
  [RegionKind.Sea]: 'Sea',
  [RegionKind.Lake]: 'Lake',
  [RegionKind.Mountains]: 'Mountains',
  [RegionKind.Hills]: 'Hills',
  [RegionKind.Forest]: 'Forest',
  [RegionKind.Jungle]: 'Jungle',
  [RegionKind.Desert]: 'Desert',
  [RegionKind.Plains]: 'Plains',
  [RegionKind.Tundra]: 'Barrens',
  [RegionKind.Ice]: 'Ice',
  [RegionKind.Marsh]: 'Marsh',
  [RegionKind.SaltFlat]: 'Flats',
};

/** Smallest region worth a name, in cells, per kind group. */
function worthNaming(r: Region, cellCount: number): boolean {
  if (r.kind === RegionKind.Sea) return r.cells >= 20;
  if (r.kind === RegionKind.Lake) return r.cells >= 3;
  if (r.kind === RegionKind.Plains) return r.cells >= cellCount / 250;
  return r.cells >= cellCount / 900;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function nameRegions(world: NamingWorld, regions: Regions, rng: Rng): void {
  const { mesh, history, peoples } = world;
  const n = mesh.count;
  const used = new Set<string>(history.settlements.map((s) => s.name));

  // Owned cells per region in each territory snapshot, to find who held it first.
  const firstHolder = new Map<number, number>();
  const firstYear = new Map<number, number>();
  history.territory.owner.forEach((owner, snapshot) => {
    const counts = new Map<number, Map<number, number>>();
    for (let c = 0; c < n; c++) {
      const o = owner[c]!;
      if (o < 0) continue;
      const r = regions.regionOf[c]!;
      if (firstHolder.has(r)) continue;
      const m = counts.get(r) ?? new Map<number, number>();
      m.set(o, (m.get(o) ?? 0) + 1);
      counts.set(r, m);
    }
    for (const [r, m] of counts) {
      const region = regions.regions[r]!;
      let best = -1;
      let bestCount = 0;
      let total = 0;
      for (const [o, k] of m) {
        total += k;
        if (k > bestCount || (k === bestCount && o < best)) {
          best = o;
          bestCount = k;
        }
      }
      // Holding a fair piece of it is enough: the first to live there names it.
      if (total >= Math.max(2, Math.min(region.cells * 0.15, 20))) {
        firstHolder.set(r, best);
        firstYear.set(r, history.territory.years[snapshot]!);
      }
    }
  });

  for (const region of regions.regions) {
    if (!worthNaming(region, n)) continue;
    let culture = -1;
    const realm = firstHolder.get(region.id);
    if (realm !== undefined) culture = history.realms[realm]!.culture;
    else {
      // Seas and empty land: whoever lived nearest by the end.
      let bestD = Infinity;
      for (const s of history.settlements) {
        const d = (mesh.x[s.cell]! - mesh.x[region.labelCell]!) ** 2 + (mesh.y[s.cell]! - mesh.y[region.labelCell]!) ** 2;
        if (d < bestD) {
          bestD = d;
          culture = s.culture;
        }
      }
    }
    if (culture < 0) culture = 0;
    const lang = peoples.cultures[culture]!.language;
    const r = rng.fork('region', region.id);
    for (let attempt = 0; attempt < 30; attempt++) {
      const { name, meaning } = makeName(lang, region.kind, r);
      if (used.has(name)) continue;
      used.add(name);
      region.name = name;
      region.meaning = meaning;
      region.namedBy = culture;
      region.namedByRealm = realm ?? -1;
      region.namedYear = realm !== undefined ? firstYear.get(region.id)! : -1;
      break;
    }
  }
}

function makeName(lang: Language, kind: RegionKind, r: Rng): { name: string; meaning: string } {
  if (speaksEnglish(lang.race)) {
    const form = r.pick(FORMS[kind]);
    return { name: form.replace('{A}', r.pick(ADJ[kind])), meaning: '' };
  }
  const adj = r.pick(ADJ[kind]);
  // Two syllable-words run together, so names have some weight: "Khizdur", "Silmarel".
  let w = '';
  for (let variant = r.int(0, 3); variant < 12 && !(w.length >= 4 && w.length <= 9); variant++) {
    w = cap(word(lang, `region:${adj}`, variant) + word(lang, `region:${NOUN[kind]}`, variant));
  }
  const name = kind === RegionKind.Lake ? `Lake ${w}` : `the ${w} ${NOUN[kind]}`;
  return { name, meaning: `${adj} ${NOUN[kind]}` };
}
