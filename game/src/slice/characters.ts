/**
 * characters.ts — rigged character integration for the slice.
 *
 * PROVENANCE. The character module was built on branch models/characters
 * (modules/character-models/) and is vendored VERBATIM into
 * ./characters/ (rig, grips, poses, materials, marlowe, crew, hands,
 * accessories, tools), the same way the bone models were vendored into
 * ./models/. The only changes inside the vendored files are import
 * paths (flattened folder; fossil slots/util resolve to the already-
 * vendored ./models/ copies) and a provenance header per file. All
 * integration logic — staging, pose routing, tool attachment, and the
 * hand-to-prop CONTACT SOLVER — lives in this file, the adapter layer.
 *
 * CONTACT SOLVER. The character crew's handoff flagged that in the
 * plaster-press and jacket-lift poses the hands hover slightly off the
 * prop: the pose library is authored bind-relative, without scene
 * knowledge. Where the scene knows the prop position (bench specimen,
 * jacketed bone), this adapter closes the gap mechanically: after a
 * pose is applied it measures the posed hand bone's world position and
 * translates the character so the hand lands ON the target point
 * (group Y shift clamped so feet never sink/float visibly). The
 * achieved gap is recorded in characterStats() — reported, not hidden.
 *
 * STAGING. The crew member exists in the field only, hidden until the
 * flip lift. The player first-person hands ride the shared camera and
 * carry the current tool in the grip socket for that tool.
 *
 * MARLOWE IS RETIRED AS A 3D CHARACTER (the owner's direction, 2026-12-23):
 * she is never built or staged. She reaches the player as a photo
 * portrait in the codec panel (src/codec/) with her recorded voice —
 * see CodecCall.ts. The Marlowe instances below stay null forever;
 * every staging/pose entry point already null-guards, so her old call
 * sites in sliceMain simply no-op, and the flip lift is the crew
 * member's alone. The vendored ./characters/marlowe.ts builder remains
 * in the tree for provenance but is no longer imported.
 *
 * THE CREW MEMBER IS THE RODIN PLAYER MODEL (2026-12-23): the code-
 * built crew (./characters/crew.ts, kept for provenance, no longer
 * imported) is replaced by the Rodin-generated player character —
 * game LOD 57,500 tris, 52-bone rig, real mocap clips (CMU, retargeted)
 * plus the Rodin Walk/BigJump — loaded by ./playerModel.ts and driven
 * through an AnimationMixer. Poses route to clips (see PLAYER_CLIPS);
 * the flip lift stages him at the bottom of the CrouchInspect squat
 * and the contact solver closes the remaining hand gap exactly as it
 * did for the code rig, with the gap reported in characterStats().
 */
import * as THREE from "three";
import { createPlayerCharacter } from "./playerModel";
import type { PlayerHandle } from "./playerModel";
// @ts-ignore vendored JS-style modules (see header)
import { buildPlayerHands } from "./characters/hands";
// @ts-ignore
import { POSES } from "./characters/poses";
// @ts-ignore
import { applyHandPose, attachTool } from "./characters/grips";
// @ts-ignore
import { buildTool } from "./characters/tools";
// @ts-ignore
import { buildAccessory } from "./characters/accessories";

export type CharacterId = "marlowe" | "crew";
export type PoseName =
  | "idle" | "walk" | "point"
  | "brush" | "trowel" | "pick" | "scribe" | "consolidant" | "plaster"
  | "lift-lead" | "lift-second";

export interface SpawnPoint {
  pos: THREE.Vector3;
  /** yaw in radians, same convention as the player (0 faces -Z) */
  yaw: number;
}

export const SPAWNS = {
  labMarlowe: { pos: new THREE.Vector3(0.85, 0, 0.55), yaw: -0.7 } as SpawnPoint,
  museumMarlowe: { pos: new THREE.Vector3(-2.4, 0, 3.1), yaw: 0.5 } as SpawnPoint,
} as const;

/** Yaw that faces a character from `from` toward `to` (player convention:
 *  forward = (-sin yaw, -cos yaw) in XZ). */
function yawFacing(from: THREE.Vector3, to: THREE.Vector3): number {
  return Math.atan2(-(to.x - from.x), -(to.z - from.z));
}

export function flipPairSpawns(centre: THREE.Vector3, radius: number): { lead: SpawnPoint; second: SpawnPoint } {
  const off = radius + 0.55;
  const leadPos = new THREE.Vector3(centre.x - off, centre.y, centre.z);
  const secondPos = new THREE.Vector3(centre.x + off, centre.y, centre.z);
  return {
    lead: { pos: leadPos, yaw: yawFacing(leadPos, centre) },
    second: { pos: secondPos, yaw: yawFacing(secondPos, centre) },
  };
}

