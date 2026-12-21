import type { Elevation } from '../elevation/elevation';
import type { Mesh } from '../mesh/mesh';
import { KM_PER_DEGREE, type Settings } from '../settings';

/**
 * Stage 4 for M1: three lookups and one sweep (DESIGN.md §4.4).
 * One wind direction (west to east) for now; wind bands come in M3.
 */
export interface Climate {
  /** Latitude in degrees, per cell. */
  latitude: Float32Array;
  /** Mean annual temperature, °C. */
  temperature: Float32Array;
  /** Annual rainfall, mm. */
  rainfall: Float32Array;
}

/** Height of the highest peak, km. Land elevation e maps onto e² × PEAK_KM, so most land is low. */
export const PEAK_KM = 4.5;

/** Sea-level temperature by latitude: about 27 °C at the equator, 0 °C near 58°. */
export function seaLevelTemperature(lat: number): number {
  const a = Math.abs(lat);
  return 27 - 0.008 * a * a;
}

/** Background wetness by latitude: wet at 0° and 60°, dry at 30° and the poles. */
export function baseWetness(lat: number): number {
  const a = Math.min(90, Math.abs(lat));
  const wave = 0.5 + 0.5 * Math.cos((2 * Math.PI * a) / 60);
  const polar = a > 60 ? 1 - (a - 60) / 40 : 1;
  return (0.2 + 0.8 * wave) * polar;
}

export function buildClimate(mesh: Mesh, elev: Elevation, settings: Settings): Climate {
  const n = mesh.count;
  const latitude = new Float32Array(n);
  const temperature = new Float32Array(n);
  const rainfall = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const lat = settings.latitudeTop - mesh.y[i]! / KM_PER_DEGREE;
    latitude[i] = lat;
    const e = Math.max(0, elev.elevation[i]!);
    const heightKm = e * e * PEAK_KM;
    temperature[i] = seaLevelTemperature(lat) - 6.5 * heightKm;
  }

  // The sweep: visit cells once, from upwind (west) to downwind (east).
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => mesh.x[a]! - mesh.x[b]! || a - b);
  const humidity = new Float32Array(n);
  for (const c of order) {
    // Take humidity from upwind neighbours, weighted by how directly upwind they are.
    let h = 0;
    let w = 0;
    for (let k = mesh.nbrOffset[c]!; k < mesh.nbrOffset[c + 1]!; k++) {
      const nb = mesh.nbrIndex[k]!;
      const dx = mesh.x[c]! - mesh.x[nb]!;
      if (dx <= 0) continue;
      const dy = mesh.y[c]! - mesh.y[nb]!;
      const weight = dx / Math.hypot(dx, dy);
      h += humidity[nb]! * weight;
      w += weight;
    }
    h = w > 0 ? h / w : 1;

    const wet = baseWetness(latitude[c]!);
    if (elev.water[c]) {
      // Evaporation tops the air up, more where it is warm.
      const evap = 0.12 + 0.18 * Math.min(1, Math.max(0, temperature[c]! / 25));
      h = Math.min(1, h + (1 - h) * evap);
      rainfall[c] = 1200 * h * wet;
    } else {
      // Rising air holds less: the excess falls on the windward slope.
      const capacity = 1 - 0.9 * Math.max(0, elev.elevation[c]!);
      let orographic = 0;
      if (h > capacity) {
        orographic = h - capacity;
        h = capacity;
      }
      // Ordinary rain everywhere, scaled by the latitude band.
      const ordinary = h * 0.06 * (0.3 + wet);
      h -= ordinary * 0.8;
      rainfall[c] = 24000 * ordinary + 3000 * orographic;
    }
    humidity[c] = h;
  }

  return { latitude, temperature, rainfall };
}
