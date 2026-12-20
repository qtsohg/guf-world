# Guf-world: design

*Status: draft v0.3, 20 Dec 2026. Owner: qtsohg. Decided: one big region, not a whole planet. Map style set from qtsohg's reference maps.*

A web app that grows a fantasy world from a seed, the way Dwarf Fortress does: plates push up mountains, wind and rain decide where the forests and deserts go, rivers find the sea, peoples settle where it makes sense, and then centuries of history play out. What you get at the end is one good-looking fantasy map you can scrub through time, and a city you can click to learn why it exists, what happened there, and which inn to drink in.

---

## TL;DR

```mermaid
flowchart LR
    S([seed + settings]) --> G
    subgraph G [Geography, runs once]
        direction TB
        M[1 Mesh<br/>Voronoi cells] --> T[2 Tectonics<br/>plates, mountains]
        T --> E[3 Elevation<br/>sea level, lakes]
        E --> C[4 Climate<br/>temp, wind, rain]
        C --> R[5 Rivers]
        R --> B[6 Biomes]
        B --> X[7 Resources<br/>and sites]
    end
    G --> P[8 Peoples<br/>races seeded]
    P --> H[[9 History sim<br/>year by year]]
    H --> L[10 Lore<br/>names, stories, inns]
    L --> UI[[Map + timeline + city pages + export]]
```

- **Every layer is "good enough to look right", not physically right.** The climate is three latitude lookups plus one sweep. No wind simulation. That is where the last attempts died.
- **History is the product.** The first milestone reaches a working history sim on deliberately crude terrain. Real tectonics comes later, behind a stable interface.
- **Everything is recorded as linked events.** "Why is this town here?" is answered by the founding event's stored reasons; "what happened here?" is a query over events that touch the place.
- **Deterministic.** Same seed, settings and generator version give the same world. You can also re-roll only the history and keep the land.
- **Stack:** TypeScript, Vite, React, a map drawn in Canvas and SVG layers, generation in a Web Worker, static hosting. No backend for v1.

---

## 1. What we're building

### Goals

| # | Goal | How we'll know |
|---|------|----------------|
| G1 | A plausible world from a seed: continents, mountains, rivers, climates, biomes | Mountains sit on plate edges, deserts sit in rain shadows and the 30° belt, every river reaches a sea or lake |
| G2 | Peoples settle for reasons, and history plays out on its own | Reading the chronicle of a random seed is interesting, not samey |
| G3 | One map that looks like a fantasy atlas, in a few styles | You'd happily put it on a screen at a D&D table |
| G4 | Jump to any year and see only that year's highlights | Scrubber with eras, top events per year, map shows borders/ruins as they were |
| G5 | Click a city: why it's here, its key moments, notable people, its best inns, adventure hooks | Every claim on the city page links back to a real simulated event |
| G6 | Keep and revisit worlds; export for D&D | Saved world library, PNG/SVG map, gazetteer, JSON |
| G7 | Light influence on the mix of peoples | Sliders and presets such as "dwarf-dominated" |

### Non-goals for v1 (see [Backlog](#12-backlog-deliberately-not-now))

- A physically simulated atmosphere, ocean currents or seasons.
- Geologic time-lapse of drifting continents. Plates are static with drift vectors; the drift is told as myth and geology text.
- Evolution and pre-sapient eras. History starts when the peoples awaken or arrive.
- Local maps of a single city or dungeon.
- Accounts, cloud saves, multiplayer.

---

## 2. Lessons from the earlier attempts

The Unity prototype stalled in a cell-to-cell wind model: wind in one cell pushes into the next, and the decay and balance never settled. Nothing wrong with the ambition; the problem was an open-ended tuning loop sitting in front of the part that mattered.

Principles that follow from that:

1. **No equilibrium loops in geography.** Each stage is a fixed number of passes over the cells. If something needs "iterate until it settles", replace it with a lookup or a single ordered sweep.
2. **Time-box tuning.** Each stage has a short "looks right" checklist. When it passes, move on. Tuning knobs live in a debug panel for later.
3. **Vertical slice first.** Crude everything, end to end, before any layer gets good.
4. **Stable seams.** Every stage reads and writes plain arrays on cells. Swapping noise-continents for tectonics in milestone 3 touches one stage.
5. **Read the chronicle, not just the map.** A CLI prints a world's history as text, so quality can be judged (by you or by an AI) without the UI.

---

## 3. The pipeline

Each stage is a pure function `(world, rng) => additions`. Stages run in a Web Worker, report progress, and can be re-run from any point. Changing rain parameters re-runs stages 4 onwards; "re-roll history" re-runs 8 onwards with a different history seed.