export function fieldMarloweSpawn(centre: THREE.Vector3, radius: number): SpawnPoint {
  const pos = new THREE.Vector3(centre.x - radius - 1.1, centre.y, centre.z + radius + 0.9);
  return { pos, yaw: yawFacing(pos, centre) };
}

// ---------------------------------------------------------------------
// Instances
// ---------------------------------------------------------------------

interface CharInstance {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rig: any;
  group: THREE.Group;
  tris: number;
  toolR: THREE.Object3D | null;
  pose: PoseName;
  /** The Rodin player handle (crew instance only; null elsewhere). */
  player: PlayerHandle | null;
  /** Base torso entries of the current body pose, so the reach layer
   *  can compose on top (rig.applyPose entries are absolute). */
  baseHipsP: number;
  baseSpineX: number;
  baseChestX: number;
  /** Extra crouch (m, <= 0) the reach solver has layered on. */
  reachDy: number;
}

interface Opts {
  field: THREE.Scene;
  lab: THREE.Scene;
  museum: THREE.Scene;
  camera: THREE.Camera;
  groundY: (x: number, z: number) => number;
  heroBone: () => { centre: THREE.Vector3; radius: number } | null;
  labSpecimen: () => { centre: THREE.Vector3; radius: number };
}

let opts: Opts | null = null;
let marloweField: CharInstance | null = null;
let marloweLab: CharInstance | null = null;
let marloweMuseum: CharInstance | null = null;
let crewField: CharInstance | null = null;
let handsFP: CharInstance | null = null;
let place: "field" | "lab" | "museum" = "field";
let activeBone: { centre: THREE.Vector3; radius: number } | null = null;
let museumTarget: THREE.Vector3 | null = null;
let buildMs = 0;
const gaps: Record<string, number> = {};

const BODY_POSE: Record<PoseName, string> = {
  idle: "idle", walk: "idle", point: "point",
  brush: "kneelBrush", trowel: "trowelScrape", pick: "pickRaise",
  scribe: "airScribe", consolidant: "consolidant", plaster: "plasterPress",
  "lift-lead": "jacketLift", "lift-second": "jacketLift",
};

/** Tool + finger pose per character pose: [gripId, fingerR, fingerL]. */
const HAND_WORK: Record<PoseName, { tool: string | null; accessory: boolean; fr: string; fl: string }> = {
  idle: { tool: null, accessory: false, fr: "relaxed", fl: "relaxed" },
  walk: { tool: null, accessory: false, fr: "relaxed", fl: "relaxed" },
  point: { tool: null, accessory: false, fr: "point", fl: "relaxed" },
  brush: { tool: "brush", accessory: false, fr: "pinch", fl: "relaxed" },
  trowel: { tool: "trowel", accessory: false, fr: "power", fl: "relaxed" },
  pick: { tool: "pick", accessory: false, fr: "power", fl: "power" },
  scribe: { tool: "air-scribe", accessory: false, fr: "tripod", fl: "flat" },
  consolidant: { tool: "consolidant", accessory: true, fr: "squeeze", fl: "relaxed" },
  plaster: { tool: null, accessory: false, fr: "press", fl: "press" },
  "lift-lead": { tool: null, accessory: false, fr: "power", fl: "power" },
  "lift-second": { tool: null, accessory: false, fr: "power", fl: "power" },
};

function makeInstance(build: () => { group: THREE.Group; rig: unknown; triangles: number }): CharInstance {
  const r = build();
  r.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
  return {
    rig: r.rig, group: r.group, tris: r.triangles, toolR: null, pose: "idle", player: null,
    baseHipsP: 0, baseSpineX: 0, baseChestX: 0, reachDy: 0,
  };
}

/** The crew instance backed by the Rodin player model. The rig slot
 *  carries a thin adapter so the contact solver's hand lookups keep
 *  working (bone("hand.L"/"hand.R")); pose application itself routes
 *  through applyPlayerPose, and the reach layer through the player's
 *  setReach — the vendored pose-library calls never touch this rig. */
function makePlayerInstance(): CharInstance {
  const player = createPlayerCharacter();
  const adapter = {
    bone: (name: string) => player.bone(name),
    applyPose: () => undefined,
    lookAt: () => undefined,
  };
  const inst: CharInstance = {
    rig: adapter, group: player.group, tris: 0, toolR: null, pose: "idle", player,
    baseHipsP: 0, baseSpineX: 0, baseChestX: 0, reachDy: 0,
  };
  void player.readyPromise.then((ok) => {
    if (ok) inst.tris = player.triangles;
  });
  return inst;
}

function detachTool(inst: CharInstance): void {
  if (inst.toolR) {
    inst.toolR.parent?.remove(inst.toolR);
    inst.toolR = null;
  }
}

