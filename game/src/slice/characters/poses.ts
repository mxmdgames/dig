// @ts-nocheck
// VENDORED from mxmdgames/dig models/characters (modules/character-models)
// — see characters.ts header for provenance and the list of adaptations.
// Full-body pose library — bind-relative pose maps for rig.applyPose.
//
// Sign conventions (bind pose: facing +Z, bones' local axes = world
// axes except hands/thumbs):
//   torso/head pitch forward (lean / look down) = +X rotation
//   limbs swing forward = -X rotation (they point down)
//   knee bend (heel back) = +X on shin; elbow bend (hand forward) = -X
//   arm abduction (raise out to the side) = +Z on L, -Z on R
// Hips entries use { p: [x, y, z], r: [...] } — p is a position offset
// in meters from bind (kneeling drops the hips a long way).
//
// These are working poses for cutscenes and verification shots, tuned
// against the pose-sheet screenshots, not motion capture. Marlowe's
// technique poses keep the working hand low and close to the body —
// she is an expert demonstrating, not performing.

const both = (fn) => ({ ...fn('L', 1), ...fn('R', -1) });

export const POSES = {
  idle: {
    'upperarm.L': [0.03, 0, 0.03], 'upperarm.R': [0.03, 0, -0.03],
    'forearm.L': [-0.10, 0, 0], 'forearm.R': [-0.10, 0, 0],
    'head': [0.02, 0, 0],
  },

  // Kneeling on the right knee, left foot planted, right hand working
  // low in front — the brush-stroke demonstration pose.
  kneelBrush: {
    hips: { p: [0, -0.44, 0.03], r: [0.10, 0, 0] },
    'thigh.R': [-0.18, 0, 0], 'shin.R': [1.92, 0, 0], 'foot.R': [1.15, 0, 0], 'toe.R': [0.5, 0, 0],
    'thigh.L': [-1.12, 0, 0], 'shin.L': [1.28, 0, 0], 'foot.L': [0.06, 0, 0],
    spine: [0.20, 0, 0], chest: [0.24, 0, 0],
    neck: [0.16, 0, 0], head: [0.22, 0, 0],
    'upperarm.R': [-0.82, 0, -0.10], 'forearm.R': [-0.30, 0, 0],
    'upperarm.L': [-0.52, 0, 0.12], 'forearm.L': [-0.55, 0, 0],
  },

  // Standing hinge, right hand scraping low in front.
  trowelScrape: {
    hips: { p: [0, -0.04, 0], r: [0.06, 0, 0] },
    'thigh.L': [-0.10, 0, 0], 'thigh.R': [-0.10, 0, 0],
    'shin.L': [0.10, 0, 0], 'shin.R': [0.10, 0, 0],
    spine: [0.36, 0, 0], chest: [0.30, 0, 0],
    neck: [0.10, 0, 0], head: [0.16, 0, 0],
    'upperarm.R': [-0.72, 0, -0.08], 'forearm.R': [-0.34, 0, 0],
    'upperarm.L': [0.18, 0, 0.10], 'forearm.L': [-0.22, 0, 0],
  },

  // Rock pick, phase 1: raised, controlled, both hands on the haft.
  pickRaise: {
    hips: { p: [0, -0.02, 0], r: [-0.03, 0, 0] },
    spine: [-0.06, 0, 0], chest: [-0.04, 0, 0],
    neck: [-0.06, 0, 0], head: [-0.08, 0, 0],
    'upperarm.R': [-2.15, 0, -0.18], 'forearm.R': [-0.42, 0, 0],
    'upperarm.L': [-1.80, 0, 0.30], 'forearm.L': [-0.85, 0, 0],
    'thigh.L': [-0.08, 0, 0], 'thigh.R': [0.06, 0, 0],
    'shin.L': [0.08, 0, 0], 'shin.R': [0.08, 0, 0],
  },

  // Rock pick, phase 2: the strike lands, torso hinged, arms followed
  // through down-forward. Controlled — this is overburden work, not a
  // golf swing.
  pickStrike: {
    hips: { p: [0, -0.07, 0], r: [0.10, 0, 0] },
    spine: [0.30, 0, 0], chest: [0.26, 0, 0],
    neck: [0.08, 0, 0], head: [0.10, 0, 0],
    'upperarm.R': [-0.88, 0, -0.10], 'forearm.R': [-0.14, 0, 0],
    'upperarm.L': [-0.78, 0, 0.14], 'forearm.L': [-0.30, 0, 0],
    'thigh.L': [-0.16, 0, 0], 'thigh.R': [-0.16, 0, 0],
    'shin.L': [0.18, 0, 0], 'shin.R': [0.18, 0, 0],
  },

  // At the prep bench: right hand scribing, left hand flat on the
  // specimen steadying it, eyes down on the work.
  airScribe: {
    hips: { p: [0, -0.03, 0], r: [0.04, 0, 0] },
    spine: [0.22, 0, 0], chest: [0.20, 0, 0],
    neck: [0.18, 0, 0], head: [0.26, 0, 0],
    'upperarm.R': [-0.55, 0, -0.12], 'forearm.R': [-0.98, 0, 0],
    'upperarm.L': [-0.50, 0, 0.12], 'forearm.L': [-0.78, 0, 0],
  },

  // Consolidant: bottle in the right hand, nozzle down at the bone;
  // left hand cupped under the work area.
  consolidant: {
    hips: { p: [0, -0.03, 0], r: [0.05, 0, 0] },
    spine: [0.24, 0, 0], chest: [0.20, 0, 0],
    neck: [0.12, 0, 0], head: [0.20, 0, 0],
    'upperarm.R': [-0.58, 0, -0.10], 'forearm.R': [-0.52, 0, 0],
    'upperarm.L': [-0.46, 0, 0.14], 'forearm.L': [-0.85, 0, 0],
  },

  // Both palms pressing plaster/burlap down over a jacket.
  plasterPress: {
    hips: { p: [0, -0.13, 0], r: [0.12, 0, 0] },
    'thigh.L': [-0.22, 0, 0], 'thigh.R': [-0.22, 0, 0],
    'shin.L': [0.24, 0, 0], 'shin.R': [0.24, 0, 0],
    spine: [0.52, 0, 0], chest: [0.38, 0, 0],
    neck: [0.08, 0, 0], head: [0.14, 0, 0],
    'upperarm.R': [-0.78, 0, -0.14], 'forearm.R': [-0.22, 0, 0],
    'upperarm.L': [-0.78, 0, 0.14], 'forearm.L': [-0.22, 0, 0],
  },

  // Jacket lift/carry: knees bent, back flattish, both hands gripping
  // the jacket's near edge at thigh height. Used by BOTH characters,
  // facing each other across the jacket.
  jacketLift: {
    hips: { p: [0, -0.19, 0], r: [0.14, 0, 0] },
    'thigh.L': [-0.48, 0, 0.02], 'thigh.R': [-0.48, 0, -0.02],
    'shin.L': [0.52, 0, 0], 'shin.R': [0.52, 0, 0],
    'foot.L': [-0.06, 0, 0], 'foot.R': [-0.06, 0, 0],
    spine: [0.30, 0, 0], chest: [0.22, 0, 0],
    neck: [0.06, 0, 0], head: [0.08, 0, 0],
    'upperarm.R': [-0.55, 0, -0.08], 'forearm.R': [-0.38, 0, 0],
    'upperarm.L': [-0.55, 0, 0.08], 'forearm.L': [-0.38, 0, 0],
  },

  // The mentor point: right arm extended at the specimen, head turned
  // to the player (pair with rig.lookAt for the exact target).
  point: {
    'upperarm.R': [-1.32, 0, -0.06], 'forearm.R': [-0.06, 0, 0],
    'upperarm.L': [0.04, 0, 0.05], 'forearm.L': [-0.12, 0, 0],
    chest: [0.04, -0.14, 0], spine: [0.02, -0.06, 0],
  },
};

