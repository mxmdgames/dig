// @ts-nocheck
// VENDORED VERBATIM from mxmdgames/dig models/overhaul @ 8bac430:
// modules/fossil-models/skeletons/tyrannosaurus-rex.js
// Vendored (not edited) per the slice-2 rule: model fixes belong upstream;
// all adaptation lives in ./modelBones.ts. Only change vs upstream: this
// header. Plain JS kept under @ts-nocheck, as in the source module.
// Tyrannosaurus rex skeleton — 18 bones per the data pack.
// ONE MODELER owns this file end to end. See ../README.md for the contract:
// build in the local frame (origin at bone center, long axis +X, bounding
// length along X ~= bone.sizeM), materials only from ctx.slots, vertex
// colors for staining/cracks, seeded ctx.rng for irregularity.
//
// References: concept-art/18 (in situ — deep rust-brown skull, long curved
// ribs, big pelvis, tapering tail), concept-art/27 (museum mount — clean
// bone shapes: massive deep skull with open fenestrae, tiny forelimb,
// boot-flared pubis), concept-art/10 (mineralized bone — cream/tan stone
// with iron-orange staining, carried here by vertex colors).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const SPECIES_ID = 'tyrannosaurus-rex';
export const STATUS = 'built';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// Piecewise-linear profile lookup over sorted [x, value] keys.
function prof(keys, x) {
  if (x <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (x <= keys[i][0]) {
      const [x0, v0] = keys[i - 1];
      const [x1, v1] = keys[i];
      return v0 + (v1 - v0) * ((x - x0) / (x1 - x0));
    }
  }
  return keys[keys.length - 1][1];
}