/**
 * ADDUCTION layer. The pose library's maps rotate the upper arms about
 * X only, so the wrists keep the bind A-pose's ~1.24 m lateral spread
 * in every pose (measured: idle, kneelBrush, airScribe, jacketLift all
 * leave the working hand ~0.62 m off the body axis). No hand can hold
 * a tool against a prop from there. The adapter merges a Z rotation
 * into each upperarm entry — negative Z adducts the LEFT arm, positive
 * the RIGHT (the library's own convention: abduction is +Z on L, -Z
 * on R) — bringing the hands in front of the body where the work is.
 * Values were tuned against numeric probes of the vendored rig.
 */
const ADDUCT: Partial<Record<PoseName, { L: number; R: number }>> = {
  idle: { L: -0.20, R: 0.20 },
  brush: { L: -0.15, R: 0.62 },
  trowel: { L: -0.10, R: 0.58 },
  pick: { L: -0.45, R: 0.45 },
  scribe: { L: -0.70, R: 0.60 },
  consolidant: { L: -0.40, R: 0.58 },
  plaster: { L: -0.52, R: 0.52 },
  "lift-lead": { L: -0.58, R: 0.58 },
  "lift-second": { L: -0.58, R: 0.58 },
  point: { L: 0, R: 0.35 },
};

type PoseMap = Record<string, [number, number, number] | { r: [number, number, number]; p: [number, number, number] }>;

/**
 * POSE LAYERS — per-pose euler adjustments merged over the library
 * map, for scene realities the library could not know:
 * - scribe: the library's airScribe works at waist height (wrist
 *   ~0.86 m), but the lab specimen sits on a 0.94 m bench with its
 *   centre at 1.26 m. This layer stands her straighter (spine/chest/
 *   neck un-lean) and swings both arms up to bench height (probed:
 *   wrist 0.86 -> ~1.18 m, steadying hand rises with it).
 */
const POSE_LAYERS: Partial<Record<PoseName, Record<string, [number, number, number]>>> = {
  scribe: {
    "upperarm.R": [-0.58, 0, 0], "upperarm.L": [-0.48, 0, 0],
    "forearm.R": [0.18, 0, 0], "forearm.L": [0.15, 0, 0],
    spine: [-0.14, 0, 0], chest: [-0.12, 0, 0],
    neck: [-0.10, 0, 0], head: [-0.12, 0, 0],
  },
};

function mergeEulerLayer(body: PoseMap, layer: Record<string, [number, number, number]>): void {
  for (const [key, d] of Object.entries(layer)) {
    const cur = body[key];
    if (!cur) { body[key] = [...d] as [number, number, number]; continue; }
    if (Array.isArray(cur)) {
      body[key] = [cur[0] + d[0], cur[1] + d[1], cur[2] + d[2]];
    } else {
      body[key] = { r: [cur.r[0] + d[0], cur.r[1] + d[1], cur.r[2] + d[2]], p: cur.p };
    }
  }
}

/**
 * Pose -> clip routing for the Rodin player. States that exist for the
 * crew in this build: standing by (idle), the flip lift, and the QA
 * gallery. The mocap clips carry their own hands/tools (the source
 * actors held real ones), so no vendored tool is attached; the finger
 * chains ride the clips. Fallbacks keep a pose honest when a clip is
 * absent: brush falls to the kneel, the kneel to the crouch sample.
 * The lift is a SAMPLE of CrouchInspect at the squat bottom (fraction
 * 0.44 — measured from the source motion: descent bottoms at source
 * frame 359 of the 250..500 window), frozen while the contact solver
 * walks the group so the hand midpoint lands on the jacket edge.
 */
const PLAYER_CLIPS: Record<PoseName, { clip: string; mode: "loop" | "sample"; at?: number; fallback?: string }> = {
  idle: { clip: "Idle", mode: "loop" },
  walk: { clip: "Walk", mode: "loop" },
  point: { clip: "Idle", mode: "loop" },
  brush: { clip: "BrushStroke", mode: "loop", fallback: "KneelDig" },
  trowel: { clip: "KneelDig", mode: "loop", fallback: "CrouchInspect" },
  pick: { clip: "PickSwing", mode: "loop" },
  scribe: { clip: "Idle", mode: "loop" },
  consolidant: { clip: "Idle", mode: "loop" },
  plaster: { clip: "CrouchInspect", mode: "sample", at: 0.44 },
  "lift-lead": { clip: "CrouchInspect", mode: "sample", at: 0.44 },
  "lift-second": { clip: "CrouchInspect", mode: "sample", at: 0.44 },
};

function applyPlayerPose(inst: CharInstance, pose: PoseName): void {
  const p = inst.player;
  if (!p) return;
  inst.pose = pose;
  inst.reachDy = 0;
  p.setReach(0);
  if (!p.ready) return; // pose is recorded; staging re-applies on lift calls
  const spec = PLAYER_CLIPS[pose];
  const clip = p.hasClip(spec.clip) ? spec.clip : spec.fallback;
  if (!clip || !p.hasClip(clip)) {
    if (p.hasClip("Idle")) p.playClip("Idle");
    return;
  }
  if (spec.mode === "sample") p.sampleClip(clip, spec.at ?? 0);
  else p.playClip(clip);
}

