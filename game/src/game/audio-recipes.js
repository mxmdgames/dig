/**
 * BREAKING GROUND — procedural WebAudio recipes.
 * Dependency-free. No audio files: every sound is synthesized live.
 * See audio-design.md (same folder) for the design intent per sound.
 *
 * Usage:
 *   import { playDig, playBrush, playDiscoveryCue, startAmbience } from './webaudio-recipes.js';
 *   initAudio();                       // call on first user gesture
 *   playDig('sandstone', 'pickaxe', { depth: 4 });
 *   playDig('fossil', 'shovel');       // bone knock — a stroke that hit fossil
 *   playBrush({ onBone: true });
 *   playDiscoveryCue('rare');
 *   startAmbience('underground', 6);   // mode: 'surface' | 'underground', depth in metres
 *
 * Materials: 'topsoil' | 'sediment' | 'sandstone' | 'shale' | 'limestone' | 'deep' | 'fossil'
 * Tools:     'shovel' | 'pickaxe' | 'hammer'
 */

let ctx = null;
let master, caveBus, caveGain, noiseBuf;
let ambienceNodes = null;   // current ambience rig (wind or underground)
let drillRig = null;        // active drill loop, if any
let lastCueAt = 0;

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

/** Create/resume the shared context and the master + cave chains. Safe to call repeatedly. */
export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return ctx; }
  const AC = window.AudioContext || window.webkitAudioContext;
  ctx = new AC();

  // Master: gain -> compressor -> out. Everything audible goes through here.
  master = ctx.createGain(); master.gain.value = 0.9;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.24;
  master.connect(comp); comp.connect(ctx.destination);

  // Cave bus: feedback delay + lowpass = cheap enclosed-space tail.
  // Its input gain is driven by depth: 0 on the surface, up underground.
  caveGain = ctx.createGain(); caveGain.gain.value = 0;
  const caveFilter = ctx.createBiquadFilter(); caveFilter.type = 'lowpass'; caveFilter.frequency.value = 1400;
  const delay = ctx.createDelay(1); delay.delayTime.value = 0.16;
  const fb = ctx.createGain(); fb.gain.value = 0.42;
  const wet = ctx.createGain(); wet.gain.value = 0.8;
  caveBus = ctx.createGain();
  caveBus.connect(caveGain); caveGain.connect(caveFilter);
  caveFilter.connect(delay); delay.connect(fb); fb.connect(caveFilter);
  caveFilter.connect(wet); wet.connect(master);

  // One shared 2s white-noise buffer, reused by every noise voice.
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return ctx;
}

/** Route a node to the dry master and (optionally) the cave bus. amt 0..1 = how enclosed it feels. */
function send(node, amt) {
  node.connect(master);
  if (amt > 0.01) { const g = ctx.createGain(); g.gain.value = amt; node.connect(g); g.connect(caveBus); }
}

/** Depth (metres below surface) -> cave send amount + darkening. */
function depthAmt(depth = 0) { return Math.min(0.55, Math.max(0, depth) * 0.09); }

/** A short noise burst through a filter with an envelope. The atom of most sounds here. */
function noiseBurst({ dur = 0.3, type = 'lowpass', freq = 1000, q = 0.8, gain = 0.4, attack = 0.008, amt = 0, rate = 1 }) {
  const t = ctx.currentTime;
  const src = ctx.createBufferSource(); src.buffer = noiseBuf;
  src.playbackRate.value = rate * rand(0.92, 1.08);
  src.loop = true; src.loopStart = rand(0, 1.2); src.loopEnd = src.loopStart + 0.8;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq * rand(0.9, 1.1); f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain * rand(0.85, 1.15), t + attack);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f); f.connect(g); send(g, amt);
  src.start(t); src.stop(t + dur + 0.05);
}

