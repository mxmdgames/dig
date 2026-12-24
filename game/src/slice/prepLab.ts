/**
 * PREP-NOTES — Prep Lab interaction model (EXTRACTION-JACKETING.md, prep
 * lab section; VERTICAL-SLICE.md step 6).
 *
 * The scene: back at camp, the jacketed block sits on a bench. Work is
 * calm, in-world, first-person. There is NO mini-game, NO resistance
 * meter, NO timer, and no fail state — the air scribe is a tool the
 * player holds on the specimen, not a test.
 *
 * Interaction model:
 *  1. Jacket opening. While the scribe trigger is held and the camera
 *     ray hits the plaster shell, PrepState.jacketWork grows at
 *     dt / 2.5 s of contact. At 1 the shell fades out over ~0.6 s
 *     (driven in update), jacketOpened is set and jacketOpenedNow
 *     fires exactly once.
 *  2. Scribing. After the jacket is open, a working ray hit on the bone
 *     clears matrix cover from probe surface points within 0.05 m
 *     (bone-local space) of the hit, at dt * 1.4 cover/s — a patch
 *     clears in under a second of contact, a whole bone in roughly
 *     2-4 minutes of work. Cover is rendered as one InstancedMesh lump
 *     per probe point, offset along the point normal by cover * 0.006
 *     and scaled by cover (gone below 0.03).
 *  3. Bone strikes. If the hit neighbourhood is mostly bare already
 *     (majority of points in range have cover < 0.05), the scribe is
 *     working bare bone: those points take round-2 wear-model damage
 *     (airScribe rate, distance-falloff as the contact term) and
 *     struckBone is reported. Prep can damage; it can never heal
 *     damage except by piecing (below).
 *  4. Piecing. A fragment shed on the flip rests on the bench. Once the
 *     bone is mostly clean (coverRemaining < 0.35) the coordinator may
 *     call pieceFragment(): the fragment returns to the crack point and
 *     every point's damage is reduced by flipLoss * 0.5, floored at 0.
 *     That undoes at most half the flip's added damage, so piecing can
 *     never raise the bone above its pre-flip state — prep stabilizes
 *     and completes; it cannot un-break a bone. Field condition lives
 *     in probe point damage before prep; post-prep condition is the
 *     same points after scribing/piecing — the catalog reads both.
 *
 * Deviations / integration notes:
 *  - PrepState.prepped is maintained by the lab (cover <= 0.05 mean and,
 *    if a fragment was shed, pieced) as a convenience; the coordinator
 *    still makes the completion call via coverRemaining().
 *  - The specimen is shown unrotated (identity orientation) at a uniform
 *    scale that makes its bounding-sphere radius 0.30 m, centred above
 *    the bench top on a sandbag rest. All interaction math runs in
 *    bone-local space through benchMatrix / its inverse.
 *  - The environment (floor, bench, lamp, tent walls, props) is built
 *    once in the constructor under a root group; enter() shows it and
 *    builds the per-specimen contents, exit() hides the root and
 *    disposes only the per-specimen resources it created (never the
 *    SliceBone's geometry, which the caller owns).
 *  - attachCamera(cam) simply adds the shared camera to this scene so
 *    the coordinator can render the lab with the same camera it uses
 *    in the field.
 */
import * as THREE from "three";
import type { SliceBone } from "./bones";
import type { BoneWork } from "./jacket";
import { wearOf, hasteFactor } from "./round2/damage";

export interface PrepState {
  cover: Float32Array;      // per probe surface point, 1 = fully matrix-covered, 0 = clean bone
  jacketOpened: boolean;
  jacketWork: number;       // 0..1 progress opening the jacket
  pieced: boolean;
  prepped: boolean;         // cover essentially gone + (fragment pieced if one was shed)
}

export function newPrepState(pointCount: number): PrepState {
  const cover = new Float32Array(pointCount);
  cover.fill(1);
  return { cover, jacketOpened: false, jacketWork: 0, pieced: false, prepped: false };
}

export interface PrepEvents {
  scribed: boolean;         // matrix was removed this frame
  struckBone: boolean;      // scribe worked bare bone this frame (damage risk happened)
  jacketOpenedNow: boolean; // jacket came off this frame
  coverRemaining: number;   // mean cover 0..1
  sectionsDone: number;     // sections of the bone now fully clean (of SECTION_COUNT)
  sectionJustDone: boolean; // a section crossed to clean this update
}