/** Apply a full pose (body + fingers + gripped tool) to an instance. */
function applyPoseTo(inst: CharInstance, pose: PoseName): void {
  if (inst.player) {
    applyPlayerPose(inst, pose);
    return;
  }
  inst.pose = pose;
  inst.reachDy = 0;
  const poses = POSES as unknown as Record<string, PoseMap>;
  const src = poses[BODY_POSE[pose]] ?? poses.idle;
  // deep-copy the two levels applyPose reads, then merge adduction
  const body: PoseMap = {};
  for (const [k, v] of Object.entries(src!)) {
    body[k] = Array.isArray(v) ? [...v] as [number, number, number]
      : { r: [...v.r] as [number, number, number], p: [...v.p] as [number, number, number] };
  }
  const layer = POSE_LAYERS[pose];
  if (layer) mergeEulerLayer(body, layer);
  const ad = ADDUCT[pose];
  if (ad) {
    for (const side of ["L", "R"] as const) {
      const key = `upperarm.${side}`;
      const cur = body[key];
      const r: [number, number, number] = cur
        ? (Array.isArray(cur) ? [...cur] as [number, number, number] : [...cur.r] as [number, number, number])
        : [0, 0, 0];
      r[2] += ad[side];
      body[key] = cur && !Array.isArray(cur) ? { r, p: cur.p } : r;
    }
  }
  const hips = body["hips"];
  inst.baseHipsP = hips && !Array.isArray(hips) ? hips.p[1] : 0;
  const spine = body["spine"];
  inst.baseSpineX = spine ? (Array.isArray(spine) ? spine[0] : spine.r[0]) : 0;
  const chest = body["chest"];
  inst.baseChestX = chest ? (Array.isArray(chest) ? chest[0] : chest.r[0]) : 0;
  inst.rig.applyPose(body);
  const hw = HAND_WORK[pose];
  applyHandPose(inst.rig, "R", hw.fr);
  applyHandPose(inst.rig, "L", hw.fl);
  detachTool(inst);
  if (hw.tool) {
    const toolGroup: THREE.Group = hw.accessory
      ? buildAccessory(hw.tool, "view") as THREE.Group
      : buildTool(hw.tool, "view") as THREE.Group;
    attachTool(inst.rig, toolGroup, hw.tool);
    inst.toolR = toolGroup;
  }
  inst.group.updateMatrixWorld(true);
}

// ---------------------------------------------------------------------
// Contact solver
// ---------------------------------------------------------------------

const _hw = new THREE.Vector3();

function handWorld(inst: CharInstance, side: "L" | "R"): THREE.Vector3 {
  inst.group.updateMatrixWorld(true);
  return inst.rig.bone(`hand.${side}`).getWorldPosition(new THREE.Vector3());
}

function handMidWorld(inst: CharInstance): THREE.Vector3 {
  return handWorld(inst, "L").add(handWorld(inst, "R")).multiplyScalar(0.5);
}

/** Layer the solver's crouch on top of the current body pose: hips
 *  drop further and the spine/chest pitch forward, composed against
 *  the base values captured in applyPoseTo (entries are absolute). */
function applyReach(inst: CharInstance): void {
  if (inst.reachDy >= 0) return;
  if (inst.player) {
    // The mocap squat is already in the clip; the reach layer only
    // leans the sampled pose further toward the work.
    inst.player.setReach(inst.reachDy);
    return;
  }
  const dy = inst.reachDy;
  inst.rig.applyPose({
    hips: { r: [0, 0, 0], p: [0, inst.baseHipsP + dy, 0] },
    spine: [inst.baseSpineX - dy * 0.35, 0, 0],
    chest: [inst.baseChestX - dy * 0.25, 0, 0],
  }, false);
  inst.group.updateMatrixWorld(true);
}

/**
 * Close the hand-to-prop gap: translate the character (XZ free, Y
 * clamped per step) and, when the hand still rides above the target,
 * crouch the character toward the work — hips drop up to 0.30 m with
 * a forward spine pitch — the way a person actually reaches down to
 * a jacket on the ground. Iterates to convergence; returns the
 * residual gap (m).
 */
function solveHandTo(inst: CharInstance, which: "L" | "R" | "mid", target: THREE.Vector3, _maxDy = 0.05): number {
  const measure = () => (which === "mid" ? handMidWorld(inst) : handWorld(inst, which));
  for (let i = 0; i < 4; i++) {
    const cur = measure();
    const d = target.clone().sub(cur);
    if (d.length() < 0.02) break;
    if (d.y < -0.03 && inst.reachDy > -0.42) {
      inst.reachDy = Math.max(-0.42, inst.reachDy + d.y * 0.8);
      applyReach(inst);
      continue;
    }
    inst.group.position.x += d.x;
    inst.group.position.z += d.z;
    inst.group.position.y += THREE.MathUtils.clamp(d.y, -0.04, 0.04);
    inst.group.updateMatrixWorld(true);
  }
  return measure().distanceTo(target);
}

