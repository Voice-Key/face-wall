// All sounds are synthesised (WebAudio), no files.
const midi = n => 440 * 2 ** ((n - 69) / 12);

export class Sfx {
  constructor() { this.ctx = null; this.on = true; this.hum = null; this.quiet = false; }
  start() {
    try {
      if (!this.ctx) {
        const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
        const c = this.ctx = new C();
        this.master = c.createGain(); this.master.gain.value = 0.7;
        const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
        this.master.connect(comp).connect(c.destination);
        const len = c.sampleRate, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this.noiseBuf = buf;
      }
      this.ctx.resume();
    } catch (e) { this.ctx = null; }
  }
  setOn(v) { this.on = v; if (this.master) this.master.gain.value = v ? 0.7 : 0; if (!v) this.stopHum(); }
  get now() { return this.ctx ? this.ctx.currentTime : 0; }
  env(g, t0, a, peak, dur) { g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(peak, t0 + a); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur); }
  tone(t0, dur, type, f0, f1, gain) {
    if (!this.ctx || !this.on || this.quiet) return; const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t0); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    this.env(g, t0, 0.006, gain, dur); o.connect(g).connect(this.master); o.start(t0); o.stop(t0 + dur + 0.05);
  }
  noise(t0, dur, type, f0, f1, q, gain) {
    if (!this.ctx || !this.on || this.quiet) return; const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = this.noiseBuf; s.loop = true; f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t0); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    this.env(g, t0, 0.005, gain, dur); s.connect(f).connect(g).connect(this.master); s.start(t0, Math.random() * 0.5); s.stop(t0 + dur + 0.05);
  }
  blip() { const t = this.now; this.tone(t, 0.07, 'triangle', 1320, 1500, 0.08); }
  tick() { const t = this.now; this.tone(t, 0.05, 'square', 880, 660, 0.05); }
  lock() { const t = this.now; [76, 83, 88].forEach((n, i) => this.tone(t + i * 0.06, 0.32, 'triangle', midi(n), midi(n), 0.16)); this.noise(t, 0.25, 'highpass', 6000, 9000, 0.7, 0.05); }
  sus() { const t = this.now; this.tone(t, 0.18, 'sine', 520, 380, 0.08); this.tone(t + 0.14, 0.22, 'sine', 600, 300, 0.07); }
  // rising hum + snare roll while it "thinks"
  think(dur = 1.6) {
    const t = this.now; this.tone(t, dur, 'sawtooth', 70, 140, 0.05); this.tone(t, dur, 'sine', 140, 280, 0.08);
    let k = 0; for (let x = 0; x < dur; k++) { this.noise(t + x, 0.06, 'bandpass', 2200, 1800, 1.1, 0.12 + 0.18 * x / dur); x += Math.max(0.035, 0.13 - k * 0.006); }
  }
  reveal() { const t = this.now; this.tone(t, 0.5, 'sine', 90, 40, 0.6); this.noise(t, 0.4, 'lowpass', 900, 120, 1, 0.35); [60, 64, 67, 72].forEach(n => this.tone(t, 0.9, 'sawtooth', midi(n), midi(n), 0.035)); }
  // the camera wins: smug "ba-dum-tss"
  aiWin() { const t = this.now; this.tone(t, 0.14, 'sine', 160, 80, 0.5); this.tone(t + 0.16, 0.14, 'sine', 120, 60, 0.5); this.noise(t + 0.34, 0.5, 'highpass', 7000, 9000, 0.5, 0.25); [79, 76, 72].forEach((n, i) => this.tone(t + 0.4 + i * 0.09, 0.14, 'square', midi(n), midi(n), 0.05)); }
  // you win: fanfare + crowd
  youWin() {
    const t = this.now; [60, 64, 67, 72, 76, 79, 84].forEach((n, i) => this.tone(t + i * 0.07, 0.35, 'square', midi(n), midi(n), 0.09));
    this.noise(t + 0.2, 1.4, 'bandpass', 1300, 900, 0.5, 0.25);
    for (let i = 0; i < 12; i++) this.noise(t + 0.2 + Math.random() * 0.9, 0.08, 'bandpass', 2500 + Math.random() * 2500, 2000, 4, 0.08);
  }
  // dice clatter while it thinks
  rattle(dur = 1.4) {
    const t = this.now; let x = 0, k = 0;
    while (x < dur) { this.noise(t + x, 0.03, 'bandpass', 3200 + Math.random() * 1500, 2500, 6, 0.22 * (1 - x / dur * 0.5)); this.tone(t + x, 0.04, 'triangle', 1800 + Math.random() * 900, 1200, 0.03); x += 0.05 + Math.random() * 0.09 + k * 0.004; k++; }
  }
  stopHum() { try { this.hum?.stop(); } catch (e) {} this.hum = null; }
}

// Listens for the die clacking against the cup: sharp, high-pitched taps.
export class Clacks {
  constructor(sfx, stream) {
    this.count = 0; this.times = []; this.last = 0; this.floor = 0.004; this.on = false;
    try {
      const c = sfx.ctx; if (!c || !stream) return;
      const src = c.createMediaStreamSource(stream), hp = c.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = 2400; hp.Q.value = 0.7;
      this.an = c.createAnalyser(); this.an.fftSize = 1024; this.buf = new Float32Array(this.an.fftSize);
      src.connect(hp).connect(this.an); this.on = true;
    } catch (e) { this.on = false; }
  }
  reset() { this.count = 0; this.times = []; }
  // call every animation frame; t in seconds. A clack is a sudden jump in high-pitched
  // sound that is gone again ~30 ms later (beeps, voices and music last longer).
  poll(t) {
    if (!this.on) return 0;
    this.an.getFloatTimeDomainData(this.buf);
    let peak = 0, ss = 0; for (const v of this.buf) { const a = Math.abs(v); if (a > peak) peak = a; ss += v * v; }
    const rms = Math.sqrt(ss / this.buf.length); this.level = peak;
    let hit = 0;
    if (this.pending) {
      if (t - this.pending.t >= 0.025) {
        if (rms < this.pending.rms * 0.4) { this.count++; this.times.push(this.pending.t); this.last = this.pending.t; hit = 1; }
        this.pending = null;
      }
    } else if (peak > Math.max(0.03, this.floor * 9) && rms > (this.prevRms || 0) * 3 && t - this.last > 0.07) this.pending = { t, rms };
    this.prevRms = rms;
    if (!this.pending) this.floor = this.floor * 0.97 + 0.03 * Math.min(rms, this.floor * 1.5 + 0.001);
    return hit;
  }
}