/** The bone is worked in this many wedges; each completes on its own,
 *  so progress lands in small completable chunks. */
export const SECTION_COUNT = 6;

const BENCH_TOP = 0.94; // y of the bench top surface (m)
const SPECIMEN_RADIUS = 0.30; // rendered bounding-sphere radius (m)
const SCRIBE_RADIUS = 0.05; // bone-local metres
const COVER_EPS = 0.03; // below this a lump is gone / a point is bare

function hash01(i: number, salt: number): number {
  let h = (i + 1) * 374761393 + salt * 668265263;
  h = (h ^ (h >> 13)) * 1274126177;
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}

export class PrepLab {
  readonly scene = new THREE.Scene();

  private readonly textures: { map: THREE.Texture; roughnessMap: THREE.Texture; bumpMap: THREE.Texture };
  private readonly root = new THREE.Group(); // static environment
  private specimenGroup: THREE.Group | null = null;
  private boneMesh: THREE.Mesh | null = null;
  private shellMesh: THREE.Mesh | null = null;
  private shellMat: THREE.MeshStandardMaterial | null = null;
  private matrixMesh: THREE.InstancedMesh | null = null;
  private fragmentMesh: THREE.Mesh | null = null;

  private bone: SliceBone | null = null;
  private work: BoneWork | null = null;
  private prep: PrepState | null = null;

  /** bone-local -> lab world, and its inverse. Interaction math is local. */
  private readonly benchMatrix = new THREE.Matrix4();
  private readonly benchMatrixInv = new THREE.Matrix4();

  private readonly raycaster = new THREE.Raycaster();
  private readonly _hitLocal = new THREE.Vector3();
  private readonly _pos = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private readonly _euler = new THREE.Euler();
  private readonly _scale = new THREE.Vector3();
  private readonly _mat4 = new THREE.Matrix4();

  /** Cover values as last written into the InstancedMesh. */
  private lastRendered: Float32Array = new Float32Array(0);
  private lumpBase = 0.02; // local-space lump radius before cover scaling
  private shellFade = -1; // <0 idle, 0..1 fading the opened shell out
  private boneMat: THREE.MeshStandardMaterial | null = null;
  private lumpMat: THREE.MeshStandardMaterial | null = null;
  // per-point section (wedge) assignment + completion tracking
  private sectionOf: Int32Array = new Int32Array(0);
  private sectionCounts: number[] = [];
  private doneSections = new Set<number>();
  private timeSec = 0;
  private flashAt = -1; // timeSec when the section sheen flash began
  private highlight = false; // "show remaining" — brightens uncleaned matrix

  constructor(textures: { map: THREE.Texture; roughnessMap: THREE.Texture; bumpMap: THREE.Texture }) {
    this.textures = textures;
    this.scene.background = new THREE.Color(0x241d16);
    this.scene.fog = new THREE.Fog(0x241d16, 7, 16);
    this.buildEnvironment();
    this.root.visible = false;
    this.scene.add(this.root);
  }

  /** Add the coordinator's shared camera to this scene. */
  attachCamera(cam: THREE.Camera): void {
    this.scene.add(cam);
  }

