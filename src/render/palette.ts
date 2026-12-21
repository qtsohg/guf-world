import { Biome } from '../gen/api';

/** Flat M1 colours: muted, natural, after the Faerûn map (the Atlas style replaces these in M2). */
export const BIOME_COLOUR: Record<number, [number, number, number]> = {
  [Biome.Ocean]: [120, 160, 190],
  [Biome.Lake]: [130, 172, 200],
  [Biome.Ice]: [236, 240, 242],
  [Biome.Alpine]: [176, 160, 140],
  [Biome.Glacier]: [250, 252, 255],
  [Biome.Marsh]: [110, 150, 130],
  [Biome.SaltFlat]: [245, 240, 225],
  [Biome.Tundra]: [198, 200, 180],
  [Biome.Taiga]: [120, 148, 112],
  [Biome.Steppe]: [214, 204, 156],
  [Biome.Grassland]: [196, 206, 146],
  [Biome.MixedForest]: [132, 162, 110],
  [Biome.Shrubland]: [206, 196, 146],
  [Biome.TemperateForest]: [118, 158, 98],
  [Biome.TemperateRainforest]: [92, 140, 96],
  [Biome.HotDesert]: [232, 214, 168],
  [Biome.Savanna]: [212, 200, 128],
  [Biome.TropicalSeasonalForest]: [128, 160, 90],
  [Biome.TropicalRainforest]: [86, 132, 80],
};

/** Realm colours, by realm id. */
export const REALM_COLOURS = [
  '#b5452c', '#2f5d8a', '#8a6a1a', '#6b3f86', '#2e7a5a', '#a2335f',
  '#4c6b1f', '#9a5a12', '#36708f', '#7a2a2a', '#4a4a8a', '#6a7a20',
];

export const realmColour = (id: number) => REALM_COLOURS[id % REALM_COLOURS.length]!;
