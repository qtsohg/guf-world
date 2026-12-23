import type { SettlementState } from '../gen/api';

/** A city or bigger: a symbol of its own on the map, and a page of its own in the exports. */
export const isCity = (s: SettlementState) => s.tier === 'city' || s.tier === 'metropolis';
/** Below a town: a plain dot, shown when you come closer. */
export const isSmall = (s: SettlementState) => s.tier === 'village' || s.tier === 'hamlet';
