import { buildMesh } from './mesh/mesh';
import { Rng } from './rng';
import { GENERATOR_VERSION, normaliseSettings, type Settings } from './settings';
import type { World } from './world';

export type StageId = 'mesh';

export type ProgressFn = (stage: StageId, done: boolean) => void;

/** Run every stage in order. Pure: same settings and version give the same world. */
export function generateWorld(partial: Partial<Settings>, onProgress?: ProgressFn): World {
  const settings = normaliseSettings(partial);
  const root = new Rng(settings.seed);
  const timings: Record<string, number> = {};

  const time = <T>(stage: StageId, run: () => T): T => {
    onProgress?.(stage, false);
    const t0 = performance.now();
    const out = run();
    timings[stage] = performance.now() - t0;
    onProgress?.(stage, true);
    return out;
  };

  const mesh = time('mesh', () => buildMesh(settings, root.fork('mesh')));

  return { generatorVersion: GENERATOR_VERSION, settings, mesh, timings };
}

/** Every typed array a world holds, for posting from the worker without copying. */
export function transferables(world: World): ArrayBuffer[] {
  const m = world.mesh;
  return [m.x, m.y, m.area, m.edge, m.nbrOffset, m.nbrIndex, m.polyOffset, m.polyXY].map(
    (a) => a.buffer as ArrayBuffer,
  );
}
