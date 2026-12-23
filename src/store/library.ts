import type { Settings } from '../gen/settings';
import { toEvict, type SavedWorld } from './shelf';

export { fileKey, isFileKey, worldKey, type SavedWorld } from './shelf';

/**
 * The world library (DESIGN.md §7): every world made here is kept in the
 * browser's IndexedDB, so a refresh or a second visit opens it at once.
 * Used by the worker (worlds) and by the page (cards and pictures).
 *
 * Browsers may refuse storage, in a private window for one. Then reads find
 * nothing and writes return false, and the app works as it did without it.
 */
const DB = 'guf-world';
/** `cards` and `pictures` are small and read for the list; `worlds` holds the gzipped files. */
type Store = 'cards' | 'worlds' | 'pictures';

let opening: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      for (const s of ['cards', 'worlds', 'pictures'] satisfies Store[]) req.result.createObjectStore(s);
    };
    req.onsuccess = () => {
      const d = req.result;
      // Let another tab upgrade or clear the library, and reconnect when next needed.
      d.onversionchange = () => {
        d.close();
        opening = null;
      };
      d.onclose = () => (opening = null);
      resolve(d);
    };
    req.onerror = () => reject(req.error);
  });
  opening.catch(() => (opening = null));
  return opening;
}

/** Runs one transaction and gives back the result of the request it made last. */
async function run<T>(stores: Store[], mode: IDBTransactionMode, work: (store: (s: Store) => IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const tx = (await db()).transaction(stores, mode);
  const req = work((s) => tx.objectStore(s));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(req?.result);
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}

/** Every saved world, last opened first. */
export async function savedWorlds(): Promise<SavedWorld[]> {
  try {
    const cards = (await run<SavedWorld[]>(['cards'], 'readonly', (s) => s('cards').getAll())) ?? [];
    return cards.sort((a, b) => b.opened - a.opened);
  } catch {
    return [];
  }
}

export async function readWorld(key: string): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    return (await run<Uint8Array<ArrayBuffer>>(['worlds'], 'readonly', (s) => s('worlds').get(key))) ?? null;
  } catch {
    return null;
  }
}

/** Saves a world, making room by letting go of the ones opened longest ago. False if the browser refused. */
export async function saveWorld(card: SavedWorld, bytes: Uint8Array): Promise<boolean> {
  // One transaction: if the world cannot be written, the ones that made room for it stay.
  const put = (gone: SavedWorld[]) =>
    run(['cards', 'worlds', 'pictures'], 'readwrite', (s) => {
      for (const c of gone) for (const store of ['cards', 'worlds', 'pictures'] as const) s(store).delete(c.key);
      // Saving a world again must not undo "keep".
      const old = s('cards').get(card.key) as IDBRequest<SavedWorld | undefined>;
      old.onsuccess = () => s('cards').put({ ...card, kept: card.kept || !!old.result?.kept }, card.key);
      s('worlds').put(bytes, card.key);
    });
  try {
    const others = (await savedWorlds()).filter((c) => c.key !== card.key);
    try {
      await put(toEvict(others));
    } catch (e) {
      // Full: try once more without the older half of the worlds nobody asked to keep.
      const loose = others.filter((c) => !c.kept);
      if ((e as DOMException | null)?.name !== 'QuotaExceededError' || !loose.length) return false;
      await put(loose.slice(Math.floor(loose.length / 2)));
    }
    return true;
  } catch {
    return false;
  }
}

const change = (key: string, edit: (c: SavedWorld) => SavedWorld) =>
  run(['cards'], 'readwrite', (s) => {
    const req = s('cards').get(key) as IDBRequest<SavedWorld | undefined>;
    req.onsuccess = () => {
      if (req.result) s('cards').put(edit(req.result), key);
    };
  }).catch(() => {});

export const touchWorld = (key: string) => change(key, (c) => ({ ...c, opened: Date.now() }));

/** Kept worlds are never cleared to make room. */
export async function keepWorld(key: string, kept: boolean) {
  await change(key, (c) => ({ ...c, kept }));
  // Ask the browser not to clear this site's storage when the disk runs low.
  if (kept) await navigator.storage?.persist?.().catch(() => false);
}

export const deleteWorld = (key: string) =>
  run(['cards', 'worlds', 'pictures'], 'readwrite', (s) => {
    for (const store of ['cards', 'worlds', 'pictures'] as const) s(store).delete(key);
  }).catch(() => {});

/** The small map on a world's card, as a data URL. */
export async function readPicture(key: string): Promise<string | null> {
  try {
    return (await run<string>(['pictures'], 'readonly', (s) => s('pictures').get(key))) ?? null;
  } catch {
    return null;
  }
}
export const savePicture = (key: string, dataUrl: string) => run(['pictures'], 'readwrite', (s) => s('pictures').put(dataUrl, key)).catch(() => {});

export const cardFor = (key: string, settings: Settings, version: string, bytes: number, h: { realms: number; settlements: number }): SavedWorld => ({
  key,
  settings,
  version,
  bytes,
  realms: h.realms,
  settlements: h.settlements,
  saved: Date.now(),
  opened: Date.now(),
  kept: false,
});
