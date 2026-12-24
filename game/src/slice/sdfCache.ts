// SDF pre-bake cache for the slice bones.
//
// Baking a bone SDF with the kit's bakeBoneSDF costs ~2 s per bone at
// load (10 bones ≈ 20 s of startup). This module lets buildBone skip
// the bake three ways, in priority order:
//
//   1. a module-level registry primed ahead of the bone loop
//      (primeSdf / takePrimedSdf),
//   2. a shipped pre-baked asset (public/sdf/trex-sdf.bin, produced by
//      game/scripts/prebake-sdf.ts) whose entries are only trusted when
//      their geometry fingerprint matches the current geometry,
//   3. an IndexedDB cache (idb-keyval) keyed by the same fingerprint,
//      populated whenever a bone is baked fresh.
//
// Every volume is stored in one compact binary form (see
// serializeVolume) that round-trips exactly: header fields are stored
// as float64 / uint32 and the Float32Array payload is copied verbatim.
import * as THREE from "three";
import { createStore, get, set, type UseStore } from "idb-keyval";
import type { Volume, Vec3 } from "./kit/volume";
import type { SliceBoneDef } from "./bones";

/** Shipped pre-baked SDF asset, relative to the page (document.baseURI)
 *  so it resolves correctly from the built site at any subpath. Vite
 *  copies game/public/ into dist/, so this lands at <base>/sdf/. */
export const SHIPPED_SDF_PATH = "sdf/trex-sdf.bin";

// ---------------------------------------------------------------------------
// Geometry fingerprint
// ---------------------------------------------------------------------------

const _scratch = new DataView(new ArrayBuffer(8));
function floatBits(x: number): number {
  _scratch.setFloat64(0, x);
  // Mix both halves of the double so e.g. cell values differing only in
  // low mantissa bits still change the hash.
  return (_scratch.getUint32(0) ^ Math.imul(_scratch.getUint32(4), 0x9e3779b1)) >>> 0;
}
function float32Bits(x: number): number {
  _scratch.setFloat32(0, x);
  return _scratch.getUint32(0);
}

/**
 * Fingerprint of (bone def id + cell + geometry position attribute).
 * Two independent FNV-1a-style hashes over the id, the exact cell bits,
 * the vertex count, and a sampled sweep of the position Float32Array
 * (every element when small; a fixed stride capped at ~8192 samples,
 * plus the tail elements, when large). Any change to the sampled
 * geometry, the vertex count, the cell, or the def id changes the
 * fingerprint. Returned as a 16-char hex string.
 */
export function sdfFingerprint(
  def: Pick<SliceBoneDef, "id">,
  geometry: THREE.BufferGeometry,
  cell: number,
): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ 0x85ebca6b;
  const mix = (u: number) => {
    h1 = Math.imul(h1 ^ (u >>> 0), 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (u >>> 0), 0x85ebca6b) >>> 0;
    h2 = Math.imul(h2 ^ (h2 >>> 13), 0xc2b2ae35) >>> 0;
  };
  for (let i = 0; i < def.id.length; i++) mix(def.id.charCodeAt(i));
  mix(floatBits(cell));
  const pos = geometry.getAttribute("position");
  if (!pos) { mix(0xdeadbeef); return finishFingerprint(h1, h2); }
  mix(pos.count);
  mix(pos.itemSize);
  const arr = pos.array as ArrayLike<number>;
  mix(arr.length);
  const stride = arr.length > 8192 ? Math.ceil(arr.length / 8192) : 1;
  // Prefer a raw uint32 view (exact float bits, no float round-trip).
  let u32: Uint32Array | null = null;
  if (arr instanceof Float32Array && arr.byteOffset % 4 === 0) {
    u32 = new Uint32Array(arr.buffer, arr.byteOffset, arr.byteLength / 4);
  }
  for (let i = 0; i < arr.length; i += stride) {
    mix(u32 ? u32[i]! : float32Bits(arr[i]!));
  }
  // Always include the tail, which a stride can step over.
  for (let i = Math.max(0, arr.length - 4); i < arr.length; i++) {
    mix(u32 ? u32[i]! : float32Bits(arr[i]!));
  }
  return finishFingerprint(h1, h2);
}

