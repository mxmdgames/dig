// Breaking Ground — game data: geological layers, tools, fossil templates, upgrades.

export const GRID_W = 20; // x: -10..9
export const GRID_D = 20; // z: -2..17 (dig field south of camp)
export const GRID_H = 12; // depth levels 0 (surface) .. 11
export const X0 = -10;
export const Z0 = -2;

export interface LayerDef {
  name: string;
  hardness: number;
  color: number;
  colorAlt: number;
  depthLabel: string;
  // Corrected stratigraphy (single site, superposition holds — age increases
  // monotonically with depth): Hell Creek 66–68 Ma → Djadochta-equivalent
  // 71–75 Ma → seaway limestone 85–90 Ma (marine only) → Morrison 150–155 Ma,
  // with a ~60 Myr unconformity between the limestone and the Morrison.
  formation: string;
  ageLabel: string;
}

export const LAYERS: LayerDef[] = [
  { name: "Topsoil", hardness: 1, color: 0x6e4a2c, colorAlt: 0x7d5734, depthLabel: "0–2 m", formation: "Modern soil horizon", ageLabel: "present day" },
  { name: "Sediment", hardness: 1.6, color: 0x8a6a42, colorAlt: 0x96754a, depthLabel: "2–4 m", formation: "Hell Creek — floodplain mudstone", ageLabel: "66–68 Ma" },
  { name: "Sandstone", hardness: 2.6, color: 0xb99a6b, colorAlt: 0xc7a878, depthLabel: "4–6 m", formation: "Hell Creek — channel sandstone", ageLabel: "66–68 Ma" },
  { name: "Shale", hardness: 3.4, color: 0x5d564c, colorAlt: 0x686156, depthLabel: "6–8 m", formation: "Djadochta-equivalent — interdune mudstone", ageLabel: "71–75 Ma" },
  { name: "Limestone", hardness: 4.4, color: 0x9a958a, colorAlt: 0xa8a296, depthLabel: "8–10 m", formation: "Seaway limestone (Niobrara-equivalent) — marine", ageLabel: "85–90 Ma" },
  { name: "Deep Deposits", hardness: 5.4, color: 0x40382c, colorAlt: 0x4a4133, depthLabel: "10–12 m", formation: "Morrison Formation — river plain", ageLabel: "150–155 Ma" },
];

export function layerForDepth(depth: number): LayerDef {
  const idx = Math.min(LAYERS.length - 1, Math.floor(depth / 2));
  return LAYERS[idx] ?? LAYERS[0]!;
}

export type ToolId = "shovel" | "pickaxe" | "brush" | "hammer" | "drill";

export interface ToolDef {
  id: ToolId;
  name: string;
  key: string;
  power: number; // damage per hit vs voxel hardness
  fossilDamage: number; // integrity lost per hit on/near a fossil
  exposureGain: number; // fossil exposure gained per hit on a fossil voxel
  cooldownMs: number;
  durabilityCost: number;
  radius: number; // splash voxels damaged at reduced power
  blurb: string;
}

export const TOOLS: ToolDef[] = [
  { id: "shovel", name: "Hand Shovel", key: "1", power: 1.2, fossilDamage: 6, exposureGain: 0.04, cooldownMs: 260, durabilityCost: 0.5, radius: 0, blurb: "Loose soil and topsoil. Slow, honest work." },
  { id: "pickaxe", name: "Pickaxe", key: "2", power: 2.6, fossilDamage: 16, exposureGain: 0.02, cooldownMs: 340, durabilityCost: 0.9, radius: 1, blurb: "Breaks compact earth and soft rock. Splashes neighbours — dangerous near bone." },
  { id: "brush", name: "Excavation Brush", key: "3", power: 0.25, fossilDamage: 0, exposureGain: 0.22, cooldownMs: 170, durabilityCost: 0.15, radius: 0, blurb: "Precision work. Reveals fossil surface without harming it. Barely dents rock." },
  { id: "hammer", name: "Geological Hammer", key: "4", power: 1.9, fossilDamage: 5, exposureGain: 0.09, cooldownMs: 300, durabilityCost: 0.7, radius: 0, blurb: "Careful rock-breaking around specimens. Middle path between pick and brush." },
  { id: "drill", name: "Power Drill", key: "5", power: 4.2, fossilDamage: 22, exposureGain: 0.01, cooldownMs: 150, durabilityCost: 0.4, radius: 0, blurb: "Fast through anything. Eats battery and will shatter a fossil. Locked until purchased." },
];

