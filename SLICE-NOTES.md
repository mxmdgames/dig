# SLICE NOTES — vo-slice1 (Hell Creek vertical slice on Claude kit)

Branch: vo-slice1 off visual-overhaul (e96da52). Default game untouched;
slice lives behind ?slice=1. Kit processing approved by owner in chat,
Dec 23, 2026.

## Step 0 — Kit verification (verbatim checks from kit package.json)

Kit copied to vendor/claude-kit/ (from
~/workspace/breaking-ground-support/ai-consults/claude-kit/).
The kit's real check is `npm run check` = `tsc -p . && tsx test/run.ts && tsx test/shaders.ts`
(the `test` script is the npm default stub that always exits 1 — not a kit check).

Results (run 2026-12-23, node v24.22.1):
- `npm install` — PASS (16 packages, three 0.188 / typescript 7 / tsx / idb-keyval).
- `tsc -p .` — PASS (exit 0, strict + noUncheckedIndexedAccess).
- `tsx test/run.ts` — PASS (exit 0):
  - mesher: ok, 1448 tris (watertight, winding, outward normals asserted)
  - specimen grid: ok, 12298 fine tris (coarse/fine continuity, dig routing,
    brush never touches coarse field, seam stitch finite)
  - bone field: ok (distance, exposure fractions, tool limit, damage asserts)
  - save: ok (encode/decode round trip; corruption and non-save input rejected)
- `tsx test/shaders.ts` — PARTIAL: every JS-side assertion PASSES (the
  onBeforeCompile patch markers are present in the patched standard shader).
  The final GLSL compile step could NOT run: `glslangValidator` is not
  installed on this VM and no apt package is available. The test prints
  "undefined" twice and exits 1 for that reason alone — a tooling gap, not a
  kit logic failure. Authoritative shader verification is deferred to the
  real WebGL compile in the browser during Step 3 headless verification.


## Step 1 — vendoring

Kit sources copied byte-identical into `game/src/slice/kit/`:
volume, mesher, specimenGrid, boneField, chunkManager (+ mesh.worker),
specimenSite (reference pattern), terrainMaterial, lighting, save.
`idb-keyval@^6.3.0` added to the game's package.json. Game typecheck
(`tsc -p .`) and `vite build` pass; the slice is a lazy chunk
(sliceMain ≈ 56 KB) loaded only with `?slice=1` — the default game is
untouched except one flag branch in `game/src/main.tsx`.

Wiring-level deviations from the kit's reference wiring (kit code itself
unchanged, all in `game/src/slice/`):

1. **Fine-grid subdivision 16 (3.1 cm cells), not the kit default 32.**
   At 32, the bone-bed box is a ~31 MB field and the boundary resample
   takes multiple seconds; the bone SDF itself is baked at 1–3 cm and
   carries the precision work. VERTICAL-SLICE.md asks for a 1–2 cm
   class grid around the specimen; the bone field meets it, the
   excavation grid is 3.1 cm.
2. **Seam stitching debounced + spatially indexed** (`site.ts`
   `stitchFast`). The kit's `stitchToCoarse` is O(fineVerts × segments)
   and its wiring calls it on every chunk completion; at this scene's
   counts that stalled QA staging for minutes. Same semantics (snap
   fine face vertices to the nearest coarse outline segment on the
   same face), candidates bucketed by segment midpoint.
3. **Shadow invalidation coalesced** (`sliceMain.ts`): geometry
   callbacks set a flag; the frame loop flushes at most twice a
   second. Per-chunk invalidation re-rendered the shadow map nearly
   every frame while geometry streamed (measured as the dominant
   frame cost under software rendering).
4. **Strata textures are procedural** `DataArrayTexture`s (256² × 3
   layers, seeded value noise) standing in for the KTX2 array assets
   the material expects. Same material, same uniforms; asset swap
   later does not touch code.
5. **Bone geometry is watertight stand-in primitives** (sphere, box,
   cone, lathe spool, capsule, torus) — `bakeBoneSDF` needs a
   watertight mesh for its parity test. The models-overhaul skeletons
   replace these behind the same BoneProbe API.

## Step 2 — the slice (`?slice=1`)

