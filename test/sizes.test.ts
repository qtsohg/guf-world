import { describe, expect, it } from 'vitest';
import { worldApi } from '../src/gen/api';
import { TIERS, Tier, countryside, realmSizes, tierOf } from '../src/gen/history/sizes';
import { generateWorld } from '../src/gen/pipeline';

describe('realmSizes', () => {
  it('gives a large realm one metropolis, a few cities and mostly villages', () => {
    const sizes = realmSizes(150, 6_000_000);
    const count = (t: number) => sizes.filter((x) => tierOf(x) === t).length;
    expect(count(Tier.Metropolis)).toBe(1);
    expect(count(Tier.City)).toBeGreaterThan(2);
    expect(count(Tier.Town)).toBeLessThan(count(Tier.Village) / 2);
    expect(sizes).toHaveLength(150);
    for (let i = 1; i < sizes.length; i++) expect(sizes[i]!).toBeLessThanOrEqual(sizes[i - 1]!);
  });

  it('gives a tiny realm no city', () => {
    expect(tierOf(realmSizes(2, 5000)[0]!)).toBe(Tier.Town);
    expect(realmSizes(0, 0)).toEqual([]);
    for (const x of realmSizes(3, 0)) expect(x).toBeGreaterThan(0);
  });

  it('leaves new land mostly wild', () => {
    expect(countryside(400, 4000)).toBeLessThan(countryside(4000, 4000) / 50);
  });

  it('names the tiers at their edges', () => {
    expect(TIERS.map((n) => tierOf(n))).toEqual([0, 1, 2, 3, 4]);
    expect(TIERS.slice(1).map((n) => tierOf(n - 1))).toEqual([0, 1, 2, 3]);
  });
});

describe('a default world at year 300', () => {
  const api = worldApi(generateWorld({ seed: '7' }));
  const living = api.settlementsAt(299).filter((s) => s.tier !== 'ruin');
  const share = (...tiers: string[]) => living.filter((s) => tiers.includes(s.tier)).length / living.length;

  it('has more villages than towns and more towns than cities', () => {
    expect(share('village', 'hamlet')).toBeGreaterThan(0.6);
    expect(share('town')).toBeGreaterThan(0.1);
    expect(share('town')).toBeLessThan(0.35);
    expect(share('city', 'metropolis')).toBeLessThan(0.1);
    expect(living.some((s) => s.tier === 'metropolis')).toBe(true);
  });

  it('counts the country people, and adds up on the realm page', () => {
    for (const r of api.realms().filter((x) => x.fell === null)) {
      const page = api.realmPage(r.id, 299);
      const mine = living.filter((s) => s.realm === r.id);
      expect(page.tiers.reduce((a, t) => a + t.count, 0)).toBe(mine.length);
      expect(page.population).toBe(mine.reduce((a, s) => a + s.population + s.countryside!, 0));
      expect(page.countryside!).toBeGreaterThan(0);
    }
  });
});

it('has about as many settlements however fine the cells', () => {
  const count = (cells: number) => worldApi(generateWorld({ seed: '42', cells, historyYears: 200 })).settlementsAt(199).length;
  const [coarse, fine] = [count(8000), count(32_000)];
  expect(fine / coarse).toBeGreaterThan(0.7);
  expect(fine / coarse).toBeLessThan(1.5);
});
