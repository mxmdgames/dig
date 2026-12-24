// Hell Creek slice — world definition: coarse density field + strata textures.
//
// Geology (EXPEDITION-SITES.md, Site 1): one formation, two facies.
//   topsoil / modern surface — float and loose finds only
//   floodplain mudstone      — overbank muds (upper facies)
//   channel sandstone        — the bone layer (lower facies)
// The kit terrain material colours by world height, so the section is
// defined by two world-Y contacts. The badlands slope falls from west to
// east, so walking downslope walks down-section: mudstone, then the
// sandstone outcrop where the bone bed weathers out. That is the
// prospecting lesson the slice teaches.
import * as THREE from "three";
import { makeVolume, type Volume } from "./kit/volume";

export const WORLD = {
  origin: [-14, 0, -14] as [number, number, number],
  cell: 0.5,
  dims: [57, 22, 57] as [number, number, number],
};

/** Strata contacts (world Y). tops[] is ascending, index 0 = deepest. */
export const STRATA = {
  tops: [4.15, 6.35], // sandstone top, mudstone top
  names: ["channel sandstone", "floodplain mudstone", "topsoil"],
};

/** Deterministic RNG (mulberry32) so the quarry is the same every visit. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The undisturbed surface: a coulee slope falling west -> east, with an
 *  erosion notch cut into the sandstone outcrop at the bone bed — that
 *  notch is why bone weathers out there at all. */
export function surfaceHeight(x: number, z: number): number {
  const base = 7.6 - 0.145 * (x + 14);
  const und =
    0.38 * Math.sin(x * 0.33 + 1.7) * Math.cos(z * 0.29 + 0.4) +
    0.18 * Math.sin(x * 0.9) * Math.sin(z * 0.7);
  const dx = x - 7.7, dz = z + 0.55;
  const notch = -0.6 * Math.exp(-(dx * dx + dz * dz) / (2 * 1.6 * 1.6));
  const swale = -0.3 * Math.exp(-((z - 3.5) * (z - 3.5)) / (2 * 1.2 * 1.2));
  return base + und + notch + swale;
}

export function buildCoarseVolume(): Volume {
  const v = makeVolume(WORLD.dims, WORLD.cell, WORLD.origin);
  const [nx, ny, nz] = WORLD.dims;
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        const wx = WORLD.origin[0] + x * WORLD.cell;
        const wy = WORLD.origin[1] + y * WORLD.cell;
        const wz = WORLD.origin[2] + z * WORLD.cell;
        v.data[x + nx * (y + ny * z)] = wy - surfaceHeight(wx, wz);
      }
  return v;
}

// ---- procedural strata array textures (stand-in for KTX2 array assets) ----
// Layer order matches the material: 0 sandstone, 1 mudstone, 2 topsoil.
// albedo: sRGB colour. nrao: R,G normal XY (tangent space, 0.5 = flat),
// B roughness, A ambient occlusion multiplier.
const LAYER_STYLE = [
  { base: [0.76, 0.64, 0.47], fleck: [0.62, 0.5, 0.36], rough: 0.92 }, // sandstone — tan, grainy
  { base: [0.58, 0.47, 0.38], fleck: [0.45, 0.36, 0.29], rough: 0.97 }, // mudstone — grey-brown, blocky
  { base: [0.5, 0.4, 0.3], fleck: [0.38, 0.3, 0.22], rough: 1.0 },     // topsoil — dark, organic
];

export function buildStrataTextures(size = 256): { albedo: THREE.DataArrayTexture; nrao: THREE.DataArrayTexture } {
  const layers = LAYER_STYLE.length;
  const albedoData = new Uint8Array(size * size * 4 * layers);
  const nraoData = new Uint8Array(size * size * 4 * layers);
  const rand = rng(1379);
  // per-layer value-noise field, tileable by construction (wrapped lattice)
  const lattice = 16;
  const grids: Float32Array[] = [];
  for (let l = 0; l < layers; l++) {
    const g = new Float32Array(lattice * lattice);
    for (let i = 0; i < g.length; i++) g[i] = rand();
    grids.push(g);
  }
  const noise = (l: number, u: number, v: number) => {
    const g = grids[l]!;
    const x = u * lattice, y = v * lattice;
    const xi = Math.floor(x) % lattice, yi = Math.floor(y) % lattice;
    const xf = x - Math.floor(x), yf = y - Math.floor(y);
    const s = (a: number, b: number, t: number) => a + (b - a) * (t * t * (3 - 2 * t));
    const at = (i: number, j: number) => g[((j % lattice) * lattice + (i % lattice))]!;
    return s(s(at(xi, yi), at(xi + 1, yi), xf), s(at(xi, yi + 1), at(xi + 1, yi + 1), xf), yf);
  };
  for (let l = 0; l < layers; l++) {
    const st = LAYER_STYLE[l]!;
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const i = (l * size * size + y * size + x) * 4;
        const u = x / size, v = y / size;
        const n1 = noise(l, u, v);
        const n2 = noise(l, (u * 4) % 1, (v * 4) % 1);
        const grain = 0.82 + n1 * 0.28 + (n2 - 0.5) * 0.14;
        const fleck = n2 > 0.86 ? 0.85 : 1.0; // sparse darker grains
        albedoData[i] = Math.round(255 * Math.min(1, st.base[0]! * grain * fleck));
        albedoData[i + 1] = Math.round(255 * Math.min(1, st.base[1]! * grain * fleck));
        albedoData[i + 2] = Math.round(255 * Math.min(1, st.base[2]! * grain * fleck));
        albedoData[i + 3] = 255;
        // gentle bump: derive pseudo-normal tilt from the fine noise
        const nx = (noise(l, ((x + 1) / size * 4) % 1, (v * 4) % 1) - n2) * 0.9;
        const ny = (noise(l, (u * 4) % 1, ((y + 1) / size * 4) % 1) - n2) * 0.9;
        nraoData[i] = Math.round(255 * (0.5 + nx));
        nraoData[i + 1] = Math.round(255 * (0.5 + ny));
        nraoData[i + 2] = Math.round(255 * st.rough);
        nraoData[i + 3] = 235; // AO near 1; the density occlusion does the real work
      }
  }
  const albedo = new THREE.DataArrayTexture(albedoData, size, size, layers);
  albedo.colorSpace = THREE.SRGBColorSpace;
  const nrao = new THREE.DataArrayTexture(nraoData, size, size, layers);
  for (const t of [albedo, nrao]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.needsUpdate = true;
  }
  return { albedo, nrao };
}
