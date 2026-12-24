# BREAKING GROUND — Asset Layer Manifest (RENDERING-MANDATES.md #4)

Every asset in the game has exactly ONE layer. An asset in the wrong layer is
a defect. Layers:

- **Layer 1 — Critical startup:** first playable moment only (camp/surface,
  spawn-area terrain, tools, HUD, startup ambience). Whole layer within the
  ~3 MB initial budget. Nothing outside Layer 1 may block the first frame.
- **Layer 2 — High-priority:** first-minutes content (dig area + its strata,
  common fossils, Marlowe core lines, Delicate Work assets). Background-loads
  while the player already plays.
- **Layer 3 — Lazy:** deep/rare content (deep strata + species, museum,
  expeditions, night ambience, rare lines). On demand by proximity, depth,
  or unlock. Never in the startup path.

Sizes are shipped bytes from the current `game/dist` build (2026-12-23,
visual-overhaul). Runtime-generated assets ship 0 bytes; their cost is CPU
generation time, noted per entry.

## Layer 1 — Critical startup (total shipped: 970,923 B ≈ 0.97 MB of ~3 MB budget)

| Asset | Size | Notes |
|---|---|---|
| `index.html` (dist) | 633 B | SPA shell |
| JS bundle `index-*.js` | 944,595 B | Engine, HUD, tools, camp, all UI — see defect D-LOAD-1 |
| CSS bundle `index-*.css` | 25,695 B | Tailwind + theme |
| Prop textures: ground, canvas, wood | 0 B shipped | Runtime-generated (`buildPropTextures`), camp/surface only |
| Topsoil layer texture set | 0 B shipped | Runtime-generated (`buildLayerTextures`), spawn-area terrain |
| Surface ambience (wind rig) | 0 B shipped | Procedural WebAudio (`audio-recipes.js`, code in bundle) |
| Tool/dig sound recipes (code) | 0 B shipped | Procedural WebAudio; the module ships as code in the bundle |

Layer 1 total: **970,923 B (~0.97 MB)** — inside the ~3 MB budget with ~2 MB
headroom. Voice MP3s are NOT in Layer 1 and are never fetched at startup:
`voice.ts` only constructs an `Audio` element when a beat actually plays.

## Layer 2 — High-priority (background after first playable)

Voice lines (fetched on first play of each beat; non-blocking — subtitles
show regardless, so a line that has not arrived yet degrades to text):

| Asset | Size |
|---|---|
| welcome.mp3 (Marlowe core greeting) | 474,212 B |
| layer-topsoil.mp3 | 470,756 B |
| layer-sediment.mp3 | 575,204 B |
| layer-sandstone.mp3 | 498,404 B |
| layer-shale.mp3 | 688,484 B |
| first-bone-strike.mp3 | 444,644 B |
| first-extract.mp3 | 544,100 B |
| find-mineral.mp3 | 522,596 B |
| find-mold-cast.mp3 | 483,044 B |
| identify-tyrannosaurus-rex.mp3 | 512,996 B |
| identify-triceratops.mp3 | 525,284 B |
| identify-ankylosaurus.mp3 | 610,916 B |
| identify-velociraptor.mp3 | 583,268 B |

Layer 2 voice subtotal: **6,933,908 B (~6.93 MB)**, 13 files.

Other Layer 2 assets:

| Asset | Size | Notes |
|---|---|---|
| Layer texture sets: sediment, sandstone, shale | 0 B shipped | Runtime-generated; dig-area strata |
| Bone texture set | 0 B shipped | Runtime-generated (`buildBoneTextures`); common fossils |
| Underground ambience + drill/collapse recipes | 0 B shipped | Procedural WebAudio (code) |
| Delicate Work assets | — | NOT yet in the game build (module + demo only). Layer 2 on integration, per the standing design |

## Layer 3 — Lazy (on demand; never in the startup path)

| Asset | Size | Trigger |
|---|---|---|
| layer-limestone.mp3 | 612,068 B | First entry to limestone |
| layer-deep-deposits.mp3 | 622,820 B | First entry to deep deposits |
| find-fault.mp3 | 511,076 B | Fault discovery (disturbed-earth) |
| find-dike.mp3 | 573,668 B | Dike discovery |
| find-vein.mp3 | 499,172 B | Vein discovery |
| identify-stegosaurus.mp3 | 652,004 B | Stegosaurus discovery (Morrison) |
| identify-brachiosaurus.mp3 | 678,116 B | Brachiosaurus discovery (Morrison) |
| complete-skeleton-tyrannosaurus-rex.mp3 | 573,284 B | Skeleton completion |
| Layer texture sets: limestone, deep, dike, rim, vein | 0 B shipped | Runtime-generated; deep strata + disturbed materials |

Layer 3 voice subtotal: **4,722,208 B (~4.72 MB)**, 8 files.
Total voice: 21 files, 11,656,116 B (~11.66 MB). Total dist: ~13 MB.

Out of scope: `docs/` module demos (delicate-work, hud-stage,
disturbed-earth, economy) are separate test pages, not game payload.

## Known layering defects (tracked, not silent)

- **D-LOAD-1 (structural, low today):** no code-splitting — the single JS
  bundle carries Layer 3 features (museum/expedition/shop UI code) inside
  the Layer 1 payload. Within budget today (Layer 1 total 0.97 MB of 3 MB),
  but if the bundle approaches the budget, split panels by dynamic import.
- **D-LOAD-2 (structural, low):** `buildLayerTextures()` generates all nine
  layer sets in one call, including Layer 3 sets, in the startup path.
  Cost is CPU milliseconds, not bytes. Fix with the mesher integration:
  per-layer lazy generation with a cache, keyed by depth proximity.
- **D-LOAD-3 (structural, medium):** world build is monolithic pre-play —
  all chunks mesh during init before the first playable frame (the loading
  screen shows honest progress, and the build is fast, but nothing is
  playable until it finishes). Target structure with the mesher: spawn-area
  chunks = Layer 1, dig-area chunks stream as Layer 2, deep chunks Layer 3
  by depth/proximity.
- **Future assets:** the fossil-models module (modules/fossil-models/) gets
  classified on integration — common species Layer 2, deep species Layer 3 —
  and no model ships unclassified.
