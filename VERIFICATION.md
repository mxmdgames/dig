# BREAKING GROUND — standalone Pages wiring verification

Date: 2026-12-23 (America/Phoenix)
Worktree: ~/workspace/breaking-ground-standalone (branch standalone-port; no commit, no push)
Method (headless): playwright-core 1.66.1 installed via `bun add playwright-core` in /tmp/qa-run, driving the installed Playwright Chromium headless shell at ~/.cache/ms-playwright/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell (executablePath), mobile viewport 390x844, isMobile/hasTouch. Server: `python3 -m http.server 8377 --directory ~/workspace/breaking-ground-standalone/docs` (stopped after verification).

## Pages wiring

- Copied entire contents of `game/dist/` into `docs/game/` (replacing it if present): `docs/game/index.html` + `docs/game/assets/` (JS, CSS, 22 voice MP3s; 13 MB total).
- `docs/index.html`: added a prominent first link `Play the full game — BREAKING GROUND` pointing to `./game/` (relative, correct for Pages serving this repo under /dig/ → game at /dig/game/), and replaced the note that said the game could not be served from this page with text stating the full game is now playable there. Module demo links (delicate-work/, hud-stage/, disturbed-earth/, economy/) kept intact.

## HTTP verification (server rooted at docs/)

| URL | Status | Content-Type | Size (Content-Length, bytes) |
|---|---|---|---|
| http://localhost:8377/ | 200 | text/html | 2666 |
| http://localhost:8377/game/ | 200 | text/html | 633 |
| http://localhost:8377/game/assets/index-CxlhbSzs.js | 200 | text/javascript | 926045 |
| http://localhost:8377/game/assets/index-Cu9sJ52m.css | 200 | text/css | 25186 |
| http://localhost:8377/game/assets/welcome-BBPnjoer.mp3 | 200 | audio/mpeg | 474212 |
| http://localhost:8377/game/?qa=dig | 200 | text/html | 633 |

JS/CSS filenames parsed from docs/game/index.html (`./assets/index-CxlhbSzs.js`, `./assets/index-Cu9sJ52m.css`). First voice MP3 found under docs/game/assets/: `welcome-BBPnjoer.mp3`. All fetches returned 200.

## Headless QA run — http://localhost:8377/game/?qa=dig

- `window.__BG_QA__.done === true` reached after 56070 ms (~56 s, within the 180 s budget).
- Verdict: **QA-DIG: FAIL**
- Reasons (from readout): "dig 2: no voxel removed within 20s", "dig 3: no voxel removed within 20s"
- Console errors: []
- Page errors: none separate from the list above (pageerror events were collected into the same list; it is empty)
- Screenshot: ~/workspace/breaking-ground-standalone/qa-dig-screenshot.png

### QA readout VERBATIM (full #qa-readout JSON)

```json
{
  "mode": "qa-dig",
  "samples": [
    {
      "dig": 1,
      "feetY": -1,
      "groundAt": -1,
      "eyeCell": null,
      "eyeCellSolid": false,
      "cameraY": 0.62,
      "chunksVisible": 16,
      "chunksTotal": 16,
      "drawCalls": 27,
      "errors": []
    },
    {
      "dig": 2,
      "feetY": -1,
      "groundAt": -1,
      "eyeCell": null,
      "eyeCellSolid": false,
      "cameraY": 0.62,
      "chunksVisible": 16,
      "chunksTotal": 16,
      "drawCalls": 27,
      "errors": []
    },
    {
      "dig": 3,
      "feetY": -1,
      "groundAt": -1,
      "eyeCell": null,
      "eyeCellSolid": false,
      "cameraY": 0.62,
      "chunksVisible": 16,
      "chunksTotal": 16,
      "drawCalls": 27,
      "errors": []
    }
  ],
  "persistence": {
    "dugBefore": 1,
    "dugAfterReload": 1,
    "match": true
  },
  "errors": [],
  "verdict": "QA-DIG: FAIL",
  "reasons": [
    "dig 2: no voxel removed within 20s",
    "dig 3: no voxel removed within 20s"
  ]
}
```

## Headless normal load — http://localhost:8377/game/

- Start screen rendered: "Start digging" button text found in DOM: True; "Continue digging" found: False (expected on a fresh profile with no save).
- Console errors: []
- Page errors: none separate from the list above (empty)
- DOM text snippet: "BREAKING GROUND\n\nFirst-person fossil excavation. Dig real holes in layered earth, hear the strike turn hollow over bone, brush it clean without cracking it, and carry it back to Dr. Marlowe's camp table.\n\n1 · Dig the gridded field\n2 · Brush fossils to 90%\n3 · Extract & bag them\n4 · Catalog at camp, earn & upgrade\n\nTouch: joystick moves, drag looks, DIG digs.\n\nStart digging\n\n84 bones from six artic"
- Screenshot: ~/workspace/breaking-ground-standalone/game-start-screenshot.png

## Screenshots

