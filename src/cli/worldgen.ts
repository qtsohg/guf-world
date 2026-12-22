/**
 * worldgen: the generator from the command line (DESIGN.md §10).
 *
 *   npm run worldgen -- generate  --seed 42 [--cells 16000] [--json]
 *   npm run worldgen -- chronicle --seed 42 [--min 0.3] [--all] [--history-seed x]
 *   npm run worldgen -- town      --seed 42 --name Deepford [--year 150]
 *   npm run worldgen -- export    --seed 42 [--out folder]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { gazetteer, toMarkdown } from '../export/gazetteer';
import { rawData } from '../export/raw';
import { vault } from '../export/vault';
import { fileName } from '../export/words';
import { zip } from '../export/zip';
import { worldApi, type EventView } from '../gen/api';
import { stageHashes } from '../gen/hash';
import { generateWorld } from '../gen/pipeline';

const USAGE = `usage:
  worldgen generate  --seed <seed> [--cells <n>] [--json]
  worldgen chronicle --seed <seed> [--min <0..1>] [--all] [--history-seed <seed>]
  worldgen town      --seed <seed> --name <town> [--year <y>]
  worldgen export    --seed <seed> [--out <folder>]   (world file, gazetteer, Obsidian vault, raw data)`;

function main(argv: string[]): number {
  const [command, ...rest] = argv;
  const { values } = parseArgs({
    args: rest,
    options: {
      seed: { type: 'string', default: '42' },
      'history-seed': { type: 'string', default: '' },
      cells: { type: 'string' },
      years: { type: 'string' },
      json: { type: 'boolean', default: false },
      min: { type: 'string', default: '0.3' },
      all: { type: 'boolean', default: false },
      name: { type: 'string', default: '' },
      year: { type: 'string' },
      out: { type: 'string', default: '.' },
    },
  });

  if (!command || !['generate', 'chronicle', 'town', 'export'].includes(command)) {
    console.error(USAGE);
    return command ? 1 : 0;
  }

  const world = generateWorld({
    seed: values.seed,
    historySeed: values['history-seed'],
    ...(values.cells ? { cells: Number(values.cells) } : {}),
    ...(values.years ? { historyYears: Number(values.years) } : {}),
  });
  const api = worldApi(world);

  if (command === 'generate') return printSummary(world, api, values.json);
  if (command === 'export') return writeExports(api, values.out);
  if (command === 'chronicle') return printChronicle(api, values.all ? 0 : Number(values.min));
  return printTown(api, values.name, values.year === undefined ? api.years - 1 : Number(values.year));
}

function writeExports(api: ReturnType<typeof worldApi>, folder: string): number {
  mkdirSync(folder, { recursive: true });
  const write = (ending: string, data: string | Uint8Array) => {
    const path = join(folder, fileName(api, ending));
    writeFileSync(path, data);
    console.log(path);
  };
  write('.gufworld', gzipSync(api.pack()));
  write('.md', toMarkdown(api, gazetteer(api)));
  write('-obsidian.zip', zip(vault(api)));
  write('.json', rawData(api));
  return 0;
}

function printSummary(world: ReturnType<typeof generateWorld>, api: ReturnType<typeof worldApi>, json: boolean): number {
  const summary = api.summary();
  const hashes = stageHashes(world);
  if (json) {
    console.log(JSON.stringify({ ...summary, hashes }, null, 2));
    return 0;
  }
  console.log(`Guf-world v${summary.version}, seed "${summary.seed}"`);
  console.log(`  map         ${summary.sizeKm[0]} x ${summary.sizeKm[1]} km, ${(summary.landShare * 100).toFixed(0)}% land`);
  console.log(`  cells       ${summary.cells.toLocaleString()} (~${Math.sqrt(summary.meanCellAreaKm2).toFixed(0)} km across)`);
  console.log(`  history     ${api.years} years: ${summary.realms} realms, ${summary.settlements} settlements, ${summary.events} events`);
  for (const [stage, ms] of Object.entries(summary.timingsMs)) {
    console.log(`  ${stage.padEnd(11)} ${ms.toFixed(0).padStart(5)} ms   ${hashes[stage]}`);
  }
  return 0;
}

function printChronicle(api: ReturnType<typeof worldApi>, min: number): number {
  console.log(`THE CHRONICLE OF SEED "${api.seed}" (${api.years} years, events with importance ≥ ${min})\n`);
  console.log('Realms:');
  for (const r of api.realms()) {
    const end = r.fell === null ? 'endures' : `fell in ${r.fell}`;
    console.log(`  ${r.name} (${r.race}), founded ${r.founded}, ${end}`);
  }
  let lastCentury = -1;
  let lastYear = -1;
  for (const e of api.chronicle(min)) {
    const century = Math.floor(e.year / 100);
    if (century !== lastCentury) {
      console.log(`\n— Years ${century * 100} to ${century * 100 + 99} —`);
      lastCentury = century;
    }
    const year = e.year === lastYear ? '' : String(e.year);
    lastYear = e.year;
    console.log(`${year.padStart(5)}  ${stars(e)} ${e.text}`);
  }
  return 0;
}

function stars(e: EventView): string {
  return e.importance >= 0.75 ? '***' : e.importance >= 0.5 ? '** ' : e.importance >= 0.3 ? '*  ' : '   ';
}

function printTown(api: ReturnType<typeof worldApi>, name: string, year: number): number {
  const all = api.settlementsAt(api.years - 1);
  const match = all.find((s) => s.name.toLowerCase() === name.toLowerCase());
  if (!match) {
    console.error(`No settlement called "${name}". Some names: ${all.slice(0, 12).map((s) => s.name).join(', ')}`);
    return 1;
  }
  const page = api.settlementPage(match.id, year);
  console.log(`${page.name}${page.meaning ? ` (${page.meaning})` : ''}, a ${page.raceName} settlement, as of year ${year}`);
  if (page.state) console.log(`  ${page.state.tier}, about ${page.state.population.toLocaleString('en-GB')} people, held by the ${page.realm?.name}`);
  else console.log('  not yet founded');
  console.log(`\nWhy it's here\n  ${page.whyHere.event.year}: ${page.whyHere.event.text}`);
  console.log('\nKey moments');
  for (const e of page.keyMoments) console.log(`  ${e.year}: ${e.text}`);
  if (page.inns.length) console.log('\nInns');
  for (const i of page.inns) {
    console.log(`  ${i.name} (${i.qualityName}, ${i.price}), kept by ${i.keeper.name}, who ${i.keeper.habit}`);
    for (const r of i.rumours) console.log(`    "${r.text}"`);
  }
  if (page.hooks.length) console.log('\nHooks');
  for (const k of page.hooks) console.log(`  ${k.title} (${k.where}): ${k.because.text} ${k.goal}`);
  if (page.dungeon) {
    console.log(`\nInside the ruin: ${page.dungeon.sizeName}`);
    for (const x of page.dungeon.places) console.log(`  ${x.name}: ${x.line.text}`);
    for (const x of page.dungeon.treasures) console.log(`  ${x.line.text}`);
    console.log(`  Perhaps ${page.dungeon.tenants}`);
  }
  console.log('\nHeld by');
  for (const o of page.owners) console.log(`  from ${o.from}: ${o.realm.name}`);
  return 0;
}

process.exitCode = main(process.argv.slice(2));