/** A pitched knock: sine body + optional harmonic ping, fast decay. Rocks, bone, drips, cue notes. */
function knock({ freq = 400, dur = 0.18, gain = 0.4, amt = 0, ping = 0, slideTo = null, type = 'sine' }) {
  const t = ctx.currentTime;
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq * rand(0.94, 1.06), t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); send(g, amt);
  o.start(t); o.stop(t + dur + 0.05);
  if (ping > 0) { // bright harmonic tick riding on the knock
    const p = ctx.createOscillator(); p.type = 'sine'; p.frequency.value = freq * 3.01;
    const pg = ctx.createGain();
    pg.gain.setValueAtTime(gain * ping, t);
    pg.gain.exponentialRampToValueAtTime(0.001, t + dur * 0.4);
    p.connect(pg); send(pg, amt);
    p.start(t); p.stop(t + dur * 0.4 + 0.05);
  }
}

/** Spray of tiny random crackles (shale splinters, grit, settling). */
function crackle({ count = 6, spread = 0.22, freq = 3200, gain = 0.10, amt = 0 }) {
  const t0 = ctx.currentTime;
  for (let i = 0; i < count; i++) {
    const dt = Math.random() * spread;
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    src.loopStart = rand(0, 1.5); src.loopEnd = src.loopStart + 0.3;
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = freq * rand(0.7, 1.5);
    const g = ctx.createGain(); const t = t0 + dt;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain * rand(0.4, 1), t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, t + rand(0.02, 0.06));
    src.connect(f); f.connect(g); send(g, amt);
    src.start(t); src.stop(t + 0.12);
  }
}

/** Per-material voice table: scrape filter, knock pitch, and how each tool behaves. */
const MAT = {
  topsoil:   { scrape: 850,  scrapeDur: 0.45, knockF: 190, knockGain: 0.22, grit: 0.05 },
  sediment:  { scrape: 680,  scrapeDur: 0.34, knockF: 150, knockGain: 0.28, grit: 0.06, thump: true },
  sandstone: { scrape: 1750, scrapeDur: 0.30, knockF: 310, knockGain: 0.34, grit: 0.16 },
  shale:     { scrape: 2400, scrapeDur: 0.22, knockF: 520, knockGain: 0.30, grit: 0.22, splinter: true },
  limestone: { scrape: 2600, scrapeDur: 0.10, knockF: 780, knockGain: 0.40, grit: 0.05, ping: 0.5 },
  deep:      { scrape: 2100, scrapeDur: 0.12, knockF: 450, knockGain: 0.42, grit: 0.07, ping: 0.35 },
  fossil:    { scrape: 0,    scrapeDur: 0,    knockF: 920, knockGain: 0.38, grit: 0.0,  ping: 0.28 },
};

/**
 * One dig stroke. material + tool decide the voice; opts.depth (m) adds enclosure;
 * opts.big marks the stroke that breaks a chunk free (extra debris).
 * Hitting fossil is material 'fossil' regardless of tool — the bone knock replaces the scrape.
 */
