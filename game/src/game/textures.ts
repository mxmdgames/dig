// textures.ts — procedural canvas textures for the BREAKING GROUND visual overhaul.
//
// The terrain is rendered as a smooth density field (marching cubes) and
// textured by triplanar mapping in the shader, so each rock layer gets ONE
// standalone, fully tileable texture set (color + bump) sampled in world
// space — no UV atlas, no per-face UVs. Variation between blocks comes from
// triplanar blending + shader noise, not from texture variants.
//
// DETERMINISM: every painter is driven by a mulberry32 PRNG seeded from the
// layer/prop name. Math.random is never used, so the world looks identical
// on every load.
//
// TILEABILITY: every feature is painted wrap-aware — point features near an
// edge are repainted at ±size offsets, full-width/full-height bands are
// drawn with copies on both sides of the seam, and freeform strokes are
// drawn through `wrappedDraw`, which replays the stroke at all 9 tile
// offsets. Horizontal lamination is continuous across the vertical seam by
// construction; wavy lines use an integer number of sine periods per tile.
//
// Bump convention (all painters): grayscale height — light = raised,
// dark = recessed. Color maps are sRGB; bump/roughness maps are linear.

import * as THREE from "three";

export type TerrainTile =
  | "topsoil"
  | "sediment"
  | "sandstone"
  | "shale"
  | "limestone"
  | "deep"
  | "dike"
  | "rim"
  | "vein";

export interface LayerTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