- Hell Creek quarry: coarse volume 28 m × 11 m × 28 m at 0.5 m;
  coulee slope falling west→east; stratigraphic contacts at
  y = 6.35 (mudstone top) and y = 4.15 (sandstone top) — walking
  downslope walks down-section. Layers: topsoil / floodplain mudstone /
  channel sandstone, per EXPEDITION-SITES.md.
- Partial T. rex: 10 bones from the fossil data pack (skull, jaw,
  tooth, 2 vertebrae, scapula, forelimb, 2 ribs + neck vertebra),
  articulated in the channel sandstone at the slope's erosion notch.
  Honest partial skeleton, catalogued as such.
- Loop: prospect (12 float chips on a trail downslope → bone bed) →
  grid mapping (M, needs ≥3 float; 0.5 m grid over the fine box) →
  excavate (bounded fine grid 6.5 m × 2.5 m × 3 m at 3.1 cm around the
  bed; per-bone distance field drives exposure, tool limits, damage) →
  jacket (find crack → consolidant → trench → undercut → plaster →
  flip, per EXTRACTION-JACKETING.md; flip has no roll — loss comes
  only from skipped crack / incomplete consolidant / incomplete
  jacket) → journal records the find, a publication line, and
  reputation (ECONOMY-REPUTATION.md seed; no display income anywhere).
- Player interpretation before Marlowe: at 50% skull exposure the
  player picks an ID in the notebook strip; Marlowe's voiced beat
  fires on the pick, and the guess stays in the notebook.
- Marlowe: existing voiced beats reused (welcome, sandstone entry,
  first bone strike, T. rex ID, first extraction). No new facts
  invented. `complete_skeleton` deliberately never fires (partial).
- Save: kit autosave (IndexedDB, previous-save backup) + Export /
  Import buttons in the top bar (kit SHA-256 envelope flow).
- Feedback rules: damage shows as chip sound + prompt line + bone
  tint + journal record — no meter at the dig face; consolidant
  coverage shows as a sheen change (roughness), per the design docs.

## Step 3 — verification (2026-12-23, headless Chromium, SwiftShader)

**ALL PERF FIGURES ARE SOFTWARE-RENDERER (SwiftShader) numbers —
indicative only, not device truth.**

- **SLICE-QA: PASS** (132 s end-to-end staging, zero console errors,
  zero page errors). The staging drove the real code paths: prospect
  pose → shovel excavation through `toolTick` (exposure 0.93 from
  digging, 0.98 after trench/undercut) → jacketing through the same
  progress functions the tools use (crack found, consolidant 1.00,
  trench 1.00, undercut 1.00, jacket 1.00) → flip: stageBeforeFlip
  "jacket", extracted true, flipLoss 0. Reputation +18, publication
  line recorded ("Neck vertebra (T. rex) — condition 59%").
  - Integrity note: the vertebra came up at 59% because the scripted
    excavation kept digging with the shovel at the bone — the
    damage-before-limit system working as designed (all 41 points of
    loss were excavation damage; the jacketing/flip cost 0). A player
    switching to trowel/brush near bone keeps it near 100%.
- **QA-DIG regression on the default game: PASS** (44.7 s; digs
  settle −1/−2/−3; persistence dugBefore 3 / dugAfterReload 3 /
  match true; zero errors).
- Slice loads clean without the QA flag (ready in ~25 s on this VM;
  ~20 s of that is the per-bone SDF bake on CPU — see gaps).
- Avg frame rate during QA staging: 21.4 fps at 1280×800 on
  SwiftShader (software). Not a device measurement.
- Screenshots: `build-progress/slice-1/prospect.png` (slope, strata,
  float trail, bone bed outcrop), `excavate.png` (fine-grid pit,
  pedestalled vertebra, grid overlay), `jacket.png` (plaster shell on
  the pedestal inside its trench).

## What the slice does NOT yet do

- No prep-lab scene and no museum display scene — the loop closes at
  flip + journal publication/reputation seed. (Design docs put prep
  and display after extraction; this is the largest missing piece of
  the VERTICAL-SLICE.md loop.)
- Season funding / permits are seeded in the journal copy only; the
  funding budget and permit grants are not implemented systems yet.
- Save export/import is wired and the kit's encode/decode round trip
  is test-proven, but a browser-level save → reload → restore cycle
  was not exercised in this verification (QA ran on a fresh profile).
