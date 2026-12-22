import type { Settings } from '../gen/settings';

/** What it takes to make and hold a world, measured in December 2026 (DESIGN.md §9). */
type Size = Pick<Settings, 'cells' | 'historyYears'>;

/**
 * Work in a world, in "years of a 16k world". The land takes about as long as
 * 85 years of history; a year costs more than twice as much with double the cells.
 */
const work = ({ cells, historyYears }: Size) => 85 * (cells / 16_000) + historyYears * (cells / 16_000) ** 1.5;

/** Milliseconds for a world, scaled from one this machine has made. */
export const guessMs = (size: Size, last: { size: Size; ms: number }) => (last.ms * work(size)) / work(last.size);

/** Bytes of world data: tables per cell, a border snapshot every five years, and about 1 kB per event. */
export const guessBytes = ({ cells, historyYears }: Size) =>
  cells * (156 + 0.4 * historyYears) + 1000 * 5600 * (cells / 16_000) ** 0.58 * (historyYears / 300) ** 0.66;

export const inMB = (bytes: number) => `${bytes < 10e6 ? (bytes / 1e6).toFixed(1) : Math.round(bytes / 1e6)} MB`;
export const inTime = (ms: number) => (ms < 9950 ? `${(ms / 1000).toFixed(1)} s` : ms < 150_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`);
