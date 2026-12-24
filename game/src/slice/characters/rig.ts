// @ts-nocheck
// VENDORED from mxmdgames/dig models/characters (modules/character-models)
// — see characters.ts header for provenance and the list of adaptations.
// Humanoid rig + part-based skinning for the character-models module.
//
// One rig drives every character: a THREE.Bone hierarchy with
// conventional, IK-ready names, built in a relaxed A-pose. Characters
// are assembled from rigid parts (one bone influence per vertex, weight
// 1.0 — clean and normalized by construction) merged into one
// SkinnedMesh per material slot, all sharing the one Skeleton. Joint
// coverage comes from overlapping joint balls, the standard low-poly
// segmented approach: bends never open a gap.
//
// Poses are BIND-RELATIVE: applyPose({ boneName: [rx, ry, rz] }) sets
// bone.quaternion = bindQuaternion * delta. A pose entry may also be
// { r: [rx,ry,rz], p: [x,y,z] } to offset a bone's local position
// (used for hips when kneeling). Finger curl deltas are rotations about
// the hand-canonical X axis (negative = toward the palm).
//
// Hand canonical frame (the frame hand.L / hand.R bones carry in bind):
//   origin at the wrist, +Y toward the fingertips, palm facing -Z,
//   back of the hand +Z, thumb at +X for the LEFT hand, -X for RIGHT.
// (Verified against the table test: left hand palm-down, fingers away,
// thumb sits on the +X side.) All finger bones are children of the hand
// bone with positions in this canonical space, so finger geometry is
// authored canonically and placed by the hand frame.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];
// Segment lengths (proximal, middle, distal) in meters at handScale 1.
export const FINGER_SEGMENTS = {
  thumb: [0.034, 0.028, 0.023],
  index: [0.043, 0.029, 0.024],
  middle: [0.047, 0.033, 0.026],
  ring: [0.043, 0.030, 0.024],
  pinky: [0.032, 0.020, 0.018],
};
// Knuckle positions in hand-canonical space (x across the palm, y from
// the wrist). Thumb handled separately (thenar base).
export const KNUCKLES = {
  index: [0.034, 0.088],
  middle: [0.012, 0.094],
  ring: [-0.011, 0.089],
  pinky: [-0.032, 0.078],
};
export const THUMB_BASE = [0.036, 0.030, -0.006];

const V3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);

// ---------------------------------------------------------------- rig

