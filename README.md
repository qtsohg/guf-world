# Guf-world

A Dwarf Fortress-style fantasy world generator for the browser. It grows a world from a seed (plates, mountains, climate, rivers, biomes), settles it with peoples, lets centuries of history play out, and shows the result as a fantasy atlas you can scrub through time. Click a city to learn why it's there, what happened to it, and which inn to drink in. Built for running D&D campaigns.

![UI wireframe](docs/img/ui-wireframe.svg)

**Status:** milestone 4 complete. Part 4: seven peoples (plus lizardfolk and kobolds), one slider per race, presets and history length in a Peoples panel. Part 3 (beasts, heroes, artifacts and faith): dragons, giants, trolls, hydras and liches with lairs, raids, hoards and the heroes who slay them; named treasures that are made, taken, lost and found; faiths, temples and schisms. Part 2 (disasters, eras and the History page): eruptions, quakes, waves, floods, plague, fires, winters and falling stars with scars on the map; named ages on the timeline; a History page. Part 1 (realms and rulers): governments, rulers and succession, civil wars, grudges, alliances, sea colonies, and realm and person pages. Before that, milestone 3 (real ground): tectonic plates and the mountains they raise, volcanoes, lakes and salt flats, light erosion, wind bands, alpine, glacier, marsh and salt-flat ground, ores and strategic sites that the history uses, and debug layers for all of it. Before that, milestone 2 (make it pretty): the Atlas map style, with named forests, ranges, hills, deserts, plains, seas and lakes you can click, roads and sea routes grown from the history's trade, atlas symbols and labels, pan and zoom, and Political and Debug styles. Under it, milestone 1's crude geography, three peoples and 300 years of history with town pages. See the [build plan](docs/DESIGN.md#11-build-plan).

## Running it

Needs Node 22.

```sh
npm install
npm run dev          # the app at http://localhost:5173, e.g. #seed=42&cells=16000
npm run check        # typecheck, tests, build (what CI runs)
npm run worldgen -- generate --seed 42            # summary and per-stage hashes
npm run worldgen -- chronicle --seed 42 --min 0.5 # read the history as text
npm run worldgen -- town --seed 42 --name Fieldwall --year 150
npm run worldgen -- export --seed 42 --out ./out     # world file, gazetteer, Obsidian vault, raw data
```

Share links carry the seed, the history seed, the year, the open town or region and the map style, e.g. `#seed=42&year=150&town=0` or `#seed=42&region=3&style=political`.

On the map: scroll or use + and − to zoom, drag to pan, double-click to zoom in, click a town or a region to open its page.

The generator lives in `src/gen` and has no DOM, so it runs in a Web Worker in the app and in Node for the CLI and tests. The UI reads the world only through `src/gen/api`.

## Deploying

Pushes to `main` deploy to Cloudflare Workers (static assets, see `wrangler.jsonc`) once the repository has the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Until then the deploy job is skipped.

- [Design](docs/DESIGN.md): pipeline, climate model, history simulation, map style, UI, export, stack and build plan.
