import { beforeAll, describe, expect, it } from 'vitest';
import { worldApi, type WorldApi } from '../src/gen/api';
import { generateWorld } from '../src/gen/pipeline';
import { Film, makeReel, MAP_MS, momentAt, SCENE_MS, sites, type Mark, type Reel } from '../src/ui/film';

let api: WorldApi;
let reel: Reel;
beforeAll(() => {
  api = worldApi(generateWorld({ seed: 'ashvale', cells: 4000, historyYears: 300 }));
  reel = makeReel(api);
});

/** Plays a film with a made-up clock, and writes down what it showed. */
function screen(from = 0, { speed = 1, frame = 16, until = Infinity, drawMs = 0 } = {}) {
  let now = 1000;
  const shown: { year: number; now: number }[] = [];
  const marks: Mark[] = [];
  const film = new Film(api, (year) => shown.push({ year, now }));
  film.setSpeed(speed);
  film.play(from, now);
  const start = now;
  while (film.snapshot().playing && now - start < until) {
    marks.push(...film.takeMarks());
    const before = shown.length;
    now += frame;
    film.frame(now);
    if (shown.length > before) film.drew(drawMs, now);
  }
  return { film, shown, marks, ms: now - start };
}

describe('the reel', () => {
  it('opens with the founding and stops at the start of every age', () => {
    expect(reel.scenes[0]!.year).toBe(0);
    const years = reel.scenes.map((s) => s.year);
    for (const era of api.eras()) if (era.event) expect(years).toContain(era.event.year);
    expect(years).toEqual([...new Set(years)].sort((a, b) => a - b));
  });

  it('says only what is recorded', () => {
    for (const s of reel.scenes) {
      expect(s.event.year).toBe(s.year);
      if (s.year > 0) expect(s.text).toBe(api.event(s.event.id).text);
    }
    const founded = api.chronicle(0).filter((e) => e.year === 0 && e.type === 'realm.founded');
    expect(founded.length).toBeGreaterThan(1);
    expect(reel.scenes[0]!.text).toContain(`${founded.length} realms`);
    expect(reel.scenes[0]!.cells).toHaveLength(founded.length);
  });

  it('shows a war at the seats of both realms', () => {
    const wars = api.chronicle(0.3).filter((e) => e.type === 'war.declared');
    expect(wars.length).toBeGreaterThan(5);
    for (const w of wars) expect(sites(api, w)).toHaveLength(2);
  });

  it('shows the fall of a realm at its last seat', () => {
    const falls = api.chronicle(0).filter((e) => e.type === 'realm.fell');
    expect(falls.length).toBeGreaterThan(0);
    for (const e of falls) expect(sites(api, e).length).toBeGreaterThan(0);
  });

  it('knows the year at every moment', () => {
    for (let y = 0; y < reel.years; y++) {
      expect(momentAt(reel, reel.at[y]!).year).toBe(y);
      expect(momentAt(reel, reel.at[y + 1]! - 0.01).year).toBe(y);
    }
    const s = reel.scenes[1]!;
    expect(momentAt(reel, reel.at[s.year]! + SCENE_MS - 1).scene).toBe(s);
    expect(momentAt(reel, reel.at[s.year]! + SCENE_MS + 1).scene).toBeNull();
  });
});

describe('the film', () => {
  it('tells every scene, on its own year, and ends on the last year', () => {
    const { film, shown, ms } = screen();
    const { told, playing, year } = film.snapshot();
    expect(playing).toBe(false);
    expect(year).toBe(299);
    expect(shown[shown.length - 1]!.year).toBe(299);
    expect([...told].reverse()).toEqual(reel.scenes);
    const on = new Set(shown.map((s) => s.year));
    for (const s of told) expect(on).toContain(s.year);
    expect(ms).toBeGreaterThan(60_000);
    expect(ms).toBeLessThan(150_000);
  });

  it('misses no scene at the highest speed on a page that stutters', () => {
    const { film } = screen(0, { speed: 4, frame: 400, drawMs: 400 });
    expect(film.snapshot().told).toHaveLength(reel.scenes.length);
  });

  it('takes the map from year to year no faster than can be followed, or drawn', () => {
    const scenes = new Set(reel.scenes.map((s) => s.year));
    for (const [drawMs, least] of [
      [0, MAP_MS],
      [300, 600],
    ] as const) {
      const { shown } = screen(0, { drawMs });
      for (let i = 1; i < shown.length; i++) {
        if (scenes.has(shown[i]!.year) || shown[i]!.year === 299) continue;
        expect(shown[i]!.now - shown[i - 1]!.now).toBeGreaterThanOrEqual(least);
      }
    }
  });

  it('marks what happens, and the scenes above all', () => {
    const { marks } = screen(0, { until: 40_000 });
    expect(marks.filter((m) => m.great).length).toBeGreaterThan(1);
    expect(marks.filter((m) => !m.great).length).toBeGreaterThan(5);
    for (const m of marks) expect(m.cell).toBeGreaterThanOrEqual(0);
  });

  it('starts again from the beginning at the end, and elsewhere from where it is', () => {
    expect(screen(299, { until: 100 }).shown[0]!.year).toBe(0);
    expect(screen(120, { until: 100 }).shown[0]!.year).toBe(120);
  });

  it('says nothing more once its world is gone', () => {
    const { film, shown } = screen(1, { until: 5100 });
    const before = shown.length;
    film.dispose();
    film.pause();
    expect(film.snapshot().playing).toBe(false);
    expect(shown).toHaveLength(before);
  });

  it('leaves the map on the year of the count when it is paused', () => {
    for (const until of [5000, 5100, 5200, 9000]) {
      const { film, shown } = screen(1, { until });
      film.pause();
      expect(shown[shown.length - 1]!.year).toBe(film.snapshot().year);
      expect(film.snapshot().scene).toBeNull();
    }
  });
});