export function playDig(material = 'topsoil', tool = 'shovel', opts = {}) {
  if (!initAudio()) return;
  const m = MAT[material] || MAT.topsoil;
  const amt = depthAmt(opts.depth || 0);
  const t = ctx.currentTime;

  if (material === 'fossil') {
    // THE teaching sound: dry hollow knock, almost no noise. Aggressive tools add a crackle = damage made audible.
    knock({ freq: m.knockF, dur: 0.13, gain: m.knockGain, amt, ping: m.ping });
    if (tool === 'pickaxe' || tool === 'drill') crackle({ count: 4, spread: 0.05, freq: 3800, gain: 0.12, amt });
    if (tool === 'shovel') crackle({ count: 2, spread: 0.04, freq: 3400, gain: 0.06, amt });
    return;
  }

  if (tool === 'shovel') {
    noiseBurst({ dur: m.scrapeDur, freq: m.scrape, gain: 0.34, amt });                       // blade shearing soil
    if (m.thump) knock({ freq: m.knockF, dur: 0.12, gain: 0.20, amt });                     // clay thock
    if (m.grit) crackle({ count: 4, spread: m.scrapeDur * 0.7, freq: 2600, gain: m.grit, amt });
    if (material === 'limestone') knock({ freq: 1250, dur: 0.06, gain: 0.10, amt, ping: 0.4 }); // skid + clink: wrong tool
  } else if (tool === 'pickaxe') {
    knock({ freq: m.knockF, dur: 0.16, gain: m.knockGain + 0.14, amt, ping: m.ping || 0.15 }); // impact crack
    noiseBurst({ dur: 0.14, type: 'bandpass', freq: m.scrape, q: 1.1, gain: 0.30, amt });      // fracture burst
    if (m.splinter) crackle({ count: 9, spread: 0.2, freq: 3600, gain: 0.13, amt });           // shale splinters
    if (opts.big || material === 'sandstone') setTimeout(() => playPebbles(4, material, opts.depth), 90);
  } else if (tool === 'hammer') {
    knock({ freq: m.knockF * 1.25, dur: 0.10, gain: m.knockGain, amt, ping: (m.ping || 0.1) + 0.12 }); // controlled tok
    if (m.splinter) crackle({ count: 5, spread: 0.08, freq: 3600, gain: 0.10, amt });
    else if (m.grit > 0.1) crackle({ count: 3, spread: 0.06, freq: 2800, gain: 0.07, amt });   // small crumble
  }
  void t;
}

/** Brush strokes: soft dry whisking. onBone adds the faint dry tick of bristle on fossil. */
export function playBrush(opts = {}) {
  if (!initAudio()) return;
  const amt = depthAmt(opts.depth || 0) * 0.6;
  noiseBurst({ dur: rand(0.09, 0.15), type: 'bandpass', freq: rand(2800, 3600), q: 0.7, gain: 0.13, amt, attack: 0.02 });
  if (opts.onBone && Math.random() < 0.4) knock({ freq: rand(1400, 1900), dur: 0.03, gain: 0.05, amt });
  if (!opts.onBone && opts.onRock) noiseBurst({ dur: 0.07, type: 'highpass', freq: 4200, gain: 0.07, amt }); // scratchy = wrong surface
}

/** Scatter of falling pebbles/clods. Pitch follows material hardness. Throttled by design. */
export function playPebbles(count = 5, material = 'topsoil', depth = 0) {
  if (!initAudio()) return;
  const base = { topsoil: 200, sediment: 260, sandstone: 600, shale: 700, limestone: 1000, deep: 800 }[material] || 300;
  const amt = depthAmt(depth);
  const n = Math.min(10, count);
  for (let i = 0; i < n; i++) {
    const dt = Math.random() * Math.random() * 0.45; // front-loaded scatter
    setTimeout(() => knock({ freq: base * rand(0.7, 1.5), dur: 0.05, gain: rand(0.04, 0.13), amt, ping: base > 500 ? 0.2 : 0 }), dt * 1000);
  }
}

/** Dirt/rock collapse. size 0..1 scales duration, rumble, and debris. */
export function playCollapse(size = 0.5, material = 'topsoil', depth = 0) {
  if (!initAudio()) return;
  const amt = Math.max(0.25, depthAmt(depth));
  const dur = 0.5 + size * 1.1;
  // Low rumble swell: brown-ish noise via heavy lowpass + slow envelope.
  const t = ctx.currentTime;
  const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true; src.loopStart = rand(0, 1);
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 220 + size * 160;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.28 + size * 0.3, t + dur * 0.3);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f); f.connect(g); send(g, amt);
  src.start(t); src.stop(t + dur + 0.05);
  knock({ freq: 70 + size * 30, dur: dur * 0.7, gain: 0.22 * size + 0.06, amt }); // sub thump
  setTimeout(() => playPebbles(Math.round(3 + size * 7), material, depth), 120);   // debris rain inside the rumble
  if (material === 'shale') crackle({ count: 10, spread: dur * 0.6, freq: 3000, gain: 0.08, amt }); // platey slide
}

