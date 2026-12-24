/** (a) Bounded fine grid around a specimen, blended into the coarse field. */
import { Volume, Vec3, makeVolume, index, sample, carveSphere, SampleBox } from './volume';

export interface Box { min: Vec3; max: Vec3 } // world space

export interface SpecimenGrid {
  fine: Volume;
  box: Box;                                  // snapped to coarse sample planes
  coarseCells: { min: Vec3; max: Vec3 };     // coarse cells the coarse mesher must SKIP [min,max)
}

export function createSpecimenGrid(coarse: Volume, wanted: Box, subdiv = 32): SpecimenGrid {
  const cmin: Vec3 = [0, 0, 0], cmax: Vec3 = [0, 0, 0];
  for (let a = 0; a < 3; a++) {
    cmin[a] = Math.max(0, Math.floor((wanted.min[a]! - coarse.origin[a]!) / coarse.cell));
    cmax[a] = Math.min(coarse.dims[a]! - 1, Math.ceil((wanted.max[a]! - coarse.origin[a]!) / coarse.cell));
    if (cmax[a]! <= cmin[a]!) throw new Error('specimen box is outside the dig volume');
  }
  const cell = coarse.cell / subdiv;          // 0.5 m / 32 = 1.56 cm
  const at = (c: Vec3): Vec3 => [0, 1, 2].map(a => coarse.origin[a]! + c[a]! * coarse.cell) as Vec3;
  const dims = [0, 1, 2].map(a => (cmax[a]! - cmin[a]!) * subdiv + 1) as Vec3;
  const fine = makeVolume(dims, cell, at(cmin));
  for (let z = 0; z < dims[2]; z++)
    for (let y = 0; y < dims[1]; y++)
      for (let x = 0; x < dims[0]; x++)
        fine.data[index(fine, x, y, z)] =
          sample(coarse, fine.origin[0] + x * cell, fine.origin[1] + y * cell, fine.origin[2] + z * cell);
  return { fine, box: { min: at(cmin), max: at(cmax) }, coarseCells: { min: cmin, max: cmax } };
}

/** 0 on the box faces, 1 once `margin` metres inside: feathers fine edits and detail into coarse. */
export function interiorWeight(box: Box, margin: number, x: number, y: number, z: number): number {
  const p = [x, y, z];
  let d = Infinity;
  for (let a = 0; a < 3; a++) d = Math.min(d, p[a]! - box.min[a]!, box.max[a]! - p[a]!);
  const t = Math.min(Math.max(d / margin, 0), 1);
  return t * t * (3 - 2 * t);
}

/** Re-impose coarse values on the fine boundary. Call after ANY coarse edit touching the box. */
export function syncBoundary(g: SpecimenGrid, coarse: Volume): void {
  const { fine } = g, [nx, ny, nz] = fine.dims;
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++) {
      const face = z === 0 || z === nz - 1 || y === 0 || y === ny - 1;
      for (let x = 0; x < nx; x += face ? 1 : nx - 1)
        fine.data[index(fine, x, y, z)] = sample(coarse,
          fine.origin[0] + x * fine.cell, fine.origin[1] + y * fine.cell, fine.origin[2] + z * fine.cell);
    }
}

/** One dig tick. Coarse gets the cut (it owns the box faces); fine gets it feathered. */
export function dig(coarse: Volume, g: SpecimenGrid, c: Vec3, radius: number, rate: number): {
  coarse: SampleBox | null; fine: SampleBox | null;
} {
  // Work well inside the box must not leak into the coarse field (0.5 m cannot resolve it).
  const margin = coarse.cell * 0.25;
  const leaves = [0, 1, 2].some(a => c[a]! - radius < g.box.min[a]! + margin || c[a]! + radius > g.box.max[a]! - margin);
  const coarseBox = leaves ? carveSphere(coarse, c, radius, rate) : null;
  const fineBox = carveSphere(g.fine, c, radius, rate,
    (x, y, z) => interiorWeight(g.box, margin, x, y, z));
  if (coarseBox) syncBoundary(g, coarse);
  return { coarse: coarseBox, fine: fineBox };
}

/**
 * The two meshes trace the shared faces with different curves (straight vs. fine), which
 * leaves hairline-to-cm cracks. Snap fine vertices lying on a face onto the coarse outline.
 * `segments`: xyz pairs from coarse triangle edges lying on the box faces (see faceSegments).
 */
export function stitchToCoarse(positions: Float32Array, segments: Float32Array, box: Box, eps = 1e-4): void {
  const onFaces = (x: number, y: number, z: number) => {
    const p = [x, y, z]; let mask = 0;
    for (let a = 0; a < 3; a++) {
      if (Math.abs(p[a]! - box.min[a]!) < eps) mask |= 1 << (a * 2);
      if (Math.abs(p[a]! - box.max[a]!) < eps) mask |= 2 << (a * 2);
    }
    return mask;
  };
  const segMask: number[] = [];
  for (let s = 0; s < segments.length; s += 6)
    segMask.push(onFaces(segments[s]!, segments[s + 1]!, segments[s + 2]!) &
                 onFaces(segments[s + 3]!, segments[s + 4]!, segments[s + 5]!));
  for (let i = 0; i < positions.length; i += 3) {
    const px = positions[i]!, py = positions[i + 1]!, pz = positions[i + 2]!;
    const mask = onFaces(px, py, pz);
    if (!mask) continue;
    let best = Infinity, bx = px, by = py, bz = pz;
    for (let s = 0, n = 0; s < segments.length; s += 6, n++) {
      if ((segMask[n]! & mask) !== mask) continue; // same face(s) only
      const ax = segments[s]!, ay = segments[s + 1]!, az = segments[s + 2]!;
      const dx = segments[s + 3]! - ax, dy = segments[s + 4]! - ay, dz = segments[s + 5]! - az;
      const len = dx * dx + dy * dy + dz * dz;
      const t = len > 0 ? Math.min(Math.max(((px - ax) * dx + (py - ay) * dy + (pz - az) * dz) / len, 0), 1) : 0;
      const qx = ax + dx * t, qy = ay + dy * t, qz = az + dz * t;
      const d = (px - qx) ** 2 + (py - qy) ** 2 + (pz - qz) ** 2;
      if (d < best) { best = d; bx = qx; by = qy; bz = qz; }
    }
    positions[i] = bx; positions[i + 1] = by; positions[i + 2] = bz;
  }
}

/** Triangle edges of a non-indexed mesh that lie in any face plane of the box. */
export function faceSegments(positions: Float32Array, box: Box, eps = 1e-4): Float32Array {
  const out: number[] = [];
  const planes: [number, number][] = [0, 1, 2].flatMap(a => [[a, box.min[a]!], [a, box.max[a]!]] as [number, number][]);
  for (let t = 0; t < positions.length; t += 9)
    for (let e = 0; e < 3; e++) {
      const a = t + e * 3, b = t + ((e + 1) % 3) * 3;
      const inRect = (i: number) => [0, 1, 2].every(k =>
        positions[i + k]! >= box.min[k]! - eps && positions[i + k]! <= box.max[k]! + eps);
      if (inRect(a) && inRect(b) && planes.some(([k, v]) =>
        Math.abs(positions[a + k]! - v) < eps && Math.abs(positions[b + k]! - v) < eps))
        for (const i of [a, b]) out.push(positions[i]!, positions[i + 1]!, positions[i + 2]!);
    }
  return new Float32Array(out);
}
