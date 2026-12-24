/**
 * sfx.ts — the slice's facade over the vendored real-recordings engine
 * (real-audio.js, real CC0 field recordings; see that file's header).
 *
 * Every function here is no-throw: audio must never break digging.
 * Initialisation is lazy — the first call from any function runs
 * initSfx(), which points the clip loader at the clips Vite copied from
 * public/audio/clips/ and starts the engine. Browsers require a user
 * gesture before an AudioContext can run, so callers should still call
 * initSfx() from their first pointer/key handler; lazy init is only a
 * safety net (the engine resumes the context on later initAudio calls).
 */

import * as RA from './real-audio.js';

export type DigMaterial = 'topsoil' | 'sediment' | 'sandstone';
export type DigTool = 'shovel' | 'pick' | 'trowel' | 'brush';
export type AmbienceMode = 'surface' | 'camp' | 'night';

let initialised = false;
let lastDigAt = 0;
let lastStepAt = 0;

/** Minimum gap between dig sounds, so a 20 Hz tool tick can't machine-gun clips. */
const DIG_THROTTLE_MS = 90;
/** Minimum gap between footsteps. */
const STEP_THROTTLE_MS = 180;

/** Call on the first user gesture. Idempotent and no-throw. */
export function initSfx(): void {
  try {
    if (!initialised) {
      initialised = true;
      // Clips live in Vite's public/ dir, served relative to the page:
      // <page-dir>audio/clips/<file>. document.baseURI tracks the page
      // URL, so this works from any subpath (e.g. /dig/game/).
      RA.setClipBase(new URL('audio/clips/', document.baseURI));
    }
    RA.initAudio();
  } catch {
    /* audio unavailable — stay silent, never break the game */
  }
}

function ensureInit(): void {
  if (!initialised) initSfx();
  else {
    // Keep the context resumed if the browser suspended it.
    try {
      RA.initAudio();
    } catch {
      /* ignore */
    }
  }
}

/**
 * One dig stroke. 'brush' and 'trowel' have their own dedicated
 * recordings in the module; 'shovel'/'pick' map to playDig's
 * 'shovel'/'pickaxe' tools.
 */
export function digSound(material: DigMaterial, tool: DigTool): void {
  try {
    const now = performance.now();
    if (now - lastDigAt < DIG_THROTTLE_MS) return;
    lastDigAt = now;
    ensureInit();
    if (tool === 'brush') RA.playBrush({});
    else if (tool === 'trowel') RA.playTrowel();
    else RA.playDig(material, tool === 'pick' ? 'pickaxe' : 'shovel');
  } catch {
    /* ignore */
  }
}

/** Brush stroke; onBone switches to the gritty dirt-off-bone set. */
export function brushSound(onBone: boolean): void {
  try {
    ensureInit();
    RA.playBrush({ onBone });
  } catch {
    /* ignore */
  }
}

/**
 * The bone knock. The module documents playDig with material 'fossil'
 * as exactly this: a real hollow knock, regardless of tool. 'hammer'
 * gives it full weight (no brush softening, no pickaxe debris).
 */
export function chipSound(): void {
  try {
    ensureInit();
    RA.playDig('fossil', 'hammer');
  } catch {
    /* ignore */
  }
}

/** Footstep on dirt/gravel (material name as in the module, e.g. 'topsoil'). */
export function footstep(material?: string): void {
  try {
    const now = performance.now();
    if (now - lastStepAt < STEP_THROTTLE_MS) return;
    lastStepAt = now;
    ensureInit();
    RA.playFootstep(material ?? 'topsoil');
  } catch {
    /* ignore */
  }
}

/** Journal page turn. */
export function pageSound(): void {
  try {
    ensureInit();
    RA.playPage();
  } catch {
    /* ignore */
  }
}

/** Discovery confirmation (one soft real knock; the module rate-limits it). */
export function discoveryCue(): void {
  try {
    ensureInit();
    RA.playDiscoveryCue();
  } catch {
    /* ignore */
  }
}

/** Start the air-scribe loop. */
export function scribeStart(): void {
  try {
    ensureInit();
    RA.scribeStart();
  } catch {
    /* ignore */
  }
}

/** Stop the air-scribe loop. */
export function scribeStop(): void {
  try {
    RA.scribeStop();
  } catch {
    /* ignore */
  }
}

/** One careful air-scribe tap. */
export function scribeTap(): void {
  try {
    ensureInit();
    RA.playScribeTap();
  } catch {
    /* ignore */
  }
}

/** Jacket/plaster handling: the real tent-canvas recording. */
export function canvasSound(): void {
  try {
    ensureInit();
    RA.playCanvas();
  } catch {
    /* ignore */
  }
}

/** Start an ambience bed: surface wind/birds, camp, or night crickets. */
export function startAmbience(mode: AmbienceMode): void {
  try {
    ensureInit();
    RA.startAmbience(mode);
  } catch {
    /* ignore */
  }
}

/** Stop the current ambience bed. */
export function stopAmbience(): void {
  try {
    RA.stopAmbience();
  } catch {
    /* ignore */
  }
}