/** Drill loop: strained motor + grinding noise; pitch load follows material hardness. */
export function drillStart(material = 'sandstone') {
  if (!initAudio() || drillRig) return;
  const load = { topsoil: 0.02, sediment: 0.05, sandstone: 0.15, shale: 0.18, limestone: 0.3, deep: 0.28 }[material] || 0.12;
  const t = ctx.currentTime;
  const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16, t + 0.25); // spin-up
  const motor = ctx.createOscillator(); motor.type = 'sawtooth';
  motor.frequency.setValueAtTime(130, t); motor.frequency.linearRampToValueAtTime(95 * (1 - load), t + 0.3);
  const mf = ctx.createBiquadFilter(); mf.type = 'lowpass'; mf.frequency.value = 700;
  motor.connect(mf); mf.connect(g);
  const grind = ctx.createBufferSource(); grind.buffer = noiseBuf; grind.loop = true;
  const gf = ctx.createBiquadFilter(); gf.type = 'bandpass'; gf.frequency.value = 900 + load * 2600; gf.Q.value = 1.4;
  const gg = ctx.createGain(); gg.gain.value = 0.5;
  grind.connect(gf); gf.connect(gg); gg.connect(g);
  send(g, 0.3);
  motor.start(t); grind.start(t);
  drillRig = { motor, grind, g, baseFreq: 95 * (1 - load) };
}
export function drillStop() {
  if (!drillRig) return;
  const t = ctx.currentTime; const { motor, grind, g } = drillRig;
  motor.frequency.cancelScheduledValues(t); motor.frequency.setValueAtTime(motor.frequency.value, t);
  motor.frequency.linearRampToValueAtTime(40, t + 0.22); // spin-down sag
  g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t);
  g.gain.linearRampToValueAtTime(0, t + 0.24);
  motor.stop(t + 0.3); grind.stop(t + 0.3);
  drillRig = null;
}
/** Battery sag: call with 0..1 charge while drilling; the last 20% wobbles and droops. */
export function drillBattery(charge) {
  if (!drillRig) return;
  const sag = charge < 0.2 ? (0.2 - charge) * 1.6 : 0;
  drillRig.motor.frequency.setTargetAtTime(drillRig.baseFreq * (1 - sag) + Math.sin(ctx.currentTime * 9) * sag * 14, ctx.currentTime, 0.05);
}

/**
 * The discovery cue: a warm struck-mallet motif, never a fanfare.
 * rarity: 'common' (one low note) | 'rare' (+ fifth + shimmer) | 'skeleton' (+ high note, cave ring).
 * Call it ~0.5s after the first bone knock, at the identification moment. 1s lockout.
 */
export function playDiscoveryCue(rarity = 'common', depth = 0) {
  if (!initAudio()) return;
  const now = performance.now();
  if (now - lastCueAt < 1000) return;
  lastCueAt = now;
  const amt = rarity === 'skeleton' ? Math.max(0.45, depthAmt(depth)) : depthAmt(depth);
  const note = (freq, delay, gain, dur) => setTimeout(() => {
    knock({ freq, dur, gain, amt, type: 'triangle' });
    knock({ freq: freq * 2, dur: dur * 0.5, gain: gain * 0.25, amt }); // mallet harmonic
  }, delay);
  note(196, 0, 0.30, 0.7);                                   // G3 — the exhale
  if (rarity !== 'common') {
    note(294, 210, 0.24, 0.8);                               // D4 — the fifth
    for (let i = 0; i < 3; i++)                              // mineral shimmer
      setTimeout(() => knock({ freq: pick([1568, 2093, 2637]) * rand(0.98, 1.02), dur: 0.35, gain: 0.045, amt }), 120 + i * 130);
  }
  if (rarity === 'skeleton') note(392, 430, 0.20, 1.1);      // G4 — lets the tail ring
}

