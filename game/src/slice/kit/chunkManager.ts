/** (e) Dirty-chunk queue. One instance per Volume (one coarse, one per specimen). */
import * as THREE from 'three';
import { Vec3, Volume, SampleBox } from './volume';
import { PAD, copyBlock, MeshJob, MeshResult } from './mesher';

interface Chunk { key: string; min: Vec3; cells: Vec3; version: number; mesh: THREE.Mesh }
interface Slot { worker: Worker; busy: Chunk | null; job: number }

export class ChunkManager {
  private chunks = new Map<string, Chunk>();
  private dirty = new Set<Chunk>();
  private slots: Slot[];
  private nextJob = 0;
  private skip: { min: Vec3; max: Vec3 } | null = null; // in volume cells
  readonly group = new THREE.Group();
  /** e.g. to run stitchToCoarse, request a shadow update, or record remesh latency */
  onMeshed: (r: MeshResult) => void = () => {};

  constructor(private volume: Volume, material: THREE.Material, private size = 16, workers = 2) {
    const n = volume.dims.map(d => Math.ceil((d - 1) / size));
    for (let z = 0; z < n[2]!; z++)
      for (let y = 0; y < n[1]!; y++)
        for (let x = 0; x < n[0]!; x++) {
          const min: Vec3 = [x * size, y * size, z * size];
          const cells = min.map((m, a) => Math.min(size, volume.dims[a]! - 1 - m)) as Vec3;
          const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
          mesh.castShadow = mesh.receiveShadow = true;
          mesh.visible = false;
          this.group.add(mesh);
          const chunk: Chunk = { key: `${x},${y},${z}`, min, cells, version: 0, mesh };
          this.chunks.set(chunk.key, chunk);
          this.invalidate(chunk);
        }
    this.slots = Array.from({ length: workers }, () => {
      const slot: Slot = {
        worker: new Worker(new URL('./mesh.worker.ts', import.meta.url), { type: 'module' }),
        busy: null, job: -1,
      };
      slot.worker.onmessage = (e: MessageEvent<MeshResult>) => this.receive(slot, e.data);
      slot.worker.onerror = err => { // retry the chunk rather than lose it
        console.error('mesh worker', err.message);
        if (slot.busy) this.dirty.add(slot.busy);
        slot.busy = null;
      };
      return slot;
    });
  }

  private invalidate(c: Chunk) { c.version++; this.dirty.add(c); }

  /** Call with the box returned by carveSphere. */
  markDirty(b: SampleBox): void {
    for (const c of this.chunks.values())
      if ([0, 1, 2].every(a => b.max[a]! >= c.min[a]! - PAD && b.min[a]! <= c.min[a]! + c.cells[a]! + PAD))
        this.invalidate(c);
  }

  /** Hide the region owned by a specimen grid (g.coarseCells). */
  setSkip(skip: { min: Vec3; max: Vec3 } | null): void {
    this.skip = skip;
    for (const c of this.chunks.values()) this.invalidate(c);
  }

  /** Once per frame. Nearest chunks first; repeated edits to a chunk coalesce. */
  update(camera: THREE.Vector3): void {
    for (const slot of this.slots) {
      if (slot.busy || this.dirty.size === 0) continue;
      let best: Chunk | null = null, bestD = Infinity;
      for (const c of this.dirty) {
        const d = [0, 1, 2].reduce((s, a) => s + (this.volume.origin[a]! +
          (c.min[a]! + c.cells[a]! / 2) * this.volume.cell - camera.getComponent(a)) ** 2, 0);
        if (d < bestD) { best = c; bestD = d; }
      }
      if (!best) continue;
      this.dirty.delete(best);
      const chunk = best;
      const local = (v: Vec3) => v.map((n, a) => n - chunk.min[a]! + PAD) as Vec3;
      const job: MeshJob = {
        id: this.nextJob++, key: chunk.key, version: chunk.version,
        block: copyBlock(this.volume, chunk.min, chunk.cells), cells: chunk.cells,
        ...(this.skip ? { skip: { min: local(this.skip.min), max: local(this.skip.max) } } : {}),
      };
      slot.busy = chunk; slot.job = job.id;
      slot.worker.postMessage(job, [job.block.data.buffer as ArrayBuffer]);
    }
  }

  private receive(slot: Slot, r: MeshResult): void {
    if (r.id !== slot.job) return;
    slot.busy = null;
    const chunk = this.chunks.get(r.key)!;
    // A stale result is still newer than what is on screen, so show it: continuous digging
    // must not starve updates. The chunk is already back in the dirty set.
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(r.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(r.normal, 3));
    g.setAttribute('occ', new THREE.BufferAttribute(r.occ, 1));
    g.computeBoundingSphere();
    chunk.mesh.geometry.dispose();
    chunk.mesh.geometry = g;
    chunk.mesh.visible = r.position.length > 0;
    this.onMeshed(r);
  }

  get pending(): number { return this.dirty.size + this.slots.filter(s => s.busy).length; }
  dispose(): void {
    for (const s of this.slots) s.worker.terminate();
    for (const c of this.chunks.values()) c.mesh.geometry.dispose();
    this.group.removeFromParent();
  }
}