export interface FossilDef {
  id: string;
  speciesId: string;
  species: string;
  bone: string;
  age: string;
  notes: string;
  value: number; // base $ at 100% integrity
  research: number;
  fragility: number; // 1 (dense limb bone) .. 10 (crumbles at a touch) — data pack scale
  rarity: string;
  // voxel coords (grid space)
  gx: number; gy: number; gz: number;
  rotY: number;
  kind: "femur" | "rib" | "skull" | "vertebra" | "tooth" | "claw" | "jaw" | "pelvis";
}

// World position of a voxel centre.
export function voxelPos(gx: number, gy: number, gz: number): [number, number, number] {
  return [X0 + gx + 0.5, -gy - 0.5, Z0 + gz + 0.5];
}
export function voxelIndex(gx: number, gy: number, gz: number): number {
  return (gy * GRID_D + gz) * GRID_W + gx;
}

// Fossil placement comes from the data pack (speciesData.ts, generated from
// species.json): articulated skeleton layouts per species, home layer per
// species, per-bone fragility / value / research. See the pack README rules
// wired into engine.ts: damage = tool factor x fragility, brush never damages,
// extraction at >=90% exposure, payout/research integrity scaling, set bonus.
import { PACK_BONES, SPECIES_META } from "./speciesData";
export { SPECIES_META };

// Scattered isolated finds in the shallow layers (looseFinds in the pack).
const SCATTER: Omit<FossilDef, "id">[] = [
  { speciesId: "loose", species: "Unknown theropod", bone: "Tooth", age: "Cretaceous · ~70 Ma", notes: "Isolated shed tooth, root resorbed.", value: 140, research: 6, fragility: 5, rarity: "common", gx: 6, gy: 1, gz: 8, rotY: 0.7, kind: "tooth" },
  { speciesId: "loose", species: "Unknown hadrosaur", bone: "Vertebra", age: "Cretaceous · ~72 Ma", notes: "Water-worn before burial — it travelled.", value: 210, research: 9, fragility: 4, rarity: "common", gx: 12, gy: 2, gz: 11, rotY: 2.1, kind: "vertebra" },
  { speciesId: "loose", species: "Unknown ceratopsian", bone: "Claw fragment", age: "Cretaceous · ~68 Ma", notes: "Ungual fragment, tip missing.", value: 160, research: 7, fragility: 6, rarity: "common", gx: 16, gy: 3, gz: 16, rotY: 1.4, kind: "claw" },
  { speciesId: "loose", species: "Unknown ceratopsian", bone: "Rib fragment", age: "Cretaceous · ~68 Ma", notes: "Just a section — the rest may still be down there.", value: 190, research: 8, fragility: 5, rarity: "common", gx: 17, gy: 2, gz: 5, rotY: 2.8, kind: "rib" },
];

// Stratigraphy correction (v1 patch): the pack layouts were authored before
// the column was fixed, which left Jurassic Morrison skeletons ABOVE the
// Cretaceous Hell Creek ones — an ~85 Myr superposition inversion. Each
// skeleton is translated as a rigid layout into its corrected home layer:
// Hell Creek trio → sandstone (gy 4–5), Velociraptor → shale (gy 6–7),
// Stegosaurus + Brachiosaurus → deep deposits / Morrison (gy 10–11).
// Brachiosaurus also shifts east/south so the two Morrison skeletons never
// share a voxel (verified: zero collisions after these offsets).
const LAYOUT_FIX: Record<string, { dx: number; dy: number; dz: number }> = {
  "tyrannosaurus-rex": { dx: 0, dy: -6, dz: 0 },
  "triceratops": { dx: 0, dy: 0, dz: 0 },
  "ankylosaurus": { dx: 0, dy: 0, dz: 0 },
  "velociraptor": { dx: 0, dy: -1, dz: 0 },
  "stegosaurus": { dx: 0, dy: 7, dz: 0 },
  "brachiosaurus": { dx: 9, dy: 1, dz: 9 },
};