function placeAt(inst: CharInstance, spawn: SpawnPoint, groundY: number | null): void {
  inst.group.position.copy(spawn.pos);
  if (groundY !== null) inst.group.position.y = groundY;
  inst.group.rotation.set(0, spawn.yaw, 0);
  inst.group.visible = true;
  inst.group.updateMatrixWorld(true);
}

// ---------------------------------------------------------------------
// Staging per place
// ---------------------------------------------------------------------

function stageField(): void {
  if (!opts) return;
  // the crew member stays hidden until the flip lift calls for him
  if (crewField) crewField.group.visible = false;
  if (!marloweField) return; // Marlowe retired (codec) — never staged
  const hero = opts.heroBone();
  if (hero) {
    const sp = fieldMarloweSpawn(hero.centre, hero.radius);
    placeAt(marloweField, sp, opts.groundY(sp.pos.x, sp.pos.z));
  } else {
    marloweField.group.position.set(-2, opts.groundY(-2, 2), 2);
    marloweField.group.visible = true;
  }
  applyPoseTo(marloweField, "idle");
}

function stageLab(): void {
  if (!opts || !marloweLab) return;
  const spec = opts.labSpecimen();
  // The seam file's guessed yaw faced her diagonally off the bench;
  // she works facing the specimen.
  const sp: SpawnPoint = {
    pos: SPAWNS.labMarlowe.pos.clone(),
    yaw: yawFacing(SPAWNS.labMarlowe.pos, spec.centre),
  };
  const surfGap = () => Math.max(0, handWorld(marloweLab!, "L").distanceTo(spec.centre) - spec.radius);

  // One full staging attempt at a given stance rotation: place, pose,
  // solve the scribe hand onto the specimen's facing side (slightly
  // below centre height — where a scribe works a bench specimen; the
  // tool tip reaches the last centimetres), then pivot about that
  // contact to bring the flat steadying hand as close as it reaches.
  const attempt = (stanceRot: number): { scribe: number; steady: number } => {
    placeAt(marloweLab!, sp, 0);
    applyPoseTo(marloweLab!, "scribe");
    const toHer = sp.pos.clone().sub(spec.centre);
    toHer.y = 0;
    toHer.normalize();
    if (stanceRot !== 0) {
      const c = Math.cos(stanceRot), s = Math.sin(stanceRot);
      const nx = toHer.x * c + toHer.z * s;
      const nz = -toHer.x * s + toHer.z * c;
      toHer.set(nx, 0, nz);
    }
    const target = spec.centre.clone()
      .addScaledVector(toHer, spec.radius * 0.90)
      .add(new THREE.Vector3(0, -spec.radius * 0.30, 0));
    const scribe = solveHandTo(marloweLab!, "R", target, 0.05);
    let bestGap = surfGap();
    let bestYaw = 0;
    for (const cand of [-0.5, -0.4, -0.3, -0.2, -0.1, 0.1, 0.2, 0.3, 0.4, 0.5]) {
      pivotYaw(marloweLab!, target, cand);
      const g = surfGap();
      if (g < bestGap) { bestGap = g; bestYaw = cand; }
      pivotYaw(marloweLab!, target, -cand);
    }
    if (bestYaw !== 0) pivotYaw(marloweLab!, target, bestYaw);
    return { scribe, steady: surfGap() };
  };

  // Head-on, her steadying hand cannot reach the specimen (the pose's
  // hands are ~0.9 m apart; the specimen is 0.6 m wide). Standing at
  // the bench corner — scribe on one face, flat hand on the adjacent
  // face — is both the real stance and the reachable one. Try the
  // corner stances and keep the best-scoring attempt.
  let bestRot = 0;
  let best = attempt(0);
  for (const rot of [-0.8, -0.55, 0.55]) {
    const r = attempt(rot);
    if (r.steady < best.steady - 0.02) { best = r; bestRot = rot; }
  }
  if (bestRot !== 0) best = attempt(bestRot);
  gaps.scribeHand = best.scribe;
  gaps.steadyHandToSurface = best.steady;

  // If the flat hand still cannot reach the specimen (arm length vs
  // stance distance — probed floor ~0.14 m), rest it on the BENCH
  // beside the specimen instead: the preparator's other real stance,
  // and the difference between a hand planted on a surface and a hand
  // hovering in air. Pivot about the scribe contact to the yaw that
  // puts the flat hand closest to the bench point, and record both
  // gaps honestly.
  if (best.steady > 0.15 && marloweLab) {
    // Bench-rest point at the azimuth her left hand ACTUALLY occupies
    // (deriving "her left" from the stance rotation by sign convention
    // put the point on the wrong side — measured, not derived).
    const lh = handWorld(marloweLab, "L");
    const dirL = lh.clone().sub(spec.centre);
    dirL.y = 0;
    const lenL = Math.max(dirL.length(), spec.radius * 1.2);
    dirL.normalize();
    const benchPoint = spec.centre.clone()
      .addScaledVector(dirL, Math.min(lenL, spec.radius * 1.6));
    benchPoint.y = 0.945; // bench top (PrepLab BENCH_TOP) + a fingertip
    // Pivot about the scribe hand's ACTUAL solved position (the best
    // attempt may have used a rotated stance, so recompute it live).
    const target = handWorld(marloweLab, "R");
    const benchGap = () => handWorld(marloweLab!, "L").distanceTo(benchPoint);
    let bestBench = benchGap();
    let bestYaw = 0;
    for (const cand of [-0.5, -0.4, -0.3, -0.2, -0.1, 0.1, 0.2, 0.3, 0.4, 0.5]) {
      pivotYaw(marloweLab, target, cand);
      const g = benchGap();
      if (g < bestBench) { bestBench = g; bestYaw = cand; }
      pivotYaw(marloweLab, target, -cand);
    }
    if (bestYaw !== 0) pivotYaw(marloweLab, target, bestYaw);
    gaps.steadyHandBench = benchGap();
    gaps.steadyHandToSurface = surfGap();
  }
}

