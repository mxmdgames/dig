// postGrade.ts — warm colour-grade ShaderPass for BREAKING GROUND
// (visual overhaul, post chain lane).
//
// One small, tasteful grade that runs in the EffectComposer chain AFTER
// UnrealBloomPass and BEFORE OutputPass, i.e. it operates on linear HDR
// values; tone mapping + sRGB conversion stay with OutputPass, which reads
// them from the renderer (ACES Filmic, exposure driven by
// updateAtmosphere). The CSS vignette in theme.css is the only vignette —
// nothing vignette-shaped lives in this shader.
//
// What it does (all uniform-driven, no per-frame allocation — setWarmth
// is a single scalar write):
//   - warm multiply (1.05, 1.01, 0.93): sunlit surface reads late-afternoon
//     instead of neutral-grey voxel.
//   - saturation x1.06, scaled by warmth.
//   - a whisper of warm lift in the shadows: +(0.012, 0.007, 0.002)
//     * (1 - luma) * warmth, so shadowed earth stays warm-dark rather than
//     blue-grey, without lifting the whole frame.
// Deliberately absent (calm-sim, no arcade flash): chromatic aberration,
// film grain, sharpening, lens dirt, in-shader vignette.
//
// Warmth: 1 at the surface. The engine's updateAtmosphere depth-mix `m`
// drives setGradeWarmth(1 - m * 0.7), so deep underground the grade cools
// back to 0.3 and the scene stays lamplit-neutral instead of going orange
// under the headlamp.

import * as THREE from "three";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";

export const GRADE_WARM_MUL = new THREE.Vector3(1.05, 1.01, 0.93);
export const GRADE_SATURATION = 1.06;
export const GRADE_LIFT = new THREE.Vector3(0.012, 0.007, 0.002);

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uWarmth: { value: 1 },
    uWarmMul: { value: GRADE_WARM_MUL.clone() },
    uSaturation: { value: GRADE_SATURATION },
    uLift: { value: GRADE_LIFT.clone() },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uWarmth;
    uniform vec3 uWarmMul;
    uniform float uSaturation;
    uniform vec3 uLift;
    varying vec2 vUv;
    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 c = tex.rgb;
      float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
      // Warm multiply, faded toward neutral as warmth drops (underground).
      c *= mix(vec3(1.0), uWarmMul, uWarmth);
      // Saturation nudge, also warmth-scaled. Luma is recomputed after the
      // multiply so saturation pivots on the warmed colour.
      float warmLuma = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(warmLuma), c, mix(1.0, uSaturation, uWarmth));
      // Warm shadow lift: strongest in the darks, gone by mid-tones.
      c += uLift * (1.0 - clamp(luma, 0.0, 1.0)) * uWarmth;
      gl_FragColor = vec4(c, tex.a);
    }
  `,
};

export interface GradePassHandle {
  pass: ShaderPass;
  /** Stable uniform objects of the live pass (ShaderPass clones them). */
  uniforms: { [name: string]: THREE.IUniform };
  /** Scalar write only — safe per frame. w: 1 = full surface warmth. */
  setWarmth(w: number): void;
  dispose(): void;
}

export function createGradePass(): GradePassHandle {
  const pass = new ShaderPass(GradeShader);
  const uniforms = pass.uniforms as { [name: string]: THREE.IUniform };
  return {
    pass,
    uniforms,
    setWarmth(w: number) {
      uniforms.uWarmth!.value = w;
    },
    dispose() {
      pass.dispose();
    },
  };
}
