/**
 * VENDORED COPY — deliberate deviation notice (the ONLY one):
 * This file is a verbatim copy of modules/real-audio/real-audio.js from
 * the audio branch, EXCEPT for one documented adaptation: an exported
 * setClipBase(url) function (see below, next to loadClips) that lets the
 * host app override the base URL clips are fetched from. The original
 * loader resolves clips from `new URL('./clips/', import.meta.url)`,
 * which points inside the source tree and breaks once Vite bundles this
 * module (the bundled file no longer sits beside a clips/ folder). The
 * slice app serves clips from its Vite public/ directory instead and
 * calls setClipBase() before initAudio(). When setClipBase() has not
 * been called, loadClips() keeps the original behaviour exactly.
 * No other changes have been made to this copy.
 *
 * BREAKING GROUND — real-audio: sample-based sound engine.
 *
 * Drop-in replacement for audio/webaudio-recipes.js. Same exported API,
 * but every sound is a REAL FIELD RECORDING (CC0, Freesound — see
 * manifest.json for the per-clip source + license table) instead of a
 * synthesized approximation. The owner asked for "sounds found at actual
 * sites, not random game sounds": a shovel here is a shovel, recorded
 * digging real dirt; the bone knock is a real hollow knock.
 *
 * What is NOT a recording (and never pretends to be):
 *  - The master chain (gain + compressor) and the cave bus (feedback
 *    delay + lowpass). Those are the *room*, not sounds — the old pack's
 *    location treatment, kept so the same recording sounds open on the
 *    surface and enclosed underground.
 *  - Per-material shading: playback rate, a lowpass, and level. A
 *    recording of a pickaxe in a garden does not change what it *is*
 *    when it plays 6% slower in shale; filters are mixing, not synthesis.
 *
 * Deliberate design change — the discovery cue: the old pack played a
 * soft two-note marimba motif. The north star says no gamey stingers:
 * the discovery moment is carried by the real bone knock (playDig with
 * material 'fossil') and Marlowe's voice. playDiscoveryCue() therefore
 * plays one soft, low real knock as confirmation — nothing musical.
 *
 * Usage (identical to the old pack):
 *   import { playDig, playBrush, startAmbience } from './real-audio.js';
 *   initAudio();                       // first user gesture; starts clip loading
 *   await audioReady();                // optional: resolves when clips are decoded
 *   playDig('sandstone', 'pickaxe', { depth: 4 });
 *   playDig('fossil', 'shovel');       // bone knock
 *   playBrush({ onBone: true });
 *   startAmbience('surface');
 *
 * Materials: 'topsoil' | 'sediment' | 'sandstone' | 'shale' |
 *            'limestone' | 'deep' | 'fossil'
 * Tools:     'shovel' | 'pickaxe' | 'hammer'
 */

let ctx = null;
let master, caveBus, caveGain;
let ambienceRig = null;   // current ambience rig
let drillRig = null;      // active drill loop
let scribeRig = null;     // active air-scribe loop
let pencilRig = null;     // active pencil loop
let lastCueAt = 0;
let warnedMissing = new Set();

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

/** Clip groups: role -> candidate files in ./clips/. Missing files are
 *  skipped at load; a group with zero loaded clips no-ops (see README —
 *  currently every group has at least one verified real recording). */