function finishFingerprint(h1: number, h2: number): string {
  return (
    (h1 >>> 0).toString(16).padStart(8, "0") +
    (h2 >>> 0).toString(16).padStart(8, "0")
  );
}

// ---------------------------------------------------------------------------
// Single-volume binary form
// ---------------------------------------------------------------------------
// Layout (little-endian):
//   u32 magic "BGS1" | u32 version (1) | u32 dims[3]
//   f64 cell | f64 origin[3] | u32 dataLength
//   f32 data[dataLength]
// Header is 56 bytes, so the payload starts 4-byte aligned.

const VOLUME_MAGIC = 0x31475342; // "BGS1"
const VOLUME_VERSION = 1;
const VOLUME_HEADER_BYTES = 56;

export function serializeVolume(vol: Volume): ArrayBuffer {
  const buf = new ArrayBuffer(VOLUME_HEADER_BYTES + vol.data.byteLength);
  const dv = new DataView(buf);
  dv.setUint32(0, VOLUME_MAGIC, true);
  dv.setUint32(4, VOLUME_VERSION, true);
  dv.setUint32(8, vol.dims[0], true);
  dv.setUint32(12, vol.dims[1], true);
  dv.setUint32(16, vol.dims[2], true);
  dv.setFloat64(20, vol.cell, true);
  dv.setFloat64(28, vol.origin[0], true);
  dv.setFloat64(36, vol.origin[1], true);
  dv.setFloat64(44, vol.origin[2], true);
  dv.setUint32(52, vol.data.length, true);
  new Float32Array(buf, VOLUME_HEADER_BYTES, vol.data.length).set(vol.data);
  return buf;
}

export function deserializeVolume(buf: ArrayBuffer | Uint8Array): Volume {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (bytes.byteLength < VOLUME_HEADER_BYTES) {
    throw new Error("sdfCache: volume buffer too small");
  }
  // Copy into an aligned buffer so DataView / Float32Array views are safe
  // regardless of the source offset (IDB / fetch / bundle slices).
  const aligned = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(aligned).set(bytes);
  const dv = new DataView(aligned);
  if (dv.getUint32(0, true) !== VOLUME_MAGIC) {
    throw new Error("sdfCache: bad volume magic");
  }
  if (dv.getUint32(4, true) !== VOLUME_VERSION) {
    throw new Error(`sdfCache: unsupported volume version ${dv.getUint32(4, true)}`);
  }
  const dims: Vec3 = [dv.getUint32(8, true), dv.getUint32(12, true), dv.getUint32(16, true)];
  const cell = dv.getFloat64(20, true);
  const origin: Vec3 = [dv.getFloat64(28, true), dv.getFloat64(36, true), dv.getFloat64(44, true)];
  const dataLength = dv.getUint32(52, true);
  if (dataLength !== dims[0] * dims[1] * dims[2]) {
    throw new Error("sdfCache: volume data length does not match dims");
  }
  if (aligned.byteLength < VOLUME_HEADER_BYTES + dataLength * 4) {
    throw new Error("sdfCache: volume buffer truncated");
  }
  const data = new Float32Array(dataLength);
  data.set(new Float32Array(aligned, VOLUME_HEADER_BYTES, dataLength));
  return { dims, cell, origin, data };
}

// ---------------------------------------------------------------------------
// Bundle binary form (the shipped asset: many volumes + fingerprints)
// ---------------------------------------------------------------------------
// Layout (little-endian):
//   u32 magic "BGB1" | u32 version (1) | u32 entryCount
//   per entry: u32 idLen, utf8 id | u32 fingerprintLen, utf8 fingerprint
//              | u32 volumeByteLen, volume bytes (serializeVolume form)

const BUNDLE_MAGIC = 0x31424742; // "BGB1"
const BUNDLE_VERSION = 1;