// Paint a vertex-color attribute (REQUIRED on every bone-slot geometry).
// base tint ~1.0 with position-based mottling, darker toward the +X/-X ends
// when `ends` > 0, iron-stain patches (orange-brown, per concept-art/10)
// seeded by rng, plus optional explicit dark spots (crevices, joint faces).
function paint(geo, rng, opts = {}) {
  const { base = 1.0, ends = 0.0, stain = 0.5, stainCount = 3, darkSpots = [] } = opts;
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const size = new THREE.Vector3(); bb.getSize(size);
  const center = new THREE.Vector3(); bb.getCenter(center);
  const stains = [];
  for (let i = 0; i < stainCount; i++) {
    stains.push({
      c: new THREE.Vector3(
        rng.range(bb.min.x, bb.max.x),
        rng.range(bb.min.y, bb.max.y),
        rng.range(bb.min.z, bb.max.z)),
      r: rng.range(0.22, 0.5) * Math.max(size.x, size.y, 0.05),
    });
  }
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    // Deterministic mottling from position (coincident verts agree).
    let t = base * (0.93 + 0.07 * (0.5 + 0.5 * Math.sin(v.x * 39.7 + v.y * 57.3 + v.z * 91.1)));
    let r = t, g = t, b = t;
    if (ends > 0 && size.x > 0) {
      const u = Math.min(1, Math.abs((v.x - center.x) / (size.x / 2)));
      const d = 1 - ends * u * u * u;
      r *= d; g *= d; b *= d;
    }
    for (const s of stains) {
      const dist = v.distanceTo(s.c);
      if (dist < s.r) {
        const f = (1 - dist / s.r) * stain;
        r = r * (1 - f) + 1.18 * f;
        g = g * (1 - f) + 0.70 * f;
        b = b * (1 - f) + 0.40 * f;
      }
    }
    for (const s of darkSpots) {
      const dist = v.distanceTo(s.c);
      if (dist < s.r) {
        const f = (1 - dist / s.r) * (s.k ?? 0.55);
        r *= 1 - f * 0.6; g *= 1 - f * 0.6; b *= 1 - f * 0.55;
      }
    }
    colors[i * 3] = r; colors[i * 3 + 1] = g; colors[i * 3 + 2] = b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

// Subtle stone irregularity: displacement from a position-based sine field
// (coincident vertices move together, so no cracks), then recompute normals.
// Bones are stone, not rubber — amp stays at 1–3% of bone size.
function jitter(geo, rng, amp) {
  if (amp <= 0) return geo;
  const p1 = rng.range(0, 6.28), p2 = rng.range(0, 6.28), p3 = rng.range(0, 6.28);
  const f1 = rng.range(5, 9), f2 = rng.range(5, 9), f3 = rng.range(5, 9);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const dx = Math.sin(v.y * f1 * 6 + p1) + 0.6 * Math.sin(v.z * f2 * 6 + p2);
    const dy = Math.sin(v.z * f2 * 6 + p2) + 0.6 * Math.sin(v.x * f3 * 6 + p3);
    const dz = Math.sin(v.x * f3 * 6 + p3) + 0.6 * Math.sin(v.y * f1 * 6 + p1);
    pos.setXYZ(i, v.x + dx * amp * 0.5, v.y + dy * amp * 0.5, v.z + dz * amp * 0.5);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

// Collect geometries per material slot, then merge each slot into one mesh.
class Parts {
  constructor() { this.map = new Map(); }
  add(geo, slot) {
    if (!this.map.has(slot)) this.map.set(slot, []);
    this.map.get(slot).push(geo.index ? geo.toNonIndexed() : geo);
  }
  build(group, slots) {
    for (const [slot, geos] of this.map) {
      const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
      group.add(new THREE.Mesh(merged, slots[slot]));
    }
  }
}

// Lathe around the X axis. profile: [[along, radius], ...] with `along`
// increasing; radius 0.001 closes an end.
function latheX(profile, radial = 10) {
  const pts = profile.map(([a, r]) => new THREE.Vector2(Math.max(r, 0.001), a));
  const g = new THREE.LatheGeometry(pts, radial);
  g.rotateZ(-Math.PI / 2); // lathe axis +Y -> +X
  return g;
}

// Long-bone profile: knobby ends, slimmer waist, closed tips.
function longBoneProfile(L, shaftR, endR1, endR2, n = 13) {
  const pts = [[-L / 2, 0.001]];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = -L / 2 + t * L;
    const endR = t < 0.5 ? endR1 : endR2;
    let r = shaftR + (endR - shaftR) * Math.pow(Math.abs(2 * t - 1), 4);
    r *= 1 - 0.07 * Math.sin(Math.PI * t);
    pts.push([x, r]);
  }
  pts.push([L / 2, 0.001]);
  return pts;
}

// Vertebra centrum profile: two discs with a pinched waist (spool).
function spoolProfile(len, r) {
  return [
    [-len / 2, 0.001], [-len / 2, r * 0.98], [-len * 0.30, r * 0.80],
    [0, r * 0.76],
    [len * 0.30, r * 0.80], [len / 2, r * 0.98], [len / 2, 0.001],
  ];
}

// Tapered limb segment between two points (cylinder, axis a->b).
function limbBetween(a, b, r1, r2, seg = 7) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
  const dir = new THREE.Vector3().subVectors(vb, va);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r2, r1, len, seg, 1);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  g.applyQuaternion(q);
  const mid = va.add(vb).multiplyScalar(0.5);
  g.translate(mid.x, mid.y, mid.z);
  return g;
}

// Offset every vertex's Y by fn(x) — cheap bending for long bones / jaw.
function bendY(geo, fn) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, pos.getY(i) + fn(pos.getX(i)));
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

// One tooth: flattened cone, apex toward -Y (hanging) or +Y (rising).
// `flare` (radians, signed) tips the apex sideways in Z — used to flare
// the upper tooth row slightly outward on each side of the skull.
function toothGeo(h, r, rng, down = true, flare = 0) {
  const g = new THREE.ConeGeometry(r, h, 5);
  g.scale(1, 1, 0.62); // blade-like flattening
  if (down) g.rotateZ(Math.PI); // apex down
  g.rotateZ(rng.range(-0.10, 0.02)); // slight backward rake
  if (flare) g.rotateX(flare); // apex tips outward in Z
  return g;
}

