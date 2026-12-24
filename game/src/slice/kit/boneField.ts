/** (b) Per-bone signed distance field: exposure %, damage, tool limiting. */
import * as THREE from 'three';
import { Volume, Vec3, makeVolume, index, sample } from './volume';

/** OFFLINE (asset build). Brute force; geometry must be watertight and in metres. */
export function bakeBoneSDF(geo: THREE.BufferGeometry, cell = 0.01, pad = 0.05): Volume {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.getAttribute('position');
  const tris: THREE.Triangle[] = [];
  for (let i = 0; i < p.count; i += 3)
    tris.push(new THREE.Triangle(
      new THREE.Vector3().fromBufferAttribute(p, i),
      new THREE.Vector3().fromBufferAttribute(p, i + 1),
      new THREE.Vector3().fromBufferAttribute(p, i + 2)));
  const bb = new THREE.Box3().setFromBufferAttribute(p as THREE.BufferAttribute).expandByScalar(pad);
  const size = bb.getSize(new THREE.Vector3());
  const dims: Vec3 = [size.x, size.y, size.z].map(s => Math.ceil(s / cell) + 1) as Vec3;
  const vol = makeVolume(dims, cell, [bb.min.x, bb.min.y, bb.min.z]);
  const q = new THREE.Vector3(), c = new THREE.Vector3(), hit = new THREE.Vector3();
  // three slightly skewed rays; majority vote survives grazing hits on edges
  const rays = [[1, 0.0131, 0.0072], [0.0093, 1, 0.0117], [0.0081, 0.0137, 1]]
    .map(d => new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(...d as Vec3).normalize()));
  for (let z = 0; z < dims[2]; z++)
    for (let y = 0; y < dims[1]; y++)
      for (let x = 0; x < dims[0]; x++) {
        q.set(vol.origin[0] + x * cell, vol.origin[1] + y * cell, vol.origin[2] + z * cell);
        let best = Infinity;
        for (const t of tris) best = Math.min(best, t.closestPointToPoint(q, c).distanceToSquared(q));
        let inside = 0;
        for (const ray of rays) {
          ray.origin.copy(q);
          let n = 0;
          for (const t of tris) if (ray.intersectTriangle(t.a, t.b, t.c, false, hit)) n++;
          inside += n & 1;
        }
        vol.data[index(vol, x, y, z)] = (inside >= 2 ? -1 : 1) * Math.sqrt(best);
      }
  return vol;
}

export interface SurfacePoint { p: THREE.Vector3; n: THREE.Vector3; damage: number }

/** OFFLINE or at load: area-uniform, deterministic surface samples (bone local space). */
export function sampleSurface(geo: THREE.BufferGeometry, count = 600): SurfacePoint[] {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.getAttribute('position');
  const tri = new THREE.Triangle();
  const load = (i: number) => {
    tri.a.fromBufferAttribute(pos, i); tri.b.fromBufferAttribute(pos, i + 1); tri.c.fromBufferAttribute(pos, i + 2);
    return tri;
  };
  let total = 0;
  for (let i = 0; i < pos.count; i += 3) total += load(i).getArea();
  const out: SurfacePoint[] = [];
  let acc = 0, k = 0;
  for (let i = 0; i < pos.count; i += 3) {
    acc += load(i).getArea();
    while (k < count && ((k + 0.5) / count) * total <= acc) {
      const r1 = Math.sqrt((k * 0.7548776662 + 0.5) % 1), r2 = (k * 0.5698402909 + 0.5) % 1;
      const p = new THREE.Vector3()
        .addScaledVector(tri.a, 1 - r1).addScaledVector(tri.b, r1 * (1 - r2)).addScaledVector(tri.c, r1 * r2);
      out.push({ p, n: tri.getNormal(new THREE.Vector3()), damage: 0 });
      k++;
    }
  }
  return out;
}

export interface ToolSpec {
  radius: number;      // m
  aggression: number;  // damage per second at full force: brush 0, air scribe ~0.2, pick ~1
  penetration: number; // how far the tip may sink past the bone surface, m
}

export class BoneProbe {
  private inv: THREE.Matrix4;
  private scale: number;
  private tmp = new THREE.Vector3();
  /** `matrixWorld` must have uniform scale. Bones do not move while in the ground. */
  constructor(readonly sdf: Volume, readonly points: SurfacePoint[], readonly matrixWorld: THREE.Matrix4) {
    this.inv = matrixWorld.clone().invert();
    this.scale = matrixWorld.getMaxScaleOnAxis();
  }

  /** Signed distance in world metres. Outside the baked box it is a safe estimate. */
  distance(world: THREE.Vector3): number {
    const l = this.tmp.copy(world).applyMatrix4(this.inv);
    const { origin: o, dims, cell } = this.sdf;
    const cx = Math.min(Math.max(l.x, o[0]), o[0] + (dims[0] - 1) * cell);
    const cy = Math.min(Math.max(l.y, o[1]), o[1] + (dims[1] - 1) * cell);
    const cz = Math.min(Math.max(l.z, o[2]), o[2] + (dims[2] - 1) * cell);
    return (sample(this.sdf, cx, cy, cz) + Math.hypot(l.x - cx, l.y - cy, l.z - cz)) * this.scale;
  }

  /** Area fraction with air just outside it. `matrixAt` returns density (>0 = air). */
  exposure(matrixAt: (x: number, y: number, z: number) => number, offset = 0.02): number {
    const w = new THREE.Vector3(), n = new THREE.Vector3();
    let open = 0;
    for (const s of this.points) {
      n.copy(s.n).transformDirection(this.matrixWorld);
      w.copy(s.p).applyMatrix4(this.matrixWorld).addScaledVector(n, offset);
      if (matrixAt(w.x, w.y, w.z) > 0) open++;
    }
    return this.points.length ? open / this.points.length : 0;
  }

  /** Stops the tool tip from tunnelling through bone. Returns a corrected tip-sphere centre. */
  limit(center: THREE.Vector3, tool: ToolSpec, out = new THREE.Vector3()): THREE.Vector3 {
    out.copy(center);
    const e = this.sdf.cell * this.scale, q = new THREE.Vector3(), g = new THREE.Vector3();
    for (let i = 0; i < 4; i++) {
      const push = tool.radius - tool.penetration - this.distance(out);
      if (push <= 1e-4) break;
      for (const a of ['x', 'y', 'z'] as const) {
        q.copy(out); q[a] += e; const hi = this.distance(q);
        q[a] -= 2 * e; g[a] = hi - this.distance(q);
      }
      if (g.lengthSq() < 1e-12) break;
      out.addScaledVector(g.normalize(), push);
    }
    return out;
  }

  /** Damage surface points under the tool. `force` 0..1. Returns total damage added. */
  applyDamage(center: THREE.Vector3, tool: ToolSpec, force: number, dt: number): number {
    if (tool.aggression === 0 || this.distance(center) > tool.radius) return 0;
    const w = new THREE.Vector3();
    let added = 0;
    for (const s of this.points) {
      const d = w.copy(s.p).applyMatrix4(this.matrixWorld).distanceTo(center);
      if (d >= tool.radius) continue;
      const hit = Math.min(1 - s.damage, tool.aggression * force * force * (1 - d / tool.radius) * dt);
      s.damage += hit; added += hit;
    }
    return added;
  }

  integrity(): number {
    return 1 - this.points.reduce((a, s) => a + s.damage, 0) / Math.max(1, this.points.length);
  }
}
