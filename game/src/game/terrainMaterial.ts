// terrainMaterial.ts — triplanar, height-blended stratigraphy material for
// BREAKING GROUND terrain (visual overhaul).
//
// One MeshStandardMaterial whose fragment shader (injected via
// onBeforeCompile) samples the per-layer canvas textures from
// buildLayerTextures() in WORLD space, projected along all three axes and
// blended by the world normal (classic triplanar). There are no UVs on the
// terrain geometry and none are needed — the smooth density-field mesher
// that lands later emits position + normal + vertex color only, and this
// material works unchanged on it.
//
// Stratigraphy (data.ts LAYERS, 2 m bands; voxel centre y = -gy - 0.5, so a
// fragment's continuous depth is -worldY - 0.5):
//   depth 0-2 topsoil · 2-4 sediment · 4-6 sandstone · 6-8 shale ·
//   8-10 limestone · 10-12 deep
// Layer selection is by world Y with a ~0.3 m soft blend across each band
// boundary, plus a ±0.12 m world-space value-noise wobble on the boundary
// height so strata undulate instead of forming perfect planes.
//
// Slope rule: on near-horizontal up-facing surfaces near the surface
// (y > ~-2 m, fading out by -3 m) the colour blends toward topsoil/dust, so
// flat ground reads as soil while steep trench walls show the band's rock.
// This is what stops a dug pit looking like a stamped layer cake.
//
// Bump: the matching bump maps are triplanar-sampled with the exact same
// layer blend as the colour, the resulting height is stored during the map
// pass, and the normal is perturbed in normal_fragment_maps with the
// surface-gradient method three.js itself uses for bump maps
// (perturbNormalArb on dFdx/dFdy of the height). Normals therefore respond
// to the sun / headlamp exactly like a stock bump-mapped material.
//
// Vertex colours: the material sets NO `map`, so three's own
// `#include <color_fragment>` still multiplies diffuseColor by vColor after
// our injected map pass — the mesher's face-shade × depth-dim tint keeps
// working exactly as it did on the old white-noise material.
//
// Texture scale: uTexScale = 0.5 → one texture tile spans 2 m of world
// space. The layer painters put their legible features (lamination bands,
// pebbles, cracks) at roughly 1/8–1/2 of a tile, i.e. ~0.25–1 m at this
// scale, so 1 m features read at digging distance without the grain going
// mushy or the tiling strobing at camp distance. 1.0 (1 m tiles) made the
// painted features sub-metre noise; 0.25 (4 m tiles) stretched pebbles and
// shale laminae past plausibility.
//
// Quality: setQuality(sizePx) rebuilds the layer textures at the new size
// and repoints the (stable) uniform objects — no shader recompile, no
// per-frame work. sizePx <= 128 is the LOW path: uTriplanarDetail = 0,
// which skips the boundary-noise wobble and the bump perturbation (uniform
// branch; the texture samples themselves stay, they are the material).
//
// No per-frame allocations and no per-frame JS work after creation: the
// shader reference and uniform objects are created once and mutated only
// by setQuality().

import * as THREE from "three";
import { buildLayerTextures, type LayerTextureSet, type TerrainTile } from "./textures";

export interface TerrainMaterialHandle {
  material: THREE.MeshStandardMaterial;
  setQuality(sizePx: number): void;
  dispose(): void;
}

/** Layer tiles in stratigraphy order (band index 0..5). */
const BAND_TILES: TerrainTile[] = ["topsoil", "sediment", "sandstone", "shale", "limestone", "deep"];

