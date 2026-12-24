// Extraction = field jacketing (EXTRACTION-JACKETING.md). No mini-game,
// no score roll: integrity is the bone's physical state, changed only by
// physical events. The sequence, in order, at the dig face:
//   find the crack -> consolidant -> trench -> undercut -> plaster jacket
//   -> flip and lift.
// Damage feedback is a visible chip + a sound + a remark — never a meter
// at the dig face. Condition numbers live in the journal/catalog only.
import * as THREE from "three";
import type { SliceBone } from "./bones";

export type JacketStage =
  | "buried"      // exposure < 90%
  | "ready"       // fully exposed; jacketing may begin (needs mapping first)
  | "crack"       // crack found (or deliberately skipped)
  | "consolidant" // consolidant coverage >= 70%
  | "trench"      // trench ring >= 80% dug to depth
  | "undercut"    // pedestal neck >= 70% cut
  | "jacket"      // plaster coverage >= 80%
  | "extracted";

export const STAGE_LABEL: Record<JacketStage, string> = {
  buried: "Buried",
  ready: "Exposed — ready to jacket",
  crack: "Crack found",
  consolidant: "Consolidated",
  trench: "Trenched",
  undercut: "Undercut",
  jacket: "Jacketed",
  extracted: "Extracted",
};

export interface BoneWork {
  bone: SliceBone;
  stage: JacketStage;
  exposure: number;
  brushed: Set<number>;
  crackFound: boolean;
  crackSkipped: boolean;
  /** deterministic crack site: a surface-point index, found by brushing it */
  crackPoint: number;
  painted: Set<number>;
  /** points whose damage consolidant has already stabilized (one pass
   *  each — consolidant steadies a crack, it does not erase it) */
  stabilized: Set<number>;
  trenchFrac: number;
  undercutFrac: number;
  jacketCoverage: number;
  extracted: boolean;
  shedFragment: boolean;
  /** integrity lost on the flip (0 when the work was done properly) */
  flipLoss: number;
}

const _w = new THREE.Vector3();
const _n = new THREE.Vector3();

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function newBoneWork(bone: SliceBone): BoneWork {
  return {
    bone,
    stage: "buried",
    exposure: 0,
    brushed: new Set(),
    crackFound: false,
    crackSkipped: false,
    crackPoint: hashStr(bone.def.id) % bone.probe.points.length,
    painted: new Set(),
    stabilized: new Set(),
    trenchFrac: 0,
    undercutFrac: 0,
    jacketCoverage: 0,
    extracted: false,
    shedFragment: false,
    flipLoss: 0,
  };
}

export function consolidantCoverage(w: BoneWork): number {
  return w.painted.size / Math.max(1, w.bone.probe.points.length);
}

/** Brush work at a tip: reads the bone's margin. Marks surface points
 *  brushed; brushing over the crack site finds the crack. */
export function brushTick(w: BoneWork, tip: THREE.Vector3): void {
  const { probe } = w.bone;
  const d = probe.distance(tip);
  if (d < -0.02 || d > 0.1) return;
  const pts = probe.points;
  for (let i = 0; i < pts.length; i++) {
    _w.copy(pts[i]!.p).applyMatrix4(probe.matrixWorld);
    if (_w.distanceToSquared(tip) < 0.11 * 0.11) w.brushed.add(i);
  }
  if (!w.crackFound && w.brushed.has(w.crackPoint)) w.crackFound = true;
}

/** Consolidant applicator at a tip: paints exposed surface. Coverage is
 *  what the flip will trust, so it is measured in surface points.
 *  Consolidant also STABILIZES damage it touches: a damaged point it
 *  covers loses a quarter of its damage, once (a steadied crack, not an
 *  erased one — the catalog still records the field condition). */
export function consolidantTick(w: BoneWork, tip: THREE.Vector3): void {
  const { probe } = w.bone;
  if (probe.distance(tip) > 0.06) return;
  const pts = probe.points;
  for (let i = 0; i < pts.length; i++) {
    _w.copy(pts[i]!.p).applyMatrix4(probe.matrixWorld);
    if (_w.distanceToSquared(tip) < 0.13 * 0.13) {
      w.painted.add(i);
      const p = pts[i]!;
      if (p.damage > 0 && !w.stabilized.has(i)) {
        p.damage *= 0.75;
        w.stabilized.add(i);
      }
    }
  }
}