```ts
interface Stage<In, Out> {
  id: 'mesh' | 'tectonics' | 'elevation' | 'climate' | 'rivers' | 'biomes'
    | 'resources' | 'peoples' | 'history' | 'lore';
  run(world: In, rng: Rng, settings: Settings): Out;
}
```

Cell data is stored struct-of-arrays (`Float32Array elevation`, `Uint8Array biome`, ...) so it's fast, small, and can be transferred to and from the worker without copying. Entities from history (settlements, figures, events) are plain object tables because there are only thousands of them, not tens of thousands.

---

## 4. Layer by layer

### 4.1 Mesh: Voronoi cells

- **Points:** jittered grid plus one round of Lloyd relaxation. Even spacing, no clumps, cheap. Default 16k cells; a "detail" setting ranges from 4k to 64k.
- **Triangulation:** `d3-delaunay` (Delaunator). Voronoi cells are the regions; Delaunay edges are the neighbour graph.
- **Neighbours:** stored compressed (one offsets array plus one indices array), which every later stage uses for flood fills, sweeps and pathfinding.
- **Scale:** the default map is roughly 4,000 × 2,500 km, so a cell is about 25 km across, about a day's walk. That keeps travel times meaningful for D&D.
- **Geometry-agnostic seam:** later stages only use neighbours, area, position and latitude. If we want a whole planet later, a sphere mesh can replace this stage and only rendering needs to know.

### 4.2 Tectonics: where the mountains come from

1. Pick 8 to 16 plate seeds and grow them over the neighbour graph with a randomised flood fill, which gives irregular, natural plate shapes.
2. Each plate gets a type (continental or oceanic, picked so continents cover roughly the target land share), a drift vector, and a base height.
3. Along every boundary, split the plates' relative motion into **pushing together**, **pulling apart** and **sliding past**:

| Boundary | Result | Earth example |
|---|---|---|
| Continent hits continent | Tall, wide range | Himalaya |
| Ocean dives under continent | Coastal range, volcanoes, offshore trench | Andes |
| Ocean hits ocean | Volcanic island arc | Japan |
| Continent pulls apart | Rift valley, long lakes | East Africa |
| Ocean pulls apart | Mid-ocean ridge | Mid-Atlantic |
| Sliding past | Fault lines, broken hills | California |

4. Uplift fades with distance from the boundary (a breadth-first distance field), with a steeper profile on the over-riding side.
5. A few random **hotspots** make island chains and lone volcanoes.
6. Layered noise and a little domain warping break up anything too smooth.

Output also includes a **geology record**: named ranges, volcanoes, rifts, and which plates made them. The lore stage turns that into creation myths ("the Ironspine is the spine of the titan Durn, who fell when the Vael and Morrow lands collided").

### 4.3 Elevation, sea level, lakes, erosion

- **Sea level** is a percentile, so "35% land" is always 35% land.
- **Depressions:** Priority-Flood fills pits so all water drains somewhere. Large basins are kept as lakes; in dry areas they become salt lakes and flats.
- **Erosion (milestone 3, optional):** a few passes of simple stream-power erosion carve valleys and give rivers that branching, tree-like look. Fixed passes, no convergence loop.

### 4.4 Climate: three lookups and one sweep

![Climate model](img/climate-model.svg)

| Ingredient | Rule |
|---|---|
| Temperature | Curve by latitude, minus 6.5 °C per km of height, pulled a little toward mild near coasts |
| Wind direction | Lookup by latitude band: trade winds (0–30°) blow west, westerlies (30–60°) blow east, polar easterlies (60–90°) blow west |
| Base wetness | Lookup by latitude: wet at the equator and at 60° (storm track), dry at 30° (desert belt) and at the poles |
| Rain | **One ordered sweep** per wind band (below) |

