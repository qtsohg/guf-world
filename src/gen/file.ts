import { normaliseSettings } from './settings';
import type { World } from './world';

/**
 * World files (DESIGN.md §7): a whole world as bytes, so it opens again exactly
 * even after the generator has changed. The layout is
 *
 *   "GUFWORLD" | format (u32) | length of the JSON (u32) | JSON | padding | tables
 *
 * The JSON is the world with every typed array replaced by a note of its type,
 * place and length in the tables. Callers gzip the result; `.gufworld` files
 * are gzipped.
 */
export const FILE_FORMAT = 1;

const MAGIC = 'GUFWORLD';
const HEAD = MAGIC.length + 8;
const TYPES = { Float32Array, Float64Array, Int8Array, Int16Array, Int32Array, Uint8Array, Uint16Array, Uint32Array } as const;
type TypeName = keyof typeof TYPES;
type Table = InstanceType<(typeof TYPES)[TypeName]>;

/** Says in plain words why a file could not be opened. */
export class WorldFileError extends Error {}

const align = (n: number) => (n + 7) & ~7;

export function packWorld(world: World): Uint8Array<ArrayBuffer> {
  const tables: { at: number; bytes: Uint8Array }[] = [];
  let size = 0;
  const json = JSON.stringify(world, (_key, v: unknown) => {
    if (!ArrayBuffer.isView(v)) return v;
    const t = v as Table;
    const at = size;
    tables.push({ at, bytes: new Uint8Array(t.buffer, t.byteOffset, t.byteLength) });
    size = align(size + t.byteLength);
    return { $table: t.constructor.name, at, length: t.length };
  });
  const text = new TextEncoder().encode(json);
  const start = align(HEAD + text.length);
  const out = new Uint8Array(start + size);
  out.set(new TextEncoder().encode(MAGIC));
  const view = new DataView(out.buffer);
  view.setUint32(MAGIC.length, FILE_FORMAT, true);
  view.setUint32(MAGIC.length + 4, text.length, true);
  out.set(text, HEAD);
  for (const t of tables) out.set(t.bytes, start + t.at);
  return out;
}

export function unpackWorld(bytes: Uint8Array): World {
  if (bytes.length < HEAD || new TextDecoder().decode(bytes.subarray(0, MAGIC.length)) !== MAGIC) throw new WorldFileError('This is not a Guf-world file.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const format = view.getUint32(MAGIC.length, true);
  if (format > FILE_FORMAT) throw new WorldFileError('This world was saved by a newer version of Guf-world. Refresh the page and try again.');
  const length = view.getUint32(MAGIC.length + 4, true);
  const start = align(HEAD + length);
  const broken = () => new WorldFileError('This world file is damaged or incomplete.');
  if (start > bytes.length) throw broken();
  let world: World;
  try {
    world = JSON.parse(new TextDecoder().decode(bytes.subarray(HEAD, HEAD + length)), (_key, v: unknown) => {
      if (!v || typeof v !== 'object' || !('$table' in v)) return v;
      const { $table, at, length: n } = v as { $table: string; at: number; length: number };
      if (!Object.hasOwn(TYPES, $table) || !Number.isInteger(at) || !Number.isInteger(n) || at < 0 || n < 0) throw broken();
      const Type = TYPES[$table as TypeName];
      const from = start + at;
      const to = from + n * Type.BYTES_PER_ELEMENT;
      if (to > bytes.length) throw broken();
      // A copy of its own, so each table is aligned and the file's bytes can be let go.
      // (Not bytes.slice: Node's Buffer returns a view from it.)
      const table = new Type(n);
      new Uint8Array(table.buffer).set(bytes.subarray(from, to));
      return table;
    }) as World;
  } catch {
    throw broken();
  }
  if (!world?.generatorVersion || !world.settings || !(world.mesh?.x instanceof Float32Array) || !Array.isArray(world.history?.events) || !world.regions || !world.peoples) throw broken();
  // Events are found by their place in the list, and their years are printed as they are.
  if (!world.history.events.every((e, i) => e?.id === i && Number.isInteger(e.year))) throw broken();
  world.settings = normaliseSettings(world.settings);
  return world;
}
