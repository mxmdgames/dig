// @ts-nocheck
// VENDORED from mxmdgames/dig models/characters (modules/character-models)
// — see characters.ts header for provenance and the list of adaptations.
// Tool set — shovel, pick, hand trowel, brush, air scribe.
// ONE MODELER owns this file end to end. See README.md for the contract.
//
// STATUS: build released — references assigned in README.md
// (concept-art/24 flat-lay, concept-art/26 first-person hands/tools).
//
// Local frames:
//   variant 'view'   — first-person view model: origin at the grip center,
//                      tool extends toward -Z (away from the holder),
//                      +Y up. Framing judged against concept-art/09-style
//                      first-person shots and the round-3 hands/tools shot.
//   variant 'placed' — resting in the world: origin at ground center under
//                      the tool's middle, long axis along +X, +Y up.
// Materials only from SLOTS. Budgets (low-poly doctrine): 2,500 tris view /
// 1,000 tris placed.
//
// Construction: every tool is built in an abstract (d, lat, up) space —
// d = distance along the tool from the grip end, lat = sideways, up =
// out of the tool's working plane. A frame maps that space into the
// 'view' or 'placed' world frame, so one builder serves both variants;
// the placed variant simply uses fewer radial/tubular segments.
// All basis matrices below are proper rotations (det +1); the extruded
// blade shapes are symmetric in lat, so their shape Y is negated to keep
// the extrude basis right-handed (geometrically identical for these
// symmetric outlines).
import * as THREE from 'three';
import { SLOTS } from '../models/materials';

export const STATUS = 'built';
export const TOOLS = ['shovel', 'pick', 'trowel', 'brush', 'air-scribe'];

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
// rNear = radius at the grip-side end, rFar = radius at the working end.
function cylAlong(group, f, mat, rNear, rFar, len, seg, dCenter, l = 0, u = 0) {
  const geo = new THREE.CylinderGeometry(rFar, rNear, len, seg);
  bake(geo, f.lat, f.along, f.up, f.pos(dCenter, l, u));
  return mesh(group, geo, mat);
}

// Cylinder whose axis runs sideways (lat direction) — grip bars, pins.
function cylLat(group, f, mat, r, len, seg, d, l = 0, u = 0) {
  const geo = new THREE.CylinderGeometry(r, r, len, seg);
  bake(geo, f.up, f.lat, f.along, f.pos(d, l, u));
  return mesh(group, geo, mat);
}

// Box: wLat x hUp x lenAlong, centered at (d, l, u).
function box(group, f, mat, wLat, hUp, lenAlong, d, l = 0, u = 0) {
  const geo = new THREE.BoxGeometry(wLat, hUp, lenAlong);
  bake(geo, f.lat, f.up, neg(f.along), f.pos(d, l, u));
  return mesh(group, geo, mat);
}

// Lathe profile: pts = [[radius, d], ...], revolved around the tool axis.
function lathe(group, f, mat, pts, seg, d0 = 0) {
  const v = pts.map(([r, d]) => new THREE.Vector2(Math.max(r, 0.0001), d));
  const geo = new THREE.LatheGeometry(v, seg);
  bake(geo, f.lat, f.along, f.up, f.pos(d0, 0, 0));
  return mesh(group, geo, mat);
}

// Torus ring around the tool axis (knurl rings on the air scribe).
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

// Straight tapered segment between two (d, lat, up) points — pick arms.
// Optional twist rotates the cross-section around the segment axis
// (π/4 turns a 4-sided cylinder's diamond into a flat-topped square).
function segTube(group, f, mat, p1, p2, r1, r2, seg, twist = 0) {
  const a = f.pos(p1[0], p1[1], p1[2]);
  const b = f.pos(p2[0], p2[1], p2[2]);
  const dir = b.clone().sub(a);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(r2, r1, len, seg);
  const m = new THREE.Mesh(geo, SLOTS[mat]);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  if (twist) {
    m.quaternion.multiply(
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), twist));
  }
  group.add(m);
  return m;
}

