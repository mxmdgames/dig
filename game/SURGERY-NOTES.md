# BREAKING GROUND — standalone surgery notes

Performed 2026-12-23 on branch `standalone-port`, working tree only (no
commit). Scope: `game/` only. `game/dist/` (the untrustworthy partial
build) was deleted before rebuilding.

Build: `bun run build` — **GREEN** (vite build, ~926 KB JS bundle, only
the pre-existing >500 KB chunk-size warning). `tsc --noEmit` also passes.
three stays at **0.188.0** (build-setup's install): it builds and
typechecks clean, so per the audit's instruction it was left as-is rather
than pinned back to the original 0.170.0 tarballs.

## Part 1 — artifact runtime removed

### `src/api.ts` (replaced wholesale)
LocalStorage shim mirroring the original server actions
(`server/src/actions.ts`) exactly:

- One save slot, one JSON state string, stored under the localStorage
  key **`breaking-ground-save`** — the same key App.tsx already writes
  the identical string to on every persist, so save continuity is
  preserved with zero App.tsx changes. A companion key
  `breaking-ground-save:updatedAt` holds the ISO write timestamp.
- `loadSave({})` → `{ state: string | null, updatedAt: string | null }`;
  `{ state: null, updatedAt: null }` when no save exists.
- `saveGame({ state })` → `{ ok: true }`; validates the server's
  2..2,000,000-char state length and throws outside it (App.tsx swallows
  mutation errors, as it did server errors).
- `resetSave({})` → `{ ok: true }`; deletes both keys.
- Exported names/signatures unchanged (async/Promise, like the RPC
  client); response types are defined locally. The
  `../../server/src/actions` type import and the `ApiRequest`/`ApiResponse`
  re-exports are gone.

### `src/main.tsx`
- `spaceQueryClient` replaced with a plain `new QueryClient()` whose
  defaults mirror the SDK client's gameplay-relevant behaviour:
  `staleTime: 30_000`, `refetchOnWindowFocus: false`, `retry: false`
  (queries and mutations).
- The root div keeps class `hatch-space-root` + `data-hatch-space-root`.

### `src/theme.css`
Added one local rule for `.hatch-space-root[data-hatch-space-root]`
replacing the SDK stylesheet: `position: relative`, `width: 100%`,
`height: 100dvh`, `overflow: hidden`, safe-area inset padding
(`env(safe-area-inset-*)`), `box-sizing: border-box`. Per the audit, the
SDK rule's host chrome offsets are 0 standalone, so nothing else was
replicated.

### `package.json`
No `@hatch/space-sdk` entry existed; none added. Verified: no import of
`@hatch/space-sdk` remains anywhere in `src/` (grep clean; the only
remaining mentions are explanatory comments).

## Part 2 — D1 (brown-screen dig bug) fixes, `src/game/engine.ts`

Coordinator's static trace verified against the code before fixing:
frame order move → settle → camera → enforceCameraClear → occlusion →
dig → render; dig used the raw rAF timestamp while physics clamps dt to
0.05 s; the step-up rule (destination ground ≤ current + 1.25) admitted
walking into an undug column from a 1-deep hole; enforceCameraClear only
checked the eye's exact cell and teleported sideways with feet placed
below the target cell.

1. **In-column vertical rescue** (`enforceCameraClear`): if the eye cell
   is solid, x/z stay fixed and `feetY` rises in 0.05 steps (up to ~3 m)
   until the eye cell is non-solid or above the grid; `velY` zeroed,
   camera re-placed at `feetY + 1.62`. Only if that fails does the old
   nearest-open-cell search run as a fallback. Never moves the player
   sideways; never places feet below the eye's cell.
   *Mechanism addressed: the sideways teleport into arbitrary cells /
   below-cell feet placement that stranded the eye inside dirt.*
2. **Body collision** (`columnBodyBlocked` + movement block): a
   horizontal step now requires BOTH the existing step-up rule AND a
   non-solid destination column at the feet row (`feetY + 0.05`), the
   mid-body row (`feetY + 0.85`), and the eye row (`feetY + 1.62`),
   sampled via `cellAt`/`solid`.
   *Mechanism addressed: walking into an undug neighbour column from a
   1-deep hole (0 ≤ −1 + 1.25) with the body inside solid voxels.*
3. **Game-clock dig timing**: the engine accumulates `gameTimeMs`
   (sum of clamped dt × 1000) at the top of `frame()`, and hold-to-dig
   calls `useToolOnce(this.gameTimeMs)` instead of the raw rAF
   timestamp.
   *Mechanism addressed: at low mobile fps the real-time 260 ms shovel
   cooldown let digs run ~2× the game-time settle rate, removing floor
   faster than gravity could settle the player.*
4. **Post-dig settle + clear**: after the hold-to-dig call in `frame()`,
   the ground clamp is re-run for the player's column (recompute
   `groundAt`; if `feetY <= ground`, snap `feetY = ground`, `velY = 0`),
   then the camera position/rotation is re-set and
   `enforceCameraClear()` + occlusion are re-run — all before render.
   *Mechanism addressed: a frame rendering with the floor already removed
   but the player/camera not yet settled or cleared.*
