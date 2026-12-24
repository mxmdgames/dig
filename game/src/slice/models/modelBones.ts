// Adapter: models-overhaul T. rex bones -> slice BoneProbe inputs.
//
// The slice's kit bakeBoneSDF needs ONE watertight geometry per bone.
// The models-overhaul builders (vendored verbatim in this folder) return
// a THREE.Group of interpenetrating closed parts (extrusions, lathes,
// tubes, spheres) merged per material slot — true to the fossil, but not
// a single closed manifold:
//   - open ends (the rib is an uncapped TubeGeometry; the skull's crown
//     ridge tube is open too),
//   - duplicated seam vertices (extrude/lathe construction),
//   - overlapping solids (teeth rooted in the skull, fenestra dishes
//     sunk into the skull wall, vertebra arch/spine/processes fused
//     through the centrum). Overlap breaks bakeBoneSDF's ray-parity
//     sign in the overlap pockets: a point inside two solids counts an
//     even number of crossings and reads as OUTSIDE.
//
// This adapter makes the bone watertight WITHOUT touching the vendored
// model code or the kit:
//   1. merge all parts into one geometry (position/normal/uv/color),
//   2. weld vertices by position (averaging normals/colors) so part
//      seams become real topology,
//   3. cap every boundary loop with a centroid fan (closes tube ends
//      and any residual slits),
//   4. bake the SDF from a vertex-cluster-decimated proxy when the
//      full geometry is heavy (the SDF grid is 1-3 cm; sub-cell detail
//      cannot change the field, and bake cost is cells x triangles),
//   5. repair the baked field's SIGN by flood fill: cells within
//      0.87*cell of the surface form a leak-proof barrier (a surface
//      crossing a cell passes within half a space diagonal of its
//      centre); free cells unreachable from the grid border are
//      interior. Barrier-band cells keep the bake's own sign, so the
//      zero crossing stays where bakeBoneSDF put it. Unsigned
//      distances are untouched; only the sign of interior free cells
//      (the overlap pockets) changes. This restores exactly the
//      contract BoneProbe assumes: negative inside, positive outside,
//      for the UNION of the parts.
//
// The full-detail repaired geometry (step 3) is what the slice renders
// and what sampleSurface samples; the proxy is only ever fed to
// bakeBoneSDF.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { buildBone as buildModelBone } from "./tyrannosaurus-rex";
import { SLOTS } from "./materials";
import { hashSeed, mulberry32 } from "./util";
import type { Volume } from "../kit/volume";
import type { SliceBoneDef } from "../bones";

export interface ModelBoneStats {
  parts: number;
  trisModel: number;      // triangles in the merged model geometry
  trisRepaired: number;   // after weld + boundary caps
  boundaryBefore: number; // open edges before capping
  boundaryAfter: number;  // open edges after capping (0 = closed)
  loopsCapped: number;
  loopsFailed: number;
  nonManifoldEdges: number; // edges shared by >2 triangles (part fusions)
  trisProxy: number;      // triangles fed to bakeBoneSDF
  proxyCluster: number;   // cluster size (m) when a proxy was built, else 0
}

interface BuildResult {
  geometry: THREE.BufferGeometry;
  sdfGeometry: THREE.BufferGeometry;
  stats: ModelBoneStats;
}

const WELD_TOL = 1e-4; // m — model seam duplicates agree well under this
const PROXY_MIN_TRIS = 900; // below this, bake the repaired geometry itself

/** Run the vendored upstream builder exactly as its assembler does. */
function buildModelGroup(def: SliceBoneDef): THREE.Group {
  // The upstream builders read only id / type / sizeM from the record.
  const record = {
    id: def.id, name: def.name, type: def.type, sizeM: def.sizeM,
    relativeSize: 1, fragility: def.fragility,
    offset: { x: 0, y: 0, z: 0 }, euler: { x: 0, y: 0, z: 0 },
  };
  const ctx = { slots: SLOTS, rng: mulberry32(hashSeed(def.id)) };
  return buildModelBone(record, ctx) as THREE.Group;
}

/** Normalise one part geometry to position/normal/uv/color, non-indexed. */
function normalisePart(src: THREE.BufferGeometry, matrix: THREE.Matrix4): THREE.BufferGeometry {
  const g = (src.index ? src.toNonIndexed() : src.clone()) as THREE.BufferGeometry;
  g.applyMatrix4(matrix);
  const count = g.getAttribute("position").count;
  if (!g.getAttribute("uv")) {
    g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  if (!g.getAttribute("color")) {
    const ones = new Float32Array(count * 3).fill(1);
    g.setAttribute("color", new THREE.BufferAttribute(ones, 3));
  }
  for (const name of Object.keys(g.attributes)) {
    if (!["position", "normal", "uv", "color"].includes(name)) g.deleteAttribute(name);
  }
  g.clearGroups();
  return g;
}

function mergeParts(group: THREE.Group): { merged: THREE.BufferGeometry; parts: number } {
  group.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) parts.push(normalisePart(mesh.geometry as THREE.BufferGeometry, mesh.matrixWorld));
  });
  const merged = mergeGeometries(parts, false);
  if (!merged) throw new Error("modelBones: mergeGeometries failed (attribute mismatch)");
  return { merged, parts: parts.length };
}