// ---------------------------------------------------------------------------
// Skull — the hero bone. Snout at -X, back of skull at +X, crown up +Y.
// Deep extruded side profile (the T. rex silhouette), width tapered per
// station, fenestrae/orbit/naris suggested by recessed BONE_DARK panels,
// brow ridges, cheek bulges, and a merged row of BONE_LIGHT teeth.
// ---------------------------------------------------------------------------
function buildSkull(bone, ctx, parts) {
  const { rng } = ctx;
  const L = bone.sizeM; // 1.45
  const s = new THREE.Shape();
  s.moveTo(-0.72, -0.10);
  s.lineTo(-0.70, 0.03);
  s.quadraticCurveTo(-0.55, 0.10, -0.38, 0.115);   // nasal top
  s.quadraticCurveTo(-0.15, 0.14, 0.02, 0.235);    // rise to brow
  s.quadraticCurveTo(0.22, 0.315, 0.45, 0.30);     // crown
  s.quadraticCurveTo(0.66, 0.27, 0.715, 0.12);     // occiput
  s.quadraticCurveTo(0.73, -0.02, 0.66, -0.13);    // back of skull
  s.lineTo(0.55, -0.20);                            // jaw-joint corner
  s.quadraticCurveTo(0.30, -0.255, 0.05, -0.26);   // cheek / tooth-row base
  s.lineTo(-0.35, -0.235);
  s.quadraticCurveTo(-0.60, -0.20, -0.72, -0.10);  // snout underside
  const depth = 0.36;
  const skull = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 6 });
  skull.translate(0, 0, -depth / 2);
  // Width per station: narrow snout, wide cheeks/back; crown pinched.
  const widthKeys = [[-0.72, 0.45], [-0.5, 0.55], [-0.25, 0.72], [0.0, 0.88],
                     [0.25, 1.0], [0.45, 1.12], [0.6, 1.02], [0.72, 0.78]];
  const hw = (x) => (depth / 2) * prof(widthKeys, x);
  // Local half-width factor at a station, mirroring the taper applied to
  // the extrusion below: crown pinched strongly (narrower than the
  // cheeks, no flat table on top), jaw line tucked in.
  const widthFactor = (x, y) => {
    let f = prof(widthKeys, x);
    if (y > 0.05) f *= 1 - 0.50 * Math.pow(Math.min(1, (y - 0.05) / 0.27), 1.15);
    if (y < -0.15) f *= 0.88;
    return f;
  };
  const surfHw = (x, y) => (depth / 2) * widthFactor(x, y);
  {
    const pos = skull.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i);
      pos.setZ(i, pos.getZ(i) * widthFactor(x, y));
    }
    pos.needsUpdate = true;
    skull.computeVertexNormals();
  }
  jitter(skull, rng, 0.006);
  paint(skull, rng, { ends: 0.18, stainCount: 4 });
  parts.add(skull, 'BONE');

  // Recessed dark panels: naris, antorbital fenestra, orbit, temporal fenestra.
  const panels = [
    { x: -0.52, y: 0.055, r: 0.050, sx: 1.35, sy: 0.70 },  // naris
    { x: -0.22, y: 0.000, r: 0.110, sx: 1.25, sy: 0.85 },  // antorbital fenestra
    { x: 0.16, y: 0.100, r: 0.085, sx: 1.00, sy: 1.05 },   // orbit
    { x: 0.52, y: 0.020, r: 0.075, sx: 1.00, sy: 1.15 },   // lateral temporal fenestra
  ];
  for (const side of [1, -1]) {
    for (const p of panels) {
      // Sunken dish, not an appliqué blob: flatten the panel hard and
      // sink its CENTER just below the local skull surface, so only a
      // shallow dark cap (a few mm proud at most) reads as an opening.
      const zScale = 0.15;
      const g = new THREE.SphereGeometry(p.r, 9, 7);
      g.scale(p.sx, p.sy, zScale);
      g.translate(p.x, p.y, side * (surfHw(p.x, p.y) - 0.005));
      paint(g, rng, { base: 0.42, stainCount: 1, stain: 0.15 });
      parts.add(g, 'BONE_DARK');
    }
    // Brow ridge above/behind the orbit.
    const brow = new THREE.SphereGeometry(0.09, 9, 7);
    brow.scale(1.6, 0.55, 0.80);
    brow.translate(0.10, 0.245, side * hw(0.10) * 0.55);
    jitter(brow, rng, 0.004);
    paint(brow, rng, { base: 1.02, stainCount: 1 });
    parts.add(brow, 'BONE');
    // Cheek (jugal) bulge low at the back.
    const cheek = new THREE.SphereGeometry(0.10, 9, 7);
    cheek.scale(1.1, 0.9, 0.55);
    cheek.translate(0.46, -0.10, side * (hw(0.46) - 0.03));
    jitter(cheek, rng, 0.004);
    paint(cheek, rng, { base: 0.97, stainCount: 2 });
    parts.add(cheek, 'BONE');
  }
  // Nasal ridge along the snout top.
  const ridge = new THREE.SphereGeometry(0.05, 8, 6);
  ridge.scale(3.4, 0.5, 0.7);
  ridge.translate(-0.42, 0.115, 0);
  paint(ridge, rng, { base: 1.03, stainCount: 1 });
  parts.add(ridge, 'BONE_LIGHT');

  // Subtle midline ridge along the crown, following the top profile of
  // the shape above, so the pinched crown peaks instead of ending in a
  // flat table. Thin tube centred on the crown line: lower half buried,
  // only a low crest shows.
  const crownCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.05, 0.202, 0),
    new THREE.Vector3(0.12, 0.271, 0),
    new THREE.Vector3(0.23, 0.294, 0),
    new THREE.Vector3(0.34, 0.304, 0),
    new THREE.Vector3(0.45, 0.302, 0),
    new THREE.Vector3(0.56, 0.273, 0),
  ]);
  const crown = new THREE.TubeGeometry(crownCurve, 10, 0.012, 5, false);
  crown.scale(1, 1, 0.55); // narrow across the midline, crest height kept
  paint(crown, rng, { base: 1.02, stainCount: 1 });
  parts.add(crown, 'BONE');

  // Upper tooth row: ~12 teeth per side along the jaw line. Sized to
  // read in profile: total length ~4.8–6.0% of skull length, graded
  // (largest mid-row), only ~0.018 embedded at the root so most of each
  // tooth protrudes below the snout's lower edge, seated at the tapered
  // jaw-line surface and flared slightly outward.
  const toothLineY = (x) => x < -0.35 ? -0.225 + (x + 0.35) * 0.10 : -0.252;
  for (const side of [1, -1]) {
    const n = 12;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const x = -0.60 + t * 0.88;
      const grade = Math.sin(Math.PI * (0.12 + 0.76 * t)); // 0.37 -> 1 -> 0.37
      const h = L * (0.048 + 0.012 * grade) + rng.range(-0.003, 0.003);
      const r = 0.023 + 0.008 * grade;
      const g = toothGeo(h, r, rng, true, -side * 0.15);
      g.translate(x, toothLineY(x) - h / 2 + 0.018, side * (surfHw(x, toothLineY(x)) - 0.008));
      paint(g, rng, { base: 1.04, stainCount: 0 });
      parts.add(g, 'BONE_LIGHT');
    }
  }
  void L;
}

