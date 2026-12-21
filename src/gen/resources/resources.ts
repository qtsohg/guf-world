import { Biome } from '../biomes/biomes';
import type { Climate } from '../climate/climate';
import type { Elevation } from '../elevation/elevation';
import type { Mesh } from '../mesh/mesh';
import type { Rng } from '../rng';
import type { Rivers } from '../rivers/rivers';
import { Boundary, type Tectonics } from '../tectonics/tectonics';

/**
 * Stage 7 (DESIGN.md §4.7): what is in the ground and where the land funnels
 * people. Deposits follow the geology that made them; strategic sites are
 * read off the finished terrain. One pass each.
 */
export const Deposit = {
  None: 0,
  Iron: 1,
  Copper: 2,
  Tin: 3,
  Silver: 4,
  Gold: 5,
  Gems: 6,
  Salt: 7,
  Coal: 8,
} as const;
export type Deposit = (typeof Deposit)[keyof typeof Deposit];

export const DEPOSIT_NAMES: Record<Deposit, string> = {
  [Deposit.None]: '',
  [Deposit.Iron]: 'iron',
  [Deposit.Copper]: 'copper',
  [Deposit.Tin]: 'tin',
  [Deposit.Silver]: 'silver',
  [Deposit.Gold]: 'gold',
  [Deposit.Gems]: 'gems',
  [Deposit.Salt]: 'salt',
  [Deposit.Coal]: 'coal',
};

export type StrategicKind = 'pass' | 'confluence' | 'river-mouth' | 'volcano';

export interface StrategicSite {
  cell: number;
  kind: StrategicKind;
}

export interface Resources {
  /** Deposit per cell (most cells have none). */
  deposit: Uint8Array;
  /** Good fishing water: shallow sea or lake near the coast, 0..1. */
  fish: Float32Array;
  sites: StrategicSite[];
}

type GeoWorld = {
  mesh: Mesh;
  elevation: Elevation;
  climate: Climate;
  rivers: Rivers;
  biome: Uint8Array;
  tectonics: Tectonics;
};

/** Which ores each kind of ground favours, with weights. */
const ORES: Partial<Record<Boundary, [Deposit, number][]>> = {
  [Boundary.Collision]: [
    [Deposit.Iron, 3],
    [Deposit.Gems, 2],
    [Deposit.Gold, 1],
    [Deposit.Tin, 1],
  ],
  [Boundary.Subduction]: [
    [Deposit.Copper, 3],
    [Deposit.Gold, 2],
    [Deposit.Silver, 2],
  ],
  [Boundary.IslandArc]: [
    [Deposit.Copper, 2],
    [Deposit.Gold, 1],
  ],
  [Boundary.Rift]: [
    [Deposit.Copper, 2],
    [Deposit.Iron, 1],
  ],
  [Boundary.Fault]: [
    [Deposit.Silver, 2],
    [Deposit.Iron, 2],
    [Deposit.Tin, 1],
  ],
};
/** Old stable ground far from any boundary: iron and coal in the hills. */
const SHIELD: [Deposit, number][] = [
  [Deposit.Iron, 3],
  [Deposit.Coal, 2],
  [Deposit.Tin, 1],
];

function pickWeighted(r: Rng, list: [Deposit, number][]): Deposit {
  let total = 0;
  for (const [, w] of list) total += w;
  let x = r.next() * total;
  for (const [d, w] of list) {
    x -= w;
    if (x <= 0) return d;
  }
  return list[list.length - 1]![0];
}

