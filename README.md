# BREAKING GROUND — project repo

Version control for the BREAKING GROUND browser excavation game: the support
packs the game is built from, the standalone modules built for integration,
QA material, and versioned snapshots of the shipped game source.

Tagged state **`beta-2`** = everything as of the Beta 2 ship, 2026-12-23.

## Layout

| Path | What it is |
|---|---|
| `fossil-data/` | Species/bone data pack — 6 species, 84 bones, value & integrity rules (patched per corrected stratigraphy) |
| `audio/` | Procedural WebAudio design + recipes (no audio files) |
| `education/` | Dr. June Marlowe dialogue beats (21) and Field Notes (20) |
| `geology/` | Corrected stratigraphy reference + species-layer patch |
| `voice/` | Recorded Marlowe voice pack — 21 MP3s + manifest |
| `concept-art/` | 11 Gemini reference images the build is matched against |
| `modules/` | Standalone, pre-tested modules awaiting/ready for integration (economy flywheel, Delicate Work mini-game, disturbed-earth generator, HUD stage) + `ARCHITECTURE.md`, the frozen integration contract |
| `qa/` | Acceptance protocol and playtest reports |
| `build-progress/` | Milestone screenshots from the Beta 2 build |
| `game-source/` | Versioned snapshots of the shipped game source — see `game-source/beta-2/README.md` |

## Game source

The live game is a web artifact (slug `breaking-ground`); its source is
managed inside the artifact system. A snapshot of the shipped Beta 2 source
lives in `game-source/beta-2/`. **Rule for future builds: every integration
build exports a source snapshot into `game-source/<version>/` as part of its
handback**, so the shipped source is never only inside the artifact.

## Testing on desktop

See [DESKTOP-TESTING.md](DESKTOP-TESTING.md).
