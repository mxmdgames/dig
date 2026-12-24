// Slice site wiring: coarse volume + bounded fine grid + bones + tools,
// following the kit's SpecimenSite pattern (kit/specimenSite.ts) with two
// deliberate deviations, recorded here:
//  - subdiv 16 (3.1 cm fine cells) instead of 32: at 32 the bone-bed box
//    would be a ~31 MB field with a multi-second resample; 3.1 cm geometry
//    plus the 1 cm-class bone SDF (distance / limits / damage) keeps the
//    slice interactive on a phone. The kit default stands for
//    single-bone sites.
//  - chunk sizes tuned to this volume (coarse 16 cells, fine 32 cells).
// Everything else — dig routing, boundary sync, seam stitching, damage
// before limiting — is the kit's own logic, reused not rewritten.
import * as THREE from "three";
import { type Volume, type Vec3, sample } from "./kit/volume";
import {
  type Box, type SpecimenGrid, createSpecimenGrid, dig, faceSegments,
} from "./kit/specimenGrid";
import { ChunkManager } from "./kit/chunkManager";
import type { BoneProbe, ToolSpec } from "./kit/boneField";
import {
  senseContact, wearOf, integrity as wearIntegrity, StrokeSpeed,
  type Contact, type ToolId,
} from "./round2/damage";

/** One sensed tool contact, logged during QA runs for the damage
 *  calibration (round-2 piece B): the kit Contact plus the bone index,
 *  tip position and the raw force/speed the haste was computed from. */
export interface ContactRecord extends Contact {
  bone: number;
  tip: [number, number, number];
  force: number;
  speed: number;
  covered: boolean;
}

export class SliceSite {
  readonly grid: SpecimenGrid;
  readonly coarseChunks: ChunkManager;
  readonly fineChunks: ChunkManager;
  private outline = new Float32Array(0);

  constructor(
    readonly coarse: Volume,
    wanted: Box,
    material: THREE.Material,
    readonly bones: BoneProbe[],
    onGeometry: () => void,
    savedFine?: Float32Array,
  ) {
    this.wear = new Float32Array(bones.length);
    this.grid = createSpecimenGrid(coarse, wanted, 16);
    if (savedFine && savedFine.length === this.grid.fine.data.length) {
      this.grid.fine.data.set(savedFine);
    }
    this.coarseChunks = new ChunkManager(coarse, material, 16, 2);
    this.coarseChunks.setSkip(this.grid.coarseCells);
    this.fineChunks = new ChunkManager(this.grid.fine, material, 48, 2);
    this.coarseChunks.onMeshed = () => { this.stitchDirty = true; onGeometry(); };
    this.fineChunks.onMeshed = () => { this.stitchDirty = true; onGeometry(); };
  }

  // Seam stitching, debounced and spatially indexed. The kit's
  // stitchToCoarse is O(fineVerts x outlineSegments) per call and the kit
  // calls it on every chunk completion; at this scene's vertex counts
  // that is minutes of main-thread time (measured: QA staging stalled).
  // Same semantics — snap each fine vertex lying on a box face to the
  // nearest coarse outline segment on the same face(s) — but candidates
  // are bucketed by segment midpoint (0.5 m cells, 27-cell neighbourhood),
  // and the pass runs at most every 150 ms while geometry streams in.
  private stitchDirty = false;
  private lastStitch = 0;

  private restitch(now: number): void {
    if (!this.stitchDirty) return;
    if (now - this.lastStitch < 150 && this.pending > 0) return;
    this.lastStitch = now;
    this.stitchDirty = false;
    const parts = this.coarseChunks.group.children.map((m) => {
      const p = (m as THREE.Mesh).geometry.getAttribute("position");
      return p ? faceSegments(p.array as Float32Array, this.grid.box) : new Float32Array(0);
    });
    this.outline = new Float32Array(parts.reduce((n, a) => n + a.length, 0));
    parts.reduce((o, a) => (this.outline.set(a, o), o + a.length), 0);
    if (!this.outline.length) return;
    this.stitchFast(this.outline);
  }

