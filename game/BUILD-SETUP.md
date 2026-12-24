# BREAKING GROUND — standalone build setup

Set up 2026-12-23 by the build-setup agent. Source copied **unmodified**
from `~/workspace/breaking-ground-support/game-source/beta-2/client/`
(`index.html` + `src/**`) into this `game/` directory. A separate surgery
agent owns removing the artifact-runtime (`@hatch/space-sdk`) dependencies;
nothing in `src/` has been fixed or stubbed here.

## Source copy verification

- All **21 voice MP3s** present in `src/assets/voice/`
  (11,656,116 bytes total; `src/assets/` is ~12 MB on disk).
- Full tree copied: `src/App.tsx`, `src/api.ts`, `src/main.tsx`,
  `src/theme.css`, `src/globals.d.ts`, `src/game/*` (incl.
  `audio-recipes.js` / `audio-recipes.d.ts`).

## Tooling chosen

- **Vite 8.4.5** + `@vitejs/plugin-react` 6.4.0 + `@tailwindcss/vite` 4.3.5
  (lightest standard static path; replaces the original SDK-owned
  `build.mjs` / Bun.build pipeline, which was NOT copied).
- `vite.config.ts`: react + tailwind plugins, **`base: "./"`** (relative) —
  the game is served from the GitHub Pages subpath `/dig/game/`, so all
  built asset URLs must be relative.
- Scripts: `"build": "vite build"`, `"dev": "vite"`.
- Dependencies (registry versions, resolved 2026-12-23):
  - `react` 19.2.5, `react-dom` 19.2.5 (exact, per spec)
  - `@tanstack/react-query` 5.100.10 (exact, per spec)
  - `three` ^0.188.0 (resolved 0.188.0; latest 0.x in registry)
  - `lucide-react` ^1.96.0 (resolved 1.96.0; latest in registry.
    Note: no file in the copied source currently imports lucide-react —
    it is declared because the original project had it.)
- devDependencies: `typescript` ^5.9.3, `@types/react` ^19.2.5,
  `@types/react-dom` ^19.2.5, `@types/three` ^0.188.0,
  `tailwindcss` ^4.1.13 (resolved 4.3.5), `tailwindcss-safe-area` ^1.3.0
  (resolved 1.4.0; v2.0.0 exists but the spec range was kept),
  `vite` ^8.4.5, `@vitejs/plugin-react` ^6.4.0, `@tailwindcss/vite` ^4.3.5.
- `index.html`: based on the original. Only adaptation: the module script
  moved out of `<head>` to the end of `<body>` in standard Vite form
  `<script type="module" src="/src/main.tsx"></script>` (Vite rewrites it
  against `base: "./"` at build time). The root element is unchanged —
  `<div data-generated-space-root="">` — which is what `src/main.tsx`
  queries for. The `data:,` favicon and all meta tags are unchanged.
- `tsconfig.json`: standalone adaptation of the original
  `client/tsconfig.json`. Dropped: the `extends: "../tsconfig.base.json"`,
  the `@space/server/*` / `@space/privileged` path mappings, the
  `../server/src/**/*` include, and the `bun-types` type entry (no Bun
  runtime types in the standalone build). Kept `jsx: react-jsx` and
  ES2022/DOM libs; added bundler module resolution for Vite. Note the
  build script is plain `vite build` (no `tsc`), so type errors do not
  gate the build.

## Install result

- **`bun install` worked first try** (bun 1.4.4): 51 packages installed,
  lockfile saved as `bun.lock`. npm fallback was not needed.
- `node_modules/` and `dist/` are already covered by the worktree
  `.gitignore`.

## First build attempt (against unmodified source) — FAILED, as expected

Command: `bun run build` (exit code 1). Verbatim output:

```
$ vite build
vite v8.4.5 building client environment for production...
transforming...
✓ 94 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                                                 0.63 kB │ gzip:   0.38 kB
dist/assets/first-bone-strike-C-vjsK4j.mp3                    444.64 kB
dist/assets/layer-topsoil-CnDCEmLr.mp3                        470.75 kB
dist/assets/welcome-BBPnjoer.mp3                              474.21 kB
dist/assets/find-mold-cast-CpxXqbcu.mp3                       483.04 kB
dist/assets/layer-sandstone-BGgxjSc0.mp3                      498.40 kB
dist/assets/find-vein-CGmVyhdW.mp3                            499.17 kB
dist/assets/find-fault-f2wOHS0f.mp3                            511.07 kB
dist/assets/identify-tyrannosaurus-rex-DfiB1WBw.mp3           512.99 kB
dist/assets/find-mineral-CKsnU0f4.mp3                         522.59 kB
dist/assets/identify-triceratops-CnoJGx3X.mp3                 525.28 kB
dist/assets/first-extract-Bm_8idY8.mp3                        544.10 kB
dist/assets/complete-skeleton-tyrannosaurus-rex-DqEbF31u.mp3  573.28 kB
dist/assets/find-dike-CH1Jl7sT.mp3                            573.66 kB
dist/assets/layer-sediment-AQnzhMyb.mp3                       575.20 kB
dist/assets/identify-velociraptor-D4UOaax2.mp3                583.26 kB
dist/assets/identify-ankylosaurus-BSSKUKO0.mp3                610.91 kB
dist/assets/layer-limestone-Dmo3SlX_.mp3                      612.06 kB
dist/assets/layer-deep-deposits-Dn0k0TQg.mp3                  622.82 kB
dist/assets/identify-stegosaurus-C4WypD1k.mp3                 652.00 kB
dist/assets/identify-brachiosaurus-Dd9psLTK.mp3               678.11 kB
dist/assets/layer-shale-CDJJye2F.mp3                          688.48 kB
dist/assets/index-CaPHxyg2.css                                 24.62 kB │ gzip:   5.43 kB
dist/assets/index-BQu_7Oyp.js                                 900.59 kB │ gzip: 245.05 kB

[plugin builtin:vite-reporter] 
(!) Some chunks are larger than 500 kB after minification. Consider:
- Using dynamic import() to code-split the application
- Use build.rolldownOptions.output.codeSplitting to improve chunking: https://rolldown.rs/reference/OutputOptions.codeSplitting
- Adjust chunk size limit for this warning via build.chunkSizeWarningLimit.
✗ Build failed in 942ms
error during build:
  Build failed with 1 error:
  
  Error: [vite]: Rolldown failed to resolve import "@hatch/space-sdk/client" from "/home/hatch/workspace/breaking-ground-standalone/game/src/main.tsx".
  This is most likely unintended because it can break your application at runtime.
  If you do want to externalize this module explicitly add it to
  `build.rolldownOptions.external`
      at viteLog (file:///home/hatch/workspace/breaking-ground-standalone/game/node_modules/vite/dist/node/chunks/node.js:36225:57)
      at file:///home/hatch/workspace/breaking-ground-standalone/game/node_modules/vite/dist/node/chunks/node.js:36262:71
      at onwarn (file:///home/hatch/workspace/breaking-ground-standalone/game/node_modules/@vitejs/plugin-react/dist/index.js:40:7)
      at file:///home/hatch/workspace/breaking-ground-standalone/game/node_modules/vite/dist/node/chunks/node.js:36262:28
      at onLog (file:///home/hatch/workspace/breaking-ground-standalone/game/node_modules/vite/dist/node/chunks/node.js:36017:4)
      at file:///home/hatch/workspace/breaking-ground-standalone/game/node_modules/rolldown/dist/shared/create-bundler-option-BpnDeInM.mjs:71:26
      at logger (file:///home/hatch/workspace/breaking-ground-standalone/game/node_modules/rolldown/dist/shared/create-bundler-option-BpnDeInM.mjs:62:3)
      at onLog (file:///home/hatch/workspace/breaking-ground-standalone/game/node_modules/rolldown/dist/shared/create-bundler-option-BpnDeInM.mjs:2949:9)
      at aggregateBindingErrorsIntoJsError (file:///home/hatch/workspace/breaking-ground-standalone/game/node_modules/rolldown/dist/shared/error-CU4ae_tH.mjs:142:18)
      at unwrapBindingResult (file:///home/hatch/workspace/breaking-ground-standalone/game/node_modules/rolldown/dist/shared/error-CU4ae_tH.mjs:110:128)
      at #build (file:///home/hatch/workspace/breaking-ground-standalone/game/node_modules/rolldown-B338efnl.mjs:120:26)
      at async buildEnvironment (file:///home/hatch/workspace/breaking-ground-standalone/game/node_modules/vite/dist/node/chunks/node.js:36132:66)
      at async Object.build (file:///home/hatch/workspace/breaking-ground-standalone/game/node_modules/vite/dist/node/chunks/node.js:36594:19)
      at async Object.buildApp (file:///home/hatch/workspace/breaking-ground-standalone/game/node_modules/vite/dist/node/chunks/node.js:36591:153)
      at async CAC.<anonymous> (file:///home/hatch/workspace/breaking-ground-standalone/game/node_modules/vite/dist/cli.js:1045:3) {
    errors: [Getter/Setter]
  }
error: script "build" exited with code 1
```

⚠️ Vite/Rolldown **partially emitted `dist/` before failing** (all 21 MP3s,
CSS, and a JS bundle are on disk). Do not trust or ship that `dist/` — the
build exited 1 and the bundle still references the unresolved SDK import
path. Delete `dist/` and rebuild after surgery.

## Notes for the surgery agent

Every `@hatch/space-sdk` / server reference left in the copied source
(grep-verified 2026-12-23; nothing else references the SDK):

1. `src/main.tsx:1` — `import { spaceQueryClient } from "@hatch/space-sdk/client"`
   (runtime import; this is the one the build fails on). `main.tsx` also
   renders `<div className="hatch-space-root" data-hatch-space-root>` and a
   comment says the SDK styles select on
   `.hatch-space-root[data-hatch-space-root]` for safe-area insets /
   viewport sizing — check `src/theme.css` / `tailwindcss-safe-area`
   coverage when replacing it with a plain `QueryClient`.
2. `src/api.ts:10` — `import { createActionClient } from "@hatch/space-sdk/client"`
   (runtime import; `export const api = createActionClient<typeof Actions>()`).
   This will be the **next** build failure once `main.tsx` is fixed.
3. `src/api.ts:9` — `import type { Actions } from "../../server/src/actions"`
   (type-only; Vite erases it, so it does not block the bundle, but it
   points outside this project — `game/` has no `../server/` — and will
   break any future `tsc` typecheck).
4. `src/api.ts:20` — `export type { ApiRequest, ApiResponse } from "@hatch/space-sdk/client"`
   (type-only re-export; erased at build, same typecheck caveat).

Everything else resolved cleanly: React, react-query, three, all relative
imports, `theme.css` (`tailwindcss` + `tailwindcss-safe-area` imports),
and all 21 MP3 asset imports transformed without error (94 modules).