/** Rotate a character about the vertical axis through `pivot` (world).
 *  Position and orientation use the SAME three.js R_y convention
 *  (x' = dx·cos + dz·sin, z' = −dx·sin + dz·cos) — a sign mismatch
 *  here previously swung the solved hand off its contact point. */
function pivotYaw(inst: CharInstance, pivot: THREE.Vector3, dyaw: number): void {
  const p = inst.group.position;
  const dx = p.x - pivot.x, dz = p.z - pivot.z;
  const c = Math.cos(dyaw), s = Math.sin(dyaw);
  p.x = pivot.x + dx * c + dz * s;
  p.z = pivot.z - dx * s + dz * c;
  inst.group.rotation.y += dyaw;
  inst.group.updateMatrixWorld(true);
}

function stageMuseum(): void {
  if (!marloweMuseum) return;
  // The seam file's guessed yaw (0.5) faced her away from the
  // pedestal arc; face her down the arc toward the mounts instead.
  const sp: SpawnPoint = {
    pos: SPAWNS.museumMarlowe.pos.clone(),
    yaw: yawFacing(SPAWNS.museumMarlowe.pos, new THREE.Vector3(0, 0, -1.2)),
  };
  placeAt(marloweMuseum, sp, 0);
  applyPoseTo(marloweMuseum, "idle");
}

/** Pose Marlowe kneeling at a field bone, brush in hand, brush hand
 *  solved onto the bone's top surface. Used by QA verification; the
 *  contact cutscene framing was composed for this spot. */
export function poseBrushAtField(centre: THREE.Vector3, radius: number): void {
  if (!opts || !marloweField) return;
  const sp = fieldMarloweSpawn(centre, radius);
  // kneeling works close: pull her in toward the bone edge
  sp.pos.lerp(centre, 0.45);
  sp.yaw = yawFacing(sp.pos, centre);
  placeAt(marloweField, sp, opts.groundY(sp.pos.x, sp.pos.z));
  applyPoseTo(marloweField, "brush");
  const target = centre.clone().add(new THREE.Vector3(0, radius * 0.8, 0));
  gaps.brushHand = solveHandTo(marloweField, "R", target, 0.12);
}

/** Pose the jacket lift at a field bone. It was a two-person lift
 *  (Marlowe lead + crew second); with Marlowe retired to the codec,
 *  the crew member lifts alone from the lead end, both hands solved
 *  onto the jacket's near top edge. */
export function poseLiftAtField(centre: THREE.Vector3, radius: number): void {
  if (!opts || !crewField) return;
  const pair = flipPairSpawns(centre, radius);
  const shellR = radius * 1.07;
  const lifters: [CharInstance, SpawnPoint, PoseName][] = [
    [crewField, pair.lead, "lift-lead"],
  ];
  for (const [inst, sp, pose] of lifters) {
    placeAt(inst, sp, opts.groundY(sp.pos.x, sp.pos.z));
    applyPoseTo(inst, pose);
    const dir = sp.pos.clone().sub(centre); dir.y = 0; dir.normalize();
    const target = centre.clone()
      .addScaledVector(dir, shellR * 0.85)
      .add(new THREE.Vector3(0, radius * 0.55, 0));
    const key = pose === "lift-lead" ? "liftLeadHands" : "liftSecondHands";
    gaps[key] = solveHandTo(inst, "mid", target, 0.08);
  }
}

// ---------------------------------------------------------------------
// Public API (the seams sliceMain already calls, now real)
// ---------------------------------------------------------------------