const CLIPS = {
  digShovel:  ['dig_shovel_1.mp3', 'dig_shovel_2.mp3', 'dig_shovel_3.mp3',
               'dig_shovel_4.mp3', 'dig_shovel_5.mp3', 'dig_shovel_6.mp3',
               'dig_shovel_7.mp3', 'dig_shovel_whole.mp3'],
  digPickaxe: ['dig_pickaxe_1.mp3', 'dig_pickaxe_2.mp3', 'dig_pickaxe_3.mp3'],
  pickHit:    ['dig_pickaxe_hit.mp3'],           // pickaxe on metal — the limestone skid/clink
  digHammer:  ['dig_hammer_1.mp3', 'dig_hammer_2.mp3', 'dig_hammer_hit.mp3'],
  trowel:     ['trowel_1.mp3', 'trowel_2.mp3', 'trowel_3.mp3', 'trowel_4.mp3', 'trowel_5.mp3'],
  brush:      ['brush_1.mp3', 'brush_2.mp3', 'brush_3.mp3'],
  brushGrit:  ['brush_4.mp3', 'brush_5.mp3'],    // sweeping chips — dirt off a hard surface
  knock:      ['knock_1.mp3', 'knock_2.mp3', 'knock_single.mp3'],
  pebblesFall: ['pebbles_fall_1.mp3', 'pebbles_fall_2.mp3', 'pebbles_fall_3.mp3'],
  pebblesPour: ['pebbles_pour.mp3'],
  collapse:   ['collapse_1.mp3', 'collapse_2.mp3'],
  step:       ['step_1.mp3', 'step_2.mp3', 'step_3.mp3', 'step_4.mp3', 'step_5.mp3', 'step_6.mp3'],
  clinkTing:  ['clink_ting_1.mp3', 'clink_ting_2.mp3'],
  clinkBucket: ['clink_bucket.mp3'],
  clinkTool:  ['clink_tool.mp3'],
  page:       ['page_turn.mp3', 'page_1.mp3', 'page_2.mp3'],
  drillLoop:  ['drill_loop_1.mp3', 'drill_loop_2.mp3'],
  scribeLoop: ['scribe_loop_1.mp3', 'scribe_loop_2.mp3'],
  scribeTap:  ['scribe_tap.mp3'],
  pencilLoop: ['pencil_loop_1.mp3', 'pencil_loop_2.mp3'],
  windLoop:   ['wind_loop.mp3'],
  birdsLoop:  ['birds_loop.mp3'],
  nightLoop:  ['night_loop.mp3'],
  caveLoop:   ['cave_loop.mp3'],
  canvasLoop: ['canvas_loop.mp3'],
};

const buffers = {};       // group -> [AudioBuffer]
let readyPromise = null;

/* --- Vendored adaptation: clip-base override (see header notice) --- */
let clipBaseOverride = null;
/**
 * Override the base URL loadClips() fetches clips from. Accepts a string
 * or URL; a trailing '/' is added if missing (the value is used as a
 * base for resolving individual clip file names). Call BEFORE
 * initAudio() — loading starts there. Default (never called): the
 * original `new URL('./clips/', import.meta.url)` behaviour.
 */
export function setClipBase(url) {
  const s = String(url);
  clipBaseOverride = s.endsWith('/') ? s : s + '/';
}
/* --- End of vendored adaptation --- */

async function loadClips() {
  const base = clipBaseOverride
    ? new URL(clipBaseOverride)
    : new URL('./clips/', import.meta.url);
  const jobs = [];
  for (const [group, files] of Object.entries(CLIPS)) {
    buffers[group] = [];
    for (const file of files) {
      jobs.push((async () => {
        try {
          const res = await fetch(new URL(file, base));
          if (!res.ok) return;
          const buf = await ctx.decodeAudioData(await res.arrayBuffer());
          buffers[group].push(buf);
        } catch (e) { /* missing clip: group just has fewer variations */ }
      })());
    }
  }
  await Promise.all(jobs);
}

/** Resolves when every available clip is decoded. Safe to ignore —
 *  play calls before load simply stay silent, like a tool not yet lifted. */
export function audioReady() { return readyPromise || Promise.resolve(); }

/** Create/resume the shared context and the master + cave chains. Safe to call repeatedly. */
export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return ctx; }
  const AC = window.AudioContext || window.webkitAudioContext;
  ctx = new AC();

  master = ctx.createGain(); master.gain.value = 0.9;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.24;
  master.connect(comp); comp.connect(ctx.destination);

  // Cave bus: the room, not a sound. Feedback delay + lowpass tail,
  // level driven by depth (0 on the surface, up underground).
  caveGain = ctx.createGain(); caveGain.gain.value = 0;
  const caveFilter = ctx.createBiquadFilter(); caveFilter.type = 'lowpass'; caveFilter.frequency.value = 1400;
  const delay = ctx.createDelay(1); delay.delayTime.value = 0.16;
  const fb = ctx.createGain(); fb.gain.value = 0.42;
  const wet = ctx.createGain(); wet.gain.value = 0.8;
  caveBus = ctx.createGain();
  caveBus.connect(caveGain); caveGain.connect(caveFilter);
  caveFilter.connect(delay); delay.connect(fb); fb.connect(caveFilter);
  caveFilter.connect(wet); wet.connect(master);

  readyPromise = loadClips();
  return ctx;
}

