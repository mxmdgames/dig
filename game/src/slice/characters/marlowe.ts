// @ts-nocheck
// VENDORED from mxmdgames/dig models/characters (modules/character-models)
// — see characters.ts header for provenance and the list of adaptations.
// Dr. June Marlowe — rigged, skinned low-poly character (concept-art/39).
//
// Woman, late 50s, slim realistic build. Fully silver hair, center-parted,
// pulled into a single braid worn over her front-left shoulder to mid-chest.
// Khaki long-sleeve button shirt with sleeves rolled to the elbow, tan canvas
// fishing vest (4 bellows pockets) worn open, faded straight-leg jeans,
// brown leather lace-up boots, wide-brim hat hanging on her back from its
// chin strap, thin cord necklace with a small brass pendant.
//
// Proportions come from rig.js joint fractions (the sheet is wardrobe /
// silhouette reference only). All geometry is authored in world bind space
// and skinned rigid-per-part via PartBuilder; materials are slots only.
import * as THREE from 'three';
import { Rig, PartBuilder, buildHand } from './rig';
import { SLOTS } from './materials';
import { countTriangles } from '../models/util';

export const STATUS = 'built';

const V = (v) => new THREE.Vector3(v.x, v.y, v.z);
const add = (a, b) => new THREE.Vector3(a.x + b[0], a.y + b[1], a.z + b[2]);