// Helix tube: the centerline runs along d from d0 to d1 while circling
// (latC, upC) at radius R — the air scribe's coiled hose. Sampled
// densely, then swept with tube() at the caller's segment budget.
function helixTube(group, f, mat, d0, d1, latC, upC, R, turns, radius, tubSeg, radSeg) {
  const pts = [];
  const n = Math.max(16, Math.round(turns * 8));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = t * turns * Math.PI * 2;
    pts.push([d0 + (d1 - d0) * t, latC + R * Math.cos(a), upC + R * Math.sin(a)]);
  }
  return tube(group, f, mat, pts, radius, tubSeg, radSeg);
}

// Flat extruded blade: outline pts = [[d, lat], ...] (symmetric in lat),
// thickness along up, centered at up = uCenter. Optional dish(lat) adds a
// z (up) offset before the basis bake — a shallow fold across the blade.
function blade(group, f, mat, pts, thickness, uCenter = 0, dish = null) {
  const shape = new THREE.Shape();
  pts.forEach(([d, l], i) => {
    if (i === 0) shape.moveTo(d, -l); else shape.lineTo(d, -l);
  });
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness, bevelEnabled: false, curveSegments: 1,
  });
  geo.translate(0, 0, -thickness / 2);
  if (dish) {
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      p.setZ(i, p.getZ(i) + dish(p.getY(i)));
    }
    geo.computeVertexNormals();
  }
  bake(geo, f.along, f.lat, f.up, f.pos(0, 0, uCenter));
  return mesh(group, geo, mat);
}

// ---------------------------------------------------------------- shovel
// ~1.1 m: D-handle grip at the origin, wooden shaft, steel socket,
// pointed spade blade with a shallow center fold.

function buildShovel(variant) {
  const view = variant === 'view';
  const seg = view ? 12 : 8;
  const f = makeFrame(variant, 0.58, 0.019);
  const g = new THREE.Group();

  // D-handle: transverse wooden grip bar at the origin + two steel arms
  // converging forward to the shaft (the D loop of ref 24).
  cylLat(g, f, 'WOOD_DARK', 0.016, 0.115, seg, 0, 0, 0);
  for (const s of [-1, 1]) {
    tube(g, f, 'STEEL_DARK',
      [[0, s * 0.056, 0], [0.06, s * 0.052, 0], [0.12, s * 0.03, 0], [0.155, s * 0.011, 0]],
      0.0085, view ? 8 : 5, view ? 7 : 5);
  }
  // Shaft and socket.
  cylAlong(g, f, 'WOOD', 0.017, 0.017, 0.68, seg, 0.48);
  cylAlong(g, f, 'STEEL_DARK', 0.019, 0.021, 0.15, seg, 0.845);
  // Spade blade, slightly folded along its center line.
  const uC = f.placed ? -f.baseY + 0.004 : 0;
  blade(g, f, 'STEEL', [
    [0.90, -0.034], [0.94, -0.084], [1.02, -0.104], [1.11, -0.062],
    [1.17, 0],
    [1.11, 0.062], [1.02, 0.104], [0.94, 0.084], [0.90, 0.034],
  ], 0.006, uC, (lat) => 0.011 * Math.max(0, 1 - (lat / 0.105) ** 2));
  return g;
}

// ---------------------------------------------------------------- pick
// ~0.9 m haft; steel head at the far end. Correct rock-pick anatomy
// (ref 41): ONE tapered point arm and ONE short flat square POLL face,
// both arms thick and square in cross-section near the eye (4-sided
// segTubes twisted 45° so the flats sit top/bottom), not two needles.

function buildPick(variant) {
  const view = variant === 'view';
  const seg = view ? 10 : 8;
  const f = makeFrame(variant, 0.44, 0.019);
  const g = new THREE.Group();

  cylAlong(g, f, 'RUBBER', 0.0185, 0.0185, 0.20, seg, 0.10);
  cylAlong(g, f, 'WOOD', 0.016, 0.015, 0.66, seg, 0.52);
  // Head block (the eye the haft passes through).
  const headU = f.placed ? 0.005 : 0;
  box(g, f, 'STEEL_DARK', 0.075, 0.046, 0.042, 0.855, 0, headU);
  const twist = Math.PI / 4;
  // Point arm (+lat): thick square section at the eye (r is the
  // circumradius; flat-to-flat ≈ 1.41 r ≈ 35 mm), tapering through
  // two segments to a point, sweeping slightly back in d.
  const pts = [
    [0.855, 0.020, headU, 0.025],
    [0.852, 0.100, headU + 0.002, 0.020],
    [0.838, 0.185, headU + 0.001, 0.0135],
    [0.800, 0.260, headU, 0.0015],
  ];
  for (let i = 0; i < pts.length - 1; i++) {
    segTube(g, f, 'STEEL', pts[i], pts[i + 1], pts[i][3], pts[i + 1][3], 4, twist);
  }
  // Poll arm (-lat): short, thick square arm ending in a flat square
  // striking face (a thin box plate, 38 × 38 mm, face normal along lat).
  segTube(g, f, 'STEEL',
    [0.855, -0.020, headU], [0.853, -0.088, headU], 0.025, 0.022, 4, twist);
  box(g, f, 'STEEL', 0.009, 0.038, 0.038, 0.853, -0.0965, headU);
  return g;
}

