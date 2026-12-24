// @ts-nocheck
// VENDORED from mxmdgames/dig models/characters (modules/character-models)
// — see characters.ts header for provenance and the list of adaptations.
// Field-crew character for BREAKING GROUND (concept-art/40).
//
// Man, early 30s, average-athletic build: dark curly hair escaping under
// a charcoal baseball cap, short beard, dusty gray-green long-sleeve
// work shirt (two chest pockets, sleeves rolled to mid-forearm),
// olive-brown cargo pants with bellows pockets on both thighs, a pair of
// dark work gloves tucked into his LEFT belt loop, brown work boots.
// Bare hands (SKIN_WARM) — his gloves live on his belt.
//
// Built in world bind space on the shared Rig (see ../rig.js contract).
import * as THREE from 'three';
import { Rig, PartBuilder, buildHand } from './rig';
import { SLOTS } from './materials';
import { countTriangles } from '../models/util';

export const STATUS = 'built';
export function buildCrew() {
  const rig = new Rig(1.79, { hipHalf: 0.098, shoulderHalf: 0.196, handScale: 1.02 });
  const pb = new PartBuilder(rig);
  const J = (n) => rig.joint(n);
  const hipsY = J('hips').y;

  // ---------------------------------------------------------- pelvis
  // Cargo pants seat/hips (hips bone).
  pb.lathe(
    [[0.001, 0.0], [0.125, 0.012], [0.152, 0.07], [0.146, 0.14], [0.126, 0.21], [0.112, 0.255]],
    [0, 0], hipsY - 0.145, 'hips', 'CARGO', 10, [1.18, 0.80],
  );

  // ---------------------------------------------------------- shirt torso
  // Lower shirt (spine bone) and chest (chest bone): a plain work shirt,
  // no vest. Slight elliptical squash, wider than deep.
  pb.lathe(
    [[0.118, 0.0], [0.136, 0.05], [0.129, 0.11], [0.123, 0.175]],
    [0, 0], J('spine').y - 0.065, 'spine', 'SHIRT_DUST', 10, [1.22, 0.78],
  );
  pb.lathe(
    [[0.125, 0.0], [0.141, 0.06], [0.147, 0.12], [0.130, 0.19], [0.072, 0.245], [0.054, 0.262]],
    [0, 0], J('chest').y - 0.055, 'chest', 'SHIRT_DUST', 10, [1.25, 0.76],
  );
  // Open collar ring at the neck.
  pb.lathe(
    [[0.056, 0.0], [0.063, 0.030], [0.058, 0.052]],
    [0, 0.004], J('neck').y + 0.018, 'chest', 'SHIRT_DUST', 8, [1, 1],
  );
  // Two chest pockets with darker flaps.
  for (const s of [1, -1]) {
    const px = s * 0.076, py = J('chest').y + 0.095;
    pb.box(0.085, 0.100, 0.018, [px, py, 0.103], 'chest', 'SHIRT_DUST');
    pb.box(0.089, 0.030, 0.022, [px, py + 0.058, 0.104], 'chest', 'CARGO_DARK');
  }
  // Neck.
  pb.limb(J('neck').toArray(), J('head').toArray(), 0.046, 0.042, 'neck', 'SKIN_WARM', 8);

  // ---------------------------------------------------------- head
  const HJ = J('head');
  const headC = [HJ.x, HJ.y + 0.078, HJ.z + 0.004]; // skull center
  pb.ball(headC, 0.095, 'head', 'SKIN_WARM', 12, 10, [0.94, 1.10, 0.99]);
  // Jaw / chin mass.
  pb.ball([HJ.x, HJ.y + 0.016, HJ.z + 0.020], 0.062, 'head', 'SKIN_WARM', 8, 6, [0.88, 0.78, 0.90]);
  // Nose.
  pb.ball([HJ.x, HJ.y + 0.060, HJ.z + 0.090], 0.016, 'head', 'SKIN_WARM', 7, 5, [0.8, 1.15, 1.1]);
  // Eyes + brows.
  for (const s of [1, -1]) {
    pb.ball([HJ.x + s * 0.032, HJ.y + 0.084, HJ.z + 0.094], 0.009, 'head', 'EYE', 6, 5);
    pb.box(0.034, 0.007, 0.008, [HJ.x + s * 0.033, HJ.y + 0.105, HJ.z + 0.096], 'head', 'HAIR_DARK', [0, 0, s * -0.12]);
    // Ears.
    pb.ball([HJ.x + s * 0.087, HJ.y + 0.068, HJ.z], 0.018, 'head', 'SKIN_WARM', 6, 5, [0.45, 0.8, 0.65]);
  }
  // Short beard: a flattened shell hugging the jaw only (chin/jaw band,
  // kept low so it never reads as a mask). First pass reached mid-nose
  // and DID read as a mask — this one stays on the chin/jaw line.
  pb.ball([HJ.x, HJ.y - 0.008, HJ.z + 0.018], 0.070, 'head', 'HAIR_STUBBLE', 9, 7, [0.92, 0.55, 0.88]);
  // Dark curly hair: a cluster of small balls around the sides/back of
  // the skull, below the cap line, plus a couple at the nape.
  const curls = [
    // [x, y, z, r] relative to the skull center
    [-0.082, 0.030, -0.030, 0.028], [0.082, 0.030, -0.030, 0.028],
    [-0.088, 0.005, -0.010, 0.026], [0.088, 0.005, -0.010, 0.026],
    [-0.070, 0.045, -0.055, 0.027], [0.070, 0.045, -0.055, 0.027],
    [-0.045, 0.020, -0.078, 0.025], [0.045, 0.020, -0.078, 0.025],
    [0.000, 0.030, -0.088, 0.026],
    [-0.030, -0.045, -0.070, 0.022], [0.030, -0.045, -0.070, 0.022], // nape
    [-0.090, -0.020, 0.015, 0.023], [0.090, -0.020, 0.015, 0.023], // sideburn curls
  ];
  for (const [cx, cy, cz, r] of curls) {
    pb.ball([headC[0] + cx, headC[1] + cy, headC[2] + cz], r, 'head', 'HAIR_DARK', 6, 5);
  }

  // ---------------------------------------------------------- cap (head bone)
  // Crown: hemisphere squashed down, sitting on the skull.
  {
    // NOTE: the skull is y-scaled 1.10 (top at headC + 0.105), so the
    // crown must clear that — a 0.72-squashed first pass left the
    // skull poking through the cap, which read as a headband.
    const crown = new THREE.SphereGeometry(0.104, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.5);
    crown.scale(0.98, 0.95, 1.02);
    crown.translate(headC[0], headC[1] + 0.022, headC[2] - 0.002);
    pb.add(crown, 'head', 'CAP');
    // Brim: flattened half-disc over the front, tilted down ~12°.
    const brim = new THREE.CylinderGeometry(0.105, 0.105, 0.008, 12, 1, false, -Math.PI / 2, Math.PI);
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.22, 0, 0));
    m.setPosition(HJ.x, HJ.y + 0.128, HJ.z + 0.010);
    pb.add(brim, 'head', 'CAP', m);
    // Crown button.
    pb.ball([headC[0], headC[1] + 0.022 + 0.104 * 0.95, headC[2] - 0.002], 0.012, 'head', 'CAP', 6, 5);
  }

  // ---------------------------------------------------------- arms
  for (const side of ['L', 'R']) {
    const shoulder = J(`shoulder.${side}`), elbow = J(`elbow.${side}`), wrist = J(`wrist.${side}`);
    pb.ball(shoulder.toArray(), 0.064, `upperarm.${side}`, 'SHIRT_DUST', 8, 6);
    pb.limb(shoulder.toArray(), elbow.toArray(), 0.056, 0.048, `upperarm.${side}`, 'SHIRT_DUST', 8);
    pb.ball(elbow.toArray(), 0.044, `forearm.${side}`, 'SHIRT_DUST', 8, 6);
    // Sleeve rolled to mid-forearm: shirt for the first 45% from the
    // elbow, a rolled cuff band, then bare skin to the wrist.
    const p42 = elbow.clone().lerp(wrist, 0.42);
    const p45 = elbow.clone().lerp(wrist, 0.45);
    const p52 = elbow.clone().lerp(wrist, 0.52);
    pb.limb(elbow.toArray(), p45.toArray(), 0.046, 0.042, `forearm.${side}`, 'SHIRT_DUST', 8);
    pb.limb(p42.toArray(), p52.toArray(), 0.0495, 0.0495, `forearm.${side}`, 'CARGO_DARK', 8);
    pb.limb(p45.toArray(), wrist.toArray(), 0.040, 0.034, `forearm.${side}`, 'SKIN_WARM', 8);
    buildHand(pb, rig, side, 'SKIN_WARM'); // bare hands; his gloves are on his belt
  }

  // ---------------------------------------------------------- belt + gloves in the loop
  pb.lathe(
    [[0.150, 0.0], [0.154, 0.024], [0.150, 0.048]],
    [0, 0], hipsY + 0.062, 'hips', 'LEATHER_DARK', 10, [1.20, 0.82],
  );
  pb.box(0.052, 0.036, 0.014, [0, hipsY + 0.086, 0.124], 'hips', 'CARGO_DARK'); // buckle plate
  // Pair of dark work gloves tucked into his LEFT belt loop (+X side),
  // hanging at the left hip: two flattened palms + fingers + thumb nub.
  {
    const gx = 0.098 + 0.030, gy = hipsY - 0.100, gz = 0.020;
    // Back glove of the pair (peeking behind).
    pb.box(0.068, 0.088, 0.018, [gx + 0.006, gy - 0.006, gz - 0.026], 'hips', 'GLOVE_DARK', [0.10, 0, -0.20]);
    // Front glove: palm + four hanging fingers + thumb.
    pb.box(0.070, 0.090, 0.020, [gx, gy, gz], 'hips', 'GLOVE_DARK', [0.08, 0, -0.12]);
    const fingerTilt = [-0.10, -0.03, 0.04, 0.11];
    [-0.024, -0.008, 0.008, 0.024].forEach((fx, i) => {
      pb.box(0.0135, 0.052, 0.017, [gx + fx, gy - 0.068, gz + 0.004], 'hips', 'GLOVE_DARK', [0.08, 0, fingerTilt[i]]);
    });
    pb.box(0.016, 0.040, 0.017, [gx - 0.040, gy - 0.028, gz + 0.002], 'hips', 'GLOVE_DARK', [0.08, 0, 0.55]); // thumb
  }

  // ---------------------------------------------------------- legs + boots
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1;
    const hipJ = J(`hipJoint.${side}`), knee = J(`knee.${side}`), ankle = J(`ankle.${side}`), toe = J(`toe.${side}`);
    pb.ball(hipJ.toArray(), 0.088, `thigh.${side}`, 'CARGO', 8, 6);
    pb.limb(hipJ.toArray(), knee.toArray(), 0.088, 0.066, `thigh.${side}`, 'CARGO', 8);
    // Bellows cargo pocket on the OUTER thigh, with a darker flap.
    const mid = hipJ.clone().lerp(knee, 0.52);
    pb.box(0.030, 0.130, 0.110, [mid.x + s * 0.078, mid.y, mid.z], `thigh.${side}`, 'CARGO');
    pb.box(0.036, 0.042, 0.116, [mid.x + s * 0.080, mid.y + 0.052, mid.z], `thigh.${side}`, 'CARGO_DARK');
    pb.ball(knee.toArray(), 0.058, `shin.${side}`, 'CARGO', 8, 6);
    pb.limb(knee.toArray(), ankle.toArray(), 0.060, 0.047, `shin.${side}`, 'CARGO', 8);
    // Boot: leather shaft over the ankle, foot, toe, dark sole + heel.
    // Shaft runs down into the foot ball (ankle-height shafts left the
    // feet floating detached).
    pb.limb([ankle.x, 0.030, ankle.z], [ankle.x, ankle.y + 0.105, ankle.z], 0.052, 0.059, `shin.${side}`, 'LEATHER', 8);
    pb.ball([ankle.x, 0.042, 0.072], 0.058, `foot.${side}`, 'LEATHER', 8, 6, [0.78, 0.55, 1.65]);
    pb.ball(toe.toArray(), 0.042, `toe.${side}`, 'LEATHER', 8, 6, [0.85, 0.55, 1.0]);
    pb.box(0.086, 0.022, 0.260, [ankle.x, 0.013, 0.072], `foot.${side}`, 'LEATHER_DARK');
    pb.box(0.080, 0.030, 0.060, [ankle.x, 0.015, -0.032], `foot.${side}`, 'LEATHER_DARK');
  }

  const { group } = pb.build(SLOTS);
  group.name = 'crew';
  return { group, rig, triangles: countTriangles(group) };
}
