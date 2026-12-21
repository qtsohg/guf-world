import { createNoise2D } from 'simplex-noise';
import type { Rng } from './rng';

/** Seeded fractal noise in about [-1, 1]. `scale` is the feature size in km. */
export function fbm2D(rng: Rng, scale: number, octaves = 5, persistence = 0.5) {
  const noise = createNoise2D(() => rng.next());
  // Random offsets so different forks never share a pattern near the origin.
  const ox = rng.range(-1e4, 1e4);
  const oy = rng.range(-1e4, 1e4);
  let norm = 0;
  for (let o = 0, amp = 1; o < octaves; o++, amp *= persistence) norm += amp;
  return (x: number, y: number): number => {
    let sum = 0;
    let amp = 1;
    let freq = 1 / scale;
    for (let o = 0; o < octaves; o++) {
      sum += amp * noise((x + ox) * freq, (y + oy) * freq);
      amp *= persistence;
      freq *= 2;
    }
    return sum / norm;
  };
}
