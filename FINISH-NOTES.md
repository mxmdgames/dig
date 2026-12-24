# BREAKING GROUND — finish build notes

Branch: `finish/slice-complete` (off `vo-slice1` @ a744436). Not merged,
not pushed, published nowhere. The live game and the published slice
preview are untouched.

## What "finished" now includes

The full VERTICAL-SLICE.md loop, playable start to finish in one build
(`?slice=1`): prospect (float) → grid mapping → fine-grid excavation
with the per-bone distance field → jacketing (crack → consolidant →
trench → undercut → plaster → flip) → **prep lab** (jacket opening +
air scribe, the scribe's only home) → **museum** (mount, plaque,
publication, reputation, first season funding). Three places, one HUD,
travel by the always-visible Quarry / Prep lab / Museum buttons or
L / U / Q keys.

- **Prep lab** (`prepLab.ts`): bench scene at camp; hold Work on the
  jacket to open it; scribe clears matrix per probe point; scribing
  bare bone damages (never destroys); a shed fragment pieces back for
  partial recovery. The bone is worked in **6 sections** — each section
  that reaches clean fires a sheen flash on the bone + a soft real
  knock + the running prep % (PowerWash chunking, per the comps
  research). Prepared quality is the bone's physical state, carried
  through — nothing is re-rolled.
- **Museum** (`museum.ts`): hall with 10 pedestals in skeleton order;
  mounting is the publication event — reputation is granted there,
  never at the flip, never by the clock; first publication awards
  season funding (400 + reputation × 10 = 610 in QA). Plaques give
  name, formation, field condition %, post-prep %. The journal's
  completeness line is honest: "N of 10 bones on display (NN% of this
  specimen, as found — it was never whole…)".
- **Story** (`story.ts`): the ChatGPT consult's 13 beats + 2 session-arc
  beats, **verbatim**, as subtitles (voicing is a later step), the six
  field-notebook entries verbatim, and the published catalog entry
  verbatim. Session pacing follows the consult: the first session's
  arc ends on the small discovery; jacketing/prep/display are later
  milestones in the same sitting if the player keeps going — built,
  not gated.
- **Cutscenes** (in-engine, no video): opening arrival, first float,
  grid laying, first bone contact, the flip (the lift happens
  mid-scene), lab arrival, museum reveal + publication. Slow drifts
  only; lines auto-advance at reading pace; E/Space/click steps;
  **holding the advance key skips**; input locked only during the
  scene; each fires once per save (later occurrences fall back to the
  plain dialogue strip). Framing follows storyboard frames 33–38;
  character pose hooks are wired (below) but no characters are in
  frame yet. A **recap beat** closes each mounting: the specimen's
  field record (buried → exposed % → field condition → post-prep %)
  read back from the real numbers.
