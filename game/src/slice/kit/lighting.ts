/** (d) Hybrid lighting. Baked maps hold INDIRECT light only; sun and headlamp are real time. */
import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';

export function setupLighting(renderer: THREE.WebGLRenderer, scene: THREE.Scene,
                              camera: THREE.Camera, digCentre: THREE.Vector3, halfSize = 6) {
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;  // static sun: redraw only when geometry changes
  renderer.shadowMap.needsUpdate = true;

  const sun = new THREE.DirectionalLight(0xfff0dd, 3);
  sun.position.copy(digCentre).add(new THREE.Vector3(8, 12, 5));
  sun.target.position.copy(digCentre);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -halfSize, right: halfSize, top: halfSize, bottom: -halfSize, near: 1, far: 40 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.02;

  // Ambient for dynamic terrain; occlusion from the density field modulates it.
  const sky = new THREE.HemisphereLight(0xbcd4ff, 0x8a6a4a, 1.2);

  // Keep it in the scene always: changing the light COUNT recompiles shaders. Toggle intensity.
  const lamp = new THREE.SpotLight(0xfff4e5, 0, 8, Math.PI / 6, 0.6, 2);
  lamp.position.set(0.12, 0.08, 0);
  lamp.target.position.set(0, 0, -2);
  camera.add(lamp, lamp.target);
  scene.add(camera, sun, sun.target, sky);

  return {
    invalidateShadows: () => { renderer.shadowMap.needsUpdate = true; },
    setHeadlamp: (on: boolean) => { lamp.intensity = on ? 6 : 0; },
  };
}

/**
 * Static scenery: Blender Cycles bake, "Diffuse" with Indirect only (no Direct, no Color),
 * into a second UV set. Exported as TEXCOORD_1, delivered as a separate linear texture.
 * Because a lightMap adds to hemisphere light, that light is removed for these materials.
 */
export function applyBakedIndirect(gltf: GLTF, lightMap: THREE.Texture, intensity = 1): void {
  lightMap.channel = 1;     // use uv1
  lightMap.flipY = false;   // glTF UV origin; compressed textures cannot be flipped at upload
  lightMap.needsUpdate = true;
  gltf.scene.traverse(obj => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (!obj.geometry.getAttribute('uv1')) return;
    const m = (obj.material as THREE.MeshStandardMaterial).clone();
    m.lightMap = lightMap;
    m.lightMapIntensity = intensity;
    m.onBeforeCompile = s => {
      // drop hemisphere irradiance so sky light is not counted twice
      s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_begin>',
        THREE.ShaderChunk.lights_fragment_begin.replace('( NUM_HEMI_LIGHTS > 0 )', '( 0 > 0 )'));
    };
    m.customProgramCacheKey = () => 'bg-baked-v1';
    obj.material = m;
    obj.castShadow = obj.receiveShadow = true;
  });
}
