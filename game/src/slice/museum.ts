// MUSEUM-NOTES
// Layout: a single warm hall, 16 x 10 m, floor at y=0, walls 4.5 m high
// rendered as one inward-facing box (deep warm tone) so the ceiling reads
// as darkness above the light pools. The 10 pedestals of TREX_PARTIAL sit
// on a gentle arc (radius 6 m, ~1.28 m spacing, skull first at the west
// end) bulging toward the back wall; the walkway is the open floor inside
// the arc, so a walking player passes the bones in skeleton order and
// each plinth faces the walkway (toward the arc centre).
// Lighting/perf: one warm ambient + a faint hemisphere fill, and three
// hanging warm SpotLights over the arc. ONLY the centre (key) spot casts
// shadows — one 1024 shadow map for the whole hall; the other two spots
// and all fills are shadowless. Lamp fixtures are emissive discs in dark
// cones, no extra lights. No per-frame allocations in update() beyond
// the returned string (scratch vectors are module-level).
// Display scaling: bones are shown at DISPLAY scale, not field scale —
// each bone is uniformly scaled so its bounding radius is ~0.42 m, which
// keeps the 1.45 m skull and the 0.15 m tooth equally legible on
// identical plinths. The SliceBone geometry itself is never modified.
// Honesty: the hall holds exactly the 10 quarry bones. Mounted pedestals
// carry the bone; the rest are present but empty, and their plaque text
// claims nothing beyond "Not yet on display" — no invented specimens, no
// invented states (in-prep / still-buried is the coordinator's knowledge,
// not this scene's).
import * as THREE from "three";
import { TREX_PARTIAL, type SliceBone } from "./bones";

export interface MountedSpecimen {
  bone: SliceBone;
  fieldCondition: number;    // 0..1 integrity at lift
  postPrepCondition: number; // 0..1 integrity after prep
}

const HALL_W = 16;           // x, metres
const HALL_D = 10;           // z, metres
const WALL_H = 4.5;
const ARC_R = 6;
const ARC_CENTRE = new THREE.Vector3(0, 0, 4.5);
const ARC_SPAN = THREE.MathUtils.degToRad(110); // total, skull at -span/2
const PLINTH_TOP = 1.0;      // plinth is 0.5 x 1.0 x 0.5 m
const BONE_Y = 1.32;         // bone centre height on its stand (~1.1 m display zone above the plinth base line)
const DISPLAY_RADIUS = 0.42; // display scaling target, see header notes
const PLAQUE_RANGE = 2.4;    // metres
const PLAQUE_COS = Math.cos(THREE.MathUtils.degToRad(35));

const _camPos = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _to = new THREE.Vector3();

function pct(v: number): number {
  return Math.round(THREE.MathUtils.clamp(v, 0, 1) * 100);
}

export class Museum {
  readonly scene = new THREE.Scene();
  private readonly textures: { map: THREE.Texture; roughnessMap: THREE.Texture; bumpMap: THREE.Texture };
  private attachedCamera: THREE.Camera | null = null;

  /** Pedestal anchor points (floor level), in TREX_PARTIAL order. */
  private readonly pedestalPos: THREE.Vector3[] = [];
  /** Per-pedestal rebuildable display layer (stand + bone). */
  private readonly displayLayers: THREE.Group[] = [];
  /** Plaque text per pedestal, aligned with TREX_PARTIAL. */
  private readonly plaqueTexts: string[] = [];

