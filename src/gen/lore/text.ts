import type { HistEvent } from '../history/types';
import { RACES, type RaceId, type SiteFactor } from '../peoples/races';

/**
 * Event prose: one template per event type for M1 (variety comes in M5).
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

const HOMELAND: Record<RaceId, string> = {
  human: 'on the open lowlands they favour',
  dwarf: 'in the high stone they love',
  elf: 'deep in the old woods',
};

const WAR_REASON: Record<string, (about: string) => string> = {
  // Older worlds (before generator 0.5) still carry this reason.
  grudge: () => 'over an old grudge from the last war',
  revenge: (about) => `to avenge the fall of ${about}`,
  reclaim: (about) => `to take back ${about}`,
  border: (about) => (about ? `in a dispute over ${about} on the border` : 'in a border dispute'),
  famine: () => 'hungry for land after famine',
  succession: (about) => `to put down ${about}, who claimed the crown`,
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
  claimant: 'was proclaimed ruler by the rebels',
};

const DEATH: Record<string, string> = {
  age: 'died of old age',
  battle: 'fell in battle',
  murder: 'was murdered',
  deposed: 'lost the throne when the realm fell',
  plague: 'died of the plague',
  disaster: 'perished in the disaster',
};

const DESTROYED: Record<string, string> = {
  buried: 'was buried under ash and fire by',
  drowned: 'was swept into the sea by',
  burned: 'burned to the ground in',
  struck: 'was blotted out by',
  shaken: 'was shaken to rubble by',
};

const up = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

function pullText(factor: string, race: RaceId | '', ore = ''): string {
  if (factor === 'homeland' && race) return HOMELAND[race];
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
      return `Famine struck ${s('name')}; ${n('deaths')} died.`;
    case 'war.declared':
      return `The ${s('attacker')} declared war on the ${s('defender')}, ${(WAR_REASON[s('reason')] ?? WAR_REASON.ambition!)(s('about'))}.`;
    case 'battle': {
      const won = s('victor') === 'attacker';
      const led = s('general') ? `, led by ${s('general')}` : '';
      return won
        ? `At the ${s('name')} the ${s('attacker')}${led}${led ? ',' : ''} defeated the ${s('defender')} (${n('attackerLosses')} and ${n('defenderLosses')} fell).`
        : `At the ${s('name')} the ${s('attacker')} were thrown back by the ${s('defender')}${led} (${n('attackerLosses')} and ${n('defenderLosses')} fell).`;
    }
    case 'settlement.conquered':
      return `The ${s('attacker')} took ${s('name')} from the ${s('defender')}.`;
    case 'settlement.razed':
      return `The ${s('attacker')} razed ${s('name')} to the ground; it is a ruin to this day.`;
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
    case 'capital.moved':
      return `With ${s('from')} lost, the ${s('realm')} moved its seat to ${s('to')}.`;
  }
}
