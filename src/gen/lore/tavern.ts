import { Biome } from '../biomes/biomes';
import { personName, title } from '../history/figures';
import { Tier, tierOf, type TierName } from '../history/sizes';
import type { Artifact, HistEvent, Settlement } from '../history/types';
import { RACES, type RaceId, type SiteFactor } from '../peoples/races';
import { DEPOSIT_NAMES, type Deposit } from '../resources/resources';
import { Rng } from '../rng';
import type { World } from '../world';
import type { TaleLine } from './tales';
import { describeEvent } from './text';

/**
 * Inns, rumours, adventure hooks and ruins as dungeons (DESIGN.md §4.10).
 *
 * Two kinds of text, kept apart. What is *true of the world* (why an inn has
 * its name, what a rumour or a hook is about, what lies in a ruin) is a
 * `TaleLine` with the events it rests on. What is only there *for the table*
 * (the innkeeper's name and habits, the price of a bed, what may have moved
 * into the cellars) is drawn from the place's id, so it is always the same.
 */
export interface Inn {
  id: string;
  name: string;
  opened: number;
  /** Why it has its name. */
  namedFor: TaleLine;
  /** For the table. */
  keeper: { name: string; sex: 'f' | 'm'; since: number; habit: string };
  /** Something the keeper lived through, if anything happened in their time. */
  memory: TaleLine | null;
  quality: 1 | 2 | 3 | 4;
  qualityName: string;
  /** Bed and board for a day, at SRD prices. */
  price: string;
  fare: string;
  rumours: TaleLine[];
}

export type HookKind = 'beast' | 'treasure' | 'ruin' | 'war' | 'missing' | 'heir' | 'occupied' | 'star' | 'hunger';

export interface Hook {
  kind: HookKind;
  title: string;
  /** What makes it true. */
  because: TaleLine;
  /** What a party could do about it: for the table. */
  goal: string;
  /** "140 km to the north-east" or "here". */
  where: string;
  cell: number;
}

export interface Dungeon {
  /** Who built it and what it was. */
  story: TaleLine[];
  /** How that people build: for the table. */
  look: string;
  /** Places worth finding inside, each with its reason. */
  places: { name: string; line: TaleLine }[];
  /** Treasures lying there in the year. */
  treasures: { artifact: number; line: TaleLine }[];
  /** Treasures others already carried out. */
  taken: TaleLine[];
  /** A great beast that lairs there, on record. */
  master: { beast: number; line: TaleLine } | null;
  /** What may have moved in: for the table, from the SRD. */
  tenants: string;
  size: 1 | 2 | 3;
  sizeName: string;
  /** Nearest living town. */
  nearest: { settlement: number; where: string } | null;
}

export interface WarSpan {
  attacker: number;
  defender: number;
  since: number;
  until: number;
  event: number;
}

const QUALITY = ['', 'poor', 'modest', 'comfortable', 'fine'] as const;
const PRICE = ['', '1 sp', '5 sp', '8 sp', '2 gp'] as const;
const DEPTH = ['', 'a short crawl', 'a few levels', 'a deep place'] as const;

/** Inn names by the event they remember. */
const NAMES: Partial<Record<HistEvent['type'], string[]>> = {
  'beast.raid': ['The Scorched Beam', 'The Empty Saddle', 'The Broken Gate', 'The Long Claw'],
  'settlement.conquered': ['The Two Banners', 'The Changed Coat', 'The Fallen Gate', 'The Turned Shield'],
  battle: ['The Broken Spear', 'The Dented Helm', 'The Last Volley', 'The Soldier\'s Rest', 'The Crow and Banner'],
  famine: ['The Empty Bowl', 'The Lean Cow', 'The Last Loaf'],
  plague: ['The Last Candle', 'The Lucky Few', 'The Painted Door'],
  earthquake: ['The Crooked Beam', 'The Leaning Post', 'The Cracked Mug'],
  tsunami: ['The High Tide', 'The Drowned Bell'],
  flood: ['The Drowned Lantern', 'The Wet Boot', 'The Floating Table'],
  eruption: ['The Ash and Ember', 'The Smoking Hill', 'The Black Snow'],
  wildfire: ['The Singed Stag', 'The Burnt Oak'],
  winter: ['The Frozen Barrel', 'The Long Winter', 'The Snowed-In'],
  'star.fell': ['The Fallen Star', 'The Star and Crater'],
  'temple.built': ['The Pilgrim\'s Lamp', 'The Bell and Candle', 'The Quiet Prayer'],
  'capital.moved': ['The New Crown', 'The Royal Baggage'],
  'civil.war': ['The Split Crown', 'The Two Brothers'],
  uprising: ['The Raised Fist', 'The Thrown Yoke'],
  'trade.established': ['The Full Cart', 'The Halfway Lamp', 'The Honest Scales', 'The Muddy Wheel', 'The Two Roads', 'The Packhorse'],
  'settlement.grew': ['The New Gate', 'The Crowded House', 'The Third Chimney'],
};
const SITE_NAMES: Record<SiteFactor, string[]> = {
  water: ['The Old Well', 'The Clear Water', 'The Heron'],
  ford: ['The Stepping Stones', 'The Wet Hem', 'The Ferryman'],
  harbour: ['The Anchor and Rope', 'The Salt Barrel', 'The Patient Gull'],
  farmland: ['The Wheatsheaf', 'The Fat Goose', 'The Plough'],
  timber: ['The Green Oak', 'The Woodcutter', 'The Stag and Holly'],
  ore: ['The Miner\'s Lamp', 'The Pick and Pan', 'The Lucky Seam'],
  defensible: ['The Watch Fire', 'The Hilltop', 'The Old Sentry'],
  homeland: ['The First Hearth', 'The Founders\' Table', 'The Old Country'],
};
const SITE_WHY: Record<SiteFactor, string> = {
  water: 'the fresh water', ford: 'the river ford', harbour: 'the harbour', farmland: 'the good fields', timber: 'the woods', ore: 'the ore', defensible: 'the high ground', homeland: 'a country that felt like home',
};