function depthAmt(depth = 0) { return Math.min(0.55, Math.max(0, depth) * 0.09); }

/** Play one loaded clip from a group. Returns false if the group is empty. */
function voice(group, { rate = 1, gain = 0.5, depth = 0, dark = 0, delay = 0, pan = 0 } = {}) {
  const bufs = buffers[group];
  if (!bufs || !bufs.length) {
    if (!warnedMissing.has(group)) { warnedMissing.add(group); console.warn(`[real-audio] no clips loaded for "${group}"`); }
    return false;
  }
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = pick(bufs);
  src.playbackRate.value = rate * rand(0.94, 1.06);
  let node = src;
  if (dark > 0) { // depth/material darkening — a mixing treatment
    const f = ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.value = 9000 - dark * 6500;
    node.connect(f); node = f;
  }
  const g = ctx.createGain(); g.gain.value = gain * rand(0.88, 1.12);
  node.connect(g);
  let out = g;
  if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); out = p; }
  out.connect(master);
  const amt = depthAmt(depth);
  if (amt > 0.01) { const cg = ctx.createGain(); cg.gain.value = amt; out.connect(cg); cg.connect(caveBus); }
  src.start(t);
  return true;
}

/** Per-material shading of real recordings: rate + darkness + level.
 *  The recording stays itself; this is how one pickaxe speaks in six rocks. */
const MAT_SHADE = {
  topsoil:   { rate: 0.96, dark: 0.25, gain: 1.0 },
  sediment:  { rate: 0.94, dark: 0.35, gain: 1.0 },
  sandstone: { rate: 1.02, dark: 0.10, gain: 1.0 },
  shale:     { rate: 1.06, dark: 0.05, gain: 0.95 },
  limestone: { rate: 1.10, dark: 0.0,  gain: 1.0 },
  deep:      { rate: 0.90, dark: 0.45, gain: 1.05 },
};

/**
 * One dig stroke. Hitting fossil (material 'fossil') plays the real bone
 * knock regardless of tool — the teaching sound. Aggressive tools on bone
 * add real falling rock chips: damage made audible, no synth crackle.
 */
export function playDig(material = 'topsoil', tool = 'shovel', opts = {}) {
  if (!initAudio()) return;
  const depth = opts.depth || 0;

  if (material === 'fossil') {
    voice('knock', { rate: tool === 'brush' ? 1.25 : 1.0, gain: tool === 'brush' ? 0.25 : 0.85, depth });
    if (tool === 'pickaxe' || tool === 'drill')
      voice('pebblesFall', { rate: 1.3, gain: 0.30, depth, delay: 0.03 });
    else if (tool === 'shovel')
      voice('pebblesFall', { rate: 1.3, gain: 0.15, depth, delay: 0.03 });
    return;
  }

  const s = MAT_SHADE[material] || MAT_SHADE.topsoil;

  if (tool === 'shovel') {
    if (material === 'limestone') {
      // Wrong tool on hard rock: metallic skid + dull clink, almost no scrape.
      voice('pickHit', { rate: 1.0, gain: 0.5, depth });
      voice('digShovel', { rate: 1.15, gain: 0.18, depth, dark: 0.1 });
    } else {
      voice('digShovel', { rate: s.rate, gain: 0.75 * s.gain, depth, dark: s.dark });
    }
  } else if (tool === 'pickaxe') {
    voice('digPickaxe', { rate: s.rate, gain: 0.85 * s.gain, depth, dark: s.dark * 0.7 });
    if (opts.big || material === 'sandstone' || material === 'shale')
      setTimeout(() => playPebbles(3, material, depth), 90);
  } else if (tool === 'hammer') {
    voice('digHammer', { rate: s.rate * 1.05, gain: 0.8 * s.gain, depth, dark: s.dark * 0.7 });
    if (material === 'shale')
      voice('pebblesFall', { rate: 1.35, gain: 0.22, depth, delay: 0.05 });
  }
}

