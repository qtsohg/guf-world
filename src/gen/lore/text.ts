import type { HistEvent } from '../history/types';
import { RACES, type RaceId, type SiteFactor } from '../peoples/races';

/**
 * Event prose: a sentence per event, with a few wordings for the common kinds.
 * Text is built only from the event's own facts, so every sentence has an
 * event behind it.
 */
const PULL: Record<SiteFactor, string> = {
  water: 'beside fresh water',
  ford: 'at a ford on the river',
  harbour: 'at a sheltered harbour',
  farmland: 'amid good farmland',
  timber: 'on the edge of rich woodland',
  ore: 'near veins of ore in the hills',
  defensible: 'on a height that was easy to defend',
  homeland: 'in country that felt like home',
};

const WAR_REASON: Record<string, (about: string) => string> = {
  // Older worlds (before generator 0.5) still carry this reason.
  grudge: () => 'over an old grudge from the last war',
  revenge: (about) => `to avenge the fall of ${about}`,
  reclaim: (about) => `to take back ${about}`,
  border: (about) => (about ? `in a dispute over ${about} on the border` : 'in a border dispute'),
  famine: () => 'hungry for land after famine',
  succession: (about) => `to put down ${about}, who claimed the crown`,
  uprising: (about) => `to put down the rising led by ${about}`,
  weakness: (about) => `seeing its walls at ${about} thrown down by the earthquake`,
  ambition: (about) => (about ? `because ${about} hungered for land and glory` : 'out of plain ambition'),
};

const HOW_CROWNED: Record<string, string> = {
  founder: 'led the founders and took the throne',
  heir: 'inherited the throne',
  regency: 'inherited the throne as a child, with a regent ruling in their name',
  clan: 'was raised to the throne by the ruling clan',
  elected: 'was chosen by the great houses',
  council: 'was elected First Speaker by the council',
  warband: 'fought their way to the chief\'s seat',
  elders: 'was raised to lead the elders',
  claimant: 'was proclaimed ruler by the rebels',
  uprising: 'led the rising and took the throne',
};

const DEATH: Record<string, string> = {
  age: 'died of old age',
  battle: 'fell in battle',
  murder: 'was murdered',
  deposed: 'lost the throne when the realm fell',
  plague: 'died of the plague',
  disaster: 'perished in the disaster',
  beast: 'was slain by a beast',
  slain: 'was slain',
};

const DESTROYED: Record<string, string> = {
  buried: 'was buried under ash and fire by',
  drowned: 'was swept into the sea by',
  burned: 'burned to the ground in',
  struck: 'was blotted out by',
  ravaged: 'was laid waste by',
  shaken: 'was shaken to rubble by',
};

const BEAST_A: Record<string, string> = { dragon: 'a dragon', giant: 'a giant', troll: 'a troll', hydra: 'a hydra', lich: 'a lich' };
const KIND_A: Record<string, string> = {
  sword: 'a sword', axe: 'an axe', hammer: 'a war-hammer', spear: 'a spear', shield: 'a shield', helm: 'a helm',
  crown: 'a crown', ring: 'a ring', amulet: 'an amulet', staff: 'a staff', horn: 'a horn',
};

const up = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

function pullText(factor: string, race: RaceId | '', ore = ''): string {
  if (factor === 'homeland' && race) return RACES[race].homeland;
  if (factor === 'ore' && ore) return ore === 'salt' ? 'beside rich beds of salt' : ore === 'gems' ? 'near seams of gemstones' : ore === 'coal' ? 'over seams of coal' : `near veins of ${ore}`;
  return PULL[factor as SiteFactor] ?? '';
}

function joinReasons(a: string, b: string): string {
  return a && b ? `${a} and ${b}` : a || b;
}