export class Rig {
  // opts: { hipHalf, shoulderHalf, handScale } in meters / unitless.
  constructor(height, opts = {}) {
    this.height = height;
    const H = height;
    this.handScale = opts.handScale ?? 1.0;
    const hipHalf = opts.hipHalf ?? 0.056 * H;
    const shoulderHalf = opts.shoulderHalf ?? 0.108 * H;

    // Joint world positions in bind (relaxed A-pose, facing +Z).
    const J = {};
    J.hips = [0, 0.535 * H, 0];
    J.spine = [0, 0.615 * H, 0];
    J.chest = [0, 0.710 * H, 0];
    J.neck = [0, 0.845 * H, 0];
    J.head = [0, 0.880 * H, 0.004 * H];
    const upLen = 0.185 * H, foLen = 0.160 * H;
    const upDir = (s) => new THREE.Vector3(s * Math.sin(0.73), -Math.cos(0.73), 0.06).normalize();
    const foDir = (s) => new THREE.Vector3(s * Math.sin(0.90), -Math.cos(0.90), 0.10).normalize();
    for (const s of [1, -1]) {
      const side = s > 0 ? 'L' : 'R';
      J[`clavicle.${side}`] = [s * 0.038 * H, 0.828 * H, 0];
      J[`shoulder.${side}`] = [s * shoulderHalf, 0.815 * H, 0];
      const elbow = V3(J[`shoulder.${side}`]).addScaledVector(upDir(s), upLen);
      J[`elbow.${side}`] = elbow.toArray();
      const wrist = elbow.clone().addScaledVector(foDir(s), foLen);
      J[`wrist.${side}`] = wrist.toArray();
      J[`hipJoint.${side}`] = [s * hipHalf, 0.520 * H, 0];
      J[`knee.${side}`] = [s * (hipHalf + 0.006 * H), 0.280 * H, 0.006 * H];
      J[`ankle.${side}`] = [s * (hipHalf + 0.010 * H), 0.058 * H, 0];
      J[`toe.${side}`] = [s * (hipHalf + 0.010 * H), 0.026 * H, 0.105 * H];
    }
    this.joints = J;

    // Bone table: [name, parentName, worldPos, bindQuat?]
    const B = (name, parent, pos, quat) => ({ name, parent, pos, quat });
    const table = [
      B('hips', null, J.hips),
      B('spine', 'hips', J.spine),
      B('chest', 'spine', J.chest),
      B('neck', 'chest', J.neck),
      B('head', 'neck', J.head),
    ];
    for (const side of ['L', 'R']) {
      const s = side === 'L' ? 1 : -1;
      table.push(
        B(`clavicle.${side}`, 'chest', J[`clavicle.${side}`]),
        B(`upperarm.${side}`, `clavicle.${side}`, J[`shoulder.${side}`]),
        B(`forearm.${side}`, `upperarm.${side}`, J[`elbow.${side}`]),
        B(`hand.${side}`, `forearm.${side}`, J[`wrist.${side}`], this.handQuat(side)),
        B(`thigh.${side}`, 'hips', J[`hipJoint.${side}`]),
        B(`shin.${side}`, `thigh.${side}`, J[`knee.${side}`]),
        B(`foot.${side}`, `shin.${side}`, J[`ankle.${side}`]),
        B(`toe.${side}`, `foot.${side}`, J[`toe.${side}`]),
      );
      // Fingers: children of the hand, positions in hand-canonical space.
      const hs = this.handScale;
      for (const f of ['index', 'middle', 'ring', 'pinky']) {
        const [kx, ky] = KNUCKLES[f];
        const x = kx * s * hs, y = ky * hs;
        let parent = `hand.${side}`, pos = [x, y, 0];
        FINGER_SEGMENTS[f].forEach((len, i) => {
          const name = `${f}${i + 1}.${side}`;
          table.push(B(name, parent, pos));
          parent = name; pos = [0, len * hs, 0];
        });
      }
      // Thumb: angled chain off the thenar base. Its bind rotation aims
      // +Y along the thumb's natural direction so segment positions stay
      // [0, len, 0] like every other finger.
      const tb = THUMB_BASE;
      const thumbDir = new THREE.Vector3(s * 0.58, 0.70, -0.42).normalize();
      const thumbQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), thumbDir);
      let parent = `hand.${side}`;
      let pos = [tb[0] * s * hs, tb[1] * hs, tb[2] * hs];
      FINGER_SEGMENTS.thumb.forEach((len, i) => {
        const name = `thumb${i + 1}.${side}`;
        table.push(B(name, parent, pos, i === 0 ? thumbQuat : null));
        parent = name; pos = [0, len * hs, 0];
      });
    }

    this.bones = new Map();
    this.boneOrder = [];
    for (const row of table) {
      const bone = new THREE.Bone();
      bone.name = row.name;
      if (row.parent) {
        const parentWorld = V3(this.jointWorld(table, row.parent));
        bone.position.copy(V3(row.pos).sub(parentWorld));
      } else {
        bone.position.copy(V3(row.pos));
      }
      if (row.quat) bone.quaternion.copy(row.quat);
      this.bones.set(row.name, bone);
      this.boneOrder.push(row.name);
    }
    for (const row of table) {
      if (row.parent) this.bones.get(row.parent).add(this.bones.get(row.name));
    }
    this.root = this.bones.get('hips');
    // Finger/thumb rows are positioned in hand-canonical space, NOT in
    // world space: their local positions were computed above as
    // canonical - parentWorld, which is wrong for them. Fix: finger bone
    // local positions are exactly the canonical offsets in the table.
    for (const row of table) {
      if (/^(thumb|index|middle|ring|pinky)\d\./.test(row.name)) {
        this.bones.get(row.name).position.copy(V3(row.pos));
      }
    }
    const holder = new THREE.Group();
    holder.add(this.root);
    holder.updateMatrixWorld(true);
    this.bindQuats = new Map();
    this.bindPos = new Map();
    for (const [name, bone] of this.bones) {
      this.bindQuats.set(name, bone.quaternion.clone());
      this.bindPos.set(name, bone.position.clone());
    }
    this.skeleton = new THREE.Skeleton(this.boneOrder.map((n) => this.bones.get(n)));
    this.boneIndex = new Map(this.boneOrder.map((n, i) => [n, i]));
  }

  // World position of a table row (only used for non-finger rows).
  jointWorld(table, name) {
    const row = table.find((r) => r.name === name);
    return row.pos;
  }

  // Hand canonical -> world rotation for a side, from the bind wrist
  // direction: fingers continue the forearm line, dorsal side faces
  // back-out (away from the thigh the palm rests against).
  handQuat(side) {
    const s = side === 'L' ? 1 : -1;
    const H = this.height;
    const foDir = new THREE.Vector3(s * Math.sin(0.90), -Math.cos(0.90), 0.10).normalize();
    const y = foDir.clone(); // canonical +Y (distal)
    const dorsal = new THREE.Vector3(-s * 0.55, 0.15, -1).normalize(); // canonical +Z
    const x = new THREE.Vector3().crossVectors(y, dorsal).normalize();
    const z = new THREE.Vector3().crossVectors(x, y).normalize();
    const m = new THREE.Matrix4().makeBasis(x, y, z);
    return new THREE.Quaternion().setFromRotationMatrix(m);
  }

  bone(name) {
    const b = this.bones.get(name);
    if (!b) throw new Error(`unknown bone: ${name}`);
    return b;
  }

  joint(name) { return V3(this.joints[name]); }

  // Canonical hand point -> world bind position.
  handPoint(side, x, y, z) {
    const q = this.handQuat(side);
    return V3([x, y, z]).applyQuaternion(q).add(this.joint(`wrist.${side}`));
  }
  handFrame(side) {
    const m = new THREE.Matrix4().makeRotationFromQuaternion(this.handQuat(side));
    m.setPosition(this.joint(`wrist.${side}`));
    return m;
  }

  resetPose() {
    for (const [name, bone] of this.bones) {
      bone.quaternion.copy(this.bindQuats.get(name));
      bone.position.copy(this.bindPos.get(name));
    }
  }

  // pose: { boneName: [rx,ry,rz] | { r:[rx,ry,rz], p:[x,y,z] } }
  // Deltas compose on top of bind: q = bind * delta, p = bindPos + p.
  // reset=false skips the reset: entries are still absolute
  // bind-relative deltas, so a later map overrides an earlier one per
  // bone. Finger poses layer over a full-body pose this way (body
  // poses never touch finger bones, so nothing is lost).
  applyPose(pose, reset = true) {
    if (reset) this.resetPose();
    const e = new THREE.Euler();
    for (const [name, v] of Object.entries(pose)) {
      const bone = this.bone(name);
      const r = Array.isArray(v) ? v : v.r;
      const p = Array.isArray(v) ? null : v.p;
      if (r) {
        const dq = new THREE.Quaternion().setFromEuler(e.set(r[0], r[1], r[2]));
        bone.quaternion.copy(this.bindQuats.get(name)).multiply(dq);
      }
      if (p) bone.position.copy(this.bindPos.get(name)).add(V3(p));
    }
  }

  // Aim the head (and part of the neck) at a world point. Split:
  // neck takes 35%, head 65%, clamped to comfortable mentor ranges.
  lookAt(point, neckShare = 0.35) {
    const target = V3(point);
    const headW = this.joint('head');
    const dir = target.sub(headW);
    const yaw = THREE.MathUtils.clamp(Math.atan2(dir.x, dir.z), -0.9, 0.9);
    const pitch = THREE.MathUtils.clamp(Math.atan2(-dir.y, Math.hypot(dir.x, dir.z)), -0.45, 0.55);
    for (const [name, share] of [['neck', neckShare], ['head', 1 - neckShare]]) {
      const bone = this.bone(name);
      const dq = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch * share, yaw * share, 0));
      bone.quaternion.copy(this.bindQuats.get(name)).multiply(dq);
    }
  }
}