/**
 * Weld vertices whose positions agree within `tol`, averaging position,
 * normal, uv and color. Turns construction seams (extrude cap/wall
 * splits, lathe wrap) into shared topology.
 */
function weldByPosition(geo: THREE.BufferGeometry, tol: number): THREE.BufferGeometry {
  const pos = geo.getAttribute("position");
  const nor = geo.getAttribute("normal");
  const uv = geo.getAttribute("uv");
  const col = geo.getAttribute("color");
  const repOf = new Int32Array(pos.count);
  const reps: number[] = []; // representative source indices
  const sums = new Map<string, { rep: number; n: number; p: number[]; no: number[]; u: number[]; c: number[] }>();
  const keyOf = (i: number) =>
    `${Math.round(pos.getX(i) / tol)},${Math.round(pos.getY(i) / tol)},${Math.round(pos.getZ(i) / tol)}`;
  for (let i = 0; i < pos.count; i++) {
    const k = keyOf(i);
    let s = sums.get(k);
    if (!s) {
      s = { rep: reps.length, n: 0, p: [0, 0, 0], no: [0, 0, 0], u: [0, 0], c: [0, 0, 0] };
      sums.set(k, s);
      reps.push(i);
    }
    s.n++;
    s.p[0] += pos.getX(i); s.p[1] += pos.getY(i); s.p[2] += pos.getZ(i);
    s.no[0] += nor.getX(i); s.no[1] += nor.getY(i); s.no[2] += nor.getZ(i);
    s.u[0] += uv.getX(i); s.u[1] += uv.getY(i);
    s.c[0] += col.getX(i); s.c[1] += col.getY(i); s.c[2] += col.getZ(i);
    repOf[i] = s.rep;
  }
  const n = reps.length;
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3);
  const U = new Float32Array(n * 2), C = new Float32Array(n * 3);
  for (const s of sums.values()) {
    const r = s.rep, inv = 1 / s.n;
    P.set([s.p[0] * inv, s.p[1] * inv, s.p[2] * inv], r * 3);
    const nl = Math.hypot(s.no[0], s.no[1], s.no[2]) || 1;
    N.set([s.no[0] / nl, s.no[1] / nl, s.no[2] / nl], r * 3);
    U.set([s.u[0] * inv, s.u[1] * inv], r * 2);
    C.set([s.c[0] * inv, s.c[1] * inv, s.c[2] * inv], r * 3);
  }
  const idx = new Uint32Array(pos.count);
  for (let i = 0; i < pos.count; i++) idx[i] = repOf[i]!;
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(P, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(N, 3));
  out.setAttribute("uv", new THREE.BufferAttribute(U, 2));
  out.setAttribute("color", new THREE.BufferAttribute(C, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

interface EdgeInfo { count: number; from: number; to: number }

function edgeMap(geo: THREE.BufferGeometry): Map<string, EdgeInfo> {
  const idx = geo.getIndex()!;
  const edges = new Map<string, EdgeInfo>();
  const add = (a: number, b: number) => {
    const k = a < b ? `${a}_${b}` : `${b}_${a}`;
    const e = edges.get(k);
    if (e) e.count++;
    else edges.set(k, { count: 1, from: a, to: b });
  };
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2);
    add(a, b); add(b, c); add(c, a);
  }
  return edges;
}

/**
 * Cap every boundary loop with a fan around the loop centroid. The fan
 * winds opposite to the boundary edge's direction in its sole triangle,
 * which keeps the closed surface consistently oriented.
 */
