// Slice bones: the partial T. rex of the Hell Creek bone bed.
// Placement, sizes, orientation and fragility are the fossil data pack's
// (fossil-data/species.json, tyrannosaurus-rex). The pack's full skeleton
// is 18 bones; the slice quarry holds the front/mid-body cluster — a
// partial skeleton, catalogued honestly as one (VERTICAL-SLICE.md).
// Geometry: the models-overhaul T. rex skeleton (vendored in ./models/),
// adapted to single watertight meshes by ./models/modelBones.ts so the
// kit's bakeBoneSDF parity test holds — see that file for the repair
// pipeline (merge, position weld, boundary caps, SDF proxy, sign
// repair). Same BoneProbe API as the slice-1 stand-in primitives.
import * as THREE from "three";
import { bakeBoneSDF, sampleSurface, BoneProbe } from "./kit/boneField";
import {
  loadShippedSdfEntries, getCachedSdf, storeCachedSdf,
  primeSdf, takePrimedSdf, sdfFingerprint, type SdfBundleEntry,
} from "./sdfCache";
import { buildModelBoneGeometry, repairSdfSign, type ModelBoneStats } from "./models/modelBones";

export interface SliceBoneDef {
  id: string;
  name: string;
  type: string;
  /** pack offsetM: x along body, y lateral, z up within the bed */
  offset: [number, number, number];
  /** pack orientationDeg */
  yaw: number; pitch: number; roll: number;
  sizeM: number;
  fragility: number; // pack 1..10
  researchValue: number;
}

/** Skeleton origin in world space. Pack x -> world +X (down-slope),
 *  pack y -> world Z (lateral), pack z -> world Y (height in the bed). */
export const SKELETON_ORIGIN = new THREE.Vector3(6.0, 3.28, -0.6);

export const TREX_PARTIAL: SliceBoneDef[] = [
  { id: "trex-skull", name: "Skull", type: "skull", offset: [0.75, 0.0, 0.35], yaw: 8, pitch: -6, roll: 78, sizeM: 1.45, fragility: 7, researchValue: 90 },
  { id: "trex-jaw", name: "Lower jaw", type: "jaw", offset: [0.7, 0.28, 0.1], yaw: 14, pitch: -2, roll: 65, sizeM: 1.2, fragility: 6, researchValue: 55 },
  { id: "trex-tooth", name: "Tooth", type: "tooth", offset: [0.25, -0.3, 0.06], yaw: 40, pitch: 0, roll: 0, sizeM: 0.15, fragility: 5, researchValue: 25 },
  { id: "trex-neck-vertebra", name: "Neck vertebra", type: "vertebra", offset: [1.7, 0.05, 0.3], yaw: 4, pitch: 0, roll: 80, sizeM: 0.35, fragility: 5, researchValue: 30 },
  { id: "trex-scapula", name: "Shoulder blade", type: "scapula", offset: [2.7, 0.4, 0.25], yaw: 20, pitch: 10, roll: 70, sizeM: 0.9, fragility: 5, researchValue: 30 },
  { id: "trex-forelimb", name: "Forelimb (two-fingered arm)", type: "forelimb", offset: [2.9, 0.55, 0.12], yaw: 35, pitch: -4, roll: 40, sizeM: 0.35, fragility: 7, researchValue: 60 },
  { id: "trex-dorsal-vertebra-1", name: "Back vertebra I", type: "vertebra", offset: [3.5, 0.0, 0.35], yaw: 2, pitch: 0, roll: 82, sizeM: 0.4, fragility: 5, researchValue: 32 },
  { id: "trex-rib-1", name: "Rib I", type: "rib", offset: [3.7, 0.55, 0.3], yaw: 75, pitch: 25, roll: 0, sizeM: 1.1, fragility: 6, researchValue: 30 },
  { id: "trex-rib-2", name: "Rib II", type: "rib", offset: [4.3, -0.45, 0.28], yaw: 75, pitch: 25, roll: 0, sizeM: 1.15, fragility: 6, researchValue: 30 },
  { id: "trex-dorsal-vertebra-2", name: "Back vertebra II", type: "vertebra", offset: [4.7, -0.05, 0.33], yaw: 2, pitch: 0, roll: 82, sizeM: 0.4, fragility: 5, researchValue: 32 },
];

export function boneWorldPosition(def: SliceBoneDef): THREE.Vector3 {
  return new THREE.Vector3(
    SKELETON_ORIGIN.x + def.offset[0],
    SKELETON_ORIGIN.y + def.offset[2],
    SKELETON_ORIGIN.z + def.offset[1],
  );
}

export function boneMatrix(def: SliceBoneDef): THREE.Matrix4 {
  const e = new THREE.Euler(
    THREE.MathUtils.degToRad(def.pitch),
    THREE.MathUtils.degToRad(def.yaw),
    THREE.MathUtils.degToRad(def.roll),
    "YXZ",
  );
  return new THREE.Matrix4().compose(
    boneWorldPosition(def),
    new THREE.Quaternion().setFromEuler(e),
    new THREE.Vector3(1, 1, 1),
  );
}

/** Memoized adapter build per bone def (merge/weld/cap/proxy). The
 *  render geometry, the SDF proxy and the repair stats all come from
 *  this one build, so boneGeometry(), buildBone() and the pre-bake
 *  script can never disagree about a bone's shape. */
