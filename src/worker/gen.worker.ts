/// <reference lib="webworker" />
import * as Comlink from 'comlink';
import { worldApi } from '../gen/api';
import { packWorld, unpackWorld, WorldFileError } from '../gen/file';
import { generateWorld, transferables } from '../gen/pipeline';
import { GENERATOR_VERSION, type Settings } from '../gen/settings';
import type { World } from '../gen/world';
import { gunzip, gzip } from '../store/gzip';
import { cardFor, fileKey, readWorld, saveWorld, touchWorld, worldKey } from '../store/library';

export interface Opened {
  world: World;
  /** Its name in the library. */
  key: string;
  /** Read back from the library instead of made anew. */
  saved: boolean;
}

const hand = (world: World, key: string, saved: boolean): Opened => Comlink.transfer({ world, key, saved }, transferables(world));

/** Saves a packed world while the page gets on with it. */
function keep(world: World, key: string, packed: Uint8Array<ArrayBuffer>) {
  const { settings, generatorVersion: version } = world;
  const count = { realms: world.history.realms.length, settlements: world.history.settlements.length };
  void gzip(packed)
    .then((z) => saveWorld(cardFor(key, settings, version, z.length, count), z))
    .catch(() => false);
}

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

const api = {
  /** The world for these settings, or the one with this name: from the library if it is there, and made now if not. */
  async open(settings: Settings, version = GENERATOR_VERSION, name?: string): Promise<Opened> {
    const own = worldKey(settings, version);
    for (const key of name && name !== own ? [name, own] : [own]) {
      const stored = await readWorld(key);
      if (!stored) continue;
      try {
        const world = unpackWorld(await gunzip(stored));
        void touchWorld(key);
        return hand(world, key, true);
      } catch {
        // A damaged copy: make the world again, which replaces it.
      }
    }
    const world = generateWorld(settings);
    const key = worldKey(world.settings, world.generatorVersion);
    try {
      // Packed before it is handed over: its tables leave with the page's copy.
      keep(world, key, packWorld(world));
    } catch {
      // Too little memory to pack it: the world still opens, it just isn't saved.
    }
    return hand(world, key, false);
  },

  /** Opens a world file from disk and puts it in the library. Gives back an error to show, not one to throw. */
  async openFile(file: Blob): Promise<Opened | { error: string }> {
    try {
      const bytes = await gunzip(new Uint8Array(await file.arrayBuffer()));
      const world = unpackWorld(bytes);
      // Read it the way the page will, before it goes anywhere near the library.
      const read = worldApi(world);
      read.summary();
      read.historyBook();
      read.chronicle(0);
      read.settlementsAt(read.years - 1);
      // This device's own copy of the same world, come home?
      const own = worldKey(world.settings, world.generatorVersion);
      const stored = await readWorld(own);
      const packed = packWorld(world);
      if (stored && same(await gunzip(stored), packed)) return hand(world, own, true);
      const key = fileKey(packed);
      keep(world, key, packed);
      return hand(world, key, false);
    } catch (e) {
      return { error: e instanceof WorldFileError ? e.message : 'This world file is damaged or incomplete.' };
    }
  },
};

export type GenWorker = typeof api;

Comlink.expose(api);