// ---------------------------------------------------------------- trowel
// ~0.28 m (0.36 with blade): wooden grip (lathe), ferrule, bent
// gooseneck, flat triangular blade — ref 26, right hand.

function buildTrowel(variant) {
  const view = variant === 'view';
  const seg = view ? 12 : 8;
  const f = makeFrame(variant, 0.18, 0.017);
  const g = new THREE.Group();

  lathe(g, f, 'WOOD', [
    [0.0001, -0.02], [0.012, -0.018], [0.016, 0.0], [0.017, 0.05],
    [0.015, 0.09], [0.011, 0.105],
  ], seg);
  // Subtle turned-wood end cap ring at the butt of the handle.
  cylAlong(g, f, 'STEEL_DARK', 0.0122, 0.0122, 0.007, seg, -0.0165);
  cylAlong(g, f, 'STEEL', 0.0125, 0.0125, 0.03, seg, 0.117);
  // Gooseneck: rises off the grip axis, then runs flat to the blade.
  // Placed, it bends the other way so the blade rests flat on the ground.
  const neckTop = f.placed ? -0.011 : 0.027;
  tube(g, f, 'STEEL_DARK',
    [[0.13, 0, 0], [0.155, 0, neckTop * 0.55], [0.185, 0, neckTop], [0.215, 0, neckTop]],
    0.0058, view ? 10 : 6, view ? 7 : 5);
  const uC = f.placed ? -f.baseY + 0.003 : neckTop;
  // Tang plate: where the gooseneck lands on the blade's back center.
  box(g, f, 'STEEL_DARK', 0.018, 0.0035, 0.034, 0.222, 0, uC + 0.0035);
  // Pointing-trowel blade (ref 41): ~0.16 m from the neck, 0.11 m wide
  // at the base, straight edges tapering to a ROUNDED point.
  blade(g, f, 'STEEL', [
    [0.205, -0.020], [0.222, -0.048], [0.232, -0.055], [0.290, -0.044],
    [0.335, -0.028], [0.362, -0.013], [0.372, -0.004], [0.375, 0.000],
    [0.372, 0.004], [0.362, 0.013], [0.335, 0.028], [0.290, 0.044],
    [0.232, 0.055], [0.222, 0.048], [0.205, 0.020],
  ], 0.004, uC);
  return g;
}

// ---------------------------------------------------------------- brush
// ~0.26 m paintbrush pattern (refs 24/26). Proportions along the total
// length: handle ~62%, ferrule ~13%, bristles ~25% — the working end
// (ferrule + bristles) is ~38%, so it reads as a brush, not a plank.
// Handle is a flat paddle: wide grip, rounded butt with a hanging hole,
// tapering to a narrow neck before the steel ferrule. Bristles leave
// the ferrule with a visible step (narrower and thinner at the root),
// then splay slightly and taper to a squared tip.

