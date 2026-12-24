// Round-trip check for the shipped SDF asset: read
// public/sdf/trex-sdf.bin back, and for one bone compare the stored
// volume against a fresh bakeBoneSDF — dims/cell/origin exactly, and
// every Float32Array sample exactly (plus a few spot values printed).
//
// Run with tsx, from the game/ directory:
//   <path-to-tsx> scripts/verify-sdf-roundtrip.ts [boneId]
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { TREX_PARTIAL, boneGeometry, boneSdfCell, modelBoneBuild } from "../src/slice/bones";
import { bakeBoneSDF } from "../src/slice/kit/boneField";
import { repairSdfSign } from "../src/slice/models/modelBones";
import { parseSdfBundle, sdfFingerprint } from "../src/slice/sdfCache";

const here = dirname(fileURLToPath(import.meta.url));
const assetPath = join(here, "..", "public", "sdf", "trex-sdf.bin");
const boneId = process.argv[2] ?? "trex-tooth";

const raw = readFileSync(assetPath);
const entries = parseSdfBundle(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength));
console.log(`asset: ${assetPath}  bytes=${raw.byteLength}  entries=${entries.size}`);
if (entries.size !== TREX_PARTIAL.length) {
  throw new Error(`expected ${TREX_PARTIAL.length} entries, got ${entries.size}`);
}
for (const def of TREX_PARTIAL) {
  if (!entries.has(def.id)) throw new Error(`missing entry for ${def.id}`);
}

const def = TREX_PARTIAL.find((d) => d.id === boneId);
if (!def) throw new Error(`unknown bone id ${boneId}`);
const entry = entries.get(def.id)!;
const geometry = boneGeometry(def);
const cell = boneSdfCell(def);
const fp = sdfFingerprint(def, geometry, cell);
console.log(`bone=${def.id}  stored fp=${entry.fingerprint}  current fp=${fp}`);
if (fp !== entry.fingerprint) throw new Error("fingerprint mismatch");

// Fresh reference = buildBone's recipe: proxy bake + sign repair.
const fresh = bakeBoneSDF(modelBoneBuild(def).sdfGeometry, cell, 0.05);
repairSdfSign(fresh);
const stored = entry.volume;
const eq = (a: number, b: number) => a === b || (Number.isNaN(a) && Number.isNaN(b));
if (stored.cell !== fresh.cell) throw new Error(`cell differs: ${stored.cell} vs ${fresh.cell}`);
if (stored.dims.some((d, i) => d !== fresh.dims[i])) {
  throw new Error(`dims differ: ${stored.dims} vs ${fresh.dims}`);
}
if (stored.origin.some((o, i) => !eq(o, fresh.origin[i]!))) {
  throw new Error(`origin differs: ${stored.origin} vs ${fresh.origin}`);
}
if (stored.data.length !== fresh.data.length) {
  throw new Error(`data length differs: ${stored.data.length} vs ${fresh.data.length}`);
}
let mismatches = 0;
for (let i = 0; i < fresh.data.length; i++) {
  if (!eq(stored.data[i]!, fresh.data[i]!)) mismatches++;
}
const spots = [0, 1, Math.floor(fresh.data.length / 3), Math.floor(fresh.data.length / 2), fresh.data.length - 1];
console.log(
  "samples: " + spots.map((i) => `[${i}] stored=${stored.data[i]} fresh=${fresh.data[i]}`).join("  "),
);
console.log(
  mismatches === 0
    ? `ROUND-TRIP: PASS — all ${fresh.data.length} samples identical for ${def.id}`
    : `ROUND-TRIP: FAIL — ${mismatches}/${fresh.data.length} samples differ for ${def.id}`,
);
if (mismatches > 0) process.exit(1);