// ---------------------------------------------------------------------------
// Jaw — long dentary bar, deeper at the back, teeth along the top edge.
// ---------------------------------------------------------------------------
function buildJaw(bone, ctx, parts) {
  const { rng } = ctx;
  const s = new THREE.Shape();
  s.moveTo(-0.60, -0.045);
  s.lineTo(-0.585, 0.035);                            // chin
  s.quadraticCurveTo(-0.30, 0.055, 0.05, 0.050);      // tooth line
  s.quadraticCurveTo(0.35, 0.060, 0.48, 0.140);       // coronoid rise
  s.lineTo(0.58, 0.160);                              // jaw joint end
  s.quadraticCurveTo(0.62, 0.000, 0.58, -0.090);
  s.quadraticCurveTo(0.30, -0.130, 0.00, -0.115);     // deep belly
  s.quadraticCurveTo(-0.35, -0.100, -0.60, -0.045);
  const jaw = new THREE.ExtrudeGeometry(s, { depth: 0.06, bevelEnabled: false, curveSegments: 6 });
  jaw.translate(0, 0, -0.03);
  bendY(jaw, (x) => -0.012 * Math.sin((x / 0.6) * Math.PI * 0.5)); // gentle downward bow
  jitter(jaw, rng, 0.004);
  paint(jaw, rng, { ends: 0.22, stainCount: 3 });
  parts.add(jaw, 'BONE');
  // Joint knob at the back.
  const knob = new THREE.SphereGeometry(0.045, 8, 6);
  knob.scale(1.2, 0.8, 0.9);
  knob.translate(0.575, 0.10, 0);
  paint(knob, rng, { base: 0.94, stainCount: 1 });
  parts.add(knob, 'BONE_DARK');
  // Teeth along the top edge, front two-thirds.
  const n = 11;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const x = -0.52 + t * 0.80;
    const h = 0.038 + 0.026 * Math.sin(Math.PI * (0.2 + 0.6 * t)) + rng.range(-0.004, 0.004);
    const g = toothGeo(h, 0.016, rng, false);
    g.translate(x, 0.052 + h / 2 - 0.008, 0);
    paint(g, rng, { base: 1.04, stainCount: 0 });
    parts.add(g, 'BONE_LIGHT');
  }
}