// Walk cycle: pose maps at phases 0, 0.25, 0.5, 0.75 of one stride,
// sampled with smooth interpolation between keys. Baseline only —
// root motion (forward travel) is the game's job.
export function walkPose(phase) {
  const t = ((phase % 1) + 1) % 1;
  const swing = Math.sin(t * Math.PI * 2);
  const swing2 = Math.sin(t * Math.PI * 2 + Math.PI);
  const lift = (p) => Math.max(0, Math.sin(p * Math.PI * 2));
  return {
    hips: { p: [0, -0.025 - 0.012 * Math.abs(Math.cos(t * Math.PI * 2)), 0], r: [0.03, 0.06 * swing, 0.02 * swing] },
    'thigh.L': [0.48 * swing, 0, 0], 'thigh.R': [0.48 * swing2, 0, 0],
    'shin.L': [0.18 + 0.55 * lift(t + 0.5), 0, 0], 'shin.R': [0.18 + 0.55 * lift(t), 0, 0],
    'foot.L': [-0.10 * swing, 0, 0], 'foot.R': [-0.10 * swing2, 0, 0],
    'upperarm.L': [0.34 * swing2, 0, 0.04], 'upperarm.R': [0.34 * swing, 0, -0.04],
    'forearm.L': [-0.22, 0, 0], 'forearm.R': [-0.22, 0, 0],
    chest: [0.03, -0.05 * swing, 0],
  };
}

export const POSE_NAMES = [...Object.keys(POSES), 'walk'];