export function initCharacters(o: Opts): void {
  if (opts) return;
  opts = o;
  const t0 = performance.now();
  // Marlowe is NOT built: she is a codec portrait + voice now (see the
  // header note). marloweField / marloweLab / marloweMuseum stay null.
  // The crew member is the Rodin player model (loads async, inlined).
  crewField = makePlayerInstance();
  handsFP = makeInstance(buildPlayerHands as never);
  o.field.add(crewField.group);
  // FP hands ride the camera (the camera moves between scenes). The
  // character rig faces +Z; the camera looks down -Z, so the group is
  // turned PI about Y and then positioned from the MEASURED wrist
  // midpoint: wrists centred at (0, -0.20, -0.52) in camera space.
  // (The camera sits at the origin, unrotated, during build().)
  handsFP.group.traverse((m) => { if ((m as THREE.Mesh).isMesh) m.castShadow = false; });
  handsFP.group.rotation.set(0, Math.PI, 0);
  o.camera.add(handsFP.group);
  applyFPose("idle");
  {
    handsFP.group.updateMatrixWorld(true);
    const mid = handMidWorld(handsFP);
    handsFP.group.position.set(-mid.x, -0.20 - mid.y, -0.52 - mid.z);
    handsFP.group.updateMatrixWorld(true);
  }
  stageField();
  stageLab();
  stageMuseum();
  buildMs = Math.round(performance.now() - t0);
}

export function setCharacterPlace(next: "field" | "lab" | "museum"): void {
  place = next;
  if (next === "field") stageField();
  if (next === "lab") stageLab();
  if (next === "museum") stageMuseum();
  refreshHands();
}

export function setActiveBone(centre: THREE.Vector3, radius: number): void {
  activeBone = { centre: centre.clone(), radius };
}

export function setMuseumTarget(p: THREE.Vector3 | null): void {
  museumTarget = p ? p.clone() : null;
}

const poseLog: { who: CharacterId; pose: PoseName; at: number }[] = [];

export function playPose(who: CharacterId, pose: PoseName): void {
  poseLog.push({ who, pose, at: performance.now() });
  if (!opts) return;
  if (who === "crew") {
    if (crewField && (pose === "lift-second") && activeBone) {
      poseLiftAtField(activeBone.centre, activeBone.radius);
    }
    return;
  }
  // Marlowe: route to the instance in the current place.
  if (pose === "lift-lead") {
    if (activeBone) poseLiftAtField(activeBone.centre, activeBone.radius);
    return;
  }
  if (pose === "scribe") {
    if (marloweLab) { stageLab(); }
    return;
  }
  if (pose === "point") {
    if (marloweMuseum) applyPoseTo(marloweMuseum, "point");
    return;
  }
  const inst = place === "lab" ? marloweLab : place === "museum" ? marloweMuseum : marloweField;
  if (inst) applyPoseTo(inst, pose);
}

/** After a cutscene: crew steps away (hidden), Marlowe returns to the
 *  staging pose for the current place. */
export function releaseCutscenePoses(): void {
  if (crewField) crewField.group.visible = false;
  if (place === "field") stageField();
  else if (place === "lab") stageLab();
  else stageMuseum();
}

export function requestedPoses(): readonly { who: CharacterId; pose: PoseName; at: number }[] {
  return poseLog;
}

// ---------------------------------------------------------------------
// First-person hands
// ---------------------------------------------------------------------

/** FP holding pose: arms swung forward and ADDUCTED (negative Z on
 *  L, positive on R — the first framing attempt had the signs flipped
 *  and abducted the arms into the frame corners), elbows bent, so the
 *  gloved hands sit in the lower frame holding the tool out front. */
const FP_BODY = {
  "upperarm.L": [-1.02, 0, -0.55], "upperarm.R": [-1.02, 0, 0.55],
  "forearm.L": [-0.62, 0, 0], "forearm.R": [-0.62, 0, 0],
  "head": [0, 0, 0],
} as const;

function applyFPose(kind: "idle" | "work", toolId?: string): void {
  if (!handsFP) return;
  handsFP.rig.applyPose(FP_BODY as never);
  detachTool(handsFP);
  if (kind === "idle" || !toolId) {
    applyHandPose(handsFP.rig, "R", "relaxed");
    applyHandPose(handsFP.rig, "L", "relaxed");
    return;
  }
  if (toolId === "plaster") {
    applyHandPose(handsFP.rig, "R", "press");
    applyHandPose(handsFP.rig, "L", "press");
    return;
  }
  const gripFor: Record<string, { fingers: string; accessory: boolean }> = {
    shovel: { fingers: "power", accessory: false },
    pick: { fingers: "power", accessory: false },
    trowel: { fingers: "power", accessory: false },
    brush: { fingers: "pinch", accessory: false },
    "air-scribe": { fingers: "tripod", accessory: false },
    consolidant: { fingers: "squeeze", accessory: true },
  };
  const g = gripFor[toolId];
  if (!g) return;
  const toolGroup: THREE.Group = g.accessory
    ? buildAccessory(toolId, "view") as THREE.Group
    : buildTool(toolId, "view") as THREE.Group;
  attachTool(handsFP.rig, toolGroup, toolId);
  handsFP.toolR = toolGroup;
  applyHandPose(handsFP.rig, "R", g.fingers);
  applyHandPose(handsFP.rig, "L", toolId === "air-scribe" ? "flat" : "relaxed");
}