export interface SdfBundleEntry {
  id: string;
  fingerprint: string;
  volume: Volume;
}

export function serializeSdfBundle(entries: Iterable<SdfBundleEntry>): ArrayBuffer {
  const enc = new TextEncoder();
  const prepared = [...entries].map((e) => ({
    id: enc.encode(e.id),
    fingerprint: enc.encode(e.fingerprint),
    volume: serializeVolume(e.volume),
  }));
  let total = 12;
  for (const p of prepared) {
    total += 12 + p.id.byteLength + p.fingerprint.byteLength + p.volume.byteLength;
  }
  const buf = new ArrayBuffer(total);
  const dv = new DataView(buf);
  const bytes = new Uint8Array(buf);
  dv.setUint32(0, BUNDLE_MAGIC, true);
  dv.setUint32(4, BUNDLE_VERSION, true);
  dv.setUint32(8, prepared.length, true);
  let off = 12;
  for (const p of prepared) {
    dv.setUint32(off, p.id.byteLength, true); off += 4;
    bytes.set(p.id, off); off += p.id.byteLength;
    dv.setUint32(off, p.fingerprint.byteLength, true); off += 4;
    bytes.set(p.fingerprint, off); off += p.fingerprint.byteLength;
    dv.setUint32(off, p.volume.byteLength, true); off += 4;
    bytes.set(new Uint8Array(p.volume), off); off += p.volume.byteLength;
  }
  return buf;
}