const HABITS = [
  'talks to the barrels when nobody is listening', 'never forgets a face, or a debt', 'waters the ale and denies it', 'gives the best table to whoever tells the best story', 'counts the spoons after every meal',
  'hums the same tune all day', 'has an opinion on everybody\'s boots', 'says very little and hears everything', 'laughs loudest at their own jokes', 'keeps a cudgel under the bar and polishes it',
  'swears the stew is an old family recipe', 'will not serve anyone who whistles indoors', 'bets on anything', 'knows which stairs creak, and why that matters', 'collects foreign coins and asks after new ones',
  'lets the cat decide who gets a room', 'has been about to retire for years', 'always asks what is happening on the road', 'cannot abide wet cloaks on the chairs', 'treats adventurers as weather: it passes',
];
const DRINK: Record<RaceId, string[]> = {
  human: ['brown ale', 'dry cider', 'small beer'], dwarf: ['black stout', 'mushroom spirit', 'barley wine'], elf: ['pale wine', 'honey mead', 'blossom cordial'],
  halfling: ['sweet perry', 'nut-brown ale', 'elderflower wine'], gnome: ['fizzing ginger beer', 'plum brandy', 'herb liquor'], orc: ['sour mare\'s milk', 'blood-red wine', 'smoked beer'],
  goblin: ['turnip gin', 'something green', 'swamp beer'], lizardfolk: ['fermented reed-water', 'palm wine'], kobold: ['hot pepper tea', 'cave beer'],
};
const DISH: Partial<Record<Biome, string[]>> = {
  [Biome.Tundra]: ['smoked reindeer', 'cloudberry porridge'], [Biome.Taiga]: ['elk stew', 'pickled mushrooms'], [Biome.Steppe]: ['mutton dumplings', 'horse sausage'], [Biome.Grassland]: ['beef and barley', 'onion pie'],
  [Biome.MixedForest]: ['boar with apples', 'mushroom pie'], [Biome.TemperateForest]: ['venison pie', 'chestnut soup'], [Biome.TemperateRainforest]: ['fern broth and trout', 'smoked eel'], [Biome.Shrubland]: ['goat with rosemary', 'olives and hard cheese'],
  [Biome.HotDesert]: ['flatbread and dates', 'spiced goat'], [Biome.Savanna]: ['roast guinea fowl', 'millet and beans'], [Biome.TropicalSeasonalForest]: ['peppered fowl and rice', 'fried plantain'], [Biome.TropicalRainforest]: ['river fish in leaves', 'yam stew'],
  [Biome.Alpine]: ['melted cheese on black bread', 'barley soup'], [Biome.Marsh]: ['eel stew', 'duck with cress'],
};
const SEA_DISH = ['fish chowder', 'crab and black bread', 'salt cod pie', 'mussels in ale'];

const LOOK: Record<RaceId, string> = {
  human: 'timber halls on stone footings, now mostly the footings; the cellars have lasted best',
  dwarf: 'more below ground than above: squared halls, long stairs and doors that still fit',
  elf: 'slender arches among old trees, with the forest now growing through the rooms',
  halfling: 'low round doors in the banks, and burrows that join up further than anyone remembers',
  gnome: 'narrow workshops stacked on each other, with catches and levers that may still work',
  orc: 'rough walls of heaped stone around great fire pits, and pens dug beneath',
  goblin: 'crawlways, dead ends and drop shafts: a tall visitor will hate it',
  lizardfolk: 'sunken plazas and stepped platforms, half under water',
  kobold: 'tunnels no wider than a shield, and traps at every turn',
};
/** Generic and SRD creatures that suit how a place ended. */
const TENANTS: Record<string, string[]> = {
  razed: ['skeletons still guarding the wall they died on', 'ghouls, drawn by the unburied', 'a wight and its watch', 'bandits who tell ghost stories to keep others out'],
  buried: ['fire elementals in the deep rooms', 'salamanders where the rock is still warm', 'shadows, the shape of those who were caught'],
  drowned: ['merrow in the flooded streets', 'giant crabs', 'zombies that never came up for air'],
  burned: ['ghosts who do not know the fire is out', 'giant spiders in the charred beams', 'a pack of worgs'],
  struck: ['oozes that came up from the crater', 'an air of wrongness, and a gibbering mouther'],
  shaken: ['giant spiders in the cracks', 'ogres using the fallen walls as a den', 'an earth elemental, not yet settled'],
  ravaged: ['ogres picking over what the beast left', 'harpies in the broken towers', 'ghouls, drawn by the unburied'],
  old: ['goblins, three families of them, not on speaking terms', 'giant rats, and whatever eats giant rats', 'a basilisk, and a number of very lifelike statues', 'owlbears nesting in the great hall', 'stirges by the hundred'],
};
const KIND: Record<Artifact['kind'], string> = {
  sword: 'sword', axe: 'axe', hammer: 'war-hammer', spear: 'spear', shield: 'shield', helm: 'helm', crown: 'crown', ring: 'ring', amulet: 'amulet', staff: 'staff', horn: 'horn',
};

const HOOK_RANGE_KM = 600;
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const an = (w: string) => `${/^[aeiou]/i.test(w) ? 'an' : 'a'} ${w}`;
const listed = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
const ago = (n: number) => (n <= 0 ? 'this very year' : n === 1 ? 'last year' : `${n} years ago`);

/** Something a patron might say, in one of a few ways. */
interface Said {
  kind: string;
  weight: number;
  events: number[];
  talk: string[];
  where: string;
}

/** Something unfinished in the world: the stuff of rumours and hooks. */
interface Thread {
  kind: HookKind;
  key: string;
  cell: number;
  weight: number;
  title: string;
  because: TaleLine;
  goals: string[];
  /** Said over a mug; `{where}` becomes the distance and direction. */
  talk: string[];
  /** Only the towns of these realms care. */
  realms?: number[];
  /** Only this town cares. */
  town?: number;
}