const FRAG_HEADER = /* glsl */ `
uniform sampler2D uTriMap0;
uniform sampler2D uTriMap1;
uniform sampler2D uTriMap2;
uniform sampler2D uTriMap3;
uniform sampler2D uTriMap4;
uniform sampler2D uTriMap5;
uniform sampler2D uTriBump0;
uniform sampler2D uTriBump1;
uniform sampler2D uTriBump2;
uniform sampler2D uTriBump3;
uniform sampler2D uTriBump4;
uniform sampler2D uTriBump5;
uniform float uTriplanarDetail;
uniform float uTriTexScale;
uniform float uTriBumpScale;
varying vec3 vTriWorldPos;
// Height from the colour pass, consumed by the bump perturbation later in
// main() (normal_fragment_maps runs after map_fragment).
float gTriBumpH = 0.5;

float triHash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}
float triValueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = triHash21(i);
  float b = triHash21(i + vec2(1.0, 0.0));
  float c = triHash21(i + vec2(0.0, 1.0));
  float d = triHash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
vec3 triWeights(vec3 n) {
  vec3 w = pow(abs(n), vec3(4.0));
  return w / max(w.x + w.y + w.z, 1e-4);
}
vec3 triProjColor(sampler2D tex, vec3 wp, vec3 w) {
  vec3 c = texture2D(tex, wp.zy * uTriTexScale).rgb * w.x;
  c += texture2D(tex, wp.xz * uTriTexScale).rgb * w.y;
  c += texture2D(tex, wp.xy * uTriTexScale).rgb * w.z;
  return c;
}
float triProjBump(sampler2D tex, vec3 wp, vec3 w) {
  float h = texture2D(tex, wp.zy * uTriTexScale).r * w.x;
  h += texture2D(tex, wp.xz * uTriTexScale).r * w.y;
  h += texture2D(tex, wp.xy * uTriTexScale).r * w.z;
  return h;
}
vec3 triLayerColor(int i, vec3 wp, vec3 w) {
  if (i <= 0) return triProjColor(uTriMap0, wp, w);
  if (i == 1) return triProjColor(uTriMap1, wp, w);
  if (i == 2) return triProjColor(uTriMap2, wp, w);
  if (i == 3) return triProjColor(uTriMap3, wp, w);
  if (i == 4) return triProjColor(uTriMap4, wp, w);
  return triProjColor(uTriMap5, wp, w);
}
float triLayerBump(int i, vec3 wp, vec3 w) {
  if (i <= 0) return triProjBump(uTriBump0, wp, w);
  if (i == 1) return triProjBump(uTriBump1, wp, w);
  if (i == 2) return triProjBump(uTriBump2, wp, w);
  if (i == 3) return triProjBump(uTriBump3, wp, w);
  if (i == 4) return triProjBump(uTriBump4, wp, w);
  return triProjBump(uTriBump5, wp, w);
}
// Colour + bump height for the stratigraphy at a world position.
void triStrata(vec3 wp, vec3 wn, out vec3 col, out float height) {
  vec3 w = triWeights(wn);
  float wob = 0.0;
  if (uTriplanarDetail > 0.5) {
    // Strata undulation: boundary height wanders ±0.12 m over ~2-4 m of
    // horizontal travel. A function of (x,z) only, so a vertical wall
    // still shows one continuous wavy boundary.
    wob = (triValueNoise(wp.xz * 0.55) - 0.5) * 0.24;
  }
  // Continuous band coordinate: 0 at the surface voxel centres, +1 per 2 m.
  float lt = clamp((-wp.y - 0.5 + wob) * 0.5, 0.0, 4.999);
  int i0 = int(floor(lt));
  float f = lt - floor(lt);
  // ~0.3 m soft zone across each boundary (0.15 in band units).
  float blend = smoothstep(0.85, 1.0, f);
  col = triLayerColor(i0, wp, w);
  height = triLayerBump(i0, wp, w);
  if (blend > 0.001 && i0 < 5) {
    col = mix(col, triLayerColor(i0 + 1, wp, w), blend);
    height = mix(height, triLayerBump(i0 + 1, wp, w), blend);
  }
  // Slope rule: flat, up-facing ground near the surface gathers soil/dust.
  float dust = smoothstep(0.55, 0.85, wn.y) * smoothstep(-3.0, -2.0, wp.y);
  if (dust > 0.001) {
    col = mix(col, triLayerColor(0, wp, w), dust * 0.85);
    height = mix(height, triLayerBump(0, wp, w), dust * 0.85);
  }
}
// three.js bump-mapping perturbation (same math as perturbNormalArb in
// normal_fragment_maps), fed with screen-space derivatives of our height.
vec3 triPerturbNormal(vec3 eyePos, vec3 surfNorm, vec2 grad, float faceDir) {
  vec3 vSigmaX = dFdx(eyePos);
  vec3 vSigmaY = dFdy(eyePos);
  vec3 R1 = cross(vSigmaY, surfNorm);
  vec3 R2 = cross(surfNorm, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDir;
  vec3 vGrad = sign(fDet) * (grad.x * R1 + grad.y * R2);
  return normalize(abs(fDet) * surfNorm - vGrad);
}
`;