const modelBuildCache = new Map<string, ReturnType<typeof buildModelBoneGeometry>>();
export function modelBoneBuild(def: SliceBoneDef): ReturnType<typeof buildModelBoneGeometry> {
  let hit = modelBuildCache.get(def.id);
  if (!hit) {
    hit = buildModelBoneGeometry(def, boneSdfCell(def));
    modelBuildCache.set(def.id, hit);
  }
  return hit;
}

/** Watertight repaired model geometry at real-world size, long axis
 *  +X, centred — the geometry the slice renders and sampleSurface
 *  samples. (Pre-slice-2 this returned stand-in primitives; the
 *  fingerprint/pre-bake pipeline keyed on it is unchanged in shape.) */
export function boneGeometry(def: SliceBoneDef): THREE.BufferGeometry {
  return modelBoneBuild(def).geometry;
}

export interface SliceBone {
  def: SliceBoneDef;
  geometry: THREE.BufferGeometry;
  probe: BoneProbe;
  centre: THREE.Vector3;
  /** bounding radius (m) — trench/undercut rings are measured from this */
  radius: number;
  /** adapter repair stats + SDF sign-repair flips (slice-2 diagnostics) */
  modelStats: ModelBoneStats;
  signFlips: number;
  /** surface samples kept as union-surface points, of 500 sampled */
  pointsKept: number;
}

/** Bake the SDF + surface samples for one bone. Cell adapts to bone size:
 *  ~1 cm on small bones, ~3 cm on the skull; the field carries precision
 *  work (distance/limit/damage), the fine grid carries geometry. The SDF
 *  is baked from the adapter's proxy geometry (identical to the render
 *  geometry for small bones) and its sign repaired by flood fill — see
 *  models/modelBones.ts. Surface samples come from the full repaired
 *  model geometry. */
/** The SDF cell rule for a bone (see buildBone). Shared with the
 *  pre-bake script and the SDF cache so fingerprints line up. */
export function boneSdfCell(def: SliceBoneDef): number {
  return Math.min(0.03, Math.max(0.01, def.sizeM / 36));
}

export function buildBone(def: SliceBoneDef): SliceBone {
  const cell = boneSdfCell(def);
  const { geometry, sdfGeometry, stats } = modelBoneBuild(def);
  // A primed SDF (shipped pre-bake asset or IndexedDB cache, primed by
  // primeBoneSdfs) skips the ~2 s bake; surface sampling still runs.
  // The shipped/cached volumes are produced by this exact recipe —
  // bake from the proxy geometry, then repairSdfSign (see
  // scripts/prebake-sdf.ts) — so a primed field is identical to a
  // fresh bake and signFlips reports 0 for it (repairs already in).
  const primed = takePrimedSdf(def, geometry, cell);
  let sdf = primed;
  let signFlips = 0;
  if (!sdf) {
    sdf = bakeBoneSDF(sdfGeometry, cell, 0.05);
    signFlips = repairSdfSign(sdf);
    void storeCachedSdf(def, geometry, cell, sdf);
  }
  const matrix = boneMatrix(def);
  // Surface samples from the merged model soup include faces buried
  // inside a fused neighbour part (vertebra arch roots, rib head cap,
  // tooth roots). Those points can never see air, which would cap
  // exposure below the 90% jacketing gate — so keep only points that
  // are on the UNION surface: half a cell along the point's normal
  // must already be on the air side of the (sign-repaired) field.
  const allPoints = sampleSurface(geometry, 500);
  const probeAll = new BoneProbe(sdf, allPoints, matrix);
  const step = cell * 0.5;
  const kept = allPoints.filter((p) => {
    const w = p.p.clone().applyMatrix4(matrix)
      .addScaledVector(p.n.clone().transformDirection(matrix), step);
    return probeAll.distance(w) > 0;
  });
  const points = kept.length >= 50 ? kept : allPoints;
  const probe = new BoneProbe(sdf, points, matrix);
  geometry.computeBoundingSphere();
  return {
    def, geometry, probe,
    centre: boneWorldPosition(def),
    radius: geometry.boundingSphere!.radius,
    modelStats: stats,
    signFlips,
    pointsKept: points.length,
  };
}

/**
 * Prime SDFs for every TREX_PARTIAL bone before the buildBone loop:
 * shipped pre-baked asset first, then the IndexedDB cache. Call once,
 * before building any bone. Returns the bone ids that still need a
 * bake (buildBone bakes those, and stores them to the IDB cache).
 */
export async function primeBoneSdfs(): Promise<string[]> {
  const shipped = await loadShippedSdfEntries().catch(
    () => new Map<string, SdfBundleEntry>(),
  );
  const missing: string[] = [];
  for (const def of TREX_PARTIAL) {
    const entry = shipped.get(def.id);
    if (entry) {
      primeSdf(def.id, entry.volume, entry.fingerprint);
      continue;
    }
    const geometry = boneGeometry(def);
    const cell = boneSdfCell(def);
    const cached = await getCachedSdf(def, geometry, cell).catch(() => null);
    if (cached) {
      primeSdf(def.id, cached, sdfFingerprint(def, geometry, cell));
    } else {
      missing.push(def.id);
    }
  }
  return missing;
}
