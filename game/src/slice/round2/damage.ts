/** (B) Contact-time damage. Uses only the bone SDF, never surface points or triangles. */
import * as THREE from 'three';
import type { BoneProbe } from '../kit/boneField';

export type ToolId = 'brush' | 'trowel' | 'airScribe' | 'pick' | 'shovel';

/** wear added per second of calm, direct contact.
 * CALIBRATED 2026-12-23 against the real scripted-dig contact trace
 * (ai-consults/claude-code-round2/contact-trace.json, recorded by the
 * FINISH-QA staging on the real T. rex neck vertebra: 225 shovel +
 * 106 trowel contacts). The staging target is the post-consolidant
 * integrity the QA bag reports (the staging's consolidant pass
 * multiplies point damage by 0.75, so the raw dig lands at 0.60 and
 * the reported figure at 0.70 — the primitive-era staging number).
 *
 * RECALIBRATED the same day on Claude's round-2 feedback: the first
 * pass fit the shovel BASE rate (fitScale 0.2192 -> 0.01315), which
 * was the wrong knob — 96.7% of the vertebra's shovel wear in the
 * trace arrives through COVERED contacts (222 of 225 still under
 * matrix), so the through-rock factor is where the correction
 * belongs. The base-rate fit also inverted the tools on bare bone:
 * 10 s bare at force 0.9 gave shovel 0.385 vs pick 0.114 — the shovel
 * gentler than the pick, backwards for a game that teaches care. So
 * the shovel rate is restored to the kit's 0.06 and THROUGH_MATRIX
 * .shovel carries the fit instead: the exact solve on the trace is
 * 0.0771, applied rounded as 0.077. On the recorded trace the
 * vertebra then lands at raw 0.600 / 0.700 post-consolidant — the
 * same staging target, reached through the right knob — and bare
 * shovel wear again exceeds bare pick wear (regression-tested in
 * scripts/test-round2.ts). The kit's reference traces (careful
 * 0.905 / rough 0.704 / hasty 0.114) do not involve the shovel and
 * are unaffected. */
export const WEAR_RATE: Record<ToolId, number> =
  { brush: 0, trowel: 0.003, airScribe: 0.004, pick: 0.03, shovel: 0.06 };
/** share that still reaches bone through a skin of matrix (impact tools only) */
export const THROUGH_MATRIX: Record<ToolId, number> =
  { brush: 0, trowel: 0, airScribe: 0, pick: 0.25, shovel: 0.077 };

export const TUNING = {
  calmForce: 0.4,       // 0..1
  calmSpeed: 0.15,      // m/s tip travel
  hasteGain: 4,
  maxHaste: 8,
  margin: 0.005,        // contact fades out over this gap, m
  coverDepth: 0.02,     // matrix checked this far above the bone surface, m
};

export interface Contact { tool: ToolId; contact: number; cover: number; haste: number; dt: number }

export function hasteFactor(force: number, speed: number, t = TUNING): number {
  const u = Math.max(force / t.calmForce, speed / t.calmSpeed);
  return u <= 1 ? Math.max(0.5, u) : Math.min(t.maxHaste, 1 + t.hasteGain * (u - 1) ** 2);
}

export const wearOf = (c: Contact, rates = WEAR_RATE): number =>
  rates[c.tool] * c.haste * c.contact * c.cover * c.dt;

export const integrity = (wear: number): number => Math.exp(-wear);

/** null = the tool is not touching this bone. About 8 SDF samples. */
export function senseContact(
  bone: BoneProbe, tool: ToolId, tip: THREE.Vector3, radius: number, force: number, speed: number, dt: number,
  matrixAt: (x: number, y: number, z: number) => number,
): Contact | null {
  const d = bone.distance(tip);
  const contact = Math.min(1, (TUNING.margin - (d - radius)) / TUNING.margin);
  if (contact <= 0) return null;
  const e = bone.sdf.cell, q = new THREE.Vector3(), n = new THREE.Vector3();
  for (const a of ['x', 'y', 'z'] as const) {
    q.copy(tip); q[a] += e; const hi = bone.distance(q);
    q[a] -= 2 * e; n[a] = hi - bone.distance(q);
  }
  n.normalize();
  q.copy(tip).addScaledVector(n, TUNING.coverDepth - d);       // just above the closest bone point
  const cover = matrixAt(q.x, q.y, q.z) > 0 ? 1 : THROUGH_MATRIX[tool];
  return { tool, contact, cover, haste: hasteFactor(force, speed), dt };
}

/** Tip speed from successive ticks; a lifted tool or a jump starts a new stroke. */
export class StrokeSpeed {
  private last: THREE.Vector3 | null = null;
  private lastT = -1;
  speed(tip: THREE.Vector3, nowS: number): number {
    const dt = nowS - this.lastT;
    const dist = this.last ? tip.distanceTo(this.last) : 0;
    const v = this.last && dt > 0 && dt < 0.15 && dist < 0.2 ? dist / dt : 0;
    (this.last ??= new THREE.Vector3()).copy(tip);
    this.lastT = nowS;
    return v;
  }
}

/** Solve one knob so that a recorded contact trace lands on a target integrity. */
export function fitScale(trace: Contact[], target: number, tool: ToolId, rates = WEAR_RATE): number {
  let own = 0, other = 0;
  for (const c of trace) c.tool === tool ? (own += wearOf(c, rates)) : (other += wearOf(c, rates));
  const scale = (-Math.log(target) - other) / own;
  if (!(own > 0) || scale < 0) throw new Error(`cannot reach ${target} by tuning ${tool}`);
  return scale;
}