function buildBrush(variant) {
  const view = variant === 'view';
  const f = makeFrame(variant, 0.128, 0.0085);
  const g = new THREE.Group();

  // Handle paddle: d -0.006..0.158, rounded end, wide flat grip
  // (±0.020), tapering through d 0.105..0.150 to a narrow neck
  // (±0.0115) that disappears into the ferrule.
  blade(g, f, 'WOOD', [
    [-0.006, 0.000],
    [-0.004, -0.011], [0.006, -0.016], [0.028, -0.019],
    [0.070, -0.020], [0.105, -0.018], [0.130, -0.014],
    [0.150, -0.0115], [0.158, -0.0115],
    [0.158, 0.0115], [0.150, 0.0115],
    [0.130, 0.014], [0.105, 0.018], [0.070, 0.020],
    [0.028, 0.019], [0.006, 0.016], [-0.004, 0.011],
  ], 0.010, 0);
  // Hanging hole: small dark inset disc through the paddle near the
  // butt end (no boolean — the disc sits just proud of both faces).
  const holeGeo = new THREE.CylinderGeometry(0.0042, 0.0042, 0.0115, view ? 12 : 8);
  bake(holeGeo, f.lat, f.up, neg(f.along), f.pos(0.020, 0, 0));
  mesh(g, holeGeo, 'WOOD_DARK');
  // Ferrule: d 0.157..0.191, wider (±0.029) and thicker (0.016) than
  // both the handle neck and the bristle root, with two crimp bands.
  box(g, f, 'STEEL', 0.058, 0.016, 0.034, 0.174);
  for (const d of [0.166, 0.182]) {
    box(g, f, 'STEEL_DARK', 0.0595, 0.017, 0.0025, d);
  }
  // Exit collar: a narrower, thinner step down out of the ferrule.
  box(g, f, 'STEEL_DARK', 0.054, 0.0145, 0.005, 0.1925);
  // Bristles: root at ±0.026 / 0.0115 thick (clear step in from the
  // ferrule on both axes), splaying to ±0.0315, then tapering to a
  // squared tip at d 0.256. Visible bristle length past the ferrule
  // ~0.065 (~25% of the total length). Pale straw (CANVAS, ref 41 —
  // the old CANVAS_DARK block read as a dark plank), built as 4 thin
  // longitudinal slats with hairline gaps so the bundle reads as
  // separate bristle groups, capped by a slightly darker CANVAS_DARK
  // tip band over the last ~9 mm. blade() negates lat, so slat
  // outlines below are passed with lat pre-negated.
  const slats = (mat, stations, thickness, count = 4, gap = 0.0016) => {
    for (let s = 0; s < count; s++) {
      const f0 = s / count, f1 = (s + 1) / count;
      const edge = (half, fr, inset) => -half + fr * 2 * half + inset;
      const pts = [];
      for (const [d, h] of stations) pts.push([d, -edge(h, f0, s === 0 ? 0 : gap / 2)]);
      for (let i = stations.length - 1; i >= 0; i--) {
        const [d, h] = stations[i];
        pts.push([d, -edge(h, f1, s === count - 1 ? 0 : -gap / 2)]);
      }
      blade(g, f, mat, pts, thickness, 0);
    }
  };
  slats('CANVAS', [
    [0.189, 0.026], [0.210, 0.030], [0.235, 0.0315], [0.249, 0.0295],
  ], 0.0115);
  slats('CANVAS_DARK', [
    [0.248, 0.0296], [0.253, 0.0285], [0.2565, 0.0255],
  ], 0.0122);
  return g;
}

// ---------------------------------------------------------------- air scribe
// Slim pneumatic pen (refs 41/24): body radius 0.0075 (15 mm — a pencil /
// tripod grip, NOT the old 28 mm bullet), ~0.19 m of sectioned barrel,
// black front cap, stepped nose cone, a long fine needle, and a thin
// hose (r 0.0032) that runs into a COILED section in both variants.
// The knurled grip band sits at builder d 0.008..0.052, inside the
// d 0.0..0.07 grip-center window buildTool shifts to the origin.

