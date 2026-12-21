import type { World } from './world';

type Typed = Float32Array | Uint8Array | Uint32Array | Int32Array | Int16Array;

/** FNV-1a over the raw bytes of some typed arrays and strings. Used by golden-seed tests and the CLI. */
export function hashArrays(arrays: (Typed | string)[]): string {
  let h = 0x811c9dc5;
  for (const a of arrays) {
    const bytes = typeof a === 'string' ? new TextEncoder().encode(a) : new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
    for (let i = 0; i < bytes.length; i++) {
      h ^= bytes[i]!;
      h = Math.imul(h, 0x01000193);
    }
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** One hash per stage, so a golden-seed failure names the stage that changed. */
export function stageHashes(world: World): Record<string, string> {
  const m = world.mesh;
  const e = world.elevation;
  const c = world.climate;
  const r = world.rivers;
  const h = world.history;
  return {
    mesh: hashArrays([m.x, m.y, m.area, m.edge, m.nbrOffset, m.nbrIndex, m.polyOffset, m.polyXY]),
    elevation: hashArrays([e.elevation, e.water, e.filled]),
    climate: hashArrays([c.temperature, c.rainfall]),
    rivers: hashArrays([r.downhill, r.flow, r.river]),
    biomes: hashArrays([world.biome]),
    peoples: hashArrays([JSON.stringify(world.peoples)]),
    history: hashArrays([JSON.stringify({ events: h.events, settlements: h.settlements, realms: h.realms }), ...h.territory.owner]),
    routes: hashArrays([JSON.stringify(h.routes.map(({ cells, ...rest }) => rest)), ...h.routes.map((r) => r.cells)]),
    regions: hashArrays([world.regions.regionOf, JSON.stringify(world.regions.regions)]),
  };
}