// ---------------------------------------------------------------------------
// Tooth — single banana-curved tooth with root flare (+ a broken stub).
// ---------------------------------------------------------------------------
function buildTooth(bone, ctx, parts) {
  const { rng } = ctx;
  const L = bone.sizeM; // 0.15, along X: tip at -X, root at +X
  const profile = [
    [-L / 2, 0.001], [-L * 0.42, 0.010], [-L * 0.25, 0.016], [-L * 0.05, 0.020],
    [L * 0.15, 0.023], [L * 0.32, 0.027], [L * 0.42, 0.034], // root flare
    [L / 2, 0.030], [L / 2, 0.001],
  ];
  const g = latheX(profile, 8);
  bendY(g, (x) => 0.16 * Math.pow((x + L / 2) / L, 2) * L * 0.28); // banana curve
  jitter(g, rng, 0.002);
  paint(g, rng, { ends: 0.10, stainCount: 1, stain: 0.3,
    darkSpots: [{ c: new THREE.Vector3(L * 0.42, 0, 0), r: L * 0.30, k: 0.5 }] });
  parts.add(g, 'BONE_LIGHT');
  // Small broken companion stub.
  const stub = new THREE.ConeGeometry(0.016, 0.055, 6);
  stub.rotateZ(Math.PI * 0.92);
  stub.translate(0.01, -0.045, 0.035);
  paint(stub, rng, { base: 0.95, stainCount: 1 });
  parts.add(stub, 'BONE');
}

// ---------------------------------------------------------------------------
// Vertebrae — spool centrum + neural arch/spine; caudal adds a chevron.
// ---------------------------------------------------------------------------
function buildVertebra(bone, ctx, parts) {
  const { rng } = ctx;
  const L = bone.sizeM;
  const caudal = bone.id.includes('caudal');
  const neck = bone.id.includes('neck');
  const cLen = L * 0.84, cR = L * 0.30;
  const centrum = latheX(spoolProfile(cLen, cR), 9);
  jitter(centrum, rng, L * 0.012);
  paint(centrum, rng, { ends: 0.28, stainCount: 2 });
  parts.add(centrum, 'BONE');
  // Neural arch block.
  const arch = new THREE.BoxGeometry(cLen * 0.52, cR * 0.72, cR * 1.05);
  arch.translate(0, cR * 0.78, 0);
  jitter(arch, rng, L * 0.008);
  paint(arch, rng, { base: 0.96, stainCount: 1 });
  parts.add(arch, 'BONE');
  // Neural spine stub (taller on neck/dorsals, shorter on caudals).
  const spineH = L * (caudal ? 0.34 : neck ? 0.55 : 0.48);
  const spine = new THREE.BoxGeometry(cLen * 0.30, spineH, cR * 0.38);
  spine.translate(0, cR * 1.05 + spineH / 2, 0);
  jitter(spine, rng, L * 0.008);
  paint(spine, rng, { base: 0.98, stainCount: 1 });
  parts.add(spine, 'BONE');
  // Transverse processes out to the sides, angled slightly down.
  for (const side of [1, -1]) {
    const p = limbBetween([0, cR * 0.25, side * cR * 0.4],
                          [0, -cR * 0.15, side * L * 0.30], cR * 0.20, cR * 0.11, 6);
    paint(p, rng, { base: 0.95, stainCount: 1 });
    parts.add(p, 'BONE');
  }
  // Caudal chevron hanging below.
  if (caudal) {
    const ch = limbBetween([0, -cR * 0.7, 0], [L * 0.06, -L * 0.42, 0], cR * 0.16, cR * 0.08, 6);
    paint(ch, rng, { base: 0.94, stainCount: 1 });
    parts.add(ch, 'BONE_DARK');
  }
}

