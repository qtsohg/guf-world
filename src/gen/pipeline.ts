import { buildBiomes } from './biomes/biomes';
import { buildClimate } from './climate/climate';
import { buildBasins, buildElevation } from './elevation/elevation';
import { runHistory } from './history/sim';
import type { Intervention } from './history/types';
import { buildMesh } from './mesh/mesh';
import { buildPeoples } from './peoples/peoples';
import { nameRegions } from './regions/names';
import { buildRegions } from './regions/regions';
import { erode } from './rivers/erosion';
import { buildRivers } from './rivers/rivers';
import { buildResources } from './resources/resources';
import { buildTectonics } from './tectonics/tectonics';
import { Rng } from './rng';
import { GENERATOR_VERSION, normaliseSettings, type Settings } from './settings';
import type { World } from './world';

export type StageId =
  | 'mesh'
  | 'tectonics'
  | 'elevation'
  | 'erosion'
  | 'resources'
  | 'climate' | 'rivers' | 'biomes' | 'regions' | 'peoples' | 'history' | 'names';

export type ProgressFn = (stage: StageId, done: boolean) => void;

/**
 * Run every stage in order. Pure: same settings, interventions and version
 * give the same world. The land uses `seed`; peoples and history use
 * `historySeed` (or `seed` when empty), so history can be re-rolled on the same land.
 */
export function generateWorld(
  partial: Partial<Settings>,
  interventions: Intervention[] = [],
  onProgress?: ProgressFn,
): World {
  const settings = normaliseSettings(partial);
  const land = new Rng(settings.seed);
  const story = new Rng(settings.historySeed || settings.seed).fork('story');
  const timings: Record<string, number> = {};

  const time = <T>(stage: StageId, run: () => T): T => {
    onProgress?.(stage, false);
    const t0 = performance.now();
    const out = run();
    timings[stage] = performance.now() - t0;
    onProgress?.(stage, true);
    return out;
  };

  const mesh = time('mesh', () => buildMesh(settings, land.fork('mesh')));
  const tectonics = time('tectonics', () => buildTectonics(mesh, settings, land.fork('tectonics')));
  const raw = time('elevation', () => buildElevation(mesh, settings, tectonics, land.fork('elevation')));
  // A first climate on the raw land drives erosion and decides which basins hold water;
  // the final climate is then worked out once more on the finished ground.
  const elevation = time('erosion', () => {
    const first = buildClimate(mesh, raw, settings);
    return buildBasins(mesh, erode(mesh, raw, first), first);
  });
  const climate = time('climate', () => buildClimate(mesh, elevation, settings));
  const rivers = time('rivers', () => buildRivers(mesh, elevation, climate));
  const biome = time('biomes', () => buildBiomes(mesh, elevation, climate, rivers.flow));
  const resources = time('resources', () =>
    buildResources({ mesh, elevation, climate, rivers, biome, tectonics }, land.fork('resources')),
  );
  const regions = time('regions', () => buildRegions({ mesh, elevation, biome }));
  const geo = { mesh, tectonics, elevation, climate, rivers, biome, resources };
  const peoples = time('peoples', () => buildPeoples(geo, story.fork('peoples'), settings.races));
  const history = time('history', () =>
    runHistory({ ...geo, peoples }, settings.historyYears, story.fork('history'), interventions, settings.disasters, settings.fading, settings),
  );

  time('names', () => nameRegions({ mesh, peoples, history }, regions, story.fork('names')));

  return { generatorVersion: GENERATOR_VERSION, settings, ...geo, regions, peoples, history, timings };
}

/** Every typed array a world holds, for posting from the worker without copying. */
export function transferables(world: World): ArrayBuffer[] {
  const out = new Set<ArrayBuffer>();
  const walk = (v: unknown) => {
    if (ArrayBuffer.isView(v)) out.add(v.buffer as ArrayBuffer);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(world);
  return [...out];
}