- Chip/damage audio is a placeholder WebAudio knock; the
  real-recordings module is not integrated in the slice yet.
- No post chain in the slice (kit AgX tone mapping only); the
  postGrade pipeline from visual-overhaul is not integrated here.
- Bones are stand-in primitives, not the models-overhaul skeletons;
  ribs in particular read wrong at distance (full torus rings too
  proud of the surface). Damage has no visible chip geometry yet —
  tint + sound + journal only.
- Strata texture speckle repeats at the 2 m tile; no KTX2 assets yet.
- Plaster shell is a plain scaled ghost of the bone (no burlap
  texture, no cap lip).
- Player collision is surface-following only (steep trench walls can
  be walked up); touch controls are basic (joystick + drag-look +
  hold-to-work); DPR is min(devicePixelRatio, 2), not the consults'
  1.25 mobile cap.
- Startup cost: ~2 s per bone SDF bake (~20 s total) on this VM's
  CPU — SDFs should be pre-baked and shipped, or cached after first
  bake, before this is a shippable load time.

## Next gap (uphill loop)

Visual, in order: (1) real bone models behind the BoneProbe API —
the stand-in primitives are now the biggest "not a sim" tell,
especially the ribs; (2) strata texture scale/repetition (KTX2 set +
larger-scale variation); (3) plaster shell material (burlap weave +
cap). Then structural: prep-lab scene so extraction leads somewhere,
and pre-baked SDFs to kill the 20 s startup bake.

---

## Slice-2 — real models behind the BoneProbe API (2026-12-23)

Iteration 2 of the uphill loop: the 10 T. rex bones are now the
models-overhaul skeletons (`models/overhaul` @ `8bac430`), not the
stand-in primitives. Gap (1) above is closed.

### What changed

- **Vendored verbatim** into `game/src/slice/models/` (header-noted,
  `@ts-nocheck`, zero edits): `skeletons/tyrannosaurus-rex.js`,
  `util.js`, `materials.js` from `modules/fossil-models/`. The builder
  runs exactly as the upstream assembler runs it:
  `ctx = { slots: SLOTS, rng: mulberry32(hashSeed(bone.id)) }`.
  Kit code (`game/src/slice/kit/`) untouched; the models module in its
  own repo untouched.
- **New adapter** `game/src/slice/models/modelBones.ts` — all
  adaptation lives here (see its header for the full rationale):
  1. merge the builder's interpenetrating parts into one geometry
     (position/normal/uv/color preserved);
  2. weld vertices by position (averaged normals/colors), turning
     extrude/lathe construction seams into real topology;
  3. cap every boundary loop with a centroid fan (closes the rib's
     open TubeGeometry ends, the skull crown tube, lathe tip holes);
  4. bake the SDF from a vertex-cluster-decimated proxy (cluster =
     cell/2) when a bone exceeds 900 tris — only the skull needs it
     (1,902 → 1,700 tris); the field is 1–3 cm, sub-cell detail
     cannot change it, and bake cost is cells × triangles;
  5. repair the baked field's sign by flood fill (barrier band =
     |d| ≤ 0.87·cell keeps the bake's own sign, so the zero crossing
     stays put; unreachable free cells are interior). This fixes the
     ray-parity failure in part-overlap pockets (teeth roots, fenestra
     dishes, vertebra arch fusions), where a point inside two solids
     counts even crossings and reads as outside.
- **`bones.ts`**: `buildBone` uses the adapter; surface samples are
  filtered to union-surface points (a point half a cell along its
  normal must be on the air side of the repaired field). Without this,
  faces buried inside a fused neighbour part (arch roots, rib head
  cap, tooth roots) would count as never-exposable and cap exposure
  below the 90% jacketing gate. Retention: 404–500 of 500 per bone
  (vertebrae ~82%, skull 84% — the genuinely internal faces).
- **`sliceMain.ts`**: bone material gains `vertexColors: true` (the
  models carry staining / dark fenestra panels / light teeth as
  vertex colors; the procedural bone texture multiplies through, and
  the damage tint lerp still applies). Plus the QA staging trowel
  phase described below — the only other change.

### Watertightness (adapter output, all 10 bones)

