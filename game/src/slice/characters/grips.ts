// @ts-nocheck
// VENDORED from mxmdgames/dig models/characters (modules/character-models)
// — see characters.ts header for provenance and the list of adaptations.
// Grip sockets + hand poses: how tools sit IN hands.
//
// Every gripped tool has a grip socket here: the transform of the tool
// group (fossil 'view' variant — whose local origin IS the tool's grip
// center by the fossil contract) relative to the hand bone, expressed
// in hand-canonical space (origin at wrist, +Y to fingertips, palm
// facing -Z, thumb at +X on L / -X on R). Plus the finger pose that
// closes the hand on it.
//
// Orientation language (canonical):
//   power grip — handle runs across the palm (along canonical X),
//     working end exits the thumb side of the fist. Base rotation
//     R_y(+90°) for the right hand maps tool -Z to the thumb side
//     (-X); R_y(-90°) mirrors it for the left.
//   pencil grip — tool pinched between thumb/index/middle, shaft
//     running out past the fingertips, tilted toward the palm:
//     R_x(+0.85) tips tool -Z to (0, 0.75, -0.66) canonical.
// Per-tool `rot` values below are the FULL canonical euler for the
// primary (right) hand; attachTool mirrors Y/Z components for the
// left hand when a tool is held there instead.
import * as THREE from 'three';

// ------------------------------------------------------------------
// Finger poses. `curls` are [proximal, middle, distal] flexion in
// radians per finger (positive = curled toward the palm; the applier
// negates them about canonical X). `thumb` entries are raw euler
// deltas for thumb1..3 in thumb-local space — the thumb's bind frame
// is angled, so its poses are authored, not derived. s = side sign
// (+1 L, -1 R) flips the thumb's sideways (Z) component.
export const FINGER_POSES = {
  // Thumb opposition (thumb1 Z) was MEASURED with a numeric probe:
  // thumb1 = [0, 0, s * 0.80] with thumb2/3 curled puts the thumb tip
  // at canonical (∓0.018, 0.079, -0.060) on both hands — in front of
  // the index/middle pads, where an opposed thumb belongs. The first
  // authored tables used the opposite Z sign and the thumb never
  // opposed at all (it stuck out beside the hand in every grip shot).
  relaxed: {
    curls: { thumb: null, index: [0.28, 0.32, 0.22], middle: [0.30, 0.34, 0.24], ring: [0.32, 0.36, 0.25], pinky: [0.36, 0.40, 0.28] },
    thumb: (s) => [[0, 0, s * 0.25], [-0.15, 0, 0], [-0.10, 0, 0]],
  },
  power: { // wrapped on a 30-38 mm handle: shovel, pick, trowel, jacket edge
    curls: { thumb: null, index: [1.02, 1.12, 0.72], middle: [1.06, 1.16, 0.75], ring: [1.04, 1.14, 0.74], pinky: [1.00, 1.08, 0.70] },
    thumb: (s) => [[0, 0, s * 0.80], [-0.55, 0, s * 0.08], [-0.40, 0, s * 0.05]],
  },
  pinch: { // brush: pinched between thumb and index side, guided by middle
    curls: { thumb: null, index: [0.52, 0.48, 0.32], middle: [0.62, 0.58, 0.38], ring: [0.92, 0.95, 0.62], pinky: [1.02, 1.05, 0.70] },
    thumb: (s) => [[0, 0, s * 0.85], [-0.45, 0, s * 0.06], [-0.35, 0, 0]],
  },
  tripod: { // air scribe / dental pick: pencil tripod
    curls: { thumb: null, index: [0.68, 0.55, 0.30], middle: [0.74, 0.60, 0.34], ring: [1.00, 1.02, 0.66], pinky: [1.06, 1.08, 0.72] },
    thumb: (s) => [[0, 0, s * 0.82], [-0.48, 0, s * 0.06], [-0.38, 0, 0]],
  },
  flat: { // steadying hand: open, fingers nearly straight, palm down
    curls: { thumb: null, index: [0.10, 0.10, 0.07], middle: [0.11, 0.11, 0.08], ring: [0.12, 0.12, 0.08], pinky: [0.14, 0.14, 0.10] },
    thumb: (s) => [[0, 0, s * 0.15], [-0.06, 0, 0], [-0.04, 0, 0]],
  },
  squeeze: { // consolidant bottle: fingers curled on the bottle body
    curls: { thumb: null, index: [0.82, 0.88, 0.58], middle: [0.86, 0.92, 0.60], ring: [0.84, 0.90, 0.60], pinky: [0.80, 0.86, 0.56] },
    thumb: (s) => [[0, 0, s * 0.72], [-0.45, 0, s * 0.06], [-0.35, 0, 0]],
  },
  press: { // plaster/burlap: palm open, fingers together, pressing down
    curls: { thumb: null, index: [0.16, 0.13, 0.10], middle: [0.17, 0.14, 0.11], ring: [0.18, 0.15, 0.11], pinky: [0.20, 0.17, 0.13] },
    thumb: (s) => [[0, 0, s * 0.55], [-0.10, 0, 0], [-0.08, 0, 0]],
  },
  point: { // index extended, the rest folded
    curls: { thumb: null, index: [0.05, 0.05, 0.04], middle: [1.05, 1.10, 0.70], ring: [1.05, 1.12, 0.72], pinky: [1.02, 1.08, 0.70] },
    thumb: (s) => [[0, 0, s * 0.65], [-0.50, 0, 0], [-0.35, 0, 0]],
  },
};

