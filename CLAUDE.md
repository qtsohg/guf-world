# Working on Guf-world

Read `docs/DESIGN.md` before changing anything. These rules come from it.

- **No equilibrium loops in geography.** Every geography stage is a fixed number of passes over the cells. If something seems to need "iterate until it settles", use a lookup or one ordered sweep instead. (The earlier attempt died tuning a cell-to-cell wind model.)
- **History is the product.** When in doubt, spend effort on the history sim and the city pages, not on more realistic terrain.
- **`src/gen` has no DOM.** It must run in a Web Worker and in Node. Its tsconfig has no DOM lib on purpose.
- **Determinism.** Use the seeded RNG sub-streams (`rng.fork('stage-or-system', year?)`), never `Math.random()`. Same seed + settings + generator version must give the same world.
- **Stable seams.** Stages read and write plain typed arrays on cells. Don't reach into another stage's internals.
- **Every claim links to an event.** Text on city, realm and figure pages is generated from recorded events and their facts; don't invent text that has no event behind it.
- **Two versions.** Every pull request raises `version` in `package.json` (shown in the header): the middle number for something new, the last for a fix. `GENERATOR_VERSION` goes up only when the same seed would give another world; saved worlds and share links depend on it.
- **Check the chronicle.** After changing the history sim, run `worldgen chronicle` on a few seeds and read it.
- **Golden seeds.** If a golden-seed test fails, decide whether the change was intended before refreshing the goldens.
- **One world API.** UI, CLI, exports (and later the AI) read the world only through `src/gen/api`. Don't reach into raw tables from the UI.
- **History edits are data.** Story changes are interventions passed into the sim, never patches to its output. DM notes and retcons live in the DM layer and must survive regeneration.
- **Generic fantasy only.** Use generic and SRD (CC-BY) creatures and terms, no other proprietary D&D content.
