// Breaking Ground — Three.js engine: chunked voxel terrain, first-person
// controller, tools, fossils, particles, camp. UI lives in App.tsx and talks
// to this class.
//
// Performance architecture (Beta 2):
// - Terrain is meshed per 5x5-column chunk with exposed faces only (hidden
//   faces are never emitted); a fully buried chunk produces no geometry and
//   no draw call. Digging remeshes only the edited chunk and its borders.
// - Occlusion culling is RENDER-SIDE ONLY: a flood fill through open space
//   from the player decides which chunk meshes get drawn (mesh.visible).
//   No voxel, fossil, prop or save data is ever created, moved or deleted
//   by culling — when a sight line opens, everything draws again as it was.
// - Dynamic resolution in Auto quality scales pixel ratio up toward the
//   device cap when there is headroom and down when frame time demands it.
//   Manual LOW/MEDIUM/HIGH/ULTRA stay available on every device.
// - The world builds progressively (near chunks first) with progress
//   callbacks so the loading screen shows real progress.
import * as THREE from "three";
import {
  GRID_W, GRID_D, GRID_H, X0, Z0, LAYERS, TOOLS, buildFossils, layerForDepth,
  voxelIndex, voxelPos, type FossilDef, type SaveState, type ToolId, freshSave,
} from "./data";
import { buildBoneTextures, buildLayerTextures, buildPropTextures, type BoneTextures } from "./textures";
import { createTerrainMaterial, type TerrainMaterialHandle } from "./terrainMaterial";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { createGradePass, type GradePassHandle } from "./postGrade";

// Post chain (visual overhaul): gentle bloom + warm grade, tuned for a
// calm cinematic read — see postGrade.ts. Bloom catches ONLY >threshold
// HDR (sun glow on the sky dome, camp lamp emissive, headlamp highlights,
// quartz glints); if it ever reads as a general "glow effect" it is too
// strong. Final tuned values live here so applyQuality can scale them.
const BLOOM_STRENGTH = 0.32;
const BLOOM_RADIUS = 0.55;
const BLOOM_THRESHOLD = 0.8;

type PropTextures = ReturnType<typeof buildPropTextures>;
import { GameAudio } from "./audio";
import * as R from "./audio-recipes.js";
import { SPECIES_META, SPECIES_TOTALS } from "./data";

const MATERIAL_BY_DEPTH = ["topsoil", "topsoil", "sediment", "sediment", "sandstone", "sandstone", "shale", "shale", "limestone", "limestone", "deep", "deep"];
// Data-pack integrity rules: damage per direct hit = factor x fragility.
const TOOL_FOSSIL_FACTOR: Record<string, number> = { shovel: 2, pickaxe: 4, brush: 0, hammer: 1.5, drill: 6 };

export interface HudStats { calls: number; tris: number; frameMs: number; chunksVis: number; chunksTotal: number }

export interface HudState {
  depth: number;
  layerName: string;
  tool: ToolId;
  durability: number;
  battery: number;
  prompt: string | null;
  targetFossil: { species: string; bone: string; exposure: number; integrity: number; ready: boolean } | null;
  nearCamp: boolean;
  flashlight: boolean;
  fps: number;
  digging: boolean;
  stats: HudStats | null;
}

export type EngineEvent =
  | { type: "discovery"; fossil: FossilDef; integrity: number }
  | { type: "extracted"; fossil: FossilDef; integrity: number }
  | { type: "damaged"; fossil: FossilDef; integrity: number }
  | { type: "notice"; text: string }
  | { type: "cataloged"; count: number; money: number; research: number }
  | { type: "mineral"; name: string; layer: string; value: number };

// Fossil tint endpoints (preallocated — updateFossilVisual runs on dig
// events and must not allocate). With a bone map present, material.color
// multiplies the map: white = full texture, warm stain = damage darkening.
// Fossil-instance emergence lerps the buried matrix color toward bone cream.
const BONE_TINT_CLEAN = new THREE.Color(0xffffff);
const BONE_TINT_STAIN = new THREE.Color(0xc09a6b);
const BONE_EMERGE = new THREE.Color(0xe6dbc2);

const TOTAL = GRID_W * GRID_D * GRID_H;
const MOTE_COUNT = 220; // dust motes (visual overhaul)
const MOTE_BOX = 14; // dust motes drift in a box this wide, wrapped around the camera
const CAMP_POS = new THREE.Vector3(0, 0, -6.5);
const CHUNK = 5; // columns per chunk edge; grid is 20x20 -> 4x4 chunks
const CHUNKS_X = GRID_W / CHUNK;
const CHUNKS_Z = GRID_D / CHUNK;

// Cube faces: outward normal, 4 corner offsets (CCW from outside), baked shade.
const FACES: { n: [number, number, number]; c: [number, number, number][]; shade: number }[] = [
  { n: [1, 0, 0], c: [[0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5]], shade: 0.8 },
  { n: [-1, 0, 0], c: [[-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5]], shade: 0.8 },
  { n: [0, 1, 0], c: [[-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5]], shade: 1.0 },
  { n: [0, -1, 0], c: [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5]], shade: 0.5 },
  { n: [0, 0, 1], c: [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]], shade: 0.68 },
  { n: [0, 0, -1], c: [[0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5]], shade: 0.68 },
];

export class Engine {
  private renderer!: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera!: THREE.PerspectiveCamera;
  private chunkMeshes: THREE.Mesh[] = [];
  private chunkKeys: string[] = []; // "cx,cz" parallel to chunkMeshes
  private terrainMat!: THREE.MeshStandardMaterial;
  private terrainHandle: TerrainMaterialHandle | null = null;
  private fossilInst!: THREE.InstancedMesh;
  // Procedural texture sets, built once and shared (visual overhaul):
  // bone maps for every fossil mesh, prop maps for the camp/ground.
  private boneTex: BoneTextures | null = null;
  private boneBaseMat: THREE.MeshStandardMaterial | null = null;
  private propTex: PropTextures | null = null;
  private hp = new Float32Array(TOTAL);
  private solid = new Uint8Array(TOTAL);
  private reach = new Uint8Array(TOTAL);
  private fossilByVoxel = new Map<number, FossilDef>();
  private fossilMeshes = new Map<string, THREE.Group>();
  private raycaster = new THREE.Raycaster();
  private dummy = new THREE.Object3D();
  private color = new THREE.Color();
  audio = new GameAudio();

  save: SaveState = freshSave();
  fossils: FossilDef[] = buildFossils();
  tool: ToolId = "shovel";
  private lastHitAt = 0;
  usingTool = false;
  // QA dig mode (?qa=dig): set by App.tsx before init(). qaMode enables
  // frame-exception recording into window.__BG_QA__.errors;
  // preserveBuffer makes canvas.toDataURL() readable for screenshots.
  qaMode = false;
  preserveBuffer = false;
  // Dialogue input model: while a mentor beat is showing, App sets
  // dialogueActive so E/Space advance the dialogue instead of
  // interact/jump (see onKeyDown). App owns both fields.
  dialogueActive = false;
  onDialogueAdvance: (() => void) | null = null;
  // Game clock: sum of clamped dt (ms). Dig timing runs on THIS clock, not
  // the raw rAF timestamp, so dig cadence and physics share one clock at
  // any frame rate (D1 fix 3).
  gameTimeMs = 0;
  precision = false; // right-mouse / precision button: halves power, doubles exposure care
  paused = false;

  // player — always spawns at camp on the surface, facing the dig field
  pos = new THREE.Vector3(0, 0, -6);
  private velY = 0;
  private feetY = 0;
  yaw = Math.PI; pitch = -0.05;
  private moveX = 0; private moveZ = 0; private sprint = false;
  private bobT = 0;
  flashlightOn = false;
  private spot!: THREE.SpotLight;

  // --- lighting & atmosphere (visual overhaul) ---
  private hemi!: THREE.HemisphereLight;
  private sun!: THREE.DirectionalLight;
  private fillLight!: THREE.DirectionalLight;
  private fog!: THREE.Fog;
  private skyDome!: THREE.Mesh;
  private skyTintUniform!: THREE.IUniform<THREE.Color>;
  private depthMix = 0; // smoothed 0 = surface, 1 = underground
  private sunDir = new THREE.Vector3(28, 38, -14).normalize();
  private sunAnchor = new THREE.Vector3(Number.POSITIVE_INFINITY, 0, 0); // last shadow-follow anchor
  private sunFocus = new THREE.Vector3();
  private fogSurfColor = new THREE.Color(0xe8c9a0); // matches the sky-dome horizon
  private fogUnderColor = new THREE.Color(0x17100a);
  private fogWorkColor = new THREE.Color();
  private skyTintSurf = new THREE.Color(0xffffff);
  private skyTintUnder = new THREE.Color(0x0a0705);
  // dust motes: preallocated positions + drift velocities, no per-frame allocation
  private motePoints: THREE.Points | null = null;
  private motePos!: Float32Array;
  private moteVel!: Float32Array;
  private moteMat!: THREE.PointsMaterial;
  private toolGroups = new Map<ToolId, THREE.Group>();
  private swing = 0;

  // particles (fixed pool, no per-frame allocation)
  private pGeo!: THREE.BufferGeometry;
  private pPos!: Float32Array;
  private pVel: { v: THREE.Vector3; life: number }[] = [];
  private pPoints!: THREE.Points;
  private pCursor = 0;
  particleCap = 300;

  private keys = new Set<string>();
  private raf = 0;
  private lastT = 0;
  private hudTimer = 0;
  private fpsAvg = 60;
  private frameMsAvg = 16;
  private stats: HudStats | null = null;
  destroyed = false;

  // quality / dynamic resolution
  private softwareGL = false;
  // RENDERING-MANDATES.md #6: renderer identity is public so Settings can
  // show it honestly, and every perf figure can be labeled GPU vs software.
  rendererLabel = "";
  softwareRenderer = false;
  private prCap = 2;
  private prCurrent = 0;
  private shadowSize = 1024;
  private scalerTimer = 0;

  // post chain (built once in init, reconfigured by applyQuality)
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private gradeHandle: GradePassHandle | null = null;
  private composerEnabled = false;
  private bloomResScale = 1; // 1 = full chain, 0.5 = MEDIUM half-res bloom
  private gradeWarmth = 1; // surface 1 -> underground 0.3, see updateAtmosphere

  // occlusion culling state
  private occlusionDirty = true;
  private lastCellKey = -2; // voxel index of the eye cell, -1 = out of grid (numeric key: no per-frame string building)
  private occQueue: number[] = []; // reusable flood-fill queue (recomputeOcclusion)
  private statsObj: HudStats = { calls: 0, tris: 0, frameMs: 0, chunksVis: 0, chunksTotal: 0 }; // mutated in place per frame
  private fwdScratch = new THREE.Vector3(); // dig-fallback aim direction, reused
  private chunksVisCount = 0;

  private ambMode = "";
  onHud: (h: HudState) => void = () => {};
  onEvent: (e: EngineEvent) => void = () => {};
  onDirty: () => void = () => {};
  onContextLost: () => void = () => {};

  constructor(private container: HTMLElement, private isTouch: boolean) {}

  setPaused(p: boolean) {
    this.paused = p;
    if (p) { this.usingTool = false; this.setMove(0, 0, false); }
  }

