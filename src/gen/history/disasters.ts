import { BIOME_INFO, Biome } from '../biomes/biomes';
import type { Rng } from '../rng';
import { Boundary } from '../tectonics/tectonics';
import type { World } from '../world';

/**
 * Where each kind of disaster can strike, worked out once from the finished
 * geography (DESIGN.md "Disasters"): volcanoes from tectonics, quakes on
 * plate boundaries, waves on coasts facing a trench, floods on big rivers,
 * fires in dry forests, hard winters in the cold. One pass over the cells.
 */
export interface Hazards {
  volcanoes: number[];
  quake: number[];
  /** Ocean cells on a trench, where great waves start. */
  trench: number[];
  flood: number[];
  fire: number[];
  cold: number[];
  land: number[];
}

export type DisasterKind = 'eruption' | 'earthquake' | 'tsunami' | 'flood' | 'plague' | 'wildfire' | 'winter' | 'star';

/** How often, per year, each kind strikes at the "normal" setting. */
export const DISASTER_RATE: Record<DisasterKind, number> = {
  eruption: 0.012,
  earthquake: 0.015,
  tsunami: 0.005,
  flood: 0.015,
  plague: 0.007,
  wildfire: 0.02,
  winter: 0.01,
  star: 0.0015,
};

export const FREQUENCY = { calm: 0.4, normal: 1, cataclysmic: 2.5 } as const;
export type DisasterFrequency = keyof typeof FREQUENCY;

/** What a disaster leaves on the map. */
export type ScarKind = 'ash' | 'burnt' | 'crater';

type HazardWorld = Pick<World, 'mesh' | 'elevation' | 'climate' | 'rivers' | 'biome' | 'tectonics'>;

export function buildHazards(world: HazardWorld): Hazards {
  const { mesh, elevation, climate, rivers, biome, tectonics } = world;
  const n = mesh.count;
  const out: Hazards = { volcanoes: [], quake: [], trench: [], flood: [], fire: [], cold: [], land: [] };
  out.volcanoes = tectonics.volcanoes.map((v) => v.cell).filter((c) => !elevation.water[c]);

  // Big rivers: the top 4% of land flow.
  const flows: number[] = [];
  for (let i = 0; i < n; i++) if (!elevation.water[i] && rivers.river[i]) flows.push(rivers.flow[i]!);
  flows.sort((a, b) => a - b);
  const bigFlow = flows.length ? flows[Math.floor(flows.length * 0.96)]! : Infinity;

  // Dry forests: the driest 40% of forest cells.
  const forestRain: number[] = [];
  for (let i = 0; i < n; i++) if (BIOME_INFO[biome[i] as Biome].forest) forestRain.push(climate.rainfall[i]!);
  forestRain.sort((a, b) => a - b);
  const dryForest = forestRain.length ? forestRain[Math.floor(forestRain.length * 0.4)]! : -Infinity;

  for (let i = 0; i < n; i++) {
    const b = tectonics.boundary[i] as Boundary;
    if (elevation.water[i]) {
      if (b === Boundary.Trench && tectonics.boundaryKm[i]! < 60) out.trench.push(i);
      continue;
    }
    out.land.push(i);
    const shaky = b === Boundary.Collision || b === Boundary.Subduction || b === Boundary.Fault || b === Boundary.Rift || b === Boundary.IslandArc;
    if (shaky && tectonics.boundaryKm[i]! < 120) out.quake.push(i);
    if (rivers.river[i] && rivers.flow[i]! >= bigFlow) out.flood.push(i);
    if (BIOME_INFO[biome[i] as Biome].forest && climate.rainfall[i]! <= dryForest) out.fire.push(i);
    if (climate.temperature[i]! < 4) out.cold.push(i);
  }
  return out;
}

const PLAGUE_COLOUR = ['Grey', 'Red', 'Black', 'Yellow', 'White', 'Weeping', 'Sweating', 'Burning'];
const PLAGUE_NOUN = ['Plague', 'Death', 'Fever', 'Pox', 'Cough', 'Sickness'];
const WINTER = ['the Long Winter', 'the White Year', 'the Hungry Frost', 'the Winter of Wolves', 'the Iron Winter'];
const FIRE = ['the Great Burning', 'the Red Summer', 'the Smoke Year', 'the Burning of the Woods'];
const FLOOD = ['the Great Flood', 'the Drowning Spring', 'the High Water', 'the Year of Rain'];
const QUAKE = ['the Great Quake', 'the Shaking', 'the Breaking of the Ground', 'the Earth-Wrath'];
const WAVE = ['the Great Wave', 'the Drowning of the Coast', 'the Grey Wall', 'the Sea-Wrath'];

/** A name for a disaster, so the chronicle can refer to it: "the Grey Plague", "the Long Winter". */
export function disasterName(kind: DisasterKind, r: Rng, place = ''): string {
  switch (kind) {
    case 'plague': {
      const c = r.pick(PLAGUE_COLOUR);
      const noun = r.pick(PLAGUE_NOUN);
      return `the ${c} ${noun}`;
    }
    case 'winter':
      return r.pick(WINTER);
    case 'wildfire':
      return r.pick(FIRE);
    case 'flood':
      return r.pick(FLOOD);
    case 'earthquake':
      return r.pick(QUAKE);
    case 'tsunami':
      return r.pick(WAVE);
    case 'star':
      return 'the Falling Star';
    case 'eruption':
      return place ? `the Wrath of ${place}` : 'the Eruption';
  }
}
