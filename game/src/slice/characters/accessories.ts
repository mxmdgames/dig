// @ts-nocheck
// VENDORED from mxmdgames/dig models/characters (modules/character-models)
// — see characters.ts header for provenance and the list of adaptations.
// Accessories — consolidant squeeze bottle + dental pick (ref 41).
// ONE MODELER owns this file. Same frame conventions as the fossil
// tools (modules/fossil-models/tools.js):
//   variant 'view'   — origin at the grip center, item extends toward
//                      -Z (away from the holder), +Y up.
//   variant 'placed' — resting in the world: origin at ground center
//                      under the item's middle, long axis along +X.
// Materials only from ./materials.js SLOTS (fossil slots + BOTTLE).
// Budget: 800 tris each, either variant.
//
// EXCEPTION — consolidant bottle in 'view': a squeeze bottle is gripped
// around its body with the nozzle pointing UP, so the view variant is
// built along +Y from the grip origin (body below/around the origin,
// nozzle above it) instead of extending toward -Z. The 'placed'
// variant lays the bottle on its side along +X on the ground.
import * as THREE from 'three';
import { SLOTS } from './materials';

export const STATUS = 'built';
export const ACCESSORIES = ['consolidant', 'dental-pick'];

// ---------------------------------------------------------------- frames

function makeFrame(variant, centerD, baseY) {
  if (variant === 'view') {
    return {
      placed: false, baseY: 0,
      along: new THREE.Vector3(0, 0, -1),
      lat: new THREE.Vector3(1, 0, 0),
      up: new THREE.Vector3(0, 1, 0),
      pos: (d, l, u) => new THREE.Vector3(l, u, -d),
    };
  }
  return {
    placed: true, baseY,
    along: new THREE.Vector3(1, 0, 0),
    lat: new THREE.Vector3(0, 0, 1),
    up: new THREE.Vector3(0, 1, 0),
    pos: (d, l, u) => new THREE.Vector3(d - centerD, baseY + u, l),
  };
}

function bake(geo, xAxis, yAxis, zAxis, origin) {
  const m = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
  m.setPosition(origin);
  geo.applyMatrix4(m);
  return geo;
}

function neg(v) { return v.clone().negate(); }

// ---------------------------------------------------------------- helpers

function mesh(group, geo, mat) {
  const m = new THREE.Mesh(geo, SLOTS[mat]);
  group.add(m);
  return m;
}

// Cylinder whose axis runs along the tool (d direction).
function cylAlong(group, f, mat, rNear, rFar, len, seg, dCenter, l = 0, u = 0) {
  const geo = new THREE.CylinderGeometry(rFar, rNear, len, seg);
  bake(geo, f.lat, f.along, f.up, f.pos(dCenter, l, u));
  return mesh(group, geo, mat);
}

// Lathe profile: pts = [[radius, d], ...], revolved around the tool axis.
function lathe(group, f, mat, pts, seg, d0 = 0) {
  const v = pts.map(([r, d]) => new THREE.Vector2(Math.max(r, 0.0001), d));
  const geo = new THREE.LatheGeometry(v, seg);
  bake(geo, f.lat, f.along, f.up, f.pos(d0, 0, 0));
  return mesh(group, geo, mat);
}

// Torus ring around the tool axis.
function ringAround(group, f, mat, radius, tubeR, radSeg, tubSeg, d, l = 0, u = 0) {
  const geo = new THREE.TorusGeometry(radius, tubeR, radSeg, tubSeg);
  bake(geo, f.lat, f.up, neg(f.along), f.pos(d, l, u));
  return mesh(group, geo, mat);
}

// Smooth tube through (d, lat, up) points.
function tube(group, f, mat, pts, radius, tubSeg, radSeg) {
  const v = pts.map(([d, l, u]) => f.pos(d, l, u));
  const curve = new THREE.CatmullRomCurve3(v);
  const geo = new THREE.TubeGeometry(curve, tubSeg, radius, radSeg, false);
  return mesh(group, geo, mat);
}

// ------------------------------------------------------- consolidant bottle
// ~0.16 m translucent-white squeeze bottle (BOTTLE slot): rounded-
// shoulder lathe body, ribbed nozzle cap, long pointed nozzle tip.
// Built along +Y with its base at y = 0 inside an inner group; the
// variant wrappers orient it (see the header exception).

