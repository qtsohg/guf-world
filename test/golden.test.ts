import { describe, expect, it } from 'vitest';
import { stageHashes } from '../src/gen/hash';
import { generateWorld } from '../src/gen/pipeline';
import { GENERATOR_VERSION } from '../src/gen/settings';

/**
 * Golden seeds (DESIGN.md §10). If one fails, decide whether the change was
 * intended. If it was, bump GENERATOR_VERSION when output changes for users,
 * then refresh with:  npx vitest run test/golden.test.ts -u
 */
const GOLDEN_SEEDS = ['42', 'ironspine', 'deepford'];

describe(`golden seeds (generator v${GENERATOR_VERSION})`, () => {
  for (const seed of GOLDEN_SEEDS) {
    it(`seed "${seed}" is unchanged`, () => {
      expect(stageHashes(generateWorld({ seed }))).toMatchSnapshot();
    });
  }
});