// Caudal-vertebra-3: elongated tapering tail-tip segment, 3 fused spools.
function buildCaudalTip(bone, ctx, parts) {
  const { rng } = ctx;
  const L = bone.sizeM; // 0.90
  const pts = [[-L / 2, 0.001]];
  const n = 19;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = -L / 2 + t * L;
    let r = (0.105 * (1 - t) + 0.048 * t) * (L / 0.9);
    r *= 0.86 + 0.14 * Math.cos(t * Math.PI * 6); // three fused bulges
    pts.push([x, r]);
  }
  pts.push([L / 2, 0.001]);
  const g = latheX(pts, 8);
  jitter(g, rng, L * 0.010);
  paint(g, rng, { ends: 0.25, stainCount: 3 });
  parts.add(g, 'BONE');
  // Shrinking spine stubs over each fused segment.
  for (let i = 0; i < 3; i++) {
    const t = 0.18 + i * 0.32;
    const x = -L / 2 + t * L;
    const r = (0.105 * (1 - t) + 0.048 * t) * (L / 0.9);
    const h = 0.085 * (1 - t * 0.7);
    const stub = new THREE.BoxGeometry(0.07, h, 0.030);
    stub.translate(x, r + h / 2 - 0.01, 0);
    paint(stub, rng, { base: 0.96, stainCount: 0 });
    parts.add(stub, 'BONE');
  }
}

// ---------------------------------------------------------------------------
// Scapula — long flat blade, wider at the dorsal end, slight curve.
// ---------------------------------------------------------------------------
function buildScapula(bone, ctx, parts) {
  const { rng } = ctx;
  const L = bone.sizeM; // 0.90
  const s = new THREE.Shape();
  s.moveTo(-L * 0.50, -0.055);
  s.lineTo(-L * 0.50, 0.055);                                  // narrow glenoid end
  s.quadraticCurveTo(-L * 0.10, 0.085, L * 0.28, 0.115);
  s.quadraticCurveTo(L * 0.46, 0.125, L * 0.50, 0.085);       // wide dorsal end
  s.lineTo(L * 0.50, -0.105);
  s.quadraticCurveTo(L * 0.10, -0.095, -L * 0.28, -0.075);
  s.quadraticCurveTo(-L * 0.46, -0.065, -L * 0.50, -0.055);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.032, bevelEnabled: false, curveSegments: 5 });
  g.translate(0, 0, -0.016);
  // Gentle bow across the blade.
  {
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      pos.setZ(i, pos.getZ(i) + 0.05 * Math.sin((x / L + 0.5) * Math.PI) * L * 0.35);
    }
    pos.needsUpdate = true;
    g.computeVertexNormals();
  }
  jitter(g, rng, 0.004);
  paint(g, rng, { ends: 0.15, stainCount: 3 });
  parts.add(g, 'BONE');
  // Glenoid knob at the narrow end.
  const knob = new THREE.SphereGeometry(0.052, 8, 6);
  knob.scale(1.0, 1.1, 0.75);
  knob.translate(-L * 0.50, -0.03, 0);
  paint(knob, rng, { base: 0.93, stainCount: 1 });
  parts.add(knob, 'BONE_DARK');
}

// ---------------------------------------------------------------------------
// Forelimb — the famously tiny two-fingered arm, one small merged form.
// ---------------------------------------------------------------------------
function buildForelimb(bone, ctx, parts) {
  const { rng } = ctx;
  const L = bone.sizeM; // 0.35
  // Humerus: short stout long bone along the front half.
  const hum = latheX(longBoneProfile(L * 0.48, 0.026, 0.040, 0.036, 9), 8);
  hum.translate(-L * 0.26, 0.02, 0);
  jitter(hum, rng, 0.003);
  paint(hum, rng, { ends: 0.25, stainCount: 1 });
  parts.add(hum, 'BONE');
  // Forearm: radius + ulna angling down-forward.
  for (const side of [1, -1]) {
    const f = limbBetween([-L * 0.03, 0.015, side * 0.020],
                          [L * 0.20, -0.075, side * 0.016], 0.016, 0.011, 6);
    paint(f, rng, { base: 0.97, stainCount: 1 });
    parts.add(f, 'BONE');
  }
  // Two finger hints (small cones) — T. rex's two digits.
  for (const side of [1, -1]) {
    const g = new THREE.ConeGeometry(0.011, 0.075, 5);
    g.rotateZ(Math.PI * 0.78); // point down-forward
    g.translate(L * 0.30, -0.105, side * 0.020);
    paint(g, rng, { base: 1.0, stainCount: 0 });
    parts.add(g, 'BONE_LIGHT');
  }
}