**The sweep** (after Red Blob Games' mapgen4):

1. Sort the cells in a band by how far downwind they are.
2. Visit each cell once, in that order. It takes its humidity from its upwind neighbours.
3. Over water, humidity is topped up by evaporation (more when warm).
4. Over land, the air can hold less the higher it is pushed. The excess falls as rain, which is what makes wet windward slopes and dry rain shadows.
5. A small share of humidity falls as ordinary rain everywhere, scaled by the band's base wetness.

That's it. It's one pass, it's deterministic, and there's nothing to balance. Known quirk: moisture can slip through a mountain gap and leave a green strip in a desert. We'll keep it as a feature (it makes for nice oasis valleys).

### 4.5 Rivers

- Each land cell drains to its lowest neighbour (guaranteed by the pit filling).
- Visit cells from highest to lowest and pass each cell's rain downstream. The running total is the river flow.
- A cell becomes a river once its flow passes a threshold. Width grows with the square root of flow.
- Rivers are drawn as smoothed lines through cell centres, tapering toward the source.

### 4.6 Biomes

A Whittaker lookup on (temperature, rainfall), with a few overrides:

| | Dry | Moderate | Wet | Very wet |
|---|---|---|---|---|
| **Hot** | Hot desert | Savanna | Tropical seasonal forest | Tropical rainforest |
| **Warm** | Shrubland | Grassland | Temperate forest | Temperate rainforest |
| **Cool** | Cold desert / steppe | Grassland | Mixed forest | Mixed forest |
| **Cold** | Tundra | Tundra | Taiga | Taiga |
| **Frozen** | Ice | Ice | Ice | Ice |

Overrides: high and steep cells become alpine or glacier; flat, wet cells next to rivers or lakes become marsh. Each biome carries yields (food, timber, stone, game) used by the history sim.

### 4.7 Resources and sites

Placed before history so peoples have reasons to go places:

- **Ores** in mountains and hills by tectonic type: iron and copper common, silver and gold rarer, mithril and adamantine very rare and deep.
- **Fertile land** on river floodplains and deltas; **fish** along shallow coasts; **timber**; **salt** in dry lake beds; **gems**.
- **Strategic spots:** river fords, natural harbours, mountain passes, defensible hills, river confluences.
- **Old places:** a handful of pre-history ruins, monster lairs and ley-line nexuses, which seed later legends.

### 4.8 Peoples

Races are data, not code, so adding one is a JSON entry:

```ts
const dwarf: Race = {
  id: 'dwarf', lifespan: [150, 350], growth: 0.6,
  habitat: { biomes: { alpine: 1, hills: 0.9, taiga: 0.4 }, elevation: [0.5, 1] },
  wants: { ore: 0.9, stone: 0.7, water: 0.3 },
  temperament: { aggression: 0.5, expansion: 0.4, trade: 0.8, xenophilia: 0.3, piety: 0.5 },
  settlementTypes: ['hold', 'mine', 'fortress', 'town'],
  governments: ['clan-kingdom', 'council-of-elders'],
  language: 'dwarvish-like',
};
```

- **Default races:** humans, dwarves, elves, halflings, gnomes, orcs, goblins. Optional: lizardfolk, kobolds, and others. **Monsters** (dragons, giants, trolls, hydras, liches) act like Dwarf Fortress megabeasts. We stick to generic and SRD (CC-BY) creatures so exports are safe to share.
- **Influence:** one weight slider per race (0 = absent, 1 = normal, 3 = dominant) plus presets: *Classic*, *Under the Mountain* (dwarf-heavy), *Age of Men*, *The Fading* (elder races declining), *Monstrous Frontier*.
- **Seeding:** each race gets a number of founding cultures based on its weight, placed on the best-scoring cells for that race and kept apart from each other.
- **Cultures:** each founding group gets a name, a naming language, values (the things it admires and despises), and a religion drawn from a generated pantheon.

### 4.9 History: the heart of it

#### Shape

- One tick per year; some systems run every 5 or 10 years. Default length 500 years (100 to 2,000 selectable).
- The whole history is computed up front in the worker, then explored. Playback is an animation over recorded data, not a live sim, so scrubbing is instant.

#### Entities

| Entity | Key fields |
|---|---|
| **Settlement** | cell, type and size tier, population by race, prosperity, defence, owner over time, buildings (temple, walls, **inns**), status (thriving, declining, ruined, abandoned), founding reasons |
| **Realm** | name, culture, government, ruler, capital, settlements, relations with other realms, treasury, army, religion |
| **Culture** | race, language, values, religion; can split off a daughter culture |
| **Figure** | name, race, birth/death, traits, role (ruler, general, hero, priest, mage, artisan, innkeeper, villain), goal, relationships, deeds |
| **Beast** | kind, name, lair, age, kills, hoard |
| **Artifact** | name, kind, maker, year, holders, current location (often a battlefield, ruin or hoard: treasure hooks) |
| **Route** | path over cells, endpoints, traffic. Busy routes become roads |
| **Event** | see [Events and causes](#events-and-causes) |

**Figures are generated on demand.** A figure only exists when an event needs a protagonist: a ruler, the general who won, the hero who killed the dragon, the innkeeper who owns the best inn. That keeps the cast small and means everyone who exists did something.

#### The yearly loop

```mermaid
flowchart TD
    A[Harvest and disasters<br/>drought, plague, eruption, flood] --> B[People<br/>growth, famine, migration]
    B --> C[Expansion<br/>found new settlements, with reasons]
    C --> D[Territory<br/>borders follow terrain]
    D --> E[Trade<br/>routes, roads, prosperity]
    E --> F[Diplomacy<br/>relations drift, alliances, grudges]
    F --> G[War<br/>declare, battles, sieges, conquest, razing]
    G --> H[Politics<br/>deaths, succession, civil war, collapse]
    H --> I[Heroes, villains and beasts<br/>quests, raids, slayings]
    I --> J[Faith and culture<br/>temples, schisms, drift]
    J --> K[(Record events)]
    K -->|next year| A
```

| System | Core rule (v1) |
|---|---|
| Harvest | Yield per settlement = biome yields × climate luck (bad years are regional, so famines hit neighbours together) |
| People | Logistic growth toward a capacity set by yields and trade; famine kills and pushes migration |
| Expansion | Overcrowded or ambitious settlements found new ones at the best site within reach (see below) |
| Territory | Each realm's influence spreads out from its settlements, slowed by mountains, rivers and sea, so borders land on ridges and rivers |
| Trade | Settlements in range link by least-cost paths; traffic builds roads and raises prosperity; ports link across water |
| Diplomacy | Relations drift: shared borders and rival claims push down, trade and marriages push up, old wars leave **grudges** that fade slowly |
| War | Declared when relations are bad and the odds look good (scaled by aggression). Battles weigh army size, leader skill, terrain and luck. Outcomes: conquest, razing (the town becomes a **ruin**), tribute, peace |
| Politics | Rulers age and die. Succession follows the government type; disputed successions can cause civil war and split a realm |
| Beasts | Dragons pick mountain lairs, raid towns in range, build hoards, and can be slain by heroes (legend events) |
| Faith | Temples spread along trade routes; isolated regions drift into schisms and new cultures |
| Inns | Towns past a size gain inns. An inn's reputation grows with road traffic and age; inns can burn in sieges |

#### Why a town is where it is

When a group founds a settlement, candidate sites are scored on named factors. The winning site's top factors are stored on the founding event, together with why the founders left.

| Pull factors (the site) | Push factors (the founders) |
|---|---|
| fresh water: river, lake, spring | overcrowding |
| farmland, fish, timber | famine |
| ore, stone, salt, gems | war refugees |
| defensible: hill, river bend, peninsula | exile or religious schism |
| trade: ford, harbour, pass, crossroads | a rush for gold or silver |
| the race's favourite terrain | a ruler's command (frontier fort, colony) |

That turns straight into prose: *"Founded in 288 by miners from Kazrum Hold, who had run out of room, at the only ford on the Silverrun below the copper hills."* It also names the place: a dwarven word for "deep" plus "ford".

#### Events and causes

Every change worth telling is one event:

```ts
interface HistEvent {
  id: number;
  year: number;
  type: 'settlement.founded' | 'war.declared' | 'battle' | 'settlement.razed'
      | 'ruler.died' | 'beast.raid' | 'beast.slain' | 'inn.opened' | /* ... */ string;
  actors: { role: 'attacker' | 'defender' | 'founder' | 'victim' | string; ref: EntityRef }[];
  place?: { cell: number; settlement?: number };
  causes: number[];          // ids of the events that led to this one
  facts: Record<string, string | number>;   // casualties, reasons, loot...
  importance: number;        // 0..1, computed after the run
}
```

Causes are what make the history feel like history instead of a list:

```mermaid
flowchart LR
    A["288 Deepford founded<br/>(copper, ford)"] --> B["395 Copper dispute<br/>Vael vs the Deepholds"]
    C["401 King Orrin insults<br/>the dwarf envoy"] --> D
    B --> D["412 Ironspine War declared"]
    D --> E["412 Battle of Ashen Ford<br/>Orrin killed, crown lost"]
    D --> F["412 Siege of Deepford<br/>Copper Kettle inn burns"]
    E --> G["413 Succession crisis in Vael"]
    F --> H["419 Deepford taken by Vael"]
```

#### What counts as a "key event"

Importance is computed after the run, so it can look forward:

```
importance = type weight × scale (people affected, size of realms) × fame of the actors × novelty (first of its kind)
           + 0.3 × sum of the importance of the events it caused
```

The last term is the trick. A minor insult that started a thirty-year war becomes important in hindsight, which is how history books work. Scores are normalised per century so quiet centuries still have highlights.

- **Year view:** the top 3 to 7 events of the chosen year, widening to a few years either side when a year is quiet.
- **City view:** the top events that touch that city.
- **Eras:** history is split where the world changes character (a great power rises or falls, a long war starts, a dragon age begins). Each era gets a name from its defining event: *Age of Founding*, *Age of Iron Crowns*, *The Dragon Winter*, *The Long Peace*. Eras are the coloured bands on the timeline.

#### Showing any year quickly

Every 25 years we store a keyframe: which realm owns each cell (two bytes per cell) and each settlement's state. Showing year Y means loading the keyframe before Y and replaying the few changes since. For 16k cells and 500 years that's well under a megabyte.

### 4.10 Lore: names, stories, inns

- **Naming languages** (after Martin O'Leary): each culture gets a sound set, syllable shapes and spelling rules, plus a small dictionary of root words ("iron", "hill", "deep", "ford"). Names are built from meanings, so they translate: *Kad Dumrak (Iron Hill)*. Rivers, ranges, seas, realms and people all use it.
- **Event prose:** each event type has several sentence templates, filled from the event's facts and actors and chained by causes. A small grammar (Tracery-style) adds variety.
- **City page:**
  1. *Why it's here* (founding event)
  2. *Key moments* (top events at this place)
  3. *Who's who* (current ruler, notable residents, famous dead)
  4. *Inns*: name ("The Drowned Lantern"), owner, quality, how long it's stood, and a **rumour** pulled from a real nearby event: an unslain beast, a lost artifact, a razed town nobody resettled, a missing heir
  5. *Hooks* for a DM, each linked to the event that makes it true
- **Ruins as dungeons:** every ruin knows who built it, who destroyed it and what was lost there. Free dungeon backstories.

---

## 5. The map

### References

On 20 Dec 2026 qtsohg shared four maps they love. They are style references only: the images are not in this repo, and no names or artwork from them go into the generator.

| # | Map | What to take from it |
|---|---|---|
| 1 | "The Known World", watercolour with an ornate side panel | Soft sage and cream palette, drifting clouds, a decorative panel |
| 2 | The Sword Coast (Wizards of the Coast, 2015) | Glowing shallows at every coast, dense forest masses, red roads |
| 3 | A clean illustrated map (Halden, Orveth, Juniper Sea) | Code-friendly glyphs: round and pointed trees, shaded peaks, red-roofed towns, dashed borders and sea routes |
| 4 | Faerûn (Wizards of the Coast) | Labels coloured by feature type, roads and tracks, a full legend |

What all four share, and so what every style here does:

1. **Land is coloured by what grows there**, not by who owns it. Realms are dashed borders with a light tint.
2. **Muted, natural colours**: sage, cream, tan, slate blue. Nothing saturated.
3. **Forests are dense masses**; **mountains are shaded peaks** lit from the upper left.
4. **Coasts read instantly**: a dark outline plus a lighter band of shallow water.
5. **Soft blends between biomes**, never hard cell edges.
6. **Serif labels**: realms in spaced capitals, ranges curved along the ridge, water in italics.
7. **History shows on the map**: roads, sea routes, forts, ruins.
8. **A frame**, compass rose and scale bar; a legend on exports.

### Atlas, the default style

Mostly map 3, with the labels and legend of map 4 and the shallows of map 2.

![Atlas style tile](img/style-tile.svg)

| Element | Treatment |
|---|---|
| Sea | Slate blue (`#91aeb0`), with a soft lighter glow of shallows along every coast |
| Coast | Smoothed outline in dark green-grey ink |
| Land | Biome colour wash (lowland sage, dry tan, highland beige, snow) blended softly across cell edges |
| Mountains | Peaks drawn by code from a few numbers (width, height, peak offset, snow), so no two match; lit side cream, shaded side grey-green; sized by elevation; drawn back to front |
| Hills | Small shaded bumps |
| Forests | Packed tree glyphs: round broadleaf, pointed conifer, palm, chosen by biome |
| Desert, marsh | Dune strokes, reed tufts |
| Rivers | Slate lines that taper toward the source |
| Roads, tracks, sea routes | Solid brown, dotted brown, dashed ink; all made by the history sim |
| Realms | Dash-dot border in brick red with a faint tint inside |
| Settlements | Small icons with red roofs: capital, city, town, village, port, dwarf hold, elf tree-city, fort, temple, ruin. Culture variants later |
| Labels | Realm brown, ranges brick red along the ridge, water slate italic, forests green italic, ruins grey italic; light halo for legibility; collisions resolved by importance |
| Frame | Double rule, cartouche with world name and year, compass rose, scale bar; legend on exports |

### Other styles

Each style is a palette, a glyph set and a few rules over the same world data.

| Style | After | When |
|---|---|---|
| **Atlas** (default) | Maps 3, 4, 2 | M2 |
| **Political** | | M2: flat realm colours, for reading borders |
| **Debug** | | M2: plates, wind, humidity, temperature, flow |
| **Storybook** | Map 1 | M6: watercolour sage and cream, ornate side panel, clouds |
| **Classic atlas** | Map 4 | M6: cream land, blue shallows, hatched brown ranges, full legend |
| **Relief** | | M6: hill-shaded physical map |
| **Painted** | Map 2 | Backlog: textures everywhere (swirled waves, canopy, rock), the heaviest to build |

### How it's drawn

The references settle a question the first draft left open. Packed forests mean a lot of glyphs: with 16k cells and about a third of the land forested, that's 10,000 to 20,000 trees. That's too many for SVG to pan smoothly, and soft biome blends are slow there too. So the map is drawn in layers:

| Layer | Drawn with | Why |
|---|---|---|
| Sea, shallows, biome wash, paper grain | Canvas, cached per zoom level | Blur and gradients are cheap on a canvas |
| Peaks, hills, trees, dunes, reeds | Canvas, back to front, cached per zoom level | Tens of thousands of shapes |
| Coast, rivers, roads, routes, borders | SVG | Crisp at any zoom; borders and roads change by year |
| Settlements, labels, battle markers | SVG | Clickable, curved text, change by year |

- **Level of detail:** small labels and glyphs appear only when zoomed in; glyph layers re-render at each zoom step.
- **Time-aware layers:** only the SVG layers change when you scrub, so scrubbing stays fast.
- **Export:** PNG draws every layer onto one large canvas. SVG export embeds the canvas layers as an image; fully vector SVG export can come later.
- **Checks:** the CLI renders the same layers in Node, so a seed's map can be compared side by side with reference map 3 during M2.

---

## 6. The app

![UI wireframe](img/ui-wireframe.svg)

| Area | Behaviour |
|---|---|
| Top bar | New world (seed, size, land share, latitude range, history length, race sliders/preset), **Re-roll history** (same land), Style, Export, Search |
| Map | Pan and zoom; hover for names; click a settlement, realm, ruin, battle or lair |
| Year panel | Era name plus the key events of the chosen year; clicking one flies the map to it and highlights who was involved |
| Detail panel | City page (as above), or realm, figure, beast or artifact pages, all cross-linked |
| Timeline | Era bands, event spikes sized by importance, draggable playhead, play button, jump to "now" |

Modes are just positions on the timeline: drag anywhere for "history", or jump to the end for "now". The city page works at any year and shows the city as it was then.

A **Legends** browser, in the spirit of Dwarf Fortress' legends mode, lists every realm, figure, war and artifact. It comes after the core screens.

---

## 7. Saving and export

| What | Format | Notes |
|---|---|---|
| World library | IndexedDB in the browser | Every generated world is kept with a thumbnail; reopen any time |
| World file | `.gufworld` (gzipped JSON with packed arrays) | The full world, so it reopens exactly even after the generator changes |
| Share link | URL with seed + settings + generator version | Regenerates the same world on the same version |
| Map image | PNG (any size) and SVG | Chosen style, labels on/off, optional hex or square travel grid |
| Gazetteer | Markdown and PDF | World overview, era timeline, realms, cities with stories, inns and hooks |
| Obsidian vault | Folder of Markdown notes | One note per city, realm, figure and era, wiki-linked: handy as a DM's notebook |
| Raw data | JSON | For other tools |

---

## 8. Architecture and stack

```mermaid
flowchart LR
    subgraph Browser
        subgraph Main [Main thread]
            UI[React UI<br/>panels, timeline] --> MAP[Map renderer<br/>Canvas + SVG layers]
            UI --> ST[(World store)]
            MAP --> ST
        end
        subgraph W [Web Worker]
            GEN[Generator<br/>stages 1-10]
        end
        UI -->|settings| GEN
        GEN -->|progress and world| ST
        ST --> IDB[(IndexedDB<br/>world library)]
    end
    CLI[Node CLI<br/>chronicle, renders, tests] --> GEN
```

| Concern | Pick | Why |
|---|---|---|
| Language | TypeScript (strict) | One language for generator and UI; the generator also runs in Node for tests and the CLI |
| Build | Vite 8 | Fast; Web Workers built in |
| UI | React 19 + Zustand | Familiar to every AI coding agent; the map itself is drawn by D3 outside React |
| Map | Canvas layers for terrain and glyphs, SVG (D3: `d3-zoom`, `d3-shape`) for lines, icons and labels | See [How it's drawn](#how-its-drawn) |
| Mesh | `d3-delaunay` (Delaunator) | Fast and proven |
| Noise | `simplex-noise` | Seedable |
| Randomness | Small seeded generator (sfc32) with named sub-streams | Changing one system doesn't reshuffle the others |
| Worker calls | Comlink | Typed calls into the worker |
| Storage | IndexedDB (`idb-keyval`) | World library |
| Tests | Vitest | Plus golden seeds (below) |
| Server-side render | `@resvg/resvg-js` | PNGs of the map from the CLI, for checks and for AI agents to look at |
| Hosting | Static site on Cloudflare | No backend needed; same setup as guf-games |

### Code layout

One package, with folder boundaries enforced by TypeScript config:

```
guf-world/
├─ src/
│  ├─ gen/          # no DOM allowed (its tsconfig has no DOM lib)
│  │  ├─ rng.ts  world.ts  pipeline.ts
│  │  ├─ mesh/  tectonics/  elevation/  climate/  rivers/  biomes/  resources/
│  │  ├─ peoples/   # races.json, cultures, seeding
│  │  ├─ history/   # entities, systems/, events, importance, eras, keyframes
│  │  └─ lore/      # languages, templates, city pages, inns
│  ├─ render/       # styles, code-drawn glyphs, canvas + SVG layers, labels
│  ├─ ui/           # React app: map view, timeline, panels, dialogs
│  ├─ worker/       # Comlink entry for the generator
│  └─ cli/          # worldgen generate | chronicle | render | export
├─ assets/glyphs/   # mountain, tree, icon SVGs
├─ test/            # unit tests + golden seeds
└─ docs/            # this file
```

---

## 9. Data model

```mermaid
erDiagram
    WORLD ||--o{ CELL : has
    WORLD ||--o{ REALM : has
    WORLD ||--o{ EVENT : records
    CELL ||--o| SETTLEMENT : hosts
    REALM ||--o{ SETTLEMENT : owns
    REALM }o--|| CULTURE : of
    CULTURE }o--|| RACE : of
    CULTURE }o--o| RELIGION : follows
    REALM ||--o{ FIGURE : "ruled by"
    SETTLEMENT ||--o{ INN : has
    INN }o--o| FIGURE : "kept by"
    FIGURE ||--o{ ARTIFACT : made
    BEAST }o--|| CELL : "lairs in"
    EVENT }o--o{ EVENT : "caused by"
    EVENT }o--o{ FIGURE : involves
    EVENT }o--o| SETTLEMENT : "happens at"
```

Cells live in typed arrays (elevation, temperature, rainfall, flow, biome, plate, owner per keyframe). Everything else is an id-keyed table. Ids are stable for the life of a world, so links in exports and the URL hash keep working.

---

## 10. Determinism and testing

- **Seeds:** the world seed derives one sub-stream per stage and, in history, per system per year (`hash(seed, 'war', year)`). Re-rolling history swaps only the history seed.
- **Golden seeds:** three fixed seeds have stored hashes of each stage's output. A change that alters a stage fails the test until the goldens are refreshed on purpose.
- **Invariants** (property tests over many seeds): every river ends in sea or lake; no settlement in water; no negative populations; every event's actors and places exist; every city page claim links to an event.
- **The chronicle CLI:** `worldgen chronicle --seed 42` prints the history as text. This is the main quality tool for the history sim and lets an AI iterate on it without a browser.
- **Debug renders:** `worldgen render --seed 42 --layer rainfall` writes a PNG, so climate and terrain can be eyeballed in CI or by an agent.
- **Performance budget** (default size, mid-range laptop): geography under 3 s, 500 years of history under 10 s, scrubbing a year under 50 ms.

---

## 11. Build plan

```mermaid
flowchart LR
    M0["M0 Skeleton<br/>repo, CI, mesh on screen"] --> M1
    M1["M1 First breath<br/>crude world + history v0<br/>scrubber + town pages"] --> M2
    M2["M2 Make it pretty<br/>Atlas style"] --> M3
    M3["M3 Real ground<br/>plates, lakes, erosion"] --> M4
    M4["M4 Deep history<br/>realms, figures, beasts, eras"] --> M5
    M5["M5 The tavern<br/>languages, stories, inns, export"] --> M6
    M6["M6 Polish<br/>styles, legends, library"]
    style M1 fill:#f6d27a,stroke:#8a6a1a,color:#000
```

Sizes are relative: S is an evening or two, M a few evenings, L a couple of weeks of evenings.

### M0: Skeleton (S)

- Vite + React + TypeScript app, Vitest, GitHub Actions (typecheck, test, build), deploy to Cloudflare.
- Seeded RNG with sub-streams.
- Mesh stage and a debug render of the Voronoi cells.
- **Done when:** the deployed page shows a Voronoi mesh, and changing the seed changes it.

### M1: First breath, the milestone to actually finish (M)

Deliberately crude geography, real (if simple) history, end to end.

| Area | Scope in M1 | Not yet |
|---|---|---|
| Land | Noise continents with edge falloff; sea level by percentile | Plates |
| Climate | Latitude temperature + the rain sweep | Wind bands (one wind direction is fine) |
| Water | Pit filling, flow, rivers | Lakes as features, erosion |
| Biomes | Whittaker lookup | Overrides |
| Peoples | Humans, dwarves, elves; about 8 founding groups | Sliders, other races |
| History | 300 years: growth, founding with reasons, territory, trade links, war, conquest, razing (about 9 event types) | Figures, beasts, religion, eras |
| Text | One template per event type; syllable names | Real languages |
| UI | Flat colour map with borders and dots, timeline with spikes, year panel, town page (why here, key moments) | Styles, export |
| Tools | `chronicle` CLI | Debug renders |

**Done when:** you open seed 42, drag to year 150, see two realms at war, click a town, and read why it was founded and who took it.

### M2: Make it pretty (M)

The Atlas style from the [style tile](img/style-tile.svg), on the layered Canvas + SVG renderer: biome wash with soft blends, glowing shallows, code-drawn peaks, hills and trees, the settlement icon set, roads and sea routes, feature-coloured labels, frame, compass, scale bar. Style switcher with Atlas, Political and Debug. This comes early on purpose: a good-looking map is motivation for everything after it.

**Done when:** a seed's map, side by side with reference map 3, looks like it belongs in the same atlas.

### M3: Real ground (M)

Tectonic plates and boundary types, hotspots, lakes and salt flats, light erosion, three wind bands, biome overrides, resources and strategic sites, the geology record. Debug layers for plates, wind, humidity, temperature, flow. Swaps in behind the M1 seams.

### M4: Deep history (L)

Realms with governments and rulers, figures on demand, diplomacy and grudges, succession and civil wars, heroes and villains, beasts and hoards, religions and schisms, artifacts, disasters tied to geography (eruptions at real volcanoes, floods on big rivers), roads, importance with hindsight, eras on the timeline. All seven default races, sliders and presets.

### M5: The tavern (L)

Naming languages with translations, event prose with variety, full city pages, inns with owners and rumours, ruins as dungeons with hooks, realm/figure/beast/artifact pages. Exports: PNG/SVG map, gazetteer (Markdown, PDF), world file, Obsidian vault. World library and re-roll history.

### M6: Polish (M)

Storybook, Classic atlas and Relief styles, Legends browser, history playback animation, performance work, a phone-friendly layout.

---

## 12. Backlog: deliberately not now

Each of these is fun, and each is a rabbit hole. They wait until M5 ships.

| Idea | Why it waits |
|---|---|
| Whole planet on a sphere, with a globe view | Mostly a mesh and rendering change thanks to the seam in 4.1; doesn't change history |
| Continents drifting over geologic time | Big cost; payoff is mainly narrative, which the geology record already gives |
| Ocean currents, seasons, monsoons | Marginal visual gain; this is the old wind trap in a new hat |
| History reshaping the land (deforestation, blighted war zones, enchanted forests) | Lovely, but needs the history sim mature first |
| City and dungeon maps | A separate generator in its own right |
| Painted style (after the Sword Coast map) | Textures everywhere; the most work of any style for the least new information |
| AI storyteller (LLM rewrites a city page from its facts) | Open question below |
| Cloud saves and sharing | Not needed while it's a personal tool |

---

## 13. Risks

| Risk | Mitigation |
|---|---|
| Tuning rabbit hole, round two | Fixed-pass stages only; "looks right" checklists; time-box |
| History is samey | Chronicle review across 10 seeds per change; novelty in importance; beasts, disasters and schisms add variety |
| History sim grows into a monster | Add one system at a time; a system must produce events you can see in the UI to be worth keeping |
| Map too slow with packed forests | Terrain and glyphs on cached canvas layers, SVG only for what changes or is clicked (see 5) |
| Glyphs look like clip art | Code-drawn peaks and trees tuned side by side against reference map 3 |
| Saved worlds break when the generator changes | World files store everything, not just the seed; share links carry the generator version |
| IP in exports | Generic and SRD (CC-BY) creatures and terms only |

---

## 14. Open questions

1. ~~**Region or whole planet?**~~ **Decided 20 Dec 2026: one big region** (DF-style). A planet stays in the backlog; it would mostly affect the mesh and the renderer.
2. **AI storyteller?** Procedural text first. Later, an opt-in button could send a city's facts to Claude to write a richer story, cached in the world file. It needs an API key and costs a little per click.
3. ~~**Map references**~~ **Answered 20 Dec 2026:** four maps, see [5. The map](#5-the-map). Atlas is built from them.
4. **Races:** is the default seven right? Add or drop any?
5. **History length:** is 500 years a good default?

---

## 15. References

- Red Blob Games, [mapgen4](https://www.redblobgames.com/maps/mapgen4/) and the [rainfall write-up](https://simblob.blogspot.com/2018/09/mapgen4-rainfall.html): the one-sweep rain model.
- Red Blob Games, [Polygon map generation](https://www.redblobgames.com/maps/polygon-map-generation/): Voronoi maps, rivers, biomes.
- Martin O'Leary, [Generating naming languages](https://www.mewo2.com/notes/naming-language/).
- Barnes, Lehman, Mulla, [Priority-Flood](https://arxiv.org/abs/1511.04463): pit filling.
- [Azgaar's Fantasy Map Generator](https://github.com/Azgaar/Fantasy-Map-Generator): the bar for map looks. As far as I can tell it generates realms, cultures and religions as a snapshot rather than simulating centuries of history, which is the gap this project fills.
- Dwarf Fortress world generation and legends mode: the inspiration.
