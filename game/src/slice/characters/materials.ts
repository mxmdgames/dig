// @ts-nocheck
// VENDORED from mxmdgames/dig models/characters (modules/character-models)
// — see characters.ts header for provenance and the list of adaptations.
// Material slots for the character-models module.
//
// Same discipline as fossil-models/materials.js: geometry NEVER creates
// its own materials, it assigns a slot. Fossil slots are re-exported so
// character builders can use STEEL/WOOD/CANVAS/etc. for held gear, and
// this file adds the skin / cloth / hair slots characters need.
//
// No slot uses vertexColors: character color variation is per-part slot
// choice, not painted vertices.
import * as THREE from 'three';
import { SLOTS as FOSSIL_SLOTS } from '../models/materials';

function slot(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.92, metalness: 0.0, ...opts });
}

export const CHARACTER_SLOTS = {
  // Skin — two tones on purpose: Marlowe fair/weathered, crew warmer.
  SKIN: slot(0xc99e7d, { roughness: 0.72 }),
  SKIN_WARM: slot(0xa9744f, { roughness: 0.72 }),
  SKIN_SHADOW: slot(0xa87f5c, { roughness: 0.78 }),

  // Hair.
  HAIR_SILVER: slot(0xb9b4ac, { roughness: 0.85 }),
  HAIR_DARK: slot(0x2e2620, { roughness: 0.85 }),
  HAIR_STUBBLE: slot(0x4a3d31, { roughness: 0.95 }),

  // Marlowe's kit (concept-art/39).
  SHIRT_KHAKI: slot(0x8f8a70, { roughness: 1.0 }),   // faded khaki field shirt
  VEST_CANVAS: slot(0x9a8a64, { roughness: 1.0 }),   // tan canvas fishing vest
  VEST_DARK: slot(0x77694c, { roughness: 1.0 }),     // vest pocket flaps / trim
  DENIM: slot(0x51637c, { roughness: 1.0 }),         // worn blue jeans
  DENIM_DARK: slot(0x3d4c63, { roughness: 1.0 }),

  // Crew kit (concept-art/40).
  SHIRT_DUST: slot(0x7d7f6e, { roughness: 1.0 }),    // dusty gray-green work shirt
  CARGO: slot(0x6f6a52, { roughness: 1.0 }),          // olive-brown cargo pants
  CARGO_DARK: slot(0x59543f, { roughness: 1.0 }),
  CAP: slot(0x3f4145, { roughness: 1.0 }),           // charcoal baseball cap

  // Shared wear.
  LEATHER: slot(0x77552f, { roughness: 0.82 }),      // boots, belt
  LEATHER_DARK: slot(0x4f3820, { roughness: 0.85 }), // soles, hat
  GLOVE: slot(0x9c8a68, { roughness: 1.0 }),         // dirty tan work gloves (ref 26)
  GLOVE_DARK: slot(0x77694e, { roughness: 1.0 }),
  HAT: slot(0x5d4c33, { roughness: 1.0 }),           // Marlowe's wide-brim field hat
  EYE: slot(0x241d18, { roughness: 0.35 }),          // eyes — slight sheen
  BOTTLE: slot(0xe8e6df, { roughness: 0.45 }),       // consolidant squeeze bottle
};

export const SLOTS = { ...FOSSIL_SLOTS, ...CHARACTER_SLOTS };
export default SLOTS;
