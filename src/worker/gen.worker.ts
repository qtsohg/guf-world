/// <reference lib="webworker" />
import * as Comlink from 'comlink';
import { generateWorld, transferables } from '../gen/pipeline';
import type { Settings } from '../gen/settings';

const api = {
  generate(settings: Partial<Settings>) {
    const world = generateWorld(settings);
    return Comlink.transfer(world, transferables(world));
  },
};

export type GenWorker = typeof api;

Comlink.expose(api);
