// Synthesized game-show music and sound effects (WebAudio, no files).
export class Audio {
  constructor() { this.ctx = null; this.musicOn = true; this.step = 0; this.bpm = 118; }
  start() {
    try {
      if (!this.ctx) {
        const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
        const c = this.ctx = new C();
        this.master = c.createGain(); this.master.gain.value = 0.8;
        const comp = c.createDynamicsCompressor(); comp.threshold.value = -12; comp.ratio.value = 5;
        this.master.connect(comp).connect(c.destination);
        this.music = c.createGain(); this.music.gain.value = 0.32; this.music.connect(this.master);
        const len = c.sampleRate, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this.noiseBuf = buf; this.next = c.currentTime + 0.1;
        setInterval(() => this.schedule(), 50);
      }
      this.ctx.resume();
    } catch (e) { this.ctx = null; }
  }
  get now() { return this.ctx ? this.ctx.currentTime : 0; }
  env(g, t0, a, peak, dur) { g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(peak, t0 + a); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur); }
  tone(t0, dur, type, f0, f1, gain, out = this.master) {
    if (!this.ctx) return; const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t0); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    this.env(g, t0, 0.008, gain, dur); o.connect(g).connect(out); o.start(t0); o.stop(t0 + dur + 0.05);
  }
  noise(t0, dur, type, f0, f1, q, gain, out = this.master) {
    if (!this.ctx) return; const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = this.noiseBuf; s.loop = true; f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t0); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    this.env(g, t0, 0.01, gain, dur); s.connect(f).connect(g).connect(out); s.start(t0, Math.random() * 0.5); s.stop(t0 + dur + 0.05);
  }
  // 16-step funk loop: kick, snare, hats, bass, chord stabs
  schedule() {
    if (!this.ctx || !this.musicOn || this.ctx.state !== 'running') { if (this.ctx) this.next = this.ctx.currentTime + 0.05; return; }
    const sp = 60 / this.bpm / 4, M = this.music;
    const bass = [43, 0, 43, 55, 0, 43, 0, 46, 41, 0, 41, 53, 0, 41, 48, 0];
    const chords = [[67, 71, 74], [65, 69, 72]];
    while (this.next < this.ctx.currentTime + 0.2) {
      const s = this.step % 16, t = this.next, bar = Math.floor(this.step / 16) % 2;
      if (s % 4 === 0) this.tone(t, 0.18, 'sine', 120, 45, 0.9, M);
      if (s === 4 || s === 12) this.noise(t, 0.16, 'bandpass', 1800, 1200, 0.8, 0.5, M);
      this.noise(t, 0.04, 'highpass', 8000, 7000, 0.7, s % 2 ? 0.12 : 0.22, M);
      const b = bass[s] && bass[s] + (bar ? -2 : 0); if (b) this.tone(t, sp * 1.6, 'square', midi(b), midi(b), 0.13, M);
      if (s === 2 || s === 10) for (const n of chords[bar]) this.tone(t, sp * 1.2, 'sawtooth', midi(n), midi(n), 0.035, M);
      this.next += sp; this.step++;
    }
  }
  setTempo(walls) { this.bpm = Math.min(150, 118 + walls * 1.5); }
  rumble(gain) { if (!this.ctx) return; this.noise(this.now, 0.25, 'lowpass', 140, 90, 1, Math.max(0.0002, gain)); }
  whoosh() { this.noise(this.now, 0.45, 'bandpass', 300, 1600, 1.2, 0.4); }
  cheer(big = 1) {
    const t = this.now;
    this.noise(t, 1.6 * big, 'bandpass', 1300, 900, 0.5, 0.35 * big);
    for (let i = 0; i < 10 * big; i++) this.noise(t + Math.random() * 0.8, 0.08, 'bandpass', 2500 + Math.random() * 2500, 2000, 4, 0.1);
  }
  perfect() { const t = this.now; [72, 76, 79, 84].forEach((n, i) => this.tone(t + i * 0.07, 0.25, 'square', midi(n), midi(n), 0.14)); }
  good() { const t = this.now; [72, 79].forEach((n, i) => this.tone(t + i * 0.08, 0.2, 'triangle', midi(n), midi(n), 0.18)); }
  thud() { const t = this.now; this.tone(t, 0.4, 'sine', 110, 35, 0.9); this.noise(t, 0.3, 'lowpass', 600, 100, 1, 0.6); }
  splash() { const t = this.now; this.noise(t, 0.9, 'lowpass', 3000, 300, 0.6, 0.7); this.noise(t + 0.05, 0.5, 'highpass', 4000, 2000, 0.5, 0.25); }
  buzzer() { this.tone(this.now, 0.5, 'sawtooth', 110, 100, 0.25); }
  beep(f = 660, d = 0.12) { this.tone(this.now, d, 'square', f, f, 0.15); }
}
const midi = n => 440 * Math.pow(2, (n - 69) / 12);