- [qa-dig-screenshot.png](sandbox://workspace/breaking-ground-standalone/qa-dig-screenshot.png)
- [game-start-screenshot.png](sandbox://workspace/breaking-ground-standalone/game-start-screenshot.png)

## Re-run after targeting fix (2026-12-23)

Fix applied in `game/src/game/engine.ts` (branch standalone-port; no commit, no push):

1. **Raycast fallback in `targetVoxel()`** — the existing raycast path is unchanged and stays primary. Only on a complete raycast miss while aiming steeply down (`pitch <= -1.0`) does a new column-scan fallback fire: it computes the aim column from the eye position plus the camera forward's horizontal component scaled by 0.35 (`cellAt(eye.x + fwdX*0.35, eye.y - 1, eye.z + fwdZ*0.35)`), then scans that column from the top (new helper `columnDigTarget`) for the first solid cell whose top face is below the eye and within 4.6 m of it, returning that cell with the hit point at its top-face centre. If the aim column yields nothing, the column directly under the player (`cellAt(pos.x, eye.y - 1, pos.z)`) is tried with the same scan before giving up. Fossil targeting via the raycast is untouched (the fallback only fires on a complete miss).
2. **`teleportToPit()` hygiene** — the player is now snapped to the centre of the cell containing (0, 6) (`pos.x = X0 + gx + 0.5`, `pos.z = Z0 + gz + 0.5`; with X0=-10, Z0=-2 that is (0.5, 6.5)) instead of the raw (0, 6), which was the exact corner shared by four columns. Spawn-at-camp unchanged. No other gameplay behavior changed; the D1 fixes are intact.

Rebuild: `cd game && bun run build` green (vite build succeeded; only the pre-existing >500 kB chunk-size warning), and `tsc --noEmit` clean (exit 0). `game/dist/` re-copied into `docs/game/` (replacing it; new bundle `assets/index-By0GOzEk.js`).

Re-run method: identical to the original run — playwright-core in /tmp/qa-run driving the Chromium headless shell at ~/.cache/ms-playwright/chromium_headless_shell-1260/, mobile viewport 390x844, `python3 -m http.server 8377` serving docs/ (stopped after verification).

### Headless QA re-run — http://localhost:8377/game/?qa=dig

- `window.__BG_QA__.done === true` reached after 24504 ms (~25 s, within the 180 s budget; the original failing run took ~56 s because digs 2 and 3 each burned their full 20 s timeout).
- Verdict: **QA-DIG: PASS**
- Reasons: [] (none)
- Console errors: []
- Page errors: none (empty)
- Screenshot: ~/workspace/breaking-ground-standalone/qa-dig-screenshot-2.png

Per-dig sample summary:

| Dig | feetY | groundAt | eyeCellSolid | cameraY | Dug count (cumulative, from persistence) |
|---|---|---|---|---|---|
| 1 | -1 | -1 | false | 0.62 | 1 |
| 2 | -2 | -2 | false | -0.38 | 2 |
| 3 | -3 | -3 | false | -1.38 | 3 |

Each dig removed exactly one voxel and the player settled onto the new floor (feetY == groundAt at every sample, one level deeper per dig), with the eye cell never solid. Persistence: dugBefore 3, dugAfterReload 3, match true.

### QA readout VERBATIM (full #qa-readout JSON, re-run)

```json
{
  "mode": "qa-dig",
  "samples": [
    {
      "dig": 1,
      "feetY": -1,
      "groundAt": -1,
      "eyeCell": null,
      "eyeCellSolid": false,
      "cameraY": 0.62,
      "chunksVisible": 16,
      "chunksTotal": 16,
      "drawCalls": 27,
      "errors": []
    },
    {
      "dig": 2,
      "feetY": -2,
      "groundAt": -2,
      "eyeCell": [
        10,
        0,
        8
      ],
      "eyeCellSolid": false,
      "cameraY": -0.38,
      "chunksVisible": 2,
      "chunksTotal": 16,
      "drawCalls": 13,
      "errors": []
    },
    {
      "dig": 3,
      "feetY": -3,
      "groundAt": -3,
      "eyeCell": [
        10,
        1,
        8
      ],
      "eyeCellSolid": false,
      "cameraY": -1.38,
      "chunksVisible": 2,
      "chunksTotal": 16,
      "drawCalls": 13,
      "errors": []
    }
  ],
  "persistence": {
    "dugBefore": 3,
    "dugAfterReload": 3,
    "match": true
  },
  "errors": [],
  "verdict": "QA-DIG: PASS",
  "reasons": []
}
```

### Headless normal load re-check — http://localhost:8377/game/

- Start screen rendered: "Start digging" button text found in DOM: True; "Continue digging" found: False (expected on a fresh profile with no save).
- Console errors: []
- Page errors: none (empty)
- Screenshot: ~/workspace/breaking-ground-standalone/game-start-screenshot.png (regenerated by the re-run)

### Re-run screenshots

- [qa-dig-screenshot-2.png](sandbox://workspace/breaking-ground-standalone/qa-dig-screenshot-2.png)
