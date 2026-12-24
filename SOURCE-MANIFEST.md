# SOURCE-MANIFEST — Breaking Ground source backup

This branch (`source`) holds the **text source** of the Breaking Ground game,
pushed as an off-machine backup. The live site keeps building from `main`;
nothing on `main` was touched by this push.

- **Source of truth copied:** local worktree `breaking-ground-finish`,
  branch `finish/slice-complete` @ commit `1198c0c` ("hotfix portrait inline"),
  copied 2026-12-23 (America/Phoenix).
- **Included:** 100 text files, 8,302,899 bytes as pushed — `game/src/**`,
  `game/scripts/**`, `game/package.json`, `game/package-lock.json`,
  `game/bun.lock`, `game/tsconfig.json`, `game/vite.config.ts`,
  `game/index.html`, game docs, repo-root docs/notes, `docs/` prototype
  sources, `.gitignore`, and the four base64 player-data chunks
  (`game/src/slice/playerData0.ts` … `playerData3.ts`, text).
- **Note:** a CINEMA merge was in progress in a sibling worktree when this
  snapshot was taken; its merged source is pushed separately after its own
  publish. This snapshot is the finish-build source exactly as of `1198c0c`.

## Safety scan (run before the push)

- Secrets scan (credential-shaped assignments, known key/token prefixes,
  private-key blocks) across all 100 included files: **no hits. Nothing was
  excluded for secrets.**
- Personal identifiers: no email addresses, phone numbers, or locations in
  the included files. The owner's first name appeared in comments/notes in
  3 files; in the **pushed copies only** (local files untouched) it was
  replaced with a neutral token, listed below.

### Name replacements in pushed copies (local files unchanged)

| File | Line | Change |
|---|---|---|
| FINISH-NOTES.md | 51 | "Kim's" → "the owner's" |
| FINISH-NOTES.md | 161 | "Kim" → "the owner" |
| FINISH-NOTES.md | 386 | "Kim's" → "the owner's" |
| game/src/codec/CodecCall.ts | 1 | "Kim's" → "the owner's" |
| game/src/slice/characters.ts | 28 | "Kim's" → "the owner's" |

## Excluded — binary assets left local-only

The text-only push route cannot carry binaries. The following **85 binary
files (16,293,922 bytes)** exist only in the local worktree and are NOT in
this backup: 80 MP3 audio/voice files, 1 JPG (Marlowe codec portrait source,
`game/src/assets/marlowe-portrait.jpg` — note the shipped build inlines it as
base64 via Vite `?inline`, and that inlined copy lives in the pushed source),
1 SDF data file (`game/public/sdf/trex-sdf.bin`), and 3 root QA screenshot
PNGs. Also excluded by design: `node_modules/`, `game/dist/` build output,
`docs/game/` built output, and `.git/`.

