/// <reference lib="webworker" />
import * as Comlink from 'comlink';
import type { Intervention } from '../gen/history/types';
import { generateWorld, transferables } from '../gen/pipeline';
import type { Settings } from '../gen/settings';

const api = {
  generate(settings: Partial<Settings>, interventions: Intervention[] = []) {
    const world = generateWorld(settings, interventions);
    return Comlink.transfer(world, transferables(world));
  },
};

export type GenWorker = typeof api;

Comlink.expose(api);