  // ------------------------------------------------------------------
  // Environment: a warm camp workshop, simple props, one work lamp.
  // ------------------------------------------------------------------
  private buildEnvironment(): void {
    const std = (color: number, roughness = 0.95, metalness = 0) =>
      new THREE.MeshStandardMaterial({ color, roughness, metalness });

    // floor: packed earth, with a canvas groundsheet under the bench
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), std(0x77644c, 1));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.root.add(floor);
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 3.4), std(0x9a8a68, 1));
    sheet.rotation.x = -Math.PI / 2;
    sheet.position.y = 0.012;
    sheet.receiveShadow = true;
    this.root.add(sheet);

    // bench: sturdy wood top on four legs, plus a lower stretcher shelf
    const wood = std(0x7d5c38, 0.85);
    const woodDark = std(0x5f452b, 0.9);
    const top = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.08, 1.05), wood);
    top.position.set(0, BENCH_TOP - 0.04, 0);
    top.castShadow = top.receiveShadow = true;
    this.root.add(top);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.09, BENCH_TOP - 0.08, 0.09), woodDark);
      leg.position.set(sx * 1.02, (BENCH_TOP - 0.08) / 2, sz * 0.4);
      leg.castShadow = leg.receiveShadow = true;
      this.root.add(leg);
    }
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.04, 0.8), woodDark);
    shelf.position.set(0, 0.22, 0);
    shelf.castShadow = shelf.receiveShadow = true;
    this.root.add(shelf);

    // sandbag rest the specimen sits in (squashed, canvas)
    const sandbag = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), std(0x8d7c5c, 1));
    sandbag.scale.set(0.46, 0.075, 0.32);
    sandbag.position.set(0, BENCH_TOP + 0.045, 0);
    sandbag.castShadow = sandbag.receiveShadow = true;
    this.root.add(sandbag);

    // tent walls: dark canvas backdrop behind and to the left
    const canvasMat = std(0x4a4033, 1);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(9, 3.6), canvasMat);
    back.position.set(0, 1.8, -2.1);
    back.receiveShadow = true;
    this.root.add(back);
    const side = new THREE.Mesh(new THREE.PlaneGeometry(7, 3.6), std(0x40382c, 1));
    side.rotation.y = Math.PI / 2;
    side.position.set(-2.6, 1.8, 0);
    side.receiveShadow = true;
    this.root.add(side);

    // crates (right of the bench) and a stool (left)
    const crate1 = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.52, 0.52), wood);
    crate1.position.set(1.65, 0.26, -0.55);
    crate1.rotation.y = 0.3;
    crate1.castShadow = crate1.receiveShadow = true;
    const crate2 = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), woodDark);
    crate2.position.set(1.6, 0.73, -0.5);
    crate2.rotation.y = -0.15;
    crate2.castShadow = crate2.receiveShadow = true;
    this.root.add(crate1, crate2);
    const stoolSeat = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.05, 14), wood);
    stoolSeat.position.set(-1.35, 0.62, 0.45);
    stoolSeat.castShadow = stoolSeat.receiveShadow = true;
    this.root.add(stoolSeat);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.6, 8), woodDark);
      leg.position.set(-1.35 + Math.cos(a) * 0.12, 0.31, 0.45 + Math.sin(a) * 0.12);
      leg.castShadow = true;
      this.root.add(leg);
    }

    // lamp arm hint: a small dark stand behind the bench corner
    const stand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.03, 1.7, 8),
      std(0x2e2a26, 0.6, 0.4),
    );
    stand.position.set(-0.95, 0.85, -0.75);
    stand.castShadow = true;
    this.root.add(stand);

    // lighting: soft warm ambient/hemisphere + the work lamp spot
    const hemi = new THREE.HemisphereLight(0xd8c4a2, 0x3a2f22, 0.55);
    this.root.add(hemi);
    const ambient = new THREE.AmbientLight(0xffe2b8, 0.22);
    this.root.add(ambient);
    const lamp = new THREE.SpotLight(0xffd9a0, 60, 0, 0.62, 0.55, 1.6);
    lamp.position.set(-0.95, 1.95, -0.55);
    lamp.castShadow = true;
    lamp.shadow.mapSize.set(1024, 1024);
    lamp.shadow.bias = -0.0002;
    lamp.shadow.normalBias = 0.015;
    lamp.target.position.set(0, BENCH_TOP + 0.2, 0);
    this.root.add(lamp, lamp.target);
    // faint cool fill so shadow sides are readable, never dramatic
    const fill = new THREE.DirectionalLight(0xbcc8d8, 0.25);
    fill.position.set(2.5, 3, 2.5);
    this.root.add(fill);
  }

  // ------------------------------------------------------------------
  // Specimen lifecycle
  // ------------------------------------------------------------------
  enter(bone: SliceBone, work: BoneWork, prep: PrepState): void {
    this.exit();
    this.bone = bone;
    this.work = work;
    this.prep = prep;
    this.root.visible = true;

    const scale = SPECIMEN_RADIUS / Math.max(1e-6, bone.radius);
    const centre = new THREE.Vector3(0, BENCH_TOP + SPECIMEN_RADIUS + 0.02, 0);
    const group = new THREE.Group();
    group.position.copy(centre);
    group.scale.setScalar(scale);
    this.scene.add(group);
    group.updateMatrixWorld(true);
    this.benchMatrix.copy(group.matrixWorld);
    this.benchMatrixInv.copy(this.benchMatrix).invert();
    this.specimenGroup = group;

    // the specimen itself, with the caller's bone textures
    const boneMat = new THREE.MeshStandardMaterial({
      map: this.textures.map,
      roughnessMap: this.textures.roughnessMap,
      bumpMap: this.textures.bumpMap,
      bumpScale: 0.8,
      roughness: 0.62,
      metalness: 0.02,
      emissive: 0xffdfae,
      emissiveIntensity: 0,
    });
    this.boneMat = boneMat;
    const boneMesh = new THREE.Mesh(bone.geometry, boneMat);
    boneMesh.castShadow = boneMesh.receiveShadow = true;
    group.add(boneMesh);
    this.boneMesh = boneMesh;

    // plaster jacket shell over the specimen until it is opened
    this.shellMat = new THREE.MeshStandardMaterial({
      color: 0xe9e2d4, roughness: 0.95, metalness: 0,
      transparent: true, opacity: 1,
    });
    const shell = new THREE.Mesh(bone.geometry, this.shellMat);
    shell.scale.setScalar(1.07);
    shell.castShadow = shell.receiveShadow = true;
    shell.visible = !prep.jacketOpened;
    group.add(shell);
    this.shellMesh = shell;
    this.shellFade = -1;

    // matrix cover: one irregular lump per probe surface point
    const count = bone.probe.points.length;
    this.lumpBase = THREE.MathUtils.clamp(bone.radius * 0.085, 0.012, 0.055);
    const lumpGeo = new THREE.IcosahedronGeometry(1, 0);
    const lumpMat = new THREE.MeshStandardMaterial({ color: 0x8a6f4d, roughness: 1, metalness: 0 });
    this.lumpMat = lumpMat;
    this.applyHighlight();
    const inst = new THREE.InstancedMesh(lumpGeo, lumpMat, count);
    inst.frustumCulled = false;
    inst.receiveShadow = true;
    inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(inst);
    this.matrixMesh = inst;
    this.lastRendered = new Float32Array(count).fill(Number.NaN);
    for (let i = 0; i < count; i++) this.writeInstance(i, prep.cover[i]!);
    inst.instanceMatrix.needsUpdate = true;

    // sections: wedges around the bone's local centre, by angle.
    // Sections already clean on entry are marked silently (no event).
    this.sectionOf = new Int32Array(count);
    this.sectionCounts = new Array(SECTION_COUNT).fill(0);
    {
      let cx = 0, cz = 0;
      for (const p of bone.probe.points) { cx += p.p.x; cz += p.p.z; }
      cx /= Math.max(1, count); cz /= Math.max(1, count);
      for (let i = 0; i < count; i++) {
        const p = bone.probe.points[i]!;
        const ang = Math.atan2(p.p.z - cz, p.p.x - cx);
        const s = Math.min(SECTION_COUNT - 1, Math.floor(((ang + Math.PI) / (2 * Math.PI)) * SECTION_COUNT));
        this.sectionOf[i] = s;
        this.sectionCounts[s] = (this.sectionCounts[s] ?? 0) + 1;
      }
    }
    this.doneSections = new Set();
    for (let s = 0; s < SECTION_COUNT; s++)
      if (this.sectionMean(s) <= 0.05) this.doneSections.add(s);
    this.flashAt = -1;

    // a shed fragment rests on the bench beside the specimen until pieced
    if (work.shedFragment && !prep.pieced) {
      const frag = new THREE.Mesh(
        new THREE.TetrahedronGeometry(0.06),
        new THREE.MeshStandardMaterial({
          map: this.textures.map, roughnessMap: this.textures.roughnessMap,
          bumpMap: this.textures.bumpMap, bumpScale: 0.8, roughness: 0.7, metalness: 0.02,
        }),
      );
      frag.position.set(0.58, BENCH_TOP + 0.05, 0.28);
      frag.rotation.set(0.7, 1.9, 0.4);
      frag.castShadow = frag.receiveShadow = true;
      this.scene.add(frag);
      this.fragmentMesh = frag;
    }
    this.refreshPrepped();
  }

  exit(): void {
    if (this.specimenGroup) {
      this.scene.remove(this.specimenGroup);
      // dispose only what enter() created; bone.geometry is the caller's
      (this.boneMesh?.material as THREE.Material | undefined)?.dispose();
      this.shellMat?.dispose();
      this.specimenGroup = null;
    }
    if (this.matrixMesh) {
      this.scene.remove(this.matrixMesh);
      this.matrixMesh.geometry.dispose();
      (this.matrixMesh.material as THREE.Material).dispose();
      this.matrixMesh = null;
    }
    if (this.fragmentMesh) {
      this.scene.remove(this.fragmentMesh);
      this.fragmentMesh.geometry.dispose();
      (this.fragmentMesh.material as THREE.Material).dispose();
      this.fragmentMesh = null;
    }
    this.boneMesh = null;
    this.shellMesh = null;
    this.shellMat = null;
    this.boneMat = null;
    this.lumpMat = null;
    this.bone = null;
    this.work = null;
    this.prep = null;
    this.lastRendered = new Float32Array(0);
    this.shellFade = -1;
    this.root.visible = false;
  }

  // ------------------------------------------------------------------
  // Per-frame work
  // ------------------------------------------------------------------
  /** Mean cover of one section (1 if the section has no points). */
  private sectionMean(s: number): number {
    if (!this.prep || !(this.sectionCounts[s] ?? 0)) return 1;
    let sum = 0;
    for (let i = 0; i < this.prep.cover.length; i++)
      if (this.sectionOf[i] === s) sum += this.prep.cover[i]!;
    return sum / (this.sectionCounts[s] ?? 1);
  }

  /** "Show remaining" highlight: uncleaned matrix catches the light. */
  setHighlight(on: boolean): void {
    this.highlight = on;
    this.applyHighlight();
  }
  private applyHighlight(): void {
    if (!this.lumpMat) return;
    this.lumpMat.emissive.setHex(this.highlight ? 0xffca7a : 0x000000);
    this.lumpMat.emissiveIntensity = this.highlight ? 0.85 : 0;
  }

  update(dt: number, origin: THREE.Vector3, dir: THREE.Vector3, working: boolean): PrepEvents {
    const events: PrepEvents = {
      scribed: false, struckBone: false, jacketOpenedNow: false,
      coverRemaining: this.coverRemaining(),
      sectionsDone: this.doneSections.size, sectionJustDone: false,
    };
    if (!this.bone || !this.work || !this.prep || dt <= 0) return events;
    const prep = this.prep;
    this.timeSec += dt;
    // section sheen flash decays over ~0.9 s
    if (this.boneMat) {
      const a = this.flashAt < 0 ? 0 : Math.max(0, 1 - (this.timeSec - this.flashAt) / 0.9);
      this.boneMat.emissiveIntensity = 0.55 * a;
    }

    // shell fade-out, once the jacket has opened
    if (this.shellFade >= 0 && this.shellMesh && this.shellMat) {
      this.shellFade += dt / 0.6;
      this.shellMat.opacity = Math.max(0, 1 - this.shellFade);
      if (this.shellFade >= 1) {
        this.shellMesh.visible = false;
        this.shellFade = -1;
      }
    }

    if (working) {
      this.raycaster.set(origin, dir);
      if (!prep.jacketOpened) {
        // ---- opening the jacket: contact with the shell grows the work
        if (this.shellMesh && this.shellMesh.visible) {
          const hits = this.raycaster.intersectObject(this.shellMesh, false);
          if (hits.length > 0) {
            prep.jacketWork = Math.min(1, prep.jacketWork + dt / 2.5);
            if (prep.jacketWork >= 1) {
              prep.jacketOpened = true;
              events.jacketOpenedNow = true;
              this.shellFade = 0;
            }
          }
        }
      } else if (this.boneMesh) {
        // ---- air scribe on the exposed specimen
        const hits = this.raycaster.intersectObject(this.boneMesh, false);
        if (hits.length > 0) {
          this._hitLocal.copy(hits[0]!.point).applyMatrix4(this.benchMatrixInv);
          this.scribe(dt, events);
        }
      }
    }

    // refresh lump instances for points whose cover changed materially
    if (this.matrixMesh) {
      let dirty = false;
      for (let i = 0; i < prep.cover.length; i++) {
        const c = prep.cover[i]!;
        const last = this.lastRendered[i]!;
        const crossedGone = (c < COVER_EPS) !== (last < COVER_EPS);
        if (crossedGone || Math.abs(c - last) > 0.01) {
          this.writeInstance(i, c);
          dirty = true;
        }
      }
      if (dirty) this.matrixMesh.instanceMatrix.needsUpdate = true;
    }

    // section completion: a wedge whose mean cover reaches clean fires
    // once — sheen flash on the bone + the event the HUD/audio answer.
    if (prep.jacketOpened) {
      for (let s = 0; s < SECTION_COUNT; s++) {
        if (this.doneSections.has(s)) continue;
        if (this.sectionMean(s) <= 0.05) {
          this.doneSections.add(s);
          events.sectionJustDone = true;
          this.flashAt = this.timeSec;
        }
      }
      events.sectionsDone = this.doneSections.size;
    }

    this.refreshPrepped();
    events.coverRemaining = this.coverRemaining();
    return events;
  }

  /** Scribe one frame at the current local hit point. */
  private scribe(dt: number, events: PrepEvents): void {
    const bone = this.bone!;
    const prep = this.prep!;
    const pts = bone.probe.points;
    const r2 = SCRIBE_RADIUS * SCRIBE_RADIUS;

    // first pass: who is in range, and how much of the patch is bare
    let inRange = 0;
    let bare = 0;
    for (let i = 0; i < pts.length; i++) {
      if (pts[i]!.p.distanceToSquared(this._hitLocal) < r2) {
        inRange++;
        if (prep.cover[i]! < 0.05) bare++;
      }
    }
    if (inRange === 0) return;
    const mostlyBare = bare / inRange > 0.5;

    for (let i = 0; i < pts.length; i++) {
      const pt = pts[i]!;
      const d2 = pt.p.distanceToSquared(this._hitLocal);
      if (d2 >= r2) continue;
      const cover = prep.cover[i]!;
      if (cover > 0) {
        const next = Math.max(0, cover - dt * 1.4);
        if (next < cover) {
          prep.cover[i] = next;
          events.scribed = true;
        }
      }
      if (mostlyBare && cover < 0.05) {
        const falloff = 1 - Math.sqrt(d2) / SCRIBE_RADIUS;
        // Round-2 damage model (round2/damage.ts): the scribe's wear on
        // bare bone, at the calm-force haste — the held trigger carries
        // no pressure signal, so force is the model's calm 0.4. Applied
        // multiplicatively like the field model: the point's remaining
        // integrity scales by exp(-wear). (Replaces the flat
        // 0.10 * dt * falloff add, which was ~25x harsher per second of
        // contact than the model's airScribe rate.)
        const wear = wearOf({ tool: "airScribe", contact: falloff, cover: 1, haste: hasteFactor(0.4, 0), dt });
        if (wear > 0) {
          pt.damage = 1 - (1 - pt.damage) * Math.exp(-wear);
          events.struckBone = true;
        }
      }
    }
  }

  // ------------------------------------------------------------------
  // Piecing
  // ------------------------------------------------------------------
  canPiece(): boolean {
    if (!this.work || !this.prep) return false;
    return this.work.shedFragment && !this.prep.pieced && this.coverRemaining() < 0.35;
  }

  pieceFragment(): boolean {
    if (!this.canPiece() || !this.bone || !this.work || !this.prep) return false;
    // restore at most half the flip's added damage, floored at 0 — this
    // can never raise a point above its pre-flip state
    const restore = this.work.flipLoss * 0.5;
    if (restore > 0) {
      for (const p of this.bone.probe.points) p.damage = Math.max(0, p.damage - restore);
    }
    if (this.fragmentMesh) {
      const crack = this.bone.probe.points[this.work.crackPoint];
      if (crack) this.fragmentMesh.position.copy(crack.p).applyMatrix4(this.benchMatrix);
      this.fragmentMesh.visible = false;
    }
    this.prep.pieced = true;
    this.refreshPrepped();
    return true;
  }

  coverRemaining(): number {
    if (!this.prep || this.prep.cover.length === 0) return 1;
    let sum = 0;
    for (let i = 0; i < this.prep.cover.length; i++) sum += this.prep.cover[i]!;
    return sum / this.prep.cover.length;
  }

  private refreshPrepped(): void {
    if (!this.prep || !this.work) return;
    this.prep.prepped =
      this.coverRemaining() <= 0.05 && (!this.work.shedFragment || this.prep.pieced);
  }

  /** Write one lump instance from a probe point + cover value. */
  private writeInstance(i: number, cover: number): void {
    if (!this.matrixMesh || !this.bone) return;
    const pt = this.bone.probe.points[i]!;
    const s = cover < COVER_EPS ? 0 : cover;
    this._pos.copy(pt.p).addScaledVector(pt.n, cover * 0.006).applyMatrix4(this.benchMatrix);
    this._euler.set(hash01(i, 1) * 3.1, hash01(i, 2) * 3.1, hash01(i, 3) * 3.1);
    this._quat.setFromEuler(this._euler);
    const worldScale = this.benchMatrix.getMaxScaleOnAxis() * this.lumpBase * s;
    this._scale.setScalar(worldScale);
    this._mat4.compose(this._pos, this._quat, this._scale);
    this.matrixMesh.setMatrixAt(i, this._mat4);
    this.lastRendered[i] = cover;
  }
}
