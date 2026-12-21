import { BIOME_INFO, Biome } from '../biomes/biomes';
import { word, type Language } from '../lore/language';
import type { RaceId } from '../peoples/races';
import type { Rng } from '../rng';
import type { World } from '../world';
import type { ArtifactKind, BeastKind } from './types';

/**
 * Names and habitats for the legends of M4 part 3: beasts, artifacts and
 * faiths. Generic fantasy and SRD (CC-BY) creatures only.
 */

export interface BeastInfo {
  /** 0..1: how hard it is to slay, and how much harm a raid does. */
  power: number;
  /** How far it raids, km. */
  range: number;
  /** Chance of a raid in a year. */
  raid: number;
  /** Years it lives once it arrives (a lich never dies of age). */
  life: [number, number];
  /** Whether it gathers a hoard of gold and treasures. */
  hoards: boolean;
  label: string;
}

export const BEASTS: Record<BeastKind, BeastInfo> = {
  dragon: { power: 0.9, range: 320, raid: 0.14, life: [150, 400], hoards: true, label: 'dragon' },
  lich: { power: 0.8, range: 220, raid: 0.11, life: [100000, 100000], hoards: true, label: 'lich' },
  hydra: { power: 0.6, range: 110, raid: 0.08, life: [80, 220], hoards: false, label: 'hydra' },
  giant: { power: 0.5, range: 150, raid: 0.1, life: [60, 180], hoards: false, label: 'giant' },
  troll: { power: 0.4, range: 120, raid: 0.12, life: [40, 120], hoards: false, label: 'troll' },
};

type HabitatWorld = Pick<World, 'mesh' | 'elevation' | 'biome'>;

/** Cells where each wild beast likes to lair. Liches rise in ruins instead, so they have none here. */
export function beastHabitats(world: HabitatWorld): Record<Exclude<BeastKind, 'lich'>, number[]> {
  const { mesh, elevation, biome } = world;
  const out = { dragon: [] as number[], giant: [] as number[], troll: [] as number[], hydra: [] as number[] };
  for (let i = 0; i < mesh.count; i++) {
    if (elevation.water[i]) continue;
    const e = elevation.elevation[i]!;
    const b = biome[i] as Biome;
    if (e > 0.62 || b === Biome.Glacier) out.dragon.push(i);
    if (e > 0.38 && e <= 0.7) out.giant.push(i);
    if (BIOME_INFO[b].forest || b === Biome.Taiga) out.troll.push(i);
    if (b === Biome.Marsh) out.hydra.push(i);
    else {
      // Lake shores and big wet lowlands also serve.
      for (let k = mesh.nbrOffset[i]!; k < mesh.nbrOffset[i + 1]!; k++) {
        if (biome[mesh.nbrIndex[k]!] === Biome.Lake && e < 0.3) {
          out.hydra.push(i);
          break;
        }
      }
    }
  }
  return out;
}

const SYL_A = ['Vor', 'Kar', 'Zyr', 'Mal', 'Thra', 'Ug', 'Grim', 'Skar', 'Nyx', 'Bal', 'Dra', 'Ost', 'Rag', 'Mor', 'Fen', 'Hask'];
const SYL_B = ['thax', 'gul', 'eth', 'urn', 'akh', 'og', 'ira', 'oth', 'ax', 'esh', 'ung', 'ior', 'ul', 'anth'];
const DRAGON = ['the Red', 'the Black', 'the Green', 'the Blue', 'the White', 'the Bronze', 'the Gold', 'the Silver'];
const GIANT = ['the Hill Giant', 'the Stone Giant', 'the Frost Giant', 'the Fire Giant', 'the Cloud Giant'];
const TROLL = ['the Troll', 'the Bridge-Troll', 'the Wood-Troll', 'the Old Troll'];
const HYDRA = ['the Hydra', 'the Many-Headed', 'the Marsh-Hydra'];

const beastWord = (r: Rng) => r.pick(SYL_A) + r.pick(SYL_B);

/** "Vorthax the Red", "Grimog the Hill Giant". A lich is named for the sorcerer it was. */
export function beastName(kind: BeastKind, r: Rng, sorcerer = ''): string {
  switch (kind) {
    case 'dragon':
      return `${beastWord(r)} ${r.pick(DRAGON)}`;
    case 'giant':
      return `${beastWord(r)} ${r.pick(GIANT)}`;
    case 'troll':
      return `${beastWord(r)} ${r.pick(TROLL)}`;
    case 'hydra':
      return `${beastWord(r)} ${r.pick(HYDRA)}`;
    case 'lich':
      return `${sorcerer} the Undying`;
  }
}

