import { RACE_IDS, type RaceId } from '../gen/peoples/races';
import { DEFAULT_MIGHT, DEFAULT_RACE_WEIGHTS, DEFAULT_SETTINGS, normaliseSettings, type Settings } from '../gen/settings';

/** Share link: seed, settings and the viewed year live in the URL hash (DESIGN.md §7). */
export interface UrlState {
  settings: Settings;
  /** The generator version that made the world: another one may tell another history. */
  version: string | null;
  /** The library's name for a world that came from a file. */
  file: string | null;
  year: number | null;
  town: number | null;
  region: number | null;
  realm: number | null;
  figure: number | null;
  beast: number | null;
  artifact: number | null;
  /** An event's page, and an age's. */
  event: number | null;
  age: number | null;
  /** The History page is open. */
  book: boolean;
  style: 'atlas' | 'political' | 'debug';
  /** Debug layer, when the style is debug. */
  layer: string;
}

export function stateFromHash(hash: string): UrlState {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const num = (k: string) => {
    const v = p.get(k);
    return v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null;
  };
  return {
    settings: normaliseSettings({
      seed: p.get('seed') ?? DEFAULT_SETTINGS.seed,
      historySeed: p.get('history') ?? '',
      cells: num('cells') ?? DEFAULT_SETTINGS.cells,
      disasters: (p.get('disasters') ?? DEFAULT_SETTINGS.disasters) as Settings['disasters'],
      historyYears: num('years') ?? DEFAULT_SETTINGS.historyYears,
      races: parseRaces(p.get('races') ?? '', DEFAULT_RACE_WEIGHTS),
      might: parseRaces(p.get('might') ?? '', DEFAULT_MIGHT),
      empires: (p.get('empires') ?? DEFAULT_SETTINGS.empires) as Settings['empires'],
      fading: p.get('fading') === '1',
    }),
    version: p.get('v') || null,
    file: p.get('file') || null,
    year: num('year'),
    town: num('town'),
    region: num('region'),
    realm: num('realm'),
    figure: num('figure'),
    beast: num('beast'),
    artifact: num('artifact'),
    event: num('event'),
    age: num('age'),
    book: p.get('page') === 'history',
    layer: p.get('layer') ?? '',
    style: p.get('style') === 'political' || p.get('style') === 'debug' ? (p.get('style') as 'political' | 'debug') : 'atlas',
  };
}

export function hashFromState(s: UrlState): string {
  const p = new URLSearchParams({ seed: s.settings.seed });
  if (s.settings.historySeed) p.set('history', s.settings.historySeed);
  if (s.settings.cells !== DEFAULT_SETTINGS.cells) p.set('cells', String(s.settings.cells));
  if (s.settings.disasters !== DEFAULT_SETTINGS.disasters) p.set('disasters', s.settings.disasters);
  if (s.settings.historyYears !== DEFAULT_SETTINGS.historyYears) p.set('years', String(s.settings.historyYears));
  const races = listRaces(s.settings.races, DEFAULT_RACE_WEIGHTS);
  if (races) p.set('races', races);
  const might = listRaces(s.settings.might, DEFAULT_MIGHT);
  if (might) p.set('might', might);
  if (s.settings.empires !== DEFAULT_SETTINGS.empires) p.set('empires', s.settings.empires);
  if (s.settings.fading) p.set('fading', '1');
  if (s.version) p.set('v', s.version);
  if (s.file) p.set('file', s.file);
  if (s.year !== null) p.set('year', String(s.year));
  if (s.town !== null) p.set('town', String(s.town));
  if (s.region !== null) p.set('region', String(s.region));
  if (s.realm !== null) p.set('realm', String(s.realm));
  if (s.figure !== null) p.set('figure', String(s.figure));
  if (s.beast !== null) p.set('beast', String(s.beast));
  if (s.artifact !== null) p.set('artifact', String(s.artifact));
  if (s.event !== null) p.set('event', String(s.event));
  if (s.age !== null) p.set('age', String(s.age));
  if (s.book) p.set('page', 'history');
  if (s.style !== 'atlas') p.set('style', s.style);
  if (s.style === 'debug' && s.layer) p.set('layer', s.layer);
  return `#${p.toString()}`;
}

/** "dwarf3,gnome2,kobold1": only the peoples that differ from the defaults. */
const listRaces = (v: Record<RaceId, number>, defaults: Record<RaceId, number>) =>
  RACE_IDS.filter((r) => v[r] !== defaults[r])
    .map((r) => `${r}${v[r]}`)
    .join(',');

function parseRaces(v: string, defaults: Record<RaceId, number>): Record<RaceId, number> {
  const out = { ...defaults };
  for (const part of v.split(',')) {
    const m = /^([a-z]+)([0-9.]+)$/.exec(part.trim());
    if (m && (RACE_IDS as string[]).includes(m[1]!)) out[m[1] as RaceId] = Number(m[2]);
  }
  return out;
}
