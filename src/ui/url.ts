import { DEFAULT_SETTINGS, normaliseSettings, type Settings } from '../gen/settings';

/** Share link: seed, settings and the viewed year live in the URL hash (DESIGN.md §7). */
export interface UrlState {
  settings: Settings;
  year: number | null;
  town: number | null;
  region: number | null;
  realm: number | null;
  figure: number | null;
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
    }),
    year: num('year'),
    town: num('town'),
    region: num('region'),
    realm: num('realm'),
    figure: num('figure'),
    layer: p.get('layer') ?? '',
    style: p.get('style') === 'political' || p.get('style') === 'debug' ? (p.get('style') as 'political' | 'debug') : 'atlas',
  };
}

export function hashFromState(s: UrlState): string {
  const p = new URLSearchParams({ seed: s.settings.seed });
  if (s.settings.historySeed) p.set('history', s.settings.historySeed);
  if (s.settings.cells !== DEFAULT_SETTINGS.cells) p.set('cells', String(s.settings.cells));
  if (s.year !== null) p.set('year', String(s.year));
  if (s.town !== null) p.set('town', String(s.town));
  if (s.region !== null) p.set('region', String(s.region));
  if (s.realm !== null) p.set('realm', String(s.realm));
  if (s.figure !== null) p.set('figure', String(s.figure));
  if (s.style !== 'atlas') p.set('style', s.style);
  if (s.style === 'debug' && s.layer) p.set('layer', s.layer);
  return `#${p.toString()}`;
}