- **Guidance** (the release gate after the owner's iPhone verdict): verb-first
  objective line from the first frame, updated the same frame as every
  state change, with counts ("1 of 3 pieces"); the always-on macro
  ribbon Prospect → Grid → Dig → Jacket → Prep lab → Museum; centre
  prompts with key glyphs at the moment of relevance; damage feedback
  that says why + the fix + that recovery exists, in prompt AND voice;
  journal with per-bone journey %, prep %, next-step text, and a
  "show me" button that pulses the bone in the world; **Show remaining
  (H)** — lights uncleaned matrix in the lab, pulses every bone still
  in the ground in the field; a Work toggle button (84 px on touch)
  so no action requires a long hold. Cold-player audit:
  `build-progress/finish/cold-player-check.md`.
- **Audio**: the real-recordings module is in — 59 CC0 Freesound clips
  (dig/brush/chip on the documented bone-knock equivalent, scribe,
  footsteps, canvas, page, surface/camp ambience). The placeholder
  WebAudio knock is gone. One deviation from the source module,
  diff-verified: a `setClipBase()` export so clips resolve under any
  deploy subpath.
- **Startup**: per-bone SDFs are pre-baked to a shipped asset
  (3.1 MB) + IndexedDB cache. `sdfMissing: 0` in every QA run.
- **Post chain**: EffectComposer (bloom 0.32 / grade / OutputPass over
  the kit's AgX) builds and runs on GPU paths; on the SwiftShader
  software renderer it is bypassed (flagged in the bag) rather than
  crawled. Kit material untouched.
- **Characters**: `characters.ts` holds the integration seams for the
  rigged Marlowe + crew models (branch models/characters): spawn
  points per scene, the two-person lift pair computed per bone, and
  `playPose()` hooks already called at the scribe demo (lab arrival),
  the lift (flip), and the point (museum reveal). No-ops until the
  rigs land; no stand-ins were hard-coded.

## Verification (all headless Chromium, SwiftShader software renderer —
## every perf figure is indicative only)

- **FINISH-QA: PASS** (full loop driven through real code paths):
  vertebra exposure 0.93–0.98, jacketing stages all 1.00, flip loss 0,
  field condition 70% → lab cover remaining 0.03, prepped, post-prep
  69%, mounted 1, reputation 21 (0 after the flip — publication is at
  mounting), funding 610, **zero console errors**. Screenshots:
  `build-progress/finish/qa-finish-final/` (prospect, excavate,
  jacket, lab-arrival, lab-prepped, museum-display).
- **SLICE-QA: PASS** (regression on the original slice staging):
  exposure 0.98, stageBeforeFlip "jacket", extracted, flipLoss 0.
- **SAVE-TEST: PASS** (browser-level, three phases): savemake →
  reload restores the extracted vertebra → fresh-context import
  through the HUD's real file input restores it too. (An early run
  failed phase 3 on a test-side race — reading state before the
  import→reload chain finished under SwiftShader; polling fixed the
  test, the game path was sound.)
- **Guidance/cutscene check**: first frame has the objective line and
  the labelled ribbon in the DOM; the opening cutscene plays; the
  hold-to-skip mechanism verified with an in-page key probe (the
  scene ended during the hold and the queued discovery beat played
  after — under SwiftShader the page is so CPU-starved that
  Playwright's 1.1 s synthetic hold doesn't accumulate 800 ms of
  page time, which is a test-rig artifact, not game behavior).
- **QA-DIG: FAIL — environmental, proven not a regression.** The
  default game's code is byte-identical on this branch (the finish
  diff touches only `game/src/slice/*`). The pre-finish baseline
  build fails with the identical reasons ("player did not settle
  within 20 s") run alone on this VM, while its samples show digging
  and settling working exactly (feetY −0.6/−2/−3 tracking groundAt,
  persistence 3/3 match). The settle check is wall-clock; this VM's
  SwiftShader throughput dropped over the day. Evidence:
  `build-progress/finish/qa-dig-baseline/` vs `qa-dig2/`.

## Load time

- Before: ~20–25 s to ready (per-bone SDF bake ~2 s × 10, on top of
  load) — measured on the slice build.
- After: **loadMs 708–2,820 ms** across QA runs on the software
  renderer (SDF prime ~120 ms, bone build ~295 ms; variance is
  SwiftShader + VM load). First load is a few seconds even here;
  on a real GPU it is dominated by asset fetch, not baking.

## Genuinely open

1. **Bone models**: the models-overhaul geometry swap into the slice
   had not landed on `vo-slice1` when this build finished (branch
   still at a744436), so there was nothing new to merge. The slice
   still renders stand-in primitive bone geometry — the single
   biggest visual gap, in the field, on the bench, and on the
   pedestals. When the swap lands: merge `vo-slice1`, re-run
   `game/scripts/prebake-sdf.ts` (fingerprints change), re-run
   FINISH-QA.
2. **Characters**: rigs land on `models/characters`; seams are ready
   (`characters.ts`). Cutscene framing was composed for their
   positions (storyboards 34/36/38 show hands/people we cannot yet
   reproduce).
3. **Scene visuals vs the Gemini targets (30/31/32)**: composition
   and light direction match (bench + lamp pool; dark hall + warm
   spots), but props/materials are low-poly stand-ins — no specimen
   drawers, no magnifier lamp, no placard text geometry. A polish
   pass against the references is owed once models land.
4. **Post chain on real GPU**: unverified — every run here was
   SwiftShader, where the chain is bypassed by design. Needs one
   real-device pass.
5. **Voicing the story beats**: text/subtitles only, per the bench
   split; the 21 voiced beats are the old education pack's.
6. **Cold-player gate, human half**: the scripted audit is written
   and the first-frame checks pass; a zero-briefing human on a real
   phone is still the deciding test (two residual risks are named in
   the audit: wrong-way prospecting pull, the lab stance bound).
7. Session-2+ short versions of cutscenes are the plain dialogue
   strip (beats fire once per save) — acceptable per the brief's
   "or not at all", flagged here as a choice, not an oversight.

## Next gap (pick)

Merge the real T. rex bone models the moment the swap lands on
`vo-slice1`, re-bake SDFs, and put the finish build in front of the owner
on his iPhone. Everything else (character rigs, scene polish, GPU
post pass) queues behind the geometry, because bones are what the
player looks at in all three scenes.

## Merge addendum — real bone models landed (2026-12-23)

`vo-slice1` @ `23e61ae` (slice-2 bone swap) merged into
`finish/slice-complete` (merge commit `2ecccaf`). Open item 1 above is
closed: the slice now renders the models-overhaul T. rex bones in all
three scenes — field, bench, and pedestals.

### The one conflict, and how it was resolved

Only `game/src/slice/bones.ts` conflicted. The two sides had each
rewritten `buildBone`:

- finish side: stand-in primitive geometry + the pre-bake pipeline
  (shipped SDF asset / IndexedDB cache priming via `sdfCache`,
  `boneSdfCell`, `primeBoneSdfs`);
- swap side: real model geometry via the watertight adapter
  (`models/modelBones.ts`), SDF baked from the adapter's proxy
  geometry with `repairSdfSign` applied, plus `modelStats` /
  `signFlips` diagnostics.

Resolution preserves both: `buildModelBoneGeometry` runs once per
bone (memoized in `modelBoneBuild`); `boneGeometry(def)` — the export
`sdfCache` and the pre-bake script key fingerprints on — now returns
the repaired model geometry; `buildBone` takes the primed SDF when
one is primed and otherwise bakes from the proxy + sign repair and
stores to the IDB cache. The Claude kit under `game/src/slice/kit/`
is byte-identical to both parents (verified by diff). `sliceMain.ts`
auto-merged cleanly, keeping the finish scenes/guidance AND the
swap's trowel-finishing QA staging + `vertexColors: true` bone
material.

To keep the shipped asset identical to a runtime bake,
`game/scripts/prebake-sdf.ts` and `verify-sdf-roundtrip.ts` were
updated to the same recipe (proxy bake + `repairSdfSign`); the
fingerprint rule is unchanged.

### SDF pre-bake

Re-ran `game/scripts/prebake-sdf.ts`: all 10 bones baked from the
real model geometry — new shipped asset `game/public/sdf/trex-sdf.bin`
is 1,171,383 bytes (was 3.1 MB over primitives; the model fields sit
in tighter grids). Sign repairs landed where the swap's diagnostics
predicted (vertebrae 121–168 flips, skull 2, others 0). Round-trip
verify is sample-exact PASS for trex-tooth (12,420 samples) and
trex-neck-vertebra (72,488 samples).

### Re-verification (headless Chromium, SwiftShader software renderer
### — perf figures indicative only)

- **FINISH-QA: PASS** — full loop prospect → jacket → prep → museum
  through real code paths: vertebra exposure 0.99, jacketing stages
  all 1.00, flip from "jacket", extracted, flipLoss 0, publication
  recorded ("Neck vertebra (T. rex) — field condition 40%, post-prep
  38%"), **zero console errors**, `sdfMissing: 0`, loadMs 2,278
  (SDF prime 499 ms, bone build 773 ms). Evidence:
  `build-progress/finish/qa-finish-merged/`.
- **SLICE-QA: PASS** (regression) — exposure 0.99, stageBeforeFlip
  "jacket", extracted, flipLoss 0, zero console errors,
  `sdfMissing: 0`, loadMs 830. Evidence:
  `build-progress/finish/qa-slice-merged/`.
- **SAVE-TEST: PASS** (browser-level) — savemake → reload restores
  the extracted vertebra → fresh-context import through the HUD's
  real file input restores it too; zero errors. Evidence:
  `build-progress/finish/qa-save-merged/save-test-report.json`.

### Screenshots (real bones, all three scenes)

From the FINISH-QA run: `build-progress/finish/merged-excavate.png`
(real skull/jaw/vertebra/scapula in the pit),
`build-progress/finish/merged-lab-prepped.png` (real vertebra on the
prep bench), `build-progress/finish/merged-museum-display.png` (real
vertebra mounted on its pedestal). Full shot set incl. prospect and
jacket stages: `build-progress/finish/qa-finish-merged/`.

### Honest residuals

- The scripted QA excavation is rougher on the real vertebra than on
  the primitive: field integrity 0.38–0.40 (was 0.70). All loss is
  excavation damage before the tool limiter bites (the shovel works
  more surface points on the real geometry); jacketing/flip still
  cost 0 and the loop completes. This is a tuning observation for
  human play, not a merge defect — the same staging on `vo-slice1`
  produced 0.59 with fewer iterations.
- The FINISH-QA bag's trailing `live` snapshot reads place "lab",
  mounted 0 — a polling artifact of the live-state diagnostic at
  wait exit (pendingAtWaitExit 2); the mounting itself is proven by
  the publication line and the museum screenshot.

---

## Addendum — character integration (2026-12-23)

The rigged character pass (`models/characters`,
`modules/character-models/`) is integrated into the finish build.
Marlowe is present and posed in all three scenes, a crew member joins
her for the flip lift, and the player's first-person hands replace the
bare tool view.

### Vendoring (verbatim, verified)

`game/src/slice/characters/` holds the kit: `rig, grips, poses,
materials, marlowe, crew, hands, accessories` from
`modules/character-models/`, plus `tools` from
`modules/fossil-models/tools.js` (the rebuilt-grip tool set: air
scribe 15 mm body, fixed pick head, trowel, brush, consolidant bottle
+ dental pick). Every file was diffed against its source with headers
and import lines stripped: **all bodies byte-identical**. The only
changes are the provenance header, `// @ts-nocheck`, and import
rewrites for the flattened folder (character `materials` takes the
fossil material SLOTS from `../models/materials`; `countTriangles`
from `../models/util`). All adaptation lives in the adapter,
`game/src/slice/characters.ts`; the kit itself is untouched.

### Adapter (characters.ts) — what it adds and why

- **Staging.** One Marlowe build per scene (an Object3D has one
  parent): field (standing at the hero bone, yaw computed to face it
  — the seam file's spawn-yaw formula faced her away; corrected),
  lab (at the prep bench), museum (yaw computed toward the pedestal
  arc — the seam's guessed 0.5 rad faced her away from the mounts).
  Crew is field-only, hidden until the flip. FP hands are a child of
  the shared camera; wrist midpoint measured at init and the group
  offset solved so the gloves sit at the frame's lower corners.
- **Pose-library flaw found by measurement:** the kit poses carry no
  arm adduction — wrists sit ~0.62 m lateral of the body axis (hand
  spread ~1.24 m) in every pose, so no hand ever reaches a prop.
  The adapter merges an `ADDUCT` table into the upperarm eulers per
  pose (lift ∓0.58, brush R +0.62, scribe R +0.60 / L −0.70,
  plaster ∓0.52, pick ∓0.45, point R +0.35, idle ∓0.20) and a
  `POSE_LAYERS` raise for the scribe demo (the kit's airScribe wrist
  rides at 0.86 m; the bench specimen centre is 1.26 m).
- **Contact solver** (`solveHandTo`): after posing, the character
  group is translated (XZ free, Y clamped ±0.04/step, ≤4 iterations)
  and, when the target is below the hand, a crouch layer (hips drop +
  spine/chest pitch, composed against the base pose values because
  `rig.applyPose` entries are absolute) closes the rest. A pivot
  search about the primary contact can swing the second hand onto
  its target. `pivotYaw` uses the three.js R_y convention — an
  earlier sign mismatch was caught by measurement and fixed.
- **Hooks wired in sliceMain:** `initCharacters` in `build()`,
  `setCharacterPlace` in `setPlace()`, `setFPTool` in `setTool()`
  (FP hands now hold the active tool: shovel/pick/trowel/brush in
  the field, air scribe in the lab), `updateCharacters` per frame
  (Marlowe `lookAt` the player in field/museum mentor beats, the
  mounted pedestal when pointing; head stays on the work in the
  lab), `setActiveBone` + lift poses in the flip cutscene,
  `releaseCutscenePoses` in `endCutscene()`, `setMuseumTarget` in
  `doMount()`. The pre-existing `playPose()` seam calls now drive
  real rigs; `requestedPoses` still logs them for QA.

### Hand-to-prop contact (measured, wrist/hand-mid to target, metres)

| Contact | Gap | Note |
| --- | --- | --- |
| Lab scribe hand → specimen | 0.000 | tripod grip, scribe tip on the bone |
| Field brush hand → hero bone | 0.000 | pinch grip, bristles on the surface |
| Flip lift, second lifter | 0.000 | both hands on the jacket |
| Flip lift, lead (Marlowe) | 0.077 | hands at the jacket edge; residual from the two-hand single-rigid-body solve |
| Lab steadying hand → specimen | 0.207 | **cannot reach** — see below |
| Lab steadying hand → bench | 0.117 | flat hand planted on the bench beside the specimen |

The steadying hand is a genuine geometric limit, probed exhaustively
(stance rotations 0…±0.8 rad × adduction −0.52…−0.85): the pose's
hands are ~0.9 m apart, the specimen is 0.6 m wide, and her stance
distance is set by the scribe hand's exact contact — the flat hand's
wrist floors at ~0.14 m from the surface. Rather than leave it
hovering in air (the defect the character crew flagged), the adapter
plants it on the bench at the azimuth the hand actually occupies —
the preparator's other real stance. Reported plainly: it does not
touch the specimen.

### Performance (headless SwiftShader — indicative only, as before)

- Added geometry: Marlowe 8,298 tris (brief said 8,178; measured
  8,298 in-build), crew 7,828, FP hands 4,408. Per-scene character
  totals: field 16,126 tris, lab 8,298, museum 8,298; FP hands ride
  the camera in every scene. Meshes: Marlowe 13, crew 11, hands 3
  bare / 21 with a tool attached — draw calls rise by roughly the
  mesh count of the one or two rigs visible in a scene.
- Rig build time ~100–155 ms total for all five builds at load.
- Load time: 752–817 ms across the character QA runs vs 708–2,820 ms
  in the pre-character FINISH-QA runs — no regression. DPR 1.25
  mobile cap untouched; characters add no per-frame allocation
  beyond the existing lookAt/pose state.

### QA (integrated build, zero console/page errors throughout)

- **CHARACTERS-QA: PASS** (new `?qa=characters` mode) — all rigs
  built, all places staged, contact gaps above, FP tool swap,
  crew visibility window. Evidence:
  `build-progress/finish/qa-characters-shipped/`.
- **FINISH-QA: PASS** — full loop intact with characters live
  (prospect → excavate → jacket → flip → lab → mount → publication,
  funding 510, `sdfMissing: 0`, loadMs 752); the field loop now also
  captures the posed flip lift. Evidence:
  `build-progress/finish/qa-finish-characters/`.
- **SAVE-TEST: PASS** — evidence:
  `build-progress/finish/save-test-characters/`.
- Screenshots in `build-progress/finish/`:
  `characters-marlowe-quarry.png`, `characters-lab-scribe-demo.png`,
  `characters-flip-lift.png`, `characters-museum-point.png`, plus
  grip verification close-ups `characters-verify-scribe-grip.png`,
  `characters-verify-brush-grip.png`,
  `characters-verify-brush-field.png`,
  `characters-verify-lift-grip.png`.

### Honest residuals

- Steadying hand rests on the bench, not the specimen (above).
- Lead lifter's hands sit 0.077 m off the jacket centre targets —
  at the jacket's edge in the screenshots, not floating.
- Marlowe's lab stance puts her on the camera side of the bench
  (the corner stance the solver converged to); the scribe demo reads
  correctly from the player's bench-side viewpoint.
- Poses are static holds (the kit has no animation clips); mentor
  beats move only her head via `lookAt`. No walk cycle exists to
  drive, so she does not walk between staging points.

## Addendum — Marlowe becomes a codec call (2026-12-23)

the owner's direction: Dr. Marlowe is no longer a 3D character. She reaches
the player the way a PS1 codec call reaches Snake — a photo portrait
pops up with a frequency readout, her line types out, and her recorded
voice plays. The player and the crew member stay 3D; she is on the
radio, not in the room.

- **The module** (`game/src/codec/`): `CodecCall.ts` (vanilla class,
  used by the slice HUD) + `CodecPanel.tsx` (React twin for the main
  game) sharing `codec.css` and one portrait. Panel: MARLOWE
  nameplate + beat title as subject, **FREQ 140.85** (fixed everywhere)
  with animated signal bars, portrait under a green phosphor grade
  with scanlines and a travelling scan band, typewriter line at
  150 chars/s with a blinking block cursor, waveform footer that
  animates while the line is fresh, signal-lock flicker on open,
  static flicker on line change. Touch and mouse both advance (panel
  click; the slice keeps E / Space / click, the main game adds
  Next / Skip buttons). No MGS assets, fonts, or logos — the homage is
  layout only.
- **Portrait**: head-and-shoulders crop from
  `concept-art/marlowe-head-closeup-gemini-v1.jpeg`, saved as
  `game/src/assets/marlowe-portrait.jpg` (504×604). The 21 recorded
  voice MP3s are untouched and still keyed by the same beat triggers.
- **Slice wiring**: `SliceHud.showDialogue/hideDialogue` keep their
  signatures and now drive the codec — every Marlowe presentation
  routes through it: mentor beats, story beats, cutscene lines, and
  the museum/publication story beats. Voice behaviour unchanged
  (education beats voiced; story beats text-only, as before).
- **Main game wiring** (`App.tsx`): a showing beat renders the
  CodecPanel over the stage; the old dialogue strip now carries only
  the context prompt. Voice effect unchanged.
- **3D retirement** (`characters.ts`): Marlowe is never built —
  `marloweField/Lab/Museum` stay null and every staging entry point
  already null-guarded, so her old call sites no-op. The flip lift is
  the crew member's alone, from the lead end (solo hand gap
  0.141 m, recorded in `characterStats().contactGaps`). The vendored
  `characters/marlowe.ts` builder stays in the tree for provenance,
  unimported. `characterStats` now reports
  `marlowePresentation: "codec"` and `marloweTris: 0`.
- **QA expectation updated**: `?qa=characters` no longer stages
  Marlowe poses. It now verifies the codec itself (the voiced welcome
  beat opens the panel; stepping the dialogue closes it), the solo
  crew lift, and the lab/museum standing empty of her.

### Verification (headless Chromium, SwiftShader — indicative only)

- `tsc --noEmit`: clean. `vite build`: clean.
- **CHARACTERS-QA: PASS** — codec opened on the welcome beat and
  closed on advance; `marloweTris 0`, `meshes.marlowe 0`.
- **SLICE-QA: PASS** — vertebra exposure 0.99, integrity 0.56,
  stageBeforeFlip "jacket", extracted.
- **FINISH-QA: PASS** — full loop; mounted 1; publication granted
  ("Preliminary note: a single neck vertebra referred to
  Tyrannosaurus rex (55% intact)"); reputation 17; funding 570.
- **SAVE-TEST: PASS** — savemake export 8,217,204 bytes; reload and
  import both restore extracted 1 with zero bag errors.
- **Round-2 node tests: ALL PASS** (unchanged modules).
- Screenshots: `build-progress/finish/qa-codec/` (the panel open on
  the opening cutscene, lines 1–2), `qa-finish-codec/flip-lift.png`
  (crew alone at the jacket — compare
  `build-progress/finish/characters-flip-lift.png`, the old two-person
  lift with Marlowe).