export function buildFossils(): FossilDef[] {
  const out: FossilDef[] = PACK_BONES.map((b) => {
    const fix = LAYOUT_FIX[b.speciesId] ?? { dx: 0, dy: 0, dz: 0 };
    return {
      id: b.id, speciesId: b.speciesId, species: b.species, bone: b.bone, age: b.age, notes: b.notes,
      value: b.value, research: b.research, fragility: b.fragility,
      rarity: SPECIES_META.find((s) => s.id === b.speciesId)?.rarity ?? "common",
      gx: b.gx + fix.dx, gy: b.gy + fix.dy, gz: b.gz + fix.dz, rotY: b.rotY,
      kind: b.kind as FossilDef["kind"],
    };
  });
  SCATTER.forEach((s, i) => out.push({ ...s, id: `scatter-${i}` }));
  return out;
}

export const SPECIES_TOTALS: Record<string, number> = (() => {
  const m: Record<string, number> = {};
  for (const f of buildFossils()) if (f.speciesId !== "loose") m[f.species] = (m[f.species] ?? 0) + 1;
  return m;
})();

export function conditionGrade(integrity: number): string {
  if (integrity >= 90) return "Pristine";
  if (integrity >= 70) return "Good";
  if (integrity >= 45) return "Fair";
  if (integrity >= 25) return "Poor";
  return "Fragmentary";
}

export interface UpgradeDef { id: string; name: string; cost: number; blurb: string }
export const UPGRADES: UpgradeDef[] = [
  { id: "drill", name: "Power Drill", cost: 300, blurb: "Unlocks tool slot 5. Fast digging through limestone and deep deposits — keep it away from bone." },
  { id: "pneumatic", name: "Precision Pneumatic Tool", cost: 250, blurb: "Brush upgrade: +80% fossil exposure speed, still zero fossil damage." },
  { id: "lantern", name: "Expedition Lantern Rig", cost: 120, blurb: "Flashlight becomes a wide, bright flood — deep pits stop eating your light." },
  { id: "reinforced", name: "Reinforced Tool Steel", cost: 200, blurb: "All tools +35% power and half durability wear." },
  { id: "survey", name: "Ground Survey Kit", cost: 180, blurb: "The crosshair pulses and chimes softly when you aim near a buried fossil." },
];

export interface CollectedSpecimen {
  fossilId: string; species: string; bone: string; age: string; notes: string;
  integrity: number; value: number; research: number; depth: number; cataloged: boolean;
}

export interface FossilState { exposure: number; integrity: number; extracted: boolean; discovered: boolean }

export interface SaveState {
  version: 1;
  seed: number;
  dug: number[]; // voxel indices removed
  voxelHp: Record<string, number>; // partial damage on surviving voxels
  fossils: Record<string, FossilState>;
  bag: CollectedSpecimen[]; // extracted, not yet cataloged
  collection: CollectedSpecimen[]; // cataloged (museum)
  money: number;
  research: number;
  upgrades: string[];
  durability: Record<string, number>;
  battery: number;
  player: { x: number; y: number; z: number; yaw: number; pitch: number };
  quality: string;
  // education layer: mentor beats already shown + saved Field Notes
  seenTeach: string[];
  fieldNotes: { topic: string; title: string; body: string }[];
}

export function freshSave(): SaveState {
  const fossils: Record<string, FossilState> = {};
  for (const f of buildFossils()) fossils[f.id] = { exposure: 0, integrity: 100, extracted: false, discovered: false };
  return {
    version: 1,
    seed: 1337,
    dug: [],
    voxelHp: {},
    fossils,
    bag: [],
    collection: [],
    money: 40,
    research: 0,
    upgrades: [],
    durability: { shovel: 100, pickaxe: 100, brush: 100, hammer: 100, drill: 100 },
    battery: 100,
    player: { x: 0, y: 1.7, z: -6, yaw: Math.PI, pitch: -0.05 },
    quality: "auto",
    seenTeach: [],
    fieldNotes: [],
  };
}