  private stitchFast(segments: Float32Array): void {
    const box = this.grid.box, eps = 1e-4;
    const faceMask = (x: number, y: number, z: number) => {
      const p = [x, y, z];
      let mask = 0;
      for (let a = 0; a < 3; a++) {
        if (Math.abs(p[a]! - box.min[a]!) < eps) mask |= 1 << (a * 2);
        if (Math.abs(p[a]! - box.max[a]!) < eps) mask |= 2 << (a * 2);
      }
      return mask;
    };
    const CELL = 0.5;
    const buckets = new Map<string, number[]>();
    const segMask: number[] = [];
    for (let s = 0, n = 0; s < segments.length; s += 6, n++) {
      segMask.push(
        faceMask(segments[s]!, segments[s + 1]!, segments[s + 2]!) &
        faceMask(segments[s + 3]!, segments[s + 4]!, segments[s + 5]!),
      );
      const mx = (segments[s]! + segments[s + 3]!) / 2;
      const my = (segments[s + 1]! + segments[s + 4]!) / 2;
      const mz = (segments[s + 2]! + segments[s + 5]!) / 2;
      const key = `${Math.floor(mx / CELL)},${Math.floor(my / CELL)},${Math.floor(mz / CELL)}`;
      const arr = buckets.get(key);
      if (arr) arr.push(n); else buckets.set(key, [n]);
    }
    for (const m of this.fineChunks.group.children) {
      const attr = (m as THREE.Mesh).geometry.getAttribute("position");
      if (!attr) continue;
      const positions = attr.array as Float32Array;
      let touched = false;
      for (let i = 0; i < positions.length; i += 3) {
        const px = positions[i]!, py = positions[i + 1]!, pz = positions[i + 2]!;
        const mask = faceMask(px, py, pz);
        if (!mask) continue;
        const cx = Math.floor(px / CELL), cy = Math.floor(py / CELL), cz = Math.floor(pz / CELL);
        let best = 1.0; // snap only within 1 m (squared: 1.0)
        let bx = px, by = py, bz = pz;
        for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) for (let oz = -1; oz <= 1; oz++) {
          const arr = buckets.get(`${cx + ox},${cy + oy},${cz + oz}`);
          if (!arr) continue;
          for (const n of arr) {
            if ((segMask[n]! & mask) !== mask) continue;
            const s = n * 6;
            const ax = segments[s]!, ay = segments[s + 1]!, az = segments[s + 2]!;
            const dx = segments[s + 3]! - ax, dy = segments[s + 4]! - ay, dz = segments[s + 5]! - az;
            const len = dx * dx + dy * dy + dz * dz;
            const t = len > 0 ? Math.min(Math.max(((px - ax) * dx + (py - ay) * dy + (pz - az) * dz) / len, 0), 1) : 0;
            const qx = ax + dx * t, qy = ay + dy * t, qz = az + dz * t;
            const d = (px - qx) ** 2 + (py - qy) ** 2 + (pz - qz) ** 2;
            if (d < best) { best = d; bx = qx; by = qy; bz = qz; }
          }
        }
        if (best < 1.0) { positions[i] = bx; positions[i + 1] = by; positions[i + 2] = bz; touched = true; }
      }
      if (touched) attr.needsUpdate = true;
    }
  }

  /** Density at a world point from whichever grid owns it. */
  matrixAt = (x: number, y: number, z: number): number => {
    const { box, fine } = this.grid;
    const inside =
      x >= box.min[0] && x <= box.max[0] && y >= box.min[1] && y <= box.max[1] &&
      z >= box.min[2] && z <= box.max[2];
    return sample(inside ? fine : this.coarse, x, y, z);
  };

  // ---- round-2 damage model (round2/damage.ts) ----
  // Wear is per bone and SDF-sensed only: it depends on the tool, the
  // haste (force / tip speed) and whether matrix still covers the bone —
  // never on how many surface points the mesh happens to carry, which is
  // what made the old per-point applyDamage punish the real T. rex
  // geometry (integrity 0.70 on primitives -> 0.36-0.40 on the models).
  // Each tick's wear is mirrored into the probe's surface points
  // multiplicatively (every point's remaining integrity scales by
  // exp(-wearInc)), so probe.integrity() — the number the journal, the
  // flip and the lab all read — tracks exp(-wear) while keeping the
  // per-point distribution the consolidant / piecing logic works on.
  readonly wear: Float32Array;
  private stroke = new StrokeSpeed();
  /** QA contact trace: when non-null, every sensed contact is recorded. */
  contactLog: ContactRecord[] | null = null;

  /** Re-derive wear from the points' current damage (after a save
   *  restore has written damage arrays back onto the probes). */
  syncWearFromPoints(): void {
    this.bones.forEach((b, i) => {
      this.wear[i] = -Math.log(Math.max(0.05, b.integrity()));
    });
  }

  /** One tool tick at a fixed cadence (20 Hz), kit semantics: damage is
   *  sensed at the uncorrected tip first — force is what hurts — then
   *  each bone's field pushes the tip out to its limit, and only then
   *  does the (limited) cut happen. Damage itself is the round-2 model:
   *  senseContact + wearOf per bone (see above). `nowS` is a seconds
   *  clock for tip-speed estimation (performance.now()/1000 by default).
   *  Returns total integrity lost and the per-bone breakdown. */
  toolTick(
    tip: THREE.Vector3, tool: ToolSpec, force: number, dt = 0.05,
    toolId: ToolId = "shovel", nowS: number = performance.now() / 1000,
  ): { damage: number; perBone: { index: number; amount: number }[] } {
    const centre = tip.clone();
    const speed = this.stroke.speed(tip, nowS);
    let damage = 0;
    const perBone: { index: number; amount: number }[] = [];
    this.bones.forEach((bone, i) => {
      const c = senseContact(bone, toolId, centre, tool.radius, force, speed, dt, this.matrixAt);
      if (c) {
        const inc = wearOf(c);
        const before = wearIntegrity(this.wear[i]!);
        this.wear[i]! += inc;
        const amount = before - wearIntegrity(this.wear[i]!);
        if (amount > 0) {
          const m = Math.exp(-inc);
          for (const p of bone.points) p.damage = 1 - (1 - p.damage) * m;
          damage += amount;
          perBone.push({ index: i, amount });
        }
        if (this.contactLog && this.contactLog.length < 300000) {
          this.contactLog.push({
            ...c, bone: i, tip: [centre.x, centre.y, centre.z],
            force, speed, covered: c.cover < 1,
          });
        }
      }
      centre.copy(bone.limit(centre, tool));
    });
    const rate = Math.min(1, force * dt * 4);
    const edit = dig(this.coarse, this.grid, centre.toArray() as Vec3, tool.radius, rate);
    if (edit.coarse) this.coarseChunks.markDirty(edit.coarse);
    if (edit.fine) this.fineChunks.markDirty(edit.fine);
    return { damage, perBone };
  }

  /** Direct field edit without tool semantics (QA staging, trench work):
   *  routes through the same dig() so coarse/fine stay consistent. */
  digAt(centre: Vec3, radius: number, rate: number): void {
    const edit = dig(this.coarse, this.grid, centre, radius, rate);
    if (edit.coarse) this.coarseChunks.markDirty(edit.coarse);
    if (edit.fine) this.fineChunks.markDirty(edit.fine);
  }

  get pending(): number {
    return this.coarseChunks.pending + this.fineChunks.pending;
  }

  update(camera: THREE.Camera): void {
    const p = camera.getWorldPosition(new THREE.Vector3());
    this.coarseChunks.update(p);
    this.fineChunks.update(p);
    this.restitch(performance.now());
  }
}
