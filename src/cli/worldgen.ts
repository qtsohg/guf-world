/**
 * worldgen: the generator from the command line (DESIGN.md §10).
 *
 *   npm run worldgen -- generate --seed 42 [--cells 16000] [--json]
 *
 * `chronicle` and `render` arrive with M1 and M2.
 */
import { parseArgs } from 'node:util';
import { worldApi } from '../gen/api';
import { stageHashes } from '../gen/hash';
import { generateWorld } from '../gen/pipeline';

const USAGE = `usage: worldgen generate --seed <seed> [--cells <n>] [--json]`;

function main(argv: string[]): number {
  const [command, ...rest] = argv;
  const { values } = parseArgs({
    args: rest,
    options: {
      seed: { type: 'string', default: '42' },
      cells: { type: 'string' },
      json: { type: 'boolean', default: false },
    },
  });

  if (command !== 'generate') {
    console.error(USAGE);
    return command ? 1 : 0;
  }

  const world = generateWorld({
    seed: values.seed,
    ...(values.cells ? { cells: Number(values.cells) } : {}),
  });
  const summary = worldApi(world).summary();
  const hashes = stageHashes(world);

  if (values.json) {
    console.log(JSON.stringify({ ...summary, hashes }, null, 2));
    return 0;
  }
  console.log(`Guf-world v${summary.version}, seed "${summary.seed}"`);
  console.log(`  map        ${summary.sizeKm[0]} x ${summary.sizeKm[1]} km`);
  console.log(`  cells      ${summary.cells.toLocaleString()} (~${Math.sqrt(summary.meanCellAreaKm2).toFixed(0)} km across)`);
  console.log(`  neighbours ${summary.meanNeighbours.toFixed(2)} per cell on average`);
  for (const [stage, ms] of Object.entries(summary.timingsMs)) {
    console.log(`  ${stage.padEnd(10)} ${ms.toFixed(0)} ms, hash ${hashes[stage]}`);
  }
  return 0;
}

process.exitCode = main(process.argv.slice(2));
