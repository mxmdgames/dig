// @ts-nocheck
// VENDORED VERBATIM from mxmdgames/dig models/overhaul @ 8bac430:
// modules/fossil-models/util.js (seeded rng + seed hash used by the
// fossil-models assembler: ctx.rng = mulberry32(hashSeed(bone.id))).
// Only change vs upstream: this header.
// Shared utilities for the fossil-models module: deterministic seeding and
// triangle accounting. No geometry builders live here — each modeler owns
// its model's geometry end to end.

// FNV-1a hash of a string -> uint32 seed. Bone ids seed their own builds so
// every rebuild of the same bone produces identical geometry.
export function hashSeed(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// mulberry32 PRNG: rng() -> [0,1), rng.range(a,b), rng.sign()
export function mulberry32(seed) {
  let a = seed >>> 0;
  const rng = () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.range = (lo, hi) => lo + rng() * (hi - lo);
  rng.sign = () => (rng() < 0.5 ? -1 : 1);
  return rng;
}

// Total rendered triangles under an Object3D (indexed or not).
export function countTriangles(root) {
  let tris = 0;
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    const g = o.geometry;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  return Math.round(tris);
}

// Bounding box size of an Object3D as {x,y,z} in meters.
export function measure(root, THREE) {
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  box.getSize(size);
  return { x: size.x, y: size.y, z: size.z };
}
