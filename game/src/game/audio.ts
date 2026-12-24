// Synthesized Web Audio: tool sounds, discovery cue, ambience. No audio files.
export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;

  ensure() {
    if (this.ctx) { if (this.ctx.state === "suspended") void this.ctx.resume(); return; }
    try {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
      this.startWind();
    } catch { /* audio unavailable */ }
  }

  private noise(dur: number, filterFreq: number, gain: number, type: BiquadFilterType = "lowpass") {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = filterFreq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start();
  }

  private tone(freq: number, dur: number, gain: number, type: OscillatorType = "sine", when = 0, slideTo?: number) {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  dig(layerHardness: number) { this.noise(0.16, 500 + layerHardness * 120, 0.5); this.tone(70, 0.12, 0.25, "triangle"); }
  pick() { this.tone(1250, 0.07, 0.16, "square"); this.noise(0.1, 2400, 0.3, "highpass"); this.tone(180, 0.1, 0.2, "triangle", 0.01); }
  brush() { this.noise(0.14, 3200, 0.14, "bandpass"); }
  hammer() { this.tone(880, 0.06, 0.18, "square"); this.noise(0.08, 1500, 0.25); }
  drill() { this.tone(140, 0.13, 0.2, "sawtooth", 0, 110); this.noise(0.13, 900, 0.3); }
  fossilHit() { this.tone(2100, 0.18, 0.2, "sine"); this.tone(1560, 0.3, 0.16, "sine", 0.07); }
  discovery() { this.tone(523, 0.35, 0.18); this.tone(784, 0.45, 0.18, "sine", 0.12); this.tone(1046, 0.7, 0.14, "sine", 0.26); }
  extract() { this.noise(0.25, 700, 0.3); this.tone(392, 0.3, 0.16, "triangle", 0.05); this.tone(587, 0.45, 0.16, "triangle", 0.18); }
  coin() { this.tone(1568, 0.12, 0.14, "square"); this.tone(2093, 0.3, 0.12, "square", 0.07); }
  click() { this.tone(660, 0.05, 0.08, "triangle"); }
  error() { this.tone(160, 0.18, 0.16, "sawtooth"); }
  jump() { this.noise(0.06, 900, 0.06); }

  private startWind() {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2; }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 420;
    const g = ctx.createGain(); g.gain.value = 0.05;
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start();
    // slow LFO on the wind gain
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.09;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.022;
    lfo.connect(lfoG); lfoG.connect(g.gain); lfo.start();
  }
}
