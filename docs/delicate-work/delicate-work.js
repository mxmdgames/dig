/**
 * BREAKING GROUND — "The Delicate Work" extraction mini-game. Core logic module.
 *
 * When an important fossil is extracted, the player works 3–6 extraction points
 * around the bone. At each point they hold to slowly advance a micro-chisel along
 * a hidden resistance line. Feedback: the tool trembles harder and a tone rises in
 * pitch as the chisel nears the fracture sweet spot. Release inside the sweet spot
 * and that section of matrix releases cleanly. Hold too long, push past the spot,
 * and the matrix cracks into the bone (integrity loss, visible fracture).
 *
 * Scoring maps to the fossil's final integrity (museum quality):
 *   performanceFactor = 0.40 + 0.60 * (avgPointScore / 100)
 *   finalIntegrity    = round(incomingIntegrity * performanceFactor) - crackPenalty
 * A disastrous run on a pristine bone still extracts at ~40% (the floor band is
 * 40–60% for typical poor play); a perfect run reaches 95–100%.
 *
 * Payout uses the fossil data pack rules (fossil-data/README.md):
 *   credits  = valueCredits  * (0.15 + 0.85 * integrity/100)
 *   research = researchValue * (0.40 + 0.60 * integrity/100)
 *   grades: Pristine 90–100, Good 70–89, Fair 45–69, Poor 25–44, Fragmentary <25
 *   museum-grade at integrity >= 85.
 *
 * No DOM, no dependencies. Works as a browser global (window.DelicateWork),
 * an ES-module-style export, or a CommonJS module (for tests / node --check).
 */
