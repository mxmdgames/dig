/** Marching cubes + density-derived occlusion. Pure functions: runs in a worker or in tests. */
import { edgeTable, triTable } from 'three/addons/objects/MarchingCubes.js';
import { Vec3, Volume, index } from './volume';

export const PAD = 3; // extra samples around a chunk, for normals and occlusion

export interface MeshJob {
  id: number;
  key: string;
  version: number;
  block: Volume;                    // chunk samples plus PAD on every side
  cells: Vec3;                      // cells to mesh (not counting PAD)
  skip?: { min: Vec3; max: Vec3 };  // block-local cells to omit [min,max)
}
export interface MeshResult {
  id: number; key: string; version: number;
  position: Float32Array; normal: Float32Array; occ: Float32Array; // occ: 0 buried .. 1 open
}

const CORNERS: Vec3[] = [[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]];
const EDGES: [number, number][] = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];

export function copyBlock(v: Volume, min: Vec3, cells: Vec3): Volume {
  const dims = cells.map(c => c + 1 + PAD * 2) as Vec3;
  const origin = min.map((m, a) => v.origin[a]! + (m - PAD) * v.cell) as Vec3;
  const out: Volume = { dims, cell: v.cell, origin, data: new Float32Array(dims[0] * dims[1] * dims[2]) };
  const clamp = (i: number, a: number) => Math.min(Math.max(i, 0), v.dims[a]! - 1);
  for (let z = 0; z < dims[2]; z++)
    for (let y = 0; y < dims[1]; y++)
      for (let x = 0; x < dims[0]; x++)
        out.data[index(out, x, y, z)] =
          v.data[index(v, clamp(min[0] + x - PAD, 0), clamp(min[1] + y - PAD, 1), clamp(min[2] + z - PAD, 2))]!;
  return out;
}

export function meshBlock(job: MeshJob): MeshResult {
  const b = job.block, d = b.data;
  const pos: number[] = [], nor: number[] = [], occ: number[] = [];
  const at = (x: number, y: number, z: number) => d[index(b,
    Math.min(Math.max(x, 0), b.dims[0] - 1),
    Math.min(Math.max(y, 0), b.dims[1] - 1),
    Math.min(Math.max(z, 0), b.dims[2] - 1))]!;

  // Cosine-weighted-ish directions; mostly upward, matching open sky.
  const DIRS: Vec3[] = [[0,1,0],[.7,.7,0],[-.7,.7,0],[0,.7,.7],[0,.7,-.7],[1,0,0],[-1,0,0],[0,0,1],[0,0,-1]];
  const occlusion = (p: Vec3, n: Vec3): number => {
    let open = 0, total = 0;
    for (const dir of DIRS) {
      const w = dir[0] * n[0] + dir[1] * n[1] + dir[2] * n[2];
      if (w <= 0.05) continue;
      total += w;
      let vis = 1;
      for (let s = 0.75; s <= PAD - 0.25; s += 0.75)
        if (at(Math.round(p[0] + (n[0] * 0.6 + dir[0] * s)),
               Math.round(p[1] + (n[1] * 0.6 + dir[1] * s)),
               Math.round(p[2] + (n[2] * 0.6 + dir[2] * s))) < 0) { vis = 0; break; }
      open += w * vis;
    }
    return total > 0 ? open / total : 1;
  };

  const emit = (p: Vec3) => { // p in block sample coordinates
    const r = p.map(Math.round) as Vec3;
    const i = p.map(Math.floor) as Vec3;
    const f = [p[0] - i[0], p[1] - i[1], p[2] - i[2]];
    const n: Vec3 = [0, 0, 0];
    // gradient of the trilinear field, central differences at the 8 surrounding samples
    for (let c = 0; c < 8; c++) {
      const o = CORNERS[c]!;
      const w = (o[0] ? f[0]! : 1 - f[0]!) * (o[1] ? f[1]! : 1 - f[1]!) * (o[2] ? f[2]! : 1 - f[2]!);
      if (w === 0) continue;
      const x = i[0] + o[0], y = i[1] + o[1], z = i[2] + o[2];
      n[0] += w * (at(x + 1, y, z) - at(x - 1, y, z));
      n[1] += w * (at(x, y + 1, z) - at(x, y - 1, z));
      n[2] += w * (at(x, y, z + 1) - at(x, y, z - 1));
    }
    const len = Math.hypot(...n);
    const unit: Vec3 = len > 1e-9 ? [n[0] / len, n[1] / len, n[2] / len] : [0, 1, 0];
    pos.push(b.origin[0] + p[0] * b.cell, b.origin[1] + p[1] * b.cell, b.origin[2] + p[2] * b.cell);
    nor.push(...unit);
    occ.push(occlusion(len > 1e-9 ? p : r, unit));
  };

  const vals = new Array<number>(8);
  const verts: Vec3[] = new Array<Vec3>(12);
  const sk = job.skip;
  for (let z = PAD; z < PAD + job.cells[2]; z++)
    for (let y = PAD; y < PAD + job.cells[1]; y++)
      for (let x = PAD; x < PAD + job.cells[0]; x++) {
        if (sk && x >= sk.min[0] && x < sk.max[0] && y >= sk.min[1] && y < sk.max[1] &&
            z >= sk.min[2] && z < sk.max[2]) continue;
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const o = CORNERS[c]!;
          vals[c] = d[index(b, x + o[0], y + o[1], z + o[2])]!;
          if (vals[c]! < 0) mask |= 1 << c;
        }
        const edges = edgeTable[mask]!;
        if (!edges) continue;
        for (let e = 0; e < 12; e++) {
          if (!(edges & (1 << e))) continue;
          const [i0, i1] = EDGES[e]!, a = CORNERS[i0]!, c = CORNERS[i1]!;
          const t = vals[i0]! / (vals[i0]! - vals[i1]!);
          verts[e] = [x + a[0] + (c[0] - a[0]) * t, y + a[1] + (c[1] - a[1]) * t, z + a[2] + (c[2] - a[2]) * t];
        }
        for (let k = mask * 16; triTable[k]! !== -1; k += 3) {
          emit(verts[triTable[k]!]!); emit(verts[triTable[k + 2]!]!); emit(verts[triTable[k + 1]!]!);
        }
      }
  return {
    id: job.id, key: job.key, version: job.version,
    position: new Float32Array(pos), normal: new Float32Array(nor), occ: new Float32Array(occ),
  };
}