export function buildMarlowe() {
  const rig = new Rig(1.65, { hipHalf: 0.095, shoulderHalf: 0.178, handScale: 0.96 });
  const pb = new PartBuilder(rig);
  const J = (n) => rig.joint(n);

  const hips = J('hips'), spine = J('spine'), chest = J('chest');
  const neck = J('neck'), head = J('head');

  // ---------------------------------------------------------- pelvis + belt
  // Jeans pelvis: lathe around the hips joint, elliptically squashed.
  pb.lathe(
    [[0.100, -0.120], [0.135, -0.070], [0.150, -0.010], [0.148, 0.045], [0.128, 0.085]],
    [0, 0], hips.y, 'hips', 'DENIM', 12, [1, 0.74],
  );
  // Belt band + brass buckle.
  pb.lathe([[0.152, 0.0], [0.152, 0.036]], [0, 0], hips.y + 0.045, 'hips', 'LEATHER', 14, [1, 0.74]);
  pb.box(0.045, 0.028, 0.008, [0, hips.y + 0.063, 0.114], 'hips', 'BRASS');

  // ---------------------------------------------------------- shirt torso
  // Lower shirt (spine bone): waist up to the chest joint.
  pb.lathe(
    [[0.128, -0.075], [0.138, -0.020], [0.140, 0.050], [0.146, 0.120], [0.150, 0.157]],
    [0, 0], spine.y, 'spine', 'SHIRT_KHAKI', 12, [1, 0.72],
  );
  // Upper shirt (chest bone): chest joint tapering to the neck.
  pb.lathe(
    [[0.150, 0.0], [0.152, 0.060], [0.144, 0.130], [0.118, 0.190], [0.070, 0.222]],
    [0, 0], chest.y, 'chest', 'SHIRT_KHAKI', 12, [1, 0.72],
  );
  // Throat / neck base so the shirt opening never shows a gap.
  pb.ball(neck.toArray(), 0.050, 'neck', 'SKIN', 8, 6, [1.1, 0.6, 1.0]);
  pb.limb(neck.toArray(), add(head, [0, 0.030, 0]).toArray(), 0.046, 0.042, 'neck', 'SKIN', 8);

  // ---------------------------------------------------------- vest (open shell)
  // Partial cylinders over the shirt: back + sides covered (~4.7 rad),
  // front left open. Squashed to match the shirt's elliptical section.
  const vestShell = (rTop, rBottom, y0, y1, bone) => {
    const geo = new THREE.CylinderGeometry(rTop, rBottom, y1 - y0, 18, 1, true, Math.PI - 2.35, 4.7);
    geo.scale(1, 1, 0.74);
    geo.translate(0, (y0 + y1) / 2, 0);
    pb.add(geo, bone, 'VEST_CANVAS');
  };
  vestShell(0.156, 0.164, spine.y - 0.050, spine.y + 0.160, 'spine');
  vestShell(0.150, 0.160, chest.y - 0.020, chest.y + 0.200, 'chest');

  // Four bellows pockets, proud of the shell, with darker flaps.
  for (const s of [1, -1]) {
    // Chest pockets (chest bone).
    pb.box(0.075, 0.085, 0.028, [s * 0.104, chest.y + 0.075, 0.095], 'chest', 'VEST_CANVAS', [0, -s * 0.38, 0]);
    pb.box(0.078, 0.030, 0.030, [s * 0.104, chest.y + 0.122, 0.096], 'chest', 'VEST_DARK', [0, -s * 0.38, 0]);
    // Large lower pockets (spine bone).
    pb.box(0.105, 0.115, 0.032, [s * 0.102, spine.y + 0.030, 0.093], 'spine', 'VEST_CANVAS', [0, -s * 0.36, 0]);
    pb.box(0.108, 0.032, 0.034, [s * 0.102, spine.y + 0.093, 0.094], 'spine', 'VEST_DARK', [0, -s * 0.36, 0]);
  }

  // ---------------------------------------------------------- head + face
  const skullC = add(head, [0, 0.075, 0.004]);
  pb.ball(skullC.toArray(), 0.093, 'head', 'SKIN', 10, 8, [0.92, 1.12, 0.98]);
  // Jaw / lower face.
  pb.ball(add(head, [0, 0.018, 0.016]).toArray(), 0.062, 'head', 'SKIN', 8, 6, [0.82, 0.72, 0.88]);
  // Nose: small, subtle, present.
  pb.ball(add(head, [0, 0.062, 0.090]).toArray(), 0.016, 'head', 'SKIN', 6, 5, [0.40, 0.75, 0.55]);
  for (const s of [1, -1]) {
    // Eyes, slightly proud of the skull surface (skull front at this
    // height is z ~0.095 relative to the head joint — eyes sit ON it).
    pb.ball(add(head, [s * 0.031, 0.082, 0.090]).toArray(), 0.0092, 'head', 'EYE', 6, 5);
    // Silver brows, thin boxes with a slight angle.
    pb.box(0.030, 0.005, 0.006, add(head, [s * 0.032, 0.098, 0.093]).toArray(), 'head', 'HAIR_SILVER', [0, -s * 0.15, s * 0.12]);
    // Ears.
    pb.ball(add(head, [s * 0.086, 0.068, 0.002]).toArray(), 0.016, 'head', 'SKIN', 6, 5, [0.45, 0.80, 0.65]);
  }

  // ---------------------------------------------------------- silver hair + braid
  // Cap: partial sphere, tilted back so the front hairline sits above the
  // brows while the back dips toward the nape.
  const cap = new THREE.SphereGeometry(0.0995, 14, 9, 0, Math.PI * 2, 0, Math.PI * 0.40);
  cap.scale(0.92, 1.12, 0.98);
  cap.rotateX(-0.18);
  cap.translate(skullC.x, skullC.y + 0.010, skullC.z - 0.004);
  pb.add(cap, 'head', 'HAIR_SILVER');
  // Back/side hair mass under the cap edge (pulled-back hair). Kept
  // high and back so the face stays open — an earlier, lower mass read
  // as a helmet over the whole head.
  pb.ball(add(head, [0, 0.075, -0.024]).toArray(), 0.088, 'head', 'HAIR_SILVER', 8, 6, [0.96, 0.98, 0.96]);
  // Braid root at the back of the head.
  pb.ball(add(head, [0.012, 0.058, -0.082]).toArray(), 0.034, 'head', 'HAIR_SILVER', 7, 5, [1, 1.1, 0.9]);

  // Braid: chain of flattened balls from the back of the head, over her
  // LEFT shoulder (+X), down the front of the chest to mid-chest. The
  // over-shoulder and front segments are tagged chest so they follow the
  // torso. Alternate small x offsets give the woven read.
  // Route: over the left shoulder, then down the front RIDING ON the
  // vest pockets (pocket fronts sit at z ~0.109, so the chain centers
  // at z ~0.118 — a z-0.10 route buried the links inside the pockets
  // and the visible remainder read as stray buttons).
  const braid = [
    { p: [0.132, chest.y + 0.165, 0.030], bone: 'chest' },
    { p: [0.128, chest.y + 0.112, 0.082], bone: 'chest' },
    { p: [0.120, chest.y + 0.058, 0.118], bone: 'chest' },
    { p: [0.123, chest.y + 0.006, 0.120], bone: 'chest' },
    { p: [0.119, chest.y - 0.044, 0.118], bone: 'chest' },
    { p: [0.121, chest.y - 0.090, 0.115], bone: 'chest' },
  ];
  // A thin continuous core runs under the links — without it the
  // spaced links read as separate white buttons on the vest. Links
  // alternate a slight Z tilt to suggest the braid's twist.
  for (let i = 0; i < braid.length - 1; i++) {
    pb.limb(braid[i].p, braid[i + 1].p, 0.0105, 0.0105, 'chest', 'HAIR_SILVER', 6);
  }
  braid.forEach((b, i) => {
    const g = new THREE.SphereGeometry(0.0145, 7, 5);
    g.scale(1, 1.45, 0.72);
    g.rotateZ(i % 2 ? 0.38 : -0.38);
    g.translate(b.p[0], b.p[1], b.p[2]);
    pb.add(g, b.bone, 'HAIR_SILVER');
  });
  // Hair tie at the braid end.
  pb.ball([0.120, chest.y - 0.112, 0.112], 0.010, 'chest', 'HAIR_DARK', 6, 5);

  // ---------------------------------------------------------- hat on her back
  // Wide-brim hat hanging behind the upper back from its chin strap:
  // brim plane ~20° off vertical, crown facing back-down.
  const hatM = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-1.85, 0, 0.08));
  hatM.setPosition(0, spine.y + 0.160, -0.175);
  pb.add(new THREE.CylinderGeometry(0.148, 0.148, 0.008, 18), 'spine', 'HAT', hatM);
  const crown = new THREE.CylinderGeometry(0.096, 0.109, 0.092, 14);
  crown.translate(0, 0.050, 0);
  pb.add(crown, 'spine', 'HAT', hatM);
  // Chin strap: two thin cords from the neck sides down to the hat.
  for (const s of [1, -1]) {
    pb.limb([s * 0.042, neck.y + 0.005, -0.030], [s * 0.030, spine.y + 0.190, -0.158], 0.0035, 0.0035, 'chest', 'LEATHER_DARK', 5);
  }

  // ---------------------------------------------------------- necklace
  const cord = new THREE.TorusGeometry(0.047, 0.0025, 4, 18);
  cord.rotateX(1.25);
  cord.translate(0, neck.y - 0.028, 0.020);
  pb.add(cord, 'chest', 'LEATHER_DARK');
  pb.ball([0, neck.y - 0.068, 0.048], 0.0085, 'chest', 'BRASS', 6, 5);

  // ---------------------------------------------------------- arms
  for (const side of ['L', 'R']) {
    const sh = J(`shoulder.${side}`), el = J(`elbow.${side}`), wr = J(`wrist.${side}`);
    // Shirt sleeve: shoulder ball + tapered upper arm to the elbow.
    pb.ball(sh.toArray(), 0.058, `upperarm.${side}`, 'SHIRT_KHAKI', 8, 6);
    pb.limb(sh.toArray(), el.toArray(), 0.052, 0.046, `upperarm.${side}`, 'SHIRT_KHAKI', 8);
    pb.ball(el.toArray(), 0.047, `upperarm.${side}`, 'SHIRT_KHAKI', 8, 6);
    // Rolled cuff band just below the elbow (shirt), then bare forearm.
    const foDir = V(wr).sub(V(el)).normalize();
    const cuffA = V(el).addScaledVector(foDir, 0.004);
    const cuffB = V(el).addScaledVector(foDir, 0.058);
    pb.limb(cuffA.toArray(), cuffB.toArray(), 0.0495, 0.0475, `forearm.${side}`, 'SHIRT_KHAKI', 8);
    pb.limb(el.toArray(), wr.toArray(), 0.040, 0.033, `forearm.${side}`, 'SKIN', 8);
    pb.ball(wr.toArray(), 0.033, `forearm.${side}`, 'SKIN', 8, 6, [1, 0.8, 1]);
    buildHand(pb, rig, side, 'SKIN');
  }

  // ---------------------------------------------------------- legs + boots
  for (const side of ['L', 'R']) {
    const hip = J(`hipJoint.${side}`), knee = J(`knee.${side}`), ank = J(`ankle.${side}`);
    pb.ball(hip.toArray(), 0.085, `thigh.${side}`, 'DENIM', 8, 6, [1, 0.9, 0.95]);
    pb.limb(hip.toArray(), knee.toArray(), 0.082, 0.062, `thigh.${side}`, 'DENIM', 9);
    pb.ball(knee.toArray(), 0.058, `shin.${side}`, 'DENIM', 8, 6);
    pb.limb(knee.toArray(), ank.toArray(), 0.058, 0.045, `shin.${side}`, 'DENIM', 9);
    // Jeans cuff band at the ankle.
    pb.limb(
      [ank.x, ank.y + 0.062, ank.z], [ank.x, ank.y + 0.010, ank.z],
      0.049, 0.0505, `shin.${side}`, 'DENIM_DARK', 8,
    );
    // Boot shaft (follows the shin) with lace bars across the front.
    // The shaft runs DOWN into the foot ball — stopping it at the
    // ankle joint left a visible gap and floating feet.
    pb.limb([ank.x, ank.y + 0.098, ank.z], [ank.x, 0.028, ank.z], 0.054, 0.051, `shin.${side}`, 'LEATHER', 8);
    for (let i = 0; i < 3; i++) {
      pb.box(0.055, 0.006, 0.012, [ank.x, ank.y + 0.042 + i * 0.021, ank.z + 0.049], `shin.${side}`, 'LEATHER_DARK', [-0.30, 0, 0]);
    }
    // Foot + toe cap + sole + heel.
    pb.ball([ank.x, 0.037, ank.z + 0.060], 0.055, `foot.${side}`, 'LEATHER', 8, 6, [0.75, 0.55, 1.9]);
    pb.ball([ank.x, 0.030, ank.z + 0.145], 0.048, `toe.${side}`, 'LEATHER', 8, 6, [0.78, 0.50, 1.1]);
    pb.box(0.082, 0.014, 0.235, [ank.x, 0.007, ank.z + 0.062], `foot.${side}`, 'LEATHER_DARK');
    pb.box(0.070, 0.030, 0.050, [ank.x, 0.015, ank.z - 0.028], `foot.${side}`, 'LEATHER_DARK');
  }

  const { group } = pb.build(SLOTS);
  group.name = 'marlowe';
  return { group, rig, triangles: countTriangles(group) };
}