const VERT_HEADER = /* glsl */ `
varying vec3 vTriWorldPos;
`;

export function createTerrainMaterial(opts?: { textureSize?: number }): TerrainMaterialHandle {
  // RENDERING-MANDATES hard cap: layer sets never exceed 256 px in this
  // pass (9 layers × color+bump at 256² ≈ 4.5 MiB GPU — see report).
  let textureSize = Math.min(256, opts?.textureSize ?? 256);
  let textures: Record<TerrainTile, LayerTextureSet> = buildLayerTextures(textureSize);
  let disposed = false;

  // Stable uniform objects: onBeforeCompile hands these exact objects to
  // the shader, so setQuality() can repoint them without a recompile.
  const uniforms: Record<string, THREE.IUniform> = {
    uTriplanarDetail: { value: textureSize <= 128 ? 0 : 1 },
    uTriTexScale: { value: 0.5 },
    uTriBumpScale: { value: 2.2 },
  };
  BAND_TILES.forEach((tile, i) => {
    uniforms[`uTriMap${i}`] = { value: textures[tile].map };
    uniforms[`uTriBump${i}`] = { value: textures[tile].bumpMap };
  });

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.97,
    metalness: 0,
    side: THREE.DoubleSide,
  });

  material.onBeforeCompile = (shader) => {
    for (const key of Object.keys(uniforms)) shader.uniforms[key] = uniforms[key]!;
    material.userData.shader = shader;

    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${VERT_HEADER}`)
      .replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>\n vTriWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${FRAG_HEADER}`)
      .replace(
        "#include <map_fragment>",
        /* glsl */ `
        {
          vec3 triWN = normalize(inverseTransformDirection(normalize(vNormal), viewMatrix));
          if (!gl_FrontFacing) triWN = -triWN;
          vec3 triCol;
          float triH;
          triStrata(vTriWorldPos, triWN, triCol, triH);
          diffuseColor.rgb = triCol;
          gTriBumpH = triH;
        }
        `,
      )
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `
        #include <normal_fragment_maps>
        if (uTriplanarDetail > 0.5) {
          vec2 triDH = vec2(dFdx(gTriBumpH), dFdy(gTriBumpH)) * uTriBumpScale;
          float triFaceDir = gl_FrontFacing ? 1.0 : -1.0;
          normal = triPerturbNormal(-vViewPosition, normal, triDH, triFaceDir);
        }
        `,
      );
  };
  // Keep this material's program distinct from stock MeshStandardMaterials.
  material.customProgramCacheKey = () => "bg-terrain-triplanar-v1";
  material.userData.uniforms = uniforms;

  const disposeTextures = (set: Record<TerrainTile, LayerTextureSet>) => {
    for (const tile of BAND_TILES) {
      set[tile].map.dispose();
      set[tile].bumpMap.dispose();
    }
    // dike / rim / vein are part of the shared layer set but unused by the
    // terrain bands; dispose them too so a rebuild leaks nothing.
    for (const tile of ["dike", "rim", "vein"] as TerrainTile[]) {
      set[tile].map.dispose();
      set[tile].bumpMap.dispose();
    }
  };

  return {
    material,
    setQuality(sizePx: number) {
      sizePx = Math.min(256, sizePx); // mandates hard cap, see above
      if (disposed || sizePx === textureSize) return;
      const next = buildLayerTextures(sizePx);
      BAND_TILES.forEach((tile, i) => {
        uniforms[`uTriMap${i}`]!.value = next[tile].map;
        uniforms[`uTriBump${i}`]!.value = next[tile].bumpMap;
      });
      uniforms.uTriplanarDetail!.value = sizePx <= 128 ? 0 : 1;
      disposeTextures(textures);
      textures = next;
      textureSize = sizePx;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      disposeTextures(textures);
      material.dispose();
    },
  };
}