/** Plaster at a tip near the block: coverage grows while the player works
 *  the block over. Rate is calm — about 20 s of plastering for a bone. */
export function plasterTick(w: BoneWork, tip: THREE.Vector3, dt: number): void {
  if (tip.distanceTo(w.bone.centre) > w.bone.radius + 0.35) return;
  w.jacketCoverage = Math.min(1, w.jacketCoverage + dt * 0.05);
}

/** Trench: a ring around the block dug down beside the bone. Measured
 *  from the field itself — the column top at each ring point must have
 *  been dug to below the bone's mid-height. */
export function measureTrench(w: BoneWork, matrixAt: (x: number, y: number, z: number) => number): number {
  const { centre, radius } = w.bone;
  const ringR = radius + 0.42;
  const target = centre.y - radius * 0.3;
  let dug = 0;
  const N = 14;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const x = centre.x + Math.cos(a) * ringR;
    const z = centre.z + Math.sin(a) * ringR;
    let top = centre.y - 1.2;
    for (let y = centre.y + 1.2; y > centre.y - 1.2; y -= 0.05) {
      if (matrixAt(x, y, z) < 0) { top = y; break; }
    }
    if (top <= target) dug++;
  }
  return dug / N;
}

/** Undercut: the pedestal neck beneath the block, cut from the trench.
 *  Measured as air at the neck ring, inside the trench ring. */
export function measureUndercut(w: BoneWork, matrixAt: (x: number, y: number, z: number) => number): number {
  const { centre, radius } = w.bone;
  const ringR = radius * 0.72;
  const y = centre.y - radius * 0.62;
  let cut = 0;
  const N = 10;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    if (matrixAt(centre.x + Math.cos(a) * ringR, y, centre.z + Math.sin(a) * ringR) > 0.02) cut++;
  }
  return cut / N;
}

/** Advance the stage machine from measured progress. Stages only move
 *  forward, and only in sequence; the loop lets several transitions land
 *  in one call when the measured work already satisfies them. */
export function advanceStage(w: BoneWork, mapped: boolean): void {
  if (w.extracted) { w.stage = "extracted"; return; }
  for (let guard = 0; guard < 8; guard++) {
    const before = w.stage;
    switch (w.stage) {
      case "buried":
        if (w.exposure >= 0.9) w.stage = "ready";
        break;
      case "ready":
        if (mapped && (w.crackFound || w.crackSkipped)) w.stage = "crack";
        break;
      case "crack":
        if (consolidantCoverage(w) >= 0.7) w.stage = "consolidant";
        break;
      case "consolidant":
        if (w.trenchFrac >= 0.8) w.stage = "trench";
        break;
      case "trench":
        if (w.undercutFrac >= 0.7) w.stage = "undercut";
        break;
      case "undercut":
        if (w.jacketCoverage >= 0.8) w.stage = "jacket";
        break;
      default:
        break;
    }
    if (w.stage === before) break;
  }
}

/** The flip. No roll: the outcome is the sum of the work. Untreated
 *  cracks and thin plaster are where a flip breaks — the numbers below
 *  are that sentence, made arithmetic. Returns integrity lost (0..1). */
export function flipLoss(w: BoneWork): number {
  const loss =
    0.3 * (1 - consolidantCoverage(w)) +
    (w.crackFound ? 0 : 0.18) +
    0.35 * (1 - w.jacketCoverage);
  return Math.max(0, loss);
}

/** Apply the flip outcome to the bone's physical state. */
export function applyFlip(w: BoneWork): { loss: number; shed: boolean } {
  const loss = flipLoss(w);
  w.flipLoss = loss;
  w.shedFragment = loss > 0.04;
  if (loss > 0) {
    for (const p of w.bone.probe.points) p.damage = Math.min(1, p.damage + loss);
  }
  w.extracted = true;
  w.stage = "extracted";
  return { loss, shed: w.shedFragment };
}
