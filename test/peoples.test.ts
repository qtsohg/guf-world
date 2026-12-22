import { describe, expect, it } from 'vitest';
import { worldApi } from '../src/gen/api';
import { personName } from '../src/gen/history/figures';
import { makeLanguage, placeName } from '../src/gen/lore/language';
import { describeEvent } from '../src/gen/lore/text';
import { DEFAULT_RACES, RACE_IDS, RACES } from '../src/gen/peoples/races';
import { generateWorld } from '../src/gen/pipeline';
import { Rng } from '../src/gen/rng';
import { applyPreset, DEFAULT_SETTINGS, normaliseSettings, presetOf, PRESETS } from '../src/gen/settings';
import { hashFromState, stateFromHash } from '../src/ui/url';

/** The seven peoples, sliders and presets (M4 part 4). */
describe('peoples', () => {
  it('has seven peoples on by default and two that wait for a slider', () => {
    expect(DEFAULT_RACES).toHaveLength(7);
    for (const r of RACE_IDS) expect(DEFAULT_SETTINGS.races[r]).toBe(DEFAULT_RACES.includes(r) ? 1 : 0);
  });

  it('names people and places in every tongue', () => {
    for (const r of RACE_IDS) {
      const rng = new Rng(1, `t/${r}`);
      const lang = makeLanguage(r, rng.fork('lang'));
      for (let i = 0; i < 20; i++) {
        const p = placeName(lang, 'ore', rng.pick(RACES[r].suffixes), i);
        expect(p.name, r).toMatch(/^\p{Lu}/u);
        expect(p.name).not.toMatch(/undefined/);
        const n = personName(r, lang, i % 2 ? 'f' : 'm', rng);
        expect(n, r).toMatch(/^\p{Lu}\S+$/u);
      }
    }
  });

  it('places only the peoples whose sliders are up', () => {
    const w = generateWorld({ seed: 'pp-1', cells: 4000, historyYears: 60, races: { ...DEFAULT_SETTINGS.races, elf: 0, orc: 0, kobold: 2 } });
    const races = new Set(w.peoples.cultures.map((c) => c.race));
    expect(races.has('elf')).toBe(false);
    expect(races.has('orc')).toBe(false);
    expect(races.has('kobold')).toBe(true);
  });

  it('gives a dominant people more founding groups', () => {
    const count = (w: ReturnType<typeof generateWorld>) => w.peoples.cultures.filter((c) => c.race === 'dwarf').length;
    const base = generateWorld({ seed: 'pp-2', cells: 4000, historyYears: 20 });
    const many = generateWorld({ ...applyPreset(DEFAULT_SETTINGS, 'mountain'), seed: 'pp-2', cells: 4000, historyYears: 20 });
    expect(count(many)).toBeGreaterThan(count(base));
  });

  it('tells the story of every people in whole sentences', () => {
    const all = Object.fromEntries(RACE_IDS.map((r) => [r, 1]));
    const w = generateWorld({ ...normaliseSettings({ seed: 'pp-3', races: all as never }), cells: 4000, historyYears: 150 });
    const seen = new Set(w.peoples.cultures.map((c) => c.race));
    expect(seen.size).toBeGreaterThanOrEqual(7);
    for (const e of w.history.events) {
      const t = describeEvent(e);
      expect(t, e.type).not.toMatch(/undefined|\bNaN\b|\bthe the\b/);
    }
    const api = worldApi(w);
    for (const r of api.realms()) expect(r.name).not.toMatch(/undefined/);
  });

  it('still makes a world when every slider is down, or no chosen people can live on the land', () => {
    const none = Object.fromEntries(RACE_IDS.map((r) => [r, 0]));
    expect(generateWorld({ seed: 'pp-5', cells: 4000, historyYears: 30, races: none as never }).peoples.cultures.length).toBeGreaterThan(0);
    const lizards = { ...none, lizardfolk: 1 };
    expect(generateWorld({ seed: 'pp-5', cells: 4000, historyYears: 30, latitudeTop: 85, races: lizards as never }).peoples.cultures.length).toBeGreaterThan(0);
  });

  it('lets the elder races fade', () => {
    const elder = (w: ReturnType<typeof generateWorld>) =>
      w.history.settlements.filter((s) => s.ruined === null && ['elf', 'dwarf', 'gnome'].includes(w.peoples.cultures[s.culture]!.race)).length;
    const base = generateWorld({ seed: 'pp-4', cells: 4000, historyYears: 200 });
    const fading = generateWorld({ seed: 'pp-4', cells: 4000, historyYears: 200, fading: true });
    expect(elder(fading)).toBeLessThan(elder(base));
  });

  it('recognises each preset and keeps the mix in a share link', () => {
    for (const p of PRESETS) expect(presetOf(applyPreset(DEFAULT_SETTINGS, p.id))).toBe(p.id);
    const settings = { ...applyPreset(DEFAULT_SETTINGS, 'frontier'), historyYears: 500 };
    const hash = hashFromState({ settings, version: null, file: null, year: null, town: null, region: null, realm: null, figure: null, beast: null, artifact: null, event: null, age: null, book: false, style: 'atlas', layer: '' });
    expect(stateFromHash(hash).settings).toEqual(settings);
    expect(hashFromState({ settings: DEFAULT_SETTINGS, version: null, file: null, year: null, town: null, region: null, realm: null, figure: null, beast: null, artifact: null, event: null, age: null, book: false, style: 'atlas', layer: '' })).not.toMatch(/races|fading|years/);
  });

  it('keeps strength and empires in the share link, and knows its presets', () => {
    const state = { version: null, file: null, year: null, town: null, region: null, realm: null, figure: null, beast: null, artifact: null, event: null, age: null, book: false, style: 'atlas' as const, layer: '' };
    for (const p of PRESETS) {
      const settings = applyPreset(DEFAULT_SETTINGS, p.id);
      expect(presetOf(settings)).toBe(p.id);
      expect(stateFromHash(hashFromState({ settings, ...state })).settings).toEqual(settings);
    }
    expect(hashFromState({ settings: DEFAULT_SETTINGS, ...state })).not.toMatch(/might|empires/);
    const odd = normaliseSettings({ might: { orc: 99, elf: 'x' } as never, empires: 'nonsense' as never });
    expect(odd.might.orc).toBe(3);
    expect(odd.might.elf).toBe(1);
    expect(odd.empires).toBe('rise-fall');
  });
});