export const ARTIFACT_KINDS: ArtifactKind[] = ['sword', 'axe', 'hammer', 'spear', 'shield', 'helm', 'crown', 'ring', 'amulet', 'staff', 'horn'];
const WEAPON_A = ['Dawn', 'Storm', 'Frost', 'Oath', 'King', 'Wyrm', 'Night', 'Ember', 'Grief', 'Star', 'Iron', 'Thunder', 'Ash', 'Blood'];
const WEAPON_B: Partial<Record<ArtifactKind, string[]>> = {
  sword: ['brand', 'bane', 'fang', 'edge', 'keeper', 'bringer'],
  axe: ['cleaver', 'bite', 'splitter', 'reaver'],
  hammer: ['fall', 'maul', 'breaker', 'striker'],
  spear: ['thorn', 'reach', 'piercer', 'lance'],
  shield: ['ward', 'wall', 'guard', 'bulwark'],
  helm: ['crest', 'visor', 'helm'],
  staff: ['call', 'song', 'rod', 'wand'],
  horn: ['call', 'cry', 'song', 'blast'],
};
const REGALIA = ['Embers', 'the North', 'Stars', 'the Deep', 'Ashes', 'Oaths', 'the Sea', 'Thorns', 'the First Kings', 'Silver Tears', 'the Moon'];
const REGALIA_NOUN: Partial<Record<ArtifactKind, string>> = { crown: 'Crown', ring: 'Ring', amulet: 'Amulet' };

/** "Dawnbrand", "the Crown of Embers"; star-metal gives "Star" names a better chance. */
export function artifactName(kind: ArtifactKind, r: Rng, starMetal: boolean): string {
  const noun = REGALIA_NOUN[kind];
  if (noun) return `the ${noun} of ${starMetal && r.chance(0.5) ? 'the Fallen Star' : r.pick(REGALIA)}`;
  const a = starMetal && r.chance(0.5) ? 'Star' : r.pick(WEAPON_A);
  return a + r.pick(WEAPON_B[kind] ?? ['bane']);
}

const DOMAINS: Record<RaceId, string[]> = {
  human: ['the sun', 'the harvest', 'the sea', 'war', 'the dead', 'the hearth', 'storms'],
  dwarf: ['the forge', 'stone', 'the deep', 'ancestors', 'gold'],
  elf: ['the moon', 'the stars', 'the forest', 'song', 'dreams'],
};
const HUMAN_GODS = ['Aurel', 'Solan', 'Maris', 'Vael', 'Teyra', 'Orun', 'Halda', 'Kest', 'Ulric', 'Sena', 'Brannoc', 'Ilse'];
const FAITH_WORD: Record<RaceId, string[]> = {
  human: ['the Church of', 'the Faith of', 'the Temple of', 'the Followers of'],
  dwarf: ['the Hearth of', 'the Anvil of', 'the Kin of'],
  elf: ['the Song of', 'the Grove of', 'the Light of'],
};

/** A people's faith: a god of their own tongue and what the god watches over. */
export function makeFaith(race: RaceId, lang: Language, r: Rng): { name: string; deity: string; domain: string } {
  const domain = r.pick(DOMAINS[race]);
  let deity: string;
  if (race === 'human') deity = r.pick(HUMAN_GODS);
  else {
    const w = word(lang, `deity:${domain}`, r.int(0, 99));
    deity = w.charAt(0).toUpperCase() + w.slice(1);
  }
  return { name: `${r.pick(FAITH_WORD[race])} ${deity}`, deity, domain };
}

/** A schism's name from where its temples lie: "the Western Church of Aurel", "the Reformed Hearth of Durim". */
export function schismName(base: string, dx: number, dy: number, r: Rng): string {
  const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'Eastern' : 'Western') : dy > 0 ? 'Southern' : 'Northern';
  const word = r.chance(0.6) && (dx || dy) ? dir : r.pick(['Reformed', 'True', 'Free', 'Old', 'Pure', 'Hidden']);
  return base.replace(/^the /, `the ${word} `);
}
