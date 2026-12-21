import type { World } from './world';

type Typed = Float32Array | Uint8Array | Uint32Array;

/** FNV-1a over the raw bytes of some typed arrays. Used by golden-seed tests and the CLI. */
export function hashArrays(arrays: Typed[]): string {
  let h = 0x811c9dc5;
  for (const a of arrays) {
    const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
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
  return {
    mesh: hashArrays([m.x, m.y, m.area, m.edge, m.nbrOffset, m.nbrIndex, m.polyOffset, m.polyXY]),
  };
}
