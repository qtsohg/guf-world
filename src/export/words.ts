import type { RealmPage, SettlementState, WorldApi } from '../gen/api';

/** Small helpers the exports share. */
export const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
export const num = (n: number) => n.toLocaleString('en-GB');
export const listed = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

/** "Seat of the Kingdom of X", "a town of the Kingdom of X", "a ruin". */
export function standing(api: WorldApi, s: SettlementState): string {
  const realm = api.realms()[s.realm]!.name;
  if (s.tier === 'ruin') return `a ruin, last held by the ${realm}`;
  return s.capital ? `seat of the ${realm}` : `a ${s.tier} of the ${realm}`;
}

const PLURAL = { hamlet: 'hamlets', village: 'villages', town: 'towns', city: 'cities', metropolis: 'metropolises' } as const;

/** "1 metropolis, 3 cities, 24 towns and 90 villages". */
export const tierCounts = (page: RealmPage) => listed(page.tiers.map((t) => `${num(t.count)} ${t.count === 1 ? t.tier : PLURAL[t.tier]}`));

/** A big number of people as a chronicler would give it: nobody counted every head in the country. */
export const roughly = (n: number) => {
  const step = n >= 1_000_000 ? 100_000 : n >= 100_000 ? 10_000 : n >= 10_000 ? 1000 : n >= 1000 ? 100 : n >= 100 ? 10 : 1;
  return num(Math.round(n / step) * step);
};

/** "Katrina" as a file name: only what every system accepts. */
export const fileName = (api: WorldApi, ending: string) => {
  const base = `${api.seed}${api.settings.historySeed ? ` ${api.settings.historySeed}` : ''}`.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return `guf-world-${base || 'world'}${ending}`;
};