export function buildResources(world: GeoWorld, rng: Rng): Resources {
  const { mesh, elevation, rivers, biome, tectonics } = world;
  const n = mesh.count;
  const deposit = new Uint8Array(n);
  const fish = new Float32Array(n);
  const r = rng.fork('deposits');

  // 1. Deposits: hills and mountains get a chance by height; the boundary that raised them picks the ore.
  for (let c = 0; c < n; c++) {
    if (elevation.water[c]) continue;
    if (elevation.basin[c] === 2) {
      deposit[c] = Deposit.Salt;
      continue;
    }
    const e = elevation.elevation[c]!;
    const roll = r.next();
    if (e < 0.28 || roll > 0.05 + 0.12 * (e - 0.28)) continue;
    const kind = tectonics.boundary[c]! as Boundary;
    const list = ORES[kind] ?? SHIELD;
    deposit[c] = pickWeighted(r, list);
  }
  // Salt pans on dry, hot coasts.
  for (let c = 0; c < n; c++) {
    if (deposit[c] || elevation.water[c] || biome[c] !== Biome.HotDesert) continue;
    let coast = false;
    for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) if (biome[mesh.nbrIndex[k]!] === Biome.Ocean) coast = true;
    if (coast && r.chance(0.3)) deposit[c] = Deposit.Salt;
  }

  // 2. Fish: water next to land, better where it is cold and shallow.
  for (let c = 0; c < n; c++) {
    if (!elevation.water[c]) continue;
    let landNbrs = 0;
    for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) if (!elevation.water[mesh.nbrIndex[k]!]) landNbrs++;
    const shallow = Math.max(0, 1 + elevation.elevation[c]! * 3);
    const cool = world.climate.temperature[c]! < 16 ? 1 : 0.7;
    fish[c] = Math.min(1, (landNbrs ? 0.6 : 0.2) * shallow * cool + (landNbrs ? 0.2 : 0));
  }

  // 3. Strategic sites.
  const sites: StrategicSite[] = [];
  const far = (c: number, km: number) =>
    sites.every((s) => Math.hypot(mesh.x[s.cell]! - mesh.x[c]!, mesh.y[s.cell]! - mesh.y[c]!) >= km);

  // Passes: a saddle in high ground, lower than the cells on two opposite sides
  // and higher than the cells on the other two. Lowest saddles first.
  const passes: number[] = [];
  for (let c = 0; c < n; c++) {
    if (elevation.water[c]) continue;
    const e = elevation.elevation[c]!;
    if (e < 0.4) continue;
    const ring: { a: number; d: number }[] = [];
    for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) {
      const nb = mesh.nbrIndex[k]!;
      ring.push({ a: Math.atan2(mesh.y[nb]! - mesh.y[c]!, mesh.x[nb]! - mesh.x[c]!), d: elevation.elevation[nb]! - e });
    }
    ring.sort((x, y) => x.a - y.a);
    let changes = 0;
    for (let i = 0; i < ring.length; i++) if (Math.sign(ring[i]!.d) !== Math.sign(ring[(i + 1) % ring.length]!.d)) changes++;
    if (changes >= 4) passes.push(c);
  }
  passes.sort((a, b) => elevation.elevation[a]! - elevation.elevation[b]! || a - b);
  for (const c of passes) if (far(c, 180)) sites.push({ cell: c, kind: 'pass' });

  // Confluences: a river is joined by another river or a good-sized stream.
  let riverFlow = Infinity;
  for (let c = 0; c < n; c++) if (rivers.river[c]) riverFlow = Math.min(riverFlow, rivers.flow[c]!);
  const inflow = new Uint8Array(n);
  for (let c = 0; c < n; c++) {
    const d = rivers.downhill[c]!;
    if (d >= 0 && !elevation.water[c] && rivers.flow[c]! >= 0.35 * riverFlow) inflow[d] = inflow[d]! + 1;
  }
  const joins: number[] = [];
  for (let c = 0; c < n; c++) if (inflow[c]! >= 2 && rivers.river[c]) joins.push(c);
  joins.sort((a, b) => rivers.flow[b]! - rivers.flow[a]! || a - b);
  for (const c of joins) if (far(c, 120)) sites.push({ cell: c, kind: 'confluence' });

  // River mouths: a river cell that drains straight into the sea.
  const mouths: number[] = [];
  for (let c = 0; c < n; c++) {
    const d = rivers.downhill[c]!;
    if (rivers.river[c] && d >= 0 && biome[d] === Biome.Ocean) mouths.push(c);
  }
  mouths.sort((a, b) => rivers.flow[b]! - rivers.flow[a]! || a - b);
  for (const c of mouths) if (far(c, 120)) sites.push({ cell: c, kind: 'river-mouth' });

  for (const v of tectonics.volcanoes) if (!elevation.water[v.cell]) sites.push({ cell: v.cell, kind: 'volcano' });

  sites.sort((a, b) => a.cell - b.cell);
  return { deposit, fish, sites };
}
