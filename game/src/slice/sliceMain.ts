// BREAKING GROUND — Hell Creek vertical slice (?slice=1).
// A separate scene from the cube game: kit density-field terrain, the
// bounded fine grid over the bone bed, per-bone SDF fields, and the full
// loop — prospect float -> map the grid -> excavate -> jacket -> publish.
// The default game (no ?slice=1) never loads this module.
import * as THREE from "three";
import { MENTOR_BEATS, FIELD_NOTES, type MentorBeat } from "../game/education";
import { voice } from "../game/voice";
import { buildBoneTextures } from "../game/textures";
import { createTerrainMaterial } from "./kit/terrainMaterial";
import { setupLighting } from "./kit/lighting";
import { exportSave } from "./kit/save";
import type { ToolSpec } from "./kit/boneField";
import { buildStrataTextures, surfaceHeight, rng } from "./strata";
import { HELL_CREEK, jacketBlocker } from "./round2/site";
import { buildCoarseVolume as buildSiteVolume, contactHeights, stratumAt } from "./round2/strata";
import {
  SaveStore, SaveError, encodeSave,
  type SaveData as SaveDataV2, type BoneSave,
} from "./round2/save2";
import { Telemetry, idbQueue } from "./round2/telemetry";
import { mount as gateMount } from "./round2/gate";
import { TREX_PARTIAL, buildBone, primeBoneSdfs, type SliceBone } from "./bones";
import { SliceSite } from "./site";
import {
  type BoneWork, newBoneWork, brushTick, consolidantTick, plasterTick,
  measureTrench, measureUndercut, advanceStage, applyFlip, consolidantCoverage,
} from "./jacket";
import { SliceHud, type JournalState, type RibbonStep } from "./hud";
import { PrepLab, newPrepState, type PrepState } from "./prepLab";
import { Museum, type MountedSpecimen } from "./museum";
import { STORY_BEATS, STORY_FIELD_NOTES, CATALOG_ENTRY } from "./story";
import * as sfx from "./audio/sfx";
import {
  playPose, initCharacters, setCharacterPlace, setActiveBone, setMuseumTarget,
  setFPTool, updateCharacters, releaseCutscenePoses, characterStats,
  poseLiftAtField, whenPlayerReady, stagePlayerClip, playerClipNames,
} from "./characters";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { createGradePass } from "../game/postGrade";

interface SliceExtras {
  float: number[];
  mapped: boolean;
  reputation: number;
  publications: string[];
  fired: string[];
  guess: string | null;
  work: Record<string, {
    brushed: number[]; painted: number[]; crackFound: boolean;
    crackSkipped: boolean; jacket: number; flipLoss: number; shed: boolean;
    stabilized?: number[];
  }>;
  // finish-pass additions (all optional: pre-finish saves lack them)
  prep?: Record<string, {
    cover: number[]; jacketOpened: boolean; jacketWork: number;
    pieced: boolean; prepped: boolean;
  }>;
  fieldCondition?: Record<string, number>;
  mounted?: string[];
  funding?: number;
  fundingAwarded?: boolean;
  milestones?: string[];
  /** round-2 gate publication ids already granted (round2/gate.ts) */
  gatePublications?: string[];
}

interface QaBag {
  ready: boolean; errors: string[]; shots: Record<string, string>;
  state: Record<string, unknown>; verdict?: string; fpsAvg?: number; renderer?: string;
  qa?: Record<string, unknown>;
  hooks?: Record<string, (...args: never[]) => unknown>;
}

type Place = "field" | "lab" | "museum";

const BEATS = new Map<string, MentorBeat>(
  Object.values(MENTOR_BEATS).map((b) => [b.trigger, b]),
);

const TOOL_SPECS: Record<string, { spec: ToolSpec; force: number }> = {
  shovel: { spec: { radius: 0.3, aggression: 0.9, penetration: 0.012 }, force: 1.0 },
  pick: { spec: { radius: 0.17, aggression: 1.5, penetration: 0.004 }, force: 0.95 },
  trowel: { spec: { radius: 0.1, aggression: 0.55, penetration: 0.002 }, force: 0.7 },
  brush: { spec: { radius: 0.075, aggression: 0, penetration: 0.001 }, force: 0.12 },
};

const BONE_TINT_CLEAN = new THREE.Color(0xffffff);
const BONE_TINT_STAIN = new THREE.Color(0x8a6a4e);