| File | Bytes |
|---|---|
| game/public/audio/clips/birds_loop.mp3 | 480907 |
| game/public/audio/clips/brush_1.mp3 | 7567 |
| game/public/audio/clips/brush_2.mp3 | 6731 |
| game/public/audio/clips/brush_3.mp3 | 6731 |
| game/public/audio/clips/brush_4.mp3 | 13000 |
| game/public/audio/clips/brush_5.mp3 | 8403 |
| game/public/audio/clips/canvas_loop.mp3 | 360848 |
| game/public/audio/clips/cave_loop.mp3 | 528867 |
| game/public/audio/clips/clink_bucket.mp3 | 33062 |
| game/public/audio/clips/clink_ting_1.mp3 | 3805 |
| game/public/audio/clips/clink_ting_2.mp3 | 2969 |
| game/public/audio/clips/clink_tool.mp3 | 23449 |
| game/public/audio/clips/collapse_1.mp3 | 84471 |
| game/public/audio/clips/collapse_2.mp3 | 97010 |
| game/public/audio/clips/dig_hammer_1.mp3 | 5895 |
| game/public/audio/clips/dig_hammer_2.mp3 | 11328 |
| game/public/audio/clips/dig_hammer_hit.mp3 | 6731 |
| game/public/audio/clips/dig_pickaxe_1.mp3 | 6731 |
| game/public/audio/clips/dig_pickaxe_2.mp3 | 6731 |
| game/public/audio/clips/dig_pickaxe_3.mp3 | 6731 |
| game/public/audio/clips/dig_pickaxe_hit.mp3 | 3805 |
| game/public/audio/clips/dig_shovel_1.mp3 | 6731 |
| game/public/audio/clips/dig_shovel_2.mp3 | 7567 |
| game/public/audio/clips/dig_shovel_3.mp3 | 6731 |
| game/public/audio/clips/dig_shovel_4.mp3 | 6731 |
| game/public/audio/clips/dig_shovel_5.mp3 | 6731 |
| game/public/audio/clips/dig_shovel_6.mp3 | 6731 |
| game/public/audio/clips/dig_shovel_7.mp3 | 6731 |
| game/public/audio/clips/dig_shovel_whole.mp3 | 11328 |
| game/public/audio/clips/drill_loop_1.mp3 | 47691 |
| game/public/audio/clips/drill_loop_2.mp3 | 47691 |
| game/public/audio/clips/knock_1.mp3 | 8821 |
| game/public/audio/clips/knock_2.mp3 | 8821 |
| game/public/audio/clips/knock_single.mp3 | 5059 |
| game/public/audio/clips/night_loop.mp3 | 420720 |
| game/public/audio/clips/page_1.mp3 | 6731 |
| game/public/audio/clips/page_2.mp3 | 6731 |
| game/public/audio/clips/page_turn.mp3 | 87397 |
| game/public/audio/clips/pebbles_fall_1.mp3 | 7149 |
| game/public/audio/clips/pebbles_fall_2.mp3 | 6731 |
| game/public/audio/clips/pebbles_fall_3.mp3 | 9657 |
| game/public/audio/clips/pebbles_pour.mp3 | 26375 |
| game/public/audio/clips/pencil_loop_1.mp3 | 112893 |
| game/public/audio/clips/pencil_loop_2.mp3 | 129193 |
| game/public/audio/clips/scribe_loop_1.mp3 | 54796 |
| game/public/audio/clips/scribe_loop_2.mp3 | 54796 |
| game/public/audio/clips/scribe_tap.mp3 | 13000 |
| game/public/audio/clips/step_1.mp3 | 5059 |
| game/public/audio/clips/step_2.mp3 | 5477 |
| game/public/audio/clips/step_3.mp3 | 5477 |
| game/public/audio/clips/step_4.mp3 | 3387 |
| game/public/audio/clips/step_5.mp3 | 7149 |
| game/public/audio/clips/step_6.mp3 | 4223 |
| game/public/audio/clips/trowel_1.mp3 | 7985 |
| game/public/audio/clips/trowel_2.mp3 | 15508 |
| game/public/audio/clips/trowel_3.mp3 | 6731 |
| game/public/audio/clips/trowel_4.mp3 | 6731 |
| game/public/audio/clips/trowel_5.mp3 | 6731 |
| game/public/audio/clips/wind_loop.mp3 | 372760 |
| game/public/sdf/trex-sdf.bin | 1171383 |
| game/src/assets/marlowe-portrait.jpg | 46446 |
| game/src/assets/voice/complete-skeleton-tyrannosaurus-rex.mp3 | 573284 |
| game/src/assets/voice/find-dike.mp3 | 573668 |
| game/src/assets/voice/find-fault.mp3 | 511076 |
| game/src/assets/voice/find-mineral.mp3 | 522596 |
| game/src/assets/voice/find-mold-cast.mp3 | 483044 |
| game/src/assets/voice/find-vein.mp3 | 499172 |
| game/src/assets/voice/first-bone-strike.mp3 | 444644 |
| game/src/assets/voice/first-extract.mp3 | 544100 |
| game/src/assets/voice/identify-ankylosaurus.mp3 | 610916 |
| game/src/assets/voice/identify-brachiosaurus.mp3 | 678116 |
| game/src/assets/voice/identify-stegosaurus.mp3 | 652004 |
| game/src/assets/voice/identify-triceratops.mp3 | 525284 |
| game/src/assets/voice/identify-tyrannosaurus-rex.mp3 | 512996 |
| game/src/assets/voice/identify-velociraptor.mp3 | 583268 |
| game/src/assets/voice/layer-deep-deposits.mp3 | 622820 |
| game/src/assets/voice/layer-limestone.mp3 | 612068 |
| game/src/assets/voice/layer-sandstone.mp3 | 498404 |
| game/src/assets/voice/layer-sediment.mp3 | 575204 |
| game/src/assets/voice/layer-shale.mp3 | 688484 |
| game/src/assets/voice/layer-topsoil.mp3 | 470756 |
| game/src/assets/voice/welcome.mp3 | 474212 |
| game-start-screenshot.png | 98737 |
| qa-dig-screenshot.png | 30021 |
| qa-dig-screenshot-2.png | 24696 |