/**
 * Ambience rigs. startAmbience('surface') = breathing desert wind.
 * startAmbience('underground', depth) = low rumble + echoing drips + distant rock events.
 * Calling again crossfades to the new rig; stopAmbience() silences.
 */
export function startAmbience(mode = 'surface', depth = 0) {
  if (!initAudio()) return;
  stopAmbience(0.6);
  const t = ctx.currentTime;
  const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 1.2);
  g.connect(master);
  const rig = { gain: g, timers: [], nodes: [] };

  const loopNoise = (filterType, freq, q = 0.6) => {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = filterType; f.frequency.value = freq; f.Q.value = q;
    const ng = ctx.createGain(); ng.gain.value = 0.5;
    s.connect(f); f.connect(ng); ng.connect(g); s.start();
    rig.nodes.push(s); return { f, ng };
  };

  if (mode === 'surface') {
    const { f, ng } = loopNoise('bandpass', 480, 0.45);
    ng.gain.value = 0.055;
    // Slow breathing: LFO on filter freq + gain swells the wind over 6-14s cycles.
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.09;
    const lfoG = ctx.createGain(); lfoG.gain.value = 190;
    lfo.connect(lfoG); lfoG.connect(f.frequency); lfo.start(); rig.nodes.push(lfo);
    const lfo2 = ctx.createOscillator(); lfo2.frequency.value = 0.061;
    const lfo2G = ctx.createGain(); lfo2G.gain.value = 0.022;
    lfo2.connect(lfo2G); lfo2G.connect(ng.gain); lfo2.start(); rig.nodes.push(lfo2);
    rig.setWind = (s) => { ng.gain.setTargetAtTime(0.02 + s * 0.09, ctx.currentTime, 0.5); f.frequency.setTargetAtTime(380 + s * 420, ctx.currentTime, 0.5); };
  } else {
    const { ng } = loopNoise('lowpass', 160);
    ng.gain.value = 0.05;                                    // cave air rumble
    caveGain.gain.setTargetAtTime(Math.max(0.3, depthAmt(depth)), t, 0.8); // the room itself gets wetter
    const drip = () => {                                     // pitched bloop, almost all cave send
      knock({ freq: rand(900, 1400), dur: 0.22, gain: 0.06, amt: 0.9, slideTo: 300 });
      rig.timers.push(setTimeout(drip, rand(4000, 13000)));
    };
    rig.timers.push(setTimeout(drip, rand(1500, 5000)));
    const distant = () => {                                 // something moved, somewhere else in the dark
      const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      if (Math.random() < 0.5) playPebbles(3, 'limestone', Math.max(depth, 5));
      else playCollapse(0.3, 'sandstone', Math.max(depth, 5));
      void pan;
      rig.timers.push(setTimeout(distant, rand(20000, 60000)));
    };
    rig.timers.push(setTimeout(distant, rand(12000, 30000)));
  }
  ambienceNodes = rig;
  return rig;
}
export function stopAmbience(fade = 0.4) {
  if (!ambienceNodes) return;
  const rig = ambienceNodes; ambienceNodes = null;
  const t = ctx.currentTime;
  rig.gain.gain.cancelScheduledValues(t);
  rig.gain.gain.setValueAtTime(rig.gain.gain.value, t);
  rig.gain.gain.linearRampToValueAtTime(0, t + fade);
  rig.timers.forEach(clearTimeout);
  setTimeout(() => { rig.nodes.forEach(n => { try { n.stop(); } catch (e) { /* already stopped */ } }); rig.gain.disconnect(); }, fade * 1000 + 100);
  if (caveGain) caveGain.gain.setTargetAtTime(0, t, 0.6);
}

// Also expose on window for non-module scripts.
if (typeof window !== 'undefined') {
  window.BGAudio = { initAudio, playDig, playBrush, playPebbles, playCollapse, drillStart, drillStop, drillBattery, playDiscoveryCue, startAmbience, stopAmbience };
}