// Pose map (rig.applyPose format) closing one hand into a named pose.
export function fingerPoseMap(side, poseName) {
  const pose = FINGER_POSES[poseName];
  if (!pose) throw new Error(`unknown finger pose: ${poseName}`);
  const s = side === 'L' ? 1 : -1;
  const map = {};
  for (const f of ['index', 'middle', 'ring', 'pinky']) {
    pose.curls[f].forEach((curl, i) => {
      map[`${f}${i + 1}.${side}`] = [-curl, 0, 0];
    });
  }
  pose.thumb(s).forEach((e, i) => { map[`thumb${i + 1}.${side}`] = e; });
  return map;
}

export function applyHandPose(rig, side, poseName) {
  rig.applyPose(fingerPoseMap(side, poseName), false);
}

// ------------------------------------------------------------------
// Grip sockets. pos/rot place the tool group's origin (its grip
// center) in hand-canonical space for the listed hand. Palm center
// sits near [0, 0.040, -0.004]; a wrapped handle's axis passes through
// it. `secondary` describes the other hand's job on two-hand tools:
// the full-body pose puts that hand at `toolPoint` (tool-local
// coordinates) and closes it with `fingerPose`.
const POWER_R = [0, Math.PI / 2, 0];       // power grip, right hand
const PENCIL = [0.85, 0, 0];               // pencil/pinch tilt

// Socket positions were tuned against a measured finger cage: with
// the power curls applied, the middle fingertip lands at canonical
// (y 0.069, z -0.069) — the cage a handle must occupy is centered
// near (0, 0.068, -0.026), NOT at the palm base. First-pass sockets at
// the palm base left every tool sitting behind the closing fingers.
export const GRIPS = {
  shovel: {
    hand: 'R', fingerPose: 'power',
    pos: [0, 0.068, -0.026], rot: POWER_R,
    // Left hand slides on the shaft, ~0.48 m from the D-grip.
    secondary: { hand: 'L', fingerPose: 'power', toolPoint: [0, 0, -0.48] },
  },
  pick: {
    hand: 'R', fingerPose: 'power',
    pos: [0, 0.068, -0.026], rot: POWER_R,
    secondary: { hand: 'L', fingerPose: 'power', toolPoint: [0, 0, -0.52] },
  },
  trowel: {
    hand: 'R', fingerPose: 'power',
    pos: [0, 0.068, -0.026], rot: POWER_R,
    secondary: null,
  },
  brush: {
    hand: 'R', fingerPose: 'pinch',
    pos: [-0.006, 0.082, -0.028], rot: PENCIL,
    secondary: null,
  },
  'air-scribe': {
    hand: 'R', fingerPose: 'tripod',
    pos: [-0.006, 0.080, -0.028], rot: PENCIL,
    // Other hand steadies the bone — posed flat, not on the tool.
    secondary: { hand: 'L', fingerPose: 'flat', toolPoint: null },
  },
  consolidant: { // accessory, built along +Y from its grip origin;
    // negative X tilt aims the +Y nozzle distal-palmar like a pencil
    hand: 'R', fingerPose: 'squeeze',
    pos: [0, 0.062, -0.024], rot: [-0.85, 0, 0],
    secondary: null,
  },
  'dental-pick': {
    hand: 'R', fingerPose: 'tripod',
    pos: [-0.006, 0.080, -0.028], rot: PENCIL,
    secondary: null,
  },
  // Bare-hand "tools": the plaster press and the jacket lift grip no
  // prop with a socket — the finger poses ARE the spec.
  'plaster-press': { hand: 'R', fingerPose: 'press', pos: null, rot: null, secondary: { hand: 'L', fingerPose: 'press', toolPoint: null } },
  'jacket-edge': { hand: 'R', fingerPose: 'power', pos: null, rot: null, secondary: { hand: 'L', fingerPose: 'power', toolPoint: null } },
};

// Attach a built tool group to a character's hand bone using the
// grip socket. The tool becomes a child of the hand bone: its origin
// (grip center) lands at the socket position with the socket
// orientation. For the left hand, Y and Z euler components mirror.
export function attachTool(rig, toolGroup, gripId, sideOverride = null) {
  const grip = GRIPS[gripId];
  if (!grip) throw new Error(`unknown grip: ${gripId}`);
  if (!grip.pos) throw new Error(`grip ${gripId} has no socket (bare-hand pose)`);
  const side = sideOverride ?? grip.hand;
  const hand = rig.bone(`hand.${side}`);
  const mirror = side !== grip.hand; // authored for grip.hand; flip X-side components otherwise
  const [rx, ry, rz] = grip.rot;
  toolGroup.position.set(mirror ? -grip.pos[0] : grip.pos[0], grip.pos[1], grip.pos[2]);
  toolGroup.rotation.set(rx, mirror ? -ry : ry, mirror ? -rz : rz);
  hand.add(toolGroup);
  return toolGroup;
}
