// @ts-nocheck
// VENDORED from mxmdgames/dig models/characters (modules/character-models)
// — see characters.ts header for provenance and the list of adaptations.
// Player first-person hands for BREAKING GROUND (concept-art/26).
//
// A standalone rigged pair meant to be framed by the first-person
// camera: bare SKIN_WARM forearms (skin below where a sleeve would
// roll), a dark glove cuff band, and fully articulated hands in dirty
// tan work gloves (GLOVE, with a GLOVE_DARK leather palm patch).
// Only the forearm + hand parts are built; the returned group still
// carries the full skeleton, which is harmless — the game shows only
// the arms. Bind A-pose; framing is the game's job.
import { Rig, PartBuilder, buildHand } from './rig';
import { SLOTS } from './materials';
import { countTriangles } from '../models/util';

export const STATUS = 'built';
export function buildPlayerHands() {
  const rig = new Rig(1.75, { handScale: 1.0 });
  const pb = new PartBuilder(rig);

  for (const side of ['L', 'R']) {
    const elbow = rig.joint(`elbow.${side}`);
    const wrist = rig.joint(`wrist.${side}`);
    const dir = wrist.clone().sub(elbow).normalize(); // forearm direction
    // Forearm stub: 0.30 m of bare skin running into the wrist.
    const start = wrist.clone().addScaledVector(dir, -0.30);
    pb.limb(start.toArray(), wrist.toArray(), 0.045, 0.038, `forearm.${side}`, 'SKIN_WARM', 7);
    // Glove cuff band, centered 0.10 m behind the wrist.
    const cuffA = wrist.clone().addScaledVector(dir, -0.155);
    const cuffB = wrist.clone().addScaledVector(dir, -0.045);
    pb.limb(cuffA.toArray(), cuffB.toArray(), 0.052, 0.052, `forearm.${side}`, 'GLOVE_DARK', 8);
    // Fully gloved articulated hand.
    buildHand(pb, rig, side, 'GLOVE');
    // Leather palm patch on the palm side (canonical -Z).
    pb.handBox(0.070, 0.085, 0.006, [0, 0.045, -0.013], `hand.${side}`, 'GLOVE_DARK', side);
  }

  const { group } = pb.build(SLOTS);
  group.name = 'player-hands';
  return { group, rig, triangles: countTriangles(group) };
}