export function parseSdfBundle(buf: ArrayBuffer | Uint8Array): Map<string, SdfBundleEntry> {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 12 || dv.getUint32(0, true) !== BUNDLE_MAGIC) {
    throw new Error("sdfCache: bad bundle magic");
  }
  if (dv.getUint32(4, true) !== BUNDLE_VERSION) {
    throw new Error(`sdfCache: unsupported bundle version ${dv.getUint32(4, true)}`);
  }
  const count = dv.getUint32(8, true);
  const dec = new TextDecoder();
  const out = new Map<string, SdfBundleEntry>();
  let off = 12;
  const readBytes = (): Uint8Array => {
    const len = dv.getUint32(off, true); off += 4;
    const slice = bytes.subarray(off, off + len); off += len;
    return slice;
  };
  for (let i = 0; i < count; i++) {
    const id = dec.decode(readBytes());
    const fingerprint = dec.decode(readBytes());
    const volumeBytes = readBytes();
    out.set(id, { id, fingerprint, volume: deserializeVolume(volumeBytes) });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Module-level registry (what bones.ts consults)
// ---------------------------------------------------------------------------

interface PrimedEntry { volume: Volume; fingerprint: string | null }
const primed = new Map<string, PrimedEntry>();
/** Fingerprints learned from the shipped bundle / IDB lookups, per def id. */
const knownFingerprints = new Map<string, string>();

/**
 * Prime an SDF for a bone def id. Pass the fingerprint it was stored
 * under when known (shipped asset / IDB paths do); takePrimedSdf then
 * only hands it out when the current geometry still matches. A volume
 * primed without a fingerprint is trusted as-is (explicit prime).
 */
export function primeSdf(defId: string, volume: Volume, fingerprint?: string): void {
  const fp = fingerprint ?? knownFingerprints.get(defId) ?? null;
  if (fp) knownFingerprints.set(defId, fp);
  primed.set(defId, { volume, fingerprint: fp });
}

/**
 * Take the primed SDF for this def/geometry/cell, or null. When the
 * primed entry carries a fingerprint it must match the fingerprint of
 * the geometry passed in; a mismatch drops the entry and returns null
 * (the caller falls back to baking).
 */
export function takePrimedSdf(
  def: Pick<SliceBoneDef, "id">,
  geometry: THREE.BufferGeometry,
  cell: number,
): Volume | null {
  const entry = primed.get(def.id);
  if (!entry) return null;
  if (entry.fingerprint !== null) {
    if (entry.fingerprint !== sdfFingerprint(def, geometry, cell)) {
      primed.delete(def.id);
      return null;
    }
  }
  primed.delete(def.id);
  return entry.volume;
}

// ---------------------------------------------------------------------------
// IndexedDB cache (idb-keyval), keyed by fingerprint
// ---------------------------------------------------------------------------

let idbStore: UseStore | undefined;
function store(): UseStore {
  idbStore ??= createStore("breaking-ground", "sdf-cache");
  return idbStore;
}
const idbKey = (fingerprint: string) => `sdf:${fingerprint}`;

/** Look up a previously baked SDF in IndexedDB. Null on any miss or
 *  failure (no IndexedDB, private mode, corrupt entry) — never throws. */
export async function getCachedSdf(
  def: Pick<SliceBoneDef, "id">,
  geometry: THREE.BufferGeometry,
  cell: number,
): Promise<Volume | null> {
  try {
    const fp = sdfFingerprint(def, geometry, cell);
    const raw = await get<ArrayBuffer>(idbKey(fp), store());
    if (!raw) return null;
    const volume = deserializeVolume(raw);
    knownFingerprints.set(def.id, fp);
    return volume;
  } catch {
    return null;
  }
}

/** Store a baked SDF in IndexedDB under its geometry fingerprint.
 *  Fire-and-forget safe: failures are swallowed. */
export async function storeCachedSdf(
  def: Pick<SliceBoneDef, "id">,
  geometry: THREE.BufferGeometry,
  cell: number,
  volume: Volume,
): Promise<void> {
  try {
    const fp = sdfFingerprint(def, geometry, cell);
    knownFingerprints.set(def.id, fp);
    await set(idbKey(fp), serializeVolume(volume), store());
  } catch {
    /* cache is an optimisation only */
  }
}

// ---------------------------------------------------------------------------
// Shipped pre-baked asset
// ---------------------------------------------------------------------------

let shippedEntriesPromise: Promise<Map<string, SdfBundleEntry>> | null = null;

function fetchShippedEntries(): Promise<Map<string, SdfBundleEntry>> {
  shippedEntriesPromise ??= (async () => {
    if (typeof document === "undefined" || typeof fetch === "undefined") {
      return new Map<string, SdfBundleEntry>();
    }
    try {
      const url = new URL(SHIPPED_SDF_PATH, document.baseURI);
      const res = await fetch(url);
      if (!res.ok) return new Map<string, SdfBundleEntry>();
      return parseSdfBundle(await res.arrayBuffer());
    } catch {
      return new Map<string, SdfBundleEntry>();
    }
  })();
  return shippedEntriesPromise;
}

/**
 * Load the shipped bundle and keep only the entries whose fingerprint
 * matches the current geometry for that bone id (current TREX_PARTIAL
 * defs + boneGeometry + the buildBone cell rule, resolved via a dynamic
 * import so this module has no static import cycle with bones.ts).
 * Returns full bundle entries (id -> { fingerprint, volume }).
 */
export async function loadShippedSdfEntries(): Promise<Map<string, SdfBundleEntry>> {
  const entries = await fetchShippedEntries();
  if (!entries.size) return new Map();
  const { TREX_PARTIAL, boneGeometry, boneSdfCell } = await import("./bones");
  const out = new Map<string, SdfBundleEntry>();
  for (const def of TREX_PARTIAL) {
    const entry = entries.get(def.id);
    if (!entry) continue;
    const fp = sdfFingerprint(def, boneGeometry(def), boneSdfCell(def));
    if (fp === entry.fingerprint) {
      knownFingerprints.set(def.id, fp);
      out.set(def.id, entry);
    }
  }
  return out;
}

/** Shipped SDFs whose fingerprints match the current geometry,
 *  keyed by bone def id. Empty map when the asset is absent/unreadable. */
export async function loadShippedSdfs(): Promise<Map<string, Volume>> {
  const entries = await loadShippedSdfEntries();
  const out = new Map<string, Volume>();
  for (const [id, entry] of entries) out.set(id, entry.volume);
  return out;
}
