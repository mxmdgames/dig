/** (A) Sites and specimens as data. A second site = a second object in SITES.
 *
 * Vendored from the Claude round-2 code kit (ai-consults/claude-code-round2)
 * with the PORT placeholders filled from this build's real source:
 *  - legacyIds: the siteId the slice writes today — sliceMain.ts
 *    collectSave() ("hell-creek-slice-1").
 *  - strata names/tops: strata.ts STRATA (tops [4.15, 6.35], names
 *    "channel sandstone" / "floodplain mudstone" / "topsoil").
 *  - volume dims/cell/origin: strata.ts WORLD ([57,22,57], 0.5,
 *    [-14,0,-14]).
 *  - surfaceHeight: strata.ts surfaceHeight, imported verbatim (one
 *    source of truth — the descriptor references the build's function).
 *  - bones: bones.ts TREX_PARTIAL — world positions via boneWorldPosition
 *    (SKELETON_ORIGIN + pack offsets), rotations are boneMatrix()'s
 *    Euler arguments (pitch, yaw, roll, composed "YXZ") in radians.
 *    `model` names the vendored procedural builder (models/
 *    tyrannosaurus-rex.ts, keyed by bone type) — this build loads no
 *    per-bone GLB files.
 *  - gateBoneId: "trex-neck-vertebra" — the marked bone the QA harness
 *    stages and the first publication (FINISH-NOTES).
 *  - jacket thresholds: jacket.ts advanceStage — exposure >= 0.9 to
 *    leave "buried", trench >= 0.8, undercut >= 0.7, plaster
 *    (jacketCoverage) >= 0.8 to reach "jacket".
 */
import type { Vec3 } from '../kit/volume';
import { surfaceHeight } from '../strata';

export interface Stratum { id: string; name: string; top: number }   // top of bed, m; deepest first
export interface BoneDef {
  id: string; name: string;
  model: string;                       // GLB url (here: the build's procedural model source)
  position: Vec3; rotation: Vec3;      // world, radians XYZ
}
export interface JacketRules { exposure: number; trench: number; undercut: number; plaster: number }
export interface SiteDef {
  id: string;
  legacyIds: string[];                 // ids written by older saves
  formation: string;
  strata: Stratum[];
  volume: { dims: Vec3; cell: number; origin: Vec3 };
  surfaceHeight(x: number, z: number): number;
  specimen: { taxon: string; bones: BoneDef[]; gateBoneId: string };
  jacket: JacketRules;
}

const D = Math.PI / 180; // bones.ts pack orientations are degrees

export const HELL_CREEK: SiteDef = {
  id: 'hell-creek-01',
  legacyIds: ['hell-creek-slice-1'],   // the siteId today's saves write (sliceMain collectSave)
  formation: 'hell-creek',
  strata: [                            // strata.ts STRATA, deepest first
    { id: 'channel-sandstone', name: 'channel sandstone', top: 4.15 },
    { id: 'floodplain-mudstone', name: 'floodplain mudstone', top: 6.35 },
    { id: 'topsoil', name: 'topsoil', top: Infinity },
  ],
  volume: { dims: [57, 22, 57], cell: 0.5, origin: [-14, 0, -14] },   // strata.ts WORLD
  surfaceHeight,                       // strata.ts surfaceHeight, verbatim
  specimen: {
    taxon: 'Tyrannosaurus rex',
    bones: [                           // bones.ts TREX_PARTIAL, world transforms via boneMatrix()
      { id: 'trex-skull', name: 'Skull', model: 'models/tyrannosaurus-rex.ts:skull', position: [6.75, 3.63, -0.6], rotation: [-6 * D, 8 * D, 78 * D] },
      { id: 'trex-jaw', name: 'Lower jaw', model: 'models/tyrannosaurus-rex.ts:jaw', position: [6.7, 3.38, -0.32], rotation: [-2 * D, 14 * D, 65 * D] },
      { id: 'trex-tooth', name: 'Tooth', model: 'models/tyrannosaurus-rex.ts:tooth', position: [6.25, 3.34, -0.9], rotation: [0, 40 * D, 0] },
      { id: 'trex-neck-vertebra', name: 'Neck vertebra', model: 'models/tyrannosaurus-rex.ts:vertebra', position: [7.7, 3.58, -0.55], rotation: [0, 4 * D, 80 * D] },
      { id: 'trex-scapula', name: 'Shoulder blade', model: 'models/tyrannosaurus-rex.ts:scapula', position: [8.7, 3.53, -0.2], rotation: [10 * D, 20 * D, 70 * D] },
      { id: 'trex-forelimb', name: 'Forelimb (two-fingered arm)', model: 'models/tyrannosaurus-rex.ts:forelimb', position: [8.9, 3.4, -0.05], rotation: [-4 * D, 35 * D, 40 * D] },
      { id: 'trex-dorsal-vertebra-1', name: 'Back vertebra I', model: 'models/tyrannosaurus-rex.ts:vertebra', position: [9.5, 3.63, -0.6], rotation: [0, 2 * D, 82 * D] },
      { id: 'trex-rib-1', name: 'Rib I', model: 'models/tyrannosaurus-rex.ts:rib', position: [9.7, 3.58, -0.05], rotation: [25 * D, 75 * D, 0] },
      { id: 'trex-rib-2', name: 'Rib II', model: 'models/tyrannosaurus-rex.ts:rib', position: [10.3, 3.56, -1.05], rotation: [25 * D, 75 * D, 0] },
      { id: 'trex-dorsal-vertebra-2', name: 'Back vertebra II', model: 'models/tyrannosaurus-rex.ts:vertebra', position: [10.7, 3.61, -0.65], rotation: [0, 2 * D, 82 * D] },
    ],
    gateBoneId: 'trex-neck-vertebra',
  },
  jacket: { exposure: 0.9, trench: 0.8, undercut: 0.7, plaster: 0.8 },   // jacket.ts advanceStage
};

export const SITES: Record<string, SiteDef> = { [HELL_CREEK.id]: HELL_CREEK };

export function findSite(id: string, sites = SITES): SiteDef | undefined {
  return sites[id] ?? Object.values(sites).find(s => s.legacyIds.includes(id));
}

export function validateSite(s: SiteDef): string[] {
  const out: string[] = [];
  const tops = s.strata.map(b => b.top);
  if (!tops.length || tops.some((t, i) => i > 0 && !(t > tops[i - 1]!))) out.push('strata tops must ascend');
  const ids = s.specimen.bones.map(b => b.id);
  if (new Set(ids).size !== ids.length) out.push('duplicate bone id');
  if (!ids.includes(s.specimen.gateBoneId)) out.push('gate bone is not in the bone list');
  return out;
}

export interface JacketState { exposure: number; trench: number; undercut: number; plaster: number }

/** The explicit "not yet safe" state. One calm message: the first thing to fix. null = safe to flip. */
export function jacketBlocker(rules: JacketRules, s: JacketState): { step: keyof JacketRules; message: string } | null {
  const text: Record<keyof JacketRules, string> = {
    exposure: 'More of the upper surface needs to be visible before we cover it.',
    trench: 'The trench does not go all the way round yet.',
    undercut: 'The pedestal is still too broad underneath to part cleanly.',
    plaster: 'There is a gap in the jacket. It will not hold the block yet.',
  };
  for (const step of ['exposure', 'trench', 'undercut', 'plaster'] as const)
    if (!(s[step] >= rules[step])) return { step, message: text[step] };
  return null;
}