// ------------------------------------------------------- shared hand
// Builds one complete hand (palm + all five finger chains) into a
// PartBuilder, geometry following the rig's finger bones exactly:
// fingers run straight along canonical +Y from their knuckles (the
// bones do not fan, so the geometry must not either), the thumb chain
// follows its angled bind direction. `slot` is the surface (SKIN for
// bare hands, GLOVE for the player's work gloves). Returns nothing;
// parts land in pb tagged to the correct bones.
export function buildHand(pb, rig, side, slot) {
  const s = side === 'L' ? 1 : -1;
  const hs = rig.handScale;
  const hand = `hand.${side}`;
  // Palm: a low box with a thenar (thumb mound) ball and a wrist ball.
  pb.handBox(0.080 * hs, 0.098 * hs, 0.024 * hs, [0, 0.046 * hs, 0], hand, slot, side);
  pb.handBall([s * 0.024 * hs, 0.028 * hs, -0.004 * hs], 0.021 * hs, hand, slot, side, [1, 1.25, 0.75]);
  pb.handBall([0, 0, 0], 0.020 * hs, hand, slot, side, [1.15, 0.8, 0.7]);
  // Four fingers: tapered segments + joint balls + tip ball.
  for (const f of ['index', 'middle', 'ring', 'pinky']) {
    const [kx, ky] = KNUCKLES[f];
    const base = [kx * s * hs, ky * hs, 0];
    const r0 = (f === 'pinky' ? 0.0080 : 0.0094) * hs;
    let prev = base;
    FINGER_SEGMENTS[f].forEach((len, i) => {
      const next = [base[0], base[1] + FINGER_SEGMENTS[f].slice(0, i + 1).reduce((a, b) => a + b, 0) * hs, 0];
      const bone = `${f}${i + 1}.${side}`;
      pb.handLimb(prev, next, r0 * (1 - i * 0.14), r0 * (0.86 - i * 0.14), bone, slot, side, 6);
      pb.handBall(prev, r0 * 1.02, bone, slot, side);
      if (i === 2) pb.handBall(next, r0 * 0.72, bone, slot, side);
      prev = next;
    });
  }
  // Thumb: chain along its bind direction.
  const tb = THUMB_BASE;
  const base = [tb[0] * s * hs, tb[1] * hs, tb[2] * hs];
  const dir = new THREE.Vector3(s * 0.58, 0.70, -0.42).normalize();
  let prev = base;
  let travelled = 0;
  FINGER_SEGMENTS.thumb.forEach((len, i) => {
    travelled += len * hs;
    const next = V3(base).addScaledVector(dir, travelled).toArray();
    const bone = `thumb${i + 1}.${side}`;
    pb.handLimb(prev, next, 0.0105 * hs * (1 - i * 0.13), 0.0105 * hs * (0.87 - i * 0.13), bone, slot, side, 6);
    pb.handBall(prev, 0.0109 * hs, bone, slot, side);
    if (i === 2) pb.handBall(next, 0.0078 * hs, bone, slot, side);
    prev = next;
  });
}