5. **QA-mode exception recording**: the loop's existing try/catch around
   `this.frame` still swallows in normal mode; in QA mode
   (`engine.qaMode`) it pushes `message :: first stack line` into
   `window.__BG_QA__.errors` instead.

Also in `engine.ts` for QA: public `qaMode` / `preserveBuffer` flags
(renderer created with `preserveDrawingBuffer: this.preserveBuffer`),
and read-only QA helpers `qaFeetY()`, `qaGroundAt()`, `qaDug()`,
`qaSample(dig)`, `qaCanvas()`. None affect normal play.

## Part 3 — QA dig mode (`?qa=dig`), `src/App.tsx` (+ engine helpers)

Trigger: `?qa=dig` in the URL (optional `&seed=<n>` sets the fresh
save's seed field). With the param absent, nothing changes.

Behaviour:

- Start screen, panels and pointer lock are skipped; the boot effect
  deliberately does NOT load the stored save — the sequence runs on a
  fresh in-memory `freshSave()`. The engine is created with
  `qaMode = true` and `preserveBuffer = true`, unpaused, teleported via
  `teleportToPit()`, `pitch = -1.45` (aimed at the voxel under the
  player), tool = shovel.
- Deterministic, game-time-driven sequence: for digs 1–3, hold
  `usingTool` until `save.dug` grows (that voxel is removed), release,
  then wait until settled — `|feetY − groundAt| < 0.001` sustained for
  0.3 game-seconds (polled against `engine.gameTimeMs`).
- Each sample (from `engine.qaSample`):
  `{ dig, feetY, groundAt, eyeCell, eyeCellSolid, cameraY,
  chunksVisible, chunksTotal, drawCalls, errors: [...] }`.
  At each sample the canvas is captured with
  `canvas.toDataURL('image/png')`, stored on `window.__BG_QA__.shots`
  and shown as `<img>`s under the readout.
- Persistence check: after sample 3, the save goes through the game's
  normal save path (`api.saveGame({ state: JSON.stringify(e.save) })`
  after `syncPlayerToSave()` — the same function `saveMut` wraps), then
  `api.loadSave({})` reloads it and the sorted dug lists are compared:
  `{ dugBefore: <count>, dugAfterReload: <count>, match: boolean }`.
- Readout: a visible `<pre id="qa-readout">` containing the JSON
  `{ mode: "qa-dig", samples: [S1, S2, S3], persistence: {...},
  errors: [...], verdict: "QA-DIG: PASS" | "QA-DIG: FAIL",
  reasons: [...] }`, mirrored on `window.__BG_QA__` (which also carries
  `shots` and `done`). FAIL if any sample has `eyeCellSolid: true`, or
  `feetY < groundAt − 0.01`, or any exception was recorded, or the
  persistence match is false (also: missing samples / no settle / no
  voxel removed). `window.__BG_QA__.done = true` is set when finished;
  while running, the readout shows the samples collected so far.

## Files changed

- `src/api.ts` — replaced (localStorage save shim).
- `src/main.tsx` — plain QueryClient with SDK-matching defaults.
- `src/theme.css` — local `.hatch-space-root` rule added.
- `src/game/engine.ts` — D1 fixes 1–5, game clock, QA flags/helpers.
- `src/App.tsx` — QA dig mode (param parsing, fresh-save boot branch,
  sequence, readout rendering; start screen suppressed only in QA).
- `SURGERY-NOTES.md` — this file.
