/// <reference lib="webworker" />
import * as Comlink from 'comlink';
import { packWorld, unpackWorld, WorldFileError } from '../gen/file';
import { generateWorld, transferables } from '../gen/pipeline';
import { GENERATOR_VERSION, type Settings } from '../gen/settings';
import type { World } from '../gen/world';
import { gunzip, gzip } from '../store/gzip';
import { cardFor, readWorld, saveWorld, touchWorld, worldKey } from '../store/library';

export interface Opened {
  world: World;
  /** Read back from the library instead of made anew. */
  saved: boolean;
}

/** Hands a world to the page and saves it afterwards. It is packed first: its tables leave with the page's copy. */
function hand(world: World, saved: boolean): Opened {
  if (!saved) {
    try {
      const packed = packWorld(world);
      const { settings, generatorVersion: version } = world;
      const count = { realms: world.history.realms.length, settlements: world.history.settlements.length };
      const key = worldKey(settings, version);
      void gzip(packed)
        .then((z) => saveWorld(cardFor(key, settings, version, z.length, count), z))
        .catch(() => false);
    } catch {
      // Too little memory to pack it: the world still opens, it just isn't saved.
    }
  }
  return Comlink.transfer({ world, saved }, transferables(world));
}

const api = {
  /** The world for these settings: from the library if it was made before, and made now if not. */
  async open(settings: Settings, version = GENERATOR_VERSION): Promise<Opened> {
    const key = worldKey(settings, version);
    const stored = await readWorld(key);
    if (stored) {
      try {
        const world = unpackWorld(await gunzip(stored));
        void touchWorld(key);
        return hand(world, true);
      } catch {
        // A damaged copy: make the world again, which replaces it.
      }
    }
    return hand(generateWorld(settings), false);
  },

  /** Opens a world file from disk and puts it in the library. Gives back an error to show, not one to throw. */
  async openFile(file: Blob): Promise<Opened | { error: string }> {
    try {
      let bytes = new Uint8Array(await file.arrayBuffer());
      try {
        bytes = await gunzip(bytes);
      } catch {
        return { error: 'This world file is damaged or incomplete.' };
      }
      return hand(unpackWorld(bytes), false);
    } catch (e) {
      return { error: e instanceof WorldFileError ? e.message : 'This file could not be read.' };
    }
  },
};

export type GenWorker = typeof api;

Comlink.expose(api);