/** Precision trowel work (extra beyond the old API — Delicate Work's hand tool). */
export function playTrowel(opts = {}) {
  if (!initAudio()) return;
  voice('trowel', { rate: rand(0.95, 1.08), gain: 0.6, depth: opts.depth || 0, dark: 0.15 });
}

/** Brush strokes: soft whisking on sediment; the gritty chip-sweep set
 *  when brushing dirt off a hard surface or bone. onBone adds an
 *  occasional faint real knock tick — bristle meeting fossil. */
export function playBrush(opts = {}) {
  if (!initAudio()) return;
  const depth = opts.depth || 0;
  if (opts.onRock) voice('brushGrit', { rate: 1.15, gain: 0.4, depth });       // scratchy = wrong surface
  else if (opts.onBone) voice('brushGrit', { rate: 1.0, gain: 0.45, depth });  // dirt off bone
  else voice('brush', { rate: 1.0, gain: 0.5, depth });
  if (opts.onBone && Math.random() < 0.35)
    voice('knock', { rate: 1.4, gain: 0.12, depth, delay: 0.02 });
}

/** Scatter of falling pebbles/clods from real gravel-fall recordings.
 *  Rate follows material hardness, like pitch did in the old pack. */
export function playPebbles(count = 5, material = 'topsoil', depth = 0) {
  if (!initAudio()) return;
  const rate = { topsoil: 0.8, sediment: 0.9, sandstone: 1.05, shale: 1.15, limestone: 1.3, deep: 1.1 }[material] || 1;
  const n = Math.min(10, count);
  if (n >= 6) voice('pebblesPour', { rate, gain: 0.5, depth });
  for (let i = 0; i < n; i++)
    voice('pebblesFall', { rate, gain: rand(0.10, 0.30), depth, delay: Math.random() * Math.random() * 0.45 });
}

/** Dirt/rock collapse from real rockslide recordings. size 0..1 scales
 *  level and weight (rate), with a real debris-fall tail. */
export function playCollapse(size = 0.5, material = 'topsoil', depth = 0) {
  if (!initAudio()) return;
  voice('collapse', { rate: 0.85 + size * 0.3, gain: 0.35 + size * 0.55, depth: Math.max(depth, 2) });
  setTimeout(() => playPebbles(Math.round(3 + size * 6), material, depth), 350);
}

/** Looping tool rig (drill / air scribe): a steady-state excerpt of a
 *  real tool recording, looped, with spin-up/down done as rate + gain
 *  ramps — the way the real tool spools. */
function startToolLoop(group, { baseRate = 1, gain = 0.4, dark = 0 } = {}) {
  const bufs = buffers[group];
  if (!bufs || !bufs.length) return null;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = pick(bufs); src.loop = true;
  src.playbackRate.setValueAtTime(baseRate * 0.45, t);
  src.playbackRate.linearRampToValueAtTime(baseRate, t + 0.28);
  let node = src;
  if (dark > 0) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 9000 - dark * 6000; node.connect(f); node = f; }
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.25);
  node.connect(g); g.connect(master);
  const cg = ctx.createGain(); cg.gain.value = 0.25; g.connect(cg); cg.connect(caveBus);
  src.start(t);
  return { src, g, baseRate };
}
function stopToolLoop(rig) {
  if (!rig) return;
  const t = ctx.currentTime;
  rig.src.playbackRate.cancelScheduledValues(t);
  rig.src.playbackRate.setValueAtTime(rig.src.playbackRate.value, t);
  rig.src.playbackRate.linearRampToValueAtTime(rig.baseRate * 0.3, t + 0.22);
  rig.g.gain.cancelScheduledValues(t);
  rig.g.gain.setValueAtTime(rig.g.gain.value, t);
  rig.g.gain.linearRampToValueAtTime(0, t + 0.24);
  rig.src.stop(t + 0.3);
}

/** Powered drill: a real electric drill recording. Load follows material. */
export function drillStart(material = 'sandstone') {
  if (!initAudio() || drillRig) return;
  const load = { topsoil: 0.02, sediment: 0.05, sandstone: 0.15, shale: 0.18, limestone: 0.3, deep: 0.28 }[material] || 0.12;
  drillRig = startToolLoop('drillLoop', { baseRate: 1 - load * 0.5, gain: 0.34, dark: 0.1 });
  if (drillRig) drillRig.load = load;
}
export function drillStop() { stopToolLoop(drillRig); drillRig = null; }
/** Battery sag: last 20% of charge droops the rate — the real motor straining. */
export function drillBattery(charge) {
  if (!drillRig) return;
  const sag = charge < 0.2 ? (0.2 - charge) * 1.6 : 0;
  drillRig.src.playbackRate.setTargetAtTime(
    drillRig.baseRate * (1 - sag) + Math.sin(ctx.currentTime * 9) * sag * 0.05,
    ctx.currentTime, 0.05);
}

