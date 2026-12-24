# Breaking Ground — Beta 2 Standalone Port Audit

**Scope audited (read-only):** `~/workspace/breaking-ground-support/game-source/beta-2/`
— `client/src/**`, `client/index.html`, `client/build.mjs`, `server/src/actions.ts`,
`server/src/schema.ts`, `package.json`. SDK behaviour was verified against the actual
`@hatch/space-sdk` **0.21.1** tarball at
`/opt/hatch/skills/spaces/ts-runtime/dist/space-sdk.tgz` (`package.json:3` points there),
not just against the comments in the game source. Tarball versions under
`~/workspace/space-deps/breaking-ground/` were read from each tarball's inner
`package.json`.

**Bottom line:** the Muse-runtime surface is small and shallow. Exactly three SDK
touch points exist in client code (`createActionClient`, `spaceQueryClient`,
`buildClient`), plus the CSS and host-bridge side effects that importing
`@hatch/space-sdk/client` drags in. There are only three server actions, the save is
already mirrored to `localStorage` by the game itself, and no other asset, network,
analytics, or host-global coupling exists. Nothing in gameplay code needs to change.

---

## 1. Every `@hatch/space-sdk` import in the client

| File:line | Import | What it does |
|---|---|---|
| `client/src/api.ts:10` | `createActionClient` from `@hatch/space-sdk/client` | Runtime value. `api.ts:12` calls `createActionClient<typeof Actions>()`, returning a `Proxy` (SDK `dist/client.js`, `createActionClient`). Any property access returns an async function that POSTs JSON `{action, args, actionCallId}` (plus header `x-request-id: <actionCallId>`) to `./actions` resolved against `location.href`, and resolves to the response envelope's `body.data`. Non-OK responses become `SpaceActionError` (status, `retryAfterMs` from `Retry-After`, `retrySafe`, `code`, schema `issues`). Special host coupling inside it: on a refreshable auth error (`notary_missing` / `notary_expired` / `notary_invalid` / `credential_stale`) it `postMessage`s `hatch:space-action-auth-refresh-required` to `window.parent` and waits ≤10 s for a `hatch:space-action-auth-refresh-result` reply; on a `space_unavailable` 404 it latches an error and notifies the parent with `hatch:space-unavailable`. |
| `client/src/api.ts:20` | `export type { ApiRequest, ApiResponse }` from `@hatch/space-sdk/client` | Type-only re-exports (`Parameters<…>[0]` / `Awaited<ReturnType<…>>` helpers over the action client). **Unused anywhere else in the client** — the only other mentions are the explanatory comment at `api.ts:14-19`. Safe to delete with the SDK. |
| `client/src/api.ts:9` | `import type { Actions }` from `../../server/src/actions` | Type-only (enforced by `verbatimModuleSyntax` in `tsconfig.base.json:8`). Gives `api` its typed action signatures; pulls **no** server runtime into the bundle. In the port this type source disappears with the server (see §5.1). |
| `client/src/main.tsx:1` | `spaceQueryClient` from `@hatch/space-sdk/client` | A preconfigured singleton TanStack `QueryClient` (SDK `dist/client.js`). Passed to `<QueryClientProvider>` at `main.tsx:22`. Its non-default behaviour: query defaults `staleTime: 30_000`, `refetchOnWindowFocus: false`, `retry: shouldRetryAction` (retry only `SpaceActionError`s flagged `retrySafe`, max 3, exponential backoff with full jitter, `Retry-After` as floor); a `MutationCache` that (a) auto-invalidates queries after any successful mutation — **all** queries with refetch when the mutation defines neither `onSuccess` nor `onSettled`, otherwise invalidation with `refetchType: "none"` — and (b) shows a bottom-of-page failure notice for mutations with no `onError`/`onSettled`; plus cache-eviction subscriptions that drop invalidated inactive queries. |
| `client/build.mjs:8` | `buildClient` from `@hatch/space-sdk/build` | Build-time only. See §4.6. |

**Server-side SDK imports (deleted with the server, listed for completeness):**
`server/src/actions.ts:1` imports `defineAction`, `z` (re-exported zod), and
`type ActionsModule` from `@hatch/space-sdk`. These define the action contract in §2.

**SDK exports NOT used** (verified by grep over `client/src`, `client/index.html`,
`client/build.mjs`): `getSpaceViewer`, `subscribeSpaceViewer`, `useSpaceViewer`,
`SafeAreaTopScrim`, `OneScreen`, `RefreshStatusLine`, `bytesToBase64`, `fileToBase64`,
`setFailureNoticeText`, `SpaceActionError`, and the subpaths `@hatch/space-sdk/fields`,
`/icons`, `/map`, `/pdf`, `/styles.css` (the last is pulled in only transitively, §4.5).

### 1.1 Side effects of merely importing `@hatch/space-sdk/client`

Importing the module (which `api.ts` and `main.tsx` both do) also, at module scope in
SDK `dist/client.js`:

1. **Imports `../styles.css`** (the SDK's 322-line `styles.css`) into the CSS bundle —
   this is where the `.hatch-space-root` rules live; detailed in §4.5.
2. `installAuditSettleProbe()` — sets `window.__hatchAuditSettle = () => queryClient.isFetching() + queryClient.isMutating()` for the host's UI audit. Inert for players.
3. `installSpaceThemeListener()` — **no-op for this game**: it returns early unless
   `<html>` has `data-hatch-host-theme`, and `client/index.html:2` does not set it.
4. `installSpaceA11y()` — a dialog focus-management helper (510 lines). The game has no
   `aria-modal` dialogs (panels are plain absolutely-positioned `div`s), so it has
   nothing to act on.
5. `installSpaceQueryInvalidationListener()` — a `window` `message` listener for
   `hatch:space:query-invalidated` (same-origin / parent-source checked) that
   invalidates queries when *another* client of the same space changes data, i.e.
   cross-tab/cross-viewer live refresh. Single-player game: no gameplay effect.
6. Failure-notice machinery — inert here because both mutations in `App.tsx`
   (`saveMut` `App.tsx:41`, `resetMut` `App.tsx:42-46`) define their own `onError`.

All six disappear in the port; none needs a replacement (§5).

---

## 2. Every `api.*` call — actions, arguments, exact return shapes

There are exactly **three** call sites, all in `client/src/App.tsx`, all wrapped in
TanStack Query:

| Call site | Wiring |
|---|---|
| `App.tsx:40` | `useQuery({ queryKey: ["save"], queryFn: () => api.loadSave({}) })` → `saveQuery` |
| `App.tsx:41` | `useMutation({ mutationFn: (state: string) => api.saveGame({ state }), onError: () => {} })` → `saveMut` |
| `App.tsx:42-46` | `useMutation({ mutationFn: () => api.resetSave({}), onError: () => {}, onSuccess: () => queryClient.invalidateQueries({ queryKey: ["save"] }) })` → `resetMut` |

Server definitions are in `server/src/actions.ts`; storage in `server/src/schema.ts`.
There is **one save slot**: `SAVE_ID = 1` (`actions.ts:5`), one row in the
`game_saves` table (`schema.ts:5-11`, migration `drizzle/0002_game_saves_table.sql:5-9`).

### 2.1 `loadSave` — `actions.ts:9-20`

- **Request:** `z.object({})` — called as `api.loadSave({})`.
- **Response schema:** `z.object({ state: z.string().nullable(), updatedAt: z.string().nullable() })`.
- **No save exists** (no row with `id = 1`): returns exactly
  `{ state: null, updatedAt: null }` (`actions.ts:17`).
- **Save exists:** returns `{ state: row.state, updatedAt: row.updatedAt.toISOString() }`
  (`actions.ts:18`) — `state` is the stored string verbatim; `updatedAt` is the
  `updated_at` `timestamp_ms` column (`schema.ts:8-10`) serialised to an ISO-8601 string.
- **Client usage:** only `.state` is ever read (`App.tsx:176`). `updatedAt` is **never
  read anywhere in the client** (verified by grep).

### 2.2 `saveGame` — `actions.ts:22-37`

- **Request:** `z.object({ state: z.string().min(2).max(MAX_STATE) })` with
  `MAX_STATE = 2_000_000` (`actions.ts:6`) — i.e. one string, 2 to 2,000,000 chars.
  Called as `api.saveGame({ state })` where `state: string`.
- **Response:** `z.object({ ok: z.literal(true) })` — returns exactly `{ ok: true }`.
- **Storage — confirmed: the save is one JSON string.** `schema.ts:7` is
  `state: text("state").notNull()` in a single row. The handler upserts row `id = 1`:
  `update … set({ state: args.state, updatedAt: new Date() })` if a row exists
  (`actions.ts:30`), else `insert … values({ id: SAVE_ID, state: args.state })`
  (`actions.ts:32`, `updatedAt` from the `$defaultFn` at `schema.ts:10`).
- The string is produced at `App.tsx:93`: `JSON.stringify(e.save)`, where `e.save` is a
  `SaveState` (`client/src/game/data.ts:163-181`): `{ version: 1, seed, dug: number[],
  voxelHp, fossils, bag, collection, money, research, upgrades, durability, battery,
  player: {x,y,z,yaw,pitch}, quality, seenTeach, fieldNotes }`. No server-side parsing,
  merging, or transformation of the string ever happens.
- Side effect: `ctx.invalidateQueries()` (`actions.ts:34`) — server-side broadcast that
  other connected clients of this space should refetch. No effect on this client's
  return value or gameplay.
- **Client usage:** fire-and-forget — `saveMut.mutate(state)` at `App.tsx:95`, errors
  swallowed by `onError: () => {}`. The return value is never read.

### 2.3 `resetSave` — `actions.ts:39-49`

- **Request:** `z.object({})` — called as `api.resetSave({})`.
- **Response:** `z.object({ ok: z.literal(true) })` — returns exactly `{ ok: true }`.
- **Effect:** `DELETE FROM game_saves WHERE id = 1` (`actions.ts:45`) — the row is
  deleted (not blanked), so a subsequent `loadSave` returns the no-save shape
  `{ state: null, updatedAt: null }`. Also calls `ctx.invalidateQueries()`
  (`actions.ts:46`).
- **Client usage:** `resetMut.mutate()` at `App.tsx:260` inside `startGame(fresh=true)`,
  paired with a local `localStorage.removeItem("breaking-ground-save")` (`App.tsx:261`);
  its `onSuccess` invalidates the `["save"]` query (`App.tsx:45`).

### 2.4 How the save flow actually behaves today (important for a faithful port)

The server is **not** the game's only save store — `App.tsx` already mirrors
everything to `localStorage`, and the port mostly deletes the server half:

- **Persist** (`App.tsx:88-96`): `persist()` does `e.syncPlayerToSave()`, then
  `const state = JSON.stringify(e.save)`, then **first**
  `localStorage.setItem("breaking-ground-save", state)` (try/catch, `App.tsx:94`),
  **then** `saveMut.mutate(state)`. Persist is triggered by a 700 ms debounce on
  engine dirtiness (`App.tsx:99-101`, wired via `engine.onDirty`, `App.tsx:165`) and by
  a 15 s interval while playing (`App.tsx:200-203`).
- **Boot** (`App.tsx:171-196`): the engine is not constructed until `saveQuery` is no
  longer pending. The initial state string is
  `saveQuery.data?.state ?? localStorage.getItem("breaking-ground-save")`
  (`App.tsx:176`) — i.e. **server state wins when non-null**; the localStorage mirror
  is used when the server has no save *or* the query failed (`data` undefined). The
  string is `JSON.parse`d and accepted only if `parsed.version === 1 &&
  Array.isArray(parsed.dug) && parsed.fossils` (`App.tsx:180`), then merged over
  `freshSave()` (`data.ts:183-204`); anything else (or a parse throw) starts fresh.
- **Reset** (`App.tsx:255-279`): server reset + local remove + engine rebuilt on
  `freshSave()`.

**Migration caveat (flag for the parent):** existing players' authoritative saves live
in the Muse-hosted server DB, with the `localStorage` mirror on the *Muse space
origin*. A standalone build on a different origin sees neither. The port preserves the
exact state-string shape and key, so a one-time export/import (read the string from the
old origin/DB, `localStorage.setItem("breaking-ground-save", …)` on the new origin)
restores a save byte-for-byte — but that migration step is outside this client code.

---

## 3. Voice MP3s and other assets

### 3.1 Voice — static module imports, no fetch, no `new URL`

`client/src/game/voice.ts:5-25` imports **21 MP3 files** as ES modules from
`client/src/assets/voice/`:

`welcome`, `layer-topsoil`, `layer-sediment`, `layer-sandstone`, `layer-shale`,
`layer-limestone`, `layer-deep-deposits`, `first-bone-strike`, `first-extract`,
`find-mineral`, `find-mold-cast`, `find-fault`, `find-dike`, `find-vein`,
`identify-tyrannosaurus-rex`, `identify-triceratops`, `identify-stegosaurus`,
`identify-velociraptor`, `identify-brachiosaurus`, `identify-ankylosaurus`,
`complete-skeleton-tyrannosaurus-rex` (all `.mp3`).

- Type support is the local declaration `declare module "*.mp3"` in
  `client/src/globals.d.ts:2` — each import is a `string` (the bundled asset URL).
- `voice.ts:27-49` maps mentor-beat trigger ids → imported URLs in `BY_TRIGGER`.
- Playback (`voice.ts:61-75`): `new Audio(src)`, sets `volume`, calls `play()` with a
  `.catch()` for autoplay policy. Missing trigger → text-only, never throws.
- There is **no** `fetch()`, `new URL(...)`, or runtime path construction for audio
  anywhere in the client (verified by grep). The bundler emits each MP3 as a hashed
  asset file (SDK build naming `assets/[name]-[hash].[ext]`, §4.6) and rewrites the
  import to that URL.
- Size: 21 files, ~460–673 KB each, **12 MB total** — the dominant share of the
  standalone download; unchanged by the port.

### 3.2 Everything else is procedural — no other assets

- **No images, fonts, models, or data files** are referenced by the client (grep for
  `http(s)://`, `url(`, `new Image`, `three/addons`, `three/examples` → none).
  Three.js textures are generated on in-memory canvases (`engine.ts:73`,
  `engine.ts:710`); the renderer canvas gets inline styles at `engine.ts:185`.
- **Sound effects** are synthesised Web Audio, no files: `client/src/game/audio.ts`
  (`GameAudio`, `new AudioContext()`) and `client/src/game/audio-recipes.js`
  (`window.AudioContext || window.webkitAudioContext` at `:31`; it also sets
  `window.BGAudio` at `:335` — a global the game sets *itself*, not one the host
  provides).
- `icon.webp` at the repo root is the space-manifest icon (host registration via
  `space.json`), not referenced by client code.
- Favicon: `client/index.html:9` is `<link rel="icon" href="data:,">` — deliberately
  empty so the browser doesn't request `/favicon.ico` outside the space's routes.

---

## 4. Other runtime coupling

### 4.1 `fetch()` / network

**None in game code.** The only `fetch` in the shipped client is inside the SDK's
`createActionClient` (`globalThis.fetch`, POST `./actions`). No `XMLHttpRequest`, no
WebSockets, no beacons. Standalone, the game makes **zero** network requests after
page load (all assets are same-origin bundle files).

### 4.2 Absolute URLs

**None.** Grep for `https?://` over `client/src` + `client/index.html` returns no
matches in code (the only URLs are in comments). All references are relative/module
imports.

### 4.3 Host-provided `window` / `document` globals

**None.** Every `window`/`document`/`navigator`/`performance` use is a standard web
API the game calls itself, e.g. pointer lock (`App.tsx:288-325`), `resize` /
`orientationchange` listeners (`App.tsx:216-220`, `engine.ts:251-253`),
`window.devicePixelRatio` (`engine.ts:289`), `performance.now()` (`App.tsx:52`),
`window.location.reload()` (the Reload button, `App.tsx:762`), `document.createElement("canvas")`
(`engine.ts:73,710`). The game never reads `window.parent`, never touches
`window.__hatch…`, and never references the build-time define
`__HATCH_SPACE_PLATFORM_VERSION__` (only the SDK's own build/client code uses it).
All `postMessage` traffic in the current bundle is SDK-internal (§1, §1.1) — the game
sends and listens for none.

### 4.4 Analytics / tracking

**None.** No analytics, telemetry, error-reporting, or third-party script anywhere in
the client.

### 4.5 CSS coupling — the SDK `styles.css` and the `hatch-space-root` selector

`client/src/theme.css` is the game's own file and is **not** SDK-supplied: Tailwind v4
(`@import "tailwindcss"`, `theme.css:1`), the safe-area plugin
(`@import "tailwindcss-safe-area"`, `theme.css:2` — a registry devDependency,
`package.json:19`, **not** part of the SDK), the game's palette including the
`--space-*` variables (`theme.css:31-35`), and its own base rules. The `pt-safe` /
`pb-safe` classes used at `App.tsx:412, 477, 585, 768` come from
`tailwindcss-safe-area`, and several HUD elements *also* pad with raw
`env(safe-area-inset-*)` inline (`App.tsx:413, 478`) — all of that survives the port
untouched.

What the SDK adds, via the side-effect `import "../styles.css"` in
`@hatch/space-sdk/client` (SDK `styles.css`, 322 lines):

| Rule (SDK `styles.css`) | Effect on this game |
|---|---|
| `:root { --twsa-safe-area-inset-*: env(safe-area-inset-*, 0px) }` | Defaults for the safe-area plugin's variables. Redundant when `tailwindcss-safe-area` is loaded (the plugin's own definitions win by cascade order, per the SDK's own comment). |
| `html, [data-generated-space-root] { height: 100%; min-height: 100% }` | Sizes the mount element from `client/index.html:14-16`. |
| `[data-generated-space-root] { position: fixed; inset: 0; overflow: auto; scrollbar-width: none }` + `[data-generated-space-root]::-webkit-scrollbar { display: none }` | Pins the mount element fullscreen. Largely redundant for gameplay: the game's own root is `fixed inset-0 overflow-hidden` (`App.tsx:374`) and the stage is `height: 100dvh` (`App.tsx:379`). |
| `.hatch-space-root[data-hatch-space-root] { box-sizing: border-box; min-height: 100%; min-height: 100dvh; padding-top: var(--header-height, 0px); padding-bottom: max(var(--bottom-padding, 0px), var(--twsa-safe-area-inset-bottom, 0px)); background: var(--bg, …); color: var(--text, …) }` (+ dark-scheme variants) | The rule `main.tsx:13-19` warns about. It applies to the wrapper div at `main.tsx:23`. `--header-height` and `--bottom-padding` are **host-injected** variables (Muse chrome offsets); unset standalone, both fall back to `0px`, leaving only the device safe-area bottom inset — which the game's own `pb-safe`/`env()` padding already covers. `background`/`color` duplicate `theme.css:21-38` + `App.tsx:374`. So in a standalone page this rule contributes **nothing the game doesn't already do itself**, except belt-and-braces `min-height: 100dvh` on the wrapper. |
| `html img, html video, html canvas { height: revert-layer }` | Counters a Muse-app injected `img, video, canvas { height: auto }` rule. No host injection standalone; the engine canvas is sized by inline styles (`engine.ts:185`) anyway. Inert standalone. |
| Two `@layer base` blocks: `cursor: pointer` on controls, hover/active tints, `:focus-visible` outline in `var(--space-accent, …)`, coarse-pointer touch-target minimums (2 rem), `touch-action: manipulation` ≤640 px, dialog/grid/flex min-width guards, small-text floor (12 px) on narrow screens, etc. | Generic polish/accessibility defaults. The visible ones for this game: button cursor + hover/active tint, focus ring colour (the game defines `--space-accent` itself at `theme.css:35`), and coarse-pointer target minimums — the game already sets its own `min-height: 2.25rem` base rule at `theme.css:43-47` and sizes its `.game-btn`s explicitly. Dropping these changes micro-polish, not gameplay or layout. |
| `.recharts-*` tooltip rules | **Dead** — recharts is never imported (§6). |

Also note: `main.tsx:8` mounts React into `[data-generated-space-root]` (from
`index.html:15`) — that attribute is plain HTML the game owns, not a host injection;
it only becomes SDK-coupled through the CSS rules above.

### 4.6 Build coupling — `client/build.mjs`

`build.mjs:8-10` is a two-line shim: `import { buildClient } from "@hatch/space-sdk/build"; await buildClient();`
The SDK's `buildClient` (SDK `dist/build.js`):

- **Refuses to run standalone:** exits with an error unless
  `process.env.HATCH_SPACES_BUILD_DRIVER === "1"` — i.e. it only runs inside the Muse
  artifact pipeline.
- Runs `Bun.build` with entrypoint `./client/index.html`, outdir `./client/dist`,
  `minify: true`, defines `process.env.NODE_ENV = "production"` and
  `__HATCH_SPACE_PLATFORM_VERSION__` (from `space.json:5`, here 33), asset/chunk naming
  `assets/[name]-[hash].[ext]`, and plugins `[tailwindPlugin]` (`bun-plugin-tailwind`,
  an SDK dependency) — plus, at this platform version, a `plainFieldsImport` plugin
  that loads `server/src/actions.ts` at build time (only affects `@hatch/space-sdk/fields`
  imports, which this game doesn't have).
- Post-processes outputs to re-prefix bare asset URLs to `./assets/…` (a workaround for
  the daemon's `/spaces/v2/<slug>/assets/*` route).

### 4.7 Other host artefacts in the repo

- `space.json` — host registration manifest (`entry: client/dist/index.html`,
  `platformVersion: 33`, `runtime: "typescript"`, slug `breaking-ground`). Meaningless
  outside Muse.
- `client/tsconfig.json:9-12` path aliases `@space/server/*` and `@space/privileged`
  (`../server/.generated/privileged.contract`) — **neither is imported anywhere in the
  client** (grep-verified; `api.ts` uses a relative path). Dead config.
- `bunfig.toml:6-13` — comments/install-cache settings for the shared hatch-daemon
  cache; the `linker`/`auto` settings are harmless anywhere.
- `server/`, `drizzle/`, `AGENTS.md` build-via-artifact-tools rule — Muse pipeline
  only.

### 4.8 Storage already in use (client)

`localStorage` (all try/catch-wrapped):

| Key | Where | Purpose |
|---|---|---|
| `breaking-ground-save` | write `App.tsx:94`, read `App.tsx:176`, remove `App.tsx:261` | The full save string — identical bytes to what `saveGame` sends. |
| `bg-voice-muted` | `App.tsx:73, 243` | Voice mute pref (`"1"`/`"0"`). |
| `bg-voice-vol` | `App.tsx:74, 244` | Voice volume (stringified number, clamped 0–1 on read). |
| `bg-portrait-layout` | `App.tsx:70, 245` | Portrait-layout opt-in (`"1"`/`"0"`). |

`sessionStorage`: **none**. `IndexedDB`: **none**. Cookies: **none**.

### 4.9 `import.meta`

**None in game code** (grep-verified over `client/src`). It appears only inside the
SDK's own `build.js`/`client.js`.

---

## 5. Standalone replacement for each dependency

Gameplay must not change; every replacement below is behaviour-identical from the
player's seat. With these, `App.tsx` needs **zero line changes** (the `api` shim keeps
the exact exported name and signatures), `engine.ts`/`data.ts`/`voice.ts`/
`education.ts`/`speciesData.ts`/`audio*.ts|js` need **none at all**.

### 5.1 Saves: server RPC → local `api.ts` shim over `localStorage`

Replace `client/src/api.ts` with a local module exporting the same `api` object shape
(the `Actions` type can be replaced by a small local interface, or the file can simply
type the three functions directly):

```ts
const SAVE_KEY = "breaking-ground-save"; // same key App.tsx already uses
const MAX_STATE = 2_000_000;             // mirror actions.ts:6 / zod min(2).max(2_000_000)

export const api = {
  async loadSave(_args: {}): Promise<{ state: string | null; updatedAt: string | null }> {
    try { return { state: localStorage.getItem(SAVE_KEY), updatedAt: null }; }
    catch { return { state: null, updatedAt: null }; }
  },
  async saveGame(args: { state: string }): Promise<{ ok: true }> {
    if (typeof args.state !== "string" || args.state.length < 2 || args.state.length > MAX_STATE)
      throw new Error("invalid save state");
    try { localStorage.setItem(SAVE_KEY, args.state); } catch { /* private mode */ }
    return { ok: true };
  },
  async resetSave(_args: {}): Promise<{ ok: true }> {
    try { localStorage.removeItem(SAVE_KEY); } catch { /* noop */ }
    return { ok: true };
  },
};
```

Why this is exact:

- **Same state-string shape:** the value stored is the identical
  `JSON.stringify(e.save)` string under the identical key `breaking-ground-save` —
  `App.tsx:94` already writes it there on every persist, so `saveGame`'s write is
  idempotent, and the boot path (`App.tsx:176`) reads the same bytes it would have
  read from the server.
- **Same return shapes:** `loadSave` returns `{ state: null, updatedAt: null }` for
  "no save", matching `actions.ts:17`. `updatedAt` returns `null` even when a save
  exists — safe because no client code reads it (§2.1). If byte-level fidelity is
  ever wanted, store an ISO timestamp under a second key on `saveGame`; not required.
- **Same failure semantics:** `saveMut`/`resetMut` swallow errors (`onError: () => {}`),
  and storage exceptions are caught inside the shim, matching today's private-mode
  behaviour. `loadSave` never rejects, so the boot gate (`saveQuery.isPending`,
  `App.tsx:172`) resolves immediately — the "Loading your save…" state
  (`App.tsx:400`) becomes momentary instead of a network round-trip. That is the only
  user-visible timing difference, and it is strictly faster.
- **Validation preserved:** the zod `min(2).max(2_000_000)` check is mirrored so an
  oversize/corrupt write fails the same way it would server-side.
- `localStorage` capacity (~5 MB/origin in the worst common case) vs the 2,000,000-char
  cap: a maximal save could exceed a tight quota, but real saves are a `dug` index list
  + fossil records for one fixed-size world (seed 1337, `data.ts:187`) and the game
  *already* relies on this exact `localStorage` write today — the port introduces no
  new risk. IndexedDB is unnecessary; do not migrate (it would change timing to fully
  async for no benefit).
- **Dropped with the server:** `server/`, `drizzle/`, `space.json`, the
  `ctx.invalidateQueries()` cross-client broadcast (§2.2) — single-player, no other
  client to notify — and `ctx.db` entirely.

### 5.2 `spaceQueryClient` → plain TanStack `QueryClient`

In `main.tsx`, replace `main.tsx:1` with a local client:

```ts
import { QueryClient } from "@tanstack/react-query";
const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: false } },
});
```

- `staleTime: 30_000` and `refetchOnWindowFocus: false` copy the SDK's query defaults
  (§1) so the `["save"]` query behaves identically (no focus refetch, 30 s freshness).
- `retry: false` is behaviour-equivalent here: the SDK's `shouldRetryAction` only
  retries `SpaceActionError`s with `retrySafe: true`, which the local shim never
  throws; and the shim's `loadSave` doesn't reject at all.
- **Deliberately not replicated:** the SDK `MutationCache` auto-invalidation and
  failure notice (§1.1.6). Effect analysis: `resetMut` has its own
  `onSuccess → invalidateQueries(["save"])` (`App.tsx:45`), which still runs.
  `saveMut`'s SDK-driven side effect today is an invalidate-all after every successful
  save; its only observable result is a `loadSave` refetch whose new `data` re-runs
  the boot effect (`App.tsx:196`), which immediately returns because `ready` is true.
  Dropping it changes nothing visible. The failure notice never fires today because
  both mutations define `onError`.
- Keep `useQuery`/`useMutation` in `App.tsx` exactly as-is — they are plain
  `@tanstack/react-query` (registry dep, §6), not SDK code.

### 5.3 SDK root CSS → local CSS in `theme.css`

Keep the markup at `main.tsx:23` (`className="hatch-space-root" data-hatch-space-root`)
— it's inert without the SDK — or rename it; either way, append the essential rules
to `client/src/theme.css`:

```css
/* Standalone replacement for the SDK styles.css rules this game relied on */
:root {
  --twsa-safe-area-inset-top: env(safe-area-inset-top, 0px);
  --twsa-safe-area-inset-right: env(safe-area-inset-right, 0px);
  --twsa-safe-area-inset-bottom: env(safe-area-inset-bottom, 0px);
  --twsa-safe-area-inset-left: env(safe-area-inset-left, 0px);
}
html, [data-generated-space-root] { height: 100%; min-height: 100%; }
[data-generated-space-root] { position: fixed; inset: 0; overflow: auto; scrollbar-width: none; }
[data-generated-space-root]::-webkit-scrollbar { display: none; }
.hatch-space-root[data-hatch-space-root] {
  box-sizing: border-box;
  min-height: 100%;
  min-height: 100dvh;
  /* Host chrome offsets (--header-height / --bottom-padding) are 0 standalone;
     keep only the device safe-area inset the host version also applied. */
  padding-bottom: var(--twsa-safe-area-inset-bottom, 0px);
  background: var(--bg);
  color: var(--text);
}
```

Optionally also copy the SDK's two `@layer base` polish blocks (cursor/hover/focus
defaults, §4.5) verbatim into `theme.css` if pixel-identical micro-polish is wanted;
they are ~200 lines of generic CSS with no host dependency (the focus rule reads
`var(--space-accent)`, which `theme.css:35` already defines). Not required for layout
or gameplay. The `html img/video/canvas { height: revert-layer }` rule and all
`.recharts-*` rules should **not** be copied (host-injection countermeasure / dead
code, §4.5).

### 5.4 Voice/assets → any standard bundler asset handling

Keep `voice.ts` exactly as-is. Both candidate bundlers (Bun.build, Vite) resolve
`import x from "./file.mp3"` to a URL string and emit the file, which is all the game
assumes. Keep `globals.d.ts` (`declare module "*.mp3"` / `"*.css"`) unchanged. Do
**not** switch to `public/`-dir string paths: the import form preserves hashed,
cache-busted asset URLs like the current build.

### 5.5 `main.tsx` mount point

No change needed: `[data-generated-space-root]` is the game's own `index.html:15`
element, queried at `main.tsx:8`. The comment block at `main.tsx:13-19` should be
rewritten (it currently instructs future editors to preserve the SDK contract), and
`main.tsx:1,22` swap in the local `QueryClient` from §5.2 — those are the only
`main.tsx` edits.

### 5.6 Build: `buildClient` → own build script

Replace `client/build.mjs` with a self-contained script with no driver guard, e.g.
plain `Bun.build` mirroring the SDK's config minus the host parts:

- entrypoint `./client/index.html`, outdir `./client/dist`, `minify: true`,
  `define: { "process.env.NODE_ENV": "\"production\"" }`,
  naming `assets/[name]-[hash].[ext]` for assets/chunks, entry `[name].[ext]`,
  plugins: `[tailwindPlugin]`.
- Add `bun-plugin-tailwind` as a **direct devDependency** (`0.0.15`, the version the
  SDK itself depends on) — today it only arrives transitively via the SDK.
- Drop: the `HATCH_SPACES_BUILD_DRIVER` guard, the `__HATCH_SPACE_PLATFORM_VERSION__`
  define, the `plainFieldsImport` plugin, and the daemon-route asset-URL re-prefix
  post-processing (only needed for `/spaces/v2/<slug>/assets/*` serving; with a
  same-origin static host, configure the bundler's public path normally instead).
- A Vite build is an equally valid replacement (it handles the HTML entry, Tailwind
  v4, and MP3 imports natively); the Bun route is the smaller diff from the current
  config. Either way the output is a static `dist/` (HTML + JS/CSS + hashed MP3s)
  hostable anywhere.
- `package.json` scripts: delete `build:server` (`package.json:36`); `build` becomes
  the client build only; `typecheck` drops the server project.

### 5.7 Everything else: delete, don't replace

`server/**`, `drizzle/**`, `space.json`, the `@space/*` tsconfig path aliases
(`client/tsconfig.json:9-12`), and the SDK side-effect installs of §1.1 (audit probe,
theme listener, a11y helper, cross-client invalidation listener, failure notice) have
no standalone analogue and need none — none of them feed gameplay.

---

## 6. `package.json` dependency inventory

### 6.1 Direct dependencies (`package.json:2-13`)

| Dep | As declared | Tarball version (verified) | Used by client? | Standalone action |
|---|---|---|---|---|
| `@hatch/space-sdk` | `file:/opt/hatch/skills/spaces/ts-runtime/dist/space-sdk.tgz` | 0.21.1 | Yes — §1 | **Remove.** Replaced by §5.1/§5.2/§5.3/§5.6. |
| `@tanstack/react-query` | `5.100.10` (registry) | — | Yes — `App.tsx:2`, `main.tsx:2` | **Keep as-is** (already a registry version). |
| `@types/three` | `file:…/0949b6b9….tgz` | **0.170.0** | Types for `engine.ts` | **Replace with registry `"@types/three": "0.170.0"`** (move to `devDependencies`). |
| `drizzle-orm` | `0.45.2` (registry) | — | **No** — server only (`actions.ts:2`, `schema.ts:1`) | **Remove** with the server. |
| `lucide-react` | `file:…/dbcbef52….tgz` | **0.469.0** | **No — zero imports anywhere in the client** (grep-verified) | **Remove.** (If ever wanted back: registry `lucide-react@0.469.0`.) |
| `react` | `19.2.5` (registry) | — | Yes | **Keep.** |
| `react-dom` | `19.2.5` (registry) | — | Yes — `main.tsx:4` | **Keep.** |
| `recharts` | `2.15.3` (registry) | — | **No — zero imports anywhere in the client** (grep-verified; only the SDK's dead tooltip CSS mentions it) | **Remove.** |
| `three` | `file:…/1502be2c….tgz` | **0.170.0** | Yes — `engine.ts:18` (`import * as THREE from "three"`; no `three/addons` or examples imports) | **Replace with registry `"three": "0.170.0"`.** Pin exactly: newer three releases change APIs the engine may rely on. |
| `zod` | `4.4.3` (registry) | — | **No** — client never imports it; server got `z` re-exported from the SDK (`actions.ts:1`) | **Remove.** (The shim in §5.1 hand-codes the one length check.) |

### 6.2 Dev dependencies (`package.json:14-21`) — all registry, all keep

`@types/bun 1.4.2` (referenced as `bun-types` in both tsconfigs' `types`; keep if the
Bun build route in §5.6 is taken), `@types/react 19.2.14`, `@types/react-dom 19.2.3`,
`tailwindcss 4.1.13`, `tailwindcss-safe-area 1.3.0` (**load-bearing** — provides
`pt-safe`/`pb-safe`, §4.5), `typescript 5.6.3`. **Add:** `bun-plugin-tailwind 0.0.15`
(§5.6) if building with Bun.

### 6.3 `overrides` (`package.json:23-30`) — all `file:` tarballs, all deletable

These six exist only to pin **transitive dependencies of `@types/three`/`three`**
(they match `@types/three`'s declared ranges in `bun.lock`: `@tweenjs/tween.js ~23.1.3`,
`@types/stats.js *`, `@types/webxr *`, `@webgpu/types *`, `fflate ~0.8.2`,
`meshoptimizer ~0.18.1`). Verified tarball identities:

| Override | Tarball | Verified name@version | Registry replacement |
|---|---|---|---|
| `@tweenjs/tween.js` | `bc99afbf….tgz` | `@tweenjs/tween.js@23.1.3` | Delete override — `@types/three@0.170.0`'s `~23.1.3` range resolves it from the registry. |
| `@types/stats.js` | `8c806f59….tgz` | `@types/stats.js@0.17.4` | Delete override — resolved via `@types/three`'s `*` range. |
| `@types/webxr` | `87c7e011….tgz` | `@types/webxr@0.5.24` | Delete override — resolved via `@types/three`'s `*` range. |
| `@webgpu/types` | `960888e2….tgz` | `@webgpu/types@0.1.74` | Delete override — resolved via `@types/three`'s `*` range. |
| `fflate` | `df5ccb8c….tgz` | `fflate@0.8.4` | Delete override — within `@types/three`'s `~0.8.2` range. |
| `meshoptimizer` | `661a08a0….tgz` | `meshoptimizer@0.18.1` | Delete override — matches `@types/three`'s `~0.18.1` range. |

None of the six is imported by game code (they serve three's examples/addons typings
and loaders, which `engine.ts` never uses — it imports only the `three` core entry).
**Delete the entire `overrides` block** and let the registry resolve them; if a fully
pinned lockfile is preferred, pin the exact versions above in the lockfile instead of
as overrides. After all `file:` replacements, regenerate `bun.lock` (it currently
records the tarball paths, e.g. `bun.lock:913-919`).

### 6.4 Summary of the standalone `package.json`

- **Runtime deps:** `react 19.2.5`, `react-dom 19.2.5`, `three 0.170.0` (registry),
  `@tanstack/react-query 5.100.10`.
- **Dev deps:** `@types/three 0.170.0` (registry), `@types/react 19.2.14`,
  `@types/react-dom 19.2.3`, `@types/bun 1.4.2`, `tailwindcss 4.1.13`,
  `tailwindcss-safe-area 1.3.0`, `typescript 5.6.3`, `bun-plugin-tailwind 0.0.15`
  (Bun build route only).
- **Removed:** `@hatch/space-sdk`, `drizzle-orm`, `zod`, `lucide-react`, `recharts`,
  and all six `file:` overrides. No `file:` references remain anywhere.

---

## Appendix — verification notes

- All "unused" claims are from `grep -rn` over `client/src`, `client/index.html`, and
  `client/build.mjs` for each package name / SDK symbol (binary MP3s excluded except
  where noted).
- SDK internals were read from the extracted 0.21.1 tarball: `dist/client.js`
  (`createActionClient`, `spaceQueryClient`, module-scope installs), `dist/client.d.ts`,
  `dist/build.js` (`buildClient`), `styles.css`, `dist/client/host-theme.js`,
  `dist/client/safe-area.js`, `dist/client/space-a11y.js`.
- Tarball versions in §6 were read from each tarball's inner `package.json`
  (note: the `@types/three`, `@types/webxr`, and `@types/stats.js` tarballs nest it
  under a named folder rather than `package/`).
- This audit was read-only on the source tree; the only file written is this report.
  Nothing was committed.
