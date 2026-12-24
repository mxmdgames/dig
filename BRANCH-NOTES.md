# visual-overhaul — branch notes & integration checklist

Branch: `visual-overhaul` (from main @ 5ce8080). Worktree: ~/workspace/breaking-ground-visual.
Do NOT merge to main / push without owner direction. Artifact is frozen; this is repo-only work.

## Sequencing (owner direction, 2026-12-23)

1. Materials / lighting / input land first — branch stays playable throughout.
2. Terrain mesher swap (smooth density-field terrain, marching cubes or the
   prototype's better-evidenced equivalent) is the FINAL step, integrated from
   `modules/smooth-terrain/` when that prototype lands. Keep: sparse-delta dig
   data/save model, chunked remesh-on-edit only, render-side-only culling,
   quality ladder, QA-DIG: PASS gate.
3. HELD (do not build): per-face voxel UV texturing and AO baked into cube
   geometry — the smooth mesh has no per-face UVs. Terrain textures are
   designed for TRIPLANAR mapping (world-space projection, blended by
   height/density) via `buildLayerTextures()` in game/src/game/textures.ts.

## North star audit (DESIGN-NORTH-STAR.md, owner 2026-12-23)

"This is an archaeological sim and should play as such — hyper realism. A
calm game that teaches you things." Applied across this branch:

- Screen shake REMOVED (was set on every tool hit and jittered the camera).
  Tool effort now reads through sound, dust, and the swing animation only.
- Verified already-aligned, no change: the discovery cue is a warm
  struck-mallet motif, explicitly "never a fanfare"; dig particles are
  material-colored dust/debris, not loot-pop sparkles; there are no
  countdown/pressure timers anywhere (durability/battery are wear, not
  clocks); the drill viewmodel's sub-centimetre jitter is tool vibration,
  kept deliberately; walking head-bob is ±3.5 cm locomotion, kept.
- Dialogue is patient by design — the input fix makes advancing the player's
  own pace (click/E), with auto-repeat unable to skip beats.
- Teaching stays discovery-triggered only (Marlowe beats + Field Notes fire
  on real finds/layer entries; no textbook popups added by this branch).
- Standing rule for every remaining workstream on this branch: where a
  browser compromise is forced, choose the option that feels most like the
  real work and note the compromise honestly in the report.

## Landed

- vo-input (b700863, merged 2ec7987): dialogue advance by click/E/Space with
  tool suppression; panels exit pointer lock; no auto-lock in beginPlay;
  re-lock only on next canvas click; "Click or E — next" hint (desktop).
  Coordinator tweak on top: E/Space advance ignores key auto-repeat
  (!e.repeat) so holding a key can't skip beats unintentionally.

## Integration checklist — Delicate Work in-game presentation (owner, 2026-12-23)

When the Delicate Work integration (integrate/delicate-work +
fix/delicate-feedback) lands IN THE GAME (not the standalone demo):

- [ ] On extraction of a real bone, the player enters the mini-game IN-WORLD:
      first-person close view of the actual bone still in the ground, air
      scribe working the matrix around it, dust in the headlamp light.
      References: concept-art/12-delicate-work-gauge.jpeg,
      concept-art/05-delicate-work-airscribe.jpeg.
- [ ] Big resistance gauge along the BOTTOM of the screen; integrity readout
      present. NOT an abstract panel / flat UI screen — the camera moves in
      close; the player should feel they never left the trench.
- [ ] Mechanics, feedback system, difficulty-by-rarity table, and consumables
      stay EXACTLY as built on fix/delicate-feedback. This note governs look
      and framing only.
- [ ] Minor/loose finds keep quick extraction (standing design). The
      mini-game is for real bones (skeleton bones, rarity-gated per the
      integration contract).

## Rendering mandates compliance (RENDERING-MANDATES.md, owner 2026-12-23)

| # | Mandate | Branch status |
|---|---------|---------------|
| 1 | Lighting — SUPERSEDED by owner ruling 2026-12-23 ("Do what Claude said"): HYBRID model. Bake static scenery ONLY (camp, surface props, museum — indirect lightmaps); the dig gets DYNAMIC sun + headlamp with occlusion derived from the density field (kit mesher's `occ` attribute). | ADOPTED as the program. Kit lighting.ts is the reference structure (baked indirect via lightMap uv1 for static scenery; realtime sun with manually-invalidated shadow map + headlamp; hemisphere ambient modulated by density occlusion). The cube path keeps its current dynamic sun/headlamp + vertex-brightness channel (it is the live public version; the branch is its proving ground). Deliberate deviation, recorded: tone mapping stays ACES (the post chain is tuned around it) rather than the kit's AgX — the ruling adopts the kit's lighting MODEL, and ACES vs AgX is a grade detail the post chain owns. The camp lamp exception from the old model is resolved by the hybrid: the camp is static scenery, so its lamp becomes baked indirect + emissive in the slice. |
| 2 | KTX2/Basis for shipped textures; atlas <= 2048²; tex mem <= 128/256 MB | COMPLIANT BY CONSTRUCTION + numbers: this build ships ZERO texture files — all textures are runtime-generated canvases, so there is no uncompressed file payload. GPU memory at 256px sets: 9 layers x (color+bump) x 256² x 4B ≈ 4.7 MB, bone ~0.75 MB, props ~0.6 MB → ~6 MB total, far under budget. If textures ever become shipped assets, KTX2 applies at that point. |
| 3 | Draw calls <= 120 mobile HIGH / <= 200 desktop ULTRA; report asset weight per build | MEASUREMENT IN FLIGHT (iteration-1 verification): earlier QA sample showed 27 draw calls at surface. Dist totals to be recorded per verification pass. |
| 4 | Progressive loading — THREE LAYERS (owner-specified); manifest checked in; wrong layer = defect | MANIFEST BUILT: `game/ASSET-LAYERS.md` assigns every asset exactly one layer with measured sizes. **Layer 1 total: 970,923 B (~0.97 MB) of the ~3 MB budget** (index.html 633 B + JS 944,595 B + CSS 25,695 B; textures/ambience are runtime-generated, 0 shipped bytes). Voice is correctly lazy already (Audio constructed only when a beat plays; subtitles are the non-blocking fallback): Layer 2 voice 6.93 MB / 13 files, Layer 3 voice 4.72 MB / 8 files. Three tracked defects in the manifest: D-LOAD-1 no code-splitting (L3 UI code rides in the L1 bundle — within budget today), D-LOAD-2 all 9 layer texture sets generate in the startup path (ms-scale CPU; lazy per-layer generation lands with the mesher), D-LOAD-3 world build is monolithic pre-play (chunk streaming by layer lands with the mesher). Distance LOD still arrives with the mesher. |
| 5 | Frustum + chunk-graph occlusion, render-side only, conservative | COMPLIANT. Existing flood-fill chunk-graph occlusion (underground chunks drawn only when connected through dug openings) + three.js frustum culling; culling never touches data/saves (standing rule, enforced in code review of every terrain change). |

| 6 | GPU acceleration when available; software rendering detected, shown honestly in Settings, quality capped for CPU; perf figures always labeled GPU vs software | WIRED. three r188 is WebGL2-only; renderer created with powerPreference "high-performance" (pre-existing). Startup detection (WEBGL_debug_renderer_info) now also publishes `rendererLabel`/`softwareRenderer`: Settings (pause panel, under Graphics quality) shows the GPU label, or — on software — a plain warning that rendering is CPU, quality is capped (pixel ratio 1, no shadow maps, any tier; saved tier untouched), and frame times are CPU timings. applyQuality enforces the cap for manual tiers too (previously only Auto). Instancing is used (fossils, rocks, scrub); compressed-texture path is N/A until textures ship as files (see #2). REPORTING RULE for this branch: every perf figure states GPU or SOFTWARE — the headless harness is SwiftShader = SOFTWARE, so all verification timings are CPU timings. |

Rule: meet the budgets or bring measured evidence — never silently exceed.

## Performance doctrine (PERFORMANCE-DOCTRINE.md, owner 2026-12-23)

Performance is designed in, never a later fix pass. Applied on this branch:

- **Pillar 3 audit + fix (frame loop allocations):** `cellAt()` allocated a
  tuple per call and ran 2+ times per frame; frame() also built two template
  strings per frame as cell keys and a fresh stats object per frame;
  recomputeOcclusion allocated its flood-fill queue per call; the dig
  fallback allocated a Vector3 per missed raycast. Fixed: allocation-free
  `cellIndexAt()` (packed voxel index) drives frame cell keys (numeric
  `lastCellKey`), enforceCameraClear, columnBodyBlocked, the occlusion eye
  seed and the raycast march; the occlusion queue and stats object are
  preallocated and mutated in place; the dig fallback reuses `fwdScratch`.
  `cellAt()` survives ONLY where two cells' coordinates must be held across
  sibling calls (aim-cell vs under-cell comparison in the D1 dig fallback) —
  a shared buffer there would silently break the D1 fix; the reason is
  documented at `cellIndexAt`. The HUD payload object (8 Hz) is the React
  state contract and stays a fresh object per push.
- **rAF-only loop audit:** the game loop is rAF with dt clamped to 0.05
  (pre-existing); hidden-tab pause is inherent and desired. No interval or
  timeout drives frame work, rendering, or physics. The QA dig sequence's
  two polling helpers were converted from setInterval to rAF for full
  compliance. Exempt non-frame timers, inventoried: autosave interval
  (15 s), persist debounce (700 ms), toast dismissal, loading-tip rotation,
  init build yielding, and AUDIO scheduling (drill stop, discovery-cue
  delay, ambience drip/distant-event timers in audio-recipes.js — sound
  events, never gameplay state).
- **Low-poly doctrine:** realism is bought with materials, texture, and
  light — never triangles. Geometry spends polys on silhouette only;
  surface detail rides on texture/bump/AO. Branch status: bone meshes are
  low-poly primitives whose realism comes from the mineralized-bone texture
  set (fossil pass); terrain detail is shader/texture-side (triplanar).
  Standing test for every report: if a surface's realism collapses with
  textures hidden, it was over-modeled and under-textured. Mesher
  integration inherits this: marching-cubes resolution is a silhouette
  budget, not a detail budget.
- **Measurement law:** every perf claim cites a measurement with the method
  named; headless/software figures are labeled indicative (SOFTWARE);
  the owner's iPhone run is the deciding measurement; a build over budget
  is a FAILED build and is reported as one.
- **QA-DIG gate record (2026-12-23, post-triplanar merge):** QA-DIG: PASS.
  Method: playwright-core + Chromium headless shell, SwiftShader (SOFTWARE
  — indicative only), mobile viewport 390x844 + touch + DSF 2 (the port's
  original PASS configuration), served from game/dist. Samples: feetY ==
  groundAt at -1/-2/-3, eye never solid, persistence 3/3 match, zero
  errors, draw calls [28, 14, 14]. NOTE: the same sequence run at desktop
  1280x720 in this environment FAILS the settle waiter ("did not settle
  within 20s") on baseline and branch alike, with identical perfect dig
  samples — the waiter compares a wall-clock timeout against the
  clamped-dt game clock, which runs slow under heavy software rendering.
  That is a harness-condition artifact, evidenced by the identical
  baseline failure; the dig mechanics themselves are sample-perfect in
  both configurations.

## Owner benchmark (2026-12-23)

"Right now our game looks like shitty Minecraft, we want GTA6." Every
screenshot comparison is judged against that ambition: if a shot could be
mistaken for a voxel demo, the iteration FAILS regardless of test status.
Cinematic post chain (calm-sim version — ACES, gentle bloom, vignette,
warm grade, depth fog; no arcade flash) is the cheapest large lever and
lands BEFORE the mesher swap so before/after screenshots show it.
Post chain LANDED (vo-post merged): EffectComposer — RenderPass (linear
HDR, HalfFloat, MSAA x4 desktop) -> UnrealBloomPass (threshold 0.8,
strength 0.32, radius 0.55) -> warm grade ShaderPass (multiply
1.05/1.01/0.93, saturation x1.06, warm shadow lift, scaled by
1 - depthMix*0.7 so underground cools back) -> OutputPass (ACES + sRGB).
Gating: LOW or softwareGL = bypassed entirely; MEDIUM = half-res bloom at
x0.7 strength; HIGH/ULTRA/Auto-GPU = full. QA-DIG: PASS on the lane.
Draw calls: scene 39/frame; full chain 54/frame at the surface (SOFTWARE
measurement). COMPROMISE ON RECORD: the chain has never run on real GPU
hardware here — the proof build forced the composer on under SwiftShader;
values are deliberately gentle, and a real-GPU screenshot pass (owner's
hardware) is the remaining check before the cinematic read is called final.
Coordinator's benchmark read of post-camp.png: the grade is real but
small on cube geometry — the shot still fails the voxel-demo test
(pre-mesher, expected). FLAG for iteration 2/3: in that capture the dig
field reads near-black vs iteration 1's mid-brown — verify on the current
build's re-capture whether triplanar topsoil/slope is too dark at grazing
angles; if it persists, it's an iteration-3 materials fix.

## Owner ruling 2026-12-23 — "Do what Claude said" (kit adoption program)

The outside Claude review is adopted as the technical program. Reference
implementation: `ai-consults/claude-kit/` (owner-directed trusted work
product; normal typecheck/test pass on integration still applies).

- **Fine grid + bone field are CORE, now:** coarse chunks + a bounded fine
  grid (~1-2 cm) around each specimen (kit specimenGrid.ts), and a
  precomputed per-bone distance field (kit boneField.ts) driving damage,
  exposure, and tool limits (toolTick at fixed 20 Hz — frame-rate
  independent, rAF-driven accumulator per the doctrine).
- **Remesh in a worker:** kit mesh.worker.ts + chunkManager.ts dirty-chunk
  queue (2 workers). Mesher: marching cubes over the density field with
  interpolated vertices + density-derived occlusion attribute (kit
  mesher.ts) — this is the smooth-terrain swap, now with a reference
  implementation instead of a from-scratch build.
- **Terrain material:** kit terrainMaterial.ts structure (texture-array
  strata by world height, fault throw support, occ attribute) fed by
  array textures generated from this branch's procedural canvas painters
  (textures.ts) — unifying the kit shader with our texture work.
- **Target slice:** one Hell Creek quarry, one partial skeleton, dug at
  fine resolution — built as a slice scene ALONGSIDE the cube game on this
  branch (cube version stays public and untouched; a slice must beat it
  before any swap — owner's point 4).
- **Save:** the kit's idb-keyval save serves the slice's own store; the
  cube game's save shape is untouched.

## Operating mode (owner, 2026-12-23): ZERG + UPHILL LOOP

Mass parallel lanes wherever work splits. Uphill loop until AAA: capture real
screenshots, compare against the reference board, fix the biggest gap,
re-capture, repeat. Every report states: iteration, gap closed, next biggest
gap. Parallel lanes outside this branch: modules/fossil-models/ overhaul
(integrate AFTER the mesher swap), Gemini round-3 per-model references,
modules/smooth-terrain/ prototype.

- Iteration 1 (DONE, merged d155c2f): gates — build/typecheck PASS;
  pointer-lock 3a-3d ALL PASS (no auto-lock; advancing click dug 0 voxels;
  panel opens release the lock; re-lock only on canvas click); draw calls
  39 surface / [28,14,14] pit (budget PASS); initial payload 970,138 B
  (PASS). Its desktop-viewport QA-DIG FAIL is the documented settle-waiter
  harness artifact (see the QA gate record above — the port-config run
  PASSES on the current branch). Its screenshots predate the triplanar
  merge and the glow-light removal. Ranked gaps: (1) cube meshing,
  (2) close-range underground materials flat, (3) surface light flat,
  (4) camp composition, (5) dig-field chessboard, (6) bone material
  visually unverified, (7) sparse dressing, (8) bare sky.
- Iteration 2 (DONE, merged f0deb2f): chessboard CLOSED (deterministic
  hash blend replaced the Math.random coin flip; zero Math.random left in
  meshChunk). QA-DIG: PASS (port config, --use-gl=swiftshader; disclosure:
  the settle-waiter outcome follows the GL launch flag in this
  environment — either flag's PASS with perfect samples is a valid gate,
  method named). Pointer-lock spot checks PASS. Camp-facing 180-degree
  turn works headlessly. New ranked gaps: (1) cube meshing, (2) dig field
  far too dark — near-black slab, (3) underground light coverage
  (headlamp-only per mandate 1), (4) triplanar reads as grain not strata,
  (5) surface light flat, (6) camp composition, (7) bone material still
  unverified, (8) sparse dressing, (9) bare sky.
- Iteration 3 (DONE, merged 6cb418c): double-darkening FIXED — vertex
  color is now brightness-only baked light (face shade x depth dim x hash
  variation, warm-white). Pixel proof: field mean luminance 29.4 -> 53.4
  (x1.82), field at 46% of surrounding ground (was 25%), ground unchanged.
  QA-DIG: PASS (port config; runs 1-4 failed only on the settle waiter
  while the shared VM was under another agent's Chromium load — passed
  unchanged once load fell; harness sensitivity, documented). Lamp-on pit
  capture taken (F toggles; lamp-lit wall region visible). Residual:
  topsoil albedo in the triplanar material is the next surface lever.
  NOTE: under the hybrid-lighting ruling this vertex channel is the cube
  path's bake only; the smooth path's occlusion comes from the density
  field (kit `occ` attribute).
- Slice integration (in flight, vo-slice1): kit verification + Hell Creek
  slice scene per the ruling section above.
- Triplanar terrain material (in flight, vo-triplanar): world-space
  projected layer textures blended by height with undulating band boundaries
  + slope rule; geometry-agnostic so it carries onto the smooth mesh.

## Pending

- vo-textures: pivoted mid-flight from atlas to triplanar-ready per-layer
  textures (buildLayerTextures) + unchanged bone/prop texture builders.
- vo-lighting: sky dome, player-following tight shadows, underground
  depth-mix (fog/light/exposure), camera point light, dust motes, vignette.
- Fossil/props materials pass (bone textures on bone meshes + fossil
  instances, prop textures on camp) — after textures API lands.
- Smooth-terrain integration — after modules/smooth-terrain prototype lands.
- Verification: build + typecheck, QA-DIG: PASS, headless before/after
  screenshots (surface camp, mid-trench, underground chamber, exposed fossil
  close-up), pointer-lock checks (locked click advances dialogue and removes
  NO voxel; panel open => document.pointerLockElement === null), honest
  comparison note vs the reference board.