/** One sentence for an event. */
export function describeEvent(e: HistEvent): string {
  const race = String(e.facts.race ?? '') as RaceId | '';
  const f = e.facts;
  const s = (k: string) => String(f[k] ?? '');
  const n = (k: string) => Number(f[k] ?? 0).toLocaleString('en-GB');
  // The same event always reads the same way; two of a kind need not.
  const vary = (...options: string[]) => options[(Math.imul(e.id + 1, 0x9e3779b1) >>> 16) % options.length]!;
  switch (e.type) {
    case 'realm.founded':
      return `The ${RACES[s('race') as RaceId]?.plural ?? 'founders'} founded the ${s('realm')}, with ${s('capital')} as its seat.`;
    case 'settlement.founded': {
      const where = joinReasons(pullText(s('reason1'), race, s('ore')), pullText(s('reason2'), race, s('ore')));
      const who =
        s('push') === 'arrival'
          ? `the first ${race ? RACES[race].plural : 'settlers'} to come to these lands`
          : s('push') === 'colony'
            ? `colonists who sailed ${n('seaKm')} km from ${s('origin')}`
            : s('push') === 'famine'
            ? `settlers from ${s('origin')} fleeing famine`
            : s('push') === 'refugees'
              ? `survivors of ${s('fled')}, which had been razed`
              : `settlers from ${s('origin')}, which had run out of room`;
      return `${s('name')} was founded by ${who}, ${where}.`;
    }
    case 'settlement.grew':
      return `${s('name')} grew into a ${s('tier')} of about ${n('pop')} people.`;
    case 'trade.established':
      return `${s('a')} and ${s('b')} began to trade.`;
    case 'drought':
      return `A drought gripped the land for ${n('radiusKm')} km around.`;
    case 'famine':
      // `country`: the dead are counted in the farms and villages around, too.
      if (Number(f.country)) return vary(`Famine struck ${s('name')} and the country round it; ${n('deaths')} died.`, `Hunger came to ${s('name')} and its villages, and ${n('deaths')} died of it.`, `The harvest failed around ${s('name')}; ${n('deaths')} starved.`);
      return vary(`Famine struck ${s('name')}; ${n('deaths')} died.`, `Hunger came to ${s('name')}, and ${n('deaths')} died of it.`, `The stores ran out in ${s('name')}; ${n('deaths')} starved.`);
    case 'war.declared': {
      const why = (WAR_REASON[s('reason')] ?? WAR_REASON.ambition!)(s('about'));
      return vary(`The ${s('attacker')} declared war on the ${s('defender')}, ${why}.`, `The ${s('attacker')} went to war with the ${s('defender')}, ${why}.`, `The ${s('attacker')} marched on the ${s('defender')}, ${why}.`);
    }
    case 'battle': {
      const won = s('victor') === 'attacker';
      const led = s('general') ? `, led by ${s('general')}` : '';
      return won
        ? `At the ${s('name')} the ${s('attacker')}${led}${led ? ',' : ''} defeated the ${s('defender')} (${n('attackerLosses')} and ${n('defenderLosses')} fell).`
        : `At the ${s('name')} the ${s('attacker')} were thrown back by the ${s('defender')}${led} (${n('attackerLosses')} and ${n('defenderLosses')} fell).`;
    }
    case 'settlement.conquered':
      return vary(`The ${s('attacker')} took ${s('name')} from the ${s('defender')}.`, `${s('name')} fell to the ${s('attacker')}, and the ${s('defender')} lost it.`, `The ${s('defender')} lost ${s('name')} to the ${s('attacker')}.`);
    case 'settlement.razed':
      return vary(`The ${s('attacker')} razed ${s('name')} to the ground; it is a ruin to this day.`, `The ${s('attacker')} tore ${s('name')} down and left it empty; it was never rebuilt.`, `${s('name')} was razed by the ${s('attacker')}; only its ruins remain.`);
    case 'peace':
      return Number(f.gains) > 0
        ? `After ${n('years')} years of war, the ${s('defender')} made peace with the ${s('attacker')}, who kept what they had taken.`
        : `After ${n('years')} years of war, the ${s('attacker')} and the ${s('defender')} made peace with nothing gained.`;
    case 'realm.fell':
      return `The ${s('realm')} fell; none of its towns remained in its hands.`;
    case 'ruler.crowned':
      return `${s('ruler')} ${HOW_CROWNED[s('how')] ?? 'took the throne'} of the ${s('realm')}${s('predecessor') && s('how') !== 'founder' ? `, after ${s('predecessor')}` : ''}.`;
    case 'ruler.died':
      return `${s('ruler')} of the ${s('realm')} ${DEATH[s('cause')] ?? 'died'}, aged ${n('age')}, after ${n('reigned')} years on the throne.`;
    case 'figure.died':
      return `${s('figure')}${s('role') === 'general' ? `, who led the armies of the ${s('realm')},` : s('role') === 'claimant' ? `, who once claimed the crown of the ${s('realm')},` : s('realm') ? ` of the ${s('realm')}` : ''} ${DEATH[s('cause')] ?? 'died'}, aged ${n('age')}.`;
    case 'succession.disputed':
      return `${s('claimant')} disputed ${s('heir')}'s right to rule the ${s('realm')}.`;
    case 'civil.war':
      return `Civil war split the ${s('realm')}: ${s('claimant')} took ${n('towns')} towns and ruled them from ${s('seat')} as the ${s('rebel')}.`;
    case 'uprising':
      return `After ${n('years')} ${Number(f.years) === 1 ? 'year' : 'years'} under the ${s('realm')}, the ${RACES[s('race') as RaceId]?.plural ?? 'people'} of ${s('seat')} rose under ${s('leader')}: ${n('towns')} towns threw off its rule as the ${s('rebel')}.`;
    case 'alliance.formed':
      return `${s('rulerA')} of the ${s('a')} and ${s('rulerB')} of the ${s('b')} swore an alliance against the ${s('foe')}.`;
    case 'alliance.ended':
      return `The alliance between the ${s('a')} and the ${s('b')} came to an end.`;
    case 'war.joined':
      return `Honouring their alliance, the ${s('ally')} joined the war against the ${s('attacker')}.`;
    case 'eruption': {
      const towns = Number(f.towns);
      const buried = Number(f.buried);
      const hit = towns
        ? `${buried ? `, burying ${n('buried')} ${buried === 1 ? 'town' : 'towns'}` : ''}; ash fell on ${n('towns')} ${towns === 1 ? 'town' : 'towns'} and the harvests failed`
        : ' over empty land';
      return `${s('mountain')} woke in fire${hit}. It is remembered as ${s('name')}.`;
    }
    case 'earthquake':
      return `The earth shook under ${n('towns')} ${Number(f.towns) === 1 ? 'town' : 'towns'}; walls fell and ${n('deaths')} died. It is remembered as ${s('name')}.`;
    case 'tsunami':
      return `A great wave rose from the deep and struck ${n('towns')} ${Number(f.towns) === 1 ? 'port' : 'ports'}; ${n('deaths')} drowned. It is remembered as ${s('name')}.`;
    case 'flood':
      return `The river burst its banks and drowned the fields of ${n('towns')} ${Number(f.towns) === 1 ? 'town' : 'towns'}. It is remembered as ${s('name')}.`;
    case 'plague':
      return `${up(s('name'))} broke out in ${s('origin')} and spread along the trade roads to ${n('towns')} ${Number(f.towns) === 1 ? 'town' : 'towns'}; ${n('deaths')} died.`;
    case 'wildfire':
      return `Fire swept the dry woods near ${s('near')}. It is remembered as ${s('name')}.`;
    case 'winter':
      return `A winter so hard that snow lay into summer left ${n('towns')} towns hungry. It is remembered as ${s('name')}.`;
    case 'star.fell':
      return s('near')
        ? `A star fell from the sky ${Number(f.km) < 30 ? `upon ${s('near')}` : `${n('km')} km from ${s('near')}`}, leaving a crater; smiths still seek its star-metal.`
        : 'A star fell from the sky, leaving a crater; smiths still seek its star-metal.';
    case 'settlement.destroyed':
      return `${s('name')} ${DESTROYED[s('how')] ?? 'was destroyed by'} ${s('disaster')}; it is a ruin to this day.`;
    case 'beast.arrived':
      if (s('kind') === 'lich') return `${s('villain')}, a sorcerer who sought to cheat death, rose as a lich in the ruins of ${s('ruin')}: ${s('beast')}.`;
      return `${s('beast')}${s('beast').toLowerCase().includes(s('kind')) ? '' : `, ${BEAST_A[s('kind')] ?? 'a beast'},`} made a lair ${Number(f.km) < 20 ? `by ${s('near')}` : `${n('km')} km from ${s('near')}`}.`;
    case 'beast.raid':
      return `${s('beast')} fell upon ${s('name')}; ${n('deaths')} died.`;
    case 'beast.slain':
      return `${s('hero')} of the ${s('realm')} slew ${s('beast')}${Number(f.treasures) ? ` and won back ${n('treasures')} ${Number(f.treasures) === 1 ? 'treasure' : 'treasures'} from its hoard` : ''}.`;
    case 'beast.died':
      return `${s('beast')} died in its lair, old and unslain${Number(f.treasures) ? `; its hoard of ${n('treasures')} ${Number(f.treasures) === 1 ? 'treasure lies' : 'treasures lie'} there still` : ''}.`;
    case 'hero.fell':
      return `${s('hero')} of the ${s('realm')} set out to slay ${s('beast')}, and never came back.`;
    case 'artifact.made':
      return `${s('maker')}, a master of ${s('town')}, made ${s('artifact')}${s('artifact').toLowerCase().includes(s('kind')) ? '' : `, ${KIND_A[s('kind')] ?? 'a treasure'}`}${Number(f.starMetal) ? ' of star-metal from the fallen star' : ''}, for the ${s('realm')}.`;
    case 'artifact.taken':
      return `${up(s('artifact'))} was carried off from ${s('town')} by ${/^[A-Z]/.test(s('taker')) && !s('taker').includes(' of ') ? s('taker') : `the ${s('taker')}`}.`;
    case 'artifact.lost':
      return s('how') === 'battle'
        ? `${up(s('artifact'))} was lost on the field at the ${s('place')}, where its bearer fell.`
        : `${up(s('artifact'))} was lost in the ruins of ${s('place')}.`;
    case 'artifact.found':
      return s('hero')
        ? `${s('hero')} brought ${s('artifact')} out of ${s('place')} for the ${s('finder')}.`
        : `The ${s('finder')} recovered ${s('artifact')} from ${s('place')}.`;
    case 'faith.founded':
      return `The ${RACES[s('race') as RaceId]?.plural ?? 'people'} worshipped ${s('deity')}, god of ${s('domain')}: ${s('faith')}.`;
    case 'temple.built':
      return Number(f.rededicated)
        ? `${s('name')} turned to ${s('faith')}${s('from') ? `, brought by traders from ${s('from')}` : ''}.`
        : `${s('name')} raised a temple to ${s('deity')}${s('from') ? `, whose faith came with traders from ${s('from')}` : ''}.`;
    case 'faith.schism':
      return `Around ${s('seat')}, ${n('temples')} temples broke with ${s('parent')} and founded ${s('faith')}.`;
    case 'capital.moved':
      return `With ${s('from')} lost, the ${s('realm')} moved its seat to ${s('to')}.`;
  }
}