export function bootSlice(rootEl: HTMLElement): void {
  const bag: QaBag = { ready: false, errors: [], shots: {}, state: {} };
  const w = window as unknown as { __BG_SLICE__?: QaBag };
  w.__BG_SLICE__ = bag;
  window.addEventListener("error", (e) => bag.errors.push(String(e.message)));
  const qaMode = new URLSearchParams(location.search).get("qa");
  const qaSlice = qaMode === "slice";

  const hud = new SliceHud(rootEl, {
    onTool: (id) => setTool(id),
    onAdvance: () => advanceDialogue(),
    onJournal: (open) => setJournal(open),
    onHelp: (open) => setHelp(open),
    onExport: () => doExport(),
    onImportFile: (f) => {
      void saveStore.import(f, HELL_CREEK.id).then(({ isCurrentSite }) => {
        tel.log("save_import", { success: true, error_code: null });
        if (isCurrentSite) location.reload();
        else bag.errors.push("Imported save belongs to a different site; the current dig was not touched.");
      }).catch((e) => {
        bag.errors.push(String(e));
        tel.log("save_import", { success: false, error_code: e instanceof SaveError ? e.code : "error" });
      });
    },
    onSelectBone: (id) => { selectedBoneId = id; refreshJournal(); },
    onSkipCrack: () => skipCrack(),
    onFlip: () => { if (selectedBoneId) doFlip(selectedBoneId); },
    onMap: () => layGrid(),
    onTravel: (p) => setPlace(p),
    onWorkToggle: () => { workToggle = !workToggle; hud.setWorkState(workToggle); initAudioOnce(); },
    onMissed: (id) => showMissed(id),
    onHighlight: () => toggleHighlight(),
  });

  // ---------- renderer / scene ----------
  const bootT0 = performance.now();
  const coarsePointer = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  // DPR: 1.25 cap on touch devices (consults + UI research), 2 on desktop.
  renderer.setPixelRatio(Math.min(devicePixelRatio, coarsePointer ? 1.25 : 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.domElement.style.cssText = "position:absolute;inset:0;display:block;";
  rootEl.appendChild(renderer.domElement);
  try {
    const gl = renderer.getContext();
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    bag.renderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : "unknown";
  } catch { /* keep default */ }
  const softwareGL = /swiftshader|software|llvmpipe/i.test(bag.renderer ?? "");

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xdcc39f, 34, 110);
  const camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.05, 300);
  scene.add(camera);

  // ---------- cinematic post chain (visual-overhaul) ----------
  // RenderPass -> UnrealBloomPass -> warm grade -> OutputPass (tone
  // mapping from the renderer: the kit's AgX). Gated OFF on software GL
  // (the post-chain note's rule) unless ?post=1 forces it for proof.
  // The kit terrain material is untouched — the chain is renderer-side.
  const forcePost = new URLSearchParams(location.search).get("post") === "1";
  let composer: EffectComposer | null = null;
  let renderPass: RenderPass | null = null;
  if (!softwareGL || forcePost) {
    try {
      composer = new EffectComposer(renderer);
      renderPass = new RenderPass(scene, camera);
      composer.addPass(renderPass);
      composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.32, 0.55, 0.8));
      composer.addPass(createGradePass().pass);
      composer.addPass(new OutputPass());
    } catch { composer = null; renderPass = null; }
  }
  bag.state = { ...bag.state, postChain: composer ? "on" : "off", softwareGL };

  // sky dome (gradient + sun glow, the main game's proven pattern)
  {
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        uHorizon: { value: new THREE.Color(0xe8c9a0) },
        uZenith: { value: new THREE.Color(0x7fb0d8) },
        uSunDir: { value: new THREE.Vector3(8, 12, 5).normalize() },
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform vec3 uHorizon; uniform vec3 uZenith; uniform vec3 uSunDir; varying vec3 vDir;
        void main(){
          vec3 dir = normalize(vDir);
          float t = pow(clamp(dir.y, 0.0, 1.0), 0.55);
          vec3 col = mix(uHorizon, uZenith, t);
          col = mix(col, uHorizon * 0.82, smoothstep(0.0, -0.3, dir.y));
          float s = clamp(dot(dir, uSunDir), 0.0, 1.0);
          col += vec3(1.0, 0.8, 0.5) * (pow(s, 160.0) * 0.85 + pow(s, 6.0) * 0.16);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(240, 32, 16), mat);
    dome.renderOrder = -1;
    dome.frustumCulled = false;
    scene.add(dome);
  }

  // ---------- mutable run state ----------
  let site: SliceSite;
  let bones: SliceBone[] = [];
  const works = new Map<string, BoneWork>();
  const boneVisuals = new Map<string, { mesh: THREE.Mesh; shell: THREE.Mesh; mat: THREE.MeshStandardMaterial }>();
  let tool = "shovel";
  let usingTool = false;
  let selectedBoneId: string | null = null;
  let mapped = false;
  let reputation = 0;
  let publications: string[] = [];
  let notebook: string[] = [];
  const fired = new Set<string>();
  let guess: string | null = null;
  let guessAsked = false;
  const floatState = { found: new Set<number>(), meshes: [] as THREE.Mesh[] };
  let gridLines: THREE.LineSegments | null = null;
  let preparedFile: File | null = null;
  let saveDirty = false;
  let firstJacketFired = false;

  // ---------- finish-pass state: places, prep, museum, story ----------
  let place: Place = "field";
  let activeScene: THREE.Scene = scene;
  let prepLab: PrepLab | null = null;
  let museum: Museum | null = null;
  const preps = new Map<string, PrepState>();
  const fieldCondition = new Map<string, number>();
  const mountedIds: string[] = [];
  let funding = 0;
  let fundingAwarded = false;
  const milestones = new Set<string>();
  let booted = false;
  let labBoneId: string | null = null;
  let workToggle = false;
  let scribeActive = false;
  let lastStepPos = new THREE.Vector3(-11.5, 0, 3.2);
  let pulseBoneId: string | null = null;
  let pulseUntil = 0;
  let pulseAllUntil = 0;
  let highlightLab = false;

  /** "Show remaining" — a first-class help, not a debug tool: in the
   *  lab it lights the uncleaned matrix; in the field it pulses every
   *  bone still in the ground. */
  function toggleHighlight(): void {
    if (place === "lab" && prepLab) {
      highlightLab = !highlightLab;
      prepLab.setHighlight(highlightLab);
      hud.setPrompt(highlightLab ? "Remaining matrix is lit. Press H again to clear it." : null, "◎");
      if (highlightLab) setTimeout(() => hud.setPrompt(null), 3000);
    } else if (place === "field") {
      pulseAllUntil = performance.now() + 6000;
      hud.setPrompt("Every bone still in the ground is pulsing. Press J for the checklist.", "◎");
      setTimeout(() => hud.setPrompt(null), 3000);
    }
  }
  // saved field viewpoint, restored when returning to the quarry
  const fieldPlayer = { pos: new THREE.Vector3(-11.5, 0, 3.2), yaw: -Math.PI / 2 + 0.35, pitch: -0.06 };

  // ---------- round-2: save store + protocol telemetry ----------
  // Save schema v2 (round2/save2.ts): namespaced store; the v1 key
  // 'bg-save' is migrated in place by SaveStore.load and left untouched.
  const saveStore = new SaveStore("bg-slice");
  // Publication ids issued by the museum gate (round2/gate.ts), persisted
  // in the save extras so a publication is never granted twice.
  const gatePublications: string[] = [];
  // Telemetry (round2/telemetry.ts). PILOT DECISION: the collector URL
  // stays unset — this one constant is the only place it will ever be
  // configured. With no URL, events queue in IndexedDB (store
  // 'bg-telemetry') and are never posted or beaconed; the manual export
  // is bag.hooks.exportTelemetry (QA bag) / the journal export below.
  const TELEMETRY_COLLECTOR_URL = "";
  const tel = new Telemetry({
    url: TELEMETRY_COLLECTOR_URL,
    participant: "pilot",
    build: "finish-slice-complete",
    version: "slate",
    consent: true,
    device: {
      device_class: coarsePointer ? "phone" : "desktop",
      screen: `${innerWidth}x${innerHeight}`,
      input: coarsePointer ? "touch" : "mouse+keys",
    },
    // no collector configured: never ack, never beacon — the queue is
    // the record until someone exports it by hand
    ...(TELEMETRY_COLLECTOR_URL ? {} : {
      post: async () => false,
      beacon: () => false,
    }),
  });
  tel.attach();
  tel.probe = () => ({
    cell: place, tool,
    input_active: usingTool || workToggle,
    visible: document.visibilityState === "visible",
  });
  tel.onSoftTimeUp = () => {
    hud.setPrompt("Twenty minutes in — a good place to pause. The dig saves itself as you go.", "◷");
    setTimeout(() => hud.setPrompt(null), 6000);
  };
  bag.hooks = {
    ...(bag.hooks ?? {}),
    exportTelemetry: async () => {
      const all = await idbQueue().all();
      const body = JSON.stringify(all.map(([, e]) => e));
      const file = new File([body], `breaking-ground-telemetry-${new Date().toISOString().slice(0, 10)}.json`, { type: "application/json" });
      exportSave(file);
      return all.length;
    },
  };

  // subtle CSS vignette (the post chain's vignette lives here, as in the
  // main game — no vignette shader in the grade pass)
  {
    const v = document.createElement("div");
    v.style.cssText = "position:absolute;inset:0;pointer-events:none;z-index:4;background:radial-gradient(ellipse at center, transparent 62%, rgba(10,6,3,.38) 100%);";
    rootEl.appendChild(v);
  }

  // player
  const player = {
    pos: new THREE.Vector3(-11.5, 0, 3.2), // feet
    yaw: -Math.PI / 2 + 0.35, pitch: -0.06,
    keys: new Set<string>(),
  };
  player.pos.y = surfaceHeight(player.pos.x, player.pos.z);

  // dialogue — voiced beats (education pack) and story beats (ChatGPT
  // consult) share Marlowe's codec panel and one queue: never two
  // teaching channels at once (UI research §3). Every line is hers;
  // the panel is a radio call (portrait + frequency + voice), never a
  // figure in the scene — she was retired as a 3D character on
  // 2026-12-23 (see codec/CodecCall.ts).
  type AnyBeat = { trigger: string; title: string; lines: string[]; learned: string };
  const STORY = new Map<string, AnyBeat>(STORY_BEATS.map((b) => [b.trigger, b]));
  let activeBeat: { beat: AnyBeat; line: number } | null = null;
  const beatQueue: AnyBeat[] = [];
  function startBeat(beat: AnyBeat): void {
    activeBeat = { beat, line: 0 };
    if (BEATS.has(beat.trigger)) voice.play(beat.trigger);
    document.exitPointerLock?.();
    hud.showDialogue(`Dr. June Marlowe — ${beat.title}`, beat.lines[0]!, null);
  }
  function offerBeat(beat: AnyBeat | undefined): void {
    if (!beat) return;
    // never compete with a playing cutscene either — queue behind it
    if (activeBeat || cine) { beatQueue.push(beat); return; }
    startBeat(beat);
  }
  function fireBeat(trigger: string): void {
    if (fired.has(trigger)) return;
    const beat = BEATS.get(trigger);
    if (!beat) return;
    fired.add(trigger);
    tel.log("marlowe_line", { line_id: trigger, interrupted: false });
    offerBeat(beat);
  }
  let lastTooFastAt = -Infinity;
  function fireStory(trigger: string, repeatable = false): void {
    const beat = STORY.get(trigger);
    if (!beat) return;
    if (!repeatable) {
      if (fired.has(trigger)) return;
      fired.add(trigger);
    }
    tel.log("marlowe_line", { line_id: trigger, interrupted: false });
    offerBeat(beat);
  }
  function advanceDialogue(): void {
    if (cine) { cineAdvance(); return; }
    if (!activeBeat) return;
    const { beat } = activeBeat;
    activeBeat.line++;
    if (activeBeat.line >= beat.lines.length) {
      activeBeat = null;
      voice.stop();
      hud.hideDialogue();
      const next = beatQueue.shift();
      if (next) startBeat(next);
      return;
    }
    const last = activeBeat.line === beat.lines.length - 1;
    hud.showDialogue(
      `Dr. June Marlowe — ${beat.title}`,
      beat.lines[activeBeat.line]!,
      last ? beat.learned || null : null,
    );
  }

  /** Story field-note milestone: writes the verbatim notebook entry once. */
  function milestone(id: string): void {
    if (milestones.has(id)) return;
    milestones.add(id);
    saveDirty = true;
    refreshJournal();
  }

  // ---------- cutscenes: in-engine cinematic moments ----------
  // The first time a big moment happens, the camera takes over briefly:
  // slow drifts (no quick cuts, no zooms) while Marlowe's lines — the
  // story beats, verbatim — play over the codec panel. The advance
  // input (E / Space / click) steps lines; holding it skips the scene.
  // Input is locked only during the scene. Triggers persist in the
  // save's fired set, so a returning player never re-watches: later
  // occurrences fall back to the plain codec call (the short in-world
  // version).
  // Disabled under ?qa= so staged runs stay deterministic.
  interface CineSeg {
    from: THREE.Vector3; to: THREE.Vector3;
    lookFrom: THREE.Vector3; lookTo: THREE.Vector3;
    lines: string[]; learned?: string;
    onStart?: () => void;
  }
  interface Cine {
    segs: CineSeg[]; seg: number; line: number; segT: number; lineT: number;
    onDone?: () => void;
  }
  let cine: Cine | null = null;
  let advanceHeldAt = 0;
  let lastKey = "";
  function lineDuration(text: string): number {
    return Math.min(7, Math.max(3, 2.2 + text.length * 0.045));
  }
  function segDuration(seg: CineSeg): number {
    return seg.lines.reduce((s, l) => s + lineDuration(l), 0);
  }
  function cineShowLine(): void {
    if (!cine) return;
    const seg = cine.segs[cine.seg]!;
    const last = cine.seg === cine.segs.length - 1 && cine.line === seg.lines.length - 1;
    hud.showDialogue("Dr. June Marlowe", seg.lines[cine.line]!, last ? (seg.learned ?? null) : null);
  }
  let cineId = "";
  let cineT0 = 0;
  let cinePlannedS = 0;
  function startCutscene(id: string, segs: CineSeg[], onDone?: () => void): boolean {
    if (qaMode || cine || activeBeat || !segs.length) return false;
    if (fired.has(id)) return false;
    fired.add(id);
    saveDirty = true;
    document.exitPointerLock?.();
    cine = { segs, seg: 0, line: 0, segT: 0, lineT: 0, onDone };
    cineId = id;
    cineT0 = performance.now();
    cinePlannedS = segs.reduce((s, seg) => s + segDuration(seg), 0);
    tel.log("cutscene_start", { id });
    tel.setPaused(true);
    segs[0]!.onStart?.();
    cineShowLine();
    return true;
  }
  function endCutscene(): void {
    if (!cine) return;
    const done = cine.onDone;
    const watchedS = (performance.now() - cineT0) / 1000;
    tel.log("cutscene_end", { id: cineId, skipped: watchedS < cinePlannedS - 0.5, seconds_watched: Math.round(watchedS * 10) / 10 });
    tel.setPaused(false);
    cine = null;
    releaseCutscenePoses();
    voice.stop();
    hud.hideDialogue();
    done?.();
    // beats that queued behind the scene play now, in order
    if (!activeBeat && beatQueue.length) startBeat(beatQueue.shift()!);
  }
  /** Advance one line; returns true when a cutscene consumed the input. */
  function cineAdvance(): boolean {
    if (!cine) return false;
    const seg = cine.segs[cine.seg]!;
    cine.line++;
    cine.lineT = 0;
    if (cine.line >= seg.lines.length) {
      cine.seg++;
      cine.line = 0;
      cine.segT = 0;
      if (cine.seg >= cine.segs.length) { endCutscene(); return true; }
      cine.segs[cine.seg]!.onStart?.();
    }
    cineShowLine();
    return true;
  }
  function cineUpdate(dt: number): void {
    if (!cine) return;
    if (advanceHeldAt && performance.now() - advanceHeldAt > 800) { endCutscene(); return; }
    cine.segT += dt;
    cine.lineT += dt;
    const seg = cine.segs[cine.seg]!;
    const line = seg.lines[cine.line]!;
    if (cine.lineT >= lineDuration(line)) { cineAdvance(); if (!cine) return; }
    const cur = cine.segs[cine.seg]!;
    const a = Math.min(1, cine.segT / Math.max(0.001, segDuration(cur)));
    const s = a * a * (3 - 2 * a); // smoothstep — a drift, never a cut
    camera.position.lerpVectors(cur.from, cur.to, s);
    const look = new THREE.Vector3().lerpVectors(cur.lookFrom, cur.lookTo, s);
    camera.lookAt(look);
  }
  const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

  /** Split a beat's lines across two segments; returns false (and the
   *  caller falls back to the plain dialogue strip) when the scene
   *  cannot play. On success the beat's own trigger is marked fired so
   *  the strip version never repeats the same lines. */
  function playTwoShot(id: string, beat: AnyBeat | undefined,
    a: Omit<CineSeg, "lines" | "learned">, b: Omit<CineSeg, "lines" | "learned">): boolean {
    if (!beat) return false;
    const half = Math.max(1, Math.ceil(beat.lines.length / 2));
    const ok = startCutscene(id, [
      { ...a, lines: beat.lines.slice(0, half) },
      { ...b, lines: beat.lines.slice(half), learned: beat.learned },
    ]);
    if (ok) fired.add(beat.trigger);
    return ok;
  }
  function playOneShot(id: string, beat: AnyBeat | undefined,
    seg: Omit<CineSeg, "lines" | "learned">): boolean {
    if (!beat) return false;
    const ok = startCutscene(id, [{ ...seg, lines: beat.lines, learned: beat.learned }]);
    if (ok) fired.add(beat.trigger);
    return ok;
  }

  // 1 — opening arrival at the quarry (voiced welcome lines)
  function startOpening(): boolean {
    const beat = BEATS.get("welcome");
    if (!beat) return false;
    const c = works.get("trex-neck-vertebra")?.bone.centre ?? V3(5, 4.4, 0);
    const ok = playTwoShot("cine:opening", beat,
      { from: V3(-14.5, surfaceYAt(-14.5, 7.5) + 2.8, 7.5), to: V3(-9.5, surfaceYAt(-9.5, 4) + 2.1, 4),
        lookFrom: V3(2, 4.6, 0), lookTo: c.clone().add(V3(0, 0.3, 0)) },
      { from: V3(1.5, 6.4, 3.6), to: V3(4.6, 5.4, 1.6),
        lookFrom: c.clone(), lookTo: c.clone().add(V3(0.4, 0, 0.3)) });
    if (ok) { fired.add("welcome"); voice.play("welcome"); }
    return ok;
  }
  // 2 — first float find (introduces prospecting)
  function startFloatCutscene(chip: THREE.Object3D): boolean {
    const p = chip.position;
    return playOneShot("cine:float", STORY.get("story:first_float"),
      { from: p.clone().add(V3(0.9, 1.15, 0.9)), to: p.clone().add(V3(0.5, 0.62, 0.5)),
        lookFrom: p.clone(), lookTo: p.clone() });
  }
  // 3 — grid laying (introduces mapping; short)
  function startGridCutscene(): boolean {
    const c = works.get("trex-neck-vertebra")?.bone.centre ?? V3(5, 4.4, 0);
    return playOneShot("cine:grid", STORY.get("story:grid"),
      { from: c.clone().add(V3(-4.5, 5.0, 4.5)), to: c.clone().add(V3(3.5, 6.5, -3.5)),
        lookFrom: c.clone(), lookTo: c.clone() });
  }
  // 4 — first bone contact (introduces careful digging)
  function startContactCutscene(wk: BoneWork, tip: THREE.Vector3): boolean {
    const c = wk.bone.centre;
    return playOneShot("cine:contact", STORY.get("story:first_contact"),
      { from: c.clone().add(V3(1.15, 0.6, 1.05)), to: c.clone().add(V3(0.8, 0.42, 0.72)),
        lookFrom: tip.clone(), lookTo: tip.clone() });
  }
  // 5 — the flip (jacketing payoff; the lift itself happens mid-scene)
  function startFlipCutscene(wk: BoneWork): boolean {
    const c = wk.bone.centre;
    const beat = STORY.get("story:flip");
    if (!beat) return false;
    const half = Math.max(1, Math.ceil(beat.lines.length / 2));
    const ok = startCutscene("cine:flip", [
      { from: c.clone().add(V3(-1.35, 0.55, 1.25)), to: c.clone().add(V3(-1.15, 0.5, 1.05)),
        lookFrom: c.clone(), lookTo: c.clone(), lines: beat.lines.slice(0, half) },
      { from: c.clone().add(V3(-1.15, 0.5, 1.05)), to: c.clone().add(V3(-0.9, 1.3, 0.95)),
        lookFrom: c.clone(), lookTo: c.clone().add(V3(0, 0.25, 0)),
        lines: beat.lines.slice(half), learned: beat.learned,
        onStart: () => {
          // character hook: the two-person lift (rigged models)
          setActiveBone(wk.bone.centre, wk.bone.radius);
          playPose("marlowe", "lift-lead");
          playPose("crew", "lift-second");
          doFlipNow(wk.bone.def.id);
        } },
    ]);
    if (ok) fired.add("story:flip");
    return ok;
  }
  // 6 — prep lab arrival (introduces the bench and the scribe)
  function startLabCutscene(): boolean {
    return playTwoShot("cine:lab", STORY.get("story:lab_arrival"),
      { from: V3(2.1, 1.85, 2.7), to: V3(1.2, 1.6, 1.9),
        lookFrom: V3(0, 1.15, 0), lookTo: V3(0, 1.24, 0),
        // character hook: Marlowe demonstrates the air scribe here
        onStart: () => playPose("marlowe", "scribe") },
      { from: V3(0.62, 1.52, 1.0), to: V3(0.42, 1.44, 0.78),
        lookFrom: V3(0, 1.26, 0), lookTo: V3(0, 1.26, 0) });
  }
  // 7 — museum reveal + publication (the specimen's payoff)
  function startMountCutscene(wk: BoneWork, onDone?: () => void): boolean {
    if (!museum) return false;
    const beatM = STORY.get("story:museum");
    const beatP = STORY.get("story:published");
    if (!beatM || !beatP) return false;
    const idx = TREX_PARTIAL.findIndex((d) => d.id === wk.bone.def.id);
    const p = museum.pedestalPosition(Math.max(0, idx));
    const toCentre = V3(-p.x, 0, -p.z).normalize();
    const front = V3(p.x + toCentre.x * 2.1, 0, p.z + toCentre.z * 2.1);
    const boneLook = V3(p.x, 1.32, p.z);
    const ok = startCutscene("cine:mount", [
      { from: V3(0, 2.3, 4.8), to: V3(front.x, 1.78, front.z),
        lookFrom: V3(0, 1.2, -2), lookTo: boneLook.clone(), lines: beatM.lines,
        // character hook: Marlowe points the new mount out
        onStart: () => playPose("marlowe", "point") },
      { from: V3(front.x, 1.78, front.z), to: V3(p.x + toCentre.x * 1.45, 1.6, p.z + toCentre.z * 1.45),
        lookFrom: boneLook.clone(), lookTo: boneLook.clone(),
        lines: beatP.lines, learned: beatP.learned },
    ], onDone);
    if (ok) { fired.add("story:museum"); fired.add("story:published"); }
    return ok;
  }

  // ---------- audio: real field recordings (real-audio module) ----------
  let audioInit = false;
  function initAudioOnce(): void {
    if (audioInit) return;
    audioInit = true;
    sfx.initSfx();
    sfx.startAmbience("surface");
  }

  // ---------- helpers ----------
  const _dir = new THREE.Vector3();
  function lookDir(): THREE.Vector3 {
    return _dir.set(
      -Math.sin(player.yaw) * Math.cos(player.pitch),
      Math.sin(player.pitch),
      -Math.cos(player.yaw) * Math.cos(player.pitch),
    ).clone();
  }
  function surfaceYAt(x: number, z: number): number {
    for (let y = 10.6; y > 0.3; y -= 0.1) {
      if (site.matrixAt(x, y, z) < 0) {
        let lo = y, hi = y + 0.1;
        for (let i = 0; i < 4; i++) {
          const mid = (lo + hi) / 2;
          if (site.matrixAt(x, mid, z) < 0) lo = mid; else hi = mid;
        }
        return lo;
      }
    }
    return 0.3;
  }
  function rayTip(): THREE.Vector3 | null {
    const origin = camera.position.clone();
    const dir = lookDir();
    let prev = origin.clone();
    for (let d = 0.1; d < 3.4; d += 0.05) {
      const p = origin.clone().addScaledVector(dir, d);
      if (site.matrixAt(p.x, p.y, p.z) < 0) return prev;
      prev = p;
    }
    return null;
  }
  function nearestWork(maxDist: number): BoneWork | null {
    let best: BoneWork | null = null, bestD = maxDist;
    for (const wk of works.values()) {
      if (wk.extracted) continue;
      const d = wk.bone.centre.distanceTo(player.pos);
      if (d < bestD) { bestD = d; best = wk; }
    }
    return best;
  }
  function layerNameAt(y: number): string {
    return stratumAt(HELL_CREEK, y).name;
  }

  // ---------- tool / phase actions ----------
  function setTool(id: string): void {
    if (id !== tool) tel.log("tool_change", { tool: id });
    tool = id;
    hud.setTool(id);
    setFPTool(id);
  }
  function layGrid(): void {
    if (mapped || !site) return;
    mapped = true;
    saveDirty = true;
    if (booted) tel.progress("grid_cell", 1);
    const box = site.grid.box;
    const pts: number[] = [];
    const seg = (ax: number, az: number, bx: number, bz: number) => {
      const steps = Math.max(2, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25));
      for (let i = 0; i < steps; i++) {
        const t0 = i / steps, t1 = (i + 1) / steps;
        pts.push(ax + (bx - ax) * t0, surfaceYAt(ax + (bx - ax) * t0, az + (bz - az) * t0) + 0.04, az + (bz - az) * t0);
        pts.push(ax + (bx - ax) * t1, surfaceYAt(ax + (bx - ax) * t1, az + (bz - az) * t1) + 0.04, az + (bz - az) * t1);
      }
    };
    for (let x = box.min[0]; x <= box.max[0]; x += 0.5) seg(x, box.min[2], x, box.max[2]);
    for (let z = box.min[2]; z <= box.max[2]; z += 0.5) seg(box.min[0], z, box.max[0], z);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pts), 3));
    gridLines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xf0e6d6, transparent: true, opacity: 0.5 }));
    scene.add(gridLines);
    notebook.push("Grid laid over the bone bed. What shows is recorded before a shovelful moves.");
    refreshStatus();
    // first grid ever: the short mapping cutscene (not during restore/QA)
    if (booted && !qaMode && !startGridCutscene()) fireStory("story:grid");
  }
  function skipCrack(): void {
    const wk = selectedBoneId ? works.get(selectedBoneId) : nearestWork(4);
    if (wk && wk.stage === "ready" && !wk.crackFound) {
      wk.crackSkipped = true;
      advanceStage(wk, mapped);
      notebook.push(`${wk.bone.def.name}: moved on without finding the crack. The flip will tell.`);
      saveDirty = true;
      refreshJournal();
    }
  }
  function doFlip(id: string): void {
    const wk = works.get(id);
    if (!wk || wk.stage !== "jacket" || wk.extracted) return;
    // First flip ever gets the cinematic treatment; the lift happens
    // mid-scene. Later flips are immediate.
    if (!startFlipCutscene(wk)) doFlipNow(id);
  }

  function doFlipNow(id: string): void {
    const wk = works.get(id);
    if (!wk || wk.stage !== "jacket" || wk.extracted) {
      if (wk && !wk.extracted) tel.log("invalid_action", { tool: "flip", reason: `stage:${wk.stage}` });
      return;
    }
    // The explicit "not yet safe to flip" state (round2/site.ts): the
    // stage machine already sequences these thresholds, so this is the
    // calm safety net if the two ever disagree — one message naming the
    // first thing to fix, and no flip.
    const block = jacketBlocker(HELL_CREEK.jacket, {
      exposure: wk.exposure, trench: wk.trenchFrac,
      undercut: wk.undercutFrac, plaster: wk.jacketCoverage,
    });
    if (block) {
      hud.setPrompt(block.message, "✕");
      setTimeout(() => hud.setPrompt(null), 4200);
      tel.log("invalid_action", { tool: "flip", reason: `jacket:${block.step}` });
      return;
    }
    const before = wk.bone.probe.integrity();
    const { loss, shed } = applyFlip(wk);
    const after = wk.bone.probe.integrity();
    const vis = boneVisuals.get(id);
    if (vis) { vis.mesh.visible = false; vis.shell.visible = false; }
    // The flip is field collection, not publication: field condition is
    // recorded here; reputation/publication happen at museum mounting
    // (ECONOMY-REPUTATION.md — standing is earned by finished specimens).
    fieldCondition.set(id, after);
    const cond = Math.round(after * 100);
    notebook.push(
      `${wk.bone.def.name} lifted. Field condition ${cond}%` +
      (shed ? " — a fragment shed on the flip and was recovered; it will piece back in prep."
            : loss > 0 ? ` — the flip cost it ${Math.round((before - after) * 100)} points of condition.`
            : " — clean lift. The work held.") +
      " It goes to the prep lab next.",
    );
    fireStory("story:flip");
    milestone("first_flip");
    sfx.canvasSound();
    saveDirty = true;
    refreshStatus();
    refreshJournal();
  }

  // ---------- places: prep lab + museum ----------
  function mountedList(): MountedSpecimen[] {
    const out: MountedSpecimen[] = [];
    for (const id of mountedIds) {
      const wk = works.get(id);
      if (!wk) continue;
      out.push({
        bone: wk.bone,
        fieldCondition: fieldCondition.get(id) ?? wk.bone.probe.integrity(),
        postPrepCondition: wk.bone.probe.integrity(),
      });
    }
    return out;
  }

  function setPlace(next: Place): void {
    if (!prepLab || !museum) return;
    if (next === place && labBoneId !== null && next === "lab") return;
    // leaving the lab: put the specimen down, stop the scribe
    if (place === "lab" && next !== "lab") {
      prepLab.exit();
      labBoneId = null;
      if (scribeActive) { sfx.scribeStop(); scribeActive = false; }
    }
    if (place === "field" && next !== "field") {
      fieldPlayer.pos.copy(player.pos);
      fieldPlayer.yaw = player.yaw; fieldPlayer.pitch = player.pitch;
    }
    place = next;
    workToggle = false;
    hud.setWorkState(false);
    hud.setPlaque(null);
    hud.setRibbon(null);
    if (next === "field") {
      activeScene = scene;
      scene.add(camera);
      player.pos.copy(fieldPlayer.pos);
      player.yaw = fieldPlayer.yaw; player.pitch = fieldPlayer.pitch;
      sfx.startAmbience("surface");
    } else if (next === "lab") {
      activeScene = prepLab.scene;
      prepLab.attachCamera(camera);
      // choose the specimen: first extracted, unmounted, not fully prepped
      const cand = [...works.values()].find(
        (wk) => wk.extracted && !mountedIds.includes(wk.bone.def.id) && !(preps.get(wk.bone.def.id)?.prepped),
      ) ?? [...works.values()].find((wk) => wk.extracted && !mountedIds.includes(wk.bone.def.id));
      if (cand) enterLab(cand.bone.def.id);
      player.pos.set(0, 0, 1.55);
      player.yaw = 0; // face -Z, toward the bench
      player.pitch = -0.24;
      sfx.startAmbience("camp");
      if (cand && !startLabCutscene()) fireStory("story:lab_arrival");
    } else {
      activeScene = museum.scene;
      museum.attachCamera(camera);
      player.pos.set(0, 0, 3.4);
      player.yaw = 0; // face -Z, toward the pedestal arc
      player.pitch = -0.05;
      sfx.stopAmbience();
    }
    if (renderPass) renderPass.scene = activeScene;
    setCharacterPlace(next);
    hud.setRibbon(macroRibbon());
    hud.setPlace(next);
    hud.setToolBarVisible(next === "field");
    hud.setWorkVisible(next !== "museum");
    refreshStatus();
  }

  function enterLab(id: string): void {
    if (!prepLab) return;
    const wk = works.get(id);
    const prep = preps.get(id);
    if (!wk || !prep || !wk.extracted) return;
    labBoneId = id;
    selectedBoneId = id;
    prepLab.enter(wk.bone, wk, prep);
  }

  /** Mount the lab specimen in the museum: the publication event. */
  function doMount(id: string): void {
    const wk = works.get(id);
    const prep = preps.get(id);
    if (!wk || !prep || !wk.extracted || mountedIds.includes(id)) return;
    const postPrep = wk.bone.probe.integrity();
    const field = fieldCondition.get(id) ?? postPrep;
    // Museum gate (round2/gate.ts): the mount is decided on the v2 bone
    // record — the bone must be prepped — and the gate decides whether
    // this mount is a publication: the gate bone (neck vertebra) may
    // publish on its own as a preliminary note, and mounting the last
    // bone completes the partial-skeleton record. Other mounts keep
    // the build's per-bone publication line below.
    const gated = gateMount(HELL_CREEK, gateBonesRecord(), gatePublications, id);
    if (!gated) {
      tel.log("invalid_action", { tool: "mount", reason: `stage:${boneStage(id)}` });
      return;
    }
    for (const pid of gated.publications) if (!gatePublications.includes(pid)) gatePublications.push(pid);
    mountedIds.push(id);
    // Reputation is granted once per specimen, at publication (mounting).
    const alreadyPublished = publications.some((p) => p.startsWith(wk.bone.def.name));
    if (gated.publication) {
      const gain = Math.round(wk.bone.def.researchValue * postPrep);
      reputation += gain;
      publications.push(gated.publication.kind === "single-element"
        ? `${gated.publication.title} — field condition ${Math.round(field * 100)}%, post-prep ${Math.round(postPrep * 100)}%`
        : gated.publication.title);
      tel.stageComplete("museum");
    } else if (!alreadyPublished) {
      const gain = Math.round(wk.bone.def.researchValue * postPrep);
      reputation += gain;
      publications.push(
        `${wk.bone.def.name} (T. rex) — field condition ${Math.round(field * 100)}%, post-prep ${Math.round(postPrep * 100)}%`,
      );
    }
    notebook.push(`${wk.bone.def.name} mounted in the museum hall and published. Field condition ${Math.round(field * 100)}%, post-prep ${Math.round(postPrep * 100)}%.`);
    if (!fundingAwarded) {
      fundingAwarded = true;
      funding = 400 + reputation * 10;
      notebook.push(`Season funding awarded on the published work: ${funding}. It carries over to next season.`);
    }
    milestone("first_mounted");
    museum?.setCollection(mountedList());
    sfx.discoveryCue();
    saveDirty = true;
    setPlace("museum");
    // stand in front of the new mount, looking at it
    const idx = TREX_PARTIAL.findIndex((d) => d.id === id);
    if (museum && idx >= 0) {
      const p = museum.pedestalPosition(idx);
      setMuseumTarget(new THREE.Vector3(p.x, 1.32, p.z));
      const toCentre = new THREE.Vector3(-p.x, 0, -p.z).normalize();
      player.pos.set(p.x + toCentre.x * 2.1, 0, p.z + toCentre.z * 2.1);
      const d = new THREE.Vector3().subVectors(new THREE.Vector3(p.x, 0, p.z), player.pos);
      player.yaw = Math.atan2(-d.x, -d.z);
      player.pitch = -0.02;
    }
    // Closing beat: the specimen's own record, recapped from the real
    // numbers — buried → exposed → lifted → prepped → published.
    const recap: AnyBeat = {
      trigger: `recap:${id}`, title: `Field record — ${wk.bone.def.name}`,
      lines: [
        `${wk.bone.def.name} — as found: buried in the Hell Creek channel sandstone.`,
        `Exposed ${Math.round(wk.exposure * 100)}% by hand. Lifted at field condition ${Math.round(field * 100)}%.`,
        `Prepped in the lab to ${Math.round(postPrep * 100)}% and published. It stands in the hall as it is — a partial specimen, honestly mounted.`,
      ],
      learned: "",
    };
    if (!startMountCutscene(wk, () => offerBeat(recap))) {
      fireStory("story:museum");
      fireStory("story:published");
      offerBeat(recap);
    }
    refreshStatus();
    refreshJournal();
  }

  /** "What have I missed?" — close the journal, point at the bone, and
   *  pulse it briefly so the player can find the unfinished work. */
  function showMissed(id: string): void {
    const wk = works.get(id);
    if (!wk) return;
    tel.log("show_me", { id });
    selectedBoneId = id;
    setJournal(false);
    if (!wk.extracted && place !== "field") setPlace("field");
    if (wk.extracted && !(preps.get(id)?.prepped) && !mountedIds.includes(id)) setPlace("lab");
    pulseBoneId = id;
    pulseUntil = performance.now() + 6000;
  }

  // ---------- panels ----------
  function setJournal(open: boolean): void {
    hud.setJournalOpen(open);
    if (open) {
      document.exitPointerLock?.();
      tel.log("journal_open", { id: selectedBoneId ?? "" });
      refreshJournal();
      void prepareExportV2(collectSave()).then((f) => { preparedFile = f; }).catch(() => {});
    }
  }
  function setHelp(open: boolean): void {
    hud.setHelpOpen(open);
    if (open) document.exitPointerLock?.();
  }
  function refreshJournal(): void {
    if (!hud.journalOpen) return;
    hud.renderJournal(journalState(), selectedBoneId);
  }
  /** Whole-journey completion for one bone + its next step in words. */
  function boneJourney(wk: BoneWork): { completion: number; missed: string } {
    const prep = preps.get(wk.bone.def.id);
    const mounted = mountedIds.includes(wk.bone.def.id);
    let c = wk.exposure * 0.3;
    if (wk.stage !== "buried" && wk.stage !== "ready") c += 0.08; // crack step
    c += consolidantCoverage(wk) * 0.08;
    c += wk.trenchFrac * 0.07 + wk.undercutFrac * 0.07 + wk.jacketCoverage * 0.1;
    if (wk.extracted) c += 0.1;
    if (prep) c += (1 - prepCoverMean(prep)) * 0.15;
    if (mounted) c += 0.05;
    let missed: string;
    if (mounted) missed = "On display in the museum. Its record is published.";
    else if (!mapped) missed = "Lay the grid first (M) — nothing moves before it has a position.";
    else if (wk.exposure < 0.9) missed = `Expose the ${wk.bone.def.name} — trowel and brush as bone shows (${Math.round(wk.exposure * 100)}% exposed).`;
    else if (!wk.crackFound && !wk.crackSkipped) missed = `Brush the ${wk.bone.def.name}'s margin to find the crack.`;
    else if (consolidantCoverage(wk) < 0.7) missed = `Paint consolidant on the ${wk.bone.def.name} (${Math.round(consolidantCoverage(wk) * 100)}% covered).`;
    else if (wk.trenchFrac < 0.8) missed = `Dig the trench ring around the ${wk.bone.def.name} (${Math.round(wk.trenchFrac * 100)}%).`;
    else if (wk.undercutFrac < 0.7) missed = `Undercut the pedestal under the ${wk.bone.def.name} (${Math.round(wk.undercutFrac * 100)}%).`;
    else if (wk.jacketCoverage < 0.8) missed = `Build the plaster jacket over the ${wk.bone.def.name} (${Math.round(wk.jacketCoverage * 100)}%).`;
    else if (!wk.extracted) missed = `Flip and lift the ${wk.bone.def.name} (E at the bone, or the journal button).`;
    else if (!prep?.jacketOpened) missed = `Open its plaster jacket at the prep lab bench.`;
    else if (prep && prepCoverMean(prep) > 0.05) missed = `Air-scribe the matrix off the ${wk.bone.def.name} in the prep lab (${Math.round((1 - prepCoverMean(prep)) * 100)}% clean).`;
    else if (wk.shedFragment && !prep?.pieced) missed = `Piece the recovered fragment back onto the ${wk.bone.def.name} in the prep lab.`;
    else missed = `Mount the ${wk.bone.def.name} in the museum — that is its publication.`;
    return { completion: Math.min(1, c), missed };
  }
  function prepCoverMean(prep: PrepState): number {
    if (!prep.cover.length) return 0;
    let s = 0;
    for (const v of prep.cover) s += v;
    return s / prep.cover.length;
  }

  function journalState(): JournalState {
    const rows = [...works.values()].map((wk) => {
      const j = boneJourney(wk);
      const prep = preps.get(wk.bone.def.id);
      return {
        id: wk.bone.def.id, name: wk.bone.def.name, stage: wk.stage,
        exposure: wk.exposure, integrity: wk.bone.probe.integrity(),
        extracted: wk.extracted, selected: wk.bone.def.id === (selectedBoneId ?? nearestWork(6)?.bone.def.id),
        crackFound: wk.crackFound, crackSkipped: wk.crackSkipped,
        consol: consolidantCoverage(wk), trench: wk.trenchFrac,
        undercut: wk.undercutFrac, jacket: wk.jacketCoverage, shed: wk.shedFragment,
        completion: j.completion, missed: j.missed,
        prepped: !!prep?.prepped, mounted: mountedIds.includes(wk.bone.def.id),
        prepClean: wk.extracted && prep ? Math.round((1 - prepCoverMean(prep)) * 100) / 100 : null,
        fieldCondition: fieldCondition.get(wk.bone.def.id) ?? null,
        postPrepCondition: wk.extracted ? wk.bone.probe.integrity() : null,
      };
    });
    const notes = FIELD_NOTES.filter((n) => fired.has(n.unlockTrigger))
      .map((n) => ({ title: n.title, body: n.body }));
    for (const fn of STORY_FIELD_NOTES)
      if (milestones.has(fn.milestone)) notes.push({ title: fn.title, body: fn.body });
    return {
      bones: rows, notebook: [...notebook], notes, reputation, publications: [...publications],
      floatFound: floatState.found.size, floatTotal: floatState.meshes.length, mapped,
      funding, fundingAwarded,
      catalog: mountedIds.length ? CATALOG_ENTRY : null,
      skeleton: `Hell Creek T. rex — ${mountedIds.length} of ${works.size} bones on display (${Math.round((mountedIds.length / Math.max(1, works.size)) * 100)}% of this specimen, as found — it was never whole, and the record does not pretend otherwise).`,
    };
  }

  const PLACE_LABEL: Record<Place, string> = {
    field: "Hell Creek quarry · Site 1",
    lab: "Prep lab · Camp",
    museum: "Museum hall",
  };

  /** The one persistent line: the next action, verb-first, plain words. */
  function computeObjective(): string {
    if (place === "lab") {
      const wk = labBoneId ? works.get(labBoneId) : undefined;
      const prep = labBoneId ? preps.get(labBoneId) : undefined;
      if (!wk || !prep) return "Next: a jacketed specimen goes here — lift one at the quarry first.";
      if (!prep.jacketOpened) return `Next: open the ${wk.bone.def.name}'s plaster jacket — hold Work on it.`;
      if (prepCoverMean(prep) > 0.05) return `Next: air-scribe the matrix off the ${wk.bone.def.name} — hold Work on the bone.`;
      if (wk.shedFragment && !prep.pieced) return `Next: piece the recovered fragment back onto the ${wk.bone.def.name} (E).`;
      return `Next: mount the ${wk.bone.def.name} in the museum (E) — that publishes it.`;
    }
    if (place === "museum") {
      if (!mountedIds.length) return "Next: nothing is on display yet — a prepared specimen from the lab goes here.";
      return "Next: walk the hall and read the plaques — or head back to the quarry for the next bone.";
    }
    // field
    const extractedPending = [...works.values()].find(
      (wk) => wk.extracted && !mountedIds.includes(wk.bone.def.id) && !preps.get(wk.bone.def.id)?.prepped);
    const active = [...works.values()]
      .filter((wk) => !wk.extracted && wk.exposure > 0.15)
      .sort((a, b) => b.exposure - a.exposure)[0];
    if (active) {
      const n = active.bone.def.name;
      switch (active.stage) {
        case "buried": return `Next: expose the ${n} — trowel and brush as bone shows (${Math.round(active.exposure * 100)}%).`;
        case "ready": return `Next: brush the ${n}'s margin to find the crack.`;
        case "crack": return `Next: paint consolidant over the ${n} (tool 5).`;
        case "consolidant": return `Next: dig the trench ring around the ${n} (shovel, tool 1).`;
        case "trench": return `Next: undercut the pedestal under the ${n} — hand tools, from the trench.`;
        case "undercut": return `Next: plaster the jacket over the ${n} (tool 6).`;
        case "jacket": return `Next: flip and lift the ${n} — stand close and press E.`;
        default: break;
      }
    }
    if (extractedPending) return `Next: take the ${extractedPending.bone.def.name} to the prep lab (button, top-centre).`;
    if (!mapped) {
      if (floatState.found.size >= 3) return "Next: lay the grid over the bone bed (M) — 3 float pieces is enough to place it.";
      if (floatState.found.size > 0) return `Next: keep following the float upslope — ${floatState.found.size} of 3 pieces found. They thicken toward their source.`;
      return "Next: search the slope for float — pale bone fragments weathered out of the hillside (0 of 3 pieces).";
    }
    return "Next: excavate the bed — shovel the overburden, then trowel and brush as bone shows.";
  }

  function refreshStatus(): void {
    hud.setObjective(computeObjective(), PLACE_LABEL[place]);
  }

  // ---------- save (schema v2, round2/save2.ts) ----------
  // The kit-schema fields carry the portable record (per-bone stage +
  // wear, notebook, publications, the two density fields); everything
  // else the slice needs to resume exactly — jacket work, prep state,
  // per-point damage — rides in the v2 `extras` (see save2.ts header).
  // Wear is derived from the points at collect time with the same
  // formula the v1 migration uses, so gate math on a loaded save
  // (integrity(wear)) agrees with the journal's probe.integrity().
  function boneStage(id: string): BoneSave["stage"] {
    if (mountedIds.includes(id)) return "mounted";
    if (preps.get(id)?.prepped) return "prepped";
    if (works.get(id)?.extracted) return "jacketed";
    return "ground";
  }
  function gateBonesRecord(): Record<string, BoneSave> {
    const rec: Record<string, BoneSave> = {};
    for (const wk of works.values()) {
      rec[wk.bone.def.id] = {
        stage: boneStage(wk.bone.def.id),
        wear: -Math.log(Math.max(0.05, wk.bone.probe.integrity())),
      };
    }
    return rec;
  }
  function collectSave(): SaveDataV2 {
    const workRec: SliceExtras["work"] = {};
    const pointDamage: Record<string, number[]> = {};
    for (const wk of works.values()) {
      pointDamage[wk.bone.def.id] = wk.bone.probe.points.map((p) => p.damage);
      workRec[wk.bone.def.id] = {
        brushed: [...wk.brushed], painted: [...wk.painted],
        crackFound: wk.crackFound, crackSkipped: wk.crackSkipped,
        jacket: wk.jacketCoverage, flipLoss: wk.flipLoss, shed: wk.shedFragment,
        stabilized: [...wk.stabilized],
      };
    }
    const prepRec: NonNullable<SliceExtras["prep"]> = {};
    for (const [id, p] of preps) {
      prepRec[id] = {
        cover: Array.from(p.cover, (v) => Math.round(v * 255)),
        jacketOpened: p.jacketOpened, jacketWork: p.jacketWork,
        pieced: p.pieced, prepped: p.prepped,
      };
    }
    return {
      siteId: HELL_CREEK.id,
      bones: gateBonesRecord(),
      notebook: [...notebook],
      publications: [...publications],
      density: site.coarse.data,
      specimens: { "trex-bed": site.grid.fine.data },
      extras: {
        pointDamage,
        slice: {
          float: [...floatState.found], mapped, reputation,
          publications: [...publications], fired: [...fired], guess,
          work: workRec,
          prep: prepRec,
          fieldCondition: Object.fromEntries(fieldCondition),
          mounted: [...mountedIds],
          funding, fundingAwarded,
          milestones: [...milestones],
          gatePublications: [...gatePublications],
        },
      },
    };
  }
  /** v2 counterpart of the kit's prepareExport (which encodes v1). */
  async function prepareExportV2(d: SaveDataV2): Promise<File> {
    const day = new Date().toISOString().slice(0, 10);
    return new File([await encodeSave(d)], `breaking-ground-${day}.txt`, { type: "text/plain" });
  }
  function doExport(): void {
    if (preparedFile) {
      exportSave(preparedFile); preparedFile = null;
      tel.log("save_export", { success: true, error_code: null });
      return;
    }
    void prepareExportV2(collectSave()).then((f) => {
      exportSave(f);
      tel.log("save_export", { success: true, error_code: null });
    }).catch((e) => {
      bag.errors.push(String(e));
      tel.log("save_export", { success: false, error_code: e instanceof SaveError ? e.code : "error" });
    });
  }

  // Shadow re-renders are coalesced: a shadowDirty flag set by geometry
  // callbacks, flushed at most twice a second in the frame loop. (Per-chunk
  // invalidation re-rendered the shadow map nearly every frame while
  // geometry streamed — measured in QA as the dominant frame cost.)
  let lightingRef: { invalidateShadows: () => void } | null = null;
  let shadowDirty = false;
  let lastShadowFlush = 0;

  // ---------- build ----------
  const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
  async function build(): Promise<void> {
    hud.setLoading("Reading the section…");
    await nextFrame();
    // v2 load: SaveStore resolves the site (incl. the legacy id today's
    // v1 saves carry), migrates a v1 envelope in memory, and falls back
    // to the previous autosave if the current one is damaged. A save the
    // build must refuse (newer version, other formation/shape) throws —
    // recorded here, and the dig starts fresh rather than guessing.
    let saved: SaveDataV2 | null = null;
    try { saved = await saveStore.load(HELL_CREEK.id); }
    catch (e) {
      bag.state = { ...bag.state, saveLoadError: e instanceof SaveError ? e.code : String(e) };
    }
    const useSave = !!saved && saved.density.length === buildCoarseVolumeDims();

    const coarse = buildSiteVolume(HELL_CREEK);
    if (useSave) coarse.data.set(saved!.density);

    const lighting = setupLighting(renderer, scene, camera, new THREE.Vector3(8.4, 3.8, -0.3), 10);
    lightingRef = lighting;
    const tex = buildStrataTextures();
    const material = createTerrainMaterial({
      albedo: tex.albedo, nrao: tex.nrao, tops: contactHeights(HELL_CREEK), tileMetres: 2,
      faultPoint: new THREE.Vector3(), faultNormal: new THREE.Vector3(1, 0, 0), faultThrow: 0,
    });

    hud.setLoading("Setting the bones in the sandstone…");
    await nextFrame();
    // Pre-baked SDFs (shipped asset / IndexedDB cache) replace the ~20 s
    // of per-bone baking; only bones with no primed SDF still bake.
    const sdfT0 = performance.now();
    const sdfMissing = await primeBoneSdfs().catch(() => TREX_PARTIAL.map((d) => d.id));
    bag.state = { ...bag.state, sdfMissing: sdfMissing.length, sdfPrimeMs: Math.round(performance.now() - sdfT0) };
    bones = [];
    for (const def of TREX_PARTIAL) {
      hud.setLoading(`Setting the bones in the sandstone — ${def.name}…`);
      await nextFrame();
      const b = buildBone(def);
      bones.push(b);
      works.set(def.id, newBoneWork(b));
      preps.set(def.id, newPrepState(b.probe.points.length));
    }
    bag.state = { ...bag.state, boneBuildMs: Math.round(performance.now() - sdfT0) };

    site = new SliceSite(
      coarse,
      { min: [5.4, 2.75, -1.7], max: [11.3, 4.75, 0.6] },
      material,
      bones.map((b) => b.probe),
      () => { shadowDirty = true; },
      useSave ? saved!.specimens["trex-bed"] : undefined,
    );
    // QA runs record the tool-contact trace the damage calibration
    // fits against (round-2 piece B); live play pays nothing for it.
    if (qaMode) site.contactLog = [];
    scene.add(site.coarseChunks.group, site.fineChunks.group);

    // bone meshes + plaster shells
    const boneTex = buildBoneTextures();
    for (const b of bones) {
      const mat = new THREE.MeshStandardMaterial({
        map: boneTex.map, roughnessMap: boneTex.roughnessMap,
        bumpMap: boneTex.bumpMap, bumpScale: 0.8, roughness: 0.62, metalness: 0.02,
        // models-overhaul bones carry staining / dark panels / light
        // teeth as vertex colors (slice-2); the map multiplies through.
        vertexColors: true,
      });
      const mesh = new THREE.Mesh(b.geometry, mat);
      mesh.applyMatrix4(b.probe.matrixWorld);
      mesh.castShadow = mesh.receiveShadow = true;
      const shell = new THREE.Mesh(
        b.geometry,
        new THREE.MeshStandardMaterial({ color: 0xe9e2d4, roughness: 0.95, transparent: true, opacity: 0 }),
      );
      shell.applyMatrix4(b.probe.matrixWorld);
      shell.scale.multiplyScalar(1.07);
      shell.visible = false;
      scene.add(mesh, shell);
      boneVisuals.set(b.def.id, { mesh, shell, mat });
    }

    // prospecting float: fragments weathered out, scattered downslope of the bed
    {
      const rand = rng(4242);
      for (let i = 0; i < 12; i++) {
        const t = i / 11;
        const x = 0.2 + t * 7.2 + (rand() - 0.5) * 0.9;
        const z = 2.2 - t * 2.8 + (rand() - 0.5) * 1.1;
        // per-chip material: a slow sun-glint rolls along the trail
        // (diegetic — bone catching light — never a marker or an arrow)
        const chipMat = new THREE.MeshStandardMaterial({
          map: boneTex.map, roughness: 0.8, color: 0xd8c8ae,
          emissive: 0xffe9c4, emissiveIntensity: 0,
        });
        const chip = new THREE.Mesh(new THREE.TetrahedronGeometry(0.085), chipMat);
        chip.position.set(x, surfaceHeight(x, z) + 0.045, z);
        chip.rotation.set(rand() * 3, rand() * 3, rand() * 3);
        chip.scale.setScalar(0.7 + rand() * 0.8);
        chip.castShadow = true;
        scene.add(chip);
        floatState.meshes.push(chip);
      }
    }

    // prep lab + museum scenes (built once; contents follow game state)
    prepLab = new PrepLab(boneTex);
    museum = new Museum(boneTex);
    museum.setCollection([]);

    // rigged characters (models/characters, vendored in ./characters/):
    // Marlowe staged per scene, crew for the flip, FP hands on camera.
    initCharacters({
      field: scene, lab: prepLab.scene, museum: museum.scene, camera,
      groundY: surfaceYAt,
      heroBone: () => {
        const wk = works.get("trex-neck-vertebra");
        return wk ? { centre: wk.bone.centre, radius: wk.bone.radius } : null;
      },
      labSpecimen: () => ({ centre: new THREE.Vector3(0, 1.26, 0), radius: 0.30 }),
    });
    bag.state = { ...bag.state, characters: characterStats() };

    // restore saved run state (v2: extras carry the slice state; the
    // same shape arrives for a migrated v1 save — see save2.ts header)
    const savedExtras = saved?.extras as
      { slice?: SliceExtras; pointDamage?: Record<string, number[]> } | undefined;
    if (useSave && savedExtras?.slice) {
      const ex = savedExtras.slice;
      const pointDamage = savedExtras.pointDamage ?? {};
      notebook = [...saved!.notebook];
      reputation = ex.reputation;
      publications = [...(ex.publications ?? saved!.publications)];
      guess = ex.guess;
      for (const t of ex.fired) fired.add(t);
      for (const i of ex.float) {
        floatState.found.add(i);
        if (floatState.meshes[i]) floatState.meshes[i]!.visible = false;
      }
      for (const wk of works.values()) {
        const rec = saved!.bones[wk.bone.def.id];
        const wr = ex.work[wk.bone.def.id];
        const dmg = pointDamage[wk.bone.def.id];
        if (dmg) dmg.forEach((d, i) => { if (wk.bone.probe.points[i]) wk.bone.probe.points[i]!.damage = d; });
        // stage is the v2 extraction record: anything past "ground" was
        // lifted (v1 "extracted" migrated to "jacketed" — decision C)
        if (rec && rec.stage !== "ground") {
          wk.extracted = true; wk.stage = "extracted";
          const vis = boneVisuals.get(wk.bone.def.id);
          if (vis) { vis.mesh.visible = false; vis.shell.visible = false; }
        }
        if (wr) {
          wk.brushed = new Set(wr.brushed); wk.painted = new Set(wr.painted);
          wk.crackFound = wr.crackFound; wk.crackSkipped = wr.crackSkipped;
          wk.jacketCoverage = wr.jacket; wk.flipLoss = wr.flipLoss; wk.shedFragment = wr.shed;
          wk.stabilized = new Set(wr.stabilized ?? []);
        }
      }
      // finish-pass state (absent in older saves — defaults apply)
      if (ex.prep) {
        for (const [id, p] of Object.entries(ex.prep)) {
          const st = preps.get(id);
          if (!st) continue;
          const n = Math.min(st.cover.length, p.cover.length);
          for (let i = 0; i < n; i++) st.cover[i] = (p.cover[i] ?? 255) / 255;
          st.jacketOpened = p.jacketOpened; st.jacketWork = p.jacketWork;
          st.pieced = p.pieced; st.prepped = p.prepped;
        }
      }
      if (ex.fieldCondition) for (const [id, v] of Object.entries(ex.fieldCondition)) fieldCondition.set(id, v);
      if (ex.mounted) for (const id of ex.mounted) if (works.has(id) && !mountedIds.includes(id)) mountedIds.push(id);
      for (const [id, rec] of Object.entries(saved!.bones))
        if (rec.stage === "mounted" && works.has(id) && !mountedIds.includes(id)) mountedIds.push(id);
      if (ex.gatePublications) for (const id of ex.gatePublications) if (!gatePublications.includes(id)) gatePublications.push(id);
      funding = ex.funding ?? 0;
      fundingAwarded = ex.fundingAwarded ?? false;
      if (ex.milestones) for (const m of ex.milestones) milestones.add(m);
      // wear state follows the restored points (round-2 damage model)
      site.syncWearFromPoints();
      museum.setCollection(mountedList());
      if (ex.mapped) layGrid();
      bag.state = {
        ...bag.state,
        restored: {
          extracted: [...works.values()].filter((x) => x.extracted).length,
          mounted: mountedIds.length, reputation,
          notebook: notebook.length, publications: publications.length,
        },
      };
    }

    hud.setPlace("field");
    hud.setRibbon(macroRibbon());
    refreshStatus();
    hud.setTool(tool);
    hud.setLoading(null);
    bag.ready = true;
    bag.state = { ...bag.state, loadMs: Math.round(performance.now() - bootT0) };
    tel.firstControl(Math.round(performance.now() - bootT0));
    booted = true;
    if (!startOpening() && !fired.has("welcome")) fireBeat("welcome");
    if (qaSlice) void runQaStaging();
    else if (qaMode === "finish") void runQaFinish();
    else if (qaMode === "savemake") void runQaSaveMake();
    else if (qaMode === "characters") void runQaCharacters();
  }
  function buildCoarseVolumeDims(): number {
    // sample count of the coarse field, for save compatibility checking
    const [x, y, z] = HELL_CREEK.volume.dims;
    return x * y * z;
  }

  // ---------- input ----------
  const canvas = renderer.domElement;
  canvas.addEventListener("click", () => {
    if (activeBeat || cine) { advanceDialogue(); return; }
    if (hud.journalOpen || hud.helpOpen) return;
    canvas.requestPointerLock?.();
  });
  document.addEventListener("mousemove", (e) => {
    if (document.pointerLockElement !== canvas) return;
    player.yaw -= e.movementX * 0.0022;
    player.pitch = Math.max(-1.45, Math.min(1.45, player.pitch - e.movementY * 0.0022));
  });
  canvas.addEventListener("mousedown", (e) => { if (e.button === 0 && !activeBeat) usingTool = true; });
  window.addEventListener("mouseup", () => { usingTool = false; });
  window.addEventListener("keydown", (e) => {
    lastKey = e.code + (e.repeat ? "/r" : "");
    initAudioOnce();
    if (e.code === "KeyE" || e.code === "Space") {
      if (cine) {
        if (!e.repeat) { advanceHeldAt = performance.now(); cineAdvance(); }
        e.preventDefault();
        return;
      }
      if (activeBeat) { advanceDialogue(); e.preventDefault(); return; }
      if (e.code === "KeyE") tryInteract();
    }
    if (e.code === "KeyM" && place === "field") layGrid();
    if (e.code === "KeyJ") setJournal(!hud.journalOpen);
    if (e.code === "KeyL") setPlace("lab");
    if (e.code === "KeyU") setPlace("museum");
    if (e.code === "KeyQ") setPlace("field");
    if (e.code === "KeyF") { workToggle = !workToggle; hud.setWorkState(workToggle); }
    if (e.code === "KeyH") toggleHighlight();
    const t = ["1", "2", "3", "4", "5", "6"].indexOf(e.key);
    if (t >= 0 && place === "field") setTool(["shovel", "pick", "trowel", "brush", "consolidant", "plaster"][t]!);
    player.keys.add(e.code);
  });
  window.addEventListener("pointerdown", () => initAudioOnce(), { once: false });
  window.addEventListener("keyup", (e) => {
    if (e.code === "KeyE" || e.code === "Space") advanceHeldAt = 0;
    player.keys.delete(e.code);
  });
  // touch: left half = joystick, right half drag = look, hold right side = work
  let joyId: number | null = null, joyVec = { x: 0, y: 0 }, lookId: number | null = null, lookLast = { x: 0, y: 0 };
  canvas.addEventListener("touchstart", (e) => {
    for (const t of e.changedTouches) {
      if (t.clientX < innerWidth / 2 && joyId === null) { joyId = t.identifier; joyVec = { x: 0, y: 0 }; }
      else if (lookId === null) { lookId = t.identifier; lookLast = { x: t.clientX, y: t.clientY }; usingTool = true; }
    }
    e.preventDefault();
  }, { passive: false });
  canvas.addEventListener("touchmove", (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === joyId) {
        joyVec = { x: Math.max(-1, Math.min(1, (t.clientX - 60) / 50)), y: Math.max(-1, Math.min(1, (t.clientY - (innerHeight - 90)) / 50)) };
      } else if (t.identifier === lookId) {
        player.yaw -= (t.clientX - lookLast.x) * 0.005;
        player.pitch = Math.max(-1.45, Math.min(1.45, player.pitch - (t.clientY - lookLast.y) * 0.005));
        lookLast = { x: t.clientX, y: t.clientY };
      }
    }
    e.preventDefault();
  }, { passive: false });
  canvas.addEventListener("touchend", (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === joyId) { joyId = null; joyVec = { x: 0, y: 0 }; }
      if (t.identifier === lookId) { lookId = null; usingTool = false; }
    }
  });
  window.addEventListener("resize", () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
    composer?.setSize(innerWidth, innerHeight);
  });

  function tryInteract(): void {
    if (place === "lab" && labBoneId && prepLab) {
      const wk = works.get(labBoneId);
      const prep = preps.get(labBoneId);
      if (wk && prep) {
        if (prepLab.canPiece()) {
          if (prepLab.pieceFragment()) {
            notebook.push(`The ${wk.bone.def.name}'s shed fragment is pieced back in prep. The record keeps both conditions — field and post-prep.`);
            sfx.pageSound();
            saveDirty = true;
            refreshJournal();
          }
          return;
        }
        if (prep.prepped || (prep.jacketOpened && prepCoverMean(prep) <= 0.05 && (!wk.shedFragment || prep.pieced))) {
          doMount(labBoneId);
          return;
        }
      }
      return;
    }
    if (place !== "field") return;
    const wk = nearestWork(3.4);
    if (wk && wk.stage === "jacket") { doFlip(wk.bone.def.id); return; }
    if (!mapped && floatState.found.size >= 3) layGrid();
  }

  // ---------- per-frame ----------
  let last = performance.now();
  let tickAcc = 0, slowAcc = 0, fpsFrames = 0, fpsTime = 0;
  let chipCooldown = 0;
  let qaPose: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null;

  function frame(now: number): void {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    tel.update(dt * 1000);
    fpsFrames++; fpsTime += dt;
    if (fpsTime >= 2) { bag.fpsAvg = Math.round((fpsFrames / fpsTime) * 10) / 10; fpsFrames = 0; fpsTime = 0; }
    if (!site) return;

    // cutscene camera (input locked while it plays)
    if (cine) cineUpdate(dt);
    // characters: mentor lookAt + FP hands visibility (lab keeps her
    // head down on the work — handled inside updateCharacters)
    updateCharacters({ playerPos: camera.position, cine: !!cine });
    // movement
    if (!qaPose && !cine) {
      const speed = (player.keys.has("ShiftLeft") || player.keys.has("ShiftRight")) ? 5.6 : 3.1;
      const fwd = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
      const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).negate();
      const move = new THREE.Vector3();
      if (player.keys.has("KeyW") || player.keys.has("ArrowUp")) move.add(fwd);
      if (player.keys.has("KeyS") || player.keys.has("ArrowDown")) move.sub(fwd);
      if (player.keys.has("KeyD") || player.keys.has("ArrowRight")) move.sub(right);
      if (player.keys.has("KeyA") || player.keys.has("ArrowLeft")) move.add(right);
      if (joyId !== null) { move.addScaledVector(fwd, -joyVec.y).addScaledVector(right, -joyVec.x); }
      if (move.lengthSq() > 0) {
        move.normalize().multiplyScalar(speed * dt);
        if (place === "field") {
          player.pos.x = Math.max(-13.4, Math.min(13.4, player.pos.x + move.x));
          player.pos.z = Math.max(-13.4, Math.min(13.4, player.pos.z + move.z));
        } else if (place === "lab") {
          // the bench front is a work stance: a small, calm area
          player.pos.x = Math.max(-2.2, Math.min(2.2, player.pos.x + move.x));
          player.pos.z = Math.max(0.6, Math.min(2.6, player.pos.z + move.z));
        } else {
          player.pos.x = Math.max(-7.6, Math.min(7.6, player.pos.x + move.x));
          player.pos.z = Math.max(-4.6, Math.min(4.6, player.pos.z + move.z));
        }
        // footsteps on real recordings, paced by distance travelled
        if (lastStepPos.distanceTo(player.pos) > 1.7) {
          lastStepPos.copy(player.pos);
          sfx.footstep();
        }
      }
      const groundY = place === "field" ? surfaceYAt(player.pos.x, player.pos.z) : 0;
      player.pos.y += (groundY - player.pos.y) * Math.min(1, dt * 9);
      camera.position.set(player.pos.x, player.pos.y + 1.62, player.pos.z);
      camera.lookAt(camera.position.clone().add(lookDir()));
      // float collection (field only)
      if (place === "field") floatState.meshes.forEach((chip, i) => {
        if (floatState.found.has(i)) return;
        const dx = chip.position.x - player.pos.x, dz = chip.position.z - player.pos.z;
        if (dx * dx + dz * dz < 1.15 * 1.15 && Math.abs(chip.position.y - player.pos.y) < 1.6) {
          floatState.found.add(i);
          chip.visible = false;
          saveDirty = true;
          tel.progress("float_found", floatState.found.size);
          if (floatState.found.size === 1) {
            notebook.push("Float on the slope: bone fragments, weathered out and washed downhill. Their source is upslope.");
            if (!startFloatCutscene(chip)) fireStory("story:first_float");
            milestone("first_float");
          }
          if (floatState.found.size === 3)
            notebook.push("The float thickens toward the sandstone outcrop. Time to lay the grid (M).");
          refreshStatus();
        }
      });
    } else if (qaPose) {
      camera.position.copy(qaPose.pos);
      camera.lookAt(qaPose.look);
    }

    // working state: hold OR the Work toggle — never both needed
    const workingNow = (usingTool || workToggle) && !activeBeat && !cine && !hud.journalOpen && !hud.helpOpen && !qaPose;

    // tool ticks at a fixed 20 Hz (field only)
    tickAcc += dt;
    chipCooldown = Math.max(0, chipCooldown - dt);
    while (tickAcc >= 0.05) {
      tickAcc -= 0.05;
      if (workingNow && place === "field") {
        const tip = rayTip();
        if (tip) doToolTick(tip);
      }
    }

    // prep lab work (per frame; the lab module owns the interaction math)
    if (place === "lab" && prepLab && labBoneId && !qaPose && !cine) {
      const ev = prepLab.update(dt, camera.position, lookDir(), workingNow);
      if (ev.jacketOpenedNow) {
        sfx.canvasSound();
        hud.setPrompt("Jacket open. The matrix underneath is what the scribe removes.", "◎");
        setTimeout(() => hud.setPrompt(null), 4000);
        saveDirty = true;
        tel.progress("prep_step", "jacket-open");
      }
      if (ev.scribed) {
        fireStory("story:scribe");
        if (!scribeActive) { sfx.scribeStart(); scribeActive = true; }
        saveDirty = true;
      }
      if (ev.sectionJustDone) {
        // a whole wedge of the bone is clean: soft knock + sheen flash
        // (in the lab) + the running prep % — progress in small chunks
        tel.progress("prep_step", Math.round((1 - ev.coverRemaining) * 100) / 100);
        sfx.discoveryCue();
        const nm = works.get(labBoneId)?.bone.def.name ?? "bone";
        hud.setPrompt(`A section of the ${nm} is clean — ${Math.round((1 - ev.coverRemaining) * 100)}% of the bone prepped.`, "✓");
        setTimeout(() => hud.setPrompt(null), 3200);
        saveDirty = true;
      }
      if (ev.struckBone && chipCooldown <= 0) {
        chipCooldown = 4;
        sfx.chipSound();
        hud.setPrompt("The scribe is on bare bone — that removes fossil, not matrix. Ease off and work the covered patches.", "✕");
        setTimeout(() => hud.setPrompt(null), 4200);
        saveDirty = true;
      }
      const prep = preps.get(labBoneId);
      if (prep && ev.coverRemaining <= 0.05 && prep.jacketOpened && !prep.prepped) {
        const wk = works.get(labBoneId);
        if (wk && (!wk.shedFragment || prep.pieced)) {
          prep.prepped = true;
          fireStory("story:clean_bone");
          milestone("first_prepped");
          saveDirty = true;
        }
      }
    }
    if (scribeActive && !(place === "lab" && workingNow)) { sfx.scribeStop(); scribeActive = false; }

    // working indicator names the running action
    if (workingNow && place === "field") {
      hud.setWorking({ shovel: "Digging…", pick: "Picking…", trowel: "Trowelling…", brush: "Brushing…", consolidant: "Painting consolidant…", plaster: "Laying plaster…" }[tool] ?? null);
    } else if (workingNow && place === "lab") {
      const prep = labBoneId ? preps.get(labBoneId) : undefined;
      hud.setWorking(prep && !prep.jacketOpened ? "Opening the jacket…" : "Scribing…");
    } else hud.setWorking(null);

    // slow updates: exposure, stages, prompts, autosave
    slowAcc += dt;
    if (slowAcc >= 0.4) {
      slowAcc = 0;
      slowUpdate();
    }

    if (shadowDirty && lightingRef && now - lastShadowFlush > 500) {
      shadowDirty = false;
      lastShadowFlush = now;
      lightingRef.invalidateShadows();
    }
    if (place === "field") site.update(camera);
    if (composer) composer.render();
    else renderer.render(activeScene, camera);
  }

  let lastWetSfxAt = 0;
  function doToolTick(tip: THREE.Vector3): void {
    if (tool === "consolidant" || tool === "plaster" || tool === "brush") {
      const wk = nearestWork(3.4);
      if (wk) {
        const d = wk.bone.probe.distance(tip);
        if (tool === "brush") {
          const hadCrack = wk.crackFound;
          if (wk.stage === "ready" || wk.stage === "crack") brushTick(wk, tip);
          if (d < 0.12) {
            if (!startContactCutscene(wk, tip)) fireStory("story:first_contact");
            sfx.brushSound(d < 0.05);
            if (!hadCrack && wk.crackFound) fireStory("story:crack");
          }
          // a brush still clears the last of the matrix, gently
          site.toolTick(tip, TOOL_SPECS.brush!.spec, TOOL_SPECS.brush!.force, 0.05, "brush");
          saveDirty = true;
        } else if (tool === "consolidant") {
          if (d < 0.1) {
            const before = consolidantCoverage(wk);
            consolidantTick(wk, tip);
            if (before === 0 && consolidantCoverage(wk) > 0) fireStory("story:consolidant");
            if (performance.now() - lastWetSfxAt > 350) { lastWetSfxAt = performance.now(); sfx.brushSound(true); }
            saveDirty = true;
          }
        } else {
          plasterTick(wk, tip, 0.05);
          if (performance.now() - lastWetSfxAt > 400) { lastWetSfxAt = performance.now(); sfx.canvasSound(); }
          const vis = boneVisuals.get(wk.bone.def.id);
          if (vis && wk.jacketCoverage > 0.02) {
            vis.shell.visible = true;
            (vis.shell.material as THREE.MeshStandardMaterial).opacity = 0.3 + 0.7 * wk.jacketCoverage;
          }
          saveDirty = true;
        }
      }
      return;
    }
    const ts = TOOL_SPECS[tool]!;
    const res = site.toolTick(tip, ts.spec, ts.force, 0.05, tool as "shovel" | "pick" | "trowel");
    for (const pb of res.perBone) {
      const b = bones[pb.index];
      if (b) tel.damage(b.def.id, tool, pb.amount);
    }
    saveDirty = true;
    const mat = layerNameAt(tip.y);
    sfx.digSound(mat === "topsoil" ? "topsoil" : mat === "floodplain mudstone" ? "sediment" : "sandstone",
      tool === "pick" ? "pick" : tool === "trowel" ? "trowel" : "shovel");
    if (!fired.has("enter_layer:sandstone") && tip.y < 4.45) fireBeat("enter_layer:sandstone");
    // first bone strike: any probe closer than the tool's reach
    if (!fired.has("first_bone_strike")) {
      for (const b of bones) {
        if (b.probe.distance(tip) < ts.spec.radius + 0.04) { fireBeat("first_bone_strike"); break; }
      }
    }
    if (res.damage > 0.0015 && chipCooldown <= 0) {
      chipCooldown = 4;
      sfx.chipSound();
      // Failure says why, what to do instead, and that recovery exists —
      // in the prompt (visual) AND Marlowe's line (voice/text): 2 channels.
      const reason = tool === "pick"
        ? "A chip came off the bone. The pick is too heavy this close — swap to the trowel. Consolidant can stabilize the spot."
        : tool === "shovel"
          ? "A chip came off the bone. The shovel bit it — trowel and brush from here. Consolidant can stabilize the spot."
          : "A chip came off the bone. It is recorded in the journal — consolidant can stabilize the spot.";
      hud.setPrompt(reason, "✕");
      setTimeout(() => hud.setPrompt(null), 4200);
      if (performance.now() - lastTooFastAt > 30000) {
        lastTooFastAt = performance.now();
        fireStory("story:too_fast", true);
      }
    }
  }

  /** The whole loop, always on screen: Prospect → Grid → Dig → Jacket →
   *  Prep lab → Museum, with the player's current stage lit. */
  function macroRibbon(): RibbonStep[] {
    const labels = ["Prospect", "Grid", "Dig", "Jacket", "Prep lab", "Museum"];
    const anyJacketing = [...works.values()].some((wk) => !wk.extracted &&
      ["ready", "crack", "consolidant", "trench", "undercut", "jacket"].includes(wk.stage));
    const anyExtracted = [...works.values()].some((wk) => wk.extracted);
    const anyPrepped = [...preps.values()].some((p) => p.prepped);
    let idx: number;
    if (mountedIds.length) idx = 5;
    else if (place === "museum") idx = 5;
    else if (place === "lab" || anyPrepped || anyExtracted) idx = 4;
    else if (anyJacketing) idx = 3;
    else if (mapped) idx = 2;
    else if (floatState.found.size >= 3) idx = 1;
    else idx = 0;
    return labels.map((label, i): RibbonStep => ({
      label, state: i < idx ? "done" : i === idx ? "current" : "future",
    }));
  }

  // telemetry stage/objective watcher state (round-2 protocol events)
  const TEL_STAGES = ["prospect", "grid", "dig", "jacket", "prep", "museum"] as const;
  let telStageIdx = -1;
  let telObjectiveText = "";
  function slowUpdate(): void {
    // float glint: a slow ripple of sun-catch along the trail, strongest
    // near the player — bone noticing light, not a UI marker
    {
      const now = performance.now();
      floatState.meshes.forEach((chip, i) => {
        if (floatState.found.has(i)) return;
        const m = chip.material as THREE.MeshStandardMaterial;
        const d = chip.position.distanceTo(player.pos);
        const near = Math.max(0, 1 - d / 9);
        m.emissiveIntensity = near * (0.22 + 0.2 * Math.sin(now / 700 - i * 0.9));
      });
    }
    for (const wk of works.values()) {
      if (wk.extracted) continue;
      const stageBefore = wk.stage;
      wk.exposure = wk.bone.probe.exposure(site.matrixAt);
      if (wk.stage === "consolidant" || wk.stage === "trench") wk.trenchFrac = measureTrench(wk, site.matrixAt);
      if (wk.stage === "trench" || wk.stage === "undercut") wk.undercutFrac = measureUndercut(wk, site.matrixAt);
      advanceStage(wk, mapped);
      if (wk.stage !== stageBefore) tel.progress("jacket_step", wk.stage);
      if (wk.exposure >= 0.5) fireStory("story:discovery");
      if (wk.exposure >= 0.9 && stageBefore === "buried") milestone("first_exposed");
      if ((wk.stage === "trench" || wk.stage === "undercut" || wk.stage === "jacket") &&
          stageBefore !== "trench" && stageBefore !== "undercut" && stageBefore !== "jacket")
        fireStory("story:trench");
      const vis = boneVisuals.get(wk.bone.def.id);
      if (vis) {
        const dmg = 1 - wk.bone.probe.integrity();
        vis.mat.color.copy(BONE_TINT_CLEAN).lerp(BONE_TINT_STAIN, dmg * 0.55);
        vis.mat.roughness = 0.62 - 0.28 * consolidantCoverage(wk);
        // "show me" pulse from the journal's what-have-I-missed button,
        // or the show-remaining pulse across every bone in the ground
        if ((pulseBoneId === wk.bone.def.id && performance.now() < pulseUntil) ||
            (performance.now() < pulseAllUntil && wk.exposure > 0.05)) {
          const s = 0.35 + 0.3 * Math.sin(performance.now() / 180);
          vis.mat.emissive.setRGB(s * 0.9, s * 0.65, s * 0.3);
        } else vis.mat.emissive.setRGB(0, 0, 0);
        if (wk.jacketCoverage > 0.02 && !wk.extracted) {
          vis.shell.visible = true;
          (vis.shell.material as THREE.MeshStandardMaterial).opacity = 0.3 + 0.7 * wk.jacketCoverage;
        }
      }
      if (!firstJacketFired && wk.stage === "jacket") {
        firstJacketFired = true;
        fireBeat("first_extract");
      }
      if (wk.bone.def.id === "trex-skull" && wk.exposure >= 0.5 && !guessAsked && !fired.has("identify:tyrannosaurus-rex")) {
        maybeAskGuess();
      }
    }
    // context prompt + ribbon + plaque, per place
    if (!activeBeat) {
      if (place === "field") {
        const wk = nearestWork(3.4);
        if (wk?.stage === "jacket") hud.setPrompt(`Flip and lift the ${wk.bone.def.name}`, "E");
        else if (wk && (wk.stage === "ready" || wk.stage === "crack") && tool !== "brush")
          hud.setPrompt(`Brush the ${wk.bone.def.name}'s margin — tool 4 — to find the crack`, "4");
        else if (!mapped && floatState.found.size >= 3) hud.setPrompt("Lay the grid over the bone bed", "M");
        else if (!wk && floatState.found.size < 3 && !mapped) hud.setPrompt("Walk the slope. Read the float — fragments point upslope to their source.", "◎");
        else hud.setPrompt(null);
        // (the always-on macro ribbon is set below, for every place)
      } else if (place === "lab") {
        const wk = labBoneId ? works.get(labBoneId) : undefined;
        const prep = labBoneId ? preps.get(labBoneId) : undefined;
        if (wk && prep && prepLab) {
          if (!prep.jacketOpened) hud.setPrompt(`Hold Work on the ${wk.bone.def.name}'s jacket to open it`, "◎");
          else if (prepLab.canPiece()) hud.setPrompt(`Piece the recovered fragment back onto the ${wk.bone.def.name}`, "E");
          else if (prep.prepped) hud.setPrompt(`Mount the ${wk.bone.def.name} in the museum — its publication`, "E");
          else hud.setPrompt(`Air-scribe the ${wk.bone.def.name} — hold Work on the bone`, "◎");
        } else hud.setPrompt(null);
      } else {
        hud.setPlaque(museum ? museum.update(camera) : null);
        hud.setPrompt(null);
      }
    }
    const ribbon = macroRibbon();
    hud.setRibbon(ribbon);
    // protocol telemetry: stage transitions + objective changes, read
    // off the same ribbon/objective the player sees
    {
      const idx = ribbon.findIndex((s) => s.state === "current");
      if (idx >= 0 && idx !== telStageIdx) {
        if (telStageIdx >= 0 && idx > telStageIdx) tel.stageComplete(TEL_STAGES[telStageIdx]!);
        tel.stageStart(TEL_STAGES[idx]!);
        telStageIdx = idx;
      }
      const obj = computeObjective();
      if (obj !== telObjectiveText) {
        telObjectiveText = obj;
        tel.objective(`${place}:${TEL_STAGES[Math.max(0, telStageIdx)]}`);
      }
    }
    refreshStatus();
    refreshJournal();
    bag.state = {
      ...bag.state,
      live: {
        place, reputation, mounted: mountedIds.length, funding,
        labBone: labBoneId, labCover: labBoneId ? Math.round((preps.get(labBoneId) ? prepCoverMean(preps.get(labBoneId)!) : 1) * 100) / 100 : null,
        extracted: [...works.values()].filter((x) => x.extracted).length,
        cine: !!cine, beat: !!activeBeat,
        cineSeg: cine?.seg ?? -1, cineLine: cine?.line ?? -1,
        heldMs: advanceHeldAt ? Math.round(performance.now() - advanceHeldAt) : 0,
        lastKey,
      },
    };
    if (saveDirty) {
      saveDirty = false;
      void saveStore.autosave(collectSave()).catch(() => {});
    }
  }

  // The notebook guess: the player interprets BEFORE Marlowe confirms.
  let guessEl: HTMLDivElement | null = null;
  function maybeAskGuess(): void {
    if (guessAsked) return;
    guessAsked = true;
    guessEl = document.createElement("div");
    guessEl.style.cssText = "position:absolute;left:50%;transform:translateX(-50%);bottom:170px;z-index:6;background:rgba(16,14,11,.88);border:1px solid rgba(232,201,160,.3);border-radius:10px;color:#f0e6d6;padding:12px 16px;font-family:Georgia,serif;text-align:center;";
    guessEl.innerHTML = `<div style="margin-bottom:8px">Notebook — a skull is coming out of the sandstone. What is it?</div>`;
    for (const opt of ["Tyrannosaurus rex", "Triceratops", "Not enough showing yet"]) {
      const b = document.createElement("button");
      b.textContent = opt;
      b.style.cssText = "margin:0 4px;padding:7px 11px;font-family:Georgia,serif;cursor:pointer;background:rgba(232,201,160,.1);color:#f0e6d6;border:1px solid rgba(232,201,160,.35);border-radius:8px;";
      b.addEventListener("click", () => {
        guess = opt;
        tel.log("interpretation", {
          question_id: "identify:skull", choice: opt,
          correct: opt === "Tyrannosaurus rex",
        });
        notebook.push(opt === "Not enough showing yet"
          ? "Skull in the bed: I won't name it yet. Not enough showing."
          : `Skull in the bed: my call is ${opt}. The notebook keeps it, right or wrong.`);
        guessEl?.remove(); guessEl = null;
        saveDirty = true;
        fireBeat("identify:tyrannosaurus-rex");
        if (guess && guess !== "Not enough showing yet") {
          notebook.push(guess === "Tyrannosaurus rex"
            ? "Marlowe confirmed it in the field: rex. The guess stands."
            : "The tooth row settled it: rex, not Triceratops. The guess stays in the notebook — that's what it's for.");
        }
      });
      guessEl.appendChild(b);
    }
    rootEl.appendChild(guessEl);
  }

  // ---------- QA staging (?slice=1&qa=…) ----------
  function shotScene(name: string): void {
    renderer.render(activeScene, camera);
    bag.shots[name] = canvas.toDataURL("image/png");
  }
  /** The field loop, shared by all QA modes: prospect shot → grid →
   *  excavate the neck vertebra → jacket → flip. Drives the same
   *  functions the tools use. */
  async function qaFieldLoop(): Promise<{ wk: BoneWork; stageBeforeFlip: string }> {
    const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    const waitMesh = async (budgetMs = 25000) => {
      const t0 = performance.now();
      while (site.pending > 2 && performance.now() - t0 < budgetMs) await wait(120);
      bag.state = { ...bag.state, pendingAtWaitExit: site.pending };
    };
    const shot = (name: string) => {
      renderer.render(scene, camera);
      bag.shots[name] = canvas.toDataURL("image/png");
    };
    const progress = (phase: string, extra?: Record<string, unknown>) => {
      bag.state = { ...bag.state, progress: phase, ...extra };
    };
    {
      progress("mesh-wait");
      await waitMesh();
      progress("prospect");
      // A — prospecting: stand mid-slope, look down the float trail to the bed
      qaPose = { pos: new THREE.Vector3(-0.5, surfaceYAt(-0.5, 4.4) + 1.7, 4.4), look: new THREE.Vector3(7.6, 3.8, -0.5) };
      await wait(350);
      shot("prospect");

      // B — excavate the neck vertebra through the real dig path: clear
      // the top, then open a moat around and under it (that is how a real
      // pedestal forms, and how geometric exposure can pass 90% at all —
      // the underside points need air beneath them, not just above).
      const wk = works.get("trex-neck-vertebra")!;
      layGrid();
      const shovel = TOOL_SPECS.shovel!;
      const tB = performance.now();
      for (let iter = 0; iter < 420 && performance.now() - tB < 90000; iter++) {
        wk.exposure = wk.bone.probe.exposure(site.matrixAt);
        if (wk.exposure >= 0.92) break;
        for (let a = 0; a < 10; a++) {
          const ang = (a / 10) * Math.PI * 2;
          for (const rr of [0.15, 0.35, 0.55, 0.75]) {
            const x = wk.bone.centre.x + Math.cos(ang) * rr;
            const z = wk.bone.centre.z + Math.sin(ang) * rr;
            const top = surfaceYAt(x, z);
            if (top > wk.bone.centre.y - 0.1) {
              site.toolTick(new THREE.Vector3(x, top - 0.04, z), shovel.spec, 1, 0.05, "shovel");
            }
          }
        }
        // moat + under-neck passes every few rounds
        if (iter % 3 === 2) {
          for (let a = 0; a < 12; a++) {
            const ang = (a / 12) * Math.PI * 2;
            for (const rr of [0.3, 0.45, 0.6]) {
              const x = wk.bone.centre.x + Math.cos(ang) * rr;
              const z = wk.bone.centre.z + Math.sin(ang) * rr;
              site.digAt([x, wk.bone.centre.y - 0.28, z], 0.15, 1);
            }
          }
        }
        if (iter % 6 === 0) { progress("excavate", { exposure: Math.round(wk.exposure * 100) / 100, iter }); await wait(10); }
      }
      // B2 — trowel finishing (slice-2): the real vertebra's concavities
      // (arch, transverse processes) cannot be cleared by the shovel —
      // its probe-limited standoff is 0.288 m, so its carve sphere never
      // reaches into the clefts. A field-level harness replicating this
      // staging measured the shovel-only plateau at 0.776 exposure,
      // below the 90% jacketing gate; one trowel sweep (0.098 m
      // standoff) reached 0.986. So finish the way a player does: work
      // the dirt just outside each still-covered surface point with the
      // small tool. Same toolTick path, same 0.92 target — only the
      // tool changes.
      const trowel = TOOL_SPECS.trowel!;
      for (let sweep = 0; sweep < 6; sweep++) {
        wk.exposure = wk.bone.probe.exposure(site.matrixAt);
        if (wk.exposure >= 0.92) break;
        for (const p of wk.bone.probe.points) {
          const wpos = p.p.clone().applyMatrix4(wk.bone.probe.matrixWorld);
          const wn = p.n.clone().transformDirection(wk.bone.probe.matrixWorld);
          const probePos = wpos.clone().addScaledVector(wn, 0.02);
          if (site.matrixAt(probePos.x, probePos.y, probePos.z) > 0) continue;
          for (const off of [0.1, 0.06]) {
            site.toolTick(wpos.clone().addScaledVector(wn, off), trowel.spec, trowel.force, 0.05, "trowel");
          }
        }
        progress("trowel", { exposure: Math.round(wk.exposure * 100) / 100, sweep });
        await wait(10);
      }
      progress("excavated", { exposure: Math.round(wk.exposure * 100) / 100 });
      await waitMesh();
      wk.exposure = wk.bone.probe.exposure(site.matrixAt);
      qaPose = { pos: new THREE.Vector3(wk.bone.centre.x + 0.95, wk.bone.centre.y + 0.85, wk.bone.centre.z + 1.25), look: wk.bone.centre.clone() };
      await wait(350);
      shot("excavate");

      // C — jacketing, driven through the same progress functions the tools use
      progress("jacketing");
      advanceStage(wk, mapped);
      // brush the whole margin, including the crack site
      for (const p of wk.bone.probe.points) {
        const wp = p.p.clone().applyMatrix4(wk.bone.probe.matrixWorld);
        brushTick(wk, wp);
        consolidantTick(wk, wp.clone().addScaledVector(p.n.clone().transformDirection(wk.bone.probe.matrixWorld), 0.02));
      }
      advanceStage(wk, mapped);
      // trench the ring, then undercut the neck — direct field edits via
      // the same dig() routing the tools use (deterministic staging; the
      // tool path itself is already proven by the excavation above)
      for (let iter = 0; iter < 260; iter++) {
        wk.trenchFrac = measureTrench(wk, site.matrixAt);
        if (wk.trenchFrac >= 0.85) break;
        for (let a = 0; a < 14; a++) {
          const ang = (a / 14) * Math.PI * 2;
          const x = wk.bone.centre.x + Math.cos(ang) * (wk.bone.radius + 0.42);
          const z = wk.bone.centre.z + Math.sin(ang) * (wk.bone.radius + 0.42);
          const top = surfaceYAt(x, z);
          site.digAt([x, Math.max(top - 0.1, wk.bone.centre.y - 0.55), z], 0.17, 1);
        }
        if (iter % 8 === 0) await wait(10);
      }
      advanceStage(wk, mapped);
      for (let iter = 0; iter < 300; iter++) {
        wk.undercutFrac = measureUndercut(wk, site.matrixAt);
        if (wk.undercutFrac >= 0.75) break;
        for (let a = 0; a < 10; a++) {
          const ang = (a / 10) * Math.PI * 2;
          const x = wk.bone.centre.x + Math.cos(ang) * wk.bone.radius * 0.72;
          const z = wk.bone.centre.z + Math.sin(ang) * wk.bone.radius * 0.72;
          site.digAt([x, wk.bone.centre.y - wk.bone.radius * 0.62, z], 0.13, 1);
        }
        if (iter % 8 === 0) await wait(10);
      }
      advanceStage(wk, mapped);
      for (let i = 0; i < 24; i++) plasterTick(wk, wk.bone.centre.clone(), 1);
      advanceStage(wk, mapped);
      await waitMesh();
      const vis = boneVisuals.get(wk.bone.def.id);
      if (vis) {
        vis.shell.visible = true;
        (vis.shell.material as THREE.MeshStandardMaterial).opacity = 0.3 + 0.7 * wk.jacketCoverage;
      }
      qaPose = { pos: new THREE.Vector3(wk.bone.centre.x - 1.05, wk.bone.centre.y + 0.7, wk.bone.centre.z + 1.15), look: wk.bone.centre.clone() };
      await wait(350);
      shot("jacket");
      const stageBeforeFlip = wk.stage;
      if (wk.stage === "jacket") {
        // character verification inside the real flip path: pose the
        // crew member's solo lift on the jacketed bone and photograph
        // it before the flip itself runs (poses are cutscene dressing;
        // doFlip is the same call the player triggers). Marlowe is not
        // posed — she is a codec call now, not a lifter.
        setActiveBone(wk.bone.centre, wk.bone.radius);
        playPose("crew", "lift-second");
        qaPose = { pos: new THREE.Vector3(wk.bone.centre.x - 0.4, wk.bone.centre.y + 0.75, wk.bone.centre.z + 2.3), look: wk.bone.centre.clone() };
        await wait(350);
        shot("flip-lift");
        bag.state = { ...bag.state, characters: characterStats() };
        doFlip(wk.bone.def.id);
        releaseCutscenePoses();
      }
      progress("done", { stageBeforeFlip });

      bag.state = { ...bag.state,
        vertebra: {
          exposure: Math.round(wk.exposure * 100) / 100,
          crackFound: wk.crackFound,
          consolidant: Math.round(consolidantCoverage(wk) * 100) / 100,
          trench: Math.round(wk.trenchFrac * 100) / 100,
          undercut: Math.round(wk.undercutFrac * 100) / 100,
          jacket: Math.round(wk.jacketCoverage * 100) / 100,
          stageBeforeFlip, extracted: wk.extracted,
          integrity: Math.round(wk.bone.probe.integrity() * 100) / 100,
          flipLoss: Math.round(wk.flipLoss * 100) / 100,
        },
        reputation, publications,
        bonesTotal: works.size,
        // round-2 calibration trace (bone indices map to TREX_PARTIAL order)
        contactTrace: site.contactLog ?? undefined,
        boneOrder: TREX_PARTIAL.map((d) => d.id),
      };
      qaPose = null;
      return { wk, stageBeforeFlip };
    }
  }

  async function runQaStaging(): Promise<void> {
    try {
      const { wk, stageBeforeFlip } = await qaFieldLoop();
      bag.verdict = !bag.errors.length && wk.extracted && stageBeforeFlip === "jacket"
        ? "SLICE-QA: PASS" : "SLICE-QA: FAIL";
    } catch (e) {
      bag.errors.push(e instanceof Error ? `${e.message} :: ${e.stack?.split("\n")[0] ?? ""}` : String(e));
      bag.verdict = "SLICE-QA: FAIL";
    }
    qaPose = null;
  }

  /** ?qa=finish: the WHOLE finished loop — field → prep lab → museum. */
  async function runQaFinish(): Promise<void> {
    const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    const rep: Record<string, unknown> = { mode: "finish", startedAt: new Date().toISOString() };
    try {
      const { wk } = await qaFieldLoop();
      const bone = wk.bone;
      const prep = preps.get(bone.def.id)!;
      rep.fieldCondition = Math.round((fieldCondition.get(bone.def.id) ?? 0) * 100) / 100;
      rep.reputationAfterFlip = reputation;
      // ---- prep lab ----
      setPlace("lab");
      rep.labBone = labBoneId;
      await wait(400);
      shotScene("lab-arrival");
      const centre = new THREE.Vector3(0, 1.26, 0);
      for (let i = 0; i < 40 && !prep.jacketOpened; i++) {
        prepLab!.update(0.1, new THREE.Vector3(0, 1.3, 1.2), new THREE.Vector3(0, -0.05, -1).normalize(), true);
        await wait(10);
      }
      rep.jacketOpened = prep.jacketOpened;
      bone.geometry.computeBoundingSphere();
      const s = 0.30 / (bone.geometry.boundingSphere?.radius ?? bone.radius);
      for (let pass = 0; pass < 4 && prepCoverMean(prep) > 0.02; pass++) {
        for (const p of bone.probe.points) {
          const lp = centre.clone().addScaledVector(p.p, s);
          const origin = lp.clone().addScaledVector(p.n, 0.5);
          prepLab!.update(0.05, origin, p.n.clone().negate(), true);
        }
        await wait(10);
      }
      rep.labCoverRemaining = Math.round(prepCoverMean(prep) * 100) / 100;
      if (prepLab!.canPiece()) rep.pieced = prepLab!.pieceFragment();
      // the frame loop's completion check sets `prepped` — give it frames
      for (let i = 0; i < 30 && !prep.prepped; i++) await wait(100);
      rep.prepped = prep.prepped;
      rep.postPrepCondition = Math.round(bone.probe.integrity() * 100) / 100;
      shotScene("lab-prepped");
      // ---- museum ----
      doMount(bone.def.id);
      rep.mounted = mountedIds.length;
      rep.reputation = reputation;
      rep.publications = publications;
      rep.fundingAwarded = fundingAwarded;
      rep.funding = funding;
      await wait(500);
      shotScene("museum-display");
      rep.loadMs = bag.state?.loadMs;
      rep.sdfMissing = bag.state?.sdfMissing;
      rep.postChain = bag.state?.postChain;
      rep.softwareGL = bag.state?.softwareGL;
      bag.qa = rep;
      bag.verdict = !bag.errors.length && wk.extracted && prep.prepped && mountedIds.length >= 1 && publications.length >= 1
        ? "FINISH-QA: PASS" : "FINISH-QA: FAIL";
    } catch (e) {
      rep.error = e instanceof Error ? `${e.message} :: ${e.stack?.split("\n")[0] ?? ""}` : String(e);
      bag.qa = rep;
      bag.verdict = "FINISH-QA: FAIL";
    }
    qaPose = null;
  }

  /** ?qa=savemake: stage an extracted vertebra, autosave, and expose the
   *  export envelope so the external runner can drive reload + import. */
  async function runQaSaveMake(): Promise<void> {
    const rep: Record<string, unknown> = { mode: "savemake", startedAt: new Date().toISOString() };
    try {
      await qaFieldLoop();
      await saveStore.autosave(collectSave()).catch(() => {});
      const file = await prepareExportV2(collectSave());
      const text = await file.text();
      bag.state = { ...bag.state, exportText: text, exportBytes: text.length };
      rep.saved = true;
      bag.qa = rep;
      bag.verdict = "SAVEMAKE: DONE";
    } catch (e) {
      rep.error = e instanceof Error ? `${e.message} :: ${e.stack?.split("\n")[0] ?? ""}` : String(e);
      bag.qa = rep;
      bag.verdict = "SAVEMAKE: FAIL";
    }
    qaPose = null;
  }

  /** ?qa=characters: staged verification of the character presentation
   *  as it stands since 2026-12-23 — Marlowe arrives ONLY as a codec
   *  call (the voiced welcome beat must open the panel and step closed;
   *  characterStats must report her as codec with zero triangles), and
   *  the one 3D character left in the field, the crew member, works
   *  the jacket lift alone. The lab and museum are photographed
   *  without her: she is on the radio, not in the room. */
  async function runQaCharacters(): Promise<void> {
    const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    const rep: Record<string, unknown> = { mode: "characters", startedAt: new Date().toISOString() };
    const shot = (name: string) => {
      renderer.render(activeScene, camera);
      bag.shots[name] = canvas.toDataURL("image/png");
    };
    try {
      const wk = works.get("trex-neck-vertebra")!;
      const c = wk.bone.centre;
      const r = wk.bone.radius;
      // wait for the field meshing to settle so shots are clean
      const t0 = performance.now();
      while (site.pending > 2 && performance.now() - t0 < 25000) await wait(120);
      // the Rodin player model loads async (inlined GLB) — the lift
      // and the gallery below need it in hand before they stage.
      rep.playerReady = await whenPlayerReady(30000);

      // 1 — the codec: fire the (voiced) welcome beat; the panel must
      // open, and stepping the dialogue must close it again.
      fireBeat("welcome");
      await wait(500);
      rep.codecVisibleDuringBeat = hud.dialogueVisible;
      for (let i = 0; i < 12 && hud.dialogueVisible; i++) { advanceDialogue(); await wait(60); }
      rep.codecClosedAfterAdvance = !hud.dialogueVisible;

      // 2 — the lift: shell on, the crew member's hands on the jacket
      const vis = boneVisuals.get(wk.bone.def.id);
      if (vis) {
        vis.shell.visible = true;
        (vis.shell.material as THREE.MeshStandardMaterial).opacity = 1;
      }
      poseLiftAtField(c, r);
      qaPose = { pos: new THREE.Vector3(c.x - 0.4, c.y + 0.8, c.z + 2.35), look: c.clone() };
      await wait(400);
      shot("flip-lift");
      qaPose = { pos: new THREE.Vector3(c.x - r - 0.62, c.y + 0.52, c.z + 0.6), look: c.clone().add(new THREE.Vector3(-r * 0.6, 0.1, 0)) };
      await wait(300);
      shot("lift-hands");
      if (vis) vis.shell.visible = false;
      releaseCutscenePoses();

      // 2b — PLAYER GALLERY: stage the Rodin player through every
      // shipped clip beside the bone, one screenshot per clip. Clips
      // absent from the build are skipped (stats report the truth).
      {
        const galleryClips: Array<{ clip: string; at?: number }> = [
          { clip: "Idle" }, { clip: "Walk" }, { clip: "ShovelDig" },
          { clip: "PickSwing" }, { clip: "CarryCrate" },
          { clip: "CrouchInspect", at: 0.44 }, { clip: "BigJump", at: 0.42 },
          { clip: "KneelDig" }, { clip: "BrushStroke" },
        ];
        const gpos = new THREE.Vector3(c.x - r - 1.6, 0, c.z + 0.3);
        gpos.y = surfaceYAt(gpos.x, gpos.z);
        rep.playerGallery = [] as string[];
        for (const g of galleryClips) {
          if (!playerClipNames().includes(g.clip)) continue;
          if (!stagePlayerClip(g.clip, { pos: gpos, yaw: -Math.PI / 4 }, g.at)) continue;
          qaPose = {
            pos: new THREE.Vector3(gpos.x - 2.3, gpos.y + 1.35, gpos.z + 2.3),
            look: new THREE.Vector3(gpos.x, gpos.y + 0.95, gpos.z),
          };
          await wait(g.at !== undefined ? 200 : 700);
          shot(`player-${g.clip.toLowerCase()}`);
          (rep.playerGallery as string[]).push(g.clip);
        }
        releaseCutscenePoses();
      }

      // 3 — prep lab with the vertebra entered directly (jacket
      // opened): the bench stands empty — no Marlowe at the scribe.
      setPlace("lab");
      {
        const prep = preps.get(wk.bone.def.id)!;
        prep.jacketOpened = true;
        prepLab!.enter(wk.bone, wk, prep);
        setCharacterPlace("lab");
      }
      await wait(400);
      qaPose = { pos: new THREE.Vector3(1.75, 1.62, 1.95), look: new THREE.Vector3(0.2, 1.18, 0) };
      await wait(300);
      shot("lab-bench");

      // 4 — museum: the hall, no guide standing in it
      setPlace("museum");
      await wait(300);
      qaPose = { pos: new THREE.Vector3(-1.15, 1.55, 3.6), look: new THREE.Vector3(-2.2, 1.3, 2.6) };
      await wait(300);
      shot("museum-hall");

      rep.stats = characterStats();
      const stats = rep.stats as { marloweTris?: number; marlowePresentation?: string };
      bag.qa = rep;
      bag.verdict = !bag.errors.length
        && rep.codecVisibleDuringBeat === true
        && rep.codecClosedAfterAdvance === true
        && stats.marloweTris === 0
        && stats.marlowePresentation === "codec"
        ? "CHARACTERS-QA: PASS" : "CHARACTERS-QA: FAIL";
    } catch (e) {
      rep.error = e instanceof Error ? `${e.message} :: ${e.stack?.split("\n")[0] ?? ""}` : String(e);
      bag.qa = rep;
      bag.verdict = "CHARACTERS-QA: FAIL";
    }
    qaPose = null;
  }

  void build();
  requestAnimationFrame(frame);
}