/** Air scribe for Delicate Work (extra beyond the old API): a real
 *  pneumatic air-hammer / electric-chisel recording, looped. Higher,
 *  lighter, more nervous than the drill — as the real tool is. */
export function scribeStart(material = 'sediment') {
  if (!initAudio() || scribeRig) return;
  const load = { topsoil: 0.0, sediment: 0.04, sandstone: 0.12, shale: 0.15, limestone: 0.22, deep: 0.2 }[material] || 0.1;
  scribeRig = startToolLoop('scribeLoop', { baseRate: 1 - load * 0.35, gain: 0.26, dark: 0.05 });
}
export function scribeStop() { stopToolLoop(scribeRig); scribeRig = null; }
/** A single pneumatic chisel burst — one careful tap of the scribe. */
export function playScribeTap(opts = {}) {
  if (!initAudio()) return;
  voice('scribeTap', { rate: rand(0.95, 1.05), gain: 0.5, depth: opts.depth || 0 });
}

/**
 * Discovery confirmation. NOT a motif: one soft real bone knock, low,
 * a breath after the tool sound that found the bone. Rarity does not
 * change it — a find is a find; Marlowe's voice carries the rest.
 * 1s lockout, as before.
 */
export function playDiscoveryCue(rarity = 'common', depth = 0) {
  if (!initAudio()) return;
  const now = performance.now();
  if (now - lastCueAt < 1000) return;
  lastCueAt = now;
  voice('knock', { rate: 0.92, gain: 0.4, depth });
  void rarity;
}

/** Footsteps on dirt/gravel (extra beyond the old API). */
export function playFootstep(material = 'topsoil', depth = 0) {
  if (!initAudio()) return;
  const rate = { topsoil: 0.95, sediment: 0.95, sandstone: 1.05, shale: 1.1, limestone: 1.15, deep: 1.05 }[material] || 1;
  voice('step', { rate, gain: 0.5, depth, dark: 0.1 });
}

/** Camp foley (extra): metal bucket, tool drop, can ting. */
export function playClink(kind = 'tool') {
  if (!initAudio()) return;
  const group = kind === 'bucket' ? 'clinkBucket' : kind === 'ting' ? 'clinkTing' : 'clinkTool';
  voice(group, { rate: rand(0.95, 1.05), gain: 0.55 });
}

/** Tent canvas gust (extra): a few seconds of the real canvas recording. */
export function playCanvas() {
  if (!initAudio()) return;
  const bufs = buffers.canvasLoop;
  if (!bufs || !bufs.length) return;
  const src = ctx.createBufferSource(); src.buffer = bufs[0];
  const g = ctx.createGain(); g.gain.value = 0.3;
  src.connect(g); g.connect(master);
  src.start(ctx.currentTime, rand(0, 20), 3.0);
}

/** Journal page turn (extra, real paper). */
export function playPage() {
  if (!initAudio()) return;
  voice('page', { rate: rand(0.95, 1.05), gain: 0.55 });
}

/** Pencil writing loop (extra) — start while the journal is being written in. */
export function pencilStart() {
  if (!initAudio() || pencilRig) return;
  pencilRig = startToolLoop('pencilLoop', { baseRate: 1, gain: 0.3, dark: 0.2 });
}
export function pencilStop() { stopToolLoop(pencilRig); pencilRig = null; }

/**
 * Ambience rigs — real beds, crossfaded:
 *  'surface'     desert wind loop + faint badlands birds/insects layer
 *  'camp'        wind lower + tent canvas layer
 *  'night'       crickets + a breath of wind
 *  'underground' cave drips and cave air; distant rock events reuse the
 *                real pebble/collapse recordings, panned, far away
 * rig.setWind(0..1) rides the wind layer, as in the old pack.
 */