// ---------------------------------------------------------------------------
// Rib — long gently S-curved tapered tube, flattened cross-section.
// ---------------------------------------------------------------------------
function buildRib(bone, ctx, parts) {
  const { rng } = ctx;
  const L = bone.sizeM; // 1.00–1.15
  const variant = bone.id.endsWith('2') ? 1 : bone.id.endsWith('3') ? 2 : 0;
  const pts = [];
  const N = 7;
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    pts.push(new THREE.Vector3(
      -L / 2 + t * L,
      -Math.sin(t * Math.PI) * L * 0.15 + (t - 0.5) * L * 0.04,
      Math.sin(t * Math.PI * (0.8 + variant * 0.15)) * L * 0.055));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const tubular = 24, radial = 7;
  // Blade, not a stick: tube radius gives a cross-section width of
  // ~4.4% of rib length before taper, flattened in z to ~half that
  // thickness (elliptical) by the ring scaling below.
  const g = new THREE.TubeGeometry(curve, tubular, L * 0.022, radial, false);
  // Taper each ring toward both ends + flatten the cross-section (z).
  {
    const pos = g.attributes.position;
    const ringVerts = radial + 1;
    for (let i = 0; i <= tubular; i++) {
      const t = i / tubular;
      const c = curve.getPoint(t);
      const f = 0.50 + 0.50 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.06 + 0.94 * t)), 0.55);
      for (let j = 0; j < ringVerts; j++) {
        const idx = i * ringVerts + j;
        const x = pos.getX(idx), y = pos.getY(idx), z = pos.getZ(idx);
        pos.setXYZ(idx, c.x + (x - c.x) * f, c.y + (y - c.y) * f, c.z + (z - c.z) * f * 0.50);
      }
    }
    pos.needsUpdate = true;
    g.computeVertexNormals();
  }
  jitter(g, rng, L * 0.006);
  paint(g, rng, { ends: 0.20, stainCount: 3 });
  parts.add(g, 'BONE');
  // Vertebral head knob at the top end.
  const head = new THREE.SphereGeometry(L * 0.030, 8, 6);
  head.scale(1.15, 0.9, 0.8);
  const p0 = pts[0];
  head.translate(p0.x, p0.y, p0.z);
  paint(head, rng, { base: 0.93, stainCount: 1 });
  parts.add(head, 'BONE_DARK');
}

// ---------------------------------------------------------------------------
// Pelvis — big ilium blade + downward pubis shaft with boot flare + ischium.
// ---------------------------------------------------------------------------
function buildPelvis(bone, ctx, parts) {
  const { rng } = ctx;
  const L = bone.sizeM; // 1.50
  const s = new THREE.Shape();
  s.moveTo(-L * 0.50, -0.02);
  s.quadraticCurveTo(-L * 0.48, 0.15, -L * 0.30, 0.175);  // front of ilium
  s.quadraticCurveTo(0, 0.21, L * 0.30, 0.185);           // long dorsal edge
  s.quadraticCurveTo(L * 0.48, 0.16, L * 0.50, 0.02);     // back of ilium
  s.quadraticCurveTo(L * 0.30, -0.055, 0.05, -0.06);      // ventral edge
  s.quadraticCurveTo(-L * 0.25, -0.065, -L * 0.50, -0.02);
  const ilium = new THREE.ExtrudeGeometry(s, { depth: 0.055, bevelEnabled: false, curveSegments: 6 });
  ilium.translate(0, 0, -0.0275);
  jitter(ilium, rng, 0.005);
  paint(ilium, rng, { ends: 0.15, stainCount: 4 });
  parts.add(ilium, 'BONE');
  // Pubis: shaft angling down-forward, boot flare at the end.
  const pubis = limbBetween([-0.08, -0.05, 0], [-0.40, -0.56, 0], 0.046, 0.030, 8);
  jitter(pubis, rng, 0.004);
  paint(pubis, rng, { ends: 0.2, stainCount: 2 });
  parts.add(pubis, 'BONE');
  const boot = new THREE.BoxGeometry(0.20, 0.055, 0.10);
  boot.translate(-0.44, -0.585, 0);
  jitter(boot, rng, 0.004);
  paint(boot, rng, { base: 0.95, stainCount: 2 });
  parts.add(boot, 'BONE');
  // Ischium: shaft angling down-backward.
  const isch = limbBetween([0.16, -0.05, 0], [0.54, -0.33, 0], 0.042, 0.026, 8);
  jitter(isch, rng, 0.004);
  paint(isch, rng, { ends: 0.2, stainCount: 2 });
  parts.add(isch, 'BONE');
  // Acetabulum (hip socket): dark recessed discs on both faces.
  for (const side of [1, -1]) {
    const disc = new THREE.CylinderGeometry(0.078, 0.078, 0.062, 10);
    disc.rotateX(Math.PI / 2);
    disc.translate(0.02, -0.03, side * 0.004);
    paint(disc, rng, { base: 0.80, stainCount: 0 });
    parts.add(disc, 'BONE_DARK');
  }
  // A chunk of matrix still clinging to the ilium's dorsal edge.
  const rock = new THREE.IcosahedronGeometry(0.085, 0);
  rock.scale(1.5, 0.55, 0.9);
  rock.translate(-L * 0.18, 0.185, 0.01);
  paint(rock, rng, { base: 1.0, stainCount: 0 });
  parts.add(rock, 'MATRIX');
}

