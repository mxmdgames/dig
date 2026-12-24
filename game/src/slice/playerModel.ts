/**
 * playerModel.ts — the Rodin player character, runtime side.
 *
 * The model (game LOD: 57,500 tris, 52-bone Mixamo-style rig, 1.80 m)
 * ships inlined as base64 in ./playerModelData (a separate lazy chunk:
 * the GitHub Pages push route is text-only with a per-file cap, so the
 * GLB cannot travel as a binary asset). It is decoded and parsed once,
 * on first use, and driven through a THREE.AnimationMixer.
 *
 * Clips are baked IN-PLACE in the finalize pass; the true character-
 * origin displacement of the root-motion clips (Walk / BigJump /
 * CarryCrate) lives in the manifest (PLAYER_ROOT_MOTION) so a caller
 * that wants travel can apply dx/dz over the clip duration itself.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

export interface RootMotionEntry {
  duration_s: number;
  root_dx: number;
  root_dz: number;
  in_place: boolean;
}

export interface PlayerHandle {
  group: THREE.Group;
  ready: boolean;
  triangles: number;
  clips: string[];
  rootMotion: Record<string, RootMotionEntry>;
  readyPromise: Promise<boolean>;
  /** characters.ts rig-adapter names: "hand.L" | "hand.R". */
  bone(name: string): THREE.Object3D | null;
  hasClip(name: string): boolean;
  playClip(name: string, fade?: number): void;
  /** Freeze the clip at fraction t01 of its duration (staged poses). */
  sampleClip(name: string, t01: number): void;
  stopClips(): void;
  /** Reach layer for the contact solver: dy <= 0 crouches the whole
   *  figure a little and pitches it forward (feet stay near planted
   *  because the offset is partial). */
  setReach(dy: number): void;
  update(dt: number): void;
}

const BONE_ALIASES: Record<string, string> = {
  "hand.L": "LeftHand",
  "hand.R": "RightHand",
};

export function createPlayerCharacter(): PlayerHandle {
  const group = new THREE.Group();
  group.name = "player-rodin";
  const reachGroup = new THREE.Group();
  group.add(reachGroup);

  let mixer: THREE.AnimationMixer | null = null;
  let root: THREE.Object3D | null = null;
  const actions = new Map<string, THREE.AnimationAction>();
  const byName = new Map<string, THREE.Object3D>();
  let current: THREE.AnimationAction | null = null;

  const handle: PlayerHandle = {
    group,
    ready: false,
    triangles: 0,
    clips: [],
    rootMotion: {},
    readyPromise: Promise.resolve(false),
    bone(name) {
      const want = BONE_ALIASES[name] ?? name;
      return byName.get(want) ?? null;
    },
    hasClip(name) {
      return actions.has(name);
    },
    playClip(name, fade = 0.15) {
      const next = actions.get(name);
      if (!next || !mixer) return;
      next.enabled = true;
      next.paused = false;
      next.setLoop(THREE.LoopRepeat, Infinity);
      if (current && current !== next) {
        next.reset().fadeIn(fade).play();
        current.fadeOut(fade);
      } else if (current !== next) {
        next.reset().fadeIn(fade).play();
      }
      current = next;
    },
    sampleClip(name, t01) {
      const a = actions.get(name);
      if (!a || !mixer) return;
      for (const other of actions.values()) {
        if (other !== a) other.stop();
      }
      a.enabled = true;
      a.setLoop(THREE.LoopOnce, 1);
      a.reset();
      a.time = THREE.MathUtils.clamp(t01, 0, 1) * (a.getClip().duration || 0);
      a.paused = true;
      a.play();
      mixer.update(0);
      current = a;
    },
    stopClips() {
      for (const a of actions.values()) a.stop();
      current = null;
    },
    setReach(dy) {
      reachGroup.position.y = dy * 0.55;
      reachGroup.rotation.x = -dy * 0.3;
    },
    update(dt) {
      if (mixer && dt > 0) mixer.update(dt);
    },
  };

  handle.readyPromise = (async () => {
    try {
      const data = await import("./playerModelData");
      handle.rootMotion = data.PLAYER_ROOT_MOTION as Record<string, RootMotionEntry>;
      const b64 = await data.loadPlayerGlbB64();
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const loader = new GLTFLoader();
      const gltf = await loader.parseAsync(bytes.buffer as ArrayBuffer, "");
      root = gltf.scene;
      root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          o.castShadow = true;
          const geo = (o as THREE.Mesh).geometry;
          const idx = geo.getIndex();
          handle.triangles += (idx ? idx.count : geo.getAttribute("position").count) / 3;
        }
        if (o.name) byName.set(o.name, o);
      });
      reachGroup.add(root);
      mixer = new THREE.AnimationMixer(root);
      for (const clip of gltf.animations) {
        actions.set(clip.name, mixer.clipAction(clip));
        handle.clips.push(clip.name);
      }
      handle.ready = true;
      handle.playClip("Idle", 0);
      return true;
    } catch (err) {
      // The caller (characters.ts) reports readiness honestly through
      // characterStats; a failed load leaves the crew simply absent
      // rather than breaking the scene.
      console.error("[playerModel] load failed", err);
      return false;
    }
  })();

  return handle;
}
