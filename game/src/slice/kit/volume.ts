/** Sampled density field. Units: metres. CONVENTION: d < 0 is rock, d > 0 is air. */
export type Vec3 = [number, number, number];

export interface Volume {
  dims: Vec3;            // sample counts per axis (cells + 1)
  cell: number;          // sample spacing, m
  origin: Vec3;          // world position of sample (0,0,0)
  data: Float32Array;    // x-fastest
}

export function makeVolume(dims: Vec3, cell: number, origin: Vec3): Volume {
  return { dims, cell, origin, data: new Float32Array(dims[0] * dims[1] * dims[2]) };
}

export const index = (v: Volume, x: number, y: number, z: number): number =>
  x + v.dims[0] * (y + v.dims[1] * z);

/** Trilinear sample at a world position, clamped to the volume. */
export function sample(v: Volume, px: number, py: number, pz: number): number {
  const c = (p: number, a: 0 | 1 | 2) =>
    Math.min(Math.max((p - v.origin[a]) / v.cell, 0), v.dims[a] - 1);
  const gx = c(px, 0), gy = c(py, 1), gz = c(pz, 2);
  const x = Math.min(Math.floor(gx), v.dims[0] - 2);
  const y = Math.min(Math.floor(gy), v.dims[1] - 2);
  const z = Math.min(Math.floor(gz), v.dims[2] - 2);
  const fx = gx - x, fy = gy - y, fz = gz - z;
  const d = v.data, nx = v.dims[0], nxy = nx * v.dims[1];
  const i = index(v, x, y, z);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  return lerp(
    lerp(lerp(d[i]!, d[i + 1]!, fx), lerp(d[i + nx]!, d[i + nx + 1]!, fx), fy),
    lerp(lerp(d[i + nxy]!, d[i + nxy + 1]!, fx), lerp(d[i + nxy + nx]!, d[i + nxy + nx + 1]!, fx), fy),
    fz);
}

export interface SampleBox { min: Vec3; max: Vec3 } // inclusive sample indices

/**
 * Smooth subtraction of a sphere (the tool tip). Returns the touched sample box, or null.
 * `rate` 0..1 is how much of the cut happens this tick (rate-limited digging).
 * `weight` lets the caller protect or feather samples.
 */
export function carveSphere(
  v: Volume, c: Vec3, radius: number, rate: number,
  weight: (x: number, y: number, z: number) => number = () => 1,
): SampleBox | null {
  const k = Math.min(v.cell, radius * 0.5); // blend width; never wider than the tool warrants
  const min: Vec3 = [0, 0, 0], max: Vec3 = [0, 0, 0];
  for (let a = 0; a < 3; a++) {
    min[a] = Math.max(0, Math.ceil((c[a]! - radius - k - v.origin[a]!) / v.cell));
    max[a] = Math.min(v.dims[a]! - 1, Math.floor((c[a]! + radius + k - v.origin[a]!) / v.cell));
    if (min[a]! > max[a]!) return null;
  }
  let changed = false;
  for (let z = min[2]; z <= max[2]; z++)
    for (let y = min[1]; y <= max[1]; y++)
      for (let x = min[0]; x <= max[0]; x++) {
        const wx = v.origin[0] + x * v.cell, wy = v.origin[1] + y * v.cell, wz = v.origin[2] + z * v.cell;
        const cut = radius - Math.hypot(wx - c[0], wy - c[1], wz - c[2]); // >0 inside tool
        const i = index(v, x, y, z), old = v.data[i]!;
        const h = Math.max(k - Math.abs(old - cut), 0) / k;
        const target = Math.max(old, cut) + h * h * k * 0.25;
        // the smoothing term must not add material removal far from the tool
        if (cut <= -k || target <= old) continue;
        const next = old + (target - old) * rate * weight(wx, wy, wz);
        if (next !== old) { v.data[i] = next; changed = true; }
      }
  return changed ? { min, max } : null;
}