  // ---------- lifecycle ----------
  async init(initial: SaveState, onProgress?: (f: number) => void) {
    this.save = initial;
    // Spawn is ALWAYS camp, above ground, in daylight — a saved position is
    // never restored, so a session can never start inside the earth (the
    // Beta 1 black/brown void) or at the bottom of an old shaft.
    this.pos.set(0, 0, -6); this.feetY = 0; this.velY = 0;
    this.yaw = Math.PI; this.pitch = -0.05;
    const tick = () => new Promise<void>((r) => setTimeout(r, 0));

    this.renderer = new THREE.WebGLRenderer({ antialias: !this.isTouch, powerPreference: "high-performance", preserveDrawingBuffer: this.preserveBuffer });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;touch-action:none;display:block;";
    this.container.appendChild(this.renderer.domElement);
    this.renderer.domElement.addEventListener("webglcontextlost", (e) => { e.preventDefault(); this.onContextLost(); });

    this.camera = new THREE.PerspectiveCamera(72, 1, 0.05, 400);
    this.scene.add(this.camera);
    this.scene.background = new THREE.Color(0xa8c4d8); // fallback behind the sky dome
    this.fog = new THREE.Fog(0xe8c9a0, 55, 190); // surface colour = sky-dome horizon
    this.scene.fog = this.fog;

    this.hemi = new THREE.HemisphereLight(0xdfeaf5, 0x8a6f4d, 0.9);
    this.scene.add(this.hemi);
    const sun = new THREE.DirectionalLight(0xffe3b3, 2.4);
    this.sun = sun;
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    // Tight shadow box (~26 m) that follows the player — see updateAtmosphere.
    sun.shadow.camera.left = -13; sun.shadow.camera.right = 13;
    sun.shadow.camera.top = 13; sun.shadow.camera.bottom = -13;
    sun.shadow.camera.near = 1; sun.shadow.camera.far = 100;
    sun.shadow.bias = -0.0006;
    sun.shadow.camera.updateProjectionMatrix();
    sun.position.copy(this.pos).addScaledVector(this.sunDir, 45);
    sun.target.position.copy(this.pos);
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.fillLight = new THREE.DirectionalLight(0xbcd3e8, 0.35);
    this.fillLight.position.set(-20, 14, 24); this.scene.add(this.fillLight);
    this.buildSkyDome();

    this.spot = new THREE.SpotLight(0xfff2d0, 0, 26, 0.62, 0.45, 1.1);
    this.camera.add(this.spot); this.spot.position.set(0.15, -0.1, 0.1);
    this.spot.target.position.set(0, -0.15, -6); this.camera.add(this.spot.target);
    // RENDERING-MANDATES.md #1: dynamic lights are limited to the sun and
    // the headlamp spot — no camera glow light. Underground readability
    // comes from the baked light response (mesher pass) + the headlamp.

    // Software renderers (SwiftShader/llvmpipe — CI, VMs) start on the low
    // cap; real phone GPUs never match this and keep the full ladder.
    try {
      const gl = this.renderer.getContext();
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      const name = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : "";
      this.rendererLabel = name || "Unknown renderer";
      if (/swiftshader|llvmpipe|software|angle \(google/i.test(name)) this.softwareGL = true;
      this.softwareRenderer = this.softwareGL;
    } catch { /* keep defaults */ }
    onProgress?.(0.08);
    await tick();

    this.buildWorld();
    onProgress?.(0.2);
    await tick();

    this.buildTerrainData();
    this.buildFossilInstances();
    this.buildFossils();
    onProgress?.(0.38);
    await tick();

    // Chunks stream in near-field first: the camp overlook and the north edge
    // of the dig field (what the player sees at spawn) are meshed first.
    const order: [number, number][] = [];
    for (let cz = 0; cz < CHUNKS_Z; cz++) for (let cx = 0; cx < CHUNKS_X; cx++) order.push([cx, cz]);
    order.sort((a, b) => (a[1] - b[1]) || (Math.abs(a[0] - 1.5) - Math.abs(b[0] - 1.5)));
    let done = 0;
    for (const [cx, cz] of order) {
      this.buildChunk(cx, cz);
      done++;
      if (done % 2 === 0) { onProgress?.(0.38 + 0.5 * (done / order.length)); await tick(); }
    }
    onProgress?.(0.88);
    await tick();

    this.buildParticles();
    this.buildDustMotes();
    this.buildToolViewmodels();
    this.buildComposer();
    this.applyQuality(initial.quality);
    this.recomputeOcclusion();
    this.resize();
    window.addEventListener("resize", this.resize);
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    onProgress?.(1);
    this.lastT = performance.now();
    const loop = (t: number) => {
      if (this.destroyed) return;
      this.raf = requestAnimationFrame(loop);
      const rawDt = (t - this.lastT) / 1000; this.lastT = t;
      const dt = Math.min(0.05, rawDt);
      if (this.paused) {
        // Keep the last frame fresh (resize-safe) without advancing the game.
        try { this.renderFrame(); } catch { /* context gone */ }
        return;
      }
      try { this.frame(dt, t); } catch (err) {
        // Normal mode: swallow, keep the loop alive (unchanged).
        // QA mode (D1 fix 5): record the exception on window.__BG_QA__
        // so a brown-screen-class failure is visible in the readout.
        if (this.qaMode) {
          const w = window as unknown as { __BG_QA__?: { errors: string[] } };
          w.__BG_QA__ = w.__BG_QA__ ?? { errors: [] };
          const e = err instanceof Error ? err : new Error(String(err));
          w.__BG_QA__.errors.push(`${e.message} :: ${(e.stack ?? "").split("\n")[0] ?? ""}`);
        }
      }
    };
    this.raf = requestAnimationFrame(loop);
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.resize);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    this.composer?.dispose();
    this.bloomPass?.dispose();
    this.gradeHandle?.dispose();
    this.composer = null; this.bloomPass = null; this.gradeHandle = null;
    this.renderer?.dispose();
    this.renderer?.domElement.remove();
  }

