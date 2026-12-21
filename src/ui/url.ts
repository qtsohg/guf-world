import { DEFAULT_SETTINGS, normaliseSettings, type Settings } from '../gen/settings';

/** Share link: seed and settings live in the URL hash (DESIGN.md §7). */
export function settingsFromHash(hash: string): Settings {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const cells = Number(params.get('cells'));
  return normaliseSettings({
    seed: params.get('seed') ?? DEFAULT_SETTINGS.seed,
    cells: Number.isFinite(cells) && cells > 0 ? cells : DEFAULT_SETTINGS.cells,
  });
}

export function hashFromSettings(s: Settings): string {
  return `#${new URLSearchParams({ seed: s.seed, cells: String(s.cells) }).toString()}`;
}