// ------------------------------------------------------- part builder

// Collects geometries in WORLD BIND space, each tagged with one bone
// and one material slot, then merges per slot into SkinnedMeshes that
// share the rig's skeleton. Every vertex gets skinIndex = its part's
// bone, skinWeight = (1, 0, 0, 0): normalized by construction.
export class PartBuilder {
  constructor(rig) {
    this.rig = rig;
    this.parts = []; // { geo, bone, slot }
  }

  add(geo, bone, slot, matrix = null) {
    let g = geo.index ? geo.toNonIndexed() : geo;
    if (matrix) { g = g.clone(); g.applyMatrix4(matrix); }
    this.parts.push({ geo: g, bone, slot });
    return this;
  }

  // Tapered cylinder between two world points.
  limb(a, b, r1, r2, bone, slot, seg = 9) {
    const va = V3(a), vb = V3(b);
    const dir = vb.clone().sub(va);
    const len = dir.length();
    const geo = new THREE.CylinderGeometry(r2, r1, len, seg);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    geo.applyQuaternion(q);
    const mid = va.add(vb).multiplyScalar(0.5);
    geo.translate(mid.x, mid.y, mid.z);
    return this.add(geo, bone, slot);
  }

  ball(center, r, bone, slot, w = 10, h = 8, scale = null) {
    const geo = new THREE.SphereGeometry(r, w, h);
    if (scale) geo.scale(scale[0], scale[1], scale[2]);
    const c = V3(center);
    geo.translate(c.x, c.y, c.z);
    return this.add(geo, bone, slot);
  }

