# Guf-world: design

*Status: draft v0.4, 21 Dec 2026. Owner: qtsohg. Decided: one big region, not a whole planet; map style led by the Faerûn and Sword Coast maps; disasters and a later AI co-pilot added.*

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
        R --> B[6 Biomes<br/>and named regions]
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
- **Clickable land.** Forests, ranges, deserts and seas are named regions with their own pages and events, drawn as one shape each, atlas-style.
- **Built for an AI co-pilot later.** One world API, stable ids and history edits as data mean an AI can later answer questions, tweak the story and build out a city (see [section 12](#12-later-the-ai-co-pilot)).
- **Stack:** TypeScript, Vite, React, a map drawn as SVG regions over a small canvas underlay, generation in a Web Worker, static hosting. No backend for v1.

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

### Non-goals for v1 (see [Backlog](#13-backlog-deliberately-not-now))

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
    | 'regions' | 'resources' | 'peoples' | 'history' | 'lore';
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

#### Named regions

Neighbouring cells of the same kind are merged into **regions**: each forest, mountain range, hill country, desert, marsh, grassland, lake, bay and sea. Each region is an entity with:

- an outline (the merged cells' boundary, smoothed), drawn as one shape on the map;
- a type, a size, and a name from the lore stage (big ones only; small groves stay unnamed);
- the events that happened inside it (a battle in the Thornwood, a dragon laired in the Greyspine), so clicking it opens a page just like a city's.

Tiny patches are folded into their neighbours so the map isn't speckled. A typical world has about 60 to 120 regions.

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
- **Influence:** one weight slider per race (0 = absent, 1 = normal, 3 = dominant) plus presets: *Classic*, *Under the Mountain* (dwarf-heavy), *Age of Men*, *The Fading* (elder races declining), *Monstrous Frontier*, *Warring Realms*, *One Crown*, *The Shadow Wins*.
- **Balance** (asked for by qtsohg, 22 Dec 2026): who wins is set up front, in two parts.
  - *Strength in war*, one slider per race (0.5 = weak, 1 = as they are, 3 = crushing). It multiplies their armies and garrisons, holds down risings against them, and makes their own risings likelier to lead.
  - *Empires*: **Many rivals**, **Rise and fall** (default) or **One crown**. This sets how far from home soldiers still count (`exp(-distance / reach)`, so a great empire is no stronger at its edge than its near towns) and how readily conquered peoples rise.
  - *Uprisings*: towns taken from another culture can rise together, restore an old realm or found a new one, and are at war with their old rulers at once. The event's cause is the conquest that took the seat.
  - Measured on 8 worlds of 16k cells after 1,000 years, the share of people ruled by the leading race: One crown (how every world ran before 0.9) 89%, Rise and fall 54%, Many rivals 43%, The Shadow Wins 99% orc.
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
    A[Disasters and harvest<br/>quake, eruption, flood, plague, drought] --> B[People<br/>growth, famine, migration]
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
| Disasters | See [Disasters](#disasters) below |
| Harvest | Yield per settlement = biome yields × climate luck (bad years are regional, so famines hit neighbours together) |
| People | Logistic growth of each district toward a capacity set by yields and trade; famine kills and pushes migration |
| Sizes | Each settlement moves toward its place in its realm (see "How big a settlement is") |
| Expansion | Overcrowded or ambitious settlements found new ones at the best site within reach (see below) |
| Territory | Each realm's influence spreads out from its settlements, slowed by mountains, rivers and sea, so borders land on ridges and rivers |
| Trade | Settlements in range link by least-cost paths; traffic builds roads and raises prosperity; ports link across water |
| Diplomacy | Relations drift: shared borders and rival claims push down, trade and marriages push up, old wars leave **grudges** that fade slowly |
| War | Declared when relations are bad and the odds look good (scaled by aggression). Battles weigh army size, leader skill, terrain and luck. Outcomes: conquest, razing (the town becomes a **ruin**), tribute, peace |
| Politics | Rulers age and die. Succession follows the government type; disputed successions can cause civil war and split a realm |
| Beasts | Dragons pick mountain lairs, raid towns in range, build hoards, and can be slain by heroes (legend events) |
| Faith | Temples spread along trade routes; isolated regions drift into schisms and new cultures |
| Inns | Towns past a size gain inns. An inn's reputation grows with road traffic and age; inns can burn in sieges |

#### Disasters

Disasters are some of the biggest events in a world's history. Most of them grow out of the geography already built, so they strike where they make sense.

| Disaster | Where | Effects | Left on the map |
|---|---|---|---|
| Volcanic eruption | Real volcanoes from tectonics (island arcs, coastal ranges, hotspots) | Towns buried or abandoned, harvests fail downwind for years, refugees | Ash waste or lava field, a caldera lake |
| Earthquake | Plate boundaries and fault lines | Walls fall; a capital weakened at the wrong moment invites invasion | Ruins, a river that changed course |
| Tsunami | Coasts facing an ocean trench | Ports destroyed, a coast abandoned for a generation | Drowned ruins |
| Great flood | Big rivers and deltas (from river flow) | Farmland lost, towns rebuilt on higher ground | New river course, new marsh |
| Drought and famine | Dry belts and rain shadows; regional, so neighbours suffer together | Migration, unrest, wars over water | A desert edge that creeps |
| Plague | Travels along trade routes, hits big cities hardest | Populations crash, rulers die, faiths rise or fall | Nothing; it lives in the chronicle |
| Wildfire | Dry forests | Forest shrinks, its people displaced | Burnt woodland that regrows over decades |
| Bitter winter | Cold regions, sometimes after an eruption | Famine, passes closed, isolated holds | Nothing |
| Magical catastrophe | Ley nexuses, mage wars, a lich's fall | Blight, undead, a forbidden zone | Blighted land, a wild-magic scar |
| Falling star | Anywhere, very rare | Destroys what it hits; star-metal for smiths; a new cult | Crater lake, a rare resource |

- **Causes and consequences.** A disaster is an event like any other, so *the eruption of Mount Ashkar (212)* can cause the famine of 213, the migration that founded a new town, and the war that followed. Importance-with-hindsight lifts it into the year's highlights.
- **The land remembers.** Disasters can change cells (ash, new lakes, a moved river, blight), which changes harvests and settlement scores from then on. This is the one place in v1 where history reshapes the land.
- **A world setting:** disaster frequency is *calm*, *normal* or *cataclysmic*, next to the race sliders.
- **Phasing:** drought and famine in M1; the geographic and magical ones in M4.

#### How big a settlement is

| Tier | People | What earns the name |
|---|---|---|
| Hamlet | under 150 | A few families, no services |
| Village | 150 to 1,000 | Farming, maybe an inn or a shrine |
| Town | 1,000 to 6,000 | A market, walls, craftsmen |
| City | 6,000 to 25,000 | Charter, guilds, regional power |
| Metropolis | 25,000 or more | A capital or great trade hub of a large realm |

The land feeds a **district**: a settlement with the farms and unnamed villages around it, about 5 people per km² when full. The district is what grows, starves and sends soldiers. How many of its people live in the settlement itself depends on its rank in the realm: good land, trade links, a harbour and above all the court draw people in. The first city holds 15 × √(the realm's country people), the second half as many, each one after that a quarter less, down to 6,000 (after S. John Ross, *Medieval Demographics Made Easy*); of the rest about a fifth are towns, two thirds villages and an eighth hamlets. Ranks are worked out every 5 years, and a settlement moves 5% of the way to its new size each year, so a lost capital dwindles slowly. The numbers live in `src/gen/history/sizes.ts`.

Settlements keep about 58 km apart whatever the cell count, so more cells mean finer land, not more towns. An average world at year 300 has about 600 settlements: 60 hamlets, 375 villages, 140 towns, 26 cities and 2 metropolises.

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

On 20 Dec 2026 qtsohg shared four maps they love, then chose to lean on the two Wizards of the Coast maps.

| # | Map | What to take from it |
|---|---|---|
| 1 | "The Known World", watercolour with an ornate side panel | Later *Storybook* style: soft sage and cream, clouds, a decorative panel |
| 2 | [The Sword Coast](https://www.enworld.org/threads/heres-that-hi-res-sword-coast-map.663428) (Wizards of the Coast, 2015) | Forests as dense green masses, glowing shallows, depth in the sea, red roads |
| 3 | A clean illustrated map (Halden, Orveth, Juniper Sea) | Later *Illustrated* style: individual tree and peak glyphs, red-roofed towns |
| 4 | [Map of Faerûn](https://dnd.wizards.com/resources/faerun-map) (Wizards of the Coast) | **The main model:** terrain as coloured regions, hatched brown ranges, labels coloured by feature type, roads and tracks, a full legend |

Wizards shares its maps publicly, and its [Fan Content Policy](https://company.wizards.com/en/legal/fancontentpolicy) allows free, non-commercial fan use, but they're still copyrighted. So the repo links to them rather than storing copies, and no names or artwork from them go into the generator.

What they share, and so what every style here does:

1. **Land is coloured by what grows there**, not by who owns it. Realms are dashed borders with a light tint.
2. **Muted, natural colours**: cream, sage, tan, soft blue. Nothing saturated.
3. **Forests and ranges are solid regions** with a textured inside and a clear edge, not thousands of separate trees.
4. **Coasts read instantly**: a fine outline plus a lighter band of shallow water, with the sea darkening further out.
5. **Serif labels, coloured by kind**: realms in spaced capitals, ranges curved along the ridge, water in blue italics.
6. **History shows on the map**: roads, sea routes, forts, ruins, battlefields, disaster scars.
7. **A frame**, compass rose, scale bar, and a legend on exports.

### Atlas, the default style

![Atlas style tile](img/style-tile.svg)

| Element | Treatment |
|---|---|
| Sea | Soft blue that deepens away from the coast (from real depth data), with a pale glow of shallows along every coast |
| Coast | Fine blue-grey outline |
| Land | Warm cream base |
| Forests | One green region per forest, scalloped edge, darker rim, a light canopy texture inside |
| Mountain ranges | One region per range: tan with a darker shadow side, **hachures** (short strokes running downhill, heavier on the shadow side) and spur ridges, all worked out from the elevation data; snow on the highest parts |
| Hills | Pale tan region with small arcs |
| Desert, marsh, grassland, ice | Regions with dune strokes and stipple, reed tufts, grass ticks, or blue ice lines |
| Disaster scars | Ash waste, blighted land, crater lakes as their own regions |
| Rivers | Blue lines that taper toward the source |
| Roads, tracks, sea routes | Solid dark brown, dotted, dashed; all made by the history sim |
| Realms | Dash-dot border in brick red with a faint tint inside |
| Places | Clean atlas symbols: capital, city, town, village, port, dwarf hold, fortress, temple, ruin, battle, lair, volcano. Doubles as the legend |
| Labels | Realm brown-gold, ranges brick red along the ridge, forests green, deserts ochre, water blue italic, ruins grey italic; a light halo for legibility; collisions resolved by importance |
| Selection | Hover or click any region or place: gold outline, a small card, then its page |
| Frame | Double rule, compass rose, scale bar; cartouche and legend on exports |

### Other styles

Each style is a palette, a texture set and a few rules over the same world data, so styles can change at any time.

| Style | After | When |
|---|---|---|
| **Atlas** (default) | Faerûn, with Sword Coast shallows | M2 |
| **Political** | | M2: flat realm colours, for reading borders |
| **Debug** | | M2: plates, wind, humidity, temperature, flow |
| **Storybook** | Map 1 | M6 |
| **Illustrated** | Map 3 | M6: individual trees and peaks, red-roofed towns; heavy at full size, lovely zoomed in |
| **Relief** | | M6: hill-shaded physical map |
| **Painted** | Sword Coast | Backlog: textures everywhere, the most work of any style |

### How it's drawn

Drawing terrain as regions keeps the map light: about 16,000 cells become about 100 regions, and each region is one path.

M2 took the "paint on canvas, click on cells" route from the style-tile review: stamped textures need canvas, and a click finds its region through the cell under the pointer, so no hidden SVG shapes are needed.

| Layer | Drawn with | Why |
|---|---|---|
| Sea depth, land tints, hill shading, watercolour tone | Small world-space canvases painted once per world, stretched over the map | Soft blurs are cheap, and pan and zoom only stretch them |
| Coast and region outlines | Paths in km, built once per world: cell edges chained into rings, Chaikin-smoothed, with position-based wobble so shared edges still match | Real outlines, never ovals; the canvas transform does pan and zoom |
| Region texture | Stamps in screen pixels on a jittered world grid (snapped to powers of two), varied in size, tilt and tone, denser at a forest's edge | Crisp at any zoom, never a tiled pattern |
| Rivers | Smoothed, meandering lines through cell centres, tapering toward the source | |
| Realm tint and borders, roads, routes, battlefields, places, labels | Redrawn per year over the cached base | Only these change while scrubbing |
| Paper | Grain pattern, a few stains, darker edges | |

The whole drawing, with a margin around the screen, is kept as a bitmap; during a pan or zoom that bitmap is moved and scaled, and redrawn sharp once the gesture rests.

- **Level of detail:** small labels, minor roads and small regions appear only when zoomed in.
- **Scrubbing:** only borders, roads, places and scars change between years, so scrubbing stays fast.
- **Export:** SVG directly, or PNG at any size.
- **Checks:** during M2 the map was compared by screenshot (Playwright) with the style tile. An SVG export that also renders in Node is still planned with the exports in M5.

---

## 6. The app

![UI wireframe](img/ui-wireframe.svg)

| Area | Behaviour |
|---|---|
| Top bar | New world (seed, size, land share, latitude range, history length, race sliders/preset), **Re-roll history** (same land), Style, Export, Search |
| Map | Pan and zoom, by mouse or with the finger gestures of a map app; hover (or hold) for names; click a settlement, realm, region (forest, range, desert, sea), ruin, battle or lair |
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
| World file | `.gufworld` (gzipped JSON, then the number tables) | The full world, so it reopens exactly even after the generator changes |
| Share link | URL with seed + settings + generator version | Regenerates the same world on the same version |
| Map image | PNG and JPEG (any size); no SVG, see M5 part 3 | Chosen style, labels on/off, optional hex or square travel grid |
| Gazetteer | Markdown, and a page to print or save as PDF | World overview, era timeline, realms, cities with stories, inns and hooks |
| Obsidian vault | Folder of Markdown notes | One note per city, realm, figure and era, wiki-linked: handy as a DM's notebook |
| Raw data | JSON | For other tools |

---

## 8. Architecture and stack

```mermaid
flowchart LR
    subgraph Browser
        subgraph Main [Main thread]
            UI[React UI<br/>panels, timeline] --> MAP[Map renderer<br/>SVG over canvas]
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
| Map | SVG regions, lines, symbols and labels (D3: `d3-zoom`, `d3-shape`) over a small canvas underlay | See [How it's drawn](#how-its-drawn) |
| Mesh | `d3-delaunay` (Delaunator) | Fast and proven |
| Noise | `simplex-noise` | Seedable |
| Randomness | Small seeded generator (sfc32) with named sub-streams | Changing one system doesn't reshuffle the others |
| Worker calls | Comlink | Typed calls into the worker |
| Storage | IndexedDB (own small wrapper, `src/store`) | World library |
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
│  │  ├─ mesh/  tectonics/  elevation/  climate/  rivers/  biomes/  regions/  resources/
│  │  ├─ peoples/   # races.json, cultures, seeding
│  │  ├─ history/   # entities, systems/, events, importance, eras, keyframes
│  │  ├─ lore/      # languages, templates, city pages, inns
│  │  └─ api/       # the world query API: used by UI, CLI, exports, and later the AI
│  ├─ render/       # styles, region shapes, hachures, symbols, labels
│  ├─ ui/           # React app: map view, timeline, panels, dialogs
│  ├─ worker/       # Comlink entry for the generator
│  ├─ export/       # gazetteer, Obsidian vault, raw data, zip (no DOM)
│  ├─ store/        # the world library in IndexedDB
│  └─ cli/          # worldgen generate | chronicle | render | export
├─ assets/symbols/  # place symbols and region textures (SVG)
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
    WORLD ||--o{ REGION : has
    REGION ||--o{ CELL : covers
    EVENT }o--o| REGION : "happens in"
    WORLD ||--o{ INTERVENTION : "history edits"
    WORLD ||--o| DM_LAYER : "annotated by"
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
    M6["M6 Polish<br/>styles, legends, library"] -.-> M7
    M7["M7 DM co-pilot<br/>ask, tweak the story"] -.-> M8
    M8["M8 City builder<br/>districts, inns, people"]
    style M1 fill:#f6d27a,stroke:#8a6a1a,color:#000
    style M7 stroke-dasharray: 5 5
    style M8 stroke-dasharray: 5 5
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

Hooks for later, nearly free now: the UI reads the world only through the world API, and the history sim takes an interventions list (empty for now).

**Done when:** you open seed 42, drag to year 150, see two realms at war, click a town, and read why it was founded and who took it.

### M2: Make it pretty (M)

The Atlas style from the [style tile](img/style-tile.svg): named regions with their outlines and textures, depth-shaded sea with glowing shallows, atlas symbols, roads and sea routes, coloured labels, frame, compass, scale bar, and clickable regions with a small card. Style switcher with Atlas, Political and Debug. This comes early on purpose: a good-looking map is motivation for everything after it.

**Done when:** a seed's map, side by side with the Faerûn map, looks like it belongs in the same atlas.

**Review notes on the style tile (qtsohg, 21 Dec 2026).** Mountains, rivers, roads and lines work. It still reads as "generated from shapes" rather than hand-drawn, mostly in the forests: an oval outline and one pattern repeating everywhere. Fixes to try first in M2:

- **Real outlines.** Shapes come from the actual cells, so forests get lobes, fingers up valleys, clearings and ragged edges, never ovals.
- **No tiled patterns.** Texture is stamped, not tiled: many hand-drawn stamp variants (canopy clumps, rock, dunes, reeds) placed by blue-noise sampling with random size, rotation and tone, denser toward a forest's edge.
- **Tone variation inside a region.** Low-frequency noise shifts each region's colour, like uneven watercolour, with darker rims and inner shadows.
- **Wobble and line weight.** A little noise on every edge and stroke, and line width that varies along the line like pen pressure.
- **Paper.** A grain and stain layer over everything.
- **Paint on canvas, click on SVG.** If texture needs real brush work, the visible terrain moves to a canvas layer, and each region keeps an invisible SVG shape for hover and click.

**Built in M2 (Dec 2026):** regions are a geography stage (classify cells into sea, lake, mountains, hills, forest, jungle, desert, plains, tundra, ice; flood-fill; fold pieces under about 6 cells into the neighbour they share most edges with; split very large seas and plains around far-apart centres) and are named after history by the first realm to hold them, or the nearest people, in that people's tongue. Trade links now record their path: A* over the territory cost graph, with roads already in use at half cost so they merge into networks; harbours trade by ship up to 700 km. Busy ways draw as roads, quieter ones as tracks that appear as you zoom in. Generator version 0.3.0.

### M3: Real ground (M)

Tectonic plates and boundary types, hotspots and volcanoes, lakes and salt flats, light erosion, three wind bands, biome overrides, resources and strategic sites, the geology record. Hachures and spur ridges driven by real elevation. Debug layers for plates, wind, humidity, temperature, flow. Swaps in behind the M1 seams.

**Built in M3 (Dec 2026):** 9 to 14 plates grown by a randomised Dijkstra; continents picked inner-first and kept apart where there is room; boundaries classed by relative drift (collision, subduction, trench, island arc, rift, ridge, fault), with uplift spread into each plate by one more Dijkstra. Hotspot chains and up to 14 spaced volcanoes. Elevation is plate base + uplift + warped noise, then land heights are set by rank through a fixed hypsometric curve (interiors nudged a little above coasts), so every seed has the same share of lowland, hill and peak. A first climate drives three stream-power erosion passes and decides which closed hollows hold a lake (wet) or a salt flat (very dry); the final climate is worked out once more on the finished ground. Wind blows by latitude band, each band swept once downwind (the default map spans about 52° to 30°, so it is mostly westerlies with a sliver of trade winds; set `latitudeTop` to see more). Biome overrides: alpine, glacier, marsh, salt flat. Resources: ores chosen by the boundary that raised the ground, salt, fishing water, passes, confluences and river mouths. Founding events name the ore ("near veins of silver"), and region cards read a line from the geology record. Generator version 0.4.0.

### M4: Deep history (L)

Realms with governments and rulers, figures on demand, diplomacy and grudges, succession and civil wars, heroes and villains, beasts and hoards, religions and schisms, artifacts, [disasters](#disasters) tied to geography and the scars they leave, roads, importance with hindsight, eras on the timeline. All seven default races, sliders and presets.

M4 is planned as four parts: (1) realms and rulers, (2) disasters, hindsight importance, eras and a History page (added at qtsohg's request, 21 Dec 2026: one place to read notable people and events, not only town by town), (3) beasts, heroes, artifacts and faith, (4) the seven races, sliders and presets.

**Built in M4 part 1 (Dec 2026):** every realm has a government (hereditary monarchy or council for humans, a clan kingdom for dwarves, an elective realm for elves) and a line of rulers, made on demand with a name, a byname from their strongest trait and a lifespan. Rulers die of age, in battle (warlike ones lead from the front) or by murder; the crown passes by the realm's law, and a disputed succession can become a civil war that splits off the far towns as a new realm. Traits steer war and razing. Wrongs (a town razed or taken) leave grudges that fade; wars now have named reasons with their cause events: revenge, taking a town back, a border town, famine, a succession, or a named ruler's ambition. Friends with a common foe swear alliances and join each other's defensive wars. A lost capital moves the seat. Crowded harbours send colonists by sea to empty coasts within 900 km, so islands no founder reached get settled. Big battles name the commander who won, who leads again in later battles. Realm and person pages in the app. Generator version 0.5.0.

**Built in M4 part 2 (Dec 2026):** disasters strike where the land allows, from a hazard map built once from the geography: eruptions at real volcanoes (towns buried, ash downwind, harvests fail for years, a hard winter may follow), earthquakes on plate boundaries (a capital with fallen walls invites a neighbour's war, citing the quake), great waves from trenches onto ports, floods on big rivers, plague that travels the trade roads and can kill a ruler, wildfires in dry forests, hard winters in the cold, and a very rare falling star. Each gets a name ("the Grey Plague", "the Wrath of Mount Ashcrown"); towns it wipes out stay as ruins. Ash, burnt woods and craters are drawn on the map (burnt woods fade as they regrow). A *Disasters* setting: calm, normal or cataclysmic. Importance now weighs a disaster by how many towns it struck and an event by the fame of the people in it. Eras: turning points (a great realm falls or splits, a long war starts, a great disaster, a long peace) are chosen greedily by importance, kept apart, and each age is named from the event that began it; the timeline shows them as coloured bands. The History page shows the ages with their great events, the notable people with what they are known for, and the great disasters. Generator version 0.6.0.

**Built in M4 part 3 (Dec 2026):** beasts in the spirit of Dwarf Fortress' megabeasts, from generic and SRD kinds: dragons lair on high peaks, giants in hills, trolls in woods, hydras in marshes and by lakes, and a lich rises when a sorcerer (a villain, made on demand) cheats death in a ruin at least 20 years old. Lairs sit within striking distance of towns; beasts raid, kill, now and then lay a village waste, and dragons and liches carry the realm's treasures off to their hoards. Once a beast has raided twice, heroes of the realm it last struck set out: they slay it (winning back its hoard) or never come back. Beasts that outlive every hero die in their lairs, hoards left behind. Artifacts are made by master artisans (dwarven towns most often; star-metal after a falling star), held by realms, taken when a seat falls, lost in ruins when it is destroyed, lost on the field when a ruler falls in battle, and found again by a realm nearby: anything lost and not yet found is a treasure hook. Faiths: each people founds a faith with a god of its own tongue; towns build temples to their realm's god or to the god their trade partners bring, and temples far from a faith's birthplace break away in schisms. A beast that raided often can open an age ("the Shadow of Vorthax the Red"). Beast and treasure pages, lairs on the map, temples on town pages, faith and treasures on realm pages, and beasts, treasures and faiths on the History page. Generator version 0.7.0.

**Built in M4 part 4 (Dec 2026):** the seven default peoples (humans, dwarves, elves, halflings, gnomes, orcs, goblins) plus lizardfolk and kobolds, off by default. Races are now one row of data each: habitat, temperament, lifespan, governments (warbands led by a Warchief, circles of elders), a tongue (or plain English names for humans and halflings), place-name endings, gods' domains and faith names. A generated name that stumbles onto a rude English word is drawn again. A **Peoples** panel holds one slider per race (0 none to 3 dominant; it scales the founding groups), five presets (*Classic*, *Under the Mountain*, *Age of Men*, *The Fading*, *Monstrous Frontier*), a "the elder races are fading" switch (elves, dwarves and gnomes lose room to live over the years), and the history length (100 to 1,000 years; default still 300). All of it is in the share link. Balance: hostile pairs (orcs and goblins against the rest) start cool rather than at war; defenders fight better on home ground and in delvers' halls, and a people down to its last two towns makes a last stand. Across eight seeds three or four of the seven peoples still hold a realm at year 300. Subraces, sea folk and more SRD peoples are parked in GWG-11. Generator version 0.8.0.

**Feedback round after M4 (22 Dec 2026):** qtsohg couldn't tell realms from regions, nor who a town belonged to. Realm names on the map now say what they are ("Kingdom of" above the name) and open the realm's page. The Political style is the Atlas map washed pale under solid realm colours with ink borders; clicking land there opens its realm, and an open realm is picked out in gold on both maps. Colours are chosen so realms alive at the same time, near ones above all, look different. A label by the pointer says what is under it and whose it is. A map key explains the symbols and switches realm names, ruins, battles and lairs on and off; town names are off, some or all. Ruins are broken pillars instead of crossed boxes, and their page opens with what ended them. Battlefields are clickable and open an event page: what led to it, what came of it. Ages are clickable on the timeline and have a page each. The History page is in chapters (ages, people, realms, disasters, beasts, treasures, faiths) with a search and quick filters, and pages open beside it. No change to the generator.

### M5: The tavern (L)

Naming languages with translations, event prose with variety, full city pages, inns with owners and rumours, ruins as dungeons with hooks, realm/figure/beast/artifact pages. Exports: PNG/SVG map, gazetteer (Markdown, PDF), world file, Obsidian vault. World library and re-roll history.

Split into three parts: **1** stories, **2** inns, rumours, hooks and ruins as dungeons, **3** the world library and exports.

**Built in M5 part 1 (22 Dec 2026):** treasures, beasts, people, realms and ages each open with a tale (`src/gen/lore/tales.ts`). A tale is paragraphs of lines, and each line carries the ids of the events it rests on; clicking a sentence opens its event. Wording varies by event id and seed, never by chance, so a world always tells the same story. Character lines ("feared more than loved") come only from recorded traits. The common events (wars, conquests, razings, famines) have three wordings each. No change to the generator: the tales are written when a page is opened.

**Built in M5 part 2 (22 Dec 2026):** inns, hooks and ruins as dungeons (`src/gen/lore/tavern.ts`), on the town page and in `worldgen town`.

- **Inns** open with the first trade, on becoming a town, with the first temple and on becoming a city (at most one in a village, three in a town, four in a city). An inn is named for something that had happened in the town by then. Keepers follow one another over the years.
- **Rumours and hooks** come from loose ends in the world in the year shown: beasts still alive, treasures not yet found, ruins, wars, heroes who never came back, rival heirs, towns under foreign rule, unused star-metal and famine. Nearest and freshest first. Rumours also draw on the town's own past.
- **Ruins** list the places worth finding inside (the breach, the throne hall, the temple, a master's workshop, an inn's cellars), the treasures still there and those already taken, and a lich if one rose there.
- **True or for the table:** text that claims something about the world is a line with its events. Innkeepers' names and habits, food, prices (SRD), building styles and possible tenants (SRD creatures) are suggestions drawn from the place's id, and the page says so.
- No change to the generator.

**Built in M5 part 3 (22 Dec 2026):** the world library and the exports, all on the **Library** screen (and `worldgen export`).

- **World file** (`src/gen/file.ts`): the whole world as JSON, with its number tables as raw bytes after it, gzipped. About 2 MB for a 16k world. It opens to exactly the same world. The file has its own format number, apart from the generator version: a stage that adds a table to `World` must cope with older files that lack it, or raise the format and convert.
- **Library** (`src/store`): the worker packs and saves every world it makes in IndexedDB, and looks there first. A 16k world with 1,000 years opens in under a second instead of twelve. The last 24 stay; "Keep" protects one for good. If the browser refuses storage, everything else still works. A world is named by its version and the settings that differ from the defaults; a world from a file is named by its contents, so it can never take the place of the one its settings make here. Files are checked before they are saved: they may come from anyone.
- **Share links** carry the generator version. If this device has that very world saved, it opens; if not, it is made again with the current generator and the page says that history may differ.
- **Map picture**: PNG or JPEG, 2,000 to 8,000 px wide, for the year and style on screen, with or without names and a square or hex grid. **No SVG**: the map is painted on a canvas with blurs, blends and paper grain, which SVG could only hold as an embedded picture.
- **Gazetteer** (`src/export/gazetteer.ts`): one book, written as Markdown or as a page to print or save as PDF. Years link to a chronicle at the back with the events the book rests on.
- **Obsidian vault** (`src/export/vault.ts`): a note for everything with a name, plus a chronicle per age in which every event has a block id. Every claim links to its event there.
- The exports read the world only through the world API and need no DOM. They describe the end of history. No change to the generator.

**Size and speed (measured 22 Dec 2026).** Memory is not the limit; the history step is.

| World | Data | Time in Node |
|---|---|---|
| 16k cells, 300 years (default) | 11 MB | 2 s |
| 16k cells, 1,000 years | 22 MB | 5 to 6 s |
| 64k cells, 1,000 years | 65 MB | 45 s |
| 64k cells, 2,000 years | 115 MB | 85 s (was 160 s) |

The history step now scores each site once per people and reuses its search tables, which made big worlds 40 to 50% faster with identical output. The map used to keep a picture for every border snapshot it had shown (270 MB after playing through 1,000 years); it now keeps the last twelve. The app shows time and data in the top bar, with a panel for details and estimates. What would make us leave the simple page behind is worlds that take minutes, not memory; the first answer to that is saving worlds (part 3), the second a faster history step.

### M6: Polish (M)

Storybook, Illustrated and Relief styles, Legends browser, history playback animation, performance work, a phone-friendly layout.

**Built so far (23 Dec 2026): the map moves like a map app** (`src/ui/gestures.ts`).

- **Gestures:** drag with a glide on letting go, pinch around the fingers, double tap to zoom in, two-finger tap to zoom out, double tap and slide to zoom with one thumb, tap to open, hold to read a name. A tap waits a quarter of a second to be sure it is not a double tap; a mouse click opens at once. No turning or tilting: every name on the map is laid out for north up.
- **Smoothness:** the map is drawn in full only at rest, with a margin around the screen. While it moves, that drawing is moved and scaled over a blurred picture of the whole map, so nothing is ever blank.
- **Detail** goes by what the screen has room for: on a phone the whole map shows only seats and cities, and the rest appears as you come closer.
- **Two versions:** the header shows the app version (`package.json`), raised by every pull request. The generator version is on the "Size and speed" panel.

**Then: history plays like a film** (`src/ui/film.ts`, no DOM; `Screening.tsx`).

- **Scenes:** the film stops for the start of every age and for the biggest other events, with room between them (about one in twelve years, at most forty). The caption is the event's own recorded text; tapping it pauses and opens the event. The quiet years between go by quickly, so 300 years take about two minutes and 1,000 years a little over three, at normal speed (½×, 2× and 4× too).
- **On the map:** each year fades into the next, and a ring spreads wherever something of note happens: red for war, dark for disaster, green for growth, gold for beasts, treasures and faiths. A war is marked at both seats.
- **Pace:** the count runs through every year, but the map is drawn anew at most three times a second, and less often on a slow phone. No scene is ever skipped.
- **Beside the map** stands the story so far, unless a town or realm page is open: then that page moves through the years. On a phone the map has the whole screen while history plays.

**Then: a screen made for a phone** (`src/ui/Sheet.tsx`, `rests.ts`, one block at the end of `app.css`).

- **One line of buttons:** the menu, the world's name, History and the map style. Seed, size, disasters, Peoples and Library are in the menu, and so is the app version. The Debug maps are left out there, except by link.
- **The sheet:** what there is to read slides over the map from below, by its grip or with a flick, and rests as a strip, at half, or nearly full. Opening a page lifts it, going back lowers it. The map is drawn again only when the sheet rests. A chosen town is brought on screen if it is not there.
- **On its side** the sheet comes from the right, and is open or shut.
- **Small furniture:** the compass shrinks, and the scale bar stands under or beside the map where there is room, so it covers nothing. Fingers pinch, so touch screens lose the + and − buttons.

Large screens look as they did.

### M7: DM co-pilot (L, later)

Ask questions with answers that cite events; tweak the story through interventions with a before/after view; the DM layer. See [section 12](#12-later-the-ai-co-pilot).

### M8: City builder (L, later)

Build out any city on demand: districts, notable buildings, inns with staff and regulars, factions, rumours; names at the table. City maps are a separate tool after this.

---

## 12. Later: the AI co-pilot

Not part of v1, but the reason some v1 decisions are the way they are.

### The dream session

```mermaid
flowchart LR
    A[Generate<br/>a world] --> B[Scrub history<br/>spot a hook]
    B --> C[Ask the AI<br/>about it]
    C --> D[Tweak the story<br/>for the campaign]
    D --> E[Build out<br/>a city]
    E --> F[City map<br/>separate tool]
    F --> G[Run the session<br/>names on demand]
```

### What it does

| Capability | Example | How |
|---|---|---|
| **Ask** | "Why do the dwarves of Kad Dumrak hate Halvard?" | The AI reads the world through the same query API as the UI, and answers with links to the events it used |
| **Tweak the story** | "Let King Orrin survive Ashen Ford, but lose an eye" | The request becomes an **intervention**: an event forced, changed or forbidden in a given year. History re-runs, so the knock-on effects are real; you see a before/after and keep it or not |
| **Small retcons** | "Make the innkeeper a retired adventurer" | Details the sim doesn't care about go into a **DM layer** on top of the world, which regenerating never wipes |
| **Build out** | "Flesh out Deepford" | The next level of detail on demand: districts, notable buildings, every inn's staff and regulars, factions, rumours. Seeded from the city's id, so it's the same every time, then saved |
| **At the table** | "What's the stable girl's name?" | Instant, and the same next week: small details are generated from the place's id; the AI adds colour if wanted |
| **Play** | An AI co-DM running scenes in the world | The long-term dream; everything above is its foundation |

### What we keep in place from day one

These are cheap now and expensive to retrofit.

1. **One world API.** The UI, CLI, exports and later the AI all read the world through the same typed queries (city, events at a place, a figure's deeds, search). Those queries become the AI's tools.
2. **Every fact has a source event** (already a rule). The AI can cite, and can't drift from canon.
3. **History edits are data.** The sim takes a list of interventions next to the seed. Because each system draws from its own per-year random stream, a change in year 412 leaves years 0 to 411 identical and only ripples forward.
4. **Levels of detail.** World, region, city, building, person: each level is generated the first time it's needed, seeded by its parent's id, then stored. That's what keeps the stable girl's name stable.
5. **The DM layer.** Notes, pins, renames and small retcons live in their own part of the world file, so re-running history or upgrading the generator never loses them.

AI calls need an API key and cost a little each. A small Cloudflare Worker can hold the key so it never sits in the browser.

---

## 13. Backlog: deliberately not now

Each of these is fun, and each is a rabbit hole. They wait until M5 ships.

| Idea | Why it waits |
|---|---|
| Whole planet on a sphere, with a globe view | Mostly a mesh and rendering change thanks to the seam in 4.1; doesn't change history |
| Continents drifting over geologic time | Big cost; payoff is mainly narrative, which the geology record already gives |
| Ocean currents, seasons, monsoons | Marginal visual gain; this is the old wind trap in a new hat |
| History reshaping the land beyond disasters (deforestation round cities, enchanted forests) | Lovely, but needs the history sim mature first |
| City and dungeon maps | A separate tool, after the city builder (M8) |
| Painted style (after the Sword Coast map) | Textures everywhere; the most work of any style for the least new information |
| Cloud saves and sharing | Not needed while it's a personal tool |

---

## 14. Risks

| Risk | Mitigation |
|---|---|
| Tuning rabbit hole, round two | Fixed-pass stages only; "looks right" checklists; time-box |
| History is samey | Chronicle review across 10 seeds per change; novelty in importance; beasts, disasters and schisms add variety |
| History sim grows into a monster | Add one system at a time; a system must produce events you can see in the UI to be worth keeping |
| Regions look flat or blobby | Hachures and spur ridges from real elevation, scalloped forest edges, depth-shaded sea; compared side by side with the Faerûn map |
| AI edits contradict the world | Story changes go through the sim as interventions; small retcons go in the DM layer; answers cite events |
| Saved worlds break when the generator changes | World files store everything, not just the seed; share links carry the generator version |
| IP in exports | Generic and SRD (CC-BY) creatures and terms only |

---

## 15. Open questions

1. ~~**Region or whole planet?**~~ **Decided 20 Dec 2026: one big region** (DF-style). A planet stays in the backlog; it would mostly affect the mesh and the renderer.
2. ~~**AI storyteller?**~~ **Answered 21 Dec 2026:** yes, as a later co-pilot that can ask, tweak the story and build out cities ([section 12](#12-later-the-ai-co-pilot)), with its hooks built in from the start.
3. ~~**Map references**~~ **Answered 20 Dec 2026:** four maps; the default leans on Faerûn and the Sword Coast. See [5. The map](#5-the-map).
4. **Races:** is the default seven right? Add or drop any?
5. **History length:** is 500 years a good default?

---

## 16. References

- Red Blob Games, [mapgen4](https://www.redblobgames.com/maps/mapgen4/) and the [rainfall write-up](https://simblob.blogspot.com/2018/09/mapgen4-rainfall.html): the one-sweep rain model.
- Red Blob Games, [Polygon map generation](https://www.redblobgames.com/maps/polygon-map-generation/): Voronoi maps, rivers, biomes.
- Martin O'Leary, [Generating naming languages](https://www.mewo2.com/notes/naming-language/).
- Barnes, Lehman, Mulla, [Priority-Flood](https://arxiv.org/abs/1511.04463): pit filling.
- [Azgaar's Fantasy Map Generator](https://github.com/Azgaar/Fantasy-Map-Generator): the bar for map looks. As far as I can tell it generates realms, cultures and religions as a snapshot rather than simulating centuries of history, which is the gap this project fills.
- Wizards of the Coast, [Map of Faerûn](https://dnd.wizards.com/resources/faerun-map) and [the Sword Coast](https://www.enworld.org/threads/heres-that-hi-res-sword-coast-map.663428): the main style references. [Fan Content Policy](https://company.wizards.com/en/legal/fancontentpolicy).
- Dwarf Fortress world generation and legends mode: the inspiration.