export function startAmbience(mode = 'surface', depth = 0) {
  if (!initAudio()) return;
  stopAmbience(0.6);
  const t = ctx.currentTime;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(1, t + 1.4);
  g.connect(master);
  const rig = { gain: g, timers: [], nodes: [], layers: {} };
  ambienceRig = rig;

  const layer = (group, gainVal) => {
    const bufs = buffers[group];
    if (!bufs || !bufs.length) return null;
    const src = ctx.createBufferSource();
    src.buffer = pick(bufs); src.loop = true;
    src.playbackRate.value = rand(0.98, 1.02);
    const lg = ctx.createGain(); lg.gain.value = gainVal;
    src.connect(lg); lg.connect(g); src.start();
    rig.nodes.push(src);
    return lg;
  };

  if (mode === 'surface') {
    rig.layers.wind = layer('windLoop', 0.50);
    rig.layers.birds = layer('birdsLoop', 0.16);
    rig.setWind = (s) => {
      if (rig.layers.wind) rig.layers.wind.gain.setTargetAtTime(0.25 + s * 0.55, ctx.currentTime, 0.6);
      if (rig.layers.birds) rig.layers.birds.gain.setTargetAtTime(0.16 * (1 - s * 0.5), ctx.currentTime, 0.6);
    };
  } else if (mode === 'camp') {
    rig.layers.wind = layer('windLoop', 0.34);
    rig.layers.canvas = layer('canvasLoop', 0.30);
    rig.setWind = (s) => {
      if (rig.layers.wind) rig.layers.wind.gain.setTargetAtTime(0.18 + s * 0.4, ctx.currentTime, 0.6);
      if (rig.layers.canvas) rig.layers.canvas.gain.setTargetAtTime(0.15 + s * 0.45, ctx.currentTime, 0.6);
    };
  } else if (mode === 'night') {
    rig.layers.night = layer('nightLoop', 0.5);
    rig.layers.wind = layer('windLoop', 0.16);
    rig.setWind = (s) => {
      if (rig.layers.wind) rig.layers.wind.gain.setTargetAtTime(0.08 + s * 0.25, ctx.currentTime, 0.6);
    };
  } else { // underground
    rig.layers.cave = layer('caveLoop', 0.55);
    if (caveGain) caveGain.gain.setTargetAtTime(Math.max(0.3, depthAmt(depth)), t, 0.8);
    const distant = () => {  // something moved, somewhere else in the dark
      if (Math.random() < 0.5) voice('pebblesFall', { rate: 0.9, gain: 0.10, depth: Math.max(depth, 5), pan: rand(-0.8, 0.8) });
      else voice('collapse', { rate: 0.7, gain: 0.10, depth: Math.max(depth, 5), pan: rand(-0.8, 0.8) });
      rig.timers.push(setTimeout(distant, rand(20000, 60000)));
    };
    rig.timers.push(setTimeout(distant, rand(12000, 30000)));
    rig.setWind = () => {};
  }
  return rig;
}
export function stopAmbience(fade = 0.4) {
  if (!ambienceRig) return;
  const rig = ambienceRig; ambienceRig = null;
  const t = ctx.currentTime;
  rig.gain.gain.cancelScheduledValues(t);
  rig.gain.gain.setValueAtTime(rig.gain.gain.value, t);
  rig.gain.gain.linearRampToValueAtTime(0, t + fade);
  rig.timers.forEach(clearTimeout);
  setTimeout(() => {
    rig.nodes.forEach(n => { try { n.stop(); } catch (e) { /* already stopped */ } });
    rig.gain.disconnect();
  }, fade * 1000 + 100);
  if (caveGain) caveGain.gain.setTargetAtTime(0, t, 0.6);
}

// Also expose on window for non-module scripts (same surface as the old pack, plus extras).
if (typeof window !== 'undefined') {
  window.BGAudio = {
    initAudio, audioReady,
    playDig, playBrush, playTrowel, playPebbles, playCollapse,
    drillStart, drillStop, drillBattery,
    scribeStart, scribeStop, playScribeTap,
    playDiscoveryCue, playFootstep, playClink, playCanvas, playPage,
    pencilStart, pencilStop,
    startAmbience, stopAmbience,
  };
}