(function (global) {
  'use strict';

  // ---------------------------------------------------------------- tuning
  var RARITY_PROFILES = {
    // width: sweet-spot width as a fraction of the resistance line (0..1)
    // cueGain: how loud/obvious the tremble+pitch cues are (0..1)
    // advanceRate: fraction of the line per second while holding
    // crackMargin: how far past the spot's far edge (fraction) before it cracks
    common:    { width: 0.20, cueGain: 1.00, advanceRate: 0.30, crackMargin: 0.10 },
    uncommon:  { width: 0.16, cueGain: 0.85, advanceRate: 0.32, crackMargin: 0.09 },
    rare:      { width: 0.11, cueGain: 0.65, advanceRate: 0.35, crackMargin: 0.07 },
    exceptional:{ width: 0.08, cueGain: 0.50, advanceRate: 0.38, crackMargin: 0.06 },
    legendary: { width: 0.06, cueGain: 0.38, advanceRate: 0.40, crackMargin: 0.05 }
  };

  // Named technique stages. The core probing loop is identical; stages change
  // the feel (speed / width) and the fiction. The final point of a big fossil
  // becomes the plaster jacket: slow, wide, forgiving — you wrap, not strike.
  var TECHNIQUES = {
    'probe':          { label: 'Probe the seam',      rateMult: 1.0,  widthMult: 1.0 },
    'undercut':       { label: 'Undercut',            rateMult: 0.85, widthMult: 0.9 },
    'pedestal':       { label: 'Pedestal the block',  rateMult: 0.75, widthMult: 1.1 },
    'plaster-jacket': { label: 'Plaster jacket',      rateMult: 0.55, widthMult: 1.6 }
  };

  var CRACK_POINT_CAP = 25;      // a cracked point can score at most this
  var CRACK_INTEGRITY_PENALTY = 4; // extra final-integrity loss per crack
  var FLOOR_FACTOR = 0.40;       // worst-run multiplier on incoming integrity
  var PERFECT_BONUS_SPAN = 0.60; // floor + span * (avg/100)

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  function gradeFor(integrity) {
    if (integrity >= 90) return 'Pristine';
    if (integrity >= 70) return 'Good';
    if (integrity >= 45) return 'Fair';
    if (integrity >= 25) return 'Poor';
    return 'Fragmentary';
  }

  /** Payout for one bone at a given final integrity, per the data-pack rules. */
  function computePayout(valueCredits, researchValue, integrity) {
    var i = clamp(integrity, 0, 100) / 100;
    return {
      credits: Math.round(valueCredits * (0.15 + 0.85 * i)),
      creditFactor: 0.15 + 0.85 * i,
      research: Math.round(researchValue * (0.40 + 0.60 * i)),
      researchFactor: 0.40 + 0.60 * i,
      grade: gradeFor(integrity),
      museumGrade: integrity >= 85
    };
  }

  // ---------------------------------------------------------------- session
  /**
   * createSession({
   *   rarity: 'common'|'uncommon'|'rare'|'exceptional'|'legendary',
   *   points: 3..6 (default by rarity: common 3, rare 4, legendary 6... see below),
   *   incomingIntegrity: 0..100 (default 100) — the bone's integrity after digging,
   *   bigSpecimen: bool — final point becomes the plaster-jacket stage,
   *   rng: function() -> 0..1 (injectable for tests; default Math.random)
   * })
   *
   * State machine: 'ready' -> 'probing' (while held) -> per-point resolution ->
   * next point ... -> 'complete'. Events via session.on(name, fn):
   *   'feedback'  {proximity, tremble, pitchHz}  (call session.pollFeedback())
   *   'clean'     {point, score}
   *   'blunt'     {point, score}   released short of the spot: safe, low score
   *   'crack'     {point, score}   pushed past the spot: integrity damage
   *   'pointDone' {point, index}
   *   'complete'  {result}
   */
  function createSession(opts) {
    opts = opts || {};
    var rarity = RARITY_PROFILES[opts.rarity] ? opts.rarity : 'common';
    var prof = RARITY_PROFILES[rarity];
    var rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
    var defaultPoints = { common: 3, uncommon: 4, rare: 4, exceptional: 5, legendary: 6 }[rarity];
    var nPoints = clamp(Math.round(opts.points || defaultPoints), 3, 6);
    var incoming = clamp(typeof opts.incomingIntegrity === 'number' ? opts.incomingIntegrity : 100, 0, 100);

    // Technique plan: probe first, then undercut/pedestal variety, jacket last
    // on big specimens.
    var plan = [];
    for (var i = 0; i < nPoints; i++) {
      var tech = 'probe';
      if (i === 1) tech = 'undercut';
      if (i === 2 && nPoints > 3) tech = 'pedestal';
      if (opts.bigSpecimen && i === nPoints - 1) tech = 'plaster-jacket';
      plan.push(tech);
    }

    var points = plan.map(function (techName, idx) {
      var t = TECHNIQUES[techName];
      var width = clamp(prof.width * t.widthMult, 0.03, 0.30);
      // Spot sits in the middle 60% of the line so early/late extremes are safe-ish.
      var center = 0.30 + rng() * 0.45;
      return {
        index: idx,
        technique: techName,
        label: t.label,
        center: center,
        width: width,
        start: center - width / 2,
        end: center + width / 2,
        rate: prof.advanceRate * t.rateMult,
        crackAt: center + width / 2 + prof.crackMargin,
        state: 'pending', // pending | clean | blunt | cracked
        score: null,
        position: 0
      };
    });

    var listeners = {};
    function emit(name, payload) {
      (listeners[name] || []).forEach(function (fn) { fn(payload); });
    }

    var session = {
      rarity: rarity,
      points: points,
      incomingIntegrity: incoming,
      currentIndex: 0,
      holding: false,
      finished: false,
      result: null,

      on: function (name, fn) { (listeners[name] = listeners[name] || []).push(fn); return session; },
      current: function () { return points[session.currentIndex] || null; },

      /** Begin holding the chisel (pointer down / key down). */
      press: function () {
        if (session.finished || session.holding) return;
        var p = session.current(); if (!p) return;
        session.holding = true;
      },

      /**
       * Advance time while holding. dt in seconds. Call from the host's rAF loop.
       * Returns feedback {proximity 0..1, tremble 0..1, pitchHz} for the current point.
       */
      tick: function (dt) {
        var p = session.current();
        if (!p || session.finished) return session.feedback();
        if (session.holding && p.state === 'pending') {
          p.position = Math.min(1, p.position + p.rate * dt);
          if (p.position >= p.crackAt) {
            p.position = p.crackAt;
            resolvePoint('cracked');
          }
        }
        var fb = session.feedback();
        emit('feedback', fb);
        return fb;
      },

      /** Release the chisel (pointer up): commit the strike at the current position. */
      release: function () {
        if (!session.holding || session.finished) return;
        session.holding = false;
        var p = session.current(); if (!p || p.state !== 'pending') return;
        if (p.position >= p.start && p.position <= p.end) resolvePoint('clean');
        else if (p.position < p.start) resolvePoint('blunt');
        // position past end but short of crackAt can only happen via crackAt check in tick.
      },

      /**
       * Feedback for rendering/audio: proximity is 0 far away, 1 at spot center.
       * tremble and pitchHz are what the player feels/hears (scaled by cueGain,
       * so rare fossils literally whisper).
       */
      feedback: function () {
        var p = session.current();
        if (!p || p.state !== 'pending') return { proximity: 0, tremble: 0, pitchHz: 120, inSpot: false };
        var dist = Math.abs(p.position - p.center);
        var prox = clamp(1 - dist / 0.45, 0, 1); // fades in over the approach
        var inSpot = p.position >= p.start && p.position <= p.end;
        if (inSpot) prox = Math.max(prox, 0.92);
        var tremble = Math.pow(prox, 2) * prof.cueGain;
        var pitchHz = lerp(130, 640, Math.pow(prox, 1.4) * (0.35 + 0.65 * prof.cueGain) + (inSpot ? 0.18 : 0));
        return { proximity: prox, tremble: tremble, pitchHz: pitchHz, inSpot: inSpot, position: p.position };
      },

      /** Live integrity estimate (what the meter shows mid-run). */
      liveIntegrity: function () {
        var scored = points.filter(function (p) { return p.score !== null; });
        if (!scored.length) return Math.round(incoming);
        var avgSoFar = scored.reduce(function (s, p) { return s + p.score; }, 0) / scored.length;
        // Project unplayed points at the running average so the meter is honest.
        var cracks = points.filter(function (p) { return p.state === 'cracked'; }).length;
        var projected = incoming * (FLOOR_FACTOR + PERFECT_BONUS_SPAN * (avgSoFar / 100)) - cracks * CRACK_INTEGRITY_PENALTY;
        return Math.round(clamp(projected, 0, 100));
      }
    };

    function scorePoint(p, kind) {
      if (kind === 'clean') {
        var offCenter = Math.abs(p.position - p.center) / (p.width / 2); // 0 center → 1 edge
        return Math.round(lerp(100, 82, clamp(offCenter, 0, 1)));
      }
      if (kind === 'blunt') {
        // Struck solid matrix short of the seam: safe, but the section barely frees.
        var gap = (p.start - p.position) / Math.max(p.start, 0.001); // 0 at seam edge → 1 at line start
        return Math.round(lerp(55, 15, clamp(gap, 0, 1)));
      }
      // cracked
      return Math.round(rng() * CRACK_POINT_CAP);
    }

    function resolvePoint(kind) {
      var p = session.current();
      p.state = kind;
      p.score = scorePoint(p, kind);
      session.holding = false;
      emit(kind === 'clean' ? 'clean' : kind, { point: p, score: p.score });
      emit('pointDone', { point: p, index: p.index });
      session.currentIndex++;
      if (session.currentIndex >= points.length) finish();
    }

    function finish() {
      session.finished = true;
      var avg = points.reduce(function (s, p) { return s + p.score; }, 0) / points.length;
      var cracks = points.filter(function (p) { return p.state === 'cracked'; }).length;
      var raw = incoming * (FLOOR_FACTOR + PERFECT_BONUS_SPAN * (avg / 100)) - cracks * CRACK_INTEGRITY_PENALTY;
      var finalIntegrity = Math.round(clamp(raw, 5, 100));
      session.result = {
        avgScore: Math.round(avg),
        cracks: cracks,
        clean: points.filter(function (p) { return p.state === 'clean'; }).length,
        blunt: points.filter(function (p) { return p.state === 'blunt'; }).length,
        incomingIntegrity: Math.round(incoming),
        finalIntegrity: finalIntegrity,
        grade: gradeFor(finalIntegrity),
        museumGrade: finalIntegrity >= 85,
        points: points.map(function (p) {
          return { index: p.index, technique: p.technique, label: p.label, state: p.state, score: p.score };
        })
      };
      emit('complete', session.result);
    }

    return session;
  }

  // ---------------------------------------------------------------- audio
  /**
   * Tiny oscillator rig for the probing cues, in the spirit of the game's
   * webaudio-recipes (all synthesized, no files). The host may instead drive
   * its own audio from session feedback; this is a complete fallback.
   */
  function createAudio() {
    var ac = null, osc = null, oscGain = null, tremGain = null, tremOsc = null;
    function ensure() {
      if (ac) { if (ac.state === 'suspended') ac.resume(); return true; }
      var AC = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
      if (!AC) return false;
      ac = new AC();
      osc = ac.createOscillator(); osc.type = 'sine'; osc.frequency.value = 130;
      oscGain = ac.createGain(); oscGain.gain.value = 0;
      // Tremble = amplitude wobble on the tone, rate/depth driven by feedback.
      tremOsc = ac.createOscillator(); tremOsc.type = 'sine'; tremOsc.frequency.value = 9;
      tremGain = ac.createGain(); tremGain.gain.value = 0;
      tremOsc.connect(tremGain); tremGain.connect(oscGain.gain);
      osc.connect(oscGain); oscGain.connect(ac.destination);
      osc.start(); tremOsc.start();
      return true;
    }
    function knock(freq, dur, gain, type) {
      if (!ensure()) return;
      var t = ac.currentTime;
      var o = ac.createOscillator(); o.type = type || 'sine'; o.frequency.value = freq;
      var g = ac.createGain();
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(ac.destination);
      o.start(t); o.stop(t + dur + 0.05);
    }
    function noiseBurst(dur, freq, gain) {
      if (!ensure()) return;
      var t = ac.currentTime;
      var len = Math.floor(ac.sampleRate * dur);
      var buf = ac.createBuffer(1, len, ac.sampleRate);
      var d = buf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      var src = ac.createBufferSource(); src.buffer = buf;
      var f = ac.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = freq;
      var g = ac.createGain();
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(f); f.connect(g); g.connect(ac.destination);
      src.start(t);
    }
    return {
      /** Call every frame while probing with session.feedback(). */
      update: function (fb, active) {
        if (!ensure()) return;
        var t = ac.currentTime;
        if (active) {
          osc.frequency.setTargetAtTime(fb.pitchHz, t, 0.03);
          oscGain.gain.setTargetAtTime(0.05 + fb.proximity * 0.05, t, 0.03);
          tremOsc.frequency.setTargetAtTime(6 + fb.tremble * 22, t, 0.05);
          tremGain.gain.setTargetAtTime(fb.tremble * 0.05, t, 0.05);
        } else {
          oscGain.gain.setTargetAtTime(0, t, 0.05);
          tremGain.gain.setTargetAtTime(0, t, 0.05);
        }
      },
      stop: function () {
        if (!ac) return;
        oscGain.gain.setTargetAtTime(0, ac.currentTime, 0.03);
        tremGain.gain.setTargetAtTime(0, ac.currentTime, 0.03);
      },
      clean: function () { knock(880, 0.25, 0.22, 'triangle'); knock(1320, 0.4, 0.10, 'sine'); },
      blunt: function () { knock(150, 0.12, 0.25, 'sine'); },
      crack: function () { noiseBurst(0.3, 2400, 0.30); knock(85, 0.4, 0.35, 'sine'); noiseBurst(0.12, 3600, 0.15); }
    };
  }

  var api = {
    createSession: createSession,
    createAudio: createAudio,
    computePayout: computePayout,
    gradeFor: gradeFor,
    RARITY_PROFILES: RARITY_PROFILES,
    TECHNIQUES: TECHNIQUES,
    TUNING: {
      CRACK_POINT_CAP: CRACK_POINT_CAP,
      CRACK_INTEGRITY_PENALTY: CRACK_INTEGRITY_PENALTY,
      FLOOR_FACTOR: FLOOR_FACTOR,
      PERFECT_BONUS_SPAN: PERFECT_BONUS_SPAN
    }
  };

  global.DelicateWork = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