  // ---------- post chain ----------
  // Chain: RenderPass (linear HDR) -> UnrealBloomPass -> warm grade ->
  // OutputPass (ACES tone mapping + sRGB, read from the renderer). The
  // composer's buffers are HalfFloat (r188 EffectComposer default —
  // verified in the shipped EffectComposer.js — and made explicit here
  // via the render target we pass in). samples: 4 restores the MSAA the
  // direct path gets from the default framebuffer on desktop WebGL2;
  // touch keeps 0 (its direct path has antialias off too).
  private buildComposer() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    const rt = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples: this.isTouch ? 0 : 4,
    });
    rt.texture.name = "EffectComposer.rt1";
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(w, h), BLOOM_STRENGTH, BLOOM_RADIUS, BLOOM_THRESHOLD,
    );
    this.composer.addPass(this.bloomPass);
    this.gradeHandle = createGradePass();
    this.gradeHandle.setWarmth(this.gradeWarmth);
    this.composer.addPass(this.gradeHandle.pass);
    this.composer.addPass(new OutputPass());
  }

  /** Grade warmth: 1 at the surface, cooling underground. Scalar write. */
  setGradeWarmth(w: number) {
    this.gradeWarmth = w;
    this.gradeHandle?.setWarmth(w);
  }

  // Push renderer size / pixel ratio into the composer (if built) and
  // re-apply the MEDIUM half-resolution bloom sizing, which
  // composer.setSize would otherwise reset to full.
  private syncComposerSize() {
    if (!this.composer) return;
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    const pr = this.prCurrent > 0 ? this.prCurrent : (window.devicePixelRatio || 1);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    if (this.bloomPass && this.bloomResScale < 1) {
      this.bloomPass.setSize(Math.max(1, Math.round(w * pr * this.bloomResScale)), Math.max(1, Math.round(h * pr * this.bloomResScale)));
    }
  }

  // The ONLY place the scene is drawn. Composer when enabled (final
  // OutputPass lands on the canvas, so ?qa=dig toDataURL captures keep
  // working); direct render otherwise — LOW tier / software GL pay zero
  // post cost. With the composer, info.autoReset is disabled and the
  // counters are reset here once, so renderer.info.render accumulates
  // the WHOLE chain (scene + pass-internal draws) for this frame; the
  // HUD stats therefore count post passes too when the chain is on.
  private renderFrame() {
    if (this.composerEnabled && this.composer) {
      this.renderer.info.autoReset = false;
      this.renderer.info.reset();
      this.composer.render();
    } else {
      this.renderer.info.autoReset = true;
      this.renderer.render(this.scene, this.camera);
    }
  }

  private resize = () => {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.syncComposerSize();
  };

  applyQuality(q: string) {
    this.save.quality = q;
    const dpr = window.devicePixelRatio || 1;
    const caps: Record<string, { pr: number; shadow: number }> = {
      low: { pr: 1, shadow: 0 },
      medium: { pr: 1.5, shadow: 1024 },
      high: { pr: 2, shadow: 2048 },
      ultra: { pr: 2.5, shadow: 4096 },
    };
    if (q === "auto") {
      this.prCap = Math.min(dpr, this.softwareGL ? 1 : 2);
      this.shadowSize = this.softwareGL ? 0 : this.isTouch ? 1024 : 2048;
      // Start phones at a medium render scale; the scaler steps UP toward
      // the cap when frame rate allows (never start high and shed down).
      if (this.prCurrent <= 0) this.prCurrent = this.isTouch ? Math.min(1.25, this.prCap) : Math.min(dpr, 1.5);
      this.prCurrent = Math.min(this.prCurrent, this.prCap);
    } else if (this.softwareGL) {
      // Mandate #6: on CPU (software) rendering, quality is capped to a
      // level that stays playable — pixel ratio 1, no shadow maps — no
      // matter which tier was picked. The saved tier is left untouched;
      // the cap is runtime-only and Settings says so plainly.
      this.prCap = 1;
      this.prCurrent = 1;
      this.shadowSize = 0;
    } else {
      const c = caps[q] ?? caps.medium!;
      this.prCap = Math.min(dpr, c.pr);
      this.prCurrent = this.prCap;
      this.shadowSize = c.shadow;
    }
    // Terrain texture tier: low = 128 px layer sets, all other tiers 256.
    // setQuality() no-ops when the size is unchanged and disposes the old
    // textures when it rebuilds.
    this.terrainHandle?.setQuality(q === "low" ? 128 : 256);
    this.particleCap = this.shadowSize === 0 ? 140 : 300;
    if (this.motePoints) this.motePoints.visible = this.shadowSize > 0; // dust motes are OFF on LOW quality
    // Post gating (budgets are law): LOW tier (shadowSize 0) or software
    // GL bypass the composer entirely — direct render, zero post cost.
    // MEDIUM runs the chain with half-resolution bloom at x0.7 strength;
    // HIGH / ULTRA / Auto-on-GPU run the full chain.
    if (this.softwareGL || this.shadowSize === 0) {
      this.composerEnabled = false;
    } else if (q === "medium") {
      this.composerEnabled = true;
      this.bloomResScale = 0.5;
      if (this.bloomPass) this.bloomPass.strength = BLOOM_STRENGTH * 0.7;
    } else {
      this.composerEnabled = true;
      this.bloomResScale = 1;
      if (this.bloomPass) this.bloomPass.strength = BLOOM_STRENGTH;
    }
    this.renderer.setPixelRatio(this.prCurrent);
    this.renderer.shadowMap.enabled = this.shadowSize > 0;
    this.scene.traverse((o) => {
      if (o instanceof THREE.DirectionalLight && o.castShadow) o.shadow.mapSize.set(this.shadowSize || 512, this.shadowSize || 512);
      if (o instanceof THREE.Mesh) o.material = o.material; // force program refresh for shadow toggle
    });
    this.resize();
  }

  // ---------- world building ----------
  private buildWorld() {
    // Procedural prop textures, built once and shared by every camp prop.
    const props = (this.propTex ??= buildPropTextures());
    props.ground.repeat.set(28, 28);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(340, 340),
      new THREE.MeshStandardMaterial({ map: props.ground, color: 0xd8c6a4, roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2; ground.position.y = -0.02; ground.receiveShadow = true;
    this.scene.add(ground);
    // bedrock floor under the dig field
    const bed = new THREE.Mesh(new THREE.BoxGeometry(GRID_W + 2, 0.5, GRID_D + 2),
      new THREE.MeshStandardMaterial({ color: 0x2e2822, roughness: 1 }));
    bed.position.set(X0 + GRID_W / 2, -GRID_H - 0.26, Z0 + GRID_D / 2); this.scene.add(bed);

    // Mesas/rocks: sandstone layer texture. The layer set is shared with the
    // future terrain shader, so CLONE before setting a prop-scale repeat —
    // never mutate the shared textures.
    const sandstone = buildLayerTextures().sandstone;
    const rockMap = sandstone.map.clone(); rockMap.repeat.set(3, 3); rockMap.needsUpdate = true;
    const rockBump = sandstone.bumpMap.clone(); rockBump.repeat.set(3, 3); rockBump.needsUpdate = true;
    const rockMat = new THREE.MeshStandardMaterial({ map: rockMap, bumpMap: rockBump, bumpScale: 0.8, color: 0xe6dbc6, roughness: 0.95 });
    // distant mesas
    for (const [x, z, w, h, d] of [[-70, 60, 46, 13, 22], [65, 75, 60, 18, 26], [10, 110, 80, 11, 20], [-95, -20, 34, 9, 18], [90, -35, 40, 12, 20]] as const) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), rockMat);
      m.position.set(x, h / 2 - 0.5, z); this.scene.add(m);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(w * 0.7, 2.5, d * 0.8), rockMat);
      cap.position.set(x, h + 0.7, z); this.scene.add(cap);
    }
    // scattered rocks — one instanced draw
    const rockGeo = new THREE.DodecahedronGeometry(0.5, 0);
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, 90);
    let ri = 0;
    for (let i = 0; i < 90; i++) {
      let x = 0, z = 0, ok = false;
      while (!ok) { x = (Math.random() - 0.5) * 130; z = (Math.random() - 0.5) * 130; ok = !(x > X0 - 3 && x < X0 + GRID_W + 3 && z > Z0 - 9 && z < Z0 + GRID_D + 3); }
      const s = 0.3 + Math.random() * 1.5;
      this.dummy.position.set(x, s * 0.25, z);
      this.dummy.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      this.dummy.scale.setScalar(s); this.dummy.updateMatrix();
      rocks.setMatrixAt(ri++, this.dummy.matrix);
    }
    rocks.castShadow = true; this.scene.add(rocks);
    // dry scrub — instanced, one draw
    const scrubMat = new THREE.MeshStandardMaterial({ color: 0x6d7048, roughness: 1 });
    const scrub = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.55, 0), scrubMat, 26);
    let si = 0;
    for (let i = 0; i < 26; i++) {
      let x = 0, z = 0, ok = false;
      while (!ok) { x = (Math.random() - 0.5) * 110; z = (Math.random() - 0.5) * 110; ok = !(x > X0 - 3 && x < X0 + GRID_W + 3 && z > Z0 - 9 && z < Z0 + GRID_D + 3); }
      const s = 1 + Math.random() * 0.9;
      this.dummy.position.set(x, 0.35, z);
      this.dummy.rotation.set(0, Math.random() * 3, 0);
      this.dummy.scale.set(s, s * 0.6, s); this.dummy.updateMatrix();
      scrub.setMatrixAt(si++, this.dummy.matrix);
    }
    scrub.castShadow = true; this.scene.add(scrub);

    // --- base camp (north of the dig field, around z = -6.5) ---
    const camp = new THREE.Group();
    const canvasMat = new THREE.MeshStandardMaterial({ map: props.canvas, color: 0xffffff, roughness: 0.95 });
    const darkWood = new THREE.MeshStandardMaterial({ map: props.wood, color: 0xbfae9d, roughness: 0.9 });
    const makeTent = (x: number, z: number, rot: number) => {
      const t = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 2.3, 2.6, 4, 1), canvasMat);
      body.scale.set(1.5, 1, 1.1); body.position.y = 1.3; body.rotation.y = Math.PI / 4; body.castShadow = true;
      t.add(body);
      const door = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.7), new THREE.MeshStandardMaterial({ color: 0x3a3128, roughness: 1 }));
      door.position.set(0, 0.85, 1.16); t.add(door);
      t.position.set(x, 0, z); t.rotation.y = rot; camp.add(t);
    };
    makeTent(-6.5, -7.5, 0.5); makeTent(6.8, -8, -0.4);
    // catalog / research table (the interact station)
    const table = new THREE.Group();
    const top = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 1.2), darkWood); top.position.y = 0.95; top.castShadow = true; table.add(top);
    for (const [lx, lz] of [[-1.15, -0.45], [1.15, -0.45], [-1.15, 0.45], [1.15, 0.45]] as const) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.95, 0.12), darkWood);
      leg.position.set(lx, 0.47, lz); table.add(leg);
    }
    const crate = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.4, 0.55), new THREE.MeshStandardMaterial({ map: props.wood, color: 0xa89880, roughness: 1 }));
    crate.position.set(-0.7, 1.21, 0); crate.castShadow = true; table.add(crate);
    const lampMesh = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), new THREE.MeshStandardMaterial({ color: 0xffd98a, emissive: 0xffb84d, emissiveIntensity: 1.6 }));
    lampMesh.position.set(0.8, 1.35, 0.2); table.add(lampMesh);
    const lampLight = new THREE.PointLight(0xffc978, 6, 9, 1.6); lampLight.position.copy(lampMesh.position); table.add(lampLight);
    table.position.copy(CAMP_POS); camp.add(table);
    // crates & barrels
    const crateMat = new THREE.MeshStandardMaterial({ map: props.wood, color: 0xa89880, roughness: 1 });
    [[3.4, -5.6], [4.1, -5.7], [3.7, -5.65], [-4.4, -5.4]].forEach(([x, z], i) => {
      const c = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 0.8), crateMat);
      c.position.set(x ?? 0, i === 2 ? 1.2 : 0.4, z ?? 0); c.castShadow = true; camp.add(c);
    });
    const barrelMat = new THREE.MeshStandardMaterial({ color: 0x746a5c, roughness: 0.6, metalness: 0.5 });
    [[-3.6, -6.8], [-4.3, -6.6]].forEach(([x, z]) => {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.95, 12), barrelMat);
      b.position.set(x ?? 0, 0.48, z ?? 0); b.castShadow = true; camp.add(b);
    });
    this.scene.add(camp);

    // excavation grid frame: posts + planks around the dig field
    const postMat = new THREE.MeshStandardMaterial({ map: props.wood, color: 0xa89880, roughness: 1 });
    const corners: [number, number][] = [[X0 - 0.4, Z0 - 0.4], [X0 + GRID_W + 0.4, Z0 - 0.4], [X0 - 0.4, Z0 + GRID_D + 0.4], [X0 + GRID_W + 0.4, Z0 + GRID_D + 0.4]];
    for (const [x, z] of corners) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.1, 8), postMat);
      p.position.set(x, 0.55, z); p.castShadow = true; this.scene.add(p);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.22), new THREE.MeshStandardMaterial({ color: 0xc75b2a, side: THREE.DoubleSide }));
      flag.position.set(x + 0.16, 0.98, z); this.scene.add(flag);
    }
    const plankGeoX = new THREE.BoxGeometry(GRID_W + 1.2, 0.09, 0.28);
    const plankGeoZ = new THREE.BoxGeometry(0.28, 0.09, GRID_D + 1.2);
    for (const z of [Z0 - 0.45, Z0 + GRID_D + 0.45]) {
      const p = new THREE.Mesh(plankGeoX, postMat); p.position.set(X0 + GRID_W / 2, 0.05, z); p.receiveShadow = true; this.scene.add(p);
    }
    for (const x of [X0 - 0.45, X0 + GRID_W + 0.45]) {
      const p = new THREE.Mesh(plankGeoZ, postMat); p.position.set(x, 0.05, Z0 + GRID_D / 2); p.receiveShadow = true; this.scene.add(p);
    }
  }

  // ---------- terrain: chunked exposed-face meshing ----------
  private buildTerrainData() {
    // Triplanar stratigraphy material (terrainMaterial.ts): texture size
    // follows the quality tier at build time — low 128, everything else
    // 256 (mandates hard cap). applyQuality() re-points it on tier change.
    const textureSize = this.save.quality === "low" ? 128 : 256;
    this.terrainHandle = createTerrainMaterial({ textureSize });
    this.terrainMat = this.terrainHandle.material;
    const dugSet = new Set(this.save.dug);
    for (let gy = 0; gy < GRID_H; gy++) for (let gz = 0; gz < GRID_D; gz++) for (let gx = 0; gx < GRID_W; gx++) {
      const idx = voxelIndex(gx, gy, gz);
      const layer = layerForDepth(gy);
      this.hp[idx] = this.save.voxelHp[String(idx)] ?? layer.hardness;
      this.solid[idx] = dugSet.has(idx) ? 0 : 1;
    }
    for (const f of this.fossils) this.fossilByVoxel.set(voxelIndex(f.gx, f.gy, f.gz), f);
  }

  private buildChunk(cx: number, cz: number) {
    const key = `${cx},${cz}`;
    const geo = this.meshChunk(cx, cz);
    const mesh = new THREE.Mesh(geo ?? new THREE.BufferGeometry(), this.terrainMat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.userData.chunkKey = key;
    if (!geo) mesh.visible = false;
    this.chunkMeshes.push(mesh);
    this.chunkKeys.push(key);
    this.scene.add(mesh);
  }

  private remeshChunk(cx: number, cz: number) {
    const i = this.chunkKeys.indexOf(`${cx},${cz}`);
    if (i < 0) return;
    const mesh = this.chunkMeshes[i]!;
    const geo = this.meshChunk(cx, cz);
    mesh.geometry.dispose();
    mesh.geometry = geo ?? new THREE.BufferGeometry();
    if (!geo) mesh.visible = false;
    this.occlusionDirty = true;
  }

  private remeshAround(idx: number) {
    const gy = Math.floor(idx / (GRID_W * GRID_D));
    const rem = idx - gy * GRID_W * GRID_D;
    const gz = Math.floor(rem / GRID_W);
    const gx = rem - gz * GRID_W;
    const cxs = new Set([Math.floor(gx / CHUNK)]);
    const czs = new Set([Math.floor(gz / CHUNK)]);
    if (gx % CHUNK === 0 && gx > 0) cxs.add(Math.floor((gx - 1) / CHUNK));
    if (gx % CHUNK === CHUNK - 1 && gx < GRID_W - 1) cxs.add(Math.floor((gx + 1) / CHUNK));
    if (gz % CHUNK === 0 && gz > 0) czs.add(Math.floor((gz - 1) / CHUNK));
    if (gz % CHUNK === CHUNK - 1 && gz < GRID_D - 1) czs.add(Math.floor((gz + 1) / CHUNK));
    for (const cx of cxs) for (const cz of czs) this.remeshChunk(cx, cz);
  }

  // Emit only faces whose neighbour is open — buried rock costs no triangles.
  private meshChunk(cx: number, cz: number): THREE.BufferGeometry | null {
    const pos: number[] = [], nor: number[] = [], col: number[] = [], idxArr: number[] = [];
    let v = 0;
    for (let gy = 0; gy < GRID_H; gy++) for (let gz = cz * CHUNK; gz < cz * CHUNK + CHUNK; gz++) for (let gx = cx * CHUNK; gx < cx * CHUNK + CHUNK; gx++) {
      const idx = voxelIndex(gx, gy, gz);
      if (!this.solid[idx]) continue;
      if (this.fossilByVoxel.has(idx)) continue; // fossil voxels render via the instanced mesh (they shrink as they are exposed)
      // Vertex colour is the BAKED LIGHT channel only (mandate #1): the
      // triplanar terrain material supplies layer identity/hue from its
      // height-blended textures, so tinting by layer colour here would
      // multiply texture x dark tint and double-darken the field. Keep the
      // bake near-white and hue-neutral (very slightly warm).
      const h = Math.sin(idx * 127.1) * 43758.5453; const hv = (h - Math.floor(h)) * 0.22 - 0.11;
      const variation = 1 + hv * 0.5; // deterministic per-voxel brightness variation, stable across remeshes
      const depthDim = 1 - gy * 0.014; // baked depth shading: deeper reads darker, like the references
      const [wx, wy, wz] = voxelPos(gx, gy, gz);
      for (const f of FACES) {
        const nx = gx + f.n[0], ny = gy - f.n[1], nz = gz + f.n[2];
        const nSolid = nx >= 0 && nx < GRID_W && ny >= 0 && ny < GRID_H && nz >= 0 && nz < GRID_D ? this.solid[voxelIndex(nx, ny, nz)] : 0;
        if (nSolid) continue;
        const brightness = f.shade * depthDim * variation;
        for (const c of f.c) {
          pos.push(wx + c[0], wy + c[1], wz + c[2]);
          nor.push(f.n[0], f.n[1], f.n[2]);
          col.push(brightness * 1.0, brightness * 0.985, brightness * 0.96);
        }
        idxArr.push(v, v + 1, v + 2, v, v + 2, v + 3);
        v += 4;
      }
    }
    if (idxArr.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idxArr);
    geo.computeBoundingSphere();
    return geo;
  }

  // Fossil-bearing voxels: one instanced mesh for all 88 — they shrink as
  // exposure grows so the bone swells out of the matrix.
  private buildFossilInstances() {
    const geo = new THREE.BoxGeometry(0.985, 0.985, 0.985);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
    this.fossilInst = new THREE.InstancedMesh(geo, mat, this.fossils.length);
    this.fossilInst.castShadow = true; this.fossilInst.receiveShadow = true;
    this.fossilInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.fossils.forEach((f, i) => {
      const layer = layerForDepth(f.gy);
      const h = Math.sin(voxelIndex(f.gx, f.gy, f.gz) * 127.1) * 43758.5453; const hv = (h - Math.floor(h)) * 0.22 - 0.11;
      this.color.setHex(layer.color).offsetHSL(0, 0, hv * 0.4);
      this.fossilInst.setColorAt(i, this.color);
      this.updateFossilInstance(f, i);
    });
    if (this.fossilInst.instanceColor) this.fossilInst.instanceColor.needsUpdate = true;
    this.scene.add(this.fossilInst);
  }

  private updateFossilInstance(f: FossilDef, i?: number) {
    const idx = i ?? this.fossils.indexOf(f);
    if (idx < 0 || !this.fossilInst) return;
    const vIdx = voxelIndex(f.gx, f.gy, f.gz);
    const st = this.save.fossils[f.id];
    let scale = this.solid[vIdx] ? 1 : 0.0001;
    if (st && !st.extracted && this.solid[vIdx]) scale = 1 - st.exposure * 0.45;
    if (st?.extracted) scale = 0.0001;
    const [x, y, z] = voxelPos(f.gx, f.gy, f.gz);
    this.dummy.position.set(x, y, z);
    this.dummy.rotation.set(0, 0, 0);
    this.dummy.scale.setScalar(scale);
    this.dummy.updateMatrix();
    this.fossilInst.setMatrixAt(idx, this.dummy.matrix);
    this.fossilInst.instanceMatrix.needsUpdate = true;
    // Bone emergence: the buried block starts as matrix rock (its layer
    // color, same hash variation as buildFossilInstances) and shifts toward
    // bone cream as exposure rises, so the fossil reads as emerging from
    // the rock before the real bone mesh takes over. No map here —
    // per-instance texturing isn't available and faking it looks worse.
    const layer = layerForDepth(f.gy);
    const h = Math.sin(vIdx * 127.1) * 43758.5453; const hv = (h - Math.floor(h)) * 0.22 - 0.11;
    this.color.setHex(layer.color).offsetHSL(0, 0, hv * 0.4);
    const exposure = st && !st.extracted ? st.exposure : 0;
    if (exposure > 0) this.color.lerp(BONE_EMERGE, Math.min(1, exposure * 0.85));
    this.fossilInst.setColorAt(idx, this.color);
    if (this.fossilInst.instanceColor) this.fossilInst.instanceColor.needsUpdate = true;
  }

  // ---------- occlusion culling (render-side only) ----------
  // Flood fill through open (non-solid) cells from the sky and the player's
  // eye. A chunk is drawn only if some solid voxel in it borders reachable
  // open space. This never touches world data — it only flips mesh.visible.
  private recomputeOcclusion() {
    this.occlusionDirty = false;
    if (this.feetY >= -0.05) {
      // Above ground, draw everything: the surface showcase view.
      for (const m of this.chunkMeshes) if (m.geometry.attributes.position) m.visible = true;
      this.chunksVisCount = this.chunkMeshes.length;
      return;
    }
    this.reach.fill(0);
    const queue = this.occQueue; queue.length = 0; // reused buffer, never reallocated per recompute
    const seed = (gx: number, gy: number, gz: number) => {
      if (gx < 0 || gx >= GRID_W || gy < 0 || gy >= GRID_H || gz < 0 || gz >= GRID_D) return;
      const idx = voxelIndex(gx, gy, gz);
      if (!this.solid[idx] && !this.reach[idx]) { this.reach[idx] = 1; queue.push(idx); }
    };
    // sky-connected surface air + the player's own cell
    for (let gz = 0; gz < GRID_D; gz++) for (let gx = 0; gx < GRID_W; gx++) seed(gx, 0, gz);
    const eyeIdx = this.cellIndexAt(this.camera.position.x, this.camera.position.y, this.camera.position.z);
    if (eyeIdx >= 0 && !this.solid[eyeIdx] && !this.reach[eyeIdx]) { this.reach[eyeIdx] = 1; queue.push(eyeIdx); }
    while (queue.length) {
      const idx = queue.pop()!;
      const gy = Math.floor(idx / (GRID_W * GRID_D));
      const rem = idx - gy * GRID_W * GRID_D;
      const gz = Math.floor(rem / GRID_W);
      const gx = rem - gz * GRID_W;
      seed(gx + 1, gy, gz); seed(gx - 1, gy, gz);
      seed(gx, gy + 1, gz); seed(gx, gy - 1, gz);
      seed(gx, gy, gz + 1); seed(gx, gy, gz - 1);
    }
    let vis = 0;
    for (let ci = 0; ci < this.chunkMeshes.length; ci++) {
      const mesh = this.chunkMeshes[ci]!;
      if (!mesh.geometry.attributes.position) { mesh.visible = false; continue; }
      const [cx, cz] = (this.chunkKeys[ci] ?? "0,0").split(",").map(Number);
      let show = false;
      outer: for (let gy = 0; gy < GRID_H && !show; gy++) for (let gz = (cz ?? 0) * CHUNK; gz < (cz ?? 0) * CHUNK + CHUNK; gz++) for (let gx = (cx ?? 0) * CHUNK; gx < (cx ?? 0) * CHUNK + CHUNK; gx++) {
        const idx = voxelIndex(gx, gy, gz);
        if (this.reach[idx]) { show = true; break outer; }
        if (this.solid[idx]) {
          for (const f of FACES) {
            const nx = gx + f.n[0], ny = gy - f.n[1], nz = gz + f.n[2];
            if (nx >= 0 && nx < GRID_W && ny >= 0 && ny < GRID_H && nz >= 0 && nz < GRID_D && this.reach[voxelIndex(nx, ny, nz)]) { show = true; break outer; }
          }
        }
      }
      mesh.visible = show;
      if (show) vis++;
    }
    this.chunksVisCount = vis;
  }

  private cellAt(x: number, y: number, z: number): [number, number, number] | null {
    const gx = Math.floor(x - X0), gy = Math.floor(-y), gz = Math.floor(z - Z0);
    if (gx < 0 || gx >= GRID_W || gy < 0 || gy >= GRID_H || gz < 0 || gz >= GRID_D) return null;
    return [gx, gy, gz];
  }

  // PERFORMANCE-DOCTRINE pillar 3: allocation-free twin of cellAt for hot
  // paths — returns the voxel index (a unique per-cell key) or -1 when out
  // of grid. cellAt stays for the few sites that must HOLD two cells'
  // coordinates across sibling calls (the dig-target fallback compares the
  // aim cell against the under-player cell); everything per-frame uses this.
  private cellIndexAt(x: number, y: number, z: number): number {
    const gx = Math.floor(x - X0), gy = Math.floor(-y), gz = Math.floor(z - Z0);
    if (gx < 0 || gx >= GRID_W || gy < 0 || gy >= GRID_H || gz < 0 || gz >= GRID_D) return -1;
    return voxelIndex(gx, gy, gz);
  }

  // Camera failsafe: if the eye ever ends up inside a solid voxel (deep
  // shaft, step-up into a ceiling), push the player to the nearest open
  // cell — upward first — before the frame renders. The screen can never
  // fill with the inside of a dirt block.
  private enforceCameraClear() {
    const eyeIdx = this.cellIndexAt(this.camera.position.x, this.camera.position.y, this.camera.position.z);
    if (eyeIdx < 0) return;
    if (!this.solid[eyeIdx]) return;
    // Decode the eye cell once into locals (fallback search below uses them
    // after further cellIndexAt calls — numbers, never a held array).
    const cgx = eyeIdx % GRID_W;
    const cellRem = (eyeIdx - cgx) / GRID_W;
    const cgz = cellRem % GRID_D;
    const cgy = (cellRem - cgz) / GRID_D;
    // D1 fix 1 — in-column vertical rescue FIRST: keep x/z fixed and raise
    // feetY in small steps until the eye cell is non-solid (or above the
    // grid). The old code teleported the player sideways to an arbitrary
    // open cell and placed the feet BELOW that cell, which could dump the
    // player into solid rock / a brown screen. Never move sideways here,
    // never set feet below the eye's cell.
    const startFeetY = this.feetY;
    for (let step = 0.05; step <= 3.0001; step += 0.05) {
      const candFeetY = startFeetY + step;
      const candIdx = this.cellIndexAt(this.camera.position.x, candFeetY + 1.62, this.camera.position.z);
      if (candIdx < 0 || !this.solid[candIdx]) {
        this.feetY = candFeetY;
        this.velY = 0;
        this.camera.position.set(this.pos.x, this.feetY + 1.62, this.pos.z);
        return;
      }
    }
    // Fallback only: the old nearest-open-cell search (unreachable in a
    // normal dig shaft, where the way up is always open).
    for (let r = 1; r <= 4; r++) {
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== r) continue;
        const gx = cgx + dx, gy = cgy + dy, gz = cgz + dz;
        if (gx < 0 || gx >= GRID_W || gy < 0 || gy >= GRID_H || gz < 0 || gz >= GRID_D) continue;
        if (!this.solid[voxelIndex(gx, gy, gz)]) {
          this.pos.x = X0 + gx + 0.5;
          this.pos.z = Z0 + gz + 0.5;
          this.feetY = -gy - 2.1; // eye lands mid-cell of the open cell
          this.velY = 0;
          this.camera.position.set(this.pos.x, this.feetY + 1.62, this.pos.z);
          return;
        }
      }
    }
  }

  // Shared textured bone base (built once per engine). Each fossil group
  // clones it so per-fossil damage tinting stays independent.
  private boneBaseMaterial(): THREE.MeshStandardMaterial {
    if (!this.boneBaseMat) {
      this.boneTex = buildBoneTextures();
      this.boneBaseMat = new THREE.MeshStandardMaterial({
        map: this.boneTex.map,
        roughnessMap: this.boneTex.roughnessMap,
        bumpMap: this.boneTex.bumpMap,
        bumpScale: 0.8,
        color: 0xffffff,
        roughness: 0.62, // roughnessMap modulates this (stains rougher, quartz veins smoother)
        metalness: 0.02,
      });
    }
    return this.boneBaseMat;
  }

  private boneMesh(kind: FossilDef["kind"]): THREE.Group {
    const g = new THREE.Group();
    // Mineralized bone per reference 10: cream/tan bone with iron-orange
    // staining, dark cracks and pale quartz veins (buildBoneTextures).
    // One material clone per fossil group — damage tint lives on the clone.
    const boneMat = this.boneBaseMaterial().clone();
    const add = (m: THREE.Mesh, x = 0, y = 0, z = 0) => { m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
    if (kind === "femur") {
      const shaft = add(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.78, 10), boneMat)); shaft.rotation.z = Math.PI / 2;
      for (const e of [-0.4, 0.4]) for (const o of [-0.09, 0.09]) add(new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), boneMat), e, o, 0);
    } else if (kind === "rib") {
      const rib = add(new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.055, 8, 18, Math.PI * 0.95), boneMat));
      rib.rotation.set(0.4, 0, 0.6);
    } else if (kind === "skull") {
      const cranium = add(new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 10), boneMat)); cranium.scale.set(1.25, 0.85, 0.95);
      add(new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.2, 0.3), boneMat), 0.32, -0.16, 0);
    } else if (kind === "jaw") {
      const jaw = add(new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.13, 0.2), boneMat)); jaw.rotation.z = 0.12;
      for (let i = 0; i < 5; i++) { const t = add(new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.13, 6), boneMat), -0.24 + i * 0.12, 0.11, 0); t.rotation.x = Math.PI; }
    } else if (kind === "vertebra") {
      add(new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.2, 12), boneMat));
      add(new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.34, 0.09), boneMat), 0, 0.22, 0);
    } else if (kind === "tooth") {
      const t = add(new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.44, 9), boneMat)); t.rotation.z = 2.6;
    } else if (kind === "claw") {
      const c = add(new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.05, 7, 12, Math.PI * 0.8), boneMat)); c.rotation.set(0, 0, 2.2);
      const tip = add(new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.22, 7), boneMat), 0.17, -0.14, 0); tip.rotation.z = 2.9;
    } else { // pelvis / plate / club
      const p = add(new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 9), boneMat)); p.scale.set(1.15, 0.5, 0.9);
      add(new THREE.Mesh(new THREE.SphereGeometry(0.16, 9, 7), boneMat), 0.2, 0.1, 0.12);
    }
    return g;
  }

  private buildFossils() {
    for (const f of this.fossils) {
      const st = this.save.fossils[f.id];
      const mesh = this.boneMesh(f.kind);
      const [x, y, z] = voxelPos(f.gx, f.gy, f.gz);
      mesh.position.set(x, y, z);
      mesh.rotation.y = f.rotY;
      mesh.userData.fossilId = f.id;
      mesh.traverse((o) => { o.userData.fossilId = f.id; });
      this.fossilMeshes.set(f.id, mesh);
      this.scene.add(mesh);
      this.updateFossilVisual(f, st);
    }
  }

  private updateFossilVisual(f: FossilDef, st?: { exposure: number; integrity: number; extracted: boolean }) {
    this.updateFossilInstance(f);
    const mesh = this.fossilMeshes.get(f.id); if (!mesh) return;
    const state = st ?? this.save.fossils[f.id];
    if (!state || state.extracted) { mesh.visible = false; return; }
    const idx = voxelIndex(f.gx, f.gy, f.gz);
    const voxelGone = !this.solid[idx];
    mesh.visible = state.exposure > 0.04 || voxelGone;
    const s = voxelGone ? 1 : 0.45 + state.exposure * 0.55;
    mesh.scale.setScalar(s);
    const dmg = 1 - state.integrity / 100;
    mesh.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        const m = o.material as THREE.MeshStandardMaterial;
        // material.color multiplies the bone map: white = full texture,
        // lerping toward a warm stain makes damage read as darkening /
        // staining of real bone, never plastic.
        m.color.copy(BONE_TINT_CLEAN).lerp(BONE_TINT_STAIN, dmg * 0.55);
      }
    });
  }

  // ---------- lighting & atmosphere (visual overhaul) ----------
  // Gradient sky dome: warm golden horizon -> zenith blue, with a soft glow
  // toward the sun. Follows the camera and is tinted toward black as
  // depthMix rises (updateAtmosphere). Fog-exempt, depth-write off,
  // rendered first — standard skybox practice.
  private buildSkyDome() {
    this.skyTintUniform = { value: new THREE.Color(0xffffff) };
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uHorizon: { value: new THREE.Color(0xe8c9a0) },
        uZenith: { value: new THREE.Color(0x7fb0d8) },
        uSunDir: { value: this.sunDir },
        uTint: this.skyTintUniform,
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uHorizon;
        uniform vec3 uZenith;
        uniform vec3 uSunDir;
        uniform vec3 uTint;
        varying vec3 vDir;
        void main() {
          vec3 dir = normalize(vDir);
          float t = pow(clamp(dir.y, 0.0, 1.0), 0.55);
          vec3 col = mix(uHorizon, uZenith, t);
          col = mix(col, uHorizon * 0.82, smoothstep(0.0, -0.3, dir.y));
          float s = clamp(dot(dir, uSunDir), 0.0, 1.0);
          col += vec3(1.0, 0.8, 0.5) * (pow(s, 160.0) * 0.85 + pow(s, 6.0) * 0.16);
          gl_FragColor = vec4(col * uTint, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(320, 32, 16), mat);
    this.skyDome.renderOrder = -1;
    this.skyDome.frustumCulled = false;
    this.scene.add(this.skyDome);
  }

  // Dust motes: ~220 points drifting slowly in a 14 m box that wraps around
  // the camera, so the volume around the player always has floating dust.
  // Positions/velocities are preallocated; the per-frame update is pure
  // arithmetic on the arrays.
  private buildDustMotes() {
    this.motePos = new Float32Array(MOTE_COUNT * 3);
    this.moteVel = new Float32Array(MOTE_COUNT * 3);
    for (let i = 0; i < MOTE_COUNT; i++) {
      const j = i * 3;
      this.motePos[j] = (Math.random() - 0.5) * MOTE_BOX;
      this.motePos[j + 1] = Math.random() * 4 - 1;
      this.motePos[j + 2] = (Math.random() - 0.5) * MOTE_BOX;
      this.moteVel[j] = (Math.random() - 0.5) * 0.14;
      this.moteVel[j + 1] = -0.02 - Math.random() * 0.05; // slow settle
      this.moteVel[j + 2] = (Math.random() - 0.5) * 0.14;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(this.motePos, 3));
    const c = document.createElement("canvas"); c.width = c.height = 32;
    const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(16, 16, 2, 16, 16, 15);
    grad.addColorStop(0, "rgba(255,255,255,1)"); grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad; g.fillRect(0, 0, 32, 32);
    this.moteMat = new THREE.PointsMaterial({
      size: 0.055, map: new THREE.CanvasTexture(c), transparent: true, opacity: 0.1,
      depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffd9a0,
    });
    this.motePoints = new THREE.Points(geo, this.moteMat);
    this.motePoints.frustumCulled = false;
    this.scene.add(this.motePoints);
  }

  private updateDustMotes(dt: number) {
    if (!this.motePoints) return;
    if (this.shadowSize === 0) { this.motePoints.visible = false; return; } // LOW quality: gated off
    this.motePoints.visible = true;
    // Brightest underground / in the headlamp beam; a faint 0.10 base in
    // surface sunlight.
    const lit = Math.max(this.depthMix, this.flashlightOn ? 0.5 : 0);
    this.moteMat.opacity = Math.max(0.35 * lit, (1 - this.depthMix) * 0.1);
    const cam = this.camera.position;
    const half = MOTE_BOX / 2;
    const pos = this.motePos, vel = this.moteVel;
    for (let i = 0; i < MOTE_COUNT; i++) {
      const j = i * 3;
      let x = (pos[j] ?? 0) + (vel[j] ?? 0) * dt;
      let y = (pos[j + 1] ?? 0) + (vel[j + 1] ?? 0) * dt;
      let z = (pos[j + 2] ?? 0) + (vel[j + 2] ?? 0) * dt;
      // wrap each axis back into the box centred on the camera
      let d = (x - cam.x) % MOTE_BOX; if (d > half) d -= MOTE_BOX; else if (d < -half) d += MOTE_BOX; x = cam.x + d;
      d = (y - cam.y) % MOTE_BOX; if (d > half) d -= MOTE_BOX; else if (d < -half) d += MOTE_BOX; y = cam.y + d;
      d = (z - cam.z) % MOTE_BOX; if (d > half) d -= MOTE_BOX; else if (d < -half) d += MOTE_BOX; z = cam.z + d;
      pos[j] = x; pos[j + 1] = y; pos[j + 2] = z;
    }
    (this.motePoints.geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
  }

  // Per-frame ambience: smooth surface<->underground blend (depthMix), the
  // player-following sun shadow box, and the sky-dome follow. All lerps run
  // from stored surface/underground constants into preallocated objects —
  // no per-frame allocation.
  private updateAtmosphere(dt: number) {
    const target = this.feetY < -0.6 ? 1 : 0;
    this.depthMix += (target - this.depthMix) * Math.min(1, dt * 1.2);
    if (Math.abs(target - this.depthMix) < 0.001) this.depthMix = target;
    const m = this.depthMix;
    const lerp = THREE.MathUtils.lerp;

    // fog closes in and warms to near-black underground
    this.fogWorkColor.copy(this.fogSurfColor).lerp(this.fogUnderColor, m);
    this.fog.color.copy(this.fogWorkColor);
    this.fog.near = lerp(55, 3, m);
    this.fog.far = lerp(190, 34, m);

    // daylight fades to lamplit darkness as depthMix rises
    this.hemi.intensity = lerp(0.9, 0.12, m);
    this.sun.intensity = lerp(2.4, 0.25, m);
    this.fillLight.intensity = lerp(0.35, 0.05, m);
    this.renderer.toneMappingExposure = lerp(1.12, 1.0, m);
    // Grade cools back with depth: underground stays lamplit-neutral.
    this.setGradeWarmth(1 - m * 0.7);

    // sky dome follows the camera and darkens with depth
    this.skyDome.position.copy(this.camera.position);
    this.skyTintUniform.value.copy(this.skyTintSurf).lerp(this.skyTintUnder, m);

    // sun shadow box tracks the player (re-anchor only after > 2 m of travel)
    this.sunFocus.set(this.pos.x, this.feetY, this.pos.z);
    if (this.sunAnchor.distanceToSquared(this.sunFocus) > 4) {
      this.sunAnchor.copy(this.sunFocus);
      this.sun.position.copy(this.sunFocus).addScaledVector(this.sunDir, 45);
      this.sun.target.position.copy(this.sunFocus);
      this.sun.target.updateMatrixWorld();
    }

    this.updateDustMotes(dt);
  }

  private buildParticles() {
    this.pPos = new Float32Array(300 * 3);
    this.pGeo = new THREE.BufferGeometry();
    this.pGeo.setAttribute("position", new THREE.BufferAttribute(this.pPos, 3));
    const c = document.createElement("canvas"); c.width = c.height = 32;
    const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(16, 16, 2, 16, 16, 15);
    grad.addColorStop(0, "rgba(255,255,255,1)"); grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad; g.fillRect(0, 0, 32, 32);
    const tex = new THREE.CanvasTexture(c);
    const mat = new THREE.PointsMaterial({ size: 0.14, map: tex, transparent: true, depthWrite: false, color: 0xcbb28a, opacity: 0.9 });
    this.pPoints = new THREE.Points(this.pGeo, mat);
    this.pPoints.frustumCulled = false;
    for (let i = 0; i < 300; i++) { this.pVel.push({ v: new THREE.Vector3(), life: 0 }); this.pPos[i * 3 + 1] = -999; }
    this.scene.add(this.pPoints);
  }

  private spawnParticles(p: THREE.Vector3, colorHex: number, count: number) {
    (this.pPoints.material as THREE.PointsMaterial).color.setHex(colorHex);
    for (let n = 0; n < count; n++) {
      const i = this.pCursor; this.pCursor = (this.pCursor + 1) % this.particleCap;
      const slot = this.pVel[i]!;
      slot.life = 0.5 + Math.random() * 0.5;
      slot.v.set((Math.random() - 0.5) * 2.2, 1 + Math.random() * 2.2, (Math.random() - 0.5) * 2.2);
      this.pPos[i * 3] = p.x; this.pPos[i * 3 + 1] = p.y; this.pPos[i * 3 + 2] = p.z;
    }
  }

  private buildToolViewmodels() {
    const wood = new THREE.MeshStandardMaterial({ map: this.propTex?.wood, color: 0xbfae9d, roughness: 0.85 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x9aa0a4, roughness: 0.3, metalness: 0.85 });
    const darkSteel = new THREE.MeshStandardMaterial({ color: 0x555b60, roughness: 0.45, metalness: 0.7 });
    const mk = (id: ToolId, build: (g: THREE.Group) => void) => {
      const g = new THREE.Group(); build(g);
      g.position.set(0.34, -0.34, -0.62); g.rotation.set(0.25, -0.15, 0.08);
      g.visible = false; this.camera.add(g); this.toolGroups.set(id, g);
    };
    mk("shovel", (g) => {
      const h = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.52, 8), wood); g.add(h);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.2, 0.02), steel); blade.position.y = -0.34; blade.rotation.x = 0.25; g.add(blade);
    });
    mk("pickaxe", (g) => {
      const h = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.55, 8), wood); g.add(h);
      const head = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 6, 12, Math.PI), steel);
      head.position.y = 0.27; head.rotation.z = Math.PI; g.add(head);
    });
    mk("brush", (g) => {
      const h = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.3, 8), wood); g.add(h);
      const br = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.09, 8), new THREE.MeshStandardMaterial({ color: 0xd8cf9f, roughness: 1 }));
      br.position.y = -0.19; g.add(br);
    });
    mk("hammer", (g) => {
      const h = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.36, 8), wood); g.add(h);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 0.06), darkSteel); head.position.y = 0.19; g.add(head);
      const chisel = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.12, 6), steel); chisel.position.set(0.14, 0.19, 0); chisel.rotation.z = -Math.PI / 2; g.add(chisel);
    });
    mk("drill", (g) => {
      const bodyM = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.16, 0.3), new THREE.MeshStandardMaterial({ color: 0xb3541e, roughness: 0.5 }));
      g.add(bodyM);
      const bit = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.22, 8), steel); bit.position.z = -0.25; bit.rotation.x = -Math.PI / 2; g.add(bit);
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.06), darkSteel); grip.position.set(0, -0.14, 0.06); g.add(grip);
    });
    this.showTool();
  }

  private showTool() {
    for (const [id, g] of this.toolGroups) g.visible = id === this.tool;
  }

  // ---------- input API (used by React for both desktop & touch) ----------
  selectTool(id: ToolId) {
    if (id === "drill" && !this.save.upgrades.includes("drill")) {
      this.onEvent({ type: "notice", text: "Power Drill is locked — buy it in Equipment (Shop) with catalog earnings." });
      this.audio.error(); return;
    }
    this.tool = id; this.showTool(); this.audio.ensure(); this.audio.click();
  }
  setMove(x: number, z: number, sprint: boolean) { this.moveX = x; this.moveZ = z; this.sprint = sprint; }
  look(dx: number, dy: number) {
    this.yaw -= dx * 0.0026;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * 0.0026, -1.45, 1.45);
  }
  jump() {
    if (Math.abs(this.feetY - this.groundAt(this.pos.x, this.pos.z)) < 0.05) { this.velY = 5.4; this.audio.jump(); }
  }
  toggleFlashlight() {
    this.flashlightOn = !this.flashlightOn;
    const lantern = this.save.upgrades.includes("lantern");
    this.spot.intensity = this.flashlightOn ? (lantern ? 260 : 120) : 0;
    this.spot.angle = lantern ? 0.8 : 0.55;
    this.audio.click();
  }
  setPrecision(on: boolean) { this.precision = on; }

  private onKeyDown = (e: KeyboardEvent) => {
    if (this.dialogueActive && !e.repeat && (e.code === "KeyE" || e.code === "Space")) { e.preventDefault(); this.onDialogueAdvance?.(); return; }
    if (e.repeat) return;
    this.keys.add(e.code);
    if (e.code === "Space") { e.preventDefault(); this.jump(); }
    if (e.code === "KeyF") this.toggleFlashlight();
    if (e.code === "KeyE") this.interact();
    const digit = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5"].indexOf(e.code);
    if (digit >= 0) this.selectTool(TOOLS[digit]!.id);
  };
  private onKeyUp = (e: KeyboardEvent) => { this.keys.delete(e.code); };

  // D1 fix 2 — body collision: true when the column at (x, z) is solid at
  // the player's feet row, mid-body row, or eye row. Rows are sampled from
  // feetY: feet row = cell just above the feet (feetY + 0.05, so standing
  // ON the surface at feetY = 0 samples above the grid, not the ground
  // voxel), then feetY + 0.85, and the eye row at feetY + 1.62.
  private columnBodyBlocked(x: number, z: number): boolean {
    for (const dy of [0.05, 0.85, 1.62]) {
      const idx = this.cellIndexAt(x, this.feetY + dy, z);
      if (idx >= 0 && this.solid[idx]) return true;
    }
    return false;
  }

  // ---------- QA dig mode helpers (used by App.tsx only under ?qa=dig) ----------
  qaFeetY(): number { return this.feetY; }
  qaGroundAt(): number { return this.groundAt(this.pos.x, this.pos.z); }
  qaDug(): number[] { return [...this.save.dug]; }
  qaSample(dig: number) {
    const eye = this.cellAt(this.camera.position.x, this.camera.position.y, this.camera.position.z);
    const eyeCellSolid = eye ? !!this.solid[voxelIndex(eye[0], eye[1], eye[2])] : false;
    const w = window as unknown as { __BG_QA__?: { errors?: string[] } };
    const round = (n: number) => Math.round(n * 10000) / 10000;
    return {
      dig,
      feetY: round(this.feetY),
      groundAt: round(this.groundAt(this.pos.x, this.pos.z)),
      eyeCell: eye,
      eyeCellSolid,
      cameraY: round(this.camera.position.y),
      chunksVisible: this.chunksVisCount,
      chunksTotal: this.chunkMeshes.length,
      drawCalls: this.renderer ? this.renderer.info.render.calls : 0,
      errors: [...(w.__BG_QA__?.errors ?? [])],
    };
  }
  qaCanvas(): HTMLCanvasElement | null { return this.renderer?.domElement ?? null; }

  // ---------- gameplay ----------
  private groundAt(x: number, z: number): number {
    const gx = Math.floor(x - X0), gz = Math.floor(z - Z0);
    if (gx < 0 || gx >= GRID_W || gz < 0 || gz >= GRID_D) return 0;
    for (let gy = 0; gy < GRID_H; gy++) {
      if (this.solid[voxelIndex(gx, gy, gz)]) return -gy;
    }
    return -GRID_H;
  }

  // Steep-down dig fallback helper: scan one column from the top for the
  // first solid cell whose top face is below the eye and within ray reach
  // (4.6 m of the eye). The hit point is the cell's top-face centre.
  private columnDigTarget(gx: number, gz: number): { idx: number; point: THREE.Vector3 } | null {
    const eye = this.camera.position;
    for (let gy = 0; gy < GRID_H; gy++) {
      const idx = voxelIndex(gx, gy, gz);
      if (!this.solid[idx]) continue;
      const topY = -gy; // voxel centre y is -gy - 0.5, so its top face is -gy
      if (topY >= eye.y) continue;
      const point = new THREE.Vector3(X0 + gx + 0.5, topY, Z0 + gz + 0.5);
      if (eye.distanceTo(point) > 4.6) return null; // deeper cells are only farther away
      return { idx, point };
    }
    return null;
  }

  private targetVoxel(): { idx: number; point: THREE.Vector3 } | null {
    this.raycaster.setFromCamera({ x: 0, y: 0 } as THREE.Vector2, this.camera);
    this.raycaster.far = 4.6;
    const targets: THREE.Object3D[] = [...this.chunkMeshes, this.fossilInst];
    const hits = this.raycaster.intersectObjects(targets, false);
    for (const hit of hits) {
      if (hit.object === this.fossilInst && hit.instanceId !== undefined) {
        const f = this.fossils[hit.instanceId];
        if (f) return { idx: voxelIndex(f.gx, f.gy, f.gz), point: hit.point };
        continue;
      }
      if (hit.face) {
        const n = hit.face.normal;
        const px = hit.point.x - n.x * 0.5, py = hit.point.y - n.y * 0.5, pz = hit.point.z - n.z * 0.5;
        const idx = this.cellIndexAt(px, py, pz);
        if (idx < 0) continue;
        if (this.solid[idx]) return { idx, point: hit.point };
      }
    }
    // Raycast missed entirely. When aiming steeply down, the ray can travel
    // along a cell-boundary plane and graze past the floor face's edge
    // (deterministically, once the voxel above is gone), so fall back to a
    // column scan: first the column the eye + forward aim points into, then
    // the column directly under the player. All other cases keep the pure
    // raycast result (null) unchanged.
    if (this.pitch <= -1.0) {
      const eye = this.camera.position;
      const fwd = this.fwdScratch;
      this.camera.getWorldDirection(fwd);
      const aimCell = this.cellAt(eye.x + fwd.x * 0.35, eye.y - 1, eye.z + fwd.z * 0.35);
      if (aimCell) {
        const t = this.columnDigTarget(aimCell[0], aimCell[2]);
        if (t) return t;
      }
      const underCell = this.cellAt(this.pos.x, eye.y - 1, this.pos.z);
      if (underCell && (!aimCell || underCell[0] !== aimCell[0] || underCell[2] !== aimCell[2])) {
        const t = this.columnDigTarget(underCell[0], underCell[2]);
        if (t) return t;
      }
    }
    return null;
  }

  private targetFossil(): FossilDef | null {
    const t = this.targetVoxel(); if (!t) return null;
    return this.fossilByVoxel.get(t.idx) ?? null;
  }

  private neighbors(idx: number): number[] {
    const gy = Math.floor(idx / (GRID_W * GRID_D)); const rem = idx - gy * GRID_W * GRID_D;
    const gz = Math.floor(rem / GRID_W); const gx = rem - gz * GRID_W;
    const out: number[] = [];
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const) {
      const nx = gx + dx, ny = gy + dy, nz = gz + dz;
      if (nx >= 0 && nx < GRID_W && ny >= 0 && ny < GRID_H && nz >= 0 && nz < GRID_D) out.push(voxelIndex(nx, ny, nz));
    }
    return out;
  }

  useToolOnce(now: number) {
    const def = TOOLS.find((t) => t.id === this.tool)!;
    const cooldown = this.precision ? def.cooldownMs * 1.35 : def.cooldownMs;
    if (now - this.lastHitAt < cooldown) return;
    const durability = this.save.durability[this.tool] ?? 100;
    if (durability <= 4) { this.onEvent({ type: "notice", text: `${def.name} is worn out — repair tools in the Equipment panel.` }); this.audio.error(); this.lastHitAt = now; return; }
    if (this.tool === "drill") {
      if (this.save.battery <= 2) { this.onEvent({ type: "notice", text: "Drill battery is flat — it recharges while you use hand tools." }); this.audio.error(); this.lastHitAt = now; return; }
      this.save.battery = Math.max(0, this.save.battery - 2.5);
    }
    const target = this.targetVoxel();
    this.swing = 1;
    if (!target) { this.lastHitAt = now; return; }
    this.lastHitAt = now;
    this.audio.ensure();
    const powerMul = (this.save.upgrades.includes("reinforced") ? 1.35 : 1) * (this.precision ? 0.55 : 1);
    const wearMul = this.save.upgrades.includes("reinforced") ? 0.5 : 1;
    this.save.durability[this.tool] = Math.max(0, durability - def.durabilityCost * wearMul);

    const hitFossil = this.fossilByVoxel.get(target.idx);
    const gy = Math.floor(target.idx / (GRID_W * GRID_D));
    const layer = layerForDepth(gy);

    // sound by tool & material (audio pack recipes; fossil contact = bone knock)
    R.initAudio();
    const material = MATERIAL_BY_DEPTH[gy] ?? "topsoil";
    const depthM = Math.max(0, -this.feetY);
    if (hitFossil) R.playDig("fossil", this.tool, { depth: depthM });
    else if (this.tool === "brush") R.playBrush({ onBone: false, depth: depthM });
    else if (this.tool === "drill") { R.drillStart(material); window.setTimeout(() => R.drillStop(), 190); }
    else R.playDig(material, this.tool, { depth: depthM, big: this.tool === "pickaxe" });
    this.spawnParticles(target.point, layer.color, this.tool === "brush" ? 4 : 12);

    const damageVoxel = (idx: number, power: number) => {
      if (!this.solid[idx]) return;
      const f = this.fossilByVoxel.get(idx);
      if (f) {
        // fossil-bearing voxel: brush/pneumatic exposes; heavy tools strip matrix but hurt the bone
        if (this.tool === "brush") return; // handled by fossil exposure path below
        this.hp[idx] = (this.hp[idx] ?? layer.hardness) - power * 0.7;
        if ((this.hp[idx] ?? 0) <= 0) this.removeVoxel(idx);
        return;
      }
      this.hp[idx] = (this.hp[idx] ?? layerForDepth(Math.floor(idx / (GRID_W * GRID_D))).hardness) - power;
      if ((this.hp[idx] ?? 0) <= 0) this.removeVoxel(idx);
      else this.save.voxelHp[String(idx)] = this.hp[idx]!;
    };

    if (hitFossil) {
      const st = this.save.fossils[hitFossil.id]!;
      const exposureGain = def.exposureGain * (this.tool === "brush" && this.save.upgrades.includes("pneumatic") ? 1.8 : 1) * (this.precision ? 1.5 : 1);
      const wasHidden = st.exposure <= 0.04;
      st.exposure = Math.min(1, st.exposure + exposureGain);
      // Pack rules: brush never damages; a fully cleaned bone (100% exposure)
      // locks its integrity; the first revealing strike deals half damage.
      let dmg = (TOOL_FOSSIL_FACTOR[this.tool] ?? 2) * hitFossil.fragility * (this.precision ? 0.5 : 1);
      if (st.exposure >= 1) dmg = 0;
      if (wasHidden) dmg *= 0.5;
      if (dmg > 0) {
        st.integrity = Math.max(5, st.integrity - dmg);
        if (st.integrity < 96) this.onEvent({ type: "damaged", fossil: hitFossil, integrity: Math.round(st.integrity) });
      }
      if (wasHidden && st.exposure > 0.04) {
        st.discovered = true;
        const rarity = hitFossil.rarity; const dM = Math.max(0, -this.feetY);
        window.setTimeout(() => R.playDiscoveryCue(rarity, dM), 500);
        this.onEvent({ type: "discovery", fossil: hitFossil, integrity: Math.round(st.integrity) });
      }
      if (this.tool !== "brush") damageVoxel(target.idx, def.power * powerMul);
      this.updateFossilVisual(hitFossil, st);
      this.onDirty();
      return;
    }

    damageVoxel(target.idx, def.power * powerMul);
    if (def.radius > 0) {
      for (const nIdx of this.neighbors(target.idx)) {
        const nf = this.fossilByVoxel.get(nIdx);
        if (nf) {
          const st = this.save.fossils[nf.id]!;
          if (st.exposure < 1) st.integrity = Math.max(5, st.integrity - (TOOL_FOSSIL_FACTOR[this.tool] ?? 2) * nf.fragility * 0.25);
          this.updateFossilVisual(nf, st);
          this.onEvent({ type: "damaged", fossil: nf, integrity: Math.round(st.integrity) });
        } else damageVoxel(nIdx, def.power * powerMul * 0.4);
      }
    }
    this.onDirty();
  }

  private removeVoxel(idx: number) {
    this.solid[idx] = 0;
    const mgy = Math.floor(idx / (GRID_W * GRID_D));
    if (mgy >= 2 && Math.random() < 0.035) {
      const table: Record<number, [string, number]> = { 2: ["Quartz cluster", 9], 3: ["Quartz cluster", 9], 4: ["Calcite vein", 12], 5: ["Calcite vein", 12], 6: ["Pyrite cubes", 15], 7: ["Pyrite cubes", 15], 8: ["Amber nodule", 22], 9: ["Amber nodule", 22], 10: ["Silica-permineralized wood", 30], 11: ["Silica-permineralized wood", 30] };
      const hit = table[mgy];
      if (hit) { this.save.money += hit[1]; this.onEvent({ type: "mineral", name: hit[0], layer: (LAYERS[Math.floor(mgy / 2)]?.name ?? ""), value: hit[1] }); }
    }
    delete this.save.voxelHp[String(idx)];
    if (!this.save.dug.includes(idx)) this.save.dug.push(idx);
    this.remeshAround(idx);
    this.occlusionDirty = true;
    // removing matrix around a fossil exposes it
    for (const nIdx of this.neighbors(idx)) {
      const f = this.fossilByVoxel.get(nIdx);
      if (f) {
        const st = this.save.fossils[f.id]!;
        if (!st.extracted) {
          const wasHidden = st.exposure <= 0.04;
          st.exposure = Math.min(1, st.exposure + 0.16);
          if (wasHidden) { st.discovered = true; const rr = f.rarity; const dd = Math.max(0, -this.feetY); window.setTimeout(() => R.playDiscoveryCue(rr, dd), 500); this.onEvent({ type: "discovery", fossil: f, integrity: Math.round(st.integrity) }); }
          this.updateFossilVisual(f, st);
        }
      }
      const self = this.fossilByVoxel.get(idx);
      if (self) {
        const st = this.save.fossils[self.id]!;
        st.exposure = Math.max(st.exposure, 0.55);
        this.updateFossilVisual(self, st);
      }
    }
  }

  interact() {
    this.audio.ensure();
    // camp first
    if (this.pos.distanceTo(CAMP_POS) < 3.4) { this.catalogAtCamp(); return; }
    const f = this.targetFossil();
    if (f) {
      const st = this.save.fossils[f.id]!;
      const idx = voxelIndex(f.gx, f.gy, f.gz);
      const ready = st.exposure >= 0.9 || (!this.solid[idx] && st.exposure >= 0.6);
      if (ready && !st.extracted) { this.extract(f); return; }
      if (!st.extracted) {
        this.onEvent({ type: "notice", text: `${f.bone} is only ${Math.round(st.exposure * 100)}% exposed — brush the matrix away (tool 3) before extracting.` });
        this.audio.error(); return;
      }
    }
    this.onEvent({ type: "notice", text: "Nothing to interact with here. Aim at an exposed fossil, or use the camp table to catalog your bag." });
  }

  private extract(f: FossilDef) {
    const st = this.save.fossils[f.id]!;
    st.extracted = true;
    const idx = voxelIndex(f.gx, f.gy, f.gz);
    if (this.solid[idx]) this.removeVoxel(idx);
    // Pack value rules: payout = value x (0.15 + 0.85 x integrity); research = rv x (0.4 + 0.6 x integrity)
    const value = Math.round(f.value * (0.15 + 0.85 * (st.integrity / 100)));
    const research = Math.round(f.research * (0.4 + 0.6 * (st.integrity / 100)));
    this.save.bag.push({
      fossilId: f.id, species: f.species, bone: f.bone, age: f.age, notes: f.notes,
      integrity: Math.round(st.integrity), value, research, depth: f.gy + 1, cataloged: false,
    });
    this.updateFossilVisual(f, st);
    this.audio.extract();
    this.onEvent({ type: "extracted", fossil: f, integrity: Math.round(st.integrity) });
    this.onDirty();
  }

  catalogAtCamp() {
    if (!this.save.bag.length) {
      this.onEvent({ type: "notice", text: "Your field bag is empty — extract a fossil first, then bring it here to catalog." });
      this.audio.error(); return;
    }
    let money = 0, research = 0;
    const beforeCounts: Record<string, number> = {};
    for (const c of this.save.collection) beforeCounts[c.species] = (beforeCounts[c.species] ?? 0) + 1;
    for (const item of this.save.bag) { money += item.value; research += item.research; item.cataloged = true; this.save.collection.push(item); }
    const count = this.save.bag.length;
    this.save.bag = [];
    // Set bonuses (pack): completing a species awards the set research
    // difference; a set at >=85 average integrity earns +25% of the species'
    // base-value midpoint as a museum-grade bonus.
    for (const meta of SPECIES_META) {
      const total = SPECIES_TOTALS[meta.name] ?? 0;
      const owned = this.save.collection.filter((c) => c.species === meta.name);
      if (total > 0 && owned.length >= total && (beforeCounts[meta.name] ?? 0) < total) {
        const boneResearchFull = this.fossils.filter((f) => f.species === meta.name).reduce((a, f) => a + f.research, 0);
        research += Math.max(0, meta.setResearch - boneResearchFull);
        const avgInt = owned.reduce((a, c) => a + c.integrity, 0) / owned.length;
        if (avgInt >= 85) money += Math.round(((meta.baseMin + meta.baseMax) / 2) * 0.25);
        this.onEvent({ type: "notice", text: `${meta.name} skeleton complete! Set bonus awarded${avgInt >= 85 ? " — museum-grade condition (+25%)" : ""}.` });
      }
    }
    this.save.money += money; this.save.research += research;
    this.audio.coin();
    this.onEvent({ type: "cataloged", count, money, research });
    this.onDirty();
  }

  buyUpgrade(id: string, cost: number): boolean {
    if (this.save.upgrades.includes(id) || this.save.money < cost) return false;
    this.save.money -= cost; this.save.upgrades.push(id);
    this.audio.coin(); this.onDirty(); return true;
  }
  repairAll(cost: number): boolean {
    if (this.save.money < cost) return false;
    this.save.money -= cost;
    for (const k of Object.keys(this.save.durability)) this.save.durability[k] = 100;
    this.audio.coin(); this.onDirty(); return true;
  }

  teleportToCamp() {
    this.pos.set(0, 0, -4.2); this.feetY = 0; this.velY = 0; this.yaw = Math.PI;
    this.occlusionDirty = true;
    this.onDirty();
  }
  teleportToPit() {
    // Snap to the CENTRE of the cell containing (0, 6): the raw point sits
    // exactly on the corner shared by four columns, which made a straight-
    // down dig ray travel along the cell-boundary plane and whiff.
    const gx = Math.floor(0 - X0), gz = Math.floor(6 - Z0);
    this.pos.set(X0 + gx + 0.5, 0, Z0 + gz + 0.5);
    this.feetY = this.groundAt(this.pos.x, this.pos.z); this.velY = 0; this.yaw = Math.PI;
    this.occlusionDirty = true;
  }

  syncPlayerToSave() {
    this.save.player = { x: this.pos.x, y: this.feetY + 1.62, z: this.pos.z, yaw: this.yaw, pitch: this.pitch };
  }

  // ---------- frame ----------
  private lastFrameStamp = 0;
  private frame(dt: number, t: number) {
    // Game clock (D1 fix 3): accumulate clamped dt. Dig timing below uses
    // this, never the raw rAF timestamp `t`.
    this.gameTimeMs += dt * 1000;
    // fps + frame time (measured on real elapsed time, not clamped dt)
    const realDt = this.lastFrameStamp ? (t - this.lastFrameStamp) / 1000 : dt;
    this.lastFrameStamp = t;
    const fps = 1 / Math.max(realDt, 0.0001);
    this.fpsAvg = this.fpsAvg * 0.95 + fps * 0.05;
    this.frameMsAvg = this.frameMsAvg * 0.95 + realDt * 1000 * 0.05;

    // Dynamic resolution (Auto only): scale UP toward the cap when there is
    // sustained headroom, down when frame rate demands it.
    if (this.save.quality === "auto") {
      this.scalerTimer += dt;
      if (this.scalerTimer > 0.6) {
        this.scalerTimer = 0;
        if (this.fpsAvg > 57 && this.prCurrent < this.prCap) {
          this.prCurrent = Math.min(this.prCap, this.prCurrent + 0.15);
          this.renderer.setPixelRatio(this.prCurrent);
          this.syncComposerSize();
        } else if (this.fpsAvg < 45 && this.prCurrent > 0.7) {
          this.prCurrent = Math.max(0.7, this.prCurrent - 0.15);
          this.renderer.setPixelRatio(this.prCurrent);
          this.syncComposerSize();
        }
      }
    }

    // keyboard movement
    let kx = 0, kz = 0;
    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) kz -= 1;
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) kz += 1;
    if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) kx -= 1;
    if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) kx += 1;
    const kbSprint = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight");
    const ix = kx + this.moveX, iz = kz + this.moveZ;
    const len = Math.hypot(ix, iz) || 1;
    const speed = (this.sprint || kbSprint) ? 7.2 : 4.3;
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const fwdX = -sin, fwdZ = -cos;
    const rightX = cos, rightZ = -sin;
    const mx = (rightX * (ix / len) + fwdX * (-iz / len)) * speed * dt;
    const mz = (rightZ * (ix / len) + fwdZ * (-iz / len)) * speed * dt;
    if (ix !== 0 || iz !== 0) {
      const nx = THREE.MathUtils.clamp(this.pos.x + mx, -34, 34);
      const nz = THREE.MathUtils.clamp(this.pos.z + mz, -16, 40);
      const curGround = this.groundAt(this.pos.x, this.pos.z);
      // Step-up rule AND body collision (D1 fix 2): the step-up rule alone
      // let the player walk INTO an undug neighbour column while standing
      // in a 1-deep hole (destination ground 0 <= -1 + 1.25), putting the
      // body inside solid voxels with no collision check.
      if ((this.groundAt(nx, this.pos.z) <= curGround + 1.25 || this.feetY > curGround + 0.4) && !this.columnBodyBlocked(nx, this.pos.z)) this.pos.x = nx;
      if ((this.groundAt(this.pos.x, nz) <= curGround + 1.25 || this.feetY > curGround + 0.4) && !this.columnBodyBlocked(this.pos.x, nz)) this.pos.z = nz;
      this.bobT += dt * speed * 1.6;
    }
    // gravity / ground follow — digging the block under you settles you
    // down into the hole one level at a time, never through the world.
    const ground = this.groundAt(this.pos.x, this.pos.z);
    this.velY = Math.max(this.velY - 16 * dt, -18);
    this.feetY += this.velY * dt;
    if (this.feetY <= ground) { this.feetY = ground; this.velY = 0; }
    const bob = (ix !== 0 || iz !== 0) && Math.abs(this.feetY - ground) < 0.1 ? Math.sin(this.bobT * 2) * 0.035 : 0;
    // North star (DESIGN-NORTH-STAR.md pillar 1): NO screen shake — the
    // camera stays steady; tool effort reads through sound, dust and the
    // swing animation, never through a juddering frame.
    this.camera.position.set(this.pos.x, this.feetY + 1.62 + bob, this.pos.z);
    this.camera.rotation.order = "YXZ";
    this.camera.rotation.y = this.yaw; this.camera.rotation.x = this.pitch; this.camera.rotation.z = 0;
    // Failsafe: never render a frame from inside solid rock.
    this.enforceCameraClear();

    // occlusion: recompute when the player crosses a cell or the world edits
    const cellKey = this.cellIndexAt(this.camera.position.x, this.camera.position.y, this.camera.position.z);
    if (cellKey !== this.lastCellKey) { this.lastCellKey = cellKey; this.occlusionDirty = true; }
    if (this.occlusionDirty) this.recomputeOcclusion();

    // hold-to-dig — on the GAME clock (D1 fix 3), so at low mobile fps
    // the dig rate can no longer run ~2x the physics settle rate.
    if (this.usingTool) this.useToolOnce(this.gameTimeMs);
    if (this.usingTool) {
      // D1 fix 4 — post-dig settle + clear: the dig resolves AFTER the
      // camera was set for this frame, so without this the frame would
      // render with the floor already removed but the player not yet
      // settled (and possibly the eye inside the newly-exposed column).
      // Re-run the ground clamp for the player's column, then the camera
      // position + failsafe, before anything renders.
      const g2 = this.groundAt(this.pos.x, this.pos.z);
      if (this.feetY <= g2) { this.feetY = g2; this.velY = 0; }
      this.camera.position.set(this.pos.x, this.feetY + 1.62 + bob, this.pos.z);
      this.camera.rotation.order = "YXZ";
      this.camera.rotation.y = this.yaw; this.camera.rotation.x = this.pitch; this.camera.rotation.z = 0;
      this.enforceCameraClear();
      const cellKey2 = this.cellIndexAt(this.camera.position.x, this.camera.position.y, this.camera.position.z);
      if (cellKey2 !== this.lastCellKey) { this.lastCellKey = cellKey2; this.occlusionDirty = true; }
      if (this.occlusionDirty) this.recomputeOcclusion();
    }
    // ambience: surface wind vs underground (audio pack), switched by depth
    const ambMode = this.feetY < -0.6 ? "underground" : "surface";
    if (ambMode !== this.ambMode) { this.ambMode = ambMode; R.initAudio(); R.startAmbience(ambMode, Math.max(0, -this.feetY)); }
    // lighting & atmosphere: depth blend, sky/sun follow, dust motes
    this.updateAtmosphere(dt);
    // drill battery regen while idle
    if (this.tool !== "drill" && this.save.battery < 100) this.save.battery = Math.min(100, this.save.battery + dt * 2.5);
    // tool swing animation
    this.swing = Math.max(0, this.swing - dt * 5);
    const tg = this.toolGroups.get(this.tool);
    if (tg) {
      const s = Math.sin(this.swing * Math.PI);
      tg.rotation.x = 0.25 - s * 0.7;
      tg.position.z = -0.62 + s * 0.12;
      if (this.tool === "drill" && this.usingTool) tg.position.x = 0.34 + (Math.random() - 0.5) * 0.008;
    }
    // particles
    let anyP = false;
    for (let i = 0; i < 300; i++) {
      const slot = this.pVel[i]!;
      if (slot.life <= 0) continue;
      anyP = true; slot.life -= dt;
      slot.v.y -= 6.5 * dt;
      this.pPos[i * 3] = (this.pPos[i * 3] ?? 0) + slot.v.x * dt;
      this.pPos[i * 3 + 1] = (this.pPos[i * 3 + 1] ?? 0) + slot.v.y * dt;
      this.pPos[i * 3 + 2] = (this.pPos[i * 3 + 2] ?? 0) + slot.v.z * dt;
      if (slot.life <= 0) this.pPos[i * 3 + 1] = -999;
    }
    if (anyP) this.pGeo.attributes.position!.needsUpdate = true;

    this.renderFrame();
    const info = this.renderer.info.render;
    // Mutate the preallocated stats object — no per-frame object creation
    // (PERFORMANCE-DOCTRINE pillar 3). Consumers read fields, not identity.
    this.statsObj.calls = info.calls;
    this.statsObj.tris = info.triangles;
    this.statsObj.frameMs = Math.round(this.frameMsAvg * 10) / 10;
    this.statsObj.chunksVis = this.chunksVisCount;
    this.statsObj.chunksTotal = this.chunkMeshes.length;
    this.stats = this.statsObj;

    // HUD push ~8/s
    this.hudTimer += dt;
    if (this.hudTimer > 0.12) {
      this.hudTimer = 0;
      const depthHere = Math.max(0, -this.feetY);
      const tf = this.targetFossil();
      let targetFossil: HudState["targetFossil"] = null;
      if (tf) {
        const st = this.save.fossils[tf.id]!;
        const idx = voxelIndex(tf.gx, tf.gy, tf.gz);
        if (!st.extracted && st.discovered) {
          targetFossil = { species: tf.species, bone: tf.bone, exposure: st.exposure, integrity: st.integrity, ready: st.exposure >= 0.9 || (!this.solid[idx] && st.exposure >= 0.6) };
        }
      }
      const nearCamp = this.pos.distanceTo(CAMP_POS) < 3.4;
      let prompt: string | null = null;
      if (targetFossil?.ready) prompt = this.isTouch ? "Tap INTERACT to extract" : "Press E to extract";
      else if (nearCamp && this.save.bag.length) prompt = this.isTouch ? "Tap INTERACT to catalog your bag" : "Press E to catalog your bag at the research table";
      else if (nearCamp) prompt = "Research table — bring extracted fossils here to catalog them";
      else if (targetFossil) prompt = `Brush to expose — ${Math.round(targetFossil.exposure * 100)}% exposed`;
      this.onHud({
        depth: depthHere,
        layerName: LAYERS[Math.min(LAYERS.length - 1, Math.floor(Math.max(0, -this.feetY) / 2))]!.name,
        tool: this.tool, durability: Math.round(this.save.durability[this.tool] ?? 100),
        battery: Math.round(this.save.battery),
        prompt, targetFossil, nearCamp,
        flashlight: this.flashlightOn, fps: Math.round(this.fpsAvg),
        digging: this.usingTool, stats: this.stats,
      });
    }
  }
}