// ---------------------------------------------------------------------------
// Femur / tibia — lathe-profile long bones.
// ---------------------------------------------------------------------------
function buildFemur(bone, ctx, parts) {
  const { rng } = ctx;
  const L = bone.sizeM; // 1.35
  const g = latheX(longBoneProfile(L, 0.070, 0.128, 0.118), 11);
  bendY(g, (x) => 0.028 * Math.sin((x / L + 0.5) * Math.PI)); // slight S-bow
  jitter(g, rng, L * 0.008);
  paint(g, rng, { ends: 0.26, stainCount: 4 });
  parts.add(g, 'BONE');
  // Femoral head knob at the proximal end.
  const head = new THREE.SphereGeometry(0.082, 9, 7);
  head.scale(1.0, 0.9, 0.9);
  head.translate(-L / 2 + 0.045, 0.045, 0);
  paint(head, rng, { base: 0.95, stainCount: 1 });
  parts.add(head, 'BONE');
  // Fourth trochanter: low ridge along the shaft's back midline.
  const ridge = new THREE.BoxGeometry(L * 0.34, 0.020, 0.030);
  ridge.translate(-L * 0.02, 0.072, 0);
  paint(ridge, rng, { base: 0.97, stainCount: 1 });
  parts.add(ridge, 'BONE');
  if (bone.id.endsWith('far')) {
    // Matrix patch still adhering to the far femur.
    const rock = new THREE.IcosahedronGeometry(0.07, 0);
    rock.scale(1.6, 0.6, 1.0);
    rock.translate(L * 0.18, -0.055, 0.045);
    paint(rock, rng, { base: 1.0, stainCount: 0 });
    parts.add(rock, 'MATRIX');
  }
}

function buildTibia(bone, ctx, parts) {
  const { rng } = ctx;
  const L = bone.sizeM; // 1.15
  const g = latheX(longBoneProfile(L, 0.050, 0.118, 0.080), 10);
  jitter(g, rng, L * 0.008);
  paint(g, rng, { ends: 0.26, stainCount: 3 });
  parts.add(g, 'BONE');
  // Cnemial crest: thin blade at the flared top end.
  const crest = new THREE.BoxGeometry(0.10, 0.16, 0.018);
  crest.translate(-L / 2 + 0.07, 0.05, 0);
  paint(crest, rng, { base: 0.97, stainCount: 1 });
  parts.add(crest, 'BONE');
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------
export function buildBone(bone, ctx) {
  const parts = new Parts();
  switch (bone.type) {
    case 'skull': buildSkull(bone, ctx, parts); break;
    case 'jaw': buildJaw(bone, ctx, parts); break;
    case 'tooth': buildTooth(bone, ctx, parts); break;
    case 'vertebra':
      if (bone.id === 'trex-caudal-vertebra-3') buildCaudalTip(bone, ctx, parts);
      else buildVertebra(bone, ctx, parts);
      break;
    case 'scapula': buildScapula(bone, ctx, parts); break;
    case 'forelimb': buildForelimb(bone, ctx, parts); break;
    case 'rib': buildRib(bone, ctx, parts); break;
    case 'pelvis': buildPelvis(bone, ctx, parts); break;
    case 'femur': buildFemur(bone, ctx, parts); break;
    case 'tibia': buildTibia(bone, ctx, parts); break;
    default: {
      // Generic long-bone fallback (should not occur for this species).
      const g = latheX(longBoneProfile(bone.sizeM, bone.sizeM * 0.06, bone.sizeM * 0.11, bone.sizeM * 0.10), 9);
      paint(g, ctx.rng, { ends: 0.25, stainCount: 2 });
      parts.add(g, 'BONE');
    }
  }
  const group = new THREE.Group();
  group.name = bone.id;
  parts.build(group, ctx.slots);
  return group;
}
