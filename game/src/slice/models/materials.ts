// @ts-nocheck
// VENDORED VERBATIM from mxmdgames/dig models/overhaul @ 8bac430:
// modules/fossil-models/materials.js (material SLOTS the skeleton builders
// assign from). The slice renders bones with its own material; the slots
// are vendored so buildBone() runs exactly as it does upstream.
// Only change vs upstream: this header.
// Material slots for the fossil-models module.
//
// Geometry code NEVER creates its own materials — it assigns one of these
// slots. The slots are plain MeshStandardMaterials with placeholder
// parameters; the visual-overhaul branch replaces their maps/roughness/
// vertex-color handling without touching any geometry code.
//
// Bone slots have vertexColors enabled: modelers may paint subtle color
// variation (iron staining, dark cracks) into geometry vertex colors.
// All other slots ignore vertex colors.
import * as THREE from 'three';

function slot(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.95, metalness: 0.0, ...opts });
}

export const SLOTS = {
  // Fossil bone — judged against concept-art/10 (mineralized bone).
  BONE: slot(0xcfc0a4, { vertexColors: true }),
  BONE_DARK: slot(0x8a7a5f, { vertexColors: true }),
  BONE_LIGHT: slot(0xe6dcc4, { vertexColors: true }),
  // Rock matrix still adhering to a partly exposed bone.
  MATRIX: slot(0x77644e, { roughness: 1.0 }),

  // Tools.
  STEEL: slot(0x9aa0a4, { roughness: 0.45, metalness: 0.85 }),
  STEEL_DARK: slot(0x565b5f, { roughness: 0.55, metalness: 0.8 }),
  BRASS: slot(0xa87f3f, { roughness: 0.4, metalness: 0.9 }),

  // Camp/site props.
  WOOD: slot(0x8a6f47, { roughness: 1.0 }),
  WOOD_DARK: slot(0x5f4a2f, { roughness: 1.0 }),
  CANVAS: slot(0xa5936f, { roughness: 1.0 }),
  CANVAS_DARK: slot(0x77683f, { roughness: 1.0 }),
  GLASS: slot(0xffd98a, {
    roughness: 0.25, metalness: 0.0,
    emissive: 0xffb84d, emissiveIntensity: 0.9, transparent: true, opacity: 0.92,
  }),
  ROPE: slot(0xb09a6d, { roughness: 1.0 }),
  PLASTER: slot(0xe8e2d2, { roughness: 0.9 }),
  RUBBER: slot(0x2e2c2a, { roughness: 1.0 }),
};

export default SLOTS;