  // Shared display furniture geometry/material — built once, reused by
  // every pedestal and every setCollection() rebuild.
  private readonly plinthGeo = new THREE.BoxGeometry(0.5, PLINTH_TOP, 0.5);
  private readonly plinthMat = new THREE.MeshStandardMaterial({ color: 0x2a2320, roughness: 0.85, metalness: 0.05 });
  private readonly plateGeo = new THREE.BoxGeometry(0.3, 0.2, 0.02);
  private readonly plateMat = new THREE.MeshStandardMaterial({ color: 0x17130f, roughness: 0.5, metalness: 0.35 });
  private readonly standMat = new THREE.MeshStandardMaterial({ color: 0x1c1a18, roughness: 0.45, metalness: 0.7 });
  private readonly postGeo = new THREE.CylinderGeometry(0.018, 0.018, BONE_Y - PLINTH_TOP, 8);
  private readonly barGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.34, 8);

  constructor(textures: { map: THREE.Texture; roughnessMap: THREE.Texture; bumpMap: THREE.Texture }) {
    this.textures = textures;
    this.scene.background = new THREE.Color(0x17100c);
    this.buildHall();
    this.buildPedestals();
    this.setCollection([]);
  }

  attachCamera(cam: THREE.Camera): void {
    this.attachedCamera = cam;
    if (cam.parent !== this.scene) this.scene.add(cam);
  }

  /** (Re)build the hall contents for the full 10-bone partial skeleton:
   *  one pedestal per TREX_PARTIAL bone, in skeleton order; mounted ones
   *  carry the bone, unmounted ones are present but empty. */
  setCollection(mounted: MountedSpecimen[]): void {
    const byId = new Map<string, MountedSpecimen>();
    for (const m of mounted) byId.set(m.bone.def.id, m);

    for (let i = 0; i < TREX_PARTIAL.length; i++) {
      const def = TREX_PARTIAL[i]!;
      const layer = this.displayLayers[i]!;
      // Clear the previous display: bone geometry belongs to the
      // SliceBone (shared with the field) and is NOT disposed; the bone
      // material is ours and is. Stand meshes use shared geo/mat.
      for (const child of [...layer.children]) {
        layer.remove(child);
        if (child instanceof THREE.Mesh && child.userData["boneMaterial"]) {
          (child.material as THREE.Material).dispose();
        }
      }

      const spec = byId.get(def.id);
      if (!spec) {
        this.plaqueTexts[i] = `${def.name} — Hell Creek quarry, Site 1. Not yet on display.`;
        continue;
      }

      // Stand: two thin posts + a crossbar, dark metal.
      for (const dx of [-0.13, 0.13]) {
        const post = new THREE.Mesh(this.postGeo, this.standMat);
        post.position.set(dx, (PLINTH_TOP + BONE_Y) / 2, 0);
        layer.add(post);
      }
      const bar = new THREE.Mesh(this.barGeo, this.standMat);
      bar.rotation.z = Math.PI / 2;
      bar.position.set(0, BONE_Y - 0.04, 0);
      layer.add(bar);

      // The bone itself, field material recipe, at display scale.
      const mat = new THREE.MeshStandardMaterial({
        map: this.textures.map,
        roughnessMap: this.textures.roughnessMap,
        bumpMap: this.textures.bumpMap,
        bumpScale: 0.8,
        roughness: 0.6,
        metalness: 0.02,
      });
      const mesh = new THREE.Mesh(spec.bone.geometry, mat);
      mesh.userData["boneMaterial"] = true;
      const displayScale = spec.bone.radius > 0 ? DISPLAY_RADIUS / spec.bone.radius : 1;
      mesh.scale.setScalar(displayScale);
      mesh.position.set(0, BONE_Y, 0);
      mesh.castShadow = true;
      layer.add(mesh);

      this.plaqueTexts[i] =
        `${def.name} — Tyrannosaurus rex. Hell Creek Formation, channel sandstone. ` +
        `Field condition ${pct(spec.fieldCondition)}%. After prep ${pct(spec.postPrepCondition)}%.`;
    }
  }

  /** Per-frame: returns plaque text for the pedestal the camera is near
   *  and facing (within ~2.4 m), else null. */
  update(camera: THREE.Camera): string | null {
    void this.attachedCamera; // stored for coordinator convenience; update() uses its argument
    camera.getWorldPosition(_camPos);
    camera.getWorldDirection(_fwd);
    let best: string | null = null;
    let bestDist = PLAQUE_RANGE;
    for (let i = 0; i < this.pedestalPos.length; i++) {
      _to.copy(this.pedestalPos[i]!);
      _to.y = BONE_Y;
      _to.sub(_camPos);
      const dist = _to.length();
      if (dist > PLAQUE_RANGE || dist < 1e-4) continue;
      _to.divideScalar(dist);
      if (_to.dot(_fwd) < PLAQUE_COS) continue;
      if (dist < bestDist) { bestDist = dist; best = this.plaqueTexts[i] ?? null; }
    }
    return best;
  }

  pedestalPosition(index: number): THREE.Vector3 {
    const p = this.pedestalPos[index];
    return p ? p.clone() : new THREE.Vector3();
  }

  // --- hall construction -------------------------------------------------

  private buildHall(): void {
    // Floor: warm wood/stone plane.
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(HALL_W, HALL_D),
      new THREE.MeshStandardMaterial({ color: 0x6e4f30, roughness: 0.9, metalness: 0.0 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Walls + ceiling: one inward-facing box in a deep warm tone; the
    // ceiling is present but falls off into darkness above the spots.
    const shell = new THREE.Mesh(
      new THREE.BoxGeometry(HALL_W, WALL_H, HALL_D),
      new THREE.MeshStandardMaterial({ color: 0x3a2a20, roughness: 0.95, side: THREE.BackSide }),
    );
    shell.position.y = WALL_H / 2;
    this.scene.add(shell);

    // Skirting boards along the wall bases.
    const skirtMat = new THREE.MeshStandardMaterial({ color: 0x241a13, roughness: 0.8 });
    const mkSkirt = (w: number, d: number, x: number, z: number) => {
      const s = new THREE.Mesh(new THREE.BoxGeometry(w, 0.18, d), skirtMat);
      s.position.set(x, 0.09, z);
      this.scene.add(s);
    };
    mkSkirt(HALL_W, 0.06, 0, -HALL_D / 2 + 0.03);
    mkSkirt(HALL_W, 0.06, 0, HALL_D / 2 - 0.03);
    mkSkirt(0.06, HALL_D, -HALL_W / 2 + 0.03, 0);
    mkSkirt(0.06, HALL_D, HALL_W / 2 - 0.03, 0);

    // Light: low warm ambient + faint hemisphere fill.
    this.scene.add(new THREE.AmbientLight(0xffd9a8, 0.35));
    this.scene.add(new THREE.HemisphereLight(0xffe6c4, 0x2a1c12, 0.25));

    // Three hanging warm spots over the arc; only the centre key casts
    // shadows (perf choice, see header notes).
    const spotXs = [-4.2, 0, 4.2];
    spotXs.forEach((x, i) => {
      const key = i === 1;
      const spot = new THREE.SpotLight(0xffc98a, key ? 220 : 150, 14, 0.62, 0.55, 1.6);
      spot.position.set(x, WALL_H - 0.35, -0.6);
      spot.target.position.set(x * 0.92, PLINTH_TOP, -0.9);
      if (key) {
        spot.castShadow = true;
        spot.shadow.mapSize.set(1024, 1024);
        spot.shadow.bias = -0.0004;
      }
      this.scene.add(spot, spot.target);

      // Fixture: dark cone + emissive warm disc (no extra light cost).
      const cone = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.22, 0.28, 12, 1, true),
        new THREE.MeshStandardMaterial({ color: 0x191512, roughness: 0.5, metalness: 0.6, side: THREE.DoubleSide }),
      );
      cone.position.set(x, WALL_H - 0.14, -0.6);
      this.scene.add(cone);
      const disc = new THREE.Mesh(
        new THREE.CircleGeometry(0.16, 16),
        new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffbe78, emissiveIntensity: 2.2 }),
      );
      disc.rotation.x = Math.PI / 2;
      disc.position.set(x, WALL_H - 0.27, -0.6);
      this.scene.add(disc);
      const drop = new THREE.Mesh(
        new THREE.CylinderGeometry(0.012, 0.012, 0.25, 6),
        this.standMat,
      );
      drop.position.set(x, WALL_H - 0.02, -0.6);
      this.scene.add(drop);
    });
  }

  private buildPedestals(): void {
    const n = TREX_PARTIAL.length;
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0.5 : i / (n - 1);
      const theta = -ARC_SPAN / 2 + t * ARC_SPAN;
      const pos = new THREE.Vector3(
        ARC_CENTRE.x + ARC_R * Math.sin(theta),
        0,
        ARC_CENTRE.z - ARC_R * Math.cos(theta),
      );
      this.pedestalPos.push(pos);

      const group = new THREE.Group();
      group.position.copy(pos);
      group.lookAt(ARC_CENTRE.x, 0, ARC_CENTRE.z); // front faces the walkway
      this.scene.add(group);

      const plinth = new THREE.Mesh(this.plinthGeo, this.plinthMat);
      plinth.position.y = PLINTH_TOP / 2;
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      group.add(plinth);

      // Plaque plate on the walkway face of every plinth (its text is
      // delivered via update()/DOM by the coordinator, never geometry).
      const plate = new THREE.Mesh(this.plateGeo, this.plateMat);
      plate.position.set(0, 0.78, 0.26);
      plate.rotation.x = THREE.MathUtils.degToRad(-18);
      group.add(plate);

      const layer = new THREE.Group();
      group.add(layer);
      this.displayLayers.push(layer);
      this.plaqueTexts.push("");
    }
  }
}
