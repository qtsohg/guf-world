# Guf-world

A Dwarf Fortress-style fantasy world generator for the browser. It grows a world from a seed (plates, mountains, climate, rivers, biomes), settles it with peoples, lets centuries of history play out, and shows the result as a fantasy atlas you can scrub through time. Click a city to learn why it's there, what happened to it, and which inn to drink in. Built for running D&D campaigns.

![UI wireframe](docs/img/ui-wireframe.svg)

**Status:** milestone 1 (first breath): crude geography (noise continents, climate sweep, rivers, biomes), humans, dwarves and elves, 300 years of simulated history, and a map you can scrub through time with clickable town pages. See the [build plan](docs/DESIGN.md#11-build-plan).

## Running it

Needs Node 22.

```sh
npm install
npm run dev          # the app at http://localhost:5173, e.g. #seed=42&cells=16000
npm run check        # typecheck, tests, build (what CI runs)
npm run worldgen -- generate --seed 42            # summary and per-stage hashes
npm run worldgen -- chronicle --seed 42 --min 0.5 # read the history as text
npm run worldgen -- town --seed 42 --name Fieldwall --year 150
```

Share links carry the seed, the history seed, the year and the open town, e.g. `#seed=42&year=150&town=0`.

The generator lives in `src/gen` and has no DOM, so it runs in a Web Worker in the app and in Node for the CLI and tests. The UI reads the world only through `src/gen/api`.

## Deploying

Pushes to `main` deploy to Cloudflare Workers (static assets, see `wrangler.jsonc`) once the repository has the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Until then the deploy job is skipped.

- [Design](docs/DESIGN.md): pipeline, climate model, history simulation, map style, UI, export, stack and build plan.
