/**
 * Seeded randomness for the generator.
 *
 * `Math.random()` is never used in `src/gen`. Every stage and history system
 * gets its own sub-stream from `rng.fork(name, ...keys)`, so adding a draw in
 * one system never reshuffles another (see DESIGN.md §10).
 */

/** 32-bit string hash (cyrb53 folded to 4 words), used to turn seeds and names into state. */
export function hashString(text: string): [number, number, number, number] {
  let h1 = 0x6a09e667 ^ text.length;
  let h2 = 0xbb67ae85 ^ text.length;
  let h3 = 0x3c6ef372 ^ text.length;
  let h4 = 0xa54ff53a ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const k = text.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

export class Rng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;
  /** The text this stream was derived from, kept so forks are stable. */
  readonly path: string;

  constructor(seed: string | number, path?: string) {
    this.path = path ?? `seed:${seed}`;
    [this.a, this.b, this.c, this.d] = hashString(this.path);
    // Warm up so near-identical seeds diverge quickly.
    for (let i = 0; i < 15; i++) this.nextUint32();
  }

  /**
   * A new, independent stream named after a stage or system (and optionally a
   * year or id). Depends only on this stream's path and the keys, never on how
   * many numbers have been drawn from this stream.
   */
  fork(name: string, ...keys: (string | number)[]): Rng {
    const suffix = keys.length ? `${name}:${keys.join(':')}` : name;
    return new Rng(0, `${this.path}/${suffix}`);
  }

  /** sfc32. */
  nextUint32(): number {
    const t = (((this.a + this.b) | 0) + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.c = (this.c + t) | 0;
    return t >>> 0;
  }

  /** Uniform in [0, 1). */
  next(): number {
    return this.nextUint32() / 4294967296;
  }

  /** Uniform in [min, max). */
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** Integer in [min, max] inclusive. */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('pick() from an empty list');
    return items[Math.floor(this.next() * items.length)]!;
  }

  /** Fisher-Yates, in place. */
  shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [items[i], items[j]] = [items[j]!, items[i]!];
    }
    return items;
  }
}
