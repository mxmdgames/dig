/**
 * Type declarations for the vendored real-audio.js (real field recordings).
 * Signatures mirror the source module exactly; see real-audio.js and the
 * audio branch's README.md for semantics.
 */

/** Materials understood by the module (per its header docs). */
export type RealAudioMaterial =
  | 'topsoil'
  | 'sediment'
  | 'sandstone'
  | 'shale'
  | 'limestone'
  | 'deep'
  | 'fossil';

/** Tools understood by playDig (header docs; 'brush'/'drill' also affect the fossil knock path). */
export type RealAudioTool = 'shovel' | 'pickaxe' | 'hammer' | 'brush' | 'drill';

export interface PlayDigOpts {
  depth?: number;
  big?: boolean;
}

export interface PlayBrushOpts {
  depth?: number;
  onBone?: boolean;
  onRock?: boolean;
}

export interface DepthOpts {
  depth?: number;
}

/** Ambience rig returned by startAmbience; setWind rides the wind layer (0..1). */
export interface AmbienceRig {
  setWind: (strength: number) => void;
}

/**
 * Vendored-copy addition (the one deliberate deviation): override the base
 * URL clips are fetched from. Accepts a string or URL. Call before initAudio().
 */
export function setClipBase(url: string | URL): void;

/** Create/resume the shared AudioContext and start clip loading. Safe to call repeatedly. Returns the context. */
export function initAudio(): AudioContext;

/** Resolves when every available clip is decoded. Safe to ignore. */
export function audioReady(): Promise<void>;

/** One dig stroke. Material 'fossil' plays the real bone knock regardless of tool. */
export function playDig(material?: string, tool?: string, opts?: PlayDigOpts): void;

/** Precision trowel work. */
export function playTrowel(opts?: DepthOpts): void;

/** Brush strokes; onBone uses the gritty chip-sweep set and may add a faint knock tick. */
export function playBrush(opts?: PlayBrushOpts): void;

/** Scatter of falling pebbles/clods. */
export function playPebbles(count?: number, material?: string, depth?: number): void;

/** Dirt/rock collapse. size 0..1 scales level and weight. */
export function playCollapse(size?: number, material?: string, depth?: number): void;

/** Start the powered-drill loop (real electric drill recording). Load follows material. */
export function drillStart(material?: string): void;

/** Stop the powered-drill loop. */
export function drillStop(): void;

/** Battery sag: droops the drill rate in the last 20% of charge. charge 0..1. */
export function drillBattery(charge: number): void;

/** Start the air-scribe loop (pneumatic chisel family recording). */
export function scribeStart(material?: string): void;

/** Stop the air-scribe loop. */
export function scribeStop(): void;

/** A single pneumatic chisel burst — one careful tap of the scribe. */
export function playScribeTap(opts?: DepthOpts): void;

/** Discovery confirmation: one soft, low real knock (deliberately not a musical cue). 1s lockout. */
export function playDiscoveryCue(rarity?: string, depth?: number): void;

/** Footsteps on dirt/gravel. */
export function playFootstep(material?: string, depth?: number): void;

/** Camp foley: metal bucket, tool drop, or can ting. */
export function playClink(kind?: 'tool' | 'bucket' | 'ting' | string): void;

/** Tent canvas gust: a few seconds of the real canvas recording. */
export function playCanvas(): void;

/** Journal page turn (real paper). */
export function playPage(): void;

/** Start the pencil-writing loop. */
export function pencilStart(): void;

/** Stop the pencil-writing loop. */
export function pencilStop(): void;

/**
 * Start an ambience bed: 'surface' | 'camp' | 'night' | 'underground'.
 * Returns the rig (with setWind) or undefined if audio is unavailable.
 */
export function startAmbience(mode?: string, depth?: number): AmbienceRig | undefined;

/** Stop the current ambience bed, fading over `fade` seconds. */
export function stopAmbience(fade?: number): void;
