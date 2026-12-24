/** GENERATED — do not hand-edit. The Rodin player GLB (57,500 tris,
 * 8 clips) is inlined as base64 split across playerData0..3 (each a
 * separate lazy chunk under the publish route per-file limit) and
 * joined at load time by ./playerModel.ts. */
export const PLAYER_ROOT_MOTION = {
 "BigJump": {
  "duration_s": 2.333,
  "root_dx": -0.004,
  "root_dz": 5.672,
  "in_place": true
 },
 "CarryCrate": {
  "duration_s": 2.583,
  "root_dx": -0.27,
  "root_dz": 1.62,
  "in_place": true
 },
 "Walk": {
  "duration_s": 1,
  "root_dx": 0.002,
  "root_dz": 1.604,
  "in_place": true
 },
 "CrouchInspect": {
  "duration_s": 2.042,
  "root_dx": 0,
  "root_dz": 0,
  "in_place": true
 },
 "Idle": {
  "duration_s": 3.5,
  "root_dx": 0,
  "root_dz": 0,
  "in_place": true
 },
 "KneelDig": {
  "duration_s": 1.375,
  "root_dx": 0,
  "root_dz": 0,
  "in_place": true
 },
 "PickSwing": {
  "duration_s": 4.875,
  "root_dx": 0,
  "root_dz": 0,
  "in_place": true
 },
 "ShovelDig": {
  "duration_s": 7.542,
  "root_dx": 0,
  "root_dz": 0,
  "in_place": true
 }
} as const;

export async function loadPlayerGlbB64(): Promise<string> {
  const parts = await Promise.all([
    import("./playerData0"), import("./playerData1"),
    import("./playerData2"), import("./playerData3"),
  ]);
  return parts.map((p) => p.P).join("");
}
