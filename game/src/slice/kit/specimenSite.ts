/** Wiring: coarse + fine + bones + tools. Start reading here. */
import * as THREE from 'three';
import { Volume, Vec3, sample } from './volume';
import { Box, createSpecimenGrid, dig, stitchToCoarse, faceSegments, SpecimenGrid } from './specimenGrid';
import { ChunkManager } from './chunkManager';
import { BoneProbe, ToolSpec } from './boneField';

export class SpecimenSite {
  readonly grid: SpecimenGrid;
  readonly coarseChunks: ChunkManager;
  readonly fineChunks: ChunkManager;
  private outline = new Float32Array(0);

  constructor(readonly coarse: Volume, wanted: Box, material: THREE.Material,
              readonly bones: BoneProbe[], onGeometry: () => void) {
    this.grid = createSpecimenGrid(coarse, wanted, 32);
    this.coarseChunks = new ChunkManager(coarse, material, 16, 1);
    this.coarseChunks.setSkip(this.grid.coarseCells);
    // 32-cell fine chunks (0.5 m) keep the draw-call count low
    this.fineChunks = new ChunkManager(this.grid.fine, material, 32, 1);

    this.coarseChunks.onMeshed = () => { this.restitch(); onGeometry(); };
    this.fineChunks.onMeshed = () => { this.restitch(); onGeometry(); };
  }

  /** Cheap enough for one specimen; cache per chunk if a profile says otherwise. */
  private restitch(): void {
    const parts = this.coarseChunks.group.children.map(m => {
      const p = (m as THREE.Mesh).geometry.getAttribute('position');
      return p ? faceSegments(p.array as Float32Array, this.grid.box) : new Float32Array(0);
    });
    this.outline = new Float32Array(parts.reduce((n, a) => n + a.length, 0));
    parts.reduce((o, a) => (this.outline.set(a, o), o + a.length), 0);
    if (!this.outline.length) return;
    for (const m of this.fineChunks.group.children) {
      const p = (m as THREE.Mesh).geometry.getAttribute('position');
      if (!p) continue;
      stitchToCoarse(p.array as Float32Array, this.outline, this.grid.box);
      p.needsUpdate = true;
    }
  }

  /** Density at a world point from whichever grid owns it. */
  matrixAt = (x: number, y: number, z: number): number => {
    const { box, fine } = this.grid;
    const inside = x >= box.min[0] && x <= box.max[0] && y >= box.min[1] && y <= box.max[1] &&
                   z >= box.min[2] && z <= box.max[2];
    return sample(inside ? fine : this.coarse, x, y, z);
  };

  /** Call at a fixed 20 Hz while a tool is held, so speed never depends on frame rate. */
  toolTick(tip: THREE.Vector3, tool: ToolSpec, force: number, dt = 0.05): { damage: number } {
    const centre = tip.clone();
    let damage = 0;
    for (const bone of this.bones) {
      damage += bone.applyDamage(centre, tool, force, dt); // before the correction: force is what hurts
      centre.copy(bone.limit(centre, tool));
    }
    const rate = Math.min(1, force * dt * 4);
    const edit = dig(this.coarse, this.grid, centre.toArray() as Vec3, tool.radius, rate);
    if (edit.coarse) this.coarseChunks.markDirty(edit.coarse);
    if (edit.fine) this.fineChunks.markDirty(edit.fine);
    return { damage };
  }

  update(camera: THREE.Camera): void {
    const p = camera.getWorldPosition(new THREE.Vector3());
    this.coarseChunks.update(p);
    this.fineChunks.update(p);
  }
}