Boundary edges → 0 on every bone; no failed loops; no non-manifold
edges. Repairs needed: skull 10 open edges / 2 loops capped; jaw and
scapula already closed (extrusions); tooth 16 / 2; each vertebra
18 / 2 (lathe ends); forelimb 16 / 2; ribs 14 / 2 (the two open tube
ends each). Sign-repair flips after the band fix: 0–168 cells per
bone (the true overlap pockets only). Probe sanity per bone: surface
distance ≈ 0, inside-step < 0, outside-step > 0, far point > 0.

### Bake time

Not worse — better. Headless ready time (page load → slice ready,
SwiftShader on this throttled VM): **19.8 s vs slice-1's ~25 s**.
Per-bone operation counts explain it: the model bones' bounding boxes
are tighter than the bloated primitives (skull SDF grid ~19k cells ×
1,700 proxy tris vs the primitive's ~144k cells × 396 tris). Node-side
build+bake totals fluctuated 15–33 s across runs under VM throttling
(baseline primitives: 28 s) — same order, never the regression the
triangle counts alone suggested. The ~20 s class startup cost itself
remains the known gap: pre-baked SDFs are still owed.

### Verification (headless Chromium, SwiftShader — indicative only)

- Typecheck clean; `vite build` clean (slice chunk 56 → 80 KB).
- **SLICE-QA: PASS** — exposure 0.99, crack found, consolidant 1.00,
  trench 1.00, undercut 1.00, jacket 1.00, stageBeforeFlip "jacket",
  extracted, **flipLoss 0**, reputation +9, publication recorded
  ("Neck vertebra (T. rex) — condition 31%"), zero console/page
  errors, 21.1 fps avg during staging. Screenshots:
  `build-progress/slice-2/` (prospect / excavate / jacket).
  - Integrity note: the scripted excavation brought the vertebra up
    at 31% (slice-1: 59%) — the real vertebra presents more surface
    in the shovel's path, and the scripted dig never lets up; all
    loss is excavation damage (damage-before-limit working as
    designed), jacketing/flip cost 0. A player switching tools early
    keeps it near 100%.
  - **Staging change (B2, in sliceMain.ts):** the slice-1 staging
    dug shovel-only and reached 0.98 on the convex spool. On the
    real vertebra it plateaus at **0.776** — proven three ways
    (three browser runs, one with the excavation cap raised 10×:
    still 0.776 at iter 360; a deterministic field-level harness
    replicating the staging: plateau at iter ~30). Root cause: the
    shovel's probe-limited standoff is 0.288 m, so its carve sphere
    cannot reach dirt inside the vertebra's concavities (arch,
    transverse processes). The staging now finishes with the trowel
    (0.098 m standoff) at still-covered points — the tool a player
    is meant to switch to near bone. One sweep: 0.776 → 0.986 in the
    harness, 0.99 in the browser run. All gates, thresholds (0.92
    break target, 90% stage gate), jacketing and flip code paths are
    unchanged and real.
- **QA-DIG (default game): FAIL in this environment — pre-existing,
  not a regression.** Control experiment: the pristine slice-1 build
  (commit `a744436`, separate worktree) fails identically right now
  ("player did not settle on the column ground within 20s" ×3),
  while the substantive readouts are identical in both builds —
  digs settle at −2/−3 exactly (dig 1 mid-settle at sample time),
  persistence dugBefore 3 / dugAfterReload 3 / match true, zero
  errors. The failure is the QA's wall-clock settle timeout under
  the current VM throttling (SwiftShader at a few fps); slice-1's
  PASS was recorded earlier today under lighter load. This
  iteration touches no default-game code (slice chunk is lazy;
  main.tsx unchanged).

### What the slice still does not do (slice-2 delta)

- All slice-1 gaps stand (no prep-lab/museum scene, placeholder chip
  audio, no post chain, strata texture repetition, plaster shell is
  a plain scaled ghost, basic touch controls, DPR cap, pre-baked
  SDFs still owed).
- The plaster shell now ghosts the real vertebra shape — better
  silhouette, same plain material (burlap/cap still owed).
- Damage still has no visible chip geometry (tint + sound + journal).

### Next gap (uphill loop, updated)

(1) Strata texture scale/repetition — at dig-face distance the 2 m
speckle tile is now the loudest non-sim tell, ahead of (2) the
plaster shell material (burlap weave + cap lip). Then structural:
prep-lab scene, pre-baked SDFs.
