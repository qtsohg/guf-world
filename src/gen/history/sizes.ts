/**
 * How big a settlement is (DESIGN.md §4.9 Sizes).
 *
 * The land feeds a district: the settlement and the farms and villages around
 * it. How many of those people live in the settlement itself depends on its
 * place in the realm, so a realm has one great city, a few lesser ones, some
 * market towns and many villages. The rule for the cities follows S. John
 * Ross, "Medieval Demographics Made Easy".
 */

/** The fewest people of each size tier. */
export const TIERS = [0, 150, 1000, 6000, 25_000] as const;
export const TIER_NAMES = ['hamlet', 'village', 'town', 'city', 'metropolis'] as const;
export type TierName = (typeof TIER_NAMES)[number];
export const Tier = { Hamlet: 0, Village: 1, Town: 2, City: 3, Metropolis: 4 } as const;

export function tierOf(pop: number): number {
  let t = TIERS.length - 1;
  while (t > 0 && pop < TIERS[t]!) t--;
  return t;
}

/** Fewest people a living settlement can have. */
export const SMALLEST = 20;

/** Country people for each of the district's folk, once its land is settled. About 5 to a km². */
const COUNTRY = 12;

/** The people on the farms and in the unnamed villages of a district. New land is mostly still wild. */
export const countryside = (folk: number, capacity: number) => COUNTRY * folk * Math.min(1, folk / capacity);

/** Where the realm's settlements fall, biggest first, below its cities: [share of them, people]. */
const LADDER: [number, number][] = [
  [0, 5500], // The biggest town, just short of a city.
  [0.22, TIERS[Tier.Town]],
  [0.88, TIERS[Tier.Village]],
  [1, 45],
];

function ladder(share: number): number {
  for (let i = 1; i < LADDER.length; i++) {
    const [x1, y1] = LADDER[i]!;
    const [x0, y0] = LADDER[i - 1]!;
    if (share <= x1) return y0 * Math.pow(y1 / y0, (share - x0) / (x1 - x0));
  }
  return LADDER[LADDER.length - 1]![1];
}

/**
 * The size each settlement of a realm is heading for, biggest first, given how
 * many people live in its countryside. The greatest holds 15 times the square
 * root of the people, the next half as many, and each after that a quarter
 * less, down to the smallest city; the rest are towns, villages and hamlets.
 */
export function realmSizes(count: number, people: number): number[] {
  const out: number[] = [];
  let next = Math.min(150_000, 15 * Math.sqrt(people), 0.25 * people);
  while (out.length < count && next >= TIERS[Tier.City]) {
    out.push(next);
    next *= out.length === 1 ? 0.5 : 0.75;
  }
  const cities = out.length;
  // No town outgrows its place behind the cities, however few towns there are.
  for (let i = cities; i < count; i++) out.push(Math.max(SMALLEST, Math.min(next, ladder((i - cities) / (count - cities)))));
  return out;
}