function buildAirScribe(variant) {
  const view = variant === 'view';
  const seg = view ? 12 : 8;
  const f = makeFrame(variant, 0.05, 0.008);
  const g = new THREE.Group();

  // Main barrel: slim STEEL lathe, rear shoulder to front cap seat.
  lathe(g, f, 'STEEL', [
    [0.0001, -0.013], [0.0055, -0.011], [0.0075, -0.005], [0.0075, 0.030],
    [0.0075, 0.062], [0.0072, 0.076], [0.0068, 0.082],
  ], seg);
  // Knurled grip band: a stack of fine STEEL_DARK discs, slightly
  // proud of the barrel, centered on the grip center.
  for (let i = 0; i < 6; i++) {
    cylAlong(g, f, 'STEEL_DARK', 0.0083, 0.0083, 0.0024, seg, 0.010 + i * 0.0072);
  }
  // Side lever (ref 41): small paddle standing off the barrel's side
  // on a short pivot pin, just ahead of the grip band.
  cylLat(g, f, 'STEEL_DARK', 0.0028, 0.007, view ? 8 : 6, 0.064, 0.0085, 0.001);
  box(g, f, 'STEEL_DARK', 0.0025, 0.005, 0.024, 0.062, 0.0115, 0.004);
  // Black front cap (STEEL_DARK collar) ahead of the barrel.
  cylAlong(g, f, 'STEEL_DARK', 0.0078, 0.0078, 0.014, seg, 0.089);
  // Stepped nose cone: two visible steps down to the needle collet.
  lathe(g, f, 'STEEL', [
    [0.0055, 0.096], [0.0055, 0.101], [0.0042, 0.103], [0.0042, 0.109],
    [0.0028, 0.111], [0.0028, 0.115],
  ], seg);
  // Long fine needle assembly: ~0.05 m tapering to ~0.001, plus tip.
  cylAlong(g, f, 'STEEL_DARK', 0.0022, 0.0009, 0.050, seg, 0.140);
  cylAlong(g, f, 'STEEL_DARK', 0.0009, 0.0002, 0.012, view ? 8 : 6, 0.171);
  // Rear hose barb (BRASS) + barb ring where the thin hose attaches.
  cylAlong(g, f, 'BRASS', 0.0050, 0.0040, 0.016, seg, -0.020);
  ringAround(g, f, 'BRASS', 0.0050, 0.0012, view ? 5 : 4, view ? 10 : 8, -0.024);
  // Hose (thin, r 0.0032): view — droops back/down off the barb into a
  // 7-turn coil hanging below the pen, then a loose tail; placed — a
  // short connector curves out beside the body into a flat 6-turn coil
  // resting on the ground alongside it.
  if (f.placed) {
    // Flat spiral coil lying on the ground beside the body (a helix
    // around the body axis read as ribs draped over the barrel).
    const coilU = 0.0032 - f.baseY; // center height so the tube rests at y=0
    tube(g, f, 'RUBBER',
      [[-0.028, 0, 0], [-0.010, 0.020, coilU * 0.4], [0.030, 0.045, coilU], [0.078, 0.055, coilU]],
      0.0032, 5, 4);
    const spiral = [];
    const turns = 2.5, steps = 40;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const a = t * turns * Math.PI * 2;
      const r = 0.048 - t * 0.030;
      spiral.push([0.030 + r * Math.cos(a), 0.055 + r * Math.sin(a), coilU]);
    }
    tube(g, f, 'RUBBER', spiral, 0.0032, 36, 4);
  } else {
    tube(g, f, 'RUBBER',
      [[-0.028, 0, 0], [-0.042, 0.006, -0.018], [-0.052, 0.012, -0.038], [-0.058, 0.014, -0.055]],
      0.0032, 10, 5);
    helixTube(g, f, 'RUBBER', -0.058, -0.175, 0, -0.055, 0.014, 7, 0.0032, 96, 5);
    tube(g, f, 'RUBBER',
      [[-0.175, 0.014, -0.055], [-0.200, 0.020, -0.075], [-0.225, 0.012, -0.100]],
      0.0032, 8, 5);
  }
  return g;
}

// ---------------------------------------------------------------- entry

const BUILDERS = {
  shovel: buildShovel,
  pick: buildPick,
  trowel: buildTrowel,
  brush: buildBrush,
  'air-scribe': buildAirScribe,
};

export function buildTool(toolId, variant = 'view') {
  if (!TOOLS.includes(toolId)) throw new Error(`unknown tool: ${toolId}`);
  if (variant !== 'view' && variant !== 'placed') throw new Error(`unknown variant: ${variant}`);
  const g = BUILDERS[toolId](variant);
  g.name = `tool-${toolId}-${variant}`;
  if (variant === 'view') {
    // Builders measure d from the grip end; shift so the origin sits at
    // the grip CENTER (the shovel's D-grip bar is already at d = 0).
    const gripCenter = { shovel: 0, pick: 0.10, trowel: 0.04, brush: 0.07, 'air-scribe': 0.035 }[toolId];
    if (gripCenter) g.traverse((o) => { if (o.isMesh) o.position.z += gripCenter; });
  }
  return g;
}