export interface BoneTextures {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

// ---------------------------------------------------------------------------
// Seeded PRNG (mulberry32) + small helpers
// ---------------------------------------------------------------------------

type Rng = () => number;

function mulberry32(seed: number): Rng {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a string hash → stable numeric seed per named texture. */
function seedFromName(name: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < name.length; i++) {
    h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  }
  return h >>> 0;
}

type Ctx = CanvasRenderingContext2D;

/** A painter bundles the color ctx, the bump ctx (null for color-only prop
 *  textures), the PRNG and the canvas size in px. */
interface Painter {
  c: Ctx;
  b: Ctx | null;
  rng: Rng;
  S: number;
}

function makeCanvas(size: number): [HTMLCanvasElement, Ctx] {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("textures: 2d canvas context unavailable");
  return [canvas, ctx];
}

function toTexture(
  canvas: HTMLCanvasElement,
  opts: { srgb?: boolean; repeat?: boolean } = {},
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  if (opts.srgb) tex.colorSpace = THREE.SRGBColorSpace;
  if (opts.repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  } else {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  if (opts.srgb) tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

const rand = (p: Painter, a: number, b: number) => a + p.rng() * (b - a);
const pick = <T,>(p: Painter, arr: readonly T[]): T =>
  arr[Math.floor(p.rng() * arr.length)];
/** Count scale so feature density stays constant when size changes. */
const density = (p: Painter) => (p.S / 256) * (p.S / 256);

function fillBoth(p: Painter, color: string, bump: string) {
  p.c.fillStyle = color;
  p.c.fillRect(0, 0, p.S, p.S);
  if (p.b) {
    p.b.fillStyle = bump;
    p.b.fillRect(0, 0, p.S, p.S);
  }
}

/** Run fn at every tile offset whose copy could overlap the canvas. */
function wrappedPoint(
  p: Painter,
  x: number,
  y: number,
  r: number,
  fn: (x: number, y: number) => void,
) {
  const S = p.S;
  for (const dx of [-S, 0, S]) {
    for (const dy of [-S, 0, S]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx + r >= 0 && nx - r <= S && ny + r >= 0 && ny - r <= S) fn(nx, ny);
    }
  }
}

/** Replay a freeform stroke at all 9 tile offsets (both contexts translated
 *  in lockstep) so strokes crossing an edge wrap seamlessly. */
function wrappedDraw(p: Painter, fn: (c: Ctx, b: Ctx | null) => void) {
  const S = p.S;
  for (const dx of [-S, 0, S]) {
    for (const dy of [-S, 0, S]) {
      p.c.save();
      p.c.translate(dx, dy);
      if (p.b) {
        p.b.save();
        p.b.translate(dx, dy);
      }
      fn(p.c, p.b);
      p.c.restore();
      if (p.b) p.b.restore();
    }
  }
}

/** Fine grain / speckle dots, wrap-aware. */
function speckle(
  p: Painter,
  count: number,
  colors: readonly string[],
  bumpColors: readonly string[] | null,
  rMin: number,
  rMax: number,
  alpha = 1,
) {
  const n = Math.round(count * density(p));
  for (let i = 0; i < n; i++) {
    const x = p.rng() * p.S;
    const y = p.rng() * p.S;
    const r = rand(p, rMin, rMax);
    const color = pick(p, colors);
    const bump = bumpColors ? pick(p, bumpColors) : null;
    wrappedPoint(p, x, y, r, (nx, ny) => {
      p.c.globalAlpha = alpha;
      p.c.fillStyle = color;
      p.c.beginPath();
      p.c.arc(nx, ny, r, 0, Math.PI * 2);
      p.c.fill();
      if (p.b && bump) {
        p.b.globalAlpha = alpha;
        p.b.fillStyle = bump;
        p.b.beginPath();
        p.b.arc(nx, ny, r, 0, Math.PI * 2);
        p.b.fill();
      }
    });
  }
  p.c.globalAlpha = 1;
  if (p.b) p.b.globalAlpha = 1;
}

/** Soft elliptical mottling blotches, wrap-aware. */
function blotches(
  p: Painter,
  count: number,
  colors: readonly string[],
  rMin: number,
  rMax: number,
  alpha: number,
  bumpColor: string | null = null,
  bumpAlpha = 0.35,
) {
  const n = Math.round(count * density(p));
  for (let i = 0; i < n; i++) {
    const x = p.rng() * p.S;
    const y = p.rng() * p.S;
    const rx = rand(p, rMin, rMax);
    const ry = rx * rand(p, 0.45, 0.85);
    const rot = p.rng() * Math.PI;
    const color = pick(p, colors);
    wrappedPoint(p, x, y, rx, (nx, ny) => {
      p.c.globalAlpha = alpha;
      p.c.fillStyle = color;
      p.c.beginPath();
      p.c.ellipse(nx, ny, rx, ry, rot, 0, Math.PI * 2);
      p.c.fill();
      if (p.b && bumpColor) {
        p.b.globalAlpha = bumpAlpha;
        p.b.fillStyle = bumpColor;
        p.b.beginPath();
        p.b.ellipse(nx, ny, rx, ry, rot, 0, Math.PI * 2);
        p.b.fill();
      }
    });
  }
  p.c.globalAlpha = 1;
  if (p.b) p.b.globalAlpha = 1;
}

/** Pebble ellipses with a highlight lip; bump reads them as raised. */
function pebbles(
  p: Painter,
  count: number,
  colors: readonly string[],
  rMin: number,
  rMax: number,
) {
  const n = Math.round(count * density(p));
  for (let i = 0; i < n; i++) {
    const x = p.rng() * p.S;
    const y = p.rng() * p.S;
    const rx = rand(p, rMin, rMax);
    const ry = rx * rand(p, 0.6, 0.85);
    const rot = p.rng() * Math.PI;
    const color = pick(p, colors);
    wrappedPoint(p, x, y, rx + 1, (nx, ny) => {
      if (p.b) {
        p.b.globalAlpha = 0.9;
        p.b.fillStyle = "#c8c8c8";
        p.b.beginPath();
        p.b.ellipse(nx, ny, rx, ry, rot, 0, Math.PI * 2);
        p.b.fill();
      }
      p.c.globalAlpha = 1;
      p.c.fillStyle = color;
      p.c.beginPath();
      p.c.ellipse(nx, ny, rx, ry, rot, 0, Math.PI * 2);
      p.c.fill();
      p.c.globalAlpha = 0.35;
      p.c.fillStyle = "#ffffff";
      p.c.beginPath();
      p.c.ellipse(nx - rx * 0.25, ny - ry * 0.3, rx * 0.45, ry * 0.4, rot, 0, Math.PI * 2);
      p.c.fill();
    });
  }
  p.c.globalAlpha = 1;
  if (p.b) p.b.globalAlpha = 1;
}

/** Full-width horizontal band; copies above/below make it wrap vertically.
 *  Continuous across the vertical seam by construction. */
function hBand(
  p: Painter,
  y: number,
  h: number,
  color: string,
  alpha: number,
  bumpColor: string | null = null,
  bumpAlpha = 1,
) {
  for (const yy of [y - p.S, y, y + p.S]) {
    p.c.globalAlpha = alpha;
    p.c.fillStyle = color;
    p.c.fillRect(0, yy, p.S, h);
    if (p.b && bumpColor) {
      p.b.globalAlpha = bumpAlpha;
      p.b.fillStyle = bumpColor;
      p.b.fillRect(0, yy, p.S, h);
    }
  }
  p.c.globalAlpha = 1;
  if (p.b) p.b.globalAlpha = 1;
}

/** Full-height vertical band; copies left/right make it wrap horizontally. */
function vBand(
  p: Painter,
  x: number,
  w: number,
  color: string,
  alpha: number,
  bumpColor: string | null = null,
  bumpAlpha = 1,
) {
  for (const xx of [x - p.S, x, x + p.S]) {
    p.c.globalAlpha = alpha;
    p.c.fillStyle = color;
    p.c.fillRect(xx, 0, w, p.S);
    if (p.b && bumpColor) {
      p.b.globalAlpha = bumpAlpha;
      p.b.fillStyle = bumpColor;
      p.b.fillRect(xx, 0, w, p.S);
    }
  }
  p.c.globalAlpha = 1;
  if (p.b) p.b.globalAlpha = 1;
}

/** Wavy horizontal line with an integer number of sine periods per tile, so
 *  it meets itself at the vertical seam. Drawn via wrappedDraw for the
 *  horizontal seam. */
function wavyHLine(
  p: Painter,
  y: number,
  amp: number,
  periods: number,
  color: string,
  width: number,
  alpha: number,
  bumpColor: string | null = null,
  bumpWidth?: number,
) {
  const phase = p.rng() * Math.PI * 2;
  const S = p.S;
  wrappedDraw(p, (c, b) => {
    const path = (ctx: Ctx) => {
      ctx.beginPath();
      const steps = 24;
      for (let i = 0; i <= steps; i++) {
        const x = (i / steps) * S;
        const yy = y + amp * Math.sin((i / steps) * Math.PI * 2 * periods + phase);
        if (i === 0) ctx.moveTo(x, yy);
        else ctx.lineTo(x, yy);
      }
    };
    c.globalAlpha = alpha;
    c.strokeStyle = color;
    c.lineWidth = width;
    path(c);
    c.stroke();
    if (b && bumpColor) {
      b.globalAlpha = alpha;
      b.strokeStyle = bumpColor;
      b.lineWidth = bumpWidth ?? width;
      path(b);
      b.stroke();
    }
  });
  p.c.globalAlpha = 1;
  if (p.b) p.b.globalAlpha = 1;
}

/** Random-walk polyline points (shared by cracks, roots, quartz veins). */
function randomWalk(
  p: Painter,
  x: number,
  y: number,
  angle: number,
  steps: number,
  stepLen: number,
  jitter: number,
): { x: number; y: number }[] {
  const pts = [{ x, y }];
  let a = angle;
  let cx = x;
  let cy = y;
  for (let i = 0; i < steps; i++) {
    a += rand(p, -jitter, jitter);
    cx += Math.cos(a) * stepLen * rand(p, 0.6, 1.3);
    cy += Math.sin(a) * stepLen * rand(p, 0.6, 1.3);
    pts.push({ x: cx, y: cy });
  }
  return pts;
}

function strokePts(
  ctx: Ctx,
  pts: { x: number; y: number }[],
  color: string,
  width: number,
  alpha: number,
) {
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  pts.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
  ctx.stroke();
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------------------
// Terrain layer painters — each draws color + bump simultaneously.
// ---------------------------------------------------------------------------

function paintTopsoil(p: Painter) {
  fillBoth(p, "#4a3421", "#787878");
  blotches(p, 10, ["#3c2a18", "#59402a", "#503824"], 18, 52, 0.35, "#5a5a5a", 0.25);
  speckle(p, 1500, ["#5d4630", "#3a2817", "#6b5136", "#2f2011"], ["#8a8a8a", "#666666"], 0.5, 1.4, 0.8);
  // Thin dark curved root strokes; grooves in bump.
  for (let i = 0; i < 11; i++) {
    const x = p.rng() * p.S;
    const y = p.rng() * p.S;
    const pts = randomWalk(p, x, y, rand(p, 0, Math.PI * 2), 5, p.S / 16, 0.55);
    wrappedDraw(p, (c, b) => {
      strokePts(c, pts, "#2b1d0f", Math.max(1, p.S / 170), 0.85);
      if (b) strokePts(b, pts, "#3a3a3a", Math.max(1, p.S / 170), 0.8);
    });
  }
  pebbles(p, 15, ["#8d8578", "#a08b6d", "#776f63", "#97826a"], 2, 5.5);
  // Light dry flecks.
  speckle(p, 130, ["#8a6b45", "#9a7c52"], ["#9a9a9a"], 0.6, 1.8, 0.7);
}

function paintSediment(p: Painter) {
  fillBoth(p, "#8a6f4d", "#808080");
  // Subtle horizontal banding.
  let y = 0;
  while (y < p.S) {
    const h = rand(p, p.S * 0.04, p.S * 0.16);
    if (p.rng() < 0.75) {
      hBand(p, y, h, pick(p, ["#7d6242", "#96795a", "#846a49", "#755c3d"]), 0.28,
        pick(p, ["#747474", "#8c8c8c"]), 0.3);
    }
    y += h;
  }
  blotches(p, 13, ["#755a3a", "#6b5136", "#937655"], 16, 48, 0.3, "#6a6a6a", 0.25);
  speckle(p, 1300, ["#79603f", "#9a7f5c", "#6e5638", "#a3895f"], ["#8c8c8c", "#6f6f6f"], 0.5, 1.3, 0.8);
  pebbles(p, 4, ["#8d8578", "#97826a"], 1.8, 4);
}

function paintSandstone(p: Painter) {
  fillBoth(p, "#c2a878", "#828282");
  // Faint diagonal cross-bedding: rotated bands replayed at all tile offsets.
  for (let i = 0; i < 5; i++) {
    const cy = p.rng() * p.S;
    const w = rand(p, p.S * 0.05, p.S * 0.13);
    const angle = rand(p, 0.3, 0.45) * (p.rng() < 0.5 ? 1 : -1);
    const color = pick(p, ["#b39a68", "#cdb488", "#ac9160"]);
    const bumpGrey = pick(p, ["#767676", "#8e8e8e"]);
    wrappedDraw(p, (c, b) => {
      for (const [ctx, col] of [[c, color], [b, bumpGrey]] as [Ctx, string][]) {
        if (!ctx) continue;
        ctx.save();
        ctx.translate(p.S / 2, cy);
        ctx.rotate(angle);
        ctx.globalAlpha = 0.3;
        ctx.fillStyle = col;
        ctx.fillRect(-p.S, -w / 2, p.S * 2, w);
        ctx.restore();
      }
    });
  }
  p.c.globalAlpha = 1;
  if (p.b) p.b.globalAlpha = 1;
  // Dense fine grain.
  speckle(p, 2600, ["#d0b98c", "#b39d6e", "#c9b183", "#a8915f", "#dbc79c"], ["#8c8c8c", "#747474"], 0.5, 1.1, 0.85);
  blotches(p, 7, ["#bfa771", "#cbb586"], 20, 55, 0.22, null);
  pebbles(p, 5, ["#9a8a70", "#8d7c60", "#a89a80"], 2, 4.5);
}

function paintShale(p: Painter) {
  fillBoth(p, "#4f443c", "#808080");
  // Strong thin flaky lamination: stacked laminae with lighter partings.
  let y = 0;
  while (y < p.S) {
    const h = rand(p, 2.5, 6);
    const shade = pick(p, ["#554a41", "#4a3f37", "#5d5148", "#463b33"]);
    const bumpGrey = pick(p, ["#6e6e6e", "#8a8a8a", "#7d7d7d", "#969696"]);
    hBand(p, y, h, shade, 0.55, bumpGrey, 0.55);
    // Light parting line at the lamina boundary.
    hBand(p, y + h - 1, 1, "#776c5e", 0.8, "#b4b4b4", 0.9);
    y += h;
  }
  // A few wavy laminae for organic feel.
  for (let i = 0; i < 5; i++) {
    wavyHLine(p, p.rng() * p.S, rand(p, 1, 2.5), 2, "#66584c", 1, 0.5, "#a8a8a8", 1);
  }
  speckle(p, 700, ["#5d5148", "#3f352e", "#6b5d51"], ["#909090", "#666666"], 0.5, 1.2, 0.7);
  blotches(p, 6, ["#453a32", "#5a4d42"], 18, 44, 0.25, null);
}

function paintLimestone(p: Painter) {
  fillBoth(p, "#cfc8b4", "#848484");
  blotches(p, 14, ["#c2bba6", "#dbd5c2", "#c8c1ad"], 20, 60, 0.3, "#787878", 0.2);
  // Faint horizontal seams.
  for (let i = 0; i < 4; i++) {
    const y = p.rng() * p.S;
    hBand(p, y, Math.max(1, p.S / 220), "#b3ac97", 0.5, "#5f5f5f", 0.6);
  }
  // Tiny white shell flecks.
  speckle(p, 170, ["#f4f1e6", "#e9e5d5"], ["#a8a8a8"], 0.5, 1.6, 0.9);
  speckle(p, 800, ["#c0b9a4", "#d8d2bf", "#b7b09b"], ["#8a8a8a", "#787878"], 0.5, 1.2, 0.6);
}

function paintDeep(p: Painter) {
  fillBoth(p, "#6e3524", "#7c7c7c");
  // Mottled olive / grey-green Morrison patches.
  blotches(p, 11, ["#6b6b3f", "#77705f", "#5d6038", "#7a7259"], 18, 55, 0.4, "#6a6a6a", 0.25);
  blotches(p, 8, ["#7d4030", "#63301f"], 14, 40, 0.35, null);
  // Polygonal mudcrack lines: dark random-walk polylines, grooves in bump.
  for (let i = 0; i < 9; i++) {
    const x = p.rng() * p.S;
    const y = p.rng() * p.S;
    const pts = randomWalk(p, x, y, rand(p, 0, Math.PI * 2), 7, p.S / 11, 0.85);
    wrappedDraw(p, (c, b) => {
      strokePts(c, pts, "#3a1d11", Math.max(1.2, p.S / 150), 0.9);
      if (b) strokePts(b, pts, "#2e2e2e", Math.max(1.2, p.S / 150), 0.9);
    });
  }
  // Coarse speckle.
  speckle(p, 1100, ["#7f4430", "#5c2b1b", "#8a5138", "#4e2415"], ["#8e8e8e", "#686868"], 0.7, 2, 0.85);
  pebbles(p, 5, ["#8a7a63", "#77644e"], 2, 4.5);
}

function paintDike(p: Painter) {
  fillBoth(p, "#201f21", "#7e7e7e");
  // Subtle vertical columnar streaks (full-height bands wrap vertically by
  // construction; vBand adds the horizontal seam copies).
  for (let i = 0; i < 26; i++) {
    const x = p.rng() * p.S;
    const w = rand(p, 2, 7);
    vBand(p, x, w, pick(p, ["#2b2a2c", "#19181a", "#333134"]), 0.5,
      pick(p, ["#6c6c6c", "#909090", "#787878"]), 0.5);
  }
  speckle(p, 1000, ["#2e2d2f", "#171617", "#3a383b"], ["#8a8a8a", "#6a6a6a"], 0.5, 1.2, 0.8);
  blotches(p, 5, ["#28272a", "#1a191b"], 20, 50, 0.3, null);
}

function paintRim(p: Painter) {
  fillBoth(p, "#b8a88e", "#828282");
  // Faint heat mottling: warm blotches over the bleached base.
  blotches(p, 14, ["#c9b18a", "#a8916d", "#c2a87f"], 12, 32, 0.3, null);
  blotches(p, 9, ["#c4b294", "#a8946f", "#bfab8b"], 18, 52, 0.3, "#767676", 0.2);
  // Scorched speckle.
  speckle(p, 500, ["#4c4234", "#5d5142", "#38312a"], ["#5a5a5a"], 0.5, 1.6, 0.8);
  speckle(p, 900, ["#c8b899", "#a8946f", "#d2c2a2"], ["#8c8c8c", "#747474"], 0.5, 1.3, 0.8);
  pebbles(p, 5, ["#9a8a70", "#8d7c60"], 1.8, 4);
}

function paintVein(p: Painter) {
  // Pale limestone-ish host, lighter than the limestone layer itself.
  fillBoth(p, "#ddd8c6", "#858585");
  blotches(p, 10, ["#d0cbb6", "#e6e2d2", "#cbc5ae"], 20, 55, 0.3, "#7a7a7a", 0.2);
  speckle(p, 700, ["#cdc7b2", "#e8e4d4"], ["#8a8a8a", "#787878"], 0.5, 1.2, 0.6);
  // Bright quartz/calcite crystal strokes: short segments at varied angles,
  // slightly raised in bump.
  for (let i = 0; i < 17; i++) {
    const x = p.rng() * p.S;
    const y = p.rng() * p.S;
    const pts = randomWalk(p, x, y, rand(p, 0, Math.PI * 2), 3, p.S / 13, 0.5);
    const wdt = rand(p, 1.4, 3.2);
    wrappedDraw(p, (c, b) => {
      strokePts(c, pts, "#f7f4ea", wdt, 0.95);
      strokePts(c, pts, "#ffffff", Math.max(1, wdt * 0.45), 0.9);
      if (b) strokePts(b, pts, "#d2d2d2", wdt, 0.9);
    });
  }
  // Sparkle dots: brightest in color, highest in bump.
  speckle(p, 90, ["#ffffff", "#fdfcf6"], ["#f2f2f2"], 0.6, 1.5, 1);
}

const LAYER_PAINTERS: Record<TerrainTile, (p: Painter) => void> = {
  topsoil: paintTopsoil,
  sediment: paintSediment,
  sandstone: paintSandstone,
  shale: paintShale,
  limestone: paintLimestone,
  deep: paintDeep,
  dike: paintDike,
  rim: paintRim,
  vein: paintVein,
};

const TERRAIN_TILES: TerrainTile[] = [
  "topsoil", "sediment", "sandstone", "shale", "limestone", "deep", "dike", "rim", "vein",
];

/**
 * Build one tileable color+bump texture set per terrain layer, for
 * triplanar (world-space) sampling. All textures use RepeatWrapping on both
 * axes; the color map is sRGB with anisotropy 4.
 */
export function buildLayerTextures(size = 256): Record<TerrainTile, LayerTextureSet> {
  const out = {} as Record<TerrainTile, LayerTextureSet>;
  for (const tile of TERRAIN_TILES) {
    const [colorCanvas, c] = makeCanvas(size);
    const [bumpCanvas, b] = makeCanvas(size);
    const painter: Painter = {
      c,
      b,
      rng: mulberry32(seedFromName(`bg-layer:${tile}`)),
      S: size,
    };
    LAYER_PAINTERS[tile](painter);
    out[tile] = {
      map: toTexture(colorCanvas, { srgb: true, repeat: true }),
      bumpMap: toTexture(bumpCanvas, { repeat: true }),
    };
  }
  return out;
}

// ---------------------------------------------------------------------------
// Mineralized bone textures (per concept-art/10-mineralized-bone-texture):
// cream/tan bone, iron-orange staining, near-black crack polylines, pale
// quartz veins, pitted speckle. Features are generated ONCE as data, then
// rendered into color / roughness / bump so all three maps align exactly.
//   roughness: base ~0.55 (grey 140), stains rougher ~0.8 (grey 204),
//              quartz veins smoother ~0.25 (grey 64).
//   bump: cracks are dark grooves, veins slightly raised, pits dotted dark.
// ---------------------------------------------------------------------------

export function buildBoneTextures(size = 256): BoneTextures {
  const rng = mulberry32(seedFromName("bg-bone"));
  const probe: Painter = { c: null as unknown as Ctx, b: null, rng, S: size };
  const rr = (a: number, b: number) => a + rng() * (b - a);

  interface Stain { x: number; y: number; rx: number; ry: number; rot: number; color: string }
  const stains: Stain[] = [];
  const rust = ["#b35c1e", "#7a3f16", "#c97a2e", "#9c4f1a", "#8a4517"];
  for (let i = 0; i < 30; i++) {
    const rx = rr(10, 42) * (size / 256);
    stains.push({
      x: rng() * size, y: rng() * size, rx, ry: rx * rr(0.5, 0.9),
      rot: rng() * Math.PI, color: rust[Math.floor(rng() * rust.length)],
    });
  }
  const pits: { x: number; y: number; r: number }[] = [];
  for (let i = 0; i < 380; i++) {
    pits.push({ x: rng() * size, y: rng() * size, r: rr(0.6, 1.9) * (size / 256) });
  }
  const cracks: { x: number; y: number }[][] = [];
  for (let i = 0; i < 7; i++) {
    cracks.push(randomWalk(probe, rng() * size, rng() * size, rr(0, Math.PI * 2), 11, size / 15, 0.7));
  }
  const veins: { x: number; y: number }[][] = [];
  for (let i = 0; i < 6; i++) {
    veins.push(randomWalk(probe, rng() * size, rng() * size, rr(0, Math.PI * 2), 4, size / 9, 0.3));
  }

  const [mapCanvas, mc] = makeCanvas(size);
  const [roughCanvas, rc] = makeCanvas(size);
  const [bumpCanvas, bc] = makeCanvas(size);

  // Color: cream/tan bone base with soft mottling.
  mc.fillStyle = "#d9c49a";
  mc.fillRect(0, 0, size, size);
  const mp: Painter = { c: mc, b: null, rng: mulberry32(seedFromName("bg-bone-mottle")), S: size };
  blotches(mp, 16, ["#cbb384", "#e6d5ab", "#d0ba8d"], 22, 60, 0.35, null);
  // Roughness base ~0.55; bump base neutral.
  rc.fillStyle = "#8c8c8c";
  rc.fillRect(0, 0, size, size);
  bc.fillStyle = "#808080";
  bc.fillRect(0, 0, size, size);

  // Iron-orange stains: colored on map, rougher (lighter) on roughness.
  for (const s of stains) {
    for (const [ctx, col, alpha] of [
      [mc, s.color, 0.55],
      [rc, "#cccccc", 0.6],
      [bc, "#8f8f8f", 0.3],
    ] as [Ctx, string, number][]) {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.ellipse(s.x, s.y, s.rx, s.ry, s.rot, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  mc.globalAlpha = 1; rc.globalAlpha = 1; bc.globalAlpha = 1;

  // Pits: dark speckle on color, dotted recesses on bump.
  for (const pit of pits) {
    mc.globalAlpha = 0.5;
    mc.fillStyle = "#6e5636";
    mc.beginPath(); mc.arc(pit.x, pit.y, pit.r, 0, Math.PI * 2); mc.fill();
    bc.globalAlpha = 0.8;
    bc.fillStyle = "#4a4a4a";
    bc.beginPath(); bc.arc(pit.x, pit.y, pit.r, 0, Math.PI * 2); bc.fill();
    rc.globalAlpha = 0.4;
    rc.fillStyle = "#ababab";
    rc.beginPath(); rc.arc(pit.x, pit.y, pit.r, 0, Math.PI * 2); rc.fill();
  }
  mc.globalAlpha = 1; rc.globalAlpha = 1; bc.globalAlpha = 1;

  // Cracks: near-black on color, dark grooves on bump.
  const crackW = Math.max(1, size / 170);
  for (const pts of cracks) {
    strokePts(mc, pts, "#1c1410", crackW, 0.95);
    strokePts(bc, pts, "#141414", crackW + 0.5, 0.95);
  }
  // Quartz veins: pale on color, smooth (dark) on roughness, raised on bump.
  const veinW = Math.max(1.6, size / 110);
  for (const pts of veins) {
    strokePts(mc, pts, "#efe9dc", veinW, 0.95);
    strokePts(mc, pts, "#fbf8f0", veinW * 0.5, 0.9);
    strokePts(rc, pts, "#404040", veinW, 0.9);
    strokePts(bc, pts, "#bcbcbc", veinW, 0.9);
  }

  return {
    map: toTexture(mapCanvas, { srgb: true }),
    roughnessMap: toTexture(roughCanvas),
    bumpMap: toTexture(bumpCanvas),
  };
}

// ---------------------------------------------------------------------------
// Prop textures (256px, color only): tent canvas, wood planks, desert ground.
// ---------------------------------------------------------------------------

function paintTentCanvas(p: Painter) {
  p.c.fillStyle = "#ab9c6c";
  p.c.fillRect(0, 0, p.S, p.S);
  blotches(p, 10, ["#9d8d5e", "#b7a877", "#a39468"], 24, 60, 0.3, null);
  // Subtle weave: faint horizontal + vertical thread lines.
  p.c.globalAlpha = 0.08;
  for (let i = 0; i < p.S; i += 2) {
    p.c.fillStyle = i % 4 === 0 ? "#8a7c50" : "#c4b586";
    p.c.fillRect(0, i, p.S, 1);
    p.c.fillRect(i, 0, 1, p.S);
  }
  p.c.globalAlpha = 1;
  speckle(p, 500, ["#9d8d5e", "#bcae7e"], null, 0.5, 1.1, 0.5);
  // Two seam lines with stitch dashes.
  for (const fx of [0.34, 0.67]) {
    const x = Math.round(p.S * fx);
    p.c.globalAlpha = 0.55;
    p.c.fillStyle = "#7d6f47";
    p.c.fillRect(x, 0, 2, p.S);
    p.c.globalAlpha = 0.8;
    p.c.fillStyle = "#6b5f3c";
    for (let y = 4; y < p.S; y += 10) p.c.fillRect(x - 2, y, 6, 2);
  }
  p.c.globalAlpha = 1;
}

function paintWood(p: Painter) {
  p.c.fillStyle = "#7d5a36";
  p.c.fillRect(0, 0, p.S, p.S);
  const planks = 4;
  const ph = p.S / planks;
  for (let i = 0; i < planks; i++) {
    const y0 = i * ph;
    p.c.globalAlpha = 0.5;
    p.c.fillStyle = pick(p, ["#87653f", "#755231", "#81603a", "#795733"]);
    p.c.fillRect(0, y0, p.S, ph);
    p.c.globalAlpha = 1;
    // Grain streaks: wavy horizontal lines, integer periods so they tile.
    for (let g = 0; g < 9; g++) {
      wavyHLine(p, y0 + rand(p, 3, ph - 3), rand(p, 0.6, 1.6), 3,
        pick(p, ["#654626", "#96754c", "#5d3f22"]), 1, 0.45);
    }
    // Dark plank separation.
    p.c.fillStyle = "#3c2812";
    p.c.fillRect(0, y0 + ph - 2, p.S, 2);
    p.c.globalAlpha = 0.35;
    p.c.fillStyle = "#c8a06a";
    p.c.fillRect(0, y0, p.S, 1);
    p.c.globalAlpha = 1;
  }
  // A knot or two: concentric ellipses.
  for (let i = 0; i < 2; i++) {
    const x = rand(p, p.S * 0.15, p.S * 0.85);
    const y = rand(p, p.S * 0.15, p.S * 0.85);
    for (let r = 7; r > 1; r -= 2) {
      p.c.globalAlpha = 0.6;
      p.c.strokeStyle = r % 4 === 1 ? "#54391e" : "#96754c";
      p.c.lineWidth = 1.4;
      p.c.beginPath();
      p.c.ellipse(x, y, r * 1.4, r, 0.3, 0, Math.PI * 2);
      p.c.stroke();
    }
    p.c.globalAlpha = 1;
    p.c.fillStyle = "#402a12";
    p.c.beginPath();
    p.c.ellipse(x, y, 2, 1.6, 0.3, 0, Math.PI * 2);
    p.c.fill();
  }
  speckle(p, 350, ["#6b4a29", "#96754c"], null, 0.5, 1.1, 0.5);
}

function paintGround(p: Painter) {
  fillBoth(p, "#c0a172", "#808080");
  blotches(p, 14, ["#b08e5c", "#cdb086", "#a9855a"], 22, 62, 0.32, "#787878", 0.2);
  speckle(p, 1600, ["#b08e5c", "#d0b98c", "#9c7c4e", "#c9ad7d"], ["#8c8c8c", "#6f6f6f"], 0.5, 1.3, 0.85);
  pebbles(p, 24, ["#9a8a70", "#8d7c60", "#a89a80", "#87755c"], 1.6, 4.2);
  // Sparse dry-grass strokes: thin curved blades.
  for (let i = 0; i < 26; i++) {
    const x = p.rng() * p.S;
    const y = p.rng() * p.S;
    const blades = 3 + Math.floor(p.rng() * 3);
    wrappedDraw(p, (c) => {
      for (let bl = 0; bl < blades; bl++) {
        const lean = rand(p, -9, 9);
        const hgt = rand(p, 7, 15);
        c.globalAlpha = 0.85;
        c.strokeStyle = pick(p, ["#a3903f", "#8f7f35", "#b3a052", "#7d7030"]);
        c.lineWidth = 1.1;
        c.beginPath();
        c.moveTo(x, y);
        c.quadraticCurveTo(x + lean * 0.4, y - hgt * 0.6, x + lean, y - hgt);
        c.stroke();
      }
    });
  }
  p.c.globalAlpha = 1;
}

export function buildPropTextures(): {
  canvas: THREE.CanvasTexture;
  wood: THREE.CanvasTexture;
  ground: THREE.CanvasTexture;
} {
  const size = 256;
  const build = (
    name: string,
    paint: (p: Painter) => void,
    repeat: boolean,
  ): THREE.CanvasTexture => {
    const [cv, c] = makeCanvas(size);
    paint({ c, b: null, rng: mulberry32(seedFromName(`bg-prop:${name}`)), S: size });
    return toTexture(cv, { srgb: true, repeat });
  };
  return {
    canvas: build("canvas", paintTentCanvas, false),
    wood: build("wood", paintWood, false),
    ground: build("ground", paintGround, true),
  };
}