  box(w, h, d, center, bone, slot, euler = null) {
    const geo = new THREE.BoxGeometry(w, h, d);
    if (euler) geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...euler)));
    const c = V3(center);
    geo.translate(c.x, c.y, c.z);
    return this.add(geo, bone, slot);
  }

  // Lathe profile [[radius, y], ...] revolved around the Y axis through
  // `center` (an [x, z] pair at height centerY), optional elliptical
  // squash (scaleX, scaleZ) for torsos.
  lathe(profile, center, centerY, bone, slot, seg = 12, squash = [1, 1]) {
    const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0001), y));
    const geo = new THREE.LatheGeometry(pts, seg);
    geo.scale(squash[0], 1, squash[1]);
    geo.translate(center[0], centerY, center[1]);
    return this.add(geo, bone, slot);
  }

  // Geometry authored in hand-canonical space for one side's hand.
  handAdd(geo, bone, slot, side) {
    return this.add(geo, bone, slot, this.rig.handFrame(side));
  }

  // Canonical-space limb (fingers, palm struts).
  handLimb(a, b, r1, r2, bone, slot, side, seg = 6) {
    const va = V3(a), vb = V3(b);
    const dir = vb.clone().sub(va);
    const len = dir.length();
    const geo = new THREE.CylinderGeometry(r2, r1, len, seg);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    geo.applyQuaternion(q);
    const mid = va.add(vb).multiplyScalar(0.5);
    geo.translate(mid.x, mid.y, mid.z);
    return this.handAdd(geo, bone, slot, side);
  }

  handBall(center, r, bone, slot, side, scale = null) {
    const geo = new THREE.SphereGeometry(r, 8, 6);
    if (scale) geo.scale(scale[0], scale[1], scale[2]);
    const c = V3(center);
    geo.translate(c.x, c.y, c.z);
    return this.handAdd(geo, bone, slot, side);
  }

  handBox(w, h, d, center, bone, slot, side, euler = null) {
    const geo = new THREE.BoxGeometry(w, h, d);
    if (euler) geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...euler)));
    const c = V3(center);
    geo.translate(c.x, c.y, c.z);
    return this.handAdd(geo, bone, slot, side);
  }

  // Merge everything into one SkinnedMesh per material slot.
  // Returns a Group holding the meshes plus the rig root bone.
  build(slots) {
    const bySlot = new Map();
    for (const p of this.parts) {
      if (!bySlot.has(p.slot)) bySlot.set(p.slot, []);
      bySlot.get(p.slot).push(p);
    }
    const group = new THREE.Group();
    const meshes = [];
    for (const [slotName, parts] of bySlot) {
      const geos = parts.map((p) => {
        const g = p.geo;
        const n = g.attributes.position.count;
        const idx = new Uint16Array(n * 4);
        const wgt = new Float32Array(n * 4);
        const bi = this.rig.boneIndex.get(p.bone);
        if (bi === undefined) throw new Error(`part tagged with unknown bone: ${p.bone}`);
        for (let i = 0; i < n; i++) { idx[i * 4] = bi; wgt[i * 4] = 1; }
        g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
        g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(wgt, 4));
        return g;
      });
      const merged = mergeGeometries(geos, false);
      const mesh = new THREE.SkinnedMesh(merged, slots[slotName]);
      mesh.frustumCulled = false;
      meshes.push(mesh);
      group.add(mesh);
    }
    group.add(this.rig.root);
    group.updateMatrixWorld(true);
    for (const mesh of meshes) mesh.bind(this.rig.skeleton);
    return { group, meshes, skeleton: this.rig.skeleton };
  }
}