export function tavern(world: World, wars: WarSpan[]) {
  const h = world.history;
  const { mesh } = world;
  const root = new Rng(world.settings.historySeed || world.settings.seed).fork('tavern');
  const cultures = world.peoples.cultures;
  const ev = (id: number) => h.events[id]!;
  const actor = (e: HistEvent, role: string) => e.actors.find((a) => a.role === role)?.ref.id ?? -1;
  const line = (text: string, ...events: number[]): TaleLine => ({ text, events });
  const raceOf = (s: Settlement) => cultures[s.culture]!.race;
  const km = (a: number, b: number) => Math.hypot(mesh.x[a]! - mesh.x[b]!, mesh.y[a]! - mesh.y[b]!);
  const DIRS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
  /** "140 km to the north-east", seen from a cell. */
  const where = (from: number, to: number) => {
    const d = km(from, to);
    if (d < 12) return 'here';
    const a = Math.atan2(mesh.y[to]! - mesh.y[from]!, mesh.x[to]! - mesh.x[from]!);
    return `${Math.round(d / 10) * 10} km to the ${DIRS[(Math.round(a / (Math.PI / 4)) + 8) % 8]}`;
  };

  const atTown = new Map<number, HistEvent[]>();
  for (const e of h.events) {
    const ids = new Set(e.actors.filter((a) => a.ref.kind === 'settlement').map((a) => a.ref.id));
    if (e.place?.settlement !== undefined) ids.add(e.place.settlement);
    for (const id of ids) {
      const list = atTown.get(id);
      if (list) list.push(e);
      else atTown.set(id, [e]);
    }
  }
  const raidsBy = new Map<number, HistEvent[]>();
  for (const e of h.events) if (e.type === 'beast.raid') raidsBy.set(actor(e, 'beast'), [...(raidsBy.get(actor(e, 'beast')) ?? []), e]);
  const starUsed = new Map<number, number>();
  for (const e of h.events) if (e.type === 'artifact.made') for (const c of e.causes) if (ev(c).type === 'star.fell' && !starUsed.has(c)) starUsed.set(c, e.year);

  const holderAt = (a: Artifact, year: number) => a.holders.filter((x) => x.year <= year).at(-1) ?? null;
  const ownerAt = (s: Settlement, year: number) => s.owners.filter((o) => o.year <= year).at(-1)!;
  const ruinedBy = (s: Settlement, year: number) => s.ruined !== null && s.ruined <= year;
  const endOf = (s: Settlement) => (atTown.get(s.id) ?? []).filter((e) => (e.type === 'settlement.razed' || e.type === 'settlement.destroyed') && e.place?.settlement === s.id).at(-1);
  const peakOf = (s: Settlement) => Math.max(0, ...s.population);
  /** Every time a town was the seat of a realm, in order. */
  const seatsOf = (s: Settlement) =>
    h.realms
      .flatMap((realm) =>
        realm.capitals.flatMap((c, i) => (c.settlement === s.id ? [{ realm, from: c.year, event: c.event >= 0 ? c.event : realm.foundingEvent, to: realm.capitals[i + 1]?.year ?? realm.fell }] : [])),
      )
      .sort((a, b) => a.from - b.from || a.event - b.event);

  // ---- Loose ends in the world ----

  let cached: { year: number; list: Thread[] } | null = null;
  function threads(year: number): Thread[] {
    if (cached?.year === year) return cached.list;
    const out: Thread[] = [];
    const recent = (y: number, fade: number) => Math.exp(-(year - y) / fade);

    for (const b of h.beasts) {
      if (b.arrived > year || (b.died !== null && b.died <= year)) continue;
      const raids = (raidsBy.get(b.id) ?? []).filter((e) => e.year <= year);
      const last = raids.at(-1);
      const hoard = h.artifacts.filter((a) => {
        const x = holderAt(a, year);
        return x?.kind === 'beast' && x.id === b.id;
      });
      out.push({
        kind: 'beast',
        key: `beast${b.id}`,
        cell: b.lair,
        weight: 1.6,
        title: `The hunt for ${b.name}`,
        because: last ? line(`${describeEvent(last)} That was ${ago(year - last.year)}, and it is still out there.`, last.id, b.event) : line(`${describeEvent(ev(b.event))} It has not struck yet.`, b.event),
        goals: [
          `Kill it, or at least find out where it sleeps.${hoard.length ? ` Its hoard holds ${listed(hoard.map((a) => a.name))}.` : ''}`,
          `Follow it home.${hoard.length ? ` ${listed(hoard.map((a) => a.name))} ${hoard.length === 1 ? 'is' : 'are'} there for whoever dares.` : ' Somebody has to.'}`,
        ],
        talk: last
          ? [`Killed ${Number(last.facts.deaths ?? 0).toLocaleString('en-GB')} in ${last.facts.name}, ${b.name} did. The lair is {where}, and no, I won't draw you a map.`, `Whatever you do, don't camp {where}. That's ${b.name}'s country. Ask anyone from ${last.facts.name}.`]
          : [`There's something new {where}. ${b.name}, they call it. It hasn't come down yet. Yet.`],
      });
    }

    for (const a of h.artifacts) {
      const x = holderAt(a, year);
      if (!x || x.kind === 'realm' || x.kind === 'beast') continue;
      const lost = ev(x.event);
      const cell = x.kind === 'ruin' ? h.settlements[x.id]!.cell : x.kind === 'lair' ? h.beasts[x.id]!.lair : x.id;
      const spot = x.kind === 'ruin' ? `the ruins of ${h.settlements[x.id]!.name}` : x.kind === 'lair' ? `the lair of ${h.beasts[x.id]!.name}` : `the field of the ${lost.facts.place}`;
      const at = `${x.kind === 'field' ? 'on' : 'in'} ${spot}`;
      const plain = a.name.toLowerCase().includes(a.kind);
      out.push({
        kind: 'treasure',
        key: `treasure${a.id}`,
        cell,
        weight: 1.5,
        title: `${cap(a.name)} lies unclaimed`,
        because: line(`${describeEvent(lost)} That was ${year - x.year < 3 ? ago(year - x.year) : `in ${x.year}`}, and nobody has brought it back.`, x.event, a.event),
        goals: [`Bring ${a.name} back from ${spot}, and decide who deserves ${an(KIND[a.kind])} like that.`, `Find ${a.name} before somebody worse does.`],
        talk: [
          `${cap(a.name)}. ${plain ? 'You know the one' : `${cap(an(KIND[a.kind]))}, and a great one`}. It's still ${at}, {where}, if you believe my uncle.`,
          `Nobody has laid eyes on ${a.name} since ${x.year}. Look ${at}, I say. {where}, and mind the weather.`,
          `If I were young and stupid I'd go looking for ${a.name}. {where}, ${at}. I am no longer young.`,
        ],
      });
    }

    for (const s of h.settlements) {
      if (!ruinedBy(s, year)) continue;
      const end = endOf(s);
      if (!end) continue;
      const peak = peakOf(s);
      out.push({
        kind: 'ruin',
        key: `ruin${s.id}`,
        cell: s.cell,
        weight: (0.35 + 0.15 * Math.max(0, tierOf(peak) - Tier.Village)) * (0.6 + 0.4 * recent(s.ruined!, 120)) + (seatsOf(s).length ? 0.3 : 0),
        title: `The ruins of ${s.name}`,
        because: line(`${describeEvent(end)} ${peak > 0 ? `Some ${(Math.round(peak / 100) * 100 || peak).toLocaleString('en-GB')} people lived there once.` : ''}`.trim(), end.id, s.foundingEvent),
        goals: [`Go in, see what is left, and come out again. The last part is the hard one.`, `Map it for someone who had family there.`, `Find out who, or what, lives there now.`],
        talk: [`Nobody has lived in ${s.name} since ${s.ruined}. {where}. You'd think somebody would have gone back for the silver.`, `My people came from ${s.name}, before ${s.ruined}. It's {where}, what's left of it.`,
          `The road {where} used to go to ${s.name}. Now it just goes.`,
          `You can still find ${s.name} if you know where to look. {where}. I'd not stay the night.`,
        ],
      });
    }

    for (const w of wars) {
      if (w.since > year || w.until <= year) continue;
      const e = ev(w.event);
      const [a, b] = [h.realms[w.attacker]!, h.realms[w.defender]!];
      out.push({
        kind: 'war',
        key: `war${w.event}`,
        cell: -1,
        weight: 1.2,
        realms: [a.id, b.id],
        title: `The war between the ${a.name} and the ${b.name}`,
        because: line(`${describeEvent(e)} That was ${ago(year - w.since)}, and there is no peace yet.`, w.event),
        goals: ['Carry a message through the lines without reading it.', 'Get a supply wagon to the front, whoever is watching the road.', 'Find out where the next blow will fall.'],
        talk: [`${year - w.since < 1 ? 'It has only just begun' : `${year - w.since} ${year - w.since === 1 ? 'year' : 'years'} of it`}, this war between the ${a.name} and the ${b.name}. Careful which side you toast in here.`, `They're paying good coin for strong backs in the war between the ${a.name} and the ${b.name}. Funny how few come back to spend it.`],
      });
    }

    for (const e of h.events) {
      if (e.year > year) break;
      const age = year - e.year;
      if (e.type === 'hero.fell' && age <= 30) {
        const hero = String(e.facts.hero);
        const beast = h.beasts[actor(e, 'beast')]!;
        const dead = beast.died !== null && beast.died <= year;
        out.push({
          kind: 'missing', key: `missing${e.id}`, cell: e.place!.cell, weight: 0.9 * recent(e.year, 25), title: `What became of ${hero}`,
          because: line(describeEvent(e), e.id),
          goals: [`Find ${hero}, or bring something home to bury.`, `Learn what went wrong before the next hero tries.`],
          talk: [`${hero} drank at a table like that one, then went after ${beast.name}. {where}. ${dead ? 'The beast is dead now, but nobody found the hero.' : 'That was the last anyone heard.'}`],
        });
      } else if (e.type === 'succession.disputed' && age <= 40) {
        const id = actor(e, 'claimant');
        const f = h.figures[id]!;
        const realm = h.realms[actor(e, 'realm')]!;
        if ((f.died !== null && f.died <= year) || (realm.fell !== null && realm.fell <= year) || h.realms.some((r) => r.rulers.some((x) => x.figure === id && x.from <= year))) continue;
        out.push({
          kind: 'heir', key: `heir${e.id}`, cell: e.place!.cell, weight: 1.1 * recent(e.year, 40), realms: [realm.id], title: `${f.name}, who would rule`,
          because: line(`${describeEvent(e)} That was ${ago(age)}, and ${f.name} still lives.`, e.id),
          goals: [`Find ${f.name}. Who is paying you matters more than what you find.`, `Carry a letter to ${f.name}, and be able to say you never did.`],
          talk: [`There's those who say ${f.name} should be sitting on that throne. I'm not one of them. Not this loudly.`],
        });
      } else if (e.type === 'settlement.conquered' && age <= 25) {
        const s = h.settlements[e.place!.settlement!]!;
        const now = ownerAt(s, year);
        if (ruinedBy(s, year) || now.event !== e.id || cultures[h.realms[now.realm]!.culture]!.race === raceOf(s)) continue;
        out.push({
          kind: 'occupied', key: `occupied${e.id}`, cell: s.cell, weight: 0.8 * recent(e.year, 20), title: `${s.name} under new masters`,
          because: line(`${describeEvent(e)} That was ${ago(age)}. The town is still ${RACES[raceOf(s)].adjective}; its rulers are not.`, e.id),
          goals: ['Smuggle someone out, or something in.', 'Help the governor find the ringleaders, or help the ringleaders.'],
          talk: [`Folk in ${s.name} haven't forgotten who took the town. {where}. Mind who you ask about it.`],
        });
      } else if (e.type === 'star.fell' && age <= 120 && !((starUsed.get(e.id) ?? Infinity) <= year)) {
        out.push({
          kind: 'star', key: `star${e.id}`, cell: e.place!.cell, weight: 0.8, title: 'The fallen star',
          because: line(`${describeEvent(e)} That was in ${e.year}, and nothing has yet been forged from it.`, e.id),
          goals: ['Bring back enough star-metal for a blade, and find a smith who dares.'],
          talk: [`A star came down {where}, in ${e.year}. There's smiths would sell their mothers for a lump of it.`],
        });
      } else if (e.type === 'famine' && age <= 3 && e.place?.settlement !== undefined && !ruinedBy(h.settlements[e.place.settlement]!, year)) {
        const s = h.settlements[e.place.settlement]!;
        out.push({
          kind: 'hunger', key: `hunger${s.id}`, cell: s.cell, weight: 1.2, title: `Hunger in ${s.name}`,
          because: line(`${describeEvent(e)} That was ${ago(age)}.`, e.id),
          goals: ['Get a grain wagon through, past everyone who would rather have it.', 'Find out who is sitting on a full barn.'],
          talk: [`They're boiling leather in ${s.name}. {where}. A cart of flour would make you a hero, or a target.`],
        });
      }
    }
    cached = { year, list: out };
    return out;
  }

  /** Talk that leads nowhere in particular: old glories, old griefs, and who sits on the throne. */
  function gossip(s: Settlement, year: number): Said[] {
    const out: Said[] = [];
    const add = (kind: string, weight: number, events: number[], ...talk: string[]) => out.push({ kind, weight, events, talk, where: '' });
    const realm = h.realms[ownerAt(s, year).realm]!;
    const reign = realm.rulers.filter((x) => x.from <= year).at(-1);
    if (reign) {
      const f = h.figures[reign.figure]!;
      const name = `${title(realm.government, f.sex)} ${f.name}`;
      const years = year - reign.from;
      if (f.died === null || f.died > year)
        add(
          'ruler', years <= 5 ? 0.9 : 0.4, [reign.event],
          years <= 5 ? `${name} has ${years < 1 ? 'only just come to' : `had ${years} ${years === 1 ? 'year' : 'years'} on`} the throne. Ask me what I think in another ten.` : `${years} years ${name} has ruled the ${realm.name}. I've had chairs that lasted less.`,
        );
    }
    for (const a of h.artifacts) {
      const x = holderAt(a, year);
      if (x?.kind === 'realm' && x.id === realm.id) {
        const seat = h.settlements[realm.capitals.filter((c) => c.year <= year).at(-1)!.settlement]!;
        add('held', 0.5, [x.event], `${cap(a.name)} belongs to the ${realm.name} now. ${seat.id === s.id ? 'They keep it up the hill, behind more locks than you have fingers.' : `They keep it in ${seat.name}, I'm told, and count the visitors twice.`}`);
      }
    }
    for (const e of atTown.get(s.id) ?? []) {
      if (e.year > year) break;
      const age = year - e.year;
      const w = (0.3 + e.importance) * Math.exp(-age / 90);
      if (e.type === 'artifact.made') add('made', w + 0.2, [e.id], `${cap(String(e.facts.artifact))} was made in this very town, by ${e.facts.maker}, in ${e.year}. We don't get tired of saying so.`);
      else if (e.type === 'battle' && e.place?.settlement === s.id) add('battle', w, [e.id], `The ${e.facts.name}, in ${e.year}. Farmers still turn up buckles when they plough.`, `They fought the ${e.facts.name} right outside, in ${e.year}. My family sold beer to both sides.`);
      else if (e.type === 'plague') add('plague', w, [e.id], `We don't whistle that tune here. It's what they sang in ${e.year}, when ${String(e.facts.name).replace(/^The /, 'the ')} came.`);
      else if (e.type === 'settlement.conquered') add('taken', w, [e.id], `This town belonged to the ${e.facts.defender} until ${e.year}. There's a flag in somebody's attic, I'm sure.`);
      else if (e.type === 'beast.raid') add('raid', w, [e.id], `When ${e.facts.beast} came down on us in ${e.year}, ${Number(e.facts.deaths).toLocaleString('en-GB')} died. Every roof you see is newer than that.`);
    }
    for (const b of h.beasts) {
      if (b.died === null || b.died > year || b.slainBy < 0 || year - b.died > 80 || km(b.lair, s.cell) > 400) continue;
      const e = h.events.find((x) => x.type === 'beast.slain' && actor(x, 'beast') === b.id);
      if (e) add('slain', 0.6 * Math.exp(-(year - e.year) / 50) + 0.2, [e.id], `We still drink to ${e.facts.hero}, who killed ${b.name} in ${e.year}. Any excuse, really.`);
    }
    return out;
  }

  /** The loose ends that matter most to a town, nearest and freshest first. */
  function threadsFor(s: Settlement, year: number): { t: Thread; where: string; score: number }[] {
    const realm = ownerAt(s, year).realm;
    const seen = new Set<string>();
    return threads(year)
      .filter((t) => !t.realms || t.realms.includes(realm))
      .map((t) => {
        // A war is wherever the realm is; everything else has a place.
        const d = t.cell < 0 || (t.kind === 'heir') ? 0 : km(s.cell, t.cell);
        return { t, where: t.cell < 0 ? 'close to home' : where(s.cell, t.cell), d, score: t.weight * Math.exp(-d / 220) };
      })
      .filter((x) => x.d <= HOOK_RANGE_KM)
      .sort((a, b) => b.score - a.score || (a.t.key < b.t.key ? -1 : 1))
      .filter((x) => !seen.has(x.t.key) && seen.add(x.t.key));
  }

  function hooks(id: number, year: number, max = 4): Hook[] {
    const s = h.settlements[id]!;
    if (s.founded > year || ruinedBy(s, year)) return [];
    const perKind = new Map<HookKind, number>();
    return threadsFor(s, year)
      .filter(({ t }) => {
        const k = perKind.get(t.kind) ?? 0;
        perKind.set(t.kind, k + 1);
        return k < (t.kind === 'treasure' ? 2 : 1);
      })
      .slice(0, max)
      .map(({ t, where: w }) => ({ kind: t.kind, title: t.title, because: t.because, goal: root.fork('goal', id, t.key).pick(t.goals), where: w, cell: t.cell < 0 ? s.cell : t.cell }));
  }

  // ---- Inns ----

  /** What opened each inn: the first trade, growing into a town, a temple's pilgrims, growing into a city and then a metropolis. */
  function openings(s: Settlement): HistEvent[] {
    const list = atTown.get(s.id) ?? [];
    const grew = (tier: TierName) => list.find((e) => e.type === 'settlement.grew' && e.facts.tier === tier);
    const found = [list.find((e) => e.type === 'trade.established'), grew('town'), list.find((e) => e.type === 'temple.built'), grew('city'), grew('metropolis')];
    return [...new Set(found.filter((e): e is HistEvent => !!e))].sort((a, b) => a.id - b.id);
  }

  function nameInn(s: Settlement, opening: HistEvent, r: Rng, used: Set<string>, usedEvents: Set<number>): { name: string; namedFor: TaleLine } {
    const options: { name: string; line: TaleLine; w: number }[] = [];
    const push = (names: string[], text: string, e: HistEvent, w: number) => {
      const free = names.filter((n) => !used.has(n));
      if (free.length && !usedEvents.has(e.id)) options.push({ name: r.pick(free), line: line(text, e.id), w });
    };
    for (const e of atTown.get(s.id) ?? []) {
      if (e.year > opening.year) break;
      const fade = Math.exp(-(opening.year - e.year) / 60);
      if (e.type === 'artifact.made') {
        const kind = cap(KIND[e.facts.kind as Artifact['kind']]);
        push([`The ${kind} and Anvil`, `The Master\'s ${kind}`], describeEvent(e), e, 2.5 * fade + 0.5);
      } else if (e.type === 'battle' && e.place?.settlement === s.id) push(NAMES.battle!, describeEvent(e), e, 1 * fade);
      else if (e.type === 'trade.established') push(NAMES[e.type]!, describeEvent(e), e, e === opening ? 1.2 : 0.15);
      else if (e.type === 'settlement.grew') push(NAMES[e.type]!, describeEvent(e), e, e === opening ? 0.4 : 0);
      else if (NAMES[e.type]) push(NAMES[e.type]!, describeEvent(e), e, (0.4 + 2 * e.importance) * fade);
    }
    // The ruler on the throne when it opened, if this was the seat.
    const realm = h.realms[ownerAt(s, opening.year).realm]!;
    const seat = realm.capitals.filter((c) => c.year <= opening.year).at(-1)?.settlement === s.id;
    const reign = realm.rulers.filter((x) => x.from <= opening.year).at(-1);
    if (seat && reign) {
      const f = h.figures[reign.figure]!;
      const t = title(realm.government, f.sex);
      push([`The ${t}\'s Head`, `The ${t}\'s Arms`, `The ${t} ${f.name}`], describeEvent(ev(reign.event)), ev(reign.event), 1.6);
    }
    const found = ev(s.foundingEvent);
    for (const [i, reason] of s.reasons.slice(0, 2).entries()) push(SITE_NAMES[reason], `${describeEvent(found)} The name is for ${SITE_WHY[reason]}.`, found, 0.8 - 0.3 * i);
    let x = r.next() * options.reduce((a, o) => a + o.w, 0);
    const chosen = options.find((o) => (x -= o.w) <= 0) ?? options.at(-1) ?? { name: `The ${s.name} House`, line: line(describeEvent(found), found.id), w: 1 };
    used.add(chosen.name);
    usedEvents.add(chosen.line.events[0]!);
    return { name: chosen.name, namedFor: chosen.line };
  }

  /** What an innkeeper would remember of a hard year. */
  function hardship(e: HistEvent): string {
    switch (e.type) {
      case 'beast.raid': return `the day ${e.facts.beast} came`;
      case 'settlement.conquered': return `the day the ${e.facts.attacker} took the town`;
      case 'battle': return `the ${e.facts.name}`;
      case 'famine': return 'the hungry year';
      case 'uprising': return 'the rising';
      case 'civil.war': return 'the civil war';
      case 'plague': case 'earthquake': case 'tsunami': case 'flood': case 'eruption': case 'winter': return e.facts.name ? String(e.facts.name) : '';
      default: return '';
    }
  }

  interface Keeper {
    name: string;
    sex: 'f' | 'm';
    since: number;
    until: number;
    habit: string;
  }
  const rosters = new Map<number, Keeper[][]>();
  /**
   * Everyone who ever kept each inn of a town. Drawn for all of history at once,
   * so a keeper is the same person in every year they are looked at. Nobody
   * shares a name or a habit with a keeper of an older inn in their own time.
   */
  function keepersOf(s: Settlement): Keeper[][] {
    const hit = rosters.get(s.id);
    if (hit) return hit;
    const race = raceOf(s);
    const end = s.ruined ?? h.years;
    // Long-lived peoples keep the bar for longer.
    const long = Math.min(3, Math.max(1, RACES[race].lifespan[0] / 60));
    const out: Keeper[][] = [];
    for (const [slot, opening] of openings(s).entries()) {
      const mine: Keeper[] = [];
      for (let since = opening.year, n = 0; since <= end; n++) {
        const r = root.fork('keeper', s.id, slot, n);
        const until = since + Math.round(r.int(16, 34) * long);
        const rivals = out.flat().filter((k) => k.since < until && k.until > since);
        const sex = r.chance(0.5) ? 'f' : 'm';
        const free = (draw: () => string, key: 'name' | 'habit') => {
          let x = draw();
          for (let i = 0; i < 12 && rivals.some((k) => k[key] === x); i++) x = draw();
          return x;
        };
        mine.push({ name: free(() => personName(race, cultures[s.culture]!.language, sex, r), 'name'), sex, since, until, habit: free(() => r.pick(HABITS), 'habit') });
        since = until;
      }
      out.push(mine);
    }
    rosters.set(s.id, out);
    return out;
  }

  function inns(id: number, year: number): Inn[] {
    const s = h.settlements[id]!;
    if (s.founded > year || ruinedBy(s, year)) return [];
    const race = raceOf(s);
    const popNow = s.population[Math.max(0, Math.min(s.population.length - 1, Math.floor((year - Math.ceil(s.founded / 5) * 5) / 5)))] ?? 0;
    const tier = tierOf(popNow);
    const used = new Set<string>();
    const usedEvents = new Set<number>();
    const coastal = s.reasons.includes('harbour');
    // A town that shrinks keeps only its oldest inns; a hamlet has none.
    const open = openings(s).filter((e) => e.year <= year).slice(0, [0, 1, 3, 4, 5][tier]!);
    const taken = new Set<string>();
    /** Something no other inn in town has yet. */
    const fresh = (options: () => string) => {
      let x = options();
      for (let i = 0; i < 6 && taken.has(x); i++) x = options();
      taken.add(x);
      return x;
    };
    const out = open.map((opening, slot): Inn => {
      const r = root.fork('inn', id, slot);
      const { name, namedFor } = nameInn(s, opening, r, used, usedEvents);
      const quality = Math.max(1, Math.min(4, tier + (r.chance(0.35) ? 1 : 0) - (r.chance(0.3) ? 1 : 0))) as Inn['quality'];
      const keeper = keepersOf(s)[slot]!.filter((x) => x.since <= year).at(-1)!;
      const past = (atTown.get(id) ?? []).filter((e) => e.year >= keeper.since && e.year <= year && hardship(e)).sort((a, b) => b.importance - a.importance || a.id - b.id)[0];
      return {
        id: `${id}.${slot}`,
        name,
        opened: opening.year,
        namedFor,
        keeper: { name: keeper.name, sex: keeper.sex, since: keeper.since, habit: keeper.habit },
        memory: past ? line(`${root.fork('memory', id, slot, keeper.since).pick(['Kept the doors open through', 'Still talks about', 'Does not like to talk about'])} ${hardship(past)}, in ${past.year}.`, past.id) : null,
        quality,
        qualityName: QUALITY[quality],
        price: PRICE[quality],
        fare: `${cap(fresh(() => r.pick(coastal && r.chance(0.5) ? SEA_DISH : (DISH[world.biome[s.cell]! as Biome] ?? ['whatever is in the pot', 'bread and hard cheese']))))}, and ${fresh(() => r.pick(DRINK[race]))}`,
        rumours: [],
      };
    });
    // Deal the talk of the town out over its inns, so no two tell the same story or tell it the same way.
    const talk = root.fork('talk', id, Math.floor(year / 5));
    const said: Said[] = [
      ...threadsFor(s, year).map(({ t, where: w, score }) => ({ kind: t.kind, weight: score, events: t.because.events, talk: t.talk, where: w })),
      ...gossip(s, year),
    ];
    const perKind = new Map<string, number>();
    const deck = said
      .map((x) => ({ x, w: x.weight * talk.range(0.7, 1.3) }))
      .sort((a, b) => b.w - a.w)
      .filter(({ x }) => {
        const k = perKind.get(x.kind) ?? 0;
        perKind.set(x.kind, k + 1);
        return k < (x.kind === 'ruin' || x.kind === 'treasure' ? Math.min(3, x.talk.length + k) : x.talk.length);
      })
      .slice(0, 2 * out.length)
      .map(({ x }) => {
        const start = talk.int(0, x.talk.length - 1);
        const options = x.talk.map((_, i) => (start + i) % x.talk.length);
        const n = options.find((i) => !taken.has(`${x.kind}/${i}`)) ?? start;
        taken.add(`${x.kind}/${n}`);
        const text = x.talk[n]!.replace('{where}', () => (x.where === 'here' ? 'right here' : x.where));
        return line(text.replace(/([.?!] )([a-z])/g, (_, stop: string, c: string) => stop + c.toUpperCase()), ...x.events);
      });
    for (let round = 0; round < 2; round++) for (const inn of out) if (deck.length) inn.rumours.push(deck.shift()!);
    return out;
  }

  // ---- Ruins as dungeons ----

  function dungeon(id: number, year: number): Dungeon | null {
    const s = h.settlements[id]!;
    const end = endOf(s);
    if (!ruinedBy(s, year) || !end) return null;
    const race = raceOf(s);
    const r = root.fork('ruin', id);
    const list = (atTown.get(id) ?? []).filter((e) => e.year <= s.ruined!);
    const peak = Math.max(peakOf(s), Number(end.facts.pop ?? 0));
    const seats = seatsOf(s);
    const seat = seats.at(-1);
    const founding = ev(s.foundingEvent);

    const story = [line(describeEvent(founding), founding.id)];
    for (const [i, x] of seats.entries()) {
      const until = x.to !== null && x.to < s.ruined! ? ` until ${x.to}` : '';
      story.push(line(i === 0 ? `It was the seat of the ${x.realm.name}${until}.` : `From ${x.from} it was the seat of the ${x.realm.name}${until}.`, x.event));
    }
    story.push(line(describeEvent(end), end.id));

    const places: Dungeon['places'] = [];
    const add = (name: string, text: string, ...events: number[]) => places.push({ name, line: line(text, ...events) });
    if (end.type === 'settlement.razed') add('The breach', `Where the ${end.facts.attacker} came through the wall in ${end.year}.`, end.id);
    else {
      const how = String(end.facts.how);
      add(
        { buried: 'The buried street', drowned: 'The tide line', burned: 'The burnt quarter', struck: 'The crater', shaken: 'The great crack', ravaged: 'The torn roof' }[how] ?? 'The worst of it',
        `Where ${String(end.facts.disaster).replace(/^The /, 'the ')} did its worst in ${end.year}.`,
        end.id,
      );
    }
    if (seat) {
      const names = [...new Set(seats.map((x) => `the ${x.realm.name}`))];
      add('The throne hall', `The rulers of ${names.length > 3 ? `${listed(names.slice(0, 2))}, and of ${names.length - 2} realms after them,` : listed(names)} sat here${names.length > 1 ? ' in turn,' : ''}${seats[0]!.from === 0 ? ' from the very first year' : ` from ${seats[0]!.from} on`}.`, ...seats.map((x) => x.event));
    }
    const raised = s.temple[0];
    if (raised) {
      const f = h.faiths[raised.faith]!;
      const last = s.temple.at(-1)!;
      const now = h.faiths[last.faith]!;
      const turned = last.event !== raised.event && now.id !== f.id;
      add(`The temple of ${now.deity}`, `Raised in ${raised.year} to ${f.deity}, god of ${f.domain}.${turned ? ` It has belonged to ${now.name} since ${last.year}.` : ''} The altar may still expect something.`, raised.event, ...(turned ? [last.event] : []));
    }
    for (const e of list.filter((x) => x.type === 'artifact.made').slice(0, 2)) add(`The workshop of ${e.facts.maker}`, `Where ${e.facts.artifact} was made in ${e.year}.`, e.id);
    const dead = list.filter((e) => (e.type === 'famine' || e.type === 'beast.raid' || e.type === 'plague') && Number(e.facts.deaths) >= 50).sort((a, b) => Number(b.facts.deaths) - Number(a.facts.deaths) || a.id - b.id)[0];
    if (dead)
      add(
        dead.type === 'plague' ? 'The plague pits' : dead.type === 'famine' ? 'The hunger graves' : 'The long graves',
        dead.type === 'plague' ? `For those who died of ${String(dead.facts.name).replace(/^The /, 'the ')} in ${dead.year}.` : dead.type === 'famine' ? `For the ${Number(dead.facts.deaths).toLocaleString('en-GB')} who starved in ${dead.year}.` : `For the ${Number(dead.facts.deaths).toLocaleString('en-GB')} killed by ${dead.facts.beast} in ${dead.year}.`,
        dead.id,
      );
    const lastInns = s.ruined! > s.founded ? inns(id, s.ruined! - 1) : [];
    if (lastInns.length) {
      const inn = r.pick(lastInns);
      add(`The cellars of ${inn.name}`, `An inn from ${inn.opened} until the end, named for this: ${inn.namedFor.text}`, ...inn.namedFor.events);
    }
    const ore = String(founding.facts.ore ?? '') || DEPOSIT_NAMES[world.resources.deposit[s.cell]! as Deposit];
    for (const reason of s.reasons) {
      const spot: Partial<Record<SiteFactor, [string, string]>> = {
        ore: ['The old workings', `The town was built for ${ore ? `its ${ore}` : 'what lay under the hill'}, and the shafts go down a long way.`],
        harbour: ['The quays', 'The harbour is why the town was here. Boats can still land, at the right tide.'],
        defensible: ['The keep on the height', 'The founders chose the spot because it was easy to defend. It still is.'],
        ford: ['The river gate', 'The town grew at the ford, and the oldest cellars open on the river.'],
        water: ['The deep well', 'Fresh water brought the founders here. The well is the quickest way down.'],
        farmland: ['The granaries', 'Good farmland fed the town, and its barns were built to last.'],
        timber: ['The timber yard', 'The founders came for the woods. The woods have come back.'],
      };
      if (spot[reason] && places.length < 6) add(...spot[reason]!, founding.id);
    }

    const treasures: Dungeon['treasures'] = [];
    const taken: TaleLine[] = [];
    const beast = h.beasts.find((b) => b.lair === s.cell && b.arrived >= s.ruined! && b.arrived <= year && (b.died === null || b.died > year));
    for (const a of h.artifacts) {
      a.holders.forEach((x, i) => {
        // Under the stones, on the battlefield outside, or in the hoard of whatever lairs here.
        const here = x.kind === 'ruin' ? x.id === id : x.kind === 'field' ? x.id === s.cell : x.kind !== 'realm' && h.beasts[x.id]!.lair === s.cell;
        if (!here || x.year > year) return;
        const next = a.holders[i + 1];
        if (next && next.year <= year) {
          const e = ev(next.event);
          if (next.kind === 'realm' && next.year >= s.ruined!) taken.push(line(describeEvent(e), e.id));
          return;
        }
        const what = `${cap(a.name)}, ${an(KIND[a.kind])},`;
        const text =
          x.kind === 'field' ? `${what} was lost on the battlefield here in ${x.year} and never found.` : x.kind === 'ruin' ? `${what} has been here since ${x.year}.` : `${what} has been in the hoard of ${h.beasts[x.id]!.name} since ${x.year}.`;
        treasures.push({ artifact: a.id, line: line(text, x.event, a.event) });
      });
    }
    const age = year - s.ruined!;
    const how = end.type === 'settlement.razed' ? 'razed' : String(end.facts.how);
    const tenants = r.pick(age > 80 && r.chance(0.6) ? TENANTS.old! : (TENANTS[how] ?? TENANTS.old!));
    const size = Math.max(1, Math.min(3, Math.max(0, tierOf(peak) - Tier.Village) + (seat || RACES[race].delver ? 1 : 0) + (peak > 0 && tierOf(peak) < Tier.Town && !seat ? 0 : 1))) as Dungeon['size'];

    let nearest: Dungeon['nearest'] = null;
    let bd = Infinity;
    for (const t of h.settlements) {
      if (t.founded > year || ruinedBy(t, year)) continue;
      const d = km(t.cell, s.cell);
      if (d < bd) {
        bd = d;
        nearest = { settlement: t.id, where: where(t.cell, s.cell) };
      }
    }
    return {
      story,
      look: LOOK[race],
      places: places.slice(0, 7),
      treasures,
      taken,
      master: beast ? { beast: beast.id, line: line(describeEvent(ev(beast.event)), beast.event) } : null,
      tenants,
      size,
      sizeName: DEPTH[size],
      nearest,
    };
  }

  return { inns, hooks, dungeon };
}
