/** (c) Triplanar, world-space strata + (d) density occlusion. Patches MeshStandardMaterial. */
import * as THREE from 'three';

export const MAX_STRATA = 8;

export interface StrataOptions {
  albedo: THREE.Texture;   // array texture (KTX2/CompressedArrayTexture), sRGB, one layer per stratum
  nrao: THREE.Texture;     // array texture, linear: R,G = normal XY, B = roughness, A = AO
  tops: number[];          // top height (m) of each stratum, ASCENDING; index 0 is deepest
  tileMetres: number;      // world size of one texture repeat
  faultPoint: THREE.Vector3;
  faultNormal: THREE.Vector3;
  faultThrow: number;      // vertical offset (m) of the side the normal points to; 0 = no fault
}

export function createTerrainMaterial(o: StrataOptions): THREE.MeshStandardMaterial {
  if (o.tops.length < 1 || o.tops.length > MAX_STRATA) throw new Error('bad strata count');
  const tops = Array.from({ length: MAX_STRATA }, (_, i) => o.tops[i] ?? 1e6);
  const uniforms = {
    uAlbedo: { value: o.albedo }, uNrao: { value: o.nrao },
    uTops: { value: tops }, uCount: { value: o.tops.length }, uTile: { value: o.tileMetres },
    uFaultP: { value: o.faultPoint }, uFaultN: { value: o.faultNormal }, uThrow: { value: o.faultThrow },
  };
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
attribute float occ;
varying float vOcc;
varying vec3 vWPos;
varying vec3 vWNormal;`)
      .replace('#include <project_vertex>', /* glsl */`#include <project_vertex>
vOcc = occ;
vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vWNormal = normalize(mat3(modelMatrix) * objectNormal); // uniform scale only`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <map_fragment>', FRAG_SAMPLE)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(sNrao.b, 0.05, 1.0);')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(sNormalW, 0.0)).xyz);')
      // occlusion dims ambient light only; sun and headlamp stay physically direct
      .replace('#include <aomap_fragment>', /* glsl */`
float terrainAO = sNrao.a * mix(0.15, 1.0, vOcc);
reflectedLight.indirectDiffuse *= terrainAO;
reflectedLight.indirectSpecular *= terrainAO;`);
  };
  mat.customProgramCacheKey = () => 'bg-terrain-v1';
  return mat;
}

const FRAG_PARS = /* glsl */`
precision highp sampler2DArray;
uniform sampler2DArray uAlbedo;
uniform sampler2DArray uNrao;
uniform float uTops[${MAX_STRATA}];
uniform int uCount;
uniform float uTile;
uniform vec3 uFaultP;
uniform vec3 uFaultN;
uniform float uThrow;
varying float vOcc;
varying vec3 vWPos;
varying vec3 vWNormal;

float bgHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1); p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float bgNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(bgHash(i), bgHash(i + vec3(1,0,0)), f.x),
                 mix(bgHash(i + vec3(0,1,0)), bgHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(bgHash(i + vec3(0,0,1)), bgHash(i + vec3(1,0,1)), f.x),
                 mix(bgHash(i + vec3(0,1,1)), bgHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}

// Triplanar with a whiteout-style normal blend. Gradients are passed in so that
// sampling inside a branch keeps correct mip selection.
void bgTriplanar(float layer, vec3 p, vec3 dx, vec3 dy, vec3 n, vec3 w,
                 out vec3 albedo, out vec3 normalW, out vec2 ra) {
  vec4 ax = textureGrad(uAlbedo, vec3(p.zy, layer), dx.zy, dy.zy);
  vec4 ay = textureGrad(uAlbedo, vec3(p.xz, layer), dx.xz, dy.xz);
  vec4 az = textureGrad(uAlbedo, vec3(p.xy, layer), dx.xy, dy.xy);
  vec4 mx = textureGrad(uNrao, vec3(p.zy, layer), dx.zy, dy.zy);
  vec4 my = textureGrad(uNrao, vec3(p.xz, layer), dx.xz, dy.xz);
  vec4 mz = textureGrad(uNrao, vec3(p.xy, layer), dx.xy, dy.xy);
  albedo = ax.rgb * w.x + ay.rgb * w.y + az.rgb * w.z;
  ra = mx.ba * w.x + my.ba * w.y + mz.ba * w.z;
  vec2 tx = mx.rg * 2.0 - 1.0, ty = my.rg * 2.0 - 1.0, tz = mz.rg * 2.0 - 1.0;
  vec3 nx = vec3(tx + n.zy, n.x);
  vec3 ny = vec3(ty + n.xz, n.y);
  vec3 nz = vec3(tz + n.xy, n.z);
  normalW = normalize(nx.zyx * w.x + ny.xzy * w.y + nz.xyz * w.z);
}
`;

const FRAG_SAMPLE = /* glsl */`
vec3 bgN = normalize(vWNormal);
vec3 bgW = pow(abs(bgN), vec3(4.0));
bgW /= (bgW.x + bgW.y + bgW.z);
vec3 bgP = vWPos / uTile, bgDx = dFdx(bgP), bgDy = dFdy(bgP);

// strata height: restore the pre-fault elevation, then warp so contacts are not ruler-straight
float bgH = vWPos.y - (dot(vWPos - uFaultP, uFaultN) > 0.0 ? uThrow : 0.0);
bgH += (bgNoise(vWPos * 1.7) - 0.5) * 0.12 + (bgNoise(vWPos * 9.0) - 0.5) * 0.025;

int bgLayer = 0;
for (int i = 0; i < ${MAX_STRATA - 1}; i++) {
  if (i < uCount - 1 && bgH > uTops[i]) bgLayer = i + 1;
}
vec3 sAlbedo, sNormalW; vec2 bgRA;
bgTriplanar(float(bgLayer), bgP, bgDx, bgDy, bgN, bgW, sAlbedo, sNormalW, bgRA);
// 2 cm transition up into the next bed; the second set of taps is paid only there
if (bgLayer < uCount - 1) {
  float t = smoothstep(uTops[bgLayer] - 0.02, uTops[bgLayer], bgH) * 0.5;
  if (t > 0.001) {
    vec3 a2, n2; vec2 r2;
    bgTriplanar(float(bgLayer + 1), bgP, bgDx, bgDy, bgN, bgW, a2, n2, r2);
    sAlbedo = mix(sAlbedo, a2, t); sNormalW = normalize(mix(sNormalW, n2, t)); bgRA = mix(bgRA, r2, t);
  }
}
if (bgLayer > 0) {
  float t = 0.5 - 0.5 * smoothstep(uTops[bgLayer - 1], uTops[bgLayer - 1] + 0.02, bgH);
  if (t > 0.001) {
    vec3 a2, n2; vec2 r2;
    bgTriplanar(float(bgLayer - 1), bgP, bgDx, bgDy, bgN, bgW, a2, n2, r2);
    sAlbedo = mix(sAlbedo, a2, t); sNormalW = normalize(mix(sNormalW, n2, t)); bgRA = mix(bgRA, r2, t);
  }
}
vec4 sNrao = vec4(0.0, 0.0, bgRA.x, bgRA.y);
diffuseColor.rgb *= sAlbedo * mix(0.9, 1.1, bgNoise(vWPos * 0.6)); // break tiling
`;
