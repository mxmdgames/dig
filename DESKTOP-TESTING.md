# Desktop testing — BREAKING GROUND

Everything in this repo can be exercised on a desktop. There are three
things to test: the standalone module demos, the game itself, and the QA
protocol.

## 1. Module demos (one command)

From the repo root:

```bash
python3 -m http.server 8765
```

Then open in any desktop browser:

| Demo | URL |
|---|---|
| Disturbed-earth generator (fault / dike / fissures cross-sections) | http://localhost:8765/modules/disturbed-earth/demo.html |
| HUD stage (forced-landscape stage + HUD zones) | http://localhost:8765/modules/hud-stage/demo.html |
| The Delicate Work extraction mini-game | http://localhost:8765/modules/delicate-work/index.html |
| Economy flywheel | logic module — run its harness with `node modules/economy/test.mjs` |

Stop the server with Ctrl-C when done. Serving from the repo root matters:
the demos reference their module files by relative path.

## 2. The game itself (desktop play)

The game is the **Breaking Ground** space/artifact (slug `breaking-ground`).
Open it from the Muse Library/sidebar on desktop — Beta 2 is the live
version. Desktop play uses mouse + keyboard (WASD, mouse look with pointer
lock, LMB dig, RMB precision, E interact, F flashlight, 1–5 tools, Tab
inventory, J journal, Esc pause). The shipped Beta 2 source snapshot is in
`game-source/beta-2/` for inspection and diffing.

## 3. QA acceptance protocol & playtest reports

- Protocol: [`qa/acceptance-protocol.md`](qa/acceptance-protocol.md) — the
  15 acceptance tests with exact pass evidence, the touch-only mobile pass,
  and the game-feel checklist.
- Latest playtest report:
  [`qa/playtest-2026-12-23/REPORT.md`](qa/playtest-2026-12-23/REPORT.md)
  (defects D1–D4; re-run against Beta 2 in progress).
- Beta 2 build evidence screenshots: `build-progress/` (rotated portrait
  stage, landscape HUD, loading screen, pause/settings panel).