function capBoundaryLoops(geo: THREE.BufferGeometry): {
  geometry: THREE.BufferGeometry; capped: number; failed: number; before: number; after: number;
} {
  const edges = edgeMap(geo);
  const boundary: EdgeInfo[] = [];
  for (const e of edges.values()) if (e.count === 1) boundary.push(e);
  const before = boundary.length;
  if (!before) return { geometry: geo, capped: 0, failed: 0, before: 0, after: 0 };

  // directed adjacency: from -> edges
  const outgoing = new Map<number, EdgeInfo[]>();
  for (const e of boundary) {
    const list = outgoing.get(e.from) ?? [];
    list.push(e);
    outgoing.set(e.from, list);
  }
  const used = new Set<EdgeInfo>();
  const loops: number[][] = [];
  let failed = 0;
  for (const start of boundary) {
    if (used.has(start)) continue;
    const loop = [start.from];
    let cur: EdgeInfo | undefined = start;
    let ok = true;
    while (cur) {
      used.add(cur);
      loop.push(cur.to);
      if (cur.to === loop[0]) { cur = undefined; break; }
      const nexts: EdgeInfo[] = (outgoing.get(cur.to) ?? []).filter((e) => !used.has(e));
      if (nexts.length !== 1) { ok = false; cur = undefined; break; }
      cur = nexts[0];
    }
    if (ok && loop.length >= 4) loops.push(loop.slice(0, -1));
    else failed++;
  }

  const pos = geo.getAttribute("position");
  const nor = geo.getAttribute("normal");
  const uvA = geo.getAttribute("uv");
  const col = geo.getAttribute("color");
  const extraP: number[] = [], extraN: number[] = [], extraU: number[] = [], extraC: number[] = [];
  const idx = Array.from(geo.getIndex()!.array as Uint32Array);
  let vertCount = pos.count;
  const v = new THREE.Vector3();
  for (const loop of loops) {
    const c = new THREE.Vector3(), cn = new THREE.Vector3(), cu = new THREE.Vector2(), cc = new THREE.Vector3();
    for (const vi of loop) {
      c.add(v.fromBufferAttribute(pos, vi));
      cn.add(v.fromBufferAttribute(nor, vi));
      cu.x += uvA.getX(vi); cu.y += uvA.getY(vi);
      cc.x += col.getX(vi); cc.y += col.getY(vi); cc.z += col.getZ(vi);
    }
    const inv = 1 / loop.length;
    c.multiplyScalar(inv); cn.normalize();
    extraP.push(c.x, c.y, c.z); extraN.push(cn.x, cn.y, cn.z);
    extraU.push(cu.x * inv, cu.y * inv); extraC.push(cc.x * inv, cc.y * inv, cc.z * inv);
    const centroid = vertCount++;
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i]!, b = loop[(i + 1) % loop.length]!;
      idx.push(b, a, centroid); // reversed vs the boundary edge direction
    }
  }
  const P = new Float32Array(pos.count * 3 + extraP.length);
  P.set(pos.array as Float32Array, 0); P.set(extraP, pos.count * 3);
  const N = new Float32Array(nor.count * 3 + extraN.length);
  N.set(nor.array as Float32Array, 0); N.set(extraN, nor.count * 3);
  const U = new Float32Array(uvA.count * 2 + extraU.length);
  U.set(uvA.array as Float32Array, 0); U.set(extraU, uvA.count * 2);
  const C = new Float32Array(col.count * 3 + extraC.length);
  C.set(col.array as Float32Array, 0); C.set(extraC, col.count * 3);
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(P, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(N, 3));
  out.setAttribute("uv", new THREE.BufferAttribute(U, 2));
  out.setAttribute("color", new THREE.BufferAttribute(C, 3));
  out.setIndex(idx);
  const after = Array.from(edgeMap(out).values()).filter((e) => e.count === 1).length;
  return { geometry: out, capped: loops.length, failed, before, after };
}

/**
 * Vertex-cluster decimation for the SDF proxy: vertices falling in the
 * same `cluster`-sized cell collapse to their centroid. Positions only —
 * bakeBoneSDF reads nothing else. Degenerate and duplicate triangles are
 * dropped. The result is not manifold and does not need to be: the sign
 * is repaired by flood fill after the bake.
 */
function decimateForSdf(geo: THREE.BufferGeometry, cluster: number): THREE.BufferGeometry {
  const pos = geo.getAttribute("position");
  const idx = geo.getIndex()!;
  const min = new THREE.Vector3(Infinity, Infinity, Infinity);
  for (let i = 0; i < pos.count; i++) {
    min.x = Math.min(min.x, pos.getX(i)); min.y = Math.min(min.y, pos.getY(i)); min.z = Math.min(min.z, pos.getZ(i));
  }
  const clusters = new Map<string, { n: number; p: number[]; id: number }>();
  const clusterOf = new Int32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const k = `${Math.floor((pos.getX(i) - min.x) / cluster)},${Math.floor((pos.getY(i) - min.y) / cluster)},${Math.floor((pos.getZ(i) - min.z) / cluster)}`;
    let c = clusters.get(k);
    if (!c) { c = { n: 0, p: [0, 0, 0], id: clusters.size }; clusters.set(k, c); }
    c.n++; c.p[0] += pos.getX(i); c.p[1] += pos.getY(i); c.p[2] += pos.getZ(i);
    clusterOf[i] = c.id;
  }
  const centroids = new Float32Array(clusters.size * 3);
  for (const c of clusters.values()) {
    centroids[c.id * 3] = c.p[0] / c.n; centroids[c.id * 3 + 1] = c.p[1] / c.n; centroids[c.id * 3 + 2] = c.p[2] / c.n;
  }
  const seen = new Set<string>();
  const tris: number[] = [];
  for (let i = 0; i < idx.count; i += 3) {
    const a = clusterOf[idx.getX(i)]!, b = clusterOf[idx.getX(i + 1)]!, c = clusterOf[idx.getX(i + 2)]!;
    if (a === b || b === c || a === c) continue;
    const key = [a, b, c].sort((x, y) => x - y).join("_");
    if (seen.has(key)) continue;
    seen.add(key);
    tris.push(a, b, c);
  }
  const P = new Float32Array(tris.length * 3);
  for (let i = 0; i < tris.length; i++) {
    P[i * 3] = centroids[tris[i]! * 3]!; P[i * 3 + 1] = centroids[tris[i]! * 3 + 1]!; P[i * 3 + 2] = centroids[tris[i]! * 3 + 2]!;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(P, 3));
  return out;
}