let fpTool = "shovel";
export function setFPTool(toolId: string): void {
  fpTool = toolId;
  refreshHands();
}

function refreshHands(): void {
  if (!handsFP || !opts) return;
  if (place === "museum") {
    handsFP.group.visible = false;
    return;
  }
  handsFP.group.visible = true;
  applyFPose("work", place === "lab" ? "air-scribe" : fpTool);
}

/** Per-frame: mentor lookAt (head tracks the player in the field and
 *  museum; in the lab her eyes stay on the work) + hands visibility
 *  during cutscenes. Targets arrive in world space; lookAt works in
 *  character-local space, so convert through the group. */
let lastCharTick = 0;

export function updateCharacters(view: { playerPos: THREE.Vector3; cine: boolean }): void {
  if (!opts) return;
  const now = performance.now();
  const dt = lastCharTick ? Math.min(0.05, (now - lastCharTick) / 1000) : 0;
  lastCharTick = now;
  if (crewField?.player) crewField.player.update(dt);
  if (handsFP) handsFP.group.visible = place !== "museum" && !view.cine;
  const look = (inst: CharInstance | null, worldTarget: THREE.Vector3) => {
    if (!inst || !inst.group.visible) return;
    const local = inst.group.worldToLocal(worldTarget.clone());
    inst.rig.lookAt([local.x, local.y, local.z]);
  };
  if (place === "field") look(marloweField, view.playerPos);
  else if (place === "museum") {
    if (marloweMuseum?.pose === "point" && museumTarget) look(marloweMuseum, museumTarget);
    else look(marloweMuseum, view.playerPos);
  }
  // lab: no lookAt — the airScribe pose keeps her head down on the work.
}

function meshCount(inst: CharInstance | null): number {
  if (!inst) return 0;
  let n = 0;
  inst.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) n++; });
  return n;
}

/** Resolve true once the Rodin player model has loaded (or the
 *  timeout expires — resolves false then; callers proceed either way
 *  and characterStats reports the load state honestly). */
export function whenPlayerReady(timeoutMs = 30000): Promise<boolean> {
  const p = crewField?.player;
  if (!p) return Promise.resolve(false);
  if (p.ready) return Promise.resolve(true);
  return Promise.race([
    p.readyPromise,
    new Promise<boolean>((r) => setTimeout(() => r(p.ready), timeoutMs)),
  ]);
}

/** Stage the player model at a spot running one clip — the QA
 *  gallery's entry point. Looping clips play; `at` samples a frozen
 *  fraction instead (used for the jump's airborne moment). */
export function stagePlayerClip(
  clip: string,
  spot: { pos: THREE.Vector3; yaw: number },
  at?: number,
): boolean {
  const p = crewField?.player;
  if (!p || !p.ready || !p.hasClip(clip) || !crewField) return false;
  placeAt(crewField, { pos: spot.pos, yaw: spot.yaw }, null);
  crewField.group.position.y = spot.pos.y;
  if (at !== undefined) p.sampleClip(clip, at);
  else p.playClip(clip, 0.05);
  return true;
}

export function playerClipNames(): string[] {
  return crewField?.player?.clips ?? [];
}

export function characterStats(): Record<string, unknown> {
  return {
    buildMs,
    // Marlowe's presentation since 2026-12-23: codec photo + voice,
    // zero triangles of 3D character. marloweTris stays reported (0)
    // so older QA comparisons read honestly.
    marlowePresentation: "codec",
    marloweTris: marloweField?.tris ?? 0,
    crewModel: crewField?.player ? "rodin-player-lod" : "none",
    playerReady: crewField?.player?.ready ?? false,
    playerClips: crewField?.player?.clips ?? [],
    playerRootMotion: crewField?.player?.rootMotion ?? {},
    crewTris: crewField?.tris ?? 0,
    handsTris: handsFP?.tris ?? 0,
    trisPerScene: {
      field: (marloweField?.tris ?? 0) + (crewField?.tris ?? 0),
      lab: marloweLab?.tris ?? 0,
      museum: marloweMuseum?.tris ?? 0,
    },
    meshes: {
      marlowe: meshCount(marloweField), crew: meshCount(crewField), hands: meshCount(handsFP),
    },
    contactGaps: { ...gaps },
    posesRequested: poseLog.length,
  };
}