function buildConsolidant(variant) {
  const view = variant === 'view';
  const seg = view ? 14 : 10;
  const inner = new THREE.Group();

  // Body: flat base, straight wall, rounded shoulder to the neck.
  const bodyPts = [
    [0.0001, 0.000], [0.020, 0.001], [0.0275, 0.008], [0.0285, 0.030],
    [0.0280, 0.058], [0.0240, 0.078], [0.0160, 0.090], [0.0105, 0.096],
    [0.0105, 0.102],
  ].map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0001), y));
  mesh(inner, new THREE.LatheGeometry(bodyPts, seg), 'BOTTLE');
  // Ribbed cap: squat cylinder + three fine rings.
  const capGeo = new THREE.CylinderGeometry(0.0108, 0.0108, 0.020, seg);
  capGeo.translate(0, 0.112, 0);
  mesh(inner, capGeo, 'BOTTLE');
  for (const y of [0.105, 0.112, 0.119]) {
    const ringGeo = new THREE.TorusGeometry(0.0109, 0.0012, 4, view ? 12 : 10);
    ringGeo.rotateX(Math.PI / 2);
    ringGeo.translate(0, y, 0);
    mesh(inner, ringGeo, 'BOTTLE');
  }
  // Long pointed nozzle: cone stepping to a fine tip at y = 0.160.
  const nozGeo = new THREE.CylinderGeometry(0.0016, 0.0058, 0.028, seg);
  nozGeo.translate(0, 0.136, 0);
  mesh(inner, nozGeo, 'BOTTLE');
  const tipGeo = new THREE.CylinderGeometry(0.0007, 0.0016, 0.010, view ? 8 : 6);
  tipGeo.translate(0, 0.155, 0);
  mesh(inner, tipGeo, 'BOTTLE');

  const g = new THREE.Group();
  if (view) {
    // Held upright: grip origin at the body's middle, nozzle up (+Y).
    inner.position.y = -0.055;
    g.add(inner);
  } else {
    // Placed: lying on its side, long axis along +X, body resting on
    // the ground (wrapper lifts it by the body radius).
    const wrap = new THREE.Group();
    wrap.rotation.z = -Math.PI / 2;
    wrap.position.y = 0.0285;
    wrap.add(inner);
    g.add(wrap);
  }
  return g;
}

// ------------------------------------------------------------- dental pick
// Thin turned-wood handle (~0.13 m) with a steel hook at each end
// (ref 41): front hook curls up, rear hook curls down, steel collars
// where the shafts leave the wood.

function buildDentalPick(variant) {
  const view = variant === 'view';
  const seg = view ? 12 : 8;
  const f = makeFrame(variant, 0.055, 0.0088);
  const g = new THREE.Group();

  lathe(g, f, 'WOOD', [
    [0.0001, -0.012], [0.0055, -0.010], [0.0070, 0.010], [0.0082, 0.050],
    [0.0088, 0.082], [0.0075, 0.108], [0.0052, 0.122], [0.0042, 0.126],
  ], seg);
  // Steel collars at both ends of the handle.
  cylAlong(g, f, 'STEEL', 0.0046, 0.0046, 0.008, seg, 0.128);
  cylAlong(g, f, 'STEEL', 0.0058, 0.0058, 0.008, seg, -0.013);
  // Front shaft + up-curling hook.
  cylAlong(g, f, 'STEEL', 0.0020, 0.0016, 0.026, view ? 8 : 6, 0.145);
  tube(g, f, 'STEEL',
    [[0.156, 0, 0], [0.166, 0, 0.004], [0.171, 0, 0.011], [0.168, 0, 0.018], [0.161, 0, 0.019]],
    0.0015, view ? 12 : 8, view ? 5 : 4);
  // Rear shaft + down-curling hook.
  cylAlong(g, f, 'STEEL', 0.0020, 0.0016, 0.026, view ? 8 : 6, -0.030);
  tube(g, f, 'STEEL',
    [[-0.041, 0, 0], [-0.051, 0, -0.004], [-0.056, 0, -0.011], [-0.053, 0, -0.017], [-0.046, 0, -0.018]],
    0.0015, view ? 12 : 8, view ? 5 : 4);
  return g;
}

// ---------------------------------------------------------------- entry

const BUILDERS = {
  consolidant: buildConsolidant,
  'dental-pick': buildDentalPick,
};

export function buildAccessory(accessoryId, variant = 'view') {
  if (!ACCESSORIES.includes(accessoryId)) throw new Error(`unknown accessory: ${accessoryId}`);
  if (variant !== 'view' && variant !== 'placed') throw new Error(`unknown variant: ${variant}`);
  const g = BUILDERS[accessoryId](variant);
  g.name = `accessory-${accessoryId}-${variant}`;
  return g;
}
