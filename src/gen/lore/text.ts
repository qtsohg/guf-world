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
  grudge: () => 'over an old grudge from the last war',
  border: (about) => (about ? `in a dispute over ${about} on the border` : 'in a border dispute'),
  famine: () => 'hungry for land after famine',
  ambition: () => 'out of plain ambition',
};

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
      return `At the ${s('name')} the ${s('attacker')} ${won ? 'defeated' : 'were thrown back by'} the ${s('defender')} (${n('attackerLosses')} and ${n('defenderLosses')} fell).`;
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
  }
}
