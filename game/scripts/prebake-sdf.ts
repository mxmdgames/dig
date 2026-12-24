// Pre-bake every TREX_PARTIAL bone SDF into the shipped asset
// game/public/sdf/trex-sdf.bin (Vite copies public/ into dist/, and
// sdfCache loads it relative to document.baseURI at runtime).
//
// Run with tsx, from the game/ directory:
//   <path-to-tsx> scripts/prebake-sdf.ts
// (tsx binary: ~/workspace/breaking-ground-slice/vendor/claude-kit/
//  node_modules/.bin/tsx)
//
// Uses the exact geometry + cell rule buildBone uses at load, so the
// fingerprints written here match what sdfCache computes in the
// browser; a geometry change invalidates the entry, never corrupts it.
// The bake itself replicates buildBone's recipe exactly: bake from the
// adapter's proxy geometry, then repairSdfSign — so a primed volume is
// identical to the field buildBone would bake at runtime.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { TREX_PARTIAL, boneGeometry, boneSdfCell, modelBoneBuild } from "../src/slice/bones";
import { bakeBoneSDF } from "../src/slice/kit/boneField";
import { repairSdfSign } from "../src/slice/models/modelBones";
import {
  serializeSdfBundle, sdfFingerprint, type SdfBundleEntry,
} from "../src/slice/sdfCache";

const here = dirname(fileURLToPath(import.meta.url));
const outPath = join(here, "..", "public", "sdf", "trex-sdf.bin");

const entries: SdfBundleEntry[] = [];
const tAll = performance.now();
for (const def of TREX_PARTIAL) {
  const geometry = boneGeometry(def);
  const cell = boneSdfCell(def);
  const fingerprint = sdfFingerprint(def, geometry, cell);
  const t0 = performance.now();
  const volume = bakeBoneSDF(modelBoneBuild(def).sdfGeometry, cell, 0.05);
  const flips = repairSdfSign(volume);
  const ms = performance.now() - t0;
  entries.push({ id: def.id, fingerprint, volume });
  console.log(
    `${def.id}  fp=${fingerprint}  cell=${cell.toFixed(5)}  ` +
    `dims=${volume.dims.join("x")}  samples=${volume.data.length}  signFlips=${flips}  bake=${ms.toFixed(0)}ms`,
  );
}
const bundle = serializeSdfBundle(entries);
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, new Uint8Array(bundle));
const totalMs = performance.now() - tAll;
console.log(
  `\nwrote ${outPath}\n  bones=${entries.length}  bytes=${bundle.byteLength}  ` +
  `(${(bundle.byteLength / 1024).toFixed(1)} KiB)  total=${(totalMs / 1000).toFixed(2)}s`,
);