/**
 * Build the repaired full-detail geometry + the SDF proxy for one bone.
 * `sdfCell` is the cell bones.ts will bake at; the proxy clusters at
 * half a cell so decimation error stays under the field's resolution.
 */
export function buildModelBoneGeometry(def: SliceBoneDef, sdfCell: number): BuildResult {
  const group = buildModelGroup(def);
  const { merged, parts } = mergeParts(group);
  const trisModel = merged.getAttribute("position").count / 3;
  const welded = weldByPosition(merged, WELD_TOL);
  const nonManifoldEdges = Array.from(edgeMap(welded).values()).filter((e) => e.count > 2).length;
  const cap = capBoundaryLoops(welded);
  const geometry = cap.geometry;
  geometry.computeBoundingSphere();
  const trisRepaired = geometry.getIndex()!.count / 3;

  let sdfGeometry = geometry;
  let proxyCluster = 0;
  if (trisRepaired > PROXY_MIN_TRIS) {
    proxyCluster = sdfCell * 0.5;
    sdfGeometry = decimateForSdf(geometry, proxyCluster);
  }
  return {
    geometry,
    sdfGeometry,
    stats: {
      parts, trisModel, trisRepaired,
      boundaryBefore: cap.before, boundaryAfter: cap.after,
      loopsCapped: cap.capped, loopsFailed: cap.failed,
      nonManifoldEdges,
      trisProxy: sdfGeometry.getIndex()
        ? sdfGeometry.getIndex()!.count / 3
        : sdfGeometry.getAttribute("position").count / 3,
      proxyCluster,
    },
  };
}

/**
 * Repair the sign of a baked bone SDF (see header). Mutates `vol.data`
 * in place; returns the number of cells whose sign flipped.
 *
 * Three cell classes:
 *  - free cells (|d| > 0.87*cell) reached by the border flood: outside,
 *    sign forced positive;
 *  - free cells the flood cannot reach: interior (incl. the overlap
 *    pockets parity got wrong), sign forced negative;
 *  - barrier cells (|d| <= 0.87*cell, the surface band): sign KEPT from
 *    bakeBoneSDF. Parity is reliable at the outer surface, and keeping
 *    it leaves the field's zero crossing exactly where the bake put
 *    it — forcing the band negative (an earlier version of this repair)
 *    inflated the bone by up to a cell in the probe's eyes.
 */
export function repairSdfSign(vol: Volume): number {
  const [nx, ny, nz] = vol.dims;
  const data = vol.data;
  const barrier = vol.cell * 0.87;
  const total = nx * ny * nz;
  const outside = new Uint8Array(total);
  const stack: number[] = [];
  const push = (i: number) => {
    if (!outside[i] && Math.abs(data[i]!) > barrier) { outside[i] = 1; stack.push(i); }
  };
  // seed: every border cell (border is >= pad away from the surface, so
  // border cells are never barrier cells — see header)
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        if (x !== 0 && y !== 0 && z !== 0 && x !== nx - 1 && y !== ny - 1 && z !== nz - 1) continue;
        push(x + nx * (y + ny * z));
      }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % nx, y = Math.floor(i / nx) % ny, z = Math.floor(i / (nx * ny));
    if (x > 0) push(i - 1);
    if (x < nx - 1) push(i + 1);
    if (y > 0) push(i - nx);
    if (y < ny - 1) push(i + nx);
    if (z > 0) push(i - nx * ny);
    if (z < nz - 1) push(i + nx * ny);
  }
  let flipped = 0;
  for (let i = 0; i < total; i++) {
    const d = data[i]!;
    if (d === 0 || Math.abs(d) <= barrier) continue; // band: keep bake sign
    const want = outside[i] ? Math.abs(d) : -Math.abs(d);
    if (want !== d) { data[i] = want; flipped++; }
  }
  return flipped;
}
